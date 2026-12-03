// Matcap picker (owner 2026-11-20: 'show me a sandbox with all the matcaps with a selector for which ones I want to remove';
// 'one monkey, actually rotating, bigger'). Every look in Colour > Material > Matcap, by category. Tap a tile to see that
// look on ONE big turning monkey head (Suzanne); the button under it removes or keeps it. Save writes the picks to
// app-map/matcap-picks.json (dev server, vite.config.ts matcapPicksPlugin). Nothing is removed from the app here.
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LIT_FINISHES, VIEWER_ONLY_FINISHES, litPhysicalParams } from '../presets/litFinishes.js';
import TWINS from '../presets/litTwins.json';
import GLAZE from '../presets/glazePaints.json';
import { litGradientHooks } from '../presets/litGradient.js';
import { matcapTexturesReady } from '../presets/matcapLit.js';
// New twin answers from outside AIs (docs/lit-twins-fix/answer-A.json, answer-B.json ...), compared side by side.
const ANSWER_FILES = import.meta.glob('../../docs/lit-twins-fix/answer-*.json', { eager: true, import: 'default' }) as Record<string, any[]>;
const ANSWERS: Record<string, any[]> = Object.fromEntries(Object.entries(ANSWER_FILES).map(([f, d]) => [f.match(/answer-(\w+)\.json$/)![1], d]));
const ANSWER_KEYS = Object.keys(ANSWERS).sort();
const COLOUR_KEYS = ['color', 'sheenColor', 'specularColor', 'emissive', 'attenuationColor'];
function physicalFrom(e: any): THREE.MeshPhysicalMaterial {
  const p: any = { envMapIntensity: 0.9 };
  for (const [k, v] of Object.entries(e.params || {})) p[k] = COLOUR_KEYS.includes(k) ? new THREE.Color(v as string) : v;
  // three.js renamed iridescenceThicknessRange to iridescenceThicknessMinimum / Maximum (the old name is ignored).
  if (Array.isArray(p.iridescenceThicknessRange)) { [p.iridescenceThicknessMinimum, p.iridescenceThicknessMaximum] = p.iridescenceThicknessRange; delete p.iridescenceThicknessRange; }
  return new THREE.MeshPhysicalMaterial({ ...p, ...litGradientHooks(e.gradient, THREE, e.dichroic) });
}
const answerMats = new Map<string, THREE.Material>();
function answerMaterial(key: string, e: any) { const id = key + '|' + e.name; if (!answerMats.has(id)) answerMats.set(id, physicalFrom(e)); return answerMats.get(id)!; }
import { lookKindList, lookLabel, lookPreviewUrl, DEFAULT_VERTEX_SHADER } from '../components/colour/looks';

const KEY = 'zd.matcap-picks.remove';
const $ = (id: string) => document.getElementById(id)!;
const list = $('list');
const looks = lookKindList('matcap');
const remove = new Set<string>((() => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } })());
const TWIN_KEY = 'zd.matcap-picks.dropTwins';
const dropTwin = new Set<string>((() => { try { return JSON.parse(localStorage.getItem(TWIN_KEY) || '[]'); } catch { return []; } })());
const CHOICE_KEY = 'zd.matcap-picks.twinChoice';
const twinChoice: Record<string, string> = (() => { try { return JSON.parse(localStorage.getItem(CHOICE_KEY) || '{}'); } catch { return {}; } })();
function saveTwinPicks() { try { localStorage.setItem(TWIN_KEY, JSON.stringify([...dropTwin])); localStorage.setItem(CHOICE_KEY, JSON.stringify(twinChoice)); } catch {} }
const twinOf = (l: any) => (TWINS as any[]).find((t) => t.matcapId === l.id) as any;
let show: 'all' | 'keep' | 'remove' = 'all';
let current: any = looks[0];

const kindName = (l: any) => l.type === 'shader' ? 'moving / pattern' : l.type === 'matcap' ? 'matcap picture' : 'built-in';
// Owner 2026-11-20 ('Iridescent & Dichroic, Holographic & Rainbow, Stars & Space (1), Fun & Magic (1)'): small groups of
// the same kind shown together. Picker only: the app's Matcap list has no group headings.
// Later the same day ('merge', 'all four into one'): Iridescent & Rainbow, Candy & Gummy, Bright Colors and Luminescent Milk
// are one group 'Bright & Rainbow'.
const BRIGHT = 'Bright & Rainbow';
const MERGE_GROUPS: Record<string, string> = { 'Iridescent & Dichroic': BRIGHT, 'Holographic & Rainbow': BRIGHT, 'Stars & Space': BRIGHT, 'Fun & Magic': BRIGHT, 'Candy & Gummy': BRIGHT, 'Bright Colors': BRIGHT, 'Kids Toy & Clay': 'Kids Toy' };
// ('this too, plus any transparent one'): every matcap whose twin is real see-through glass joins Glass & Crystal
// (Amethyst Crystal, Amber Resin, Deep Blue...); Luminescent Milk stays in Bright & Rainbow as the owner placed it.
const MOVE_LOOKS: Record<string, string> = {
  ...Object.fromEntries((TWINS as any[]).filter((t) => t.glass).map((t) => [t.matcapId, 'Glass & Crystal'])),
  glass_milk_opal: BRIGHT,
};
const groupName = (l: any) => { if (MOVE_LOOKS[l.id]) return MOVE_LOOKS[l.id]; const g = String(l.category || 'Other').replace(/^[^A-Za-z0-9]+/, '').trim(); return MERGE_GROUPS[g] || g; };
const save = () => localStorage.setItem(KEY, JSON.stringify([...remove]));

function render() {
  const groups = new Map<string, any[]>();
  for (const l of looks) { const g = groupName(l); if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(l); }
  list.innerHTML = '';
  for (const [name, items] of groups) {
    const shown = items.filter((l) => show === 'all' || (show === 'remove') === remove.has(l.id));
    if (!shown.length) continue;
    // Owner 2026-11-20 ('Glass & Crystal + Glaze See-through gel together'): the Glaze gels sit in the glass group.
    const extra = show === 'all' ? (JOIN_GLAZE[name] || []).flatMap((f) => glazeFamilies().get(f) || []) : [];
    const h = document.createElement('h2'); h.textContent = `${name} (${items.length + extra.length})`; list.appendChild(h);
    const grid = document.createElement('div'); grid.className = 'grid'; list.appendChild(grid);
    for (const l of shown) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'tile'; b.dataset.id = l.id; b.dataset.remove = String(remove.has(l.id));
      b.setAttribute('aria-pressed', String(l === current));
      b.setAttribute('aria-label', `${lookLabel(l.name)}${remove.has(l.id) ? ', will be removed' : ''}`);
      const img = document.createElement('img'); img.loading = 'lazy'; img.alt = ''; const url = lookPreviewUrl(l); if (url) img.src = url;
      const label = document.createElement('span'); label.textContent = lookLabel(l.name);
      b.append(img, label);
      b.onclick = () => { pick(l); };
      grid.appendChild(b);
    }
    for (const l of extra) grid.appendChild(glazeTile(l)); // Glaze gels after the glass matcaps
  }
  // Glaze paints (owner 2026-11-20: 'why aren't they in the regular viewer'): lit finishes with no matcap picture, so
  // they get their own tiles here (ball pictures rendered with the app's light); tapping one shows it on the lit monkey.
  const joined = new Set(Object.values(JOIN_GLAZE).flat());
  if (show === 'all') for (const [fam, items] of glazeFamilies()) {
    if (joined.has(fam)) continue;
    const h = document.createElement('h2'); h.textContent = `Glaze · ${fam} (${items.length})`; list.appendChild(h);
    const grid = document.createElement('div'); grid.className = 'grid'; list.appendChild(grid);
    for (const l of items) grid.appendChild(glazeTile(l));
  }
  // Copied looks (owner 2026-11-20: 'copy their material' -> 'only in viewer, not app'): lit looks copied from outside
  // demos, shown here only (VIEWER_ONLY_FINISHES; the app never lists them). They reuse the Glaze tile and lit monkey.
  if (show === 'all' && copiedItems.length) {
    const h = document.createElement('h2'); h.textContent = `Copied looks (${copiedItems.length})`; list.appendChild(h);
    const grid = document.createElement('div'); grid.className = 'grid'; list.appendChild(grid);
    for (const l of copiedItems) grid.appendChild(glazeTile(l));
  }
  updateCount();
  fillGlazeBalls();
}
const JOIN_GLAZE: Record<string, string[]> = { 'Glass & Crystal': ['See-through gel'] };
function glazeTile(l: any) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'tile'; b.dataset.id = l.id;
  b.setAttribute('aria-pressed', String(l.id === current.id)); b.title = l.glaze.chem || '';
  const img = document.createElement('img'); img.alt = ''; const u = glazeBallUrls.get(l.name); if (u) img.src = u;
  const label = document.createElement('span'); label.textContent = l.name.replace(/^(Glaze|Prism) · /, '');
  b.append(img, label); b.onclick = () => { pick(l); }; return b;
}
// Viewer-only lit looks, shaped like Glaze items (glaze.copied marks them; see-through ones get the striped wall).
const copiedItems = (VIEWER_ONLY_FINISHES as any[]).map((e) => ({ id: 'glaze:' + e[0], name: e[0], category: e[1],
  glaze: { copied: true, family: e[1], chem: e[5].from || '', sampleColour: e[3], params: { transmission: e[5].raw(THREE).transmission || 0 } } }));
const glazeItems =(GLAZE as any[]).map((g) => ({ id: 'glaze:' + g.name, name: g.name, glaze: g, category: 'Glaze · ' + g.family }));
function glazeFamilies() { const m = new Map<string, any[]>(); for (const l of glazeItems) { const f = l.glaze.family; if (!m.has(f)) m.set(f, []); m.get(f)!.push(l); } return m; }
// One lit ball picture per Glaze paint, made once (same light as the app; gels in front of the striped wall).
const glazeBallUrls = new Map<string, string>();
let glazeBallsDone = false;
function fillGlazeBalls() {
  if (!glazeBallsDone) { setTimeout(() => { renderGlazeBalls(); glazeBallsDone = true; fillGlazeBalls(); }, 50); return; }
  list.querySelectorAll<HTMLElement>('.tile[data-id^="glaze:"] img').forEach((img) => { const id = (img.parentElement as HTMLElement).dataset.id!.slice(6); const u = glazeBallUrls.get(id); if (u && !(img as HTMLImageElement).src) (img as HTMLImageElement).src = u; });
}
function renderGlazeBalls() {
  if (glazeBallUrls.size) return;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(160, 160, false); r.setPixelRatio(1); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.setClearColor(0x000000, 0);
  const sc = new THREE.Scene(); sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
  sc.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.56)); const k = new THREE.DirectionalLight('#ffecd0', 1.6); k.position.set(4.5, 7.5, 5); sc.add(k);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48)); sc.add(ball);
  const bd = makeBackdrop(); bd.position.z = -1.4; sc.add(bd);
  const bones = makeBones(); bones.scale.setScalar(0.75); sc.add(bones);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20); cam.position.set(0, 0, 4.6);
  for (const g of [...(GLAZE as any[]), ...copiedItems.map((l) => ({ ...l.glaze, name: l.name }))]) {
    const e = [...LIT_FINISHES, ...VIEWER_ONLY_FINISHES].find((f: any) => f[0] === g.name); if (!e) continue;
    const m = new THREE.MeshPhysicalMaterial(litPhysicalParams(e, new THREE.Color(g.sampleColour || g.params.color), THREE) as THREE.MeshPhysicalMaterialParameters);
    bones.visible = !!g.copied;
    bd.visible = !!g.params.transmission && !g.copied; sc.background = g.copied ? WHITE_STAGE : null; ball.material = m; r.render(sc, cam);
    glazeBallUrls.set(g.name, r.domElement.toDataURL()); m.dispose();
  }
  r.dispose();
}
function refreshTile(l: any) {
  const b = list.querySelector<HTMLElement>(`.tile[data-id="${CSS.escape(l.id)}"]`);
  if (b) { b.dataset.remove = String(remove.has(l.id)); b.setAttribute('aria-label', `${lookLabel(l.name)}${remove.has(l.id) ? ', will be removed' : ''}`); }
}
function pick(l: any) {
  list.querySelectorAll('.tile[aria-pressed="true"]').forEach((t) => t.setAttribute('aria-pressed', 'false'));
  current = l;
  list.querySelector(`.tile[data-id="${CSS.escape(l.id)}"]`)?.setAttribute('aria-pressed', 'true');
  updateStage();
}
function updateStage() {
  const glaze = !!current.glaze;
  ($('matcapFig') as HTMLElement).hidden = glaze; ($('toggle') as HTMLElement).hidden = glaze;
  if (glaze) {
    const copied = !!current.glaze.copied;
    $('lookName').textContent = current.name.replace(/^(Glaze|Prism) · /, '');
    $('lookKind').textContent = `${copied ? 'Copied look, viewer only' : 'Glaze paint · ' + current.glaze.family}${current.glaze.chem ? ' · ' + current.glaze.chem : ''}`;
    ($('twinFig') as HTMLElement).hidden = false; ($('twinToggle') as HTMLElement).hidden = true;
    $('twinCap').textContent = copied ? 'Lit (not in the app)' : 'Lit (no matcap: a Glaze paint)'; $('stage').dataset.remove = 'false';
    return;
  }
  $('lookName').textContent = lookLabel(current.name);
  $('lookKind').textContent = `${groupName(current)} · ${kindName(current)}`;
  const gone = remove.has(current.id);
  const t = $('toggle'); t.textContent = gone ? 'Keep this one' : 'Remove this one'; t.dataset.remove = String(gone);
  $('stage').dataset.remove = String(gone);
  const tw = twinOf(current);
  ($('twinFig') as HTMLElement).hidden = !tw; ($('twinToggle') as HTMLElement).hidden = !tw;
  if (tw) { const ch = twinChoice[tw.name]; $('twinCap').textContent = tw.name + (ch && ch !== 'now' ? ' (answer ' + ch + ')' : ''); const d = dropTwin.has(tw.name); const b = $('twinToggle'); b.textContent = d ? 'Keep twin' : 'Drop twin'; b.dataset.drop = String(d); }
}
// Only looks still in the list count (looks already removed from the app are not shown at all).
function updateCount() { const n = looks.filter((l) => remove.has(l.id)).length; $('count').textContent = `Keeping ${looks.length - n} of ${looks.length} · removing ${n}`; }
function toast(text: string) { const el = $('toast'); el.textContent = text; el.style.display = 'block'; setTimeout(() => { el.style.display = 'none'; }, 2400); }

$('toggle').onclick = () => {
  if (remove.has(current.id)) remove.delete(current.id); else remove.add(current.id);
  save(); updateStage(); updateCount();
  if (show === 'all') refreshTile(current); else render();
};
$('twinToggle').onclick = () => {
  const tw = twinOf(current); if (!tw) return;
  if (dropTwin.has(tw.name)) dropTwin.delete(tw.name); else dropTwin.add(tw.name);
  saveTwinPicks(); updateStage();
};
document.querySelectorAll<HTMLButtonElement>('[data-show]').forEach((b) => {
  b.onclick = () => { show = b.dataset.show as typeof show; document.querySelectorAll('[data-show]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); render(); };
});
$('save').onclick = async () => {
  const removeList = looks.filter((l) => remove.has(l.id)).map((l) => ({ id: l.id, name: l.name, category: l.category || '', type: l.type || 'built-in' }));
  try {
    const r = await fetch('/__matcap-picks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ total: looks.length, remove: removeList, keep: looks.length - removeList.length, twins: { total: (TWINS as any[]).length, drop: [...dropTwin], choice: Object.fromEntries(Object.entries(twinChoice).filter(([n, c]) => c !== 'now' && !dropTwin.has(n))) } }) });
    if (!r.ok) throw new Error(String(r.status));
    toast(`Saved: removing ${removeList.length}, keeping ${looks.length - removeList.length}`);
  } catch { toast('Could not save to the computer (picks are kept on this device).'); }
};

// The one big monkey head, turning round and round in the picked look.
const canvas = $('monkey') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
camera.position.set(0, 0.1, 6.2); // ears stay inside while it turns
let monkey: THREE.Mesh | null = null;
const loader = new THREE.TextureLoader();
const mats = new Map<string, THREE.Material>();
function materialFor(l: any): THREE.Material {
  if (mats.has(l.id)) return mats.get(l.id)!;
  let m: THREE.Material;
  if (l.type === 'shader' && l.fragmentShader) {
    m = new THREE.ShaderMaterial({
      vertexShader: l.vertexShader || DEFAULT_VERTEX_SHADER, fragmentShader: l.fragmentShader,
      uniforms: { u_time: { value: 0 }, time: { value: 0 }, iTime: { value: 0 }, uTime: { value: 0 },
        u_resolution: { value: new THREE.Vector2(512, 512) }, resolution: { value: new THREE.Vector2(512, 512) }, iResolution: { value: new THREE.Vector3(512, 512, 1) },
        u_mouse: { value: new THREE.Vector2(0, 0) }, iMouse: { value: new THREE.Vector4(0, 0, 0, 0) }, uSunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3).normalize() } },
    });
  } else {
    const url = lookPreviewUrl(l);
    const tex = url ? loader.load(url) : null; if (tex) tex.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.MeshMatcapMaterial({ matcap: tex });
  }
  mats.set(l.id, m); return m;
}
new OBJLoader().load('/assets/models/suzanne.obj', (obj) => {
  obj.traverse((o) => { if ((o as THREE.Mesh).isMesh && !monkey) monkey = o as THREE.Mesh; });
  if (!monkey) return;
  // The OBJ gives every triangle its own corners, which shades each face flat ('why it's blocky'): join shared corners first.
  let g = monkey.geometry; g.deleteAttribute('normal'); if (g.getAttribute('uv')) g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4); g.computeVertexNormals(); g.center(); monkey.geometry = g;
  scene.add(monkey);
});
const start = performance.now();
// Both monkeys share one turn (owner 2026-11-20: 'add a stop rotate, option to manually move the demo in sync').
// 'Stop turning' pauses the spin; dragging on either monkey turns both together (and keeps them where you leave them).
const rot = { x: 0.1, y: 0, spin: true };
let lastFrame = performance.now();
function stepTurn() { const now = performance.now(); if (rot.spin && !drag) rot.y += (now - lastFrame) / 1000 * 0.8; lastFrame = now; }
let drag: { x: number; y: number; id: number } | null = null;
for (const c of [$('monkey'), $('monkey2')]) {
  c.style.touchAction = 'none'; c.style.cursor = 'grab';
  c.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; c.setPointerCapture(e.pointerId); c.style.cursor = 'grabbing'; });
  c.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    rot.y += (e.clientX - drag.x) * 0.01; rot.x = Math.max(-1.2, Math.min(1.2, rot.x + (e.clientY - drag.y) * 0.01));
    drag.x = e.clientX; drag.y = e.clientY;
  });
  const end = () => { drag = null; c.style.cursor = 'grab'; };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
}
$('spin').onclick = () => { rot.spin = !rot.spin; $('spin').textContent = rot.spin ? 'Stop turning' : 'Start turning'; $('spin').setAttribute('aria-pressed', String(!rot.spin)); };
renderer.setAnimationLoop(() => {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  if (!monkey) return;
  const t = (performance.now() - start) / 1000;
  stepTurn(); monkey.rotation.set(rot.x, rot.y, 0); // shared turn (see rot)
  if (current.glaze) return; // Glaze paints have no matcap picture (left monkey hidden)
  const m = materialFor(current);
  const u = (m as THREE.ShaderMaterial).uniforms; if (u) for (const k of ['u_time', 'time', 'iTime', 'uTime']) if (u[k]) u[k].value = t;
  monkey.material = m;
  renderer.render(scene, camera);
});

// Second monkey: the Lit twin as the app draws it (MeshPhysicalMaterial, studio light, room reflections, ACES).
const canvas2 = $('monkey2') as HTMLCanvasElement;
const renderer2 = new THREE.WebGLRenderer({ canvas: canvas2, antialias: true, alpha: true });
renderer2.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer2.outputColorSpace = THREE.SRGBColorSpace;
renderer2.toneMapping = THREE.ACESFilmicToneMapping;
renderer2.setClearColor(0x000000, 0);
const scene2 = new THREE.Scene();
const WHITE_STAGE = new THREE.Color('#ffffff');
scene2.environment = new THREE.PMREMGenerator(renderer2).fromScene(new RoomEnvironment(), 0.04).texture;
scene2.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.56));
const key = new THREE.DirectionalLight('#ffecd0', 1.6); key.position.set(4.5, 7.5, 5); scene2.add(key);
// A striped wall behind glass twins, so you can see through them and see it bend (owner: 'why is glass not see through').
function makeBackdrop() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!;
  const cols = ['#202020', '#f2f2f2', '#e8473c', '#f2f2f2', '#2f6fe0', '#f2f2f2', '#f0c020', '#f2f2f2'];
  for (let i = 0; i < 16; i++) { g.fillStyle = cols[i % cols.length]; g.fillRect(i * 32, 0, 32, 512); }
  g.fillStyle = 'rgba(0,0,0,0.85)'; for (let y = 0; y < 512; y += 128) g.fillRect(0, y, 512, 10);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  m.position.z = -1.6; m.visible = false; return m;
}
// Owner 2026-11-21 ('Dark shapes behind the monkey, like their bones'): copied glass looks get dark bone-like rods behind
// them on the white stage, so the grain and colour split show through the glass (their demo's colours come from its dark bones).
function makeBones() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: '#16161a', roughness: 0.45, metalness: 0.1 });
  const rods: [number, number, number, number, number][] = [
    // x, y, z, length, tilt (radians)
    [-0.6, 0.35, -1.2, 2.2, 0.6], [0.55, -0.3, -1.1, 2.4, -0.9], [0.1, 0.75, -1.5, 2.6, 1.45],
    [-0.3, -0.7, -1.3, 2.0, -0.25], [0.9, 0.6, -1.6, 1.6, 0.2], [-1.0, -0.2, -1.4, 1.8, 1.1],
  ];
  for (const [x, y, z, len, tilt] of rods) {
    const rod = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, len, 6, 16), mat);
    rod.position.set(x, y, z); rod.rotation.set(0.3, 0.2, tilt); g.add(rod);
    for (const end of [-1, 1]) { // knobbly bone ends
      const k = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), mat);
      k.position.set(0, end * len / 2, 0); rod.add(k);
    }
  }
  g.visible = false; return g;
}
const backdrop2 = makeBackdrop(); scene2.add(backdrop2);
const bones2 = makeBones(); scene2.add(bones2);
const isGlassTwin = (name: string) => !!(TWINS as any[]).find((x) => x.name === name)?.glass;
const twinMats = new Map<string, THREE.Material>();
function twinMaterial(name: string): THREE.Material | null {
  if (twinMats.has(name)) return twinMats.get(name)!;
  const e = [...LIT_FINISHES, ...VIEWER_ONLY_FINISHES].find((f: any) => f[0] === name); if (!e) return null;
  const m = new THREE.MeshPhysicalMaterial(litPhysicalParams(e, new THREE.Color(e[3] as string), THREE) as THREE.MeshPhysicalMaterialParameters);
  twinMats.set(name, m); return m;
}
let monkey2: THREE.Mesh | null = null;
renderer2.setAnimationLoop(() => {
  const w = canvas2.clientWidth, h = canvas2.clientHeight;
  if (!w || !h || !monkey) return;
  if (!monkey2) { monkey2 = new THREE.Mesh(monkey.geometry, undefined); scene2.add(monkey2); }
  if (canvas2.width !== Math.round(w * renderer2.getPixelRatio()) || canvas2.height !== Math.round(h * renderer2.getPixelRatio())) { renderer2.setSize(w, h, false); }
  const tw = twinOf(current); const ch = tw ? twinChoice[tw.name] : ''; const ae = ch && ch !== 'now' ? ANSWERS[ch]?.find((x: any) => x.name === tw.name) : null;
  const m = current.glaze ? twinMaterial(current.name) : tw ? (ae ? answerMaterial(ch, ae) : twinMaterial(tw.name)) : null; if (!m) return;
  monkey2.material = m; monkey2.rotation.set(rot.x, rot.y, 0);
  backdrop2.visible = current.glaze ? !!current.glaze.params.transmission && !current.glaze.copied : (!!tw && !ae && isGlassTwin(tw.name));
  // Owner 2026-11-20 ('show me white background'): copied looks sit on a plain white stage, like the demo they came from.
  scene2.background = current.glaze?.copied ? WHITE_STAGE : null;
  bones2.visible = !!current.glaze?.copied;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer2.render(scene2, camera);
});

// Twins side by side: every twin's ball (rendered once, same light as the app) next to its matcap picture.
let pairsBuilt = false;
// How far the twin is from its matcap: mean colour distance + difference in colour spread, both measured on the ball pictures.
function stats(img: HTMLImageElement | HTMLCanvasElement, size = 48) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, size, size); const d = g.getImageData(0, 0, size, size).data;
  let n = 0; const sum = [0, 0, 0], sq = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) { const x = (i / 4) % size - size / 2, y = Math.floor(i / 4 / size) - size / 2; if (d[i + 3] < 200 || x * x + y * y > (size * 0.38) ** 2) continue; n++; for (let k = 0; k < 3; k++) { sum[k] += d[i + k]; sq[k] += d[i + k] ** 2; } }
  const mean = sum.map((v) => v / n), sd = sq.map((v, k) => Math.sqrt(Math.max(0, v / n - mean[k] ** 2)));
  return { mean, spread: (sd[0] + sd[1] + sd[2]) / 3 };
}
function loadImg(src: string) { return new Promise<HTMLImageElement>((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(i); i.src = src; }); }
async function buildPairs() {
  if (pairsBuilt) return; pairsBuilt = true;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(192, 192, false); r.setPixelRatio(1); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.setClearColor(0x000000, 0);
  const sc = new THREE.Scene(); sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
  sc.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.56)); const k = new THREE.DirectionalLight('#ffecd0', 1.6); k.position.set(4.5, 7.5, 5); sc.add(k);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48)); sc.add(ball);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20); cam.position.set(0, 0, 4.6);
  const bd = makeBackdrop(); bd.position.z = -1.4; sc.add(bd);
  const shot = (m: THREE.Material, glass = false) => { bd.visible = glass; ball.material = m; r.render(sc, cam); return r.domElement.toDataURL(); };
  const host = $('pairs');
  host.innerHTML = `<p class="pairs-help">Left: the matcap. Then the twin as it is now${ANSWER_KEYS.length ? ', and the new versions ' + ANSWER_KEYS.join(', ') : ''}. Tap a twin to choose it. Score: lower = closer to the matcap. Worst first.</p><div class="pairgrid"></div>`;
  const grid = host.querySelector('.pairgrid')!;
  for (const t of TWINS as any[]) {
    const l = looks.find((x: any) => x.id === t.matcapId); const now = twinMaterial(t.name); if (!l || !now) continue;
    const url = lookPreviewUrl(l) || '';
    const ms = stats(await loadImg(url));
    const score = async (src: string) => { const s2 = stats(await loadImg(src)); const v = Math.round(Math.hypot(ms.mean[0] - s2.mean[0], ms.mean[1] - s2.mean[1], ms.mean[2] - s2.mean[2]) + Math.abs(ms.spread - s2.spread) * 1.5); return Number.isFinite(v) ? v : 999; };
    const options: { key: string; label: string; src: string; score: number }[] = [];
    const nowSrc = shot(now, isGlassTwin(t.name)); options.push({ key: 'now', label: 'Now', src: nowSrc, score: await score(nowSrc) });
    for (const key of ANSWER_KEYS) {
      const e = ANSWERS[key].find((x: any) => x.name === t.name); if (!e) continue;
      const src = shot(answerMaterial(key, e)); options.push({ key, label: 'Answer ' + key, src, score: await score(src) });
    }
    const card = document.createElement('div'); card.className = 'pair'; card.dataset.twin = t.name; card.dataset.score = String(options[0].score);
    const best = options.reduce((a, b) => (b.score < a.score ? b : a));
    card.innerHTML = `<div class="imgs"><figure><img alt="" src="${url}">Matcap</figure>${options.map((o) => `<figure class="opt" data-key="${o.key}" role="button" tabindex="0"><img alt="" src="${o.src}">${o.label}<span class="sc" data-far="${o.score > 60}">${o.score}${o === best && options.length > 1 ? ' best' : ''}</span></figure>`).join('')}</div><b>${lookLabel(l.name)}</b><button type="button" class="drop"></button>`;
    const paint = () => {
      const d = dropTwin.has(t.name); const c = twinChoice[t.name] || 'now';
      card.dataset.drop = String(d);
      card.querySelectorAll<HTMLElement>('.opt').forEach((f) => f.setAttribute('aria-pressed', String(!d && f.dataset.key === c)));
      (card.querySelector('.drop') as HTMLElement).textContent = d ? 'Keep twin' : 'Drop twin';
    };
    card.querySelectorAll<HTMLElement>('.opt').forEach((f) => { f.onclick = () => { twinChoice[t.name] = f.dataset.key!; dropTwin.delete(t.name); saveTwinPicks(); paint(); updateStage(); }; });
    (card.querySelector('.drop') as HTMLElement).onclick = () => { if (dropTwin.has(t.name)) dropTwin.delete(t.name); else dropTwin.add(t.name); saveTwinPicks(); paint(); updateStage(); };
    paint(); grid.appendChild(card);
  }
  r.dispose();
  [...grid.children].sort((x: any, y: any) => Number(y.dataset.score) - Number(x.dataset.score)).forEach((c) => grid.appendChild(c));
}
// Glaze paints (owner 2026-11-20 'sure add them'): every Glaze paint as a lit ball, by family, same light as the app.
let glazeBuilt = false;
async function buildGlaze() {
  if (glazeBuilt) return; glazeBuilt = true;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(192, 192, false); r.setPixelRatio(1); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.setClearColor(0x000000, 0);
  const sc = new THREE.Scene(); sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
  sc.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.56)); const k = new THREE.DirectionalLight('#ffecd0', 1.6); k.position.set(4.5, 7.5, 5); sc.add(k);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48)); sc.add(ball);
  const bd = makeBackdrop(); bd.position.z = -1.4; sc.add(bd);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20); cam.position.set(0, 0, 4.6);
  const host = $('glaze'); host.innerHTML = '<p class="pairs-help">Every Glaze paint as a Z Draw Lit finish (Colour > Material > Lit, groups "Glaze · ..."). Same light as the app. See-through gels show the striped wall behind them.</p>';
  const fams = new Map<string, any[]>(); for (const g of GLAZE as any[]) { if (!fams.has(g.family)) fams.set(g.family, []); fams.get(g.family)!.push(g); }
  for (const [fam, list] of fams) {
    const h = document.createElement('h2'); h.textContent = `${fam} (${list.length})`; host.appendChild(h);
    const grid = document.createElement('div'); grid.className = 'grid'; host.appendChild(grid);
    for (const g of list) {
      const e = LIT_FINISHES.find((f: any) => f[0] === g.name); if (!e) continue;
      renderGlazeBalls(); const url = glazeBallUrls.get(g.name) || '';
      const tile = document.createElement('div'); tile.className = 'tile'; tile.title = g.chem || '';
      tile.innerHTML = `<img alt="" src="${url}" style="width:84px;height:84px"><span>${g.name.replace('Glaze · ', '')}</span>`;
      grid.appendChild(tile);
    }
  }
  r.dispose();
}
$('glazeBtn').onclick = async () => {
  const on = document.body.dataset.view !== 'glaze';
  if (on) await buildGlaze();
  document.body.dataset.view = on ? 'glaze' : ''; $('glazeBtn').setAttribute('aria-pressed', String(on)); $('pairsBtn').setAttribute('aria-pressed', 'false');
};
$('pairsBtn').onclick = async () => {
  const on = document.body.dataset.view !== 'pairs';
  if (on) await buildPairs();
  document.body.dataset.view = on ? 'pairs' : ''; $('pairsBtn').setAttribute('aria-pressed', String(on));
};

// Picks saved earlier on the computer are loaded when this device has none.
fetch('/__matcap-picks').then((r) => r.json()).then((d) => {
  if (remove.size === 0 && Array.isArray(d.remove)) { d.remove.forEach((x: any) => remove.add(x.id)); save(); }
}).catch(() => {}).finally(() => { render(); updateStage(); });
(window as unknown as { __matcaps?: object }).__matcaps = { total: looks.length, picked: () => remove.size, monkey: () => !!monkey, current: () => current.id, turn: () => ({ ...rot }), twin: () => twinOf(current)?.name || null, twinsDropped: () => dropTwin.size, twinMaterial: () => { const t = twinOf(current); const m = t && twinMaterial(t.name); return m ? m.type : null; } };

// Owner 2026-11-20 ('can we show accurate images there? for all lit'): renders every Lit finish as a ball with the app's
// light for the Material tiles. Used by scripts/make-lit-previews.mjs (saves public/lit-previews/<id>.webp).
// Owner 2026-11-27 ('the preview doesnt match'): the script now reads the app's own light setup (colour curve, brightness,
// lights, reflections, camera direction) from the running app and passes it in, so a ball looks like a line in the scene.
interface AppLightSetup {
  toneMapping: number; exposure: number; environment: boolean; environmentIntensity: number; background: string;
  /** Unit vector from the looked-at point towards the app camera. */
  view: [number, number, number];
  lights: { type: string; color: string; intensity: number; ground?: string; dir?: [number, number, number] }[];
}
(window as any).__renderLitPreviews = async (size = 160, app?: AppLightSetup) => {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(size, size, false); r.setPixelRatio(1); r.outputColorSpace = THREE.SRGBColorSpace; r.setClearColor(0x000000, 0);
  r.toneMapping = (app ? app.toneMapping : THREE.ACESFilmicToneMapping) as THREE.ToneMapping;
  r.toneMappingExposure = app ? app.exposure : 1;
  const sc = new THREE.Scene();
  if (!app || app.environment) { sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; sc.environmentIntensity = app?.environmentIntensity ?? 1; }
  const view = new THREE.Vector3(...(app?.view ?? [0, 0, 1])).normalize();
  if (app) {
    for (const l of app.lights) {
      if (l.type === 'AmbientLight') sc.add(new THREE.AmbientLight(l.color, l.intensity));
      else if (l.type === 'HemisphereLight') sc.add(new THREE.HemisphereLight(l.color, l.ground ?? '#777777', l.intensity));
      else if (l.type === 'DirectionalLight' && l.dir) { const d = new THREE.DirectionalLight(l.color, l.intensity); d.position.set(...l.dir).multiplyScalar(10); sc.add(d); }
    }
  } else { sc.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.56)); const k = new THREE.DirectionalLight('#ffecd0', 1.6); k.position.set(4.5, 7.5, 5); sc.add(k); }
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48)); sc.add(ball);
  // See-through looks: a disc behind, so glass reads as glass. With the app's setup it is the app's plain
  // background colour; otherwise a soft light grey striped disc.
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
  if (app) { g.fillStyle = app.background; g.fillRect(0, 0, 256, 256); } // owner 2026-11-30: no grid showing through the glass balls
  else { g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#9a9a9a'; for (let i = 0; i < 256; i += 32) g.fillRect(i, 0, 12, 256); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const bd = new THREE.Mesh(new THREE.CircleGeometry(1.25, 64), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  bd.position.copy(view).multiplyScalar(-1.2); bd.lookAt(view.clone().multiplyScalar(4)); sc.add(bd);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20); cam.position.copy(view).multiplyScalar(4.1); cam.lookAt(0, 0, 0);
  // Only the finishes the Material menu shows (lookKindList('lit')).
  const shown = new Set(lookKindList('lit').map((l: any) => l.finish?.[0]));
  const list = (LIT_FINISHES as any[]).filter((e) => shown.has(e[0]));
  const mats = list.map((e) => { const params = litPhysicalParams(e, new THREE.Color((e[3] as string) || '#cf5b52'), THREE) as any; return { e, params, m: new THREE.MeshPhysicalMaterial(params) }; });
  // Twins read their colour from a matcap picture: wait until every picture has loaded before drawing.
  await matcapTexturesReady(); await new Promise((res) => setTimeout(res, 300));
  const out: Record<string, string> = {};
  for (const { e, params, m } of mats) {
    const id = 'lit_' + String(e[0]).toLowerCase().replace(/[^a-z0-9]+/g, '_');
    bd.visible = (params.transmission ?? 0) > 0.3;
    ball.material = m; r.render(sc, cam); r.render(sc, cam);
    out[id] = r.domElement.toDataURL('image/webp', 0.9);
    m.dispose();
  }
  r.dispose();
  return out;
};
