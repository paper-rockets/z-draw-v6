// Lights the owner adds to the scene (bulb, spot, sun, neon, candle). Ported from the light-demos/demo-B
// design: shared geometry, no per-frame work, and a cap on how many lights run at once so a phone stays cool.
// Lit (Shaded) lines and models react to these because they are ordinary three.js lights.
import * as THREE from 'three';
import type { QualityProfile } from '../utils/deviceProfile';

export type AddedLightType = 'bulb' | 'spot' | 'sun' | 'neon' | 'candle';

export interface AddedLightInfo {
  id: number;
  type: AddedLightType;
  label: string;
  on: boolean;
  brightness: number;
  color: string;
  x: number;
  y: number;
  z: number;
  /** Size of the glowing dot and its halo (1 = normal). Owner 2026-11-14. */
  size: number;
  /** How far the light spreads: reach of a bulb, candle and neon, the cone and distance of a spot (1 = normal). */
  scale: number;
  /** 0 = hard edge, 1 = very soft (spot edge, halo and floor pool). Default 0.5. */
  softness: number;
  /** 0 = narrow, direct light, 1 = light that spreads evenly (slower fall-off). Default 0.5. */
  diffuse: number;
  /** Strength of the glow round the dot, 0 to 2 (default 1). */
  glow: number;
  /** Strength of the light pool on the floor, 0 to 2 (default 1). */
  floor: number;
  /** Show the glowing bulb dot. Off = only the light is seen; the light can still be tapped to edit. Owner 2026-11-14. */
  bulb: boolean;
  /** Which way a spotlight or sun points: angle away from straight down, 0 to 150 degrees. */
  aimTilt: number;
  /** Which way a spotlight or sun points round the compass, 0 to 360 degrees. */
  aimTurn: number;
}

/** Fired on window whenever a light changes (the Scene tab sliders listen, so a drag shows there too). */
export const ADDED_LIGHTS_EVENT = 'zd:added-lights';

export const ADDED_LIGHT_LABELS: Record<AddedLightType, string> = {
  bulb: 'Light bulb',
  spot: 'Spotlight',
  sun: 'Sun lamp',
  neon: 'Neon tube',
  candle: 'Candle',
};

const DEFAULT_COLOR: Record<AddedLightType, string> = {
  bulb: '#ffaa55', spot: '#eef4ff', sun: '#fff6e0', neon: '#44ddff', candle: '#ff8833',
};

interface Entry {
  info: AddedLightInfo;
  light: THREE.Light;
  target: THREE.Object3D | null;
  marker: THREE.Mesh;
  /** Soft glow round the dot, and a pool of light on the floor: the backdrop and plain (Flat) lines
   *  do not react to real lights, so without these an added light looked like it did nothing. */
  glow: THREE.Sprite;
  pool: THREE.Mesh;
  /** Neon tube: two more point lights and two more glow dots, so the light comes from the whole tube. */
  extraLights: THREE.PointLight[];
  extraGlows: THREE.Sprite[];
  /** Arrow showing where a spotlight or sun points; seen only while its menu is open. */
  aimLine: THREE.Line | null;
}

/** White centre fading to clear; tinted per light through the material colour. */
function makeSoftDot(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const FLOOR_Y = -1.19;

export class AddedLights {
  private entries: Entry[] = [];
  private nextId = 1;
  private readonly root = new THREE.Group();
  private readonly markerGeo = new THREE.SphereGeometry(0.12, 10, 8);
  private drag: { entry: Entry; plane: THREE.Plane; offset: THREE.Vector3 } | null = null;
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly hit = new THREE.Vector3();
  private readonly projected = new THREE.Vector3();
  private readonly softDot = makeSoftDot();
  private readonly poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private readonly neonGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.9, 8).rotateZ(Math.PI / 2);

  /** Called after every change the owner makes (studioEngine hooks the autosave here). */
  onChange?: () => void;
  private restoring = false;

  constructor(
    private readonly lightsRoot: THREE.Group,
    private readonly markerRoot: THREE.Group,
    private readonly profile: QualityProfile,
    private readonly onDirty: () => void,
  ) {
    this.root.name = 'AddedLights';
    this.lightsRoot.add(this.root);
  }

  /** Phones on the simple tier run 2 lights, others 4. */
  maxLights(): number {
    return this.profile.materialTier === 'simple' ? 2 : 4;
  }

  list(): AddedLightInfo[] {
    return this.entries.map((e) => ({ ...e.info }));
  }

  add(type: AddedLightType): { ok: boolean; reason?: string } {
    if (this.entries.length >= this.maxLights()) {
      return { ok: false, reason: `Limit reached: ${this.maxLights()} added lights on this device.` };
    }
    const id = this.nextId++;
    const info: AddedLightInfo = {
      id, type, label: ADDED_LIGHT_LABELS[type], on: true,
      brightness: type === 'candle' ? 0.9 : 1.4,
      color: DEFAULT_COLOR[type],
      x: (this.entries.length % 4) * 1.1 - 1.5,
      y: type === 'sun' ? 4.2 : 1.2,
      z: 0.8,
      size: 1,
      scale: 1,
      softness: 0.5,
      diffuse: 0.5,
      glow: 1,
      floor: 1,
      bulb: true,
      aimTilt: 0,
      aimTurn: 0,
    };
    let light: THREE.Light;
    let target: THREE.Object3D | null = null;
    if (type === 'spot') {
      const spot = new THREE.SpotLight(info.color, info.brightness * 40, 14, THREE.MathUtils.degToRad(40), 0.4, 1.5);
      target = spot.target;
      light = spot;
    } else if (type === 'sun') {
      const sun = new THREE.DirectionalLight(info.color, info.brightness);
      target = sun.target;
      light = sun;
    } else {
      const range = type === 'candle' ? 5 : 10;
      light = new THREE.PointLight(info.color, info.brightness * 12, range, 1.6);
    }
    const marker = new THREE.Mesh(type === 'neon' ? this.neonGeo : this.markerGeo, new THREE.MeshBasicMaterial({ color: info.color }));
    marker.name = 'AddedLightMarker';
    const additive = { map: this.softDot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false };
    const glow = new THREE.Sprite(new THREE.SpriteMaterial(additive));
    glow.name = 'AddedLightGlow';
    const pool = new THREE.Mesh(this.poolGeo, new THREE.MeshBasicMaterial(additive));
    pool.name = 'AddedLightPool';
    pool.renderOrder = -1;
    this.markerRoot.add(glow, pool);
    const extraLights: THREE.PointLight[] = [];
    const extraGlows: THREE.Sprite[] = [];
    if (type === 'neon') {
      for (let k = 0; k < 2; k++) {
        const extra = new THREE.PointLight(info.color, info.brightness * 12, 10, 1.6);
        extraLights.push(extra);
        this.root.add(extra);
        const g = new THREE.Sprite(new THREE.SpriteMaterial(additive));
        g.name = 'AddedLightGlow';
        extraGlows.push(g);
        this.markerRoot.add(g);
      }
    }
    let aimLine: THREE.Line | null = null;
    if (type === 'spot' || type === 'sun') {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -1, 0)]);
      aimLine = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: info.color, depthTest: false, transparent: true }));
      aimLine.name = 'AddedLightAim';
      aimLine.renderOrder = 10;
      aimLine.visible = false;
      aimLine.frustumCulled = false;
      this.markerRoot.add(aimLine);
    }
    const entry: Entry = { info, light, target, marker, glow, pool, extraLights, extraGlows, aimLine };
    this.root.add(light);
    if (target) this.root.add(target);
    this.markerRoot.add(marker);
    this.entries.push(entry);
    this.apply(entry);
    this.changed();
    return { ok: true };
  }

  update(id: number, patch: Partial<Pick<AddedLightInfo, 'on' | 'brightness' | 'color' | 'x' | 'y' | 'z' | 'size' | 'scale' | 'softness' | 'diffuse' | 'glow' | 'floor' | 'bulb' | 'aimTilt' | 'aimTurn'>>): void {
    const entry = this.entries.find((e) => e.info.id === id);
    if (!entry) return;
    Object.assign(entry.info, patch);
    this.apply(entry);
    this.changed();
  }

  /** Makes a copy of a light with the same settings, a little to the side. Returns the new id, or the reason it could not. */
  duplicate(id: number): { ok: boolean; id?: number; reason?: string } {
    const source = this.entries.find((e) => e.info.id === id);
    if (!source) return { ok: false, reason: 'Light not found.' };
    const made = this.add(source.info.type);
    if (!made.ok) return made;
    const copy = this.entries[this.entries.length - 1].info;
    const { id: _id, type: _type, label: _label, ...settings } = source.info;
    this.update(copy.id, { ...settings, x: source.info.x + 0.6 });
    return { ok: true, id: copy.id };
  }

  remove(id: number): void {
    const i = this.entries.findIndex((e) => e.info.id === id);
    if (i < 0) return;
    const [entry] = this.entries.splice(i, 1);
    this.dispose(entry);
    this.changed();
  }

  clear(): void {
    if (this.entries.length === 0) return;
    this.entries.splice(0).forEach((e) => this.dispose(e));
    this.drag = null;
    this.changed();
  }

  /** The light whose marker is within radiusPx of the tap on screen, nearest first. */
  pick(ndcX: number, ndcY: number, camera: THREE.Camera, viewW: number, viewH: number, radiusPx: number): number | null {
    let best: number | null = null;
    let bestD = radiusPx;
    for (const e of this.entries) {
      // A light with its bulb hidden (or switched off) can still be tapped where it is, so it can be edited.
      this.projected.copy(e.marker.position).project(camera);
      if (this.projected.z > 1) continue;
      const d = Math.hypot((this.projected.x - ndcX) * 0.5 * viewW, (this.projected.y - ndcY) * 0.5 * viewH);
      if (d < bestD) { bestD = d; best = e.info.id; }
    }
    return best;
  }

  /** Starts moving a light with the finger: it slides on a flat sheet facing the camera through the light. */
  beginDrag(id: number, ndcX: number, ndcY: number, camera: THREE.Camera): boolean {
    const entry = this.entries.find((e) => e.info.id === id);
    if (!entry) return false;
    const normal = new THREE.Vector3();
    camera.getWorldDirection(normal);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, entry.marker.position);
    this.ndc.set(ndcX, ndcY);
    this.ray.setFromCamera(this.ndc, camera);
    if (!this.ray.ray.intersectPlane(plane, this.hit)) return false;
    this.drag = { entry, plane, offset: entry.marker.position.clone().sub(this.hit) };
    return true;
  }

  dragTo(ndcX: number, ndcY: number, camera: THREE.Camera): void {
    if (!this.drag) return;
    this.ndc.set(ndcX, ndcY);
    this.ray.setFromCamera(this.ndc, camera);
    if (!this.ray.ray.intersectPlane(this.drag.plane, this.hit)) return;
    this.hit.add(this.drag.offset);
    this.update(this.drag.entry.info.id, { x: this.hit.x, y: Math.max(-1.1, this.hit.y), z: this.hit.z });
  }

  endDrag(): void {
    this.drag = null;
  }

  isDragging(): boolean {
    return this.drag !== null;
  }

  private dispose(entry: Entry): void {
    this.root.remove(entry.light);
    if (entry.target) this.root.remove(entry.target);
    this.markerRoot.remove(entry.marker, entry.glow, entry.pool, ...entry.extraGlows);
    entry.extraLights.forEach((l) => this.root.remove(l));
    entry.extraGlows.forEach((g) => g.material.dispose());
    if (entry.aimLine) { this.markerRoot.remove(entry.aimLine); entry.aimLine.geometry.dispose(); (entry.aimLine.material as THREE.Material).dispose(); }
    (entry.marker.material as THREE.Material).dispose();
    entry.glow.material.dispose();
    (entry.pool.material as THREE.Material).dispose();
  }

  /** What a project file keeps: one entry per light. */
  exportState(): AddedLightInfo[] {
    return this.list();
  }

  /** Replaces all added lights with the saved ones (missing or bad data = no lights). */
  importState(saved: unknown): void {
    this.restoring = true;
    try {
      this.clear();
      if (!Array.isArray(saved)) return;
      for (const raw of saved) {
        const l = raw as Partial<AddedLightInfo>;
        if (!l || !l.type || !(l.type in ADDED_LIGHT_LABELS)) continue;
        if (l.type === 'neon') continue; // Neon tubes were removed (owner 2026-11-14); old saves just drop them.
        if (!this.add(l.type).ok) break;
        const added = this.entries[this.entries.length - 1].info.id;
        const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
        const cur = this.entries[this.entries.length - 1].info;
        this.update(added, {
          on: l.on !== false,
          brightness: num(l.brightness, cur.brightness),
          color: typeof l.color === 'string' && /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : cur.color,
          x: num(l.x, cur.x), y: num(l.y, cur.y), z: num(l.z, cur.z),
          size: Math.max(0.3, Math.min(3, num(l.size, 1))), scale: Math.max(0.3, Math.min(3, num(l.scale, 1))),
          softness: Math.max(0, Math.min(1, num(l.softness, 0.5))), diffuse: Math.max(0, Math.min(1, num(l.diffuse, 0.5))),
          glow: Math.max(0, Math.min(2, num(l.glow, 1))), floor: Math.max(0, Math.min(2, num(l.floor, 1))),
          bulb: l.bulb !== false,
          aimTilt: Math.max(0, Math.min(150, num(l.aimTilt, 0))), aimTurn: Math.max(0, Math.min(360, num(l.aimTurn, 0))),
        });
      }
    } finally {
      this.restoring = false;
    }
  }

  private changed(): void {
    this.onDirty();
    if (!this.restoring) this.onChange?.();
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(ADDED_LIGHTS_EVENT));
  }

  private editingId: number | null = null;

  /** The light whose menu is open: its bulb and aim arrow show even when the bulb is hidden. */
  setEditing(id: number | null): void {
    this.editingId = id;
    this.entries.forEach((e) => this.apply(e));
  }

  /** The unit direction a spotlight or sun points (tilt 0 = straight down). */
  aimDirection(info: AddedLightInfo, out = new THREE.Vector3()): THREE.Vector3 {
    const t = THREE.MathUtils.degToRad(info.aimTilt);
    const yaw = THREE.MathUtils.degToRad(info.aimTurn);
    return out.set(Math.sin(t) * Math.sin(yaw), -Math.cos(t), Math.sin(t) * Math.cos(yaw));
  }

  private readonly aimDir = new THREE.Vector3();

  private apply(entry: Entry): void {
    const { info, light, marker } = entry;
    const editing = this.editingId === info.id;
    const small = info.type === 'candle' ? 0.35 : 1; // a candle flame is tiny
    const scale = info.type === 'spot' ? 60 : info.type === 'sun' ? 2.5 : info.type === 'neon' ? 14 : 25;
    light.visible = info.on;
    light.intensity = info.brightness * scale;
    (light as THREE.Light & { color: THREE.Color }).color.set(info.color);
    light.position.set(info.x, info.y, info.z);
    const aim = this.aimDirection(info, this.aimDir);
    if (entry.target) entry.target.position.set(info.x + aim.x * 3, info.y + aim.y * 3, info.z + aim.z * 3);
    marker.position.set(info.x, info.y, info.z);
    marker.scale.setScalar(info.size * small);
    marker.visible = info.on && (info.bulb || editing);
    (marker.material as THREE.MeshBasicMaterial).color.set(info.color);
    const glowSize = (info.type === 'candle' ? 0.22 : info.type === 'neon' ? 1.1 : 1.0) * (0.5 + info.brightness * 0.35) * info.size * (0.7 + info.softness * 0.6);
    entry.glow.position.copy(marker.position);
    entry.glow.scale.set(glowSize, glowSize, 1);
    entry.glow.material.color.set(info.color).multiplyScalar(info.glow);
    entry.glow.visible = info.on && info.bulb;
    // Neon tube: the light and the glow run along the whole tube (it lies along the X direction, 0.9 long).
    const half = 0.45 * info.size;
    entry.extraLights.forEach((l, k) => {
      l.visible = info.on;
      l.intensity = info.brightness * scale;
      l.color.set(info.color);
      l.position.set(info.x + (k === 0 ? -half : half), info.y, info.z);
      l.decay = 2.2 - info.diffuse * 1.4;
      l.distance = 10 * info.scale;
    });
    entry.extraGlows.forEach((g, k) => {
      g.position.set(info.x + (k === 0 ? -half : half), info.y, info.z);
      g.scale.set(glowSize, glowSize, 1);
      g.material.color.set(info.color).multiplyScalar(info.glow);
      g.visible = info.on && info.bulb;
    });
    // Floor pool: wider and fainter the higher the light. A spotlight and the sun land where they point.
    const height = Math.max(0.2, info.y - FLOOR_Y);
    let poolX = info.x;
    let poolZ = info.z;
    let reach = height;
    let poolOk = true;
    if (info.type === 'spot' || info.type === 'sun') {
      if (aim.y < -0.05) {
        reach = (FLOOR_Y - info.y) / aim.y;
        poolX = info.x + aim.x * reach;
        poolZ = info.z + aim.z * reach;
      } else poolOk = false;
    }
    const base = info.type === 'spot' ? reach * 1.1 : info.type === 'sun' ? 14 : height * 1.6 + 0.6;
    const poolSize = base * info.scale * (0.8 + info.softness * 0.4) * (info.type === 'candle' ? 0.4 : 1);
    // Scale = how much surface the light covers.
    // Diffuse = how evenly the light spreads (slower fall-off); Softness = the soft edge of a spot.
    if (light instanceof THREE.PointLight || light instanceof THREE.SpotLight) light.decay = 2.2 - info.diffuse * 1.4;
    if (light instanceof THREE.SpotLight) light.penumbra = 0.1 + info.softness * 0.9;
    if (light instanceof THREE.PointLight) light.distance = (info.type === 'candle' ? 2.5 : 10) * info.scale;
    if (light instanceof THREE.SpotLight) { light.distance = 14 * info.scale; light.angle = Math.min(THREE.MathUtils.degToRad(80), THREE.MathUtils.degToRad(40) * info.scale); }
    const strength = Math.min(1, info.brightness * 0.9 / Math.max(1, (info.type === 'sun' ? 2 : height) * 0.6)) * info.floor * (1.15 - info.softness * 0.3);
    entry.pool.position.set(poolX, FLOOR_Y, poolZ);
    // The neon pool is a long strip under the tube.
    entry.pool.scale.set(poolSize + (info.type === 'neon' ? half * 2 : 0), 1, poolSize);
    (entry.pool.material as THREE.MeshBasicMaterial).color.set(info.color).multiplyScalar(strength);
    entry.pool.visible = info.on && poolOk;
    if (entry.aimLine) {
      const pos = entry.aimLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      pos.setXYZ(0, info.x, info.y, info.z);
      pos.setXYZ(1, info.x + aim.x * 1.4, info.y + aim.y * 1.4, info.z + aim.z * 1.4);
      pos.needsUpdate = true;
      (entry.aimLine.material as THREE.LineBasicMaterial).color.set(info.color);
      entry.aimLine.visible = info.on && editing;
    }
  }
}
