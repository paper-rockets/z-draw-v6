import * as THREE from 'three';
import type { BrushSettings, StrokePoint } from '../types';
// @ts-ignore The supplied procedural artwork is a local JavaScript module.
import { PALETTES, InsectGeometryBuilder, ButterflyShader, BeeShader, FireflyShader } from './insects/sketchbookInsects.js';

interface LiveInsect {
  object: THREE.InstancedMesh | THREE.Points;
  material: THREE.ShaderMaterial;
  path: THREE.CatmullRomCurve3 | null;
  anchor: THREE.Vector3;
  normal: THREE.Vector3;
  phase: number;
  time: number;
  duration: number;
  size: number;
  opacity: number;
  flutter: number;
  carrierMaterial: THREE.Material;
}

const live = new Map<THREE.Mesh, LiveInsect>();
const scratchPosition = new THREE.Vector3();
const scratchTangent = new THREE.Vector3();
const forward = new THREE.Vector3(0, 0, 1);

export function isInsect(settings?: BrushSettings | null): boolean {
  return !!settings?.insectKind && settings.brushPresetId === 'insect_' + settings.insectKind;
}

export function hasInsects(): boolean { return live.size > 0; }

export function syncInsectLayer(mesh: THREE.Mesh, layerOpacity: number): void {
  const record = live.get(mesh);
  if (!record) return;
  record.carrierMaterial.opacity = record.opacity * layerOpacity;
  record.material.uniforms.uStrokeOpacity.value = record.carrierMaterial.opacity;
  mesh.material = record.carrierMaterial;
}

/** Builds one creature, regardless of path length. Its source geometry stays authored. */
export function attachInsect(mesh: THREE.Mesh, points: StrokePoint[], settings: BrushSettings): void {
  if (!isInsect(settings) || points.length === 0) return;
  disposeInsect(mesh);
  let seed = settings.insectSeed ?? 1;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const phase = random() * Math.PI * 2;
  const kind = settings.insectKind!;
  const palette = PALETTES[settings.insectPalette ?? 'pastel'] ?? PALETTES.pastel;
  const colors = palette[kind === 'butterfly' ? 'butterflies' : kind === 'bee' ? 'bees' : 'fireflies'];
  const primary = new THREE.Color(colors[Math.floor(random() * colors.length)]);
  const secondary = new THREE.Color(colors[Math.floor(random() * colors.length)]);
  const size = Math.max(0.02, settings.size ?? 0.065) / 0.065;
  const shader = kind === 'butterfly' ? ButterflyShader : kind === 'bee' ? BeeShader : FireflyShader;
  const material = new THREE.ShaderMaterial({
    vertexShader: shader.vertexShader,
    fragmentShader: 'uniform float uStrokeOpacity;\n' + shader.fragmentShader.replace(
      /gl_FragColor = vec4\(([^;]+)\);/g,
      'gl_FragColor = vec4($1); gl_FragColor.a *= uStrokeOpacity;'
    ),
    uniforms: {
      uTime: { value: 0 }, uAnimationIntensity: { value: settings.insectFlutter ?? 1 }, uGlobalSize: { value: size },
      uSunIntensity: { value: 1 }, uNightFactor: { value: 0.9 },
      uPixelRatio: { value: Math.min(globalThis.devicePixelRatio || 1, 2) },
      uStrokeOpacity: { value: settings.opacity ?? 1 },
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: kind !== 'firefly',
    blending: kind === 'firefly' ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const geometry: THREE.BufferGeometry = kind === 'butterfly'
    ? InsectGeometryBuilder.createButterflyGeometry()
    : kind === 'bee' ? InsectGeometryBuilder.createBeeGeometry() : new THREE.BufferGeometry();
  const attr = (name: string, data: number[], stride: number) => geometry.setAttribute(name,
    kind === 'firefly' ? new THREE.Float32BufferAttribute(data, stride) : new THREE.InstancedBufferAttribute(new Float32Array(data), stride));
  if (kind === 'butterfly') {
    attr('aColorPrimary', primary.toArray(), 3);
    attr('aColorSecondary', secondary.toArray(), 3);
    attr('aPhase', [phase, 0.8, 0.12, Math.floor(random() * 4)], 4);
  } else if (kind === 'bee') {
    attr('aBeeColor', primary.toArray(), 3);
    attr('aBeeData', [phase, 54, 1, random()], 4);
  } else {
    attr('position', [0, 0, 0], 3);
    attr('aColor', primary.toArray(), 3);
    attr('aPhase', [phase, 2, 0.6, 1], 4);
    geometry.setDrawRange(0, 1);
  }
  const object = kind === 'firefly' ? new THREE.Points(geometry, material) : new THREE.InstancedMesh(geometry, material, 1);
  if (object instanceof THREE.InstancedMesh) object.setMatrixAt(0, new THREE.Matrix4());
  object.name = 'insect-' + kind;
  object.userData.insectKind = kind;
  object.frustumCulled = false;
  object.renderOrder = mesh.renderOrder;
  mesh.add(object);

  // Keep the stroke geometry for selection/eraser. Hide only the carrier, never its child.
  const originalMaterial = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const carrierMaterial = new THREE.MeshBasicMaterial({ visible: false, opacity: originalMaterial.opacity });
  mesh.material = carrierMaterial;
  const positions = points.map(p => new THREE.Vector3(p.position.x, p.position.y, p.position.z));
  const distinct = positions.filter((p, i) => i === 0 || p.distanceToSquared(positions[i - 1]) > 1e-10);
  const path = distinct.length > 1 ? new THREE.CatmullRomCurve3(distinct, false, 'centripetal') : null;
  const normal = new THREE.Vector3(points[0].normal?.x ?? 0, points[0].normal?.y ?? 1, points[0].normal?.z ?? 0).normalize();
  live.set(mesh, { object, material, path, anchor: positions[0], normal, phase, time: 0,
    duration: Math.max(2.5, (path?.getLength() ?? 0) / (0.35 * Math.max(0.2, settings.insectSpeed ?? 1))),
    size, opacity: settings.opacity ?? 1, flutter: Math.max(0, settings.insectFlutter ?? 1), carrierMaterial });
  mesh.userData.insect = true;
  updateOne(live.get(mesh)!, 0);
}

function updateOne(record: LiveInsect, dt: number): void {
  record.time += dt;
  const { object, path, time, phase, size, normal } = record;
  record.material.uniforms.uTime.value = time;
  if (object instanceof THREE.InstancedMesh && object.userData.insectKind === 'butterfly') {
    const attr = object.geometry.getAttribute('aPhase');
    attr.setX(0, phase + time * 14 * record.flutter);
    attr.needsUpdate = true;
  }
  // Ease into both turns so the bug never teleports back to the start of a stroke.
  const t = (1 - Math.cos(time / record.duration * Math.PI * 2)) * 0.5;
  if (path) {
    path.getPointAt(t, scratchPosition);
    path.getTangentAt(THREE.MathUtils.clamp(t, 0.001, 0.999), scratchTangent);
    if (Math.sin(time / record.duration * Math.PI * 2) < 0) scratchTangent.negate();
    if (scratchTangent.lengthSq() > 0.0001) object.quaternion.setFromUnitVectors(forward, scratchTangent.normalize());
  } else scratchPosition.copy(record.anchor);
  object.position.copy(scratchPosition).addScaledVector(normal, size * (0.05 + Math.sin(time * 2 + phase) * 0.012));
}

/** Same resource lifecycle as the owning stroke: undo, erase, layer deletion, clear. */
export function disposeInsect(mesh: THREE.Object3D): void {
  const record = live.get(mesh as THREE.Mesh);
  if (!record) return;
  record.object.removeFromParent();
  record.object.geometry.dispose();
  record.material.dispose();
  record.carrierMaterial.dispose();
  live.delete(mesh as THREE.Mesh);
  delete mesh.userData.insect;
}

export function updateInsects(dt: number): void {
  for (const [mesh, record] of live) {
    if (!mesh.parent) { disposeInsect(mesh); continue; }
    const carrier = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    // syncLayers replaces the carrier material; preserve its alpha without showing the path.
    if (carrier !== record.carrierMaterial) {
      record.material.uniforms.uStrokeOpacity.value = carrier.opacity;
      record.carrierMaterial.opacity = carrier.opacity;
      mesh.material = record.carrierMaterial;
    } else record.material.uniforms.uStrokeOpacity.value = record.carrierMaterial.opacity;
    if (mesh.visible) updateOne(record, Math.min(dt, 0.1));
  }
}
