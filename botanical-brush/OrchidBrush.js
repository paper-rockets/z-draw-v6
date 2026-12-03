// OrchidBrush.js
// Procedural 3D orchids, no textures: petals, lip, stem, buds and leaves are built from code, and the petal colours
// are painted in the material shader. Ported (names written out) from the owner's "Orchid_3D.html" brush demo.
// Four shapes (1 flower, 3 flowers, 10 flowers, bloom only) and six colours. One orchid is grown at a point, or a
// row of them is grown along the drawn line.
import * as THREE from 'three';
import { buildCurveSamples, createSeededRandom, resolveBrushSize } from './BotanicalBrushesExtra.js';

export const ORCHID_PALETTES = {
  pearl: { petal: '#fff7ee', edge: '#e4b1cf', vein: '#a43c89', lip: '#a92678' },
  blush: { petal: '#f1b8dd', edge: '#af489b', vein: '#8c277a', lip: '#981064' },
  plum: { petal: '#4c125b', edge: '#e06abd', vein: '#aa307d', lip: '#3a0d42', pattern: 3 },
  butter: { petal: '#fff0ad', edge: '#e5b468', vein: '#a76139', lip: '#b33e61' },
  blue: { petal: '#54cadb', edge: '#2586a5', vein: '#c82a98', lip: '#225f8f', pattern: 1 },
  aurora: { petal: '#4ed7df', edge: '#382182', vein: '#351275', lip: '#21113d', pattern: 2 }
};
export const ORCHID_PALETTE_NAMES = Object.keys(ORCHID_PALETTES);

// ---------------------------------------------------------------------------------------------------------------------
// Material: satin, vertex-coloured, with the petal pigment painted in the shader (veins, freckles, throat, ribs).
// ---------------------------------------------------------------------------------------------------------------------
export function createOrchidMaterial(paletteName = 'plum') {
  const palette = ORCHID_PALETTES[paletteName] || ORCHID_PALETTES.plum;
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, roughness: 0.53, metalness: 0, dithering: true
  });
  material.name = 'Orchid satin';
  const uniforms = {
    orchidPetal: { value: new THREE.Color(palette.petal) },
    orchidEdge: { value: new THREE.Color(palette.edge) },
    orchidVein: { value: new THREE.Color(palette.vein) },
    orchidLip: { value: new THREE.Color(palette.lip) },
    orchidPattern: { value: palette.pattern || 0 }
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'attribute float orchidPart;\nvarying float vOrchidPart;\nvarying vec2 vOrchidUV;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvOrchidPart = orchidPart; vOrchidUV = uv;');
    shader.fragmentShader = `varying float vOrchidPart;
varying vec2 vOrchidUV;
uniform vec3 orchidPetal, orchidEdge, orchidVein, orchidLip;
uniform float orchidPattern;
float hash21(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
#include <color_fragment>
float part = vOrchidPart;
vec2 q = vOrchidUV;
float across = abs(q.x*2.0-1.0);
if (part < 1.5) {
  float base = pow(1.0-q.y, 3.2);
  float rim = smoothstep(0.63,1.0,across)*sin(q.y*3.14159);
  float edgeMix = orchidPattern > 1.5 && orchidPattern < 2.5 ? rim*0.90+base*0.30 : rim*0.32+base*0.52;
  if(orchidPattern > 2.5) edgeMix = base*0.95+rim*0.08;
  vec3 pigment = mix(orchidPetal,orchidEdge,clamp(edgeMix,0.0,1.0));
  float branch = (q.x-0.5)*(7.0+q.y*13.0)+0.13*sin(q.y*11.0+across*5.0);
  float wave = abs(sin(branch*3.14159));
  float aa = max(fwidth(branch)*2.4,0.015);
  float lines = 1.0-smoothstep(0.015,aa+0.075,wave);
  float strength = orchidPattern > 0.5 && orchidPattern < 1.5 ? 0.44 : 0.08;
  float vein = lines*(strength+base*0.30)*smoothstep(0.03,0.25,q.y);
  if(orchidPattern > 0.5 && orchidPattern < 1.5) pigment=mix(pigment,orchidVein,base*0.55);
  pigment = mix(pigment,orchidVein,vein);
  vec2 grid = q*vec2(35.0,27.0);
  vec2 cell = floor(grid);
  float rnd = hash21(cell);
  vec2 offset = vec2(hash21(cell+3.1),hash21(cell+8.7))*0.46+0.27;
  float dist = length(fract(grid)-offset);
  float freckle = (1.0-smoothstep(0.08,0.16+fwidth(dist),dist))*step(0.70,rnd);
  float speckles = orchidPattern > 1.5 && orchidPattern < 2.5 ? freckle*0.92 : freckle*pow(1.0-q.y,2.5)*0.48;
  pigment = mix(pigment,orchidVein,speckles);
  diffuseColor.rgb *= pigment;
} else if (part < 2.5) {
  float rim = smoothstep(0.58,0.97,across);
  vec3 pigment = mix(orchidLip,orchidPetal,rim*0.82);
  float throat = (1.0-smoothstep(0.08,0.68,q.y))*(1.0-smoothstep(0.20,0.85,across));
  pigment = mix(pigment,vec3(0.95,0.54,0.035),throat*0.97);
  float line = pow(abs(sin((q.x-0.5)*44.0+q.y*4.0)),18.0);
  pigment = mix(pigment,orchidVein,line*0.38*(1.0-rim));
  diffuseColor.rgb *= pigment;
} else if (part > 3.5 && part < 4.5) {
  float rib = pow(abs(cos((q.x-0.5)*55.0)),12.0)*0.09;
  diffuseColor.rgb *= 0.86 + rib + 0.12*(1.0-across);
}
`);
  };
  material.customProgramCacheKey = () => 'orchid-pigment-v1';
  return material;
}

// ---------------------------------------------------------------------------------------------------------------------
// Geometry: one mesh for a whole orchid (flowers, stems, buds, leaves), parts tagged 0 petal, 1 side petal, 2 lip,
// 3 green, 4 leaf so the shader can paint each.
// ---------------------------------------------------------------------------------------------------------------------
class OrchidMeshBuilder {
  constructor() { this.p = []; this.c = []; this.uv = []; this.part = []; this.idx = []; }

  surface(uSeg, vSeg, fn, part, matrix, colour = '#ffffff') {
    const first = this.p.length / 3;
    const c = new THREE.Color(colour);
    const v3 = new THREE.Vector3();
    for (let v = 0; v <= vSeg; v++) {
      for (let u = 0; u <= uSeg; u++) {
        v3.copy(fn(u / uSeg, v / vSeg)).applyMatrix4(matrix);
        this.p.push(v3.x, v3.y, v3.z);
        this.c.push(c.r, c.g, c.b);
        this.uv.push(u / uSeg, v / vSeg);
        this.part.push(part);
      }
    }
    for (let v = 0; v < vSeg; v++) {
      for (let u = 0; u < uSeg; u++) {
        const a = first + v * (uSeg + 1) + u;
        const b = a + uSeg + 1;
        this.idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }

  finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('orchidPart', new THREE.Float32BufferAttribute(this.part, 1));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    // Seams: share one smooth normal between vertices that sit in the same place.
    const normals = g.attributes.normal;
    const groups = new Map();
    for (let i = 0; i < this.p.length / 3; i++) {
      const key = this.p.slice(i * 3, i * 3 + 3).map((n) => Math.round(n * 1e6)).join(',');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(i);
    }
    const sum = new THREE.Vector3();
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      sum.set(0, 0, 0);
      for (const i of list) sum.add(new THREE.Vector3().fromArray(normals.array, i * 3));
      sum.normalize();
      for (const i of list) normals.setXYZ(i, sum.x, sum.y, sum.z);
    }
    g.computeBoundingBox();
    g.computeBoundingSphere();
    g.name = 'Procedural orchid';
    return g;
  }
}

const identity = () => new THREE.Matrix4();
const place = (position, rotZ = 0, scale = 1, rotX = 0) =>
  new THREE.Matrix4().compose(position, new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, 0, rotZ)), new THREE.Vector3().setScalar(scale));

function petal(builder, matrix, angle, length, width, lift, broad, q, phase = 0) {
  const m = matrix.clone().multiply(new THREE.Matrix4().makeRotationZ(angle));
  builder.surface(q.u, q.v, (u, v) => {
    const side = u * 2 - 1;
    const f = Math.sin(Math.PI * v);
    const shape = Math.pow(Math.max(0, f), broad ? 0.58 : 0.86) * (0.78 + 0.22 * v) + 0.028 * (1 - v);
    const half = width * shape;
    const ripple = Math.sin(v * 19 + phase) * 0.016 * Math.pow(Math.abs(side), 3) * f;
    return new THREE.Vector3(
      side * half,
      length * v,
      lift * Math.sin(Math.min(1, v * 4) * Math.PI / 2)
        + (broad ? 0.1 * side * side * f + 0.025 * f + 0.035 * v * v : -0.025 * f + 0.015 * side * side * f) + ripple * 0.35
    );
  }, broad ? 0 : 1, m);
}

function tube(builder, points, radii, segments, part, colour) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(segments, false);
  builder.surface(6, segments, (u, v) => {
    const i = Math.min(segments, Math.round(v * segments));
    const r = THREE.MathUtils.lerp(radii[0], radii[1], v);
    const a = u * Math.PI * 2;
    return curve.getPoint(v).addScaledVector(frames.normals[i], r * Math.cos(a)).addScaledVector(frames.binormals[i], r * Math.sin(a));
  }, part, identity(), colour);
}

function ellipsoid(builder, matrix, radii, colour, us = 8, vs = 6) {
  builder.surface(us, vs, (u, v) => {
    const a = u * Math.PI * 2;
    const s = Math.sin(v * Math.PI);
    return new THREE.Vector3(radii[0] * Math.cos(a) * s, radii[1] * Math.cos(v * Math.PI), radii[2] * Math.sin(a) * s);
  }, 3, matrix, colour);
}

function bloom(builder, m, q) {
  petal(builder, m, 0, 0.93, 0.32, -0.055, false, q, 0);
  petal(builder, m, 2.23, 0.88, 0.29, -0.08, false, q, 1);
  petal(builder, m, -2.23, 0.88, 0.29, -0.08, false, q, 2);
  petal(builder, m, 1.15, 0.94, 0.52, 0.025, true, q, 0.7);
  petal(builder, m, -1.15, 0.94, 0.52, 0.025, true, q, 1.2);
  ellipsoid(builder, m.clone().multiply(place(new THREE.Vector3(0, 0, -0.04))), [0.09, 0.1, 0.09], '#527c3b');
  ellipsoid(builder, m.clone().multiply(place(new THREE.Vector3(0, -0.025, 0.12))), [0.105, 0.12, 0.15], '#fff1e4');
  for (const side of [-1, 1]) {
    builder.surface(q.u, Math.max(5, q.v - 2), (u, v) => {
      const s = u * 2 - 1;
      const f = Math.sin(Math.PI * v);
      return new THREE.Vector3(side * (0.07 + 0.18 * v + s * 0.115 * f), -0.025 - 0.27 * v + 0.04 * s * f, 0.19 + 0.29 * v + 0.14 * s * s * f);
    }, 2, m);
  }
  builder.surface(q.u, q.v, (u, v) => {
    const s = u * 2 - 1;
    const f = Math.sin(Math.PI * v);
    const w = 0.065 * (1 - v) + 0.245 * Math.pow(Math.max(0, f), 0.85) * (0.45 + 0.55 * v);
    return new THREE.Vector3(s * w, -0.11 - 0.47 * v + 0.035 * s * s * f, 0.25 + 0.31 * Math.sin(v * Math.PI * 0.72) + 0.08 * s * s * f + 0.025 * Math.cos(s * 10) * v * v);
  }, 2, m);
  const us = Math.max(8, q.u);
  const vs = q.u === 6 ? 6 : 8;
  const column = m.clone().multiply(place(new THREE.Vector3(0, 0.045, 0.22), 0, 1, -0.95));
  builder.surface(us, vs, (u, v) => {
    const a = u * Math.PI * 2;
    const s = Math.sin(v * Math.PI);
    return new THREE.Vector3(0.073 * Math.cos(a) * s, 0.155 * Math.cos(v * Math.PI), 0.072 * Math.sin(a) * s);
  }, 3, column, '#fff1d3');
  builder.surface(us, q.u === 6 ? 5 : 6, (u, v) => {
    const a = u * Math.PI * 2;
    const s = Math.sin(v * Math.PI);
    return new THREE.Vector3(0.066 * Math.cos(a) * s, 0.04 + 0.068 * Math.cos(v * Math.PI), 0.32 + 0.052 * Math.sin(a) * s);
  }, 3, m, '#ffe4a3');
}

const cache = new Map();
/** preset: 'stem' (1 flower) | 'sprig' (3 flowers) | 'cluster' (10 flowers). Cached, shared by every stroke. */
export function getOrchidGeometry(preset = 'cluster', quality = 'standard') {
  const key = preset + '|' + quality;
  if (cache.has(key)) return cache.get(key);
  const b = new OrchidMeshBuilder();
  const q = quality === 'low' ? { u: 6, v: 7 } : { u: 10, v: 12 };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  {
    const cluster = preset === 'cluster';
    const stems = cluster
      ? [[V(-0.04, 0, 0), V(-0.12, 1.3, -0.08), V(-0.31, 2.43, -0.02), V(-0.66, 3.16, 0), V(-1.2, 2.89, 0.1)],
         [V(0.04, 0, -0.03), V(0.12, 1.35, -0.12), V(0.32, 2.72, -0.1), V(0.83, 3.64, -0.04), V(1.26, 3.3, 0.03)]]
      : [[V(0, 0, 0), V(-0.12, 0.85, -0.04), V(0.03, 1.72, -0.04), V(0.59, 2.37, -0.02)]];
    for (let s = 0; s < stems.length; s++) {
      const pts = stems[s];
      const curve = new THREE.CatmullRomCurve3(pts);
      const dir = s === 0 ? -1 : 1;
      tube(b, pts, [0.034, 0.012], cluster ? 32 : 24, 3, '#4b7139');
      const flowers = cluster
        ? Array.from({ length: 5 }, (_, y) => [0.49 + y * 0.115 + s * 0.015, dir * (y % 2 ? 0.09 : -0.06), dir * 0.1 + Math.sin(y * 2.7) * 0.13, 0.48 - y * 0.025])
        : preset === 'stem' ? [[0.73, 0.04, 0.09, 0.68]] : [[0.48, -0.13, -0.18, 0.58], [0.7, 0.2, 0.16, 0.54], [0.87, 0.25, -0.12, 0.46]];
      for (let f = 0; f < flowers.length; f++) {
        const [at, dx, roll, size] = flowers[f];
        const scale = size * (flowers.length > 1 ? 0.88 : 1);
        const joint = curve.getPoint(at);
        const flowerPos = joint.clone().add(V(dx, 0.04, cluster ? 0.24 : 0.16));
        const matrix = place(flowerPos, roll, scale, -0.06 + (cluster ? Math.sin(f * 2.2) * 0.1 : 0));
        if (cluster) matrix.multiply(new THREE.Matrix4().makeRotationY(dir * 0.2 + Math.sin(f * 2.3) * 0.3));
        const neckEnd = V(0, 0, -0.07).applyMatrix4(matrix);
        tube(b, [joint, joint.clone().lerp(neckEnd, 0.5).add(V(0, 0.035, 0)), neckEnd], [0.018, 0.013], 5, 3, '#5f8746');
        ellipsoid(b, place(joint), [0.035, 0.045, 0.035], '#658847');
        bloom(b, matrix, q);
      }
      const buds = cluster ? [[0.98, dir * 0.14, -0.18, 0.85], [1, dir * 0.29, -0.3, 0.62]] : [[0.95, 0.12, 0.16, 1], [1, 0.18, 0.1, 0.78]];
      for (const [at, dx, dz, size] of buds) {
        const joint = curve.getPoint(at);
        const tip = joint.clone().add(V(dx, dz, 0.025));
        tube(b, [joint, joint.clone().lerp(tip, 0.5), tip], [0.014, 0.01], 5, 3, '#6a8b45');
        ellipsoid(b, place(tip.clone().add(V(0, 0.075 * size, 0)), -0.7, size), [0.072, 0.12, 0.065], at === 1 ? '#77964e' : '#b3a17e', 8, 7);
      }
    }
    const leaves = [[1.04, 0.22, 1.05, -0.24, 0.1], [0.94, 0.24, -1.06, 0.28, -0.1], [0.72, 0.19, 1.42, 1.1, 0.17], [0.67, 0.17, -1.38, -1, 0.08]];
    if (cluster) leaves.push([1.13, 0.19, 0.66, 0.8, -0.05], [1.04, 0.18, -0.7, -0.75, 0.04]);
    for (const [len, wid, rotZ, rotY, tilt] of leaves) {
      const m = place(V(0, 0.055, 0), rotZ, 1, tilt).multiply(new THREE.Matrix4().makeRotationY(rotY));
      b.surface(q.u, q.v, (u, v) => {
        const s = u * 2 - 1;
        const f = Math.sin(Math.PI * v);
        return new THREE.Vector3(s * wid * Math.pow(f, 0.65), len * v, 0.27 * Math.sin(v * Math.PI * 0.85) + 0.08 * s * s * f);
      }, 4, m, '#396b3d');
    }
    ellipsoid(b, place(V(0, 0.045, 0)), [0.065, 0.095, 0.065], '#557340');
  }
  const geometry = b.finish();
  cache.set(key, geometry);
  return geometry;
}

// Height of one orchid at scale 1, so the brush can size and space them.
const PRESET_INFO = {
  bloom: { height: 1.0, spacing: 1.7 },
  stem: { height: 2.4, spacing: 1.5 },
  sprig: { height: 2.4, spacing: 2.0 },
  cluster: { height: 3.6, spacing: 3.0 }
};
// World size of one orchid at the brush default size (0.05): the cluster comes out about 0.7 tall.
const WORLD_PER_UNIT = 4.0;

const up = new THREE.Vector3(0, 1, 0);
const tmpQ = new THREE.Quaternion();
const tmpYaw = new THREE.Quaternion();
const tmpSway = new THREE.Quaternion();
const tmpAxis = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const tmpMatrix = new THREE.Matrix4();

/**
 * Grows orchids along the line. options: size (multiplier or world size), seed, palette (one of ORCHID_PALETTE_NAMES;
 * none = a mix of all six), growthSpeed, initialGrowth (0 grows from nothing, 1 is fully grown), density.
 */
export function paintOrchid(system, points, options = {}, preset = 'cluster') {
  const info = PRESET_INFO[preset] || PRESET_INFO.cluster;
  const rng = createSeededRandom(options.seed ?? Math.floor(Math.random() * 1e9));
  const size = resolveBrushSize(0.05, options.size);
  const s0 = size * WORLD_PER_UNIT;
  const curve = buildCurveSamples(points);
  const density = THREE.MathUtils.clamp(options.density ?? 1, 0.4, 2);
  const spacing = Math.max(1e-4, info.spacing * s0 / density);
  const count = Math.max(1, Math.min(160, Math.floor(curve.totalLength / spacing) + 1));
  const onePlace = curve.points.length <= 2 && curve.totalLength < 0.05;
  const total = onePlace ? 1 : count;

  const names = ORCHID_PALETTES[options.palette] ? [options.palette] : ORCHID_PALETTE_NAMES;
  const geometry = getOrchidGeometry(preset, 'standard');
  const items = [];
  for (let i = 0; i < total; i++) {
    const u = total === 1 ? 0.5 : i / (total - 1);
    const sample = curve.sampleAt(onePlace ? 0 : u);
    const lateral = (rng() - 0.5) * s0 * 0.5;
    const position = sample.position.clone().addScaledVector(sample.bitangent, lateral);
    const align = new THREE.Quaternion().setFromUnitVectors(up, sample.normal);
    const yaw = rng() * Math.PI * 2;
    items.push({
      position, align, yaw, u,
      scale: s0 * (0.8 + rng() * 0.4),
      palette: names[Math.floor(rng() * names.length)],
      phase: rng() * Math.PI * 2,
      slot: 0
    });
  }

  const group = new THREE.Group();
  const materials = [];
  const layers = [];
  for (const name of names) {
    const mine = items.filter((it) => it.palette === name);
    if (!mine.length) continue;
    const material = createOrchidMaterial(name);
    const mesh = new THREE.InstancedMesh(geometry, material, mine.length);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mine.forEach((it, k) => { it.slot = k; });
    group.add(mesh);
    materials.push(material);
    layers.push({ mesh, items: mine });
  }

  const growthSpeed = THREE.MathUtils.clamp(options.growthSpeed ?? 1, 0.2, 2.5);
  const record = {
    id: options.id !== undefined ? options.id : THREE.MathUtils.generateUUID(),
    type: 'orchid',
    group,
    materials,
    meshes: [], // the shared orchid geometry stays alive for later strokes
    growth: THREE.MathUtils.clamp(options.initialGrowth ?? 0, 0, 1),
    growthSpeed,
    isGrowing: (options.initialGrowth ?? 0) < 1,
    update(dt) {
      if (this.growth < 1) {
        this.growth = Math.min(1, this.growth + dt * 0.45 * this.growthSpeed);
        this.isGrowing = this.growth < 1;
      }
      const wind = system && system.sharedUniforms ? system.sharedUniforms.uWindStrength.value : 0;
      if (!this.isGrowing && wind < 0.001 && this._settled) return;
      this._settled = !this.isGrowing && wind < 0.001;
      writeMatrices(system, layers, this.growth, wind);
    },
    setGrowth(v) { this.growth = THREE.MathUtils.clamp(v, 0, 1); this.isGrowing = this.growth < 1; this._settled = false; },
    resetGrowth() { this.setGrowth(0); },
    dispose() { for (const m of materials) m.dispose(); }
  };
  group.name = 'botanical_stroke_' + record.id;
  group.userData.strokeId = record.id;
  group.userData.strokeRecord = record;
  group.userData.update = (dt) => record.update(dt);
  group.userData.setGrowth = (v) => record.setGrowth(v);
  writeMatrices(system, layers, record.growth, 0);

  if (system && system.rootGroup) system.rootGroup.add(group);
  if (system && system.strokes) system.strokes.set(record.id, record);
  return record;
}

function easeOutBack(t) {
  const c = 1.4;
  const x = t - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
}

function writeMatrices(system, layers, growth, wind) {
  const time = system && system.sharedUniforms ? system.sharedUniforms.uTime.value : 0;
  const dir = system && system.sharedUniforms ? system.sharedUniforms.uWindDir.value : null;
  for (const layer of layers) {
    for (const it of layer.items) {
      // Orchids further along the line start a little later, so the row grows like a drawn line.
      const g = THREE.MathUtils.clamp(growth * 1.7 - it.u * 0.7, 0, 1);
      const s = it.scale * Math.max(0.0001, g <= 0 ? 0 : easeOutBack(g));
      tmpYaw.setFromAxisAngle(up, it.yaw);
      tmpQ.copy(it.align).multiply(tmpYaw);
      if (wind > 0.001 && dir) {
        const angle = Math.sin(time * 1.3 + it.phase) * 0.05 * wind + 0.04 * wind;
        tmpAxis.set(-dir.z, 0, dir.x).normalize();
        tmpSway.setFromAxisAngle(tmpAxis, angle);
        tmpQ.premultiply(tmpSway);
      }
      tmpScale.setScalar(g <= 0 ? 0.0001 : s);
      tmpMatrix.compose(it.position, tmpQ, tmpScale);
      layer.mesh.setMatrixAt(it.slot, tmpMatrix);
    }
    layer.mesh.instanceMatrix.needsUpdate = true;
  }
}
