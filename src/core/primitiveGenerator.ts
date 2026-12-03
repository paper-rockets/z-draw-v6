import * as THREE from 'three';
import { PrimitiveTopologyConfig } from '../types';

/** Guide look: blue see-through sheet (owner 2026-10-30: the pale one was too hard to see, blue is back) with
 * section lines only, no triangle net. */
export const GUIDE_SHEET_COLOR = 0x38bdf8;
export const GUIDE_LINE_COLOR = 0x7dd3fc;
export const guideLineOpacity = (sheetOpacity: number): number => Math.min(0.55, sheetOpacity * 0.75);

/**
 * The faint section lines of a guide: every mesh edge except the diagonals that split a flat-ish quad into
 * two triangles, so a guide shows calm rows and columns instead of a triangle net. Never hit by the pen.
 */
export function makeGuideLines(geometry: THREE.BufferGeometry, opacity: number): THREE.LineSegments {
  const pos = geometry.attributes.position;
  const index = geometry.index;
  const triCount = index ? index.count / 3 : pos.count / 3;
  const vIdx = (i: number) => (index ? index.getX(i) : i);
  // Edges are keyed by position, so seams with doubled vertices still pair up
  const key = (v: number) => `${pos.getX(v).toFixed(5)},${pos.getY(v).toFixed(5)},${pos.getZ(v).toFixed(5)}`;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const edges = new Map<string, { v0: number; v1: number; longest: boolean[]; normals: THREE.Vector3[] }>();
  for (let t = 0; t < triCount; t++) {
    const v = [vIdx(t * 3), vIdx(t * 3 + 1), vIdx(t * 3 + 2)];
    a.fromBufferAttribute(pos, v[0]); b.fromBufferAttribute(pos, v[1]); c.fromBufferAttribute(pos, v[2]);
    const normal = new THREE.Vector3().subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b));
    if (normal.lengthSq() < 1e-14) continue; // zero-area triangle (sphere poles, cone tip)
    normal.normalize();
    const lens = [a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)];
    const maxLen = Math.max(...lens);
    for (let e = 0; e < 3; e++) {
      const v0 = v[e], v1 = v[(e + 1) % 3];
      const k0 = key(v0), k1 = key(v1);
      if (k0 === k1) continue;
      const k = k0 < k1 ? `${k0}|${k1}` : `${k1}|${k0}`;
      let entry = edges.get(k);
      if (!entry) { entry = { v0, v1, longest: [], normals: [] }; edges.set(k, entry); }
      entry.longest.push(lens[e] >= maxLen - 1e-9);
      entry.normals.push(normal);
    }
  }
  const out: number[] = [];
  const flatish = Math.cos((35 * Math.PI) / 180);
  edges.forEach((entry) => {
    const isDiagonal = entry.normals.length === 2 && entry.longest[0] && entry.longest[1]
      && Math.abs(entry.normals[0].dot(entry.normals[1])) > flatish;
    if (isDiagonal) return;
    out.push(pos.getX(entry.v0), pos.getY(entry.v0), pos.getZ(entry.v0), pos.getX(entry.v1), pos.getY(entry.v1), pos.getZ(entry.v1));
  });
  const lineGeom = new THREE.BufferGeometry();
  lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  const lines = new THREE.LineSegments(lineGeom, new THREE.LineBasicMaterial({
    color: GUIDE_LINE_COLOR, transparent: true, opacity: guideLineOpacity(opacity), depthWrite: false,
  }));
  lines.name = 'WireframeOverlay';
  lines.raycast = () => {};
  return lines;
}

export class PrimitiveGenerator {
  public static createPrimitiveGeometry(config: PrimitiveTopologyConfig): THREE.BufferGeometry {
    let geom: THREE.BufferGeometry;

    switch (config.type) {
      case 'sphere':
        geom = new THREE.SphereGeometry(
          config.radius,
          Math.max(3, config.radialSegments),
          Math.max(2, config.heightSegments)
        );
        break;

      case 'cylinder':
        geom = new THREE.CylinderGeometry(
          config.radius,
          config.radius,
          config.height,
          Math.max(3, config.radialSegments),
          Math.max(1, config.heightSegments)
        );
        break;

      case 'torus':
        geom = new THREE.TorusGeometry(
          config.radius,
          config.tubeRadius ?? config.radius * 0.3,
          Math.max(3, config.radialSegments),
          Math.max(3, config.tubularSegments ?? config.heightSegments)
        );
        break;

      case 'cone':
        geom = new THREE.ConeGeometry(
          config.radius,
          config.height,
          Math.max(3, config.radialSegments),
          Math.max(1, config.heightSegments)
        );
        break;

      case 'capsule':
        // Three.js CapsuleGeometry
        geom = new THREE.CapsuleGeometry(
          config.radius,
          config.height,
          Math.max(1, Math.floor(config.heightSegments / 2)),
          Math.max(3, config.radialSegments)
        );
        break;

      case 'box':
        geom = new THREE.BoxGeometry(
          config.width ?? config.radius * 2,
          config.height,
          config.depth ?? config.radius * 2,
          Math.max(1, config.radialSegments),
          Math.max(1, config.heightSegments),
          Math.max(1, config.radialSegments)
        );
        break;

      case 'pyramid':
        // Four flat sides: a cone with 4 sides, turned a quarter so a side faces forward
        geom = new THREE.ConeGeometry(config.radius, config.height, 4, Math.max(1, config.heightSegments));
        geom.rotateY(Math.PI / 4);
        break;

      case 'tube':
        // Open at both ends (a pipe), unlike the capped cylinder
        geom = new THREE.CylinderGeometry(
          config.radius,
          config.radius,
          config.height,
          Math.max(3, config.radialSegments),
          Math.max(1, config.heightSegments),
          true
        );
        break;

      case 'plane':
        geom = new THREE.PlaneGeometry(
          config.width ?? config.radius * 2,
          config.height,
          Math.max(1, config.radialSegments),
          Math.max(1, config.heightSegments)
        );
        break;

      default:
        geom = new THREE.SphereGeometry(config.radius, 16, 16);
        break;
    }

    geom.computeVertexNormals();
    return geom;
  }

  public static calculateStats(geometry: THREE.BufferGeometry): { vertices: number; triangles: number } {
    const pos = geometry.attributes.position;
    const vertexCount = pos ? pos.count : 0;
    const triangleCount = geometry.index
      ? geometry.index.count / 3
      : Math.floor(vertexCount / 3);

    return {
      vertices: vertexCount,
      triangles: Math.round(triangleCount),
    };
  }

  public static createPrimitiveMesh(
    config: PrimitiveTopologyConfig,
    materialColor: number = 0x64748b,
    isScaffold: boolean = false
  ): THREE.Group {
    const root = new THREE.Group();
    root.name = `Primitive_${config.type}_${Date.now()}`;

    const geom = this.createPrimitiveGeometry(config);

    const mat = new THREE.MeshStandardMaterial({
      color: materialColor,
      roughness: 0.4,
      metalness: 0.1,
      side: THREE.DoubleSide,
      transparent: isScaffold,
      opacity: isScaffold ? 0.65 : 1.0,
      depthWrite: !isScaffold,
    });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = `Mesh_${config.type}`;
    root.add(mesh);

    if (isScaffold) {
      root.add(makeGuideLines(geom, 0.65));
    } else if (config.wireframeOverlay) {
      const wireMat = new THREE.MeshBasicMaterial({
        color: 0x0f172a,
        wireframe: true,
        transparent: true,
        opacity: 0.4,
      });
      const wireMesh = new THREE.Mesh(geom, wireMat);
      wireMesh.name = 'WireframeOverlay';
      root.add(wireMesh);
    }

    return root;
  }
}
