import * as THREE from 'three';
import {
  CollisionGuideMeshConfig,
  ScaffoldProxyType,
  ScaffoldRenderMode,
} from '../types';
import { buildCar, buildHead, buildLimb, buildMannequin } from './proxyForms';
import { PrimitiveGenerator, GUIDE_LINE_COLOR, GUIDE_SHEET_COLOR, guideLineOpacity } from './primitiveGenerator';

// Guides saved during the short pale try (2026-10-30) show in the blue again.
const PALE_TRY = '#ece9e2';
const GUIDE_SHEET_HEX = '#' + new THREE.Color(GUIDE_SHEET_COLOR).getHexString();

const hasSkinnedMesh = (object: THREE.Object3D): boolean => {
  let found = false;
  object.traverse((c) => { if ((c as THREE.SkinnedMesh).isSkinnedMesh) found = true; });
  return found;
};

/** Every mesh of the model as a plain mesh in the model root's space, in the pose it is shown in now. */
const freezeSkinnedPose = (object: THREE.Object3D): THREE.Group => {
  object.updateMatrixWorld(true);
  const toRoot = object.matrixWorld.clone().invert();
  const group = new THREE.Group();
  group.name = object.name;
  const v = new THREE.Vector3();
  object.traverse((c) => {
    const mesh = c as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes.position) return;
    const skinned = (c as THREE.SkinnedMesh).isSkinnedMesh ? (c as THREE.SkinnedMesh) : null;
    const src = mesh.geometry.attributes.position;
    const out = new Float32Array(src.count * 3);
    const toRootFromMesh = new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld);
    for (let i = 0; i < src.count; i++) {
      v.fromBufferAttribute(src, i);
      if (skinned) skinned.applyBoneTransform(i, v);
      v.applyMatrix4(toRootFromMesh);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(out, 3));
    if (mesh.geometry.index) geom.setIndex(mesh.geometry.index.clone());
    geom.computeVertexNormals();
    const plain = new THREE.Mesh(geom, Array.isArray(mesh.material) ? mesh.material[0] : mesh.material);
    plain.name = mesh.name;
    group.add(plain);
  });
  return group;
};

export class ScaffoldingEngine {
  private scaffoldRoot: THREE.Group;
  private collisionGuides: Map<string, CollisionGuideMeshConfig> = new Map();
  private colliderMeshes: Map<string, THREE.Mesh[]> = new Map();

  constructor() {
    this.scaffoldRoot = new THREE.Group();
    this.scaffoldRoot.name = 'ScaffoldingCollisionRoot';
    this.scaffoldRoot.renderOrder = 3;
  }

  public getScaffoldRoot(): THREE.Group {
    return this.scaffoldRoot;
  }

  public getScaffolds(): CollisionGuideMeshConfig[] {
    return Array.from(this.collisionGuides.values());
  }

  public getActiveColliderMeshes(): THREE.Mesh[] {
    const activeMeshes: THREE.Mesh[] = [];
    this.collisionGuides.forEach((guide, id) => {
      // "Just show" guides are seen but the pen goes through them
      if (guide.state === 'show') return;
      // Mesh is active for raycasting if not locked or if flagged as collision guide
      if (guide.visible || guide.isCollisionOnly || guide.renderMode === 'invisible') {
        const meshes = this.colliderMeshes.get(id);
        if (meshes) {
          activeMeshes.push(...meshes);
        }
      }
    });
    return activeMeshes;
  }

  /** The guide a tap ray hits first (any shown guide, drawable or not), with how far away it is. */
  public raycastGuide(raycaster: THREE.Raycaster): { id: string; distance: number } | null {
    let best: { id: string; distance: number } | null = null;
    this.collisionGuides.forEach((guide, id) => {
      if (!guide.visible) return;
      const meshes = this.colliderMeshes.get(id);
      if (!meshes || meshes.length === 0) return;
      meshes.forEach((m) => m.updateWorldMatrix(true, false));
      const hit = raycaster.intersectObjects(meshes, false)[0];
      if (hit && (!best || hit.distance < best.distance)) best = { id, distance: hit.distance };
    });
    return best;
  }

  /**
   * The guides that stand in front of lines: drawable (not "just show" or hidden) and not see-through.
   * Lines behind them cannot be erased or picked.
   */
  public getShieldMeshes(): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    this.collisionGuides.forEach((guide, id) => {
      if (!guide.visible || guide.state === 'show' || guide.state === 'hide') return;
      if (guide.renderMode === 'invisible' || guide.opacity <= 0.02) return;
      const meshes = this.colliderMeshes.get(id);
      if (meshes) out.push(...meshes);
    });
    return out;
  }

  /** Swaps a guide's shape for a new one (same id, same place). Used by the Segments slider. */
  public replaceObject(id: string, object: THREE.Object3D): void {
    const config = this.collisionGuides.get(id);
    if (!config || !config.mesh) return;
    const old = config.mesh;
    object.position.copy(old.position);
    object.quaternion.copy(old.quaternion);
    object.scale.copy(old.scale);
    this.scaffoldRoot.remove(old);
    old.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
        child.geometry?.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material?.dispose();
      }
    });
    config.mesh = object;
    this.scaffoldRoot.add(object);
    this.indexMeshes(config, object);
    this.applyRenderMode(id, config.renderMode, config.opacity, config.colorHex, config.visible);
  }

  /**
   * Spawns a procedural scaffolding proxy (Mannequin, Head, Car, Limb, Dome, Capsule)
   */
  public createProxyScaffold(type: ScaffoldProxyType, name?: string): CollisionGuideMeshConfig {
    const id = `scaffold_${type}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const scaffoldName = name || this.getDefaultProxyName(type);

    const group = this.buildProxyGeometry(type);
    group.name = `ScaffoldGroup_${id}`;

    const config: CollisionGuideMeshConfig = {
      id,
      name: scaffoldName,
      mesh: group,
      visible: true,
      renderMode: 'ghost',
      opacity: 0.65,
      colorHex: GUIDE_SHEET_HEX,
      locked: false,
      isCollisionOnly: false,
      transform: {
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      source: 'primitive_proxy',
      proxyType: type,
    };

    this.registerScaffold(config, group);
    return config;
  }

  /**
   * Registers an imported 3D mesh (OBJ / GLTF / FBX) as a non-editable collision scaffold
   */
  public loadCollisionMeshFromObject(
    object: THREE.Object3D,
    name: string = 'Imported Collision Mesh'
  ): CollisionGuideMeshConfig {
    const id = `scaffold_imported_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    // Clone and normalize object. A model with a skeleton is frozen into plain shapes first: a plain clone keeps
    // following the original's bones, so moving or resizing the guide moved only its box (owner 2026-10-30).
    const cloned = hasSkinnedMesh(object) ? freezeSkinnedPose(object) : object.clone();
    // clone() does not carry over the "never hit" switch of the section lines
    cloned.traverse((child) => { if (child.name === 'WireframeOverlay' && child instanceof THREE.Line) child.raycast = () => {}; });
    cloned.name = `ScaffoldImport_${id}`;

    // Auto-normalize bounding size if oversized
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    if (maxDim > 5.0 || maxDim < 0.2) {
      const scale = 2.0 / maxDim;
      cloned.scale.setScalar(scale);
    }

    let vertexCount = 0;
    let triangleCount = 0;

    cloned.traverse((child) => {
      if (child instanceof THREE.Mesh && child.geometry) {
        child.geometry.computeVertexNormals();
        child.geometry.computeBoundingBox();
        child.geometry.computeBoundingSphere();
        const pos = child.geometry.attributes.position;
        vertexCount += pos ? pos.count : 0;
        triangleCount += child.geometry.index
          ? child.geometry.index.count / 3
          : (pos ? pos.count / 3 : 0);
      }
    });

    const config: CollisionGuideMeshConfig = {
      id,
      name,
      mesh: cloned,
      visible: true,
      renderMode: 'ghost',
      opacity: 0.6,
      colorHex: GUIDE_SHEET_HEX,
      locked: false,
      isCollisionOnly: false,
      transform: {
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      source: 'imported',
      vertexCount: Math.round(vertexCount),
      triangleCount: Math.round(triangleCount),
    };

    this.registerScaffold(config, cloned);
    return config;
  }

  private registerScaffold(config: CollisionGuideMeshConfig, object: THREE.Object3D): void {
    this.scaffoldRoot.add(object);
    this.indexMeshes(config, object);
    this.collisionGuides.set(config.id, config);
    this.applyRenderMode(config.id, config.renderMode, config.opacity, config.colorHex);
  }

  private indexMeshes(config: CollisionGuideMeshConfig, object: THREE.Object3D): void {
    const meshes: THREE.Mesh[] = [];
    object.traverse((child) => {
      // The thin line drawing of a guide's segments is only for the eye, never a surface to hit
      if (child instanceof THREE.Mesh && child.name !== 'WireframeOverlay') {
        // Tag as collision guide so it is never treated as a standard editable model
        child.userData.isCollisionGuide = true;
        child.userData.scaffoldId = config.id;
        meshes.push(child);
      }
    });
    this.colliderMeshes.set(config.id, meshes);
  }

  public removeScaffold(id: string): void {
    const config = this.collisionGuides.get(id);
    if (config && config.mesh) {
      this.scaffoldRoot.remove(config.mesh);
      config.mesh.traverse((child) => {
        if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
          child.geometry?.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach((m) => m.dispose());
          } else if (child.material) {
            child.material.dispose();
          }
        }
      });
    }
    this.collisionGuides.delete(id);
    this.colliderMeshes.delete(id);
  }

  public updateScaffold(
    id: string,
    updates: Partial<CollisionGuideMeshConfig>
  ): CollisionGuideMeshConfig | null {
    const config = this.collisionGuides.get(id);
    if (!config) return null;

    Object.assign(config, updates);

    if (config.mesh) {
      if (updates.transform) {
        const { position, rotation, scale } = updates.transform;
        config.mesh.position.set(position[0], position[1], position[2]);
        config.mesh.rotation.set(
          (rotation[0] * Math.PI) / 180,
          (rotation[1] * Math.PI) / 180,
          (rotation[2] * Math.PI) / 180
        );
        config.mesh.scale.set(scale[0], scale[1], scale[2]);
        config.mesh.updateMatrixWorld(true);
      }

      if (
        updates.renderMode !== undefined ||
        updates.opacity !== undefined ||
        updates.colorHex !== undefined ||
        updates.visible !== undefined
      ) {
        this.applyRenderMode(id, config.renderMode, config.opacity, config.colorHex, config.visible);
      }
    }

    return config;
  }

  public applyRenderMode(
    id: string,
    mode: ScaffoldRenderMode,
    opacity: number,
    colorHex: string,
    visible: boolean = true
  ): void {
    const meshes = this.colliderMeshes.get(id);
    const config = this.collisionGuides.get(id);
    if (!meshes || !config || !config.mesh) return;

    config.mesh.visible = visible && mode !== 'invisible';

    const color = new THREE.Color(colorHex.toLowerCase() === PALE_TRY ? GUIDE_SHEET_HEX : colorHex);

    // Segment lines of a primitive guide follow the guide's own see-through setting
    config.mesh.traverse((child) => {
      if (child instanceof THREE.Line && child.name === 'WireframeOverlay') {
        (child.material as THREE.Material).dispose();
        child.material = new THREE.LineBasicMaterial({
          color: GUIDE_LINE_COLOR, transparent: true, opacity: guideLineOpacity(opacity), depthWrite: false,
        });
        child.visible = visible && mode !== 'invisible' && opacity > 0.02;
      } else if (child instanceof THREE.Mesh && child.name === 'WireframeOverlay') {
        child.material = new THREE.MeshBasicMaterial({
          color, wireframe: true, transparent: true, opacity: Math.min(0.7, opacity), depthWrite: false,
        });
        child.visible = visible && mode !== 'invisible' && opacity > 0.02;
      }
    });

    meshes.forEach((mesh) => {
      // In invisible / collision-only mode, mesh is hidden visually but raycasts can still query it
      if (mode === 'invisible') {
        mesh.visible = false;
        return;
      }

      mesh.visible = visible;

      if (mode === 'ghost') {
        // Semi-transparent blue sheet with a glow, so it reads clearly on a dark scene
        mesh.material = new THREE.MeshStandardMaterial({
          color: color,
          emissive: color,
          emissiveIntensity: 0.35,
          roughness: 0.2,
          metalness: 0.1,
          transparent: true,
          opacity: Math.max(0, opacity), // 0 = fully see-through (still catches the pen)
          side: THREE.DoubleSide,
          depthWrite: false,
          wireframe: false,
        });
      } else if (mode === 'wireframe') {
        // Pure neon wireframe cage
        mesh.material = new THREE.MeshBasicMaterial({
          color: color,
          wireframe: true,
          transparent: true,
          opacity: Math.max(0.2, opacity),
        });
      } else if (mode === 'solid') {
        // Clean matte solid clay proxy
        mesh.material = new THREE.MeshStandardMaterial({
          color: color,
          roughness: 0.6,
          metalness: 0.05,
          transparent: opacity < 0.99,
          opacity: opacity,
          side: THREE.DoubleSide,
          depthWrite: true,
        });
      }
    });
  }

  private getDefaultProxyName(type: ScaffoldProxyType): string {
    switch (type) {
      case 'mannequin_torso':
        return 'Mannequin torso';
      case 'head_sphere':
        return 'Head guide (Loomis)';
      case 'car_chassis':
        return 'Car frame';
      case 'cylinder_limb':
        return 'Limb guide';
      case 'dome_column':
        return 'Dome & column';
      case 'capsule':
        return 'Capsule';
    }
  }

  /**
   * Generates rich procedural 3D proxy scaffolding meshes
   */
  private buildProxyGeometry(type: ScaffoldProxyType): THREE.Group {
    const root = new THREE.Group();

    switch (type) {
      case 'mannequin_torso': buildMannequin(root); break;
      case 'head_sphere': buildHead(root); break;
      case 'car_chassis': buildCar(root); break;
      case 'cylinder_limb': buildLimb(root); break;

      case 'dome_column': {
        // Base pedestal
        const baseGeo = new THREE.BoxGeometry(1.0, 0.15, 1.0);
        const base = new THREE.Mesh(baseGeo);
        base.position.set(0, -0.9, 0);
        root.add(base);

        // Column shaft
        const shaftGeo = new THREE.CylinderGeometry(0.25, 0.28, 1.2, 20);
        const shaft = new THREE.Mesh(shaftGeo);
        shaft.position.set(0, -0.2, 0);
        root.add(shaft);

        // Capital
        const capGeo = new THREE.BoxGeometry(0.85, 0.15, 0.85);
        const cap = new THREE.Mesh(capGeo);
        cap.position.set(0, 0.45, 0);
        root.add(cap);

        // Hemispherical dome
        const domeGeo = new THREE.SphereGeometry(0.65, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
        const dome = new THREE.Mesh(domeGeo);
        dome.position.set(0, 0.55, 0);
        root.add(dome);
        break;
      }

      case 'capsule':
      default: {
        const capGeo = new THREE.CapsuleGeometry(0.4, 1.2, 12, 24);
        const cap = new THREE.Mesh(capGeo);
        root.add(cap);
        break;
      }
    }

    // Compute bounding and normals on all submeshes
    root.traverse((child) => {
      if (child instanceof THREE.Mesh && child.geometry) {
        child.geometry.computeVertexNormals();
        child.geometry.computeBoundingBox();
        child.geometry.computeBoundingSphere();
      }
    });

    return root;
  }

  public dispose(): void {
    this.collisionGuides.forEach((g) => {
      this.removeScaffold(g.id);
    });
    this.collisionGuides.clear();
    this.colliderMeshes.clear();
  }
}
