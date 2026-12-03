// Part of StudioEngine, moved out of studioEngine.ts to keep that file small.
// Each function runs as an engine method: studioEngine.ts calls it with .call(this, ...).
import type { StudioEngine } from './studioEngine';
import * as THREE from 'three';

/**
 * Toggles visibility of faint dashed outlines around cutout lines.
 * Visible only when the Cutout look is selected or the Select tool is active.
 */
export function setCutoutOutlineVisible(this: StudioEngine, visible: boolean): void {
  this.cutoutOutlineVisible = visible;
  const processGroup = (grp: THREE.Group) => {
    if (!grp) return;
    grp.traverse((child) => {
      if (
        child instanceof THREE.Mesh &&
        ((child as any).userData?.isCutout || (child as any).userData?.materialType === 'cutout')
      ) {
        let outline = child.children.find((c) => (c as any).userData?.isDashedOutline) as THREE.LineSegments | undefined;
        if (visible) {
          if (!outline) {
            if (child.geometry) {
              const edges = new THREE.EdgesGeometry(child.geometry, 20);
              outline = new THREE.LineSegments(edges, this.cutoutOutlineMaterial);
              outline.computeLineDistances();
              outline.renderOrder = 9999;
              (outline as any).userData = { isDashedOutline: true };
              child.add(outline);
            }
          } else {
            if (!outline.geometry || !outline.geometry.attributes.position) {
              if (child.geometry) {
                outline.geometry = new THREE.EdgesGeometry(child.geometry, 20);
                outline.computeLineDistances();
              }
            }
            outline.visible = true;
          }
        } else {
          if (outline) {
            outline.visible = false;
            if (outline.geometry) {
              outline.geometry.dispose();
            }
            child.remove(outline);
          }
        }
      }
    });
  };
  processGroup(this.cutoutRoot);
  processGroup(this.worldCutoutRoot);
  this.markDirty();
}

/**
 * Depth pre-pass rendering architecture for see-through cutouts:
 * 1. Draw background, sky, and floor grid BEFORE the cutout pre-pass so the hole reveals them (never black).
 * 2. Run depth-only render pass (colorWrite: false, depthWrite: true) for ALL meshes with 'cutout' materialType
 *    without clearing the depth buffer, punching holes into the depth buffer.
 * 3. Run main pass with autoClear: false, skipping all 'cutout' meshes to avoid double-drawing.
 *    Geometry behind the cutout fails the depth test against the closer cutout depth and preserves the background.
 * 4. Run helpers pass (cursor, selection frame, guides, lasso, navigator, dashed outlines) with cleared depth
 *    so helpers are never occluded or cut.
 * Restores all scene states cleanly at the end.
 */
export function renderSceneWithCutoutPass(this: StudioEngine, renderTarget: THREE.WebGLRenderTarget | null): void {
  const isDashedOutline = (obj: THREE.Object3D): boolean => {
    return !!(obj as any).userData?.isDashedOutline;
  };

  const isCutoutMesh = (obj: THREE.Object3D): obj is THREE.Mesh => {
    if (!(obj instanceof THREE.Mesh)) return false;
    if (isDashedOutline(obj)) return false;
    if ((obj as any).userData?.isCutout || (obj as any).userData?.materialType === 'cutout') {
      return true;
    }
    if (obj.parent === this.cutoutRoot || obj.parent === this.worldCutoutRoot) {
      return true;
    }
    const mat = obj.material;
    if (mat) {
      const mats = Array.isArray(mat) ? mat : [mat];
      for (const m of mats) {
        if (
          (m as any).userData?.materialType === 'cutout' ||
          (m as any).userData?.isCutout ||
          ((m as any).colorWrite === false && (m as any).depthWrite === true)
        ) {
          return true;
        }
      }
    }
    return false;
  };

  const allCutoutMeshes: THREE.Mesh[] = [];
  const allNonCutoutMeshes: THREE.Mesh[] = [];
  const allCutoutOutlines: THREE.Object3D[] = [];
  const savedMeshVisibilities = new Map<THREE.Object3D, boolean>();
  // The backplate picture is drawn only in pass 1, so the cutout holes show it.
  const backplateMesh = this.backplate?.getMesh() ?? null;
  const backplateWasVisible = backplateMesh?.visible ?? false;

  this.scene.traverse((obj) => {
    if (obj === backplateMesh) return;
    if (isDashedOutline(obj)) {
      allCutoutOutlines.push(obj);
      savedMeshVisibilities.set(obj, obj.visible);
    } else if (isCutoutMesh(obj)) {
      allCutoutMeshes.push(obj);
      savedMeshVisibilities.set(obj, obj.visible);
    } else if (obj instanceof THREE.Mesh) {
      allNonCutoutMeshes.push(obj);
      savedMeshVisibilities.set(obj, obj.visible);
    }
  });

  const hasCutouts =
    allCutoutMeshes.length > 0 ||
    (this.cutoutRoot && this.cutoutRoot.children.length > 0) ||
    (this.worldCutoutRoot && this.worldCutoutRoot.children.length > 0);

  if (!hasCutouts) {
    this.renderer.setRenderTarget(renderTarget);
    this.renderer.autoClear = true;
    this.renderer.render(this.scene, this.camera);
    return;
  }

  // Save initial visibility states of primary scene nodes
  const modelRootWasVisible = this.modelRoot.visible;
  const strokeRootWasVisible = this.strokeRoot.visible;
  const worldStrokeRootWasVisible = this.worldStrokeRoot.visible;
  const cutoutRootWasVisible = this.cutoutRoot.visible;
  const worldCutoutRootWasVisible = this.worldCutoutRoot.visible;
  const cursorWasVisible = this.cursorDecal ? this.cursorDecal.visible : false;
  const guideRoot = this.loftEngine?.getGuideRoot();
  const scaffoldRoot = this.scaffoldingEngine?.getScaffoldRoot();
  const guideWasVisible = guideRoot?.visible ?? false;
  const scaffoldWasVisible = scaffoldRoot?.visible ?? false;
  const skyMesh = (this.skyEngine as any)?.skyMesh as THREE.Mesh | undefined;
  const skyWasVisible = skyMesh?.visible ?? false;
  const gridWasVisible = this.gridHelper?.visible ?? false;

  // Save model child mesh visibilities inside modelRoot (excluding cutoutRoot and strokeRoot)
  const modelChildVisibilities = new Map<THREE.Object3D, boolean>();
  this.modelRoot.children.forEach((child) => {
    if (child !== this.cutoutRoot && child !== this.strokeRoot) {
      modelChildVisibilities.set(child, child.visible);
    }
  });

  // Save helperRoot child visibilities
  const helperChildVisibilities = new Map<THREE.Object3D, boolean>();
  this.helperRoot.children.forEach((child) => {
    helperChildVisibilities.set(child, child.visible);
  });

  const savedMaterialStates = new Map<THREE.Material, { colorWrite: boolean; depthWrite: boolean; depthTest: boolean }>();
  const prevAutoClear = this.renderer.autoClear;
  const prevAutoClearColor = this.renderer.autoClearColor;
  const prevAutoClearDepth = this.renderer.autoClearDepth;
  const prevSceneBackground = this.scene.background;

  try {
    // PASS 1: Background, Sky, and Floor Grid
    this.modelRoot.visible = false;
    this.worldStrokeRoot.visible = false;
    this.worldCutoutRoot.visible = false;
    allCutoutMeshes.forEach((m) => { m.visible = false; });
    allCutoutOutlines.forEach((o) => { o.visible = false; });
    allNonCutoutMeshes.forEach((m) => { m.visible = false; });
    if (this.cursorDecal) this.cursorDecal.visible = false;
    if (guideRoot) guideRoot.visible = false;
    if (scaffoldRoot) scaffoldRoot.visible = false;

    this.helperRoot.children.forEach((child) => {
      if (child === this.gridHelper || child === this.xrEngine.getFloorGrid()) {
        child.visible = gridWasVisible;
      } else {
        child.visible = false;
      }
    });
    this.helperRoot.visible = true;
    if (skyMesh) skyMesh.visible = skyWasVisible;
    if (backplateMesh) backplateMesh.visible = backplateWasVisible;

    this.renderer.setRenderTarget(renderTarget);
    this.renderer.autoClear = true;
    this.renderer.render(this.scene, this.camera);

    // Disable background for subsequent passes so it doesn't overwrite model/canvas (e.g. in Pass 4 after clearDepth)
    this.scene.background = null;
    if (backplateMesh) backplateMesh.visible = false;

    // PASS 2: Cutout Depth-Only Pre-pass (colorWrite: false, depthWrite: true)
    this.renderer.autoClear = false;
    this.renderer.autoClearColor = false;
    this.renderer.autoClearDepth = false;

    allCutoutMeshes.forEach((mesh) => {
      mesh.visible = savedMeshVisibilities.get(mesh) ?? true;
      const mat = mesh.material;
      if (mat) {
        const mats = Array.isArray(mat) ? mat : [mat];
        mats.forEach((m) => {
          if (!savedMaterialStates.has(m)) {
            savedMaterialStates.set(m, {
              colorWrite: m.colorWrite,
              depthWrite: m.depthWrite,
              depthTest: m.depthTest,
            });
          }
          m.colorWrite = false;
          m.depthWrite = true;
          m.depthTest = true;
        });
      }
    });

    allCutoutOutlines.forEach((o) => { o.visible = false; });
    allNonCutoutMeshes.forEach((m) => { m.visible = false; });

    this.modelRoot.visible = true;
    this.cutoutRoot.visible = cutoutRootWasVisible;
    this.worldCutoutRoot.visible = worldCutoutRootWasVisible;
    this.strokeRoot.visible = false;
    this.worldStrokeRoot.visible = false;

    allCutoutMeshes.forEach((mesh) => {
      let p = mesh.parent;
      while (p && p !== this.scene) {
        p.visible = true;
        p = p.parent;
      }
    });

    if (skyMesh) skyMesh.visible = false;
    this.helperRoot.visible = false;

    this.renderer.render(this.scene, this.camera);

    // PASS 3: Main Pass (Model & Normal Strokes)
    this.renderer.autoClear = false;
    this.renderer.autoClearColor = false;
    this.renderer.autoClearDepth = false;

    this.cutoutRoot.visible = false;
    this.worldCutoutRoot.visible = false;
    allCutoutMeshes.forEach((mesh) => { mesh.visible = false; });
    allCutoutOutlines.forEach((o) => { o.visible = false; });

    allNonCutoutMeshes.forEach((mesh) => {
      mesh.visible = savedMeshVisibilities.get(mesh) ?? true;
    });

    this.modelRoot.visible = modelRootWasVisible;
    this.modelRoot.children.forEach((child) => {
      if (child === this.strokeRoot) {
        child.visible = strokeRootWasVisible;
      } else if (child === this.cutoutRoot) {
        child.visible = false;
      } else {
        child.visible = modelChildVisibilities.get(child) ?? true;
      }
    });
    this.worldStrokeRoot.visible = worldStrokeRootWasVisible;

    this.renderer.render(this.scene, this.camera);

    // PASS 4: Helpers Pass
    this.modelRoot.children.forEach((child) => {
      if (child === this.cutoutRoot) {
        child.visible = this.cutoutOutlineVisible && cutoutRootWasVisible;
      } else {
        child.visible = false;
      }
    });
    this.modelRoot.visible = this.cutoutOutlineVisible && cutoutRootWasVisible;
    this.worldCutoutRoot.visible = this.cutoutOutlineVisible && worldCutoutRootWasVisible;
    this.worldStrokeRoot.visible = false;

    if (this.cutoutOutlineVisible) {
      allCutoutOutlines.forEach((o) => {
        o.visible = savedMeshVisibilities.get(o) ?? true;
      });
      allCutoutMeshes.forEach((mesh) => {
        mesh.visible = savedMeshVisibilities.get(mesh) ?? true;
      });
    }

    // The floor grid was already drawn in pass 1; drawing it again after the
    // depth clear would paint it over the models.
    this.helperRoot.children.forEach((child) => {
      child.visible =
        child === this.gridHelper || child === this.xrEngine.getFloorGrid()
          ? false
          : helperChildVisibilities.get(child) ?? false;
    });
    this.helperRoot.visible = true;
    if (this.cursorDecal) this.cursorDecal.visible = cursorWasVisible;
    if (guideRoot) guideRoot.visible = guideWasVisible;
    if (scaffoldRoot) scaffoldRoot.visible = scaffoldWasVisible;

    this.renderer.clearDepth();
    this.renderer.render(this.scene, this.camera);
  } finally {
    // RESTORE ORIGINAL SCENE STATE
    this.scene.background = prevSceneBackground;
    this.modelRoot.visible = modelRootWasVisible;
    this.modelRoot.children.forEach((child) => {
      if (child === this.cutoutRoot) {
        child.visible = cutoutRootWasVisible;
      } else if (child === this.strokeRoot) {
        child.visible = strokeRootWasVisible;
      } else {
        child.visible = modelChildVisibilities.get(child) ?? true;
      }
    });
    this.worldStrokeRoot.visible = worldStrokeRootWasVisible;
    this.worldCutoutRoot.visible = worldCutoutRootWasVisible;

    allNonCutoutMeshes.forEach((mesh) => {
      mesh.visible = savedMeshVisibilities.get(mesh) ?? true;
    });
    allCutoutMeshes.forEach((mesh) => {
      mesh.visible = savedMeshVisibilities.get(mesh) ?? true;
    });
    allCutoutOutlines.forEach((outline) => {
      outline.visible = savedMeshVisibilities.get(outline) ?? false;
    });

    savedMaterialStates.forEach((state, mat) => {
      mat.colorWrite = state.colorWrite;
      mat.depthWrite = state.depthWrite;
      mat.depthTest = state.depthTest;
    });

    this.helperRoot.children.forEach((child) => {
      child.visible = helperChildVisibilities.get(child) ?? false;
    });
    this.helperRoot.visible = true;
    if (this.cursorDecal) this.cursorDecal.visible = cursorWasVisible;
    if (guideRoot) guideRoot.visible = guideWasVisible;
    if (scaffoldRoot) scaffoldRoot.visible = scaffoldWasVisible;
    if (skyMesh) skyMesh.visible = skyWasVisible;
    if (backplateMesh) backplateMesh.visible = backplateWasVisible;
    this.renderer.autoClear = prevAutoClear;
    this.renderer.autoClearColor = prevAutoClearColor;
    this.renderer.autoClearDepth = prevAutoClearDepth;
  }
}
