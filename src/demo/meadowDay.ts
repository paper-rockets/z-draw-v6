// Owner 2026-12-01 ('can you add a sandbox and make it more realistic, more game ready, add time of day, morning, noon, dusk and
// night with fireflies'): a living meadow you can look around in and plant in. Sandbox only. The plants are the ones of
// plant-sets.html; the light is in dayLight.ts.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { applyBotanicalBrush } from '../presets/botanicalBrushes';
import { attachBotanical, disposeBotanical, updateBotanical, setBotanicalWind, getBotanicalWind, shownPlantDistance } from '../core/botanicalStrokes';
import { fastPlants, makeFast } from '../core/botanicalFast';
import { lightShape, grassColour } from '../../botanical-brush/LightMeadow.js';
import { MeadowBucket, createRng } from '../../botanical-brush/SummerMeadowBrush.js';
import { createToonMeadowMaterial } from '../../botanical-brush/ToonWildflowerField.js';
import { ownWind, sunflowerGaze } from '../../botanical-brush/PlantLayout.js';
import type { BrushSettings, StrokePoint } from '../types';
import { KINDS, type Kind } from './plantLists';
import { day, setClock, lightPlant, treeMaterial, FIREFLY_LIGHTS } from './dayLight';
import { FLAT, hill, buildSky, buildGround } from './meadowLand';

const params = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const view = $('view');
const phone = Math.min(window.innerWidth, window.innerHeight) < 600;
fastPlants.on = true; fastPlants.lod = true;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.info.autoReset = false;
let sharp = Math.min(window.devicePixelRatio, phone ? 1.6 : 2);
renderer.setPixelRatio(sharp);
view.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, 1, 0.05, 400);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = 1.53; controls.minDistance = 0.6; controls.maxDistance = 22;

// ---- sky, ground, trees ----
// the land itself is in meadowLand.ts, shared with the Plant Sets page
const sky = buildSky(); scene.add(sky);
scene.add(buildGround());
// owner 2026-12-01 'remove trees': hidden (the code stays); ?trees=1 shows them again
if (params.get('trees') === '1') { // trees on the hills, in little groups
  const rng = createRng(91), pos: number[] = [], nor: number[] = [], ao: number[] = [], tint: number[] = [];
  const put = (g: THREE.BufferGeometry, shade: (y: number) => number, colour: THREE.Color) => { const n = g.index ? g.toNonIndexed() : g, p = n.attributes.position; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.attributes.normal.getX(i), n.attributes.normal.getY(i), n.attributes.normal.getZ(i)); ao.push(shade(p.getY(i))); tint.push(colour.r, colour.g, colour.b); } };
  put(new THREE.CylinderGeometry(0.1, 0.17, 1.5, 6).translate(0, 0.75, 0), (y) => 0.5 + 0.2 * y, new THREE.Color(0.16, 0.1, 0.06));
  for (const [x, y, z, r] of [[0, 2.5, 0, 1.05], [0.7, 2.05, 0.2, 0.78], [-0.68, 2.1, -0.15, 0.8], [0.1, 2.05, 0.7, 0.74], [-0.05, 2.15, -0.7, 0.76], [0.2, 3.2, 0.1, 0.66]]) {
    const g = new THREE.IcosahedronGeometry(r, 2), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + 0.14 * Math.sin(v.x * 9 + y) * Math.sin(v.y * 8 + x * 3) * Math.sin(v.z * 9 + z * 5); p.setXYZ(i, v.x * k + x, v.y * k * 0.9 + y, v.z * k + z); }
    const nm = g.attributes.normal; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).sub(new THREE.Vector3(x * 0.45, y * 0.9, z * 0.45)).normalize(); nm.setXYZ(i, v.x, v.y, v.z); }
    put(g, (h) => THREE.MathUtils.clamp(0.4 + (h - 1.3) * 0.28, 0.4, 1), new THREE.Color(0.075, 0.15, 0.04));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aAo', new THREE.Float32BufferAttribute(ao, 1)); g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 3));
  const n = phone ? 46 : 76, trees = new THREE.InstancedMesh(g, treeMaterial(), n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i / 4) * 1.27 + rng() * 0.22, side = Math.abs(Math.atan2(Math.cos(a), -Math.sin(a)));
    // the sun comes up and goes down between the trees, not behind them
    const r = 20 + ((Math.floor(i / 4) * 7.3) % 44) + rng() * 5 + (side > 0.3 && side < 0.8 ? 34 : 0), x = Math.cos(a) * r, z = Math.sin(a) * r, s = 1.1 + rng() * 1.5;
    trees.setMatrixAt(i, m.compose(new THREE.Vector3(x, hill(x, z) - 0.1, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * 6.3), new THREE.Vector3(s * (0.9 + rng() * 0.3), s * (0.9 + rng() * 0.4), s)));
    trees.setColorAt(i, c.setRGB(0.8 + rng() * 0.5, 0.85 + rng() * 0.35, 0.75 + rng() * 0.3));
  }
  trees.computeBoundingSphere(); scene.add(trees);
}

// ---- a carpet of grass, in tiles: the ones out of view or far away cost little ----
const uTime = { value: 0 }, uWindDir = { value: new THREE.Vector3(0.94, 0, 0.34).normalize() }, uWindStrength = { value: 0.45 };
const carpet = new THREE.Group(); scene.add(carpet);
// owner 2026-12-01 'add toggle to turn off filler grass': Settings > Filler grass, or ?grass=0
carpet.visible = params.get('grass') !== '0';
{
  const own = { uTime, uWindDir, uWindStrength, uSunDirection: day.dayKeyDir, uSunColor: day.dayKey };
  const mat = ownWind(createToonMeadowMaterial(own, { value: 1 })) as THREE.ShaderMaterial; lightPlant(mat);
  // owner 2026-12-01 'draw call increases significantly': 5 m tiles instead of 2.5 m (about 20 pieces, not 72); thinning by distance is done per blade
  const rng = createRng(17), T = 5, N = 3, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), a = new THREE.Color();
  for (let tx = -N; tx < N; tx++) for (let tz = -N; tz < N; tz++) {
    const cx = (tx + 0.5) * T, cz = (tz + 0.5) * T, r = Math.hypot(cx, cz); if (r > 13) continue;
    const b = new MeadowBucket(), count = Math.round((phone ? 230 : 620) * 4);
    for (let i = 0; i < count; i++) {
      const x = cx + (rng() - 0.5) * T, z = cz + (rng() - 0.5) * T, far = Math.hypot(x, z);
      if (far > 13.2 || rng() < THREE.MathUtils.smoothstep(far, 5, 12.5) * 0.72) continue;
      const clump = 0.5 + 0.5 * Math.sin(x * 1.7 + Math.sin(z * 1.3) * 1.4) * Math.sin(z * 1.9 + Math.sin(x * 0.9));
      const h = 0.04 + 0.085 * clump * rng() + 0.03 * rng(), w = h * (1.0 + rng() * 0.7);
      grassColour(a, rng, clump); // the one grass shared with the meadows
      b.add(m.compose(new THREE.Vector3(x, -0.004, z), q.setFromEuler(e.set((rng() - 0.5) * 0.2, rng() * 6.3, (rng() - 0.5) * 0.2)), new THREE.Vector3(w, h, w)), a, a, a, 0, 0.01, 0.9, rng(), 0, 0, rng(), 0);
    }
    const tile = b.build(lightShape('grass'), mat, true); if (!tile) continue;
    const g = new THREE.Group(); g.add(tile); carpet.add(g); makeFast(g, 'grass', 0.4);
  }
}

// ---- plants ----
const holder = new THREE.Group(); scene.add(holder);
type Stroke = { mesh: THREE.Mesh; casters: Caster[]; pts: THREE.Vector3[] };
type Caster = { mesh: THREE.Mesh; own: THREE.Material; flat: THREE.Material };
const strokes: Stroke[] = [];
const settingsOf = (variety: string): BrushSettings => applyBotanicalBrush({ id: `hidden_${variety}`, name: variety, hint: '', variety, category: 'Meadow', defaultSize: 0.045, menuGroup: 'flowers' } as Parameters<typeof applyBotanicalBrush>[0], { opacity: 1 } as unknown as BrushSettings);
let count = 0;
function plant(variety: string, pts: THREE.Vector3[], seed: number, animate: boolean) {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ visible: false }));
  holder.add(mesh);
  attachBotanical(mesh, pts.map((position) => ({ position, normal: new THREE.Vector3(0, 1, 0) }) as unknown as StrokePoint), { ...settingsOf(variety), botanicalSeed: seed, botanicalDensity: 1, botanicalLook: 'toon' }, `meadow_day_${count++}`, animate);
  const flats = new Map<THREE.Material, THREE.Material>(), casters: Caster[] = [];
  mesh.traverse((o) => {
    const part = o as THREE.Mesh; if (!part.isMesh || part === mesh) return;
    if (part.name === 'meadow_ground') { part.visible = false; return; } // this page has its own ground
    const own = part.material as THREE.ShaderMaterial;
    if (!flats.has(own)) flats.set(own, lightPlant(own));
    part.layers.enable(1); casters.push({ mesh: part, own, flat: flats.get(own)! });
  });
  strokes.push({ mesh, casters, pts });
}
function remove(s: Stroke) {
  for (const f of new Set(s.casters.map((c) => c.flat))) f.dispose();
  disposeBotanical(s.mesh); s.mesh.geometry.dispose(); holder.remove(s.mesh); strokes.splice(strokes.indexOf(s), 1);
}
const line = (x0: number, z0: number, x1: number, z1: number, bend = 0.2) => Array.from({ length: 16 }, (_, i) => { const t = i / 15; return new THREE.Vector3(x0 + (x1 - x0) * t + Math.sin(t * Math.PI) * bend * (z1 - z0 || 0.3) * 0.5, 0, z0 + (z1 - z0) * t + Math.sin(t * Math.PI) * bend); });
let meadowSeed = 7;
/** The meadow you start with: low in front, high at the back, a clearing to stand in. */
function growMeadow() {
  while (strokes.length) remove(strokes[0]);
  const s = meadowSeed * 13;
  const beds: [string, number, number, number, number, number?][] = [
    ['light_meadow', -2.6, 1.7, -0.5, 1.5], ['light_alpine', 0.9, 1.6, 2.9, 1.9], ['light_spring', -3.9, 0.5, -2.0, 0.3], ['light_canada', 1.5, 0.35, 3.8, 0.4],
    ['light_toon', -1.3, 0.1, 0.8, 0.0], ['light_lavender', 2.6, -1.0, 5.4, -1.1], ['light_tulip', -5.6, -0.8, -2.9, -0.9], ['light_lupine', -1.9, -1.4, 0.2, -1.4],
    ['light_prairie', 0.6, -1.5, 2.6, -2.0], ['light_cottage', -5.2, -2.3, -2.6, -2.4],['light_autumn', 5.2, -2.6, 7.2, -2.2],
    ['light_harvest', -7.6, -2.8, -5.6, -3.2], ['light_moon', 4.6, 0.6, 6.4, 0.9], ['light_dandelion', -6.2, 1.2, -4.4, 1.4], ['light_bluewood', -4.4, -4.4, -2.0, -4.6], ['light_iris', 4.6, -4.6, 6.8, -4.6],
  ];
  const run = ++growing; let i = 0;
  const more = () => { if (run !== growing) return; const t0 = performance.now(); while (i < beds.length && performance.now() - t0 < 24) { const [v, a, b, c, d, e] = beds[i]; plant(v, line(a, b, c, d, e ?? 0.25), s + i++, true); } if (i < beds.length) window.setTimeout(more, 16); };
  more();
}
let growing = 0;

// ---- fireflies by night, drifting specks in the light by day: one draw ----
const FLIES = phone ? 90 : 170;
const flyBase = Array.from({ length: FLIES }, (_, i) => { const r = createRng(i * 31 + 5), a = r() * 6.283, d = 0.6 + Math.sqrt(r()) * 8.5; return new THREE.Vector4(Math.cos(a) * d, 0.12 + r() * r() * 1.25, Math.sin(a) * d * 0.8 - 1, r()); });
const flyAt = (b: THREE.Vector4, t: number, out: THREE.Vector3) => { const p = b.w * 91; return out.set(b.x + Math.sin(t * 0.31 + p) * 0.55 + Math.sin(t * 0.83 + p * 2.3) * 0.18, b.y + Math.sin(t * 0.47 + p * 1.7) * 0.16 + 0.08, b.z + Math.cos(t * 0.27 + p * 1.3) * 0.55 + Math.sin(t * 0.71 + p) * 0.16); };
const flyGlow = (b: THREE.Vector4, t: number) => { const x = 0.5 + 0.5 * Math.sin(t * (0.9 + b.w * 0.9) + b.w * 170); return x * x * (3 - 2 * x); };
const uFlies = { value: 1 };
{
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(flyBase.flatMap((b) => [b.x, b.y, b.z]), 3)); g.setAttribute('aOwn', new THREE.Float32BufferAttribute(flyBase.map((b) => b.w), 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { ...day, uFlies, uPx: { value: 800 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float aOwn; uniform float dayTime, dayNight, uPx; varying float vGlow, vOwn;
      void main() { float t = dayTime, p = aOwn * 91.0; vec3 q = position + vec3(sin(t * 0.31 + p) * 0.55 + sin(t * 0.83 + p * 2.3) * 0.18, sin(t * 0.47 + p * 1.7) * 0.16 + 0.08, cos(t * 0.27 + p * 1.3) * 0.55 + sin(t * 0.71 + p) * 0.16);
        float x = 0.5 + 0.5 * sin(t * (0.9 + aOwn * 0.9) + aOwn * 170.0); vGlow = x * x * (3.0 - 2.0 * x); vOwn = aOwn;
        vec4 v = viewMatrix * vec4(q, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = clamp(uPx * mix(0.012, 0.17, dayNight) / -v.z, 1.0, 90.0); }`,
    fragmentShader: `uniform float dayNight, uFlies; uniform vec3 dayKey; varying float vGlow, vOwn;
      void main() { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
        float halo = pow(1.0 - d, 3.2) * 0.42, core = smoothstep(0.16, 0.05, d);
        vec3 night = (mix(vec3(0.85, 1.0, 0.22), vec3(1.0, 0.82, 0.25), vOwn) * halo + vec3(1.0, 1.0, 0.75) * core) * vGlow * uFlies;
        vec3 mote = dayKey * (1.0 - d) * 0.1 * step(0.45, vOwn) * (0.4 + 0.6 * vGlow);
        gl_FragColor = vec4(mix(mote, night, dayNight), 1.0);
        #include <colorspace_fragment>
      }` }));
  m.frustumCulled = false; m.renderOrder = 5; scene.add(m);
  m.onBeforeRender = () => { (m.material as THREE.ShaderMaterial).uniforms.uPx.value = renderer.domElement.height; };
}

// ---- shadows: the plants seen from the sun (or the moon), as one depth picture ----
const SHADOW = phone ? 1024 : 2048, REACH = phone ? 4.6 : 6.4;
const shadow = new THREE.WebGLRenderTarget(SHADOW, SHADOW, { depthTexture: new THREE.DepthTexture(SHADOW, SHADOW, THREE.UnsignedIntType) });
day.dayShadowMap.value = shadow.depthTexture;
const lamp = new THREE.OrthographicCamera(-REACH, REACH, REACH, -REACH, 1, 40); lamp.layers.set(1);
const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), focus = new THREE.Vector3(), ahead = new THREE.Vector3(), inv = new THREE.Matrix4(), turn = new THREE.Matrix4();
let shadowsOn = params.get('shadows') !== '0';
function drawShadows() {
  day.dayShadowOn.value = shadowsOn ? 1 : 0; if (!shadowsOn) return;
  // what you look at, moved in whole steps of the picture so the edges do not crawl
  camera.getWorldDirection(ahead); focus.copy(camera.position).addScaledVector(ahead.setY(0).normalize(), Math.min(REACH * 0.75, camera.position.distanceTo(controls.target) + 1)).setY(0.3);
  turn.lookAt(day.dayKeyDir.value, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)); inv.copy(turn).invert(); focus.applyMatrix4(inv);
  const step = (REACH * 2) / SHADOW; focus.set(Math.round(focus.x / step) * step, Math.round(focus.y / step) * step, focus.z).applyMatrix4(turn);
  lamp.position.copy(focus).addScaledVector(day.dayKeyDir.value, 20); lamp.lookAt(focus); lamp.updateMatrixWorld();
  day.dayShadowMatrix.value.copy(bias).multiply(lamp.projectionMatrix).multiply(lamp.matrixWorldInverse);
  for (const s of strokes) for (const c of s.casters) c.mesh.material = c.flat;
  renderer.setRenderTarget(shadow); renderer.clear(); renderer.render(scene, lamp); renderer.setRenderTarget(null);
  for (const s of strokes) for (const c of s.casters) c.mesh.material = c.own;
}

// ---- the clock ----
const HOURS: Record<string, number> = { morning: 6.7, noon: 12.5, dusk: 18.7, night: 22.5 };
let hour = Number(params.get('hour') ?? HOURS[params.get('time') ?? 'morning'] ?? 6.7), goal: number | null = null, playing = params.get('play') === '1';
setClock(hour);
const gazeTo = new THREE.Vector3();
function tick(dt: number) {
  if (goal !== null) { const left = goal - hour; hour += Math.sign(left) * Math.min(Math.abs(left), dt * Math.max(0.5, Math.abs(left) * 1.9)); if (Math.abs(goal - hour) < 0.02) { hour = goal; goal = null; } } else if (playing) hour += dt * (24 / 90);
  if (hour >= 24) { hour -= 24; if (goal !== null) goal -= 24; }
  setClock(hour);
  // Sunflowers: follow the sun with a little delay; after sunset they sink and turn back to where it will come up.
  if (day.daySunDir.value.y > 0.02) gazeTo.copy(day.daySunDir.value).setY(Math.min(0.3, day.daySunDir.value.y * 0.35 + 0.08)); // real heads face sideways, only a little up (owner side-view pictures 2026-12-01) else gazeTo.set(0.9, 0.02, -0.5);
  const a = Math.atan2(sunflowerGaze.value.x, sunflowerGaze.value.z), b = Math.atan2(gazeTo.x, gazeTo.z), d = Math.atan2(Math.sin(b - a), Math.cos(b - a)), k = 1 - Math.exp(-dt * (day.daySunDir.value.y > 0.02 ? 1.6 : 0.7));
  const y = THREE.MathUtils.lerp(sunflowerGaze.value.y, gazeTo.normalize().y, k), w = Math.sqrt(Math.max(0, 1 - y * y));
  sunflowerGaze.value.set(Math.sin(a + d * k) * w, y, Math.cos(a + d * k) * w);
  const h = Math.floor(hour), m = Math.floor((hour - h) * 60), text = `${h}:${String(m).padStart(2, '0')}`;
  if ($('clockValue').textContent !== text) { $('clockValue').textContent = text; if (document.activeElement !== $('clock') || playing || goal !== null) ($('clock') as HTMLInputElement).value = String(hour); }
  let near = '', best = 0.6; for (const [n, t] of Object.entries(HOURS)) if (Math.abs(hour - t) < best) { near = n; best = Math.abs(hour - t); }
  if (near !== shownTime && goal === null) { shownTime = near; showTime(near); }
}
let shownTime = '?';

// ---- controls ----
function pills(id: string, value: string, pick: (v: string) => void) {
  const all = [...$(id).querySelectorAll<HTMLButtonElement>('button[data-value]')], show = (v: string) => all.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === v)));
  all.forEach((b) => { b.onclick = () => { show(b.dataset.value!); pick(b.dataset.value!); }; });
  show(value); return show;
}
const setPlaying = (on: boolean) => { playing = on; $('play').setAttribute('aria-pressed', String(on)); $('play').textContent = on ? 'Pause' : 'Play'; };
const showTime = pills('time', '', (v) => { setPlaying(false); goal = HOURS[v] < hour - 0.01 ? HOURS[v] + 24 : HOURS[v]; shownTime = v; });
$('play').onclick = () => { goal = null; setPlaying(!playing); };
setPlaying(playing);
const clockInput = $('clock') as HTMLInputElement;
clockInput.oninput = () => { setPlaying(false); goal = null; hour = Number(clockInput.value); };
const windInput = $('wind') as HTMLInputElement;
const setWind = (v: number) => { windInput.value = String(v); uWindStrength.value = v; setBotanicalWind({ strength: v, angle: getBotanicalWind().angle }); $('windValue').textContent = v ? v.toFixed(2) : 'Off'; };
windInput.oninput = () => setWind(Number(windInput.value));
pills('shadows', shadowsOn ? 'on' : 'off', (v) => { shadowsOn = v === 'on'; });
pills('grass', carpet.visible ? 'on' : 'off', (v) => { carpet.visible = v === 'on'; });
// owner 2026-12-01 'can we add back the few toon shaders': the same four names as Plant Sets, here as the look of the day light. ?toon=cel
const TOON: Record<string, [number, number, number]> = { classic: [1, 0, 0], soft: [0.6, 0, 0], cel: [1, 1, 0], off: [0, 0, 0], flat: [0, 0, 1], anime: [0, 0, 2], step3: [0, 0, 3], painted: [0, 0, 4], ghibli: [0, 0, 5] };
const setToon = (v: string) => { [day.dayStep.value, day.dayHard.value, day.dayStyle.value] = TOON[v] ?? TOON.soft; };
{ const t = params.get('toon') ?? 'soft', v = TOON[t] ? t : 'soft'; setToon(v); pills('toon', v, setToon); }
let kind: Kind = 'meadows', picked = 'light_meadow';
function listPlants() {
  const lists = KINDS[kind].map(([title, list]) => [title, list.filter(([v]) => v !== 'bank_fill' && v !== 'light_ground')] as const);
  if (!lists.some(([, l]) => l.some(([v]) => v === picked))) picked = lists[0][1][0][0];
  $('plant').innerHTML = lists.map(([title, list]) => `<h3>${title}</h3>${list.map(([v, n]) => `<button type="button" data-value="${v}"><img src="/plant-icons/${v}.png" alt="" loading="lazy" onerror="this.hidden=true"><span>${n}</span></button>`).join('')}`).join('');
  pills('plant', picked, (v) => { picked = v; setMode('draw'); if (window.innerWidth < 768) setSheet(false); });
}
pills('kind', kind, (v) => { kind = v as Kind; listPlants(); });
listPlants();
let mode: '' | 'draw' | 'erase' = '';
function setMode(m: typeof mode) {
  mode = m; $('draw').setAttribute('aria-pressed', String(m === 'draw')); $('erase').setAttribute('aria-pressed', String(m === 'erase'));
  const none = -1 as unknown as THREE.MOUSE & THREE.TOUCH;
  controls.mouseButtons = m ? { LEFT: none, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE } : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  controls.touches = m ? { ONE: none, TWO: THREE.TOUCH.DOLLY_ROTATE } : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  renderer.domElement.style.cursor = m ? 'crosshair' : '';
}
$('draw').onclick = () => setMode(mode === 'draw' ? '' : 'draw');
$('erase').onclick = () => setMode(mode === 'erase' ? '' : 'erase');
$('clear').onclick = () => { growing++; while (strokes.length) remove(strokes[0]); };
$('again').onclick = () => { meadowSeed++; growMeadow(); };
const sheet = $('sheet');
function setSheet(open: boolean) { sheet.dataset.open = String(open); $('settings').setAttribute('aria-expanded', String(open)); document.body.dataset.panel = String(open); resize(); }
$('settings').onclick = () => setSheet(sheet.dataset.open !== 'true');
$('close').onclick = () => setSheet(false);

const ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), preview = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xf3f7d8 }));
preview.frustumCulled = false; preview.visible = false; scene.add(preview);
let stroke: THREE.Vector3[] | null = null, pointer = -1;
const aim = (e: PointerEvent) => { const r = renderer.domElement.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera); };
const spot = (e: PointerEvent) => { aim(e); const p = ray.ray.intersectPlane(floor, new THREE.Vector3()); return p && Math.hypot(p.x, p.z) < FLAT ? p : null; };
const showLine = () => { preview.geometry.dispose(); preview.geometry = new THREE.BufferGeometry().setFromPoints((stroke ?? []).map((p) => p.clone().setY(0.02))); preview.visible = !!stroke && stroke.length > 1; };
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (stroke) { if (e.pointerId !== pointer) { stroke = null; pointer = -1; showLine(); } return; }
  if (!mode || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (mode === 'erase') { aim(e); let hit: Stroke | null = null, best = Infinity; for (const s of strokes) { const d = shownPlantDistance(s.mesh, ray); if (d !== null && d < best) { best = d; hit = s; } }
    // nothing right under the finger: the nearest line on the ground, if it is close
    const g = hit ? null : spot(e); if (g) { best = 0.5; for (const s of strokes) for (const q of s.pts) { const d = q.distanceTo(g); if (d < best) { best = d; hit = s; } } }
    if (hit) remove(hit); return; }
  const p = spot(e); if (!p) return;
  stroke = [p]; pointer = e.pointerId; renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', (e) => { if (!stroke || e.pointerId !== pointer) return; const p = spot(e); if (p && p.distanceTo(stroke[stroke.length - 1]) > 0.04) { stroke.push(p); showLine(); } });
for (const t of ['pointerup', 'pointercancel'] as const) renderer.domElement.addEventListener(t, (e) => { if (e.pointerId !== pointer) return; const pts = stroke; stroke = null; pointer = -1; showLine(); if (pts?.length && t === 'pointerup') plant(picked, pts, 100 + count, true); });

function resize() { const w = view.clientWidth, h = view.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 62 : 46; camera.updateProjectionMatrix(); }
window.addEventListener('resize', resize);
if (window.innerWidth >= 1100) setSheet(true);
resize();
if (view.clientWidth < view.clientHeight) { camera.position.set(0.2, 1.15, 4.1); controls.target.set(-0.1, 0.62, -0.8); } else { camera.position.set(0.4, 1.35, 5.2); controls.target.set(0, 0.85, -0.6); } controls.update();
setWind(0.5);
growMeadow();

// ---- every frame ----
const clock = new THREE.Timer(), flyTo = new THREE.Vector3(), order = flyBase.map((_, i) => i), lights = day.dayFlies.value;
let frames = 0, slow = 16, shownStats = '';
renderer.setAnimationLoop(() => {
  clock.update(); const raw = clock.getDelta(), dt = Math.min(raw, 0.1);
  uTime.value += dt; day.dayTime.value += dt;
  tick(dt); updateBotanical(dt); controls.update();
  camera.position.y = Math.max(0.12, camera.position.y);
  // the nearest fireflies light the plants round them
  if (day.dayNight.value > 0.05) {
    if (frames % 20 === 0) { const dist = flyBase.map((b) => (b.x - controls.target.x) ** 2 + (b.z - controls.target.z) ** 2 + b.y * 2); order.sort((x, y) => dist[x] - dist[y]); }
    for (let i = 0; i < FIREFLY_LIGHTS; i++) { const b = flyBase[order[i]]; flyAt(b, day.dayTime.value, flyTo); lights[i].set(flyTo.x, flyTo.y, flyTo.z, flyGlow(b, day.dayTime.value) * 0.9 * day.dayNight.value); }
  } else for (const l of lights) l.w = 0;
  renderer.info.reset();
  if (frames++ % 2 === 0) drawShadows();
  renderer.render(scene, camera);
  // keeps it smooth: a little less sharp when the machine cannot keep up, sharp again when it can
  slow += (Math.min(raw * 1000, 60) - slow) * 0.04;
  if (frames % 45 === 0 && frames > 120) { const top = Math.min(window.devicePixelRatio, phone ? 1.6 : 2), next = slow > 24 ? Math.max(0.75, sharp - 0.15) : slow < 17.2 ? Math.min(top, sharp + 0.1) : sharp; if (Math.abs(next - sharp) > 0.01) { sharp = next; renderer.setPixelRatio(sharp); resize(); } }
  if (frames % 20 === 0) { const t = `${Math.round(1000 / slow)} fps, ${renderer.info.render.triangles.toLocaleString('en-US')} tris, ${renderer.info.render.calls} draws`; if (t !== shownStats) $('tris').textContent = shownStats = t; }
});
(window as unknown as { __meadowDay?: object }).__meadowDay = { setHour: (h: number) => { goal = null; hour = h; }, strokes, camera, controls, sunflowerGaze, info: renderer.info, day };
