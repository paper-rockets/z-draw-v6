// PlantLayout.js
// Owner 2026-12-01 ('brushes for Meadows, Bunches (no grass), Individual (no grass)'): where the plants of a stroke stand, and
// a wind of its own for every plant. Sandbox only.
import * as THREE from 'three';

/** Roots along a stroke. 'bunch' = groups of 3 to 5 with room between the groups, 'lone' = single plants. [{ p, u }] */
export function layOut(curve, kind, r, rng) {
  const bunch = kind === 'bunch', out = [], far = (p, d) => out.every((o) => (o.p.x - p.x) ** 2 + (o.p.z - p.z) ** 2 >= d * d);
  const length = curve.isPoint ? 0 : curve.totalLength;
  const count = length ? Math.max(1, Math.min(bunch ? 60 : 160, Math.round(length / (bunch ? r * 6.4 : r * 2.2)))) : 1;
  for (let i = 0; i < count; i++) for (let t = 0; t < 6; t++) {
    const u = count === 1 ? 0.5 : (i + 0.5 + (rng() - 0.5) * 0.35) / count, at = curve.sampleAt(u), p = at.position.clone();
    if (length) p.addScaledVector(at.bitangent, (rng() - 0.5) * r * (bunch ? 1 : 0.8));
    if (!far(p, bunch ? r * 4.4 : r * 2)) continue;
    if (!bunch) { out.push({ p, u }); break; }
    const n = 3 + Math.floor(rng() * 3), turn = rng() * 6.283, d = r * (n === 3 ? 1.08 : 1.85), group = n === 3 ? [] : [p], around = n === 3 ? 3 : n - 1;
    for (let k = 0; k < around; k++) { const a = turn + ((k + (rng() - 0.5) * 0.12) / around) * 6.283, e = d * (0.96 + rng() * 0.1); group.push(p.clone().add(new THREE.Vector3(Math.cos(a) * e, 0, Math.sin(a) * e))); }
    for (const g of group) out.push({ p: g, u });
    break;
  }
  return out;
}

/** The same for the flower packs, which keep places as plain [x, y, z]. `sample(0..1)` gives { p, side }. */
export function layOutPlain(length, sample, kind, r, rng) {
  const curve = { isPoint: length < 0.015, totalLength: length, sampleAt(u) { const v = sample(u); return { position: new THREE.Vector3(...v.p), bitangent: new THREE.Vector3(...v.side) }; } };
  return layOut(curve, kind, r, rng).map((o) => o.p.toArray());
}

const OLD_WIND = 'vec3 windOff = wDir * disp + vec3(0.0, -abs(disp) * 0.28 * flex, 0.0);';
// every plant has its own beat, lean and side step; the shared wave still passes over all of them.
// A height shear: all parts of one plant move together, so a flower never leaves its stem.
const OWN_WIND = `float ownBeat = 1.35 + phase * 0.65;
       float ownLean = sin(uTime * ownBeat + phase * 6.28318) * 0.75 + sin(uTime * 3.7 + phase * 19.0) * 0.25;
       float ownSide = cos(uTime * (ownBeat * 0.83) + phase * 11.0) * 0.5;
       vec3 windOff = (wDir * (wave * 0.6 + ownLean * 0.4) + vec3(-wDir.z, 0.0, wDir.x) * (ownSide * 0.4)) * (0.085 * clamp(uWindStrength, 0.0, 2.0) * (worldPos.y - worldRoot.y));`;
export function ownWind(material) { material.vertexShader = material.vertexShader.replace(OLD_WIND, OWN_WIND); return material; }

// ---- plants that differ like real ones (owner 2026-12-01 'the procedural part, can it generate more variations, more natural',
// 'All five', 'the best looking brush meadows, while being super fast'). All of it is worked out per plant inside the one draw
// a stroke already has: no extra draws, no extra triangles.
const hash = (x, z, s) => { let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(s, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** The family a plant grows in: neighbours share how tall they are, which way they lean, their colour and their age. */
export function clumpOf(x, z, size, seed) {
  const gx = Math.floor(x / size), gz = Math.floor(z / size); let best = Infinity, cx = 0, cz = 0;
  for (let i = gx - 1; i <= gx + 1; i++) for (let j = gz - 1; j <= gz + 1; j++) {
    const d = ((i + 0.15 + 0.7 * hash(i, j, seed)) * size - x) ** 2 + ((j + 0.15 + 0.7 * hash(i, j, seed + 1)) * size - z) ** 2;
    if (d < best) { best = d; cx = i; cz = j; }
  }
  const r = (k) => hash(cx, cz, seed + 11 + k);
  return { tall: r(0), lean: r(1) * 6.283, bend: r(2), hue: r(3) - 0.5, age: r(4), set: r(5) };
}
/** One plant's life: its family, its age (-1 bud, 0 full bloom, 1 gone to seed) and how many of its flowering stems it has. */
export function lifeOf(p, rng, scale, seed, stems = 1) {
  const c = clumpOf(p.x, p.z, 0.5 * scale, Math.floor(seed) + 5), roll = rng();
  const own = roll < 0.12 ? -0.95 + rng() * 0.5 : roll < 0.8 ? (rng() - 0.5) * 0.5 : roll < 0.95 ? 0.45 + rng() * 0.35 : 0.86 + rng() * 0.14;
  const age = THREE.MathUtils.clamp(own + (c.age - 0.5) * 0.5, -1, 1);
  const keep = age < -0.6 ? 1 : Math.min(stems, 1 + Math.floor(Math.pow(rng(), 0.8) * stems));
  return { c, age, keep };
}
/** Age and number of stems as the one number the shader reads. keep 9 = everything. */
export const packLife = (keep = 9, age = 0) => keep + (THREE.MathUtils.clamp(age, -1, 1) + 1) * 0.4995;
/** Leans a plant the way its family leans (and now and then one is knocked over a little). */
const leanAxis = new THREE.Vector3(), leanQ = new THREE.Quaternion();
export function leanWith(q, c, rng) {
  const a = c.lean + (rng() - 0.5) * 1.2, by = (0.03 + 0.11 * c.bend) * (0.5 + rng()) + (rng() < 0.05 ? 0.22 : 0);
  return q.premultiply(leanQ.setFromAxisAngle(leanAxis.set(Math.cos(a), 0, Math.sin(a)), by));
}
const TAN = new THREE.Color('#b9a06c'), BUD = new THREE.Color('#6f9440');
/** Petals pale and brown as they age; buds are greener. */
export function ageColour(colour, age, c) {
  colour.offsetHSL(c.hue * 0.035, 0, c.hue * 0.07);
  if (age > 0.4) colour.lerp(TAN, Math.min(0.6, (age - 0.4) * 1.1)); else if (age < -0.5) colour.lerp(BUD, Math.min(0.3, (-age - 0.5) * 0.6));
  return colour;
}
/** Teaches a plant material to read aBloom (see NewFlowers.js make) and the packed life of each plant. */
export function plantLife(material) {
  const flare = /if \(aVertMeta\.z > 0\.5 && aVertMeta\.z < 3\.5\) \{\s*localP\.y \+= aInstMorph\.w \* aVertMeta\.w \* 0\.028;\s*\}/;
  if (!flare.test(material.vertexShader)) throw new Error('plantLife: not a toon plant');
  material.vertexShader = material.vertexShader.replace('void main() {', 'attribute vec4 aBloom;\n     void main() {').replace(flare, `float lifeQ = aBloom.w - 1.0;
       float lifeSlot = floor(lifeQ / 100.0 + 0.001), lifeStem = floor(mod(lifeQ, 100.0) / 10.0 + 0.001), lifeFar = mod(lifeQ, 10.0);
       float lifeAge = fract(aInstMorph.w) * 2.002 - 1.0 - 0.4 * lifeStem; // later stems flower later
       float lifeBud = clamp(-lifeAge * 1.3 - 0.15, 0.0, 1.0), lifeOld = clamp(lifeAge * 1.5 - 0.3, 0.0, 1.0);
       localP += aBloom.xyz * (lifeBud * g);
       localP.y -= lifeFar * lifeOld * 0.45 * g;
       // stems this plant does not have, petals that fell when it went to seed, and now and then one lost petal
       float lifeGap = floor(fract(phase * 13.7) * 160.0) + 1.0;
       if (lifeStem + 0.5 > floor(aInstMorph.w) || (lifeSlot > 0.5 && (aVertMeta.z < 2.5 || aVertMeta.z > 3.5) && (lifeOld > 0.93 || abs(lifeSlot - lifeGap) < 0.5))) localP = vec3(0.0);`);
  return material;
}

/** Where sunflowers look (owner 2026-12-01 'these sunflowers, can they rotate with the sun?'). One direction for all of them. */
export const sunflowerGaze = { value: new THREE.Vector3(0.3, 0.45, 1).normalize() };
/** Turns the marked head of every plant to the gaze, about the top of its own stem; each one is a little off, like real ones. */
export function turnHeads(material, pivot) {
  material.uniforms.uGaze = sunflowerGaze;
  const at = `vec3(${pivot.x.toFixed(4)}, ${pivot.y.toFixed(4)}, ${pivot.z.toFixed(4)})`;
  const swap = (a, b) => { if (!material.vertexShader.includes(a)) throw new Error('turnHeads: ' + a); material.vertexShader = material.vertexShader.replace(a, b); };
  swap('void main() {', `attribute float aHead;
     uniform vec3 uGaze;
     vec3 turnTo(vec3 v, vec3 from, vec3 to) {
       vec2 f = normalize(from.xz + vec2(1e-5, 0.0)), t = normalize(to.xz + vec2(1e-5, 0.0));
       float c = dot(f, t), s = f.x * t.y - f.y * t.x;
       v.xz = vec2(v.x * c - v.z * s, v.x * s + v.z * c);
       vec3 ahead = vec3(t.x, 0.0, t.y), side = vec3(t.y, 0.0, -t.x);
       float lift = asin(clamp(to.y, -1.0, 1.0)) - asin(clamp(from.y, -1.0, 1.0)), k = cos(lift), n = sin(lift);
       float a = dot(v, ahead), u = v.y;
       return side * dot(v, side) + ahead * (a * k - u * n) + vec3(0.0, a * n + u * k, 0.0);
     }
     void main() {`);
  // The head moves as one solid piece (owner pictures 2026-12-01: at Morning, heads turned far to the sun came out sheared,
  // petals a one-sided fan, green back pushed aside). So for head points: the stem's bow is taken at the neck, not per point;
  // the wind moves all of it alike.
  swap('float h = max(0.0, localP.y);', `float h = aHead > 0.5 ? max(0.0, ${pivot.y.toFixed(4)} * g) : max(0.0, localP.y);`);
  // No half-closed sunflower buds (owner 2026-12-01 'just the one with half closed leaves'): the closing was made for a head
  // that does not turn, so on a turned head it fanned the petals out to one side. Every sunflower head is now open.
  swap('localP += aBloom.xyz * (lifeBud * g);', 'localP += aBloom.xyz * (lifeBud * g) * (1.0 - aHead);');
  swap('float flex = aVertMeta.x * g;', 'float flex = (aHead > 0.5 ? 0.9 : aVertMeta.x) * g;');
  swap('// Lightweight traveling meadow wind wave', `mat3 spin = mat3(modelMatrix) * mat3(instanceMatrix);
       vec3 headFrom = normalize(spin * normalize(vec3(0.0, 0.42, 1.0))), headTo = normalize(uGaze + vec3(sin(phase * 41.0), sin(phase * 23.0) * 0.6, cos(phase * 67.0)) * 0.14);
       if (aHead > 0.5) {
         vec3 neckLocal = ${at} * vec3(xzScale, g, xzScale) + vec3(cos(aInstMorph.x) * bow, -abs(bow) * 0.20 * h, sin(aInstMorph.x) * bow);
         vec3 neck = (modelMatrix * (instanceMatrix * vec4(neckLocal, 1.0))).xyz;
         worldPos.xyz = neck + turnTo(worldPos.xyz - neck, headFrom, headTo);
       }
       // Lightweight traveling meadow wind wave`);
  swap('vec3 nWorld = transformNormalSafe(combinedMat, normal);', 'vec3 nWorld = transformNormalSafe(combinedMat, normal);\n       if (aHead > 0.5) nWorld = turnTo(nWorld, headFrom, headTo);');
  return material;
}
