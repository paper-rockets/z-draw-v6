// Flora brushes: grows flowers, vines and grass along a finished stroke.
// The generator lives in botanical-brush/ (also used by the standalone demo);
// this file is the small bridge between it and the drawing engine.
import { makeFast } from './botanicalFast';
import * as THREE from 'three';
import type { BrushSettings, StrokePoint } from '../types';
// @ts-ignore plain JS module without types
import { BotanicalBrushSystem } from '../../botanical-brush/BotanicalBrushSystem.js';
// @ts-ignore: plain JavaScript brush module
import { waterClock } from '../../botanical-brush/ToonWaterBrush.js';

let system: any = null;
const live = new Set<string>();

export function isBotanical(settings?: BrushSettings | null): boolean {
  return !!settings?.botanicalVariety;
}

const WIND_KEY = 'zd.living.wind';

/** Wind is shared by every plant in the drawing: strength 0..2, direction in degrees around the up axis. */
export function getBotanicalWind(): { strength: number; angle: number } {
  try {
    const saved = JSON.parse(localStorage.getItem(WIND_KEY) || 'null');
    if (saved && Number.isFinite(saved.strength) && Number.isFinite(saved.angle)) return saved;
  } catch { /* ignore */ }
  return { strength: 0.45, angle: 19 };
}

function applyWind(sys: any, wind: { strength: number; angle: number }): void {
  const a = (wind.angle * Math.PI) / 180;
  sys.setWind({ x: Math.cos(a), y: 0, z: Math.sin(a) }, wind.strength);
}

export function setBotanicalWind(wind: { strength: number; angle: number }): void {
  try { localStorage.setItem(WIND_KEY, JSON.stringify(wind)); } catch { /* ignore */ }
  if (system) applyWind(system, wind);
}

const LIT_KEY = 'zd.living.lit';

/** Plants follow the scene's sun (Studio Lights) when this is on. On unless it was switched off. */
export function getBotanicalLit(): boolean {
  try { return localStorage.getItem(LIT_KEY) !== 'false'; } catch { return true; }
}

let lit = getBotanicalLit();
let litKey = '';

export function setBotanicalLit(on: boolean): void {
  lit = on;
  litKey = '';
  try { localStorage.setItem(LIT_KEY, String(on)); } catch { /* ignore */ }
}

/** Called every frame with the scene's light; only touches the plants when the light changed. */
export function syncBotanicalLight(light: { direction: { x: number; y: number; z: number }; color: string; intensity: number } | null | undefined): void {
  if (!system) return;
  const key = lit && light ? `${light.direction.x.toFixed(3)},${light.direction.y.toFixed(3)},${light.direction.z.toFixed(3)}|${light.color}|${light.intensity.toFixed(2)}` : 'off';
  if (key === litKey) return;
  litKey = key;
  system.setSceneSun(lit && !!light, light?.direction, light?.color, (light?.intensity ?? 1.6) / 1.6);
}

function getSystem(): any {
  if (!system) {
    system = new BotanicalBrushSystem(null, {});
    applyWind(system, getBotanicalWind());
  }
  return system;
}

/** A near-empty geometry, so the ordinary stroke tube is not drawn under the plants. */
function carrierGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  return g;
}

/**
 * Put a rebuilt stroke tube on a mesh. A flower / plant stroke keeps its near-empty carrier instead,
 * so Push / Pinch / Inflate never bring the hidden base line back.
 */
export function setStrokeGeometry(mesh: THREE.Mesh, geometry: THREE.BufferGeometry): void {
  mesh.geometry.dispose();
  if (mesh.userData?.botanicalId) {
    geometry.dispose();
    mesh.geometry = carrierGeometry();
  } else {
    mesh.geometry = geometry;
  }
}

/** Hide the ordinary stroke and grow the chosen variety from its points. */
export function attachBotanical(
  mesh: THREE.Mesh,
  points: StrokePoint[],
  settings: BrushSettings,
  strokeId: string,
  grow: boolean
): void {
  if (!isBotanical(settings) || points.length === 0) return;
  const sys = getSystem();
  // Owner 2026-11-28 ('plants grow sideways', 'dark shadow smudges'): plants always grow straight up. The drawn
  // point's normal faces the sheet or the camera when drawing on an upright sheet or in the air, and the plants and
  // their ground shadows then stuck out sideways from it.
  const pts = points.map((p) => ({
    position: new THREE.Vector3(p.position.x, p.position.y, p.position.z),
    normal: new THREE.Vector3(0, 1, 0),
  }));
  // A stroke that goes up and down (drawn on an upright sheet or in the air) gets no ground patch: the strip followed
  // the line and stood up like a green wall. Grass Ground is only the patch, so it always keeps it.
  let yMin = Infinity, yMax = -Infinity, xzLen = 0;
  for (let i = 0; i < pts.length; i++) {
    const y = pts[i].position.y; if (y < yMin) yMin = y; if (y > yMax) yMax = y;
    if (i) xzLen += Math.hypot(pts[i].position.x - pts[i - 1].position.x, pts[i].position.z - pts[i - 1].position.z);
  }
  const notFlat = yMax - yMin > 0.08 && yMax - yMin > xzLen * 0.25 && settings.botanicalVariety !== 'grass_ground';
  if (pts.length === 1) pts.push({ position: pts[0].position.clone().add(new THREE.Vector3(0.001, 0, 0)), normal: pts[0].normal.clone() });
  const size = Math.max(0.25, (settings.size ?? 0.05) / 0.05);
  const group: THREE.Object3D | undefined = (() => {
    const res = sys.paintStrokeByMode(settings.botanicalVariety, pts, {
      id: 'bot_' + strokeId,
      seed: settings.botanicalSeed,
      size,
      // Only pass what was chosen: an undefined value would wipe the generator's own default.
      ...(settings.botanicalPalette ? { palette: settings.botanicalPalette } : {}),
      ...(settings.botanicalLook ? { look: settings.botanicalLook } : {}),
      ...(settings.botanicalWater ? { waterMode: settings.botanicalWater } : {}),
      ...(settings.botanicalBank ? { bankPlants: settings.botanicalBank } : {}),
      ...(Number.isFinite(settings.botanicalDensity) ? { density: settings.botanicalDensity } : {}),
      ...(Number.isFinite(settings.botanicalGrowth) ? { growthSpeed: settings.botanicalGrowth } : {}),
      initialGrowth: grow ? 0 : 1,
      ...(notFlat ? { ground: false } : {}),
    });
    return res?.group ?? sys.strokes.get('bot_' + strokeId)?.group;
  })();
  if (!group) return;
  group.parent?.remove(group);
  group.traverse((o) => {
    o.raycast = () => {};
  });
  mesh.geometry.dispose();
  mesh.geometry = carrierGeometry();
  mesh.add(group);
  makeFast(group, settings.botanicalVariety ?? '', size);
  mesh.userData.botanicalId = 'bot_' + strokeId;
  live.add('bot_' + strokeId);
  wakeBotanical();
}

/**
 * Grow a plant line again along new points, on the same mesh. The points are in the world; the mesh keeps its own
 * place, turn and size (from the gizmo), so a resized plant stays resized.
 */
export function regrowBotanical(mesh: THREE.Mesh, points: StrokePoint[], settings: BrushSettings, strokeId: string): void {
  disposeBotanical(mesh);
  [...mesh.children].forEach((child) => mesh.remove(child));
  mesh.updateWorldMatrix(true, false);
  const inverse = mesh.matrixWorld.clone().invert();
  const local = points.map((p) => ({ ...p, position: p.position.clone().applyMatrix4(inverse) }));
  attachBotanical(mesh, local, settings, strokeId, false);
  mesh.updateMatrixWorld(true);
}

/**
 * Tap to select (owner 2026-11-30, 'tap to select is still broken'): what shows of a plant or water line can be far
 * from the drawn line (the middle of a lake, a flower head). Returns how far along the ray the nearest part that can
 * be seen is, or null. The parts ignore ordinary rays (so drawing never lands on them), hence the direct calls.
 */
export function shownPlantDistance(mesh: THREE.Object3D, raycaster: THREE.Raycaster, surfacesOnly = false): number | null {
  let best: number | null = null;
  const hits: THREE.Intersection[] = [];
  mesh.updateWorldMatrix(true, true);
  mesh.children.forEach((child) => child.traverseVisible((o) => {
    const part = o as THREE.Mesh;
    // Not the water's colourless helper copy.
    if (!part.isMesh || (part.material as THREE.Material).colorWrite === false) return;
    if (surfacesOnly && (part as THREE.InstancedMesh).isInstancedMesh) return;
    hits.length = 0;
    const cast = (part as THREE.InstancedMesh).isInstancedMesh ? THREE.InstancedMesh.prototype.raycast : THREE.Mesh.prototype.raycast;
    cast.call(part as THREE.InstancedMesh, raycaster, hits);
    const { attributes } = part.geometry;
    const water = attributes.aWaterData;
    const colour = attributes.color;
    const growth = attributes.aInstGrowth;
    const ground = colour?.itemSize === 4;
    for (const hit of hits) {
      const face = hit.face;
      // Dry land round the water, the faded rim of a ground patch and plants a bank holds back are not on screen.
      if (water && face && water.getX(face.a) + water.getX(face.b) + water.getX(face.c) < 0) continue;
      if (ground && face && colour.getW(face.a) + colour.getW(face.b) + colour.getW(face.c) < 0.75) continue;
      if (growth && hit.instanceId !== undefined && growth.getX(hit.instanceId) >= 2) continue;
      // A ground patch lies under everything, also under water that sits a hair lower than its bumps.
      const distance = hit.distance + (ground ? 0.05 : 0);
      if (best === null || distance < best) best = distance;
    }
  }));
  return best;
}

export function disposeBotanical(mesh: THREE.Object3D): void {
  const id = mesh.userData?.botanicalId as string | undefined;
  if (!id || !system) return;
  system.removeStroke(id);
  live.delete(id);
}

// Owner 2026-11-21: plants stop swaying a few seconds after the last touch, so a drawing with a flower can rest
// (saves battery). Growth always finishes first; any touch, click, wheel or key wakes the wind again.
const REST_AFTER_MS = 4000;
let lastTouch = typeof performance !== 'undefined' ? performance.now() : 0;
let touchHooked = false;
function hookTouch(): void {
  if (touchHooked || typeof window === 'undefined') return;
  touchHooked = true;
  const wake = () => { lastTouch = performance.now(); };
  for (const t of ['pointerdown', 'pointermove', 'wheel', 'keydown']) window.addEventListener(t, wake, { passive: true, capture: true });
}
/** Wake the plants (wind starts again) as if the screen was touched. */
export function wakeBotanical(): void { lastTouch = performance.now(); }

/** Owner 2026-11-30 ('water needs to move'): true while water or rain is in the drawing; the app then keeps drawing
 * frames (at the calm 30 a second) even after the plants have gone to rest. */
export function hasMovingWater(): boolean {
  if (!system) return false;
  for (const id of live) { const t = system.strokes.get(id)?.type; if (t === 'toon_water' || t === 'rain') return true; }
  return false;
}
let lastWaterTick = 0;

/** Per-frame growth and wind. Returns true while plants are growing or swaying. allowRest: stop the wind after REST_AFTER_MS without touch (app only; the sandboxes keep it moving). Water and rain never rest. */
export function updateBotanical(dtSeconds: number, allowRest = false): boolean {
  if (!system || live.size === 0) return false;
  // Owner 2026-11-20 (S6 Lite re-test with the biplane): a plant whose line left the scene without disposeBotanical
  // (e.g. its drawing was replaced by opening another project) stayed in `live`, so this returned true every frame and
  // the app redrew non-stop (still view 43 fps instead of resting). Drop plants that are no longer under a Scene.
  if (++pruneTick % 30 === 0) {
    for (const id of [...live]) {
      let o: THREE.Object3D | null | undefined = system.strokes.get(id)?.group;
      while (o?.parent) o = o.parent;
      if (!o || !(o as THREE.Scene).isScene) { system.removeStroke(id); live.delete(id); }
    }
    if (live.size === 0) return false;
  }
  // Bank brush: plants make way for water drawn, moved or removed since the last frame.
  const banksChanged: boolean = system.syncBanks();
  // The app skips frames while idle, so its water clock follows real time; test pages and recorders step it by dt.
  const now = performance.now();
  if (!system.isFrozen) waterClock.value += allowRest ? Math.min(0.1, Math.max(0, (now - lastWaterTick) / 1000)) : dtSeconds;
  lastWaterTick = now;
  if (allowRest) {
    hookTouch();
    if (performance.now() - lastTouch > REST_AFTER_MS) {
      let growing = false;
      for (const id of live) { const g = system.strokes.get(id)?.growth; if (typeof g === 'number' && g < 1) { growing = true; break; } }
      if (!growing) return banksChanged;
    }
  }
  system.update(dtSeconds);
  return true;
}
let pruneTick = 0;
