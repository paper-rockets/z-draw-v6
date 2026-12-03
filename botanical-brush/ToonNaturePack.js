// ToonNaturePack.js
// 4 fully instanced cel-shaded procedural vegetation brushes for mobile GPUs (Galaxy Tab S6 Lite):
//   1. paintGhibliTreeCopse  (saplings -> shade trees, gnarled trunks, shadow-core + sunlit cloud puffs)
//   2. paintGoldenWheatField (dense nodding wheat/barley rows, rolling anime wind waves)
//   3. paintDandelionPatch   (yellow blooms + white seed puffballs + GPU-drifting parachute seeds)
//   4. paintMossyLog         (instanced gnarled fallen log segments + moss pillows + shelf fungi + mini ferns)
// Zero textures, 3 shared lightweight shader programs, linear->sRGB output.
// Copied from the other AI's reply 2026-11-27. One change: the three 'precision mediump float;' lines in the fragment
// shaders are removed (three.js adds its own precision line; a second one made the Toon Meadow fail to link in the app).
import * as THREE from 'three';
import { lightFlowers } from './lightFlowers.js';

// ============================================================================
// PALETTES
// ============================================================================

export const TOON_NATURE_PALETTES = {
  golden_wheat: {
    harvestGold: {
      name: 'Harvest Gold',
      stalkBase: '#877a2b', stalkTip: '#d9be48',
      headBase: '#d49a2a', headSun: '#ffe97d',
      turf: '#6e8c32'
    },
    sunlitBarley: {
      name: 'Sunlit Barley',
      stalkBase: '#788530', stalkTip: '#d4cc55',
      headBase: '#deb545', headSun: '#fff3a1',
      turf: '#5d9435'
    },
    springWheat: {
      name: 'Spring Wheat',
      stalkBase: '#42782c', stalkTip: '#94bf42',
      headBase: '#8fb83d', headSun: '#e5eb6c',
      turf: '#4c8c32'
    },
    amberSunset: {
      name: 'Amber Sunset',
      stalkBase: '#8a6224', stalkTip: '#db9c37',
      headBase: '#d97b24', headSun: '#ffd269',
      turf: '#78732a'
    }
  },
  dandelion_patch: {
    sunnyMeadow: {
      name: 'Sunny Meadow',
      grassMid: '#5ea338', grassTip: '#cce052',
      yellowBase: '#f5a614', yellowTip: '#fff05c',
      puffCore: '#d9e3eb', puffTip: '#ffffff',
      seedCol: '#fffdf5'
    },
    pastelBreeze: {
      name: 'Pastel Breeze',
      grassMid: '#4f9946', grassTip: '#b8db63',
      yellowBase: '#ffba26', yellowTip: '#fff585',
      puffCore: '#e3e8f5', puffTip: '#ffffff',
      seedCol: '#ffffff'
    },
    goldenEvening: {
      name: 'Golden Evening',
      grassMid: '#739933', grassTip: '#e3d652',
      yellowBase: '#eb8d14', yellowTip: '#ffe366',
      puffCore: '#f2e6d5', puffTip: '#fffaf0',
      seedCol: '#fff8e6'
    }
  },
};

export const TOON_NATURE_BRUSH_REGISTRY = [
  { id: 'botanical_golden_wheat', name: 'Golden Wheat Field', variety: 'golden_wheat', category: 'Ground Cover', defaultSize: 0.05 },
  { id: 'botanical_dandelion_patch', name: 'Dandelion Patch', variety: 'dandelion_patch', category: 'Flowers', defaultSize: 0.05 },
];

// ============================================================================
// DETERMINISTIC RNG & CURVE SAMPLING
// ============================================================================

function createRng(seedInput) {
  let s = 2166136261 >>> 0;
  if (typeof seedInput === 'number' && Number.isFinite(seedInput)) {
    s = (Math.floor(seedInput * 1000003) ^ 0x9e3779b9) >>> 0;
  } else if (typeof seedInput === 'string') {
    for (let i = 0; i < seedInput.length; i++) {
      s = Math.imul(s ^ seedInput.charCodeAt(i), 16777619) >>> 0;
    }
  }
  if (s === 0) s = 1337;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleCurve(points) {
  const valid = [];
  if (Array.isArray(points)) {
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p && p.position) {
        valid.push({
          position: new THREE.Vector3(p.position.x, p.position.y, p.position.z),
          normal: new THREE.Vector3(p.normal?.x ?? 0, p.normal?.y ?? 1, p.normal?.z ?? 0).normalize()
        });
      } else if (p && typeof p.x === 'number') {
        valid.push({ position: new THREE.Vector3(p.x, p.y, p.z), normal: new THREE.Vector3(0, 1, 0) });
      }
    }
  }
  if (valid.length === 0) {
    valid.push({ position: new THREE.Vector3(0, 0, 0), normal: new THREE.Vector3(0, 1, 0) });
  }
  if (valid.length === 1) {
    const p0 = valid[0];
    const off = Math.abs(p0.normal.x) > 0.9 ? new THREE.Vector3(0, 0.05, 0) : new THREE.Vector3(0.05, 0, 0);
    valid.push({ position: p0.position.clone().add(off), normal: p0.normal.clone() });
  }

  const cum = [0];
  let totalLength = 0;
  for (let i = 1; i < valid.length; i++) {
    totalLength += valid[i].position.distanceTo(valid[i - 1].position);
    cum.push(totalLength);
  }
  totalLength = Math.max(0.0001, totalLength);

  return {
    totalLength,
    isPoint: totalLength < 0.06,
    sampleAt(u) {
      const target = THREE.MathUtils.clamp(u, 0, 1) * totalLength;
      let idx = 0;
      while (idx < cum.length - 2 && cum[idx + 1] < target) idx++;
      const d0 = cum[idx];
      const d1 = cum[idx + 1];
      const frac = d1 > d0 ? (target - d0) / (d1 - d0) : 0;
      const a = valid[idx];
      const b = valid[idx + 1];

      const position = new THREE.Vector3().lerpVectors(a.position, b.position, frac);
      const normal = new THREE.Vector3().lerpVectors(a.normal, b.normal, frac).normalize();
      const tangent = new THREE.Vector3().subVectors(b.position, a.position);
      if (tangent.lengthSq() < 1e-8) tangent.set(1, 0, 0);
      else tangent.normalize();

      const bitangent = new THREE.Vector3().crossVectors(normal, tangent);
      if (bitangent.lengthSq() < 1e-8) bitangent.set(0, 0, 1);
      else bitangent.normalize();
      tangent.crossVectors(bitangent, normal).normalize();

      return { position, normal, tangent, bitangent };
    }
  };
}

function resolvePalette(brushKey, paletteOpt, seedNum) {
  const dict = TOON_NATURE_PALETTES[brushKey];
  const keys = Object.keys(dict);
  if (typeof paletteOpt === 'string') {
    if (dict[paletteOpt]) return dict[paletteOpt];
    const lower = paletteOpt.toLowerCase();
    for (const k of keys) {
      if (dict[k].name.toLowerCase() === lower) return dict[k];
    }
  }
  if (typeof paletteOpt === 'number') {
    return dict[keys[Math.abs(Math.floor(paletteOpt)) % keys.length]];
  }
  return dict[keys[0]];
}

// ============================================================================
// GEOMETRY BUILDER
// Vertex attribute aVertMeta = (flex, shadeBias, partId, subGrad)
// partId:
//   0 = foliage / grass / canopy puff (aInstColorA -> B -> C + wind band)
//   1 = bark / trunk / gnarled log (striated wood bands, warm brown shadow)
//   2 = golden wheat ear / yellow dandelion / shelf fungi (sunlit B -> C)
//   3 = white dandelion puffball (luminous airy white + soft sky shadow + bright halo)
//   4 = velvety moss pillow (lush emerald-chartreuse dome)
// ============================================================================

const _vTmp = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);

class PackMeshBuilder {
  constructor() {
    this.pos = [];
    this.uv = [];
    this.meta = [];
    this.idx = [];
  }

  push(x, y, z, u, v, flex, shadeBias, partId, subGrad) {
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    this.meta.push(flex, shadeBias, partId, subGrad);
  }

  addTube(pts, r0, r1, radSegs, tubSegs, flex0, flex1, partId, rootFlare = 0.0, gnarl = 0.0) {
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    const points = [];
    const tangents = [];
    for (let i = 0; i <= tubSegs; i++) {
      const t = i / tubSegs;
      points.push(curve.getPointAt(t));
      tangents.push(curve.getTangentAt(t).normalize());
    }

    const normals = [];
    const binormals = [];
    const t0 = tangents[0];
    const ref = Math.abs(t0.y) < 0.9 ? _vUp : new THREE.Vector3(1, 0, 0);
    const n0 = new THREE.Vector3().crossVectors(t0, ref).normalize();
    normals.push(n0);
    binormals.push(new THREE.Vector3().crossVectors(t0, n0).normalize());

    const axis = new THREE.Vector3();
    const q = new THREE.Quaternion();
    for (let i = 1; i <= tubSegs; i++) {
      const prevT = tangents[i - 1];
      const curT = tangents[i];
      const nextN = normals[i - 1].clone();
      axis.crossVectors(prevT, curT);
      const s = axis.length();
      if (s > 1e-5) {
        axis.normalize();
        q.setFromAxisAngle(axis, Math.atan2(s, THREE.MathUtils.clamp(prevT.dot(curT), -1, 1)));
        nextN.applyQuaternion(q);
      }
      nextN.projectOnPlane(curT).normalize();
      normals.push(nextN);
      binormals.push(new THREE.Vector3().crossVectors(curT, nextN).normalize());
    }

    const base = this.pos.length / 3;
    for (let i = 0; i <= tubSegs; i++) {
      const t = i / tubSegs;
      const baseR = THREE.MathUtils.lerp(r0, r1, Math.pow(t, 0.85));
      const flare = rootFlare > 0 ? Math.pow(Math.max(0, 1 - t * 3.4), 2.0) * rootFlare : 0;
      const P = points[i];
      const N = normals[i];
      const B = binormals[i];
      const flex = THREE.MathUtils.lerp(flex0, flex1, t);
      const shade = THREE.MathUtils.lerp(0.76, 1.0, t);

      for (let j = 0; j <= radSegs; j++) {
        const u = j / radSegs;
        const a = u * Math.PI * 2;
        const rootLobe = flare > 0 ? 1.0 + flare * (0.65 + 0.45 * Math.cos(a * 3.0)) : 1.0;
        const knot = gnarl > 0 ? 1.0 + gnarl * Math.sin(a * 2.0 + t * 8.0) * Math.sin(t * Math.PI) : 1.0;
        const r = baseR * rootLobe * knot;
        const c = Math.cos(a);
        const s = Math.sin(a);
        this.push(
          P.x + (N.x * c + B.x * s) * r,
          P.y + (N.y * c + B.y * s) * r,
          P.z + (N.z * c + B.z * s) * r,
          u, t, flex, shade, partId, t
        );
      }
    }

    const stride = radSegs + 1;
    for (let i = 0; i < tubSegs; i++) {
      for (let j = 0; j < radSegs; j++) {
        const a = base + i * stride + j;
        const b = base + (i + 1) * stride + j;
        const c = base + (i + 1) * stride + j + 1;
        const d = base + i * stride + j + 1;
        this.idx.push(a, b, d, b, c, d);
      }
    }

    return {
      apex: points[tubSegs].clone(),
      apexDir: tangents[tubSegs].clone(),
      pointAt: (t) => curve.getPointAt(t),
      tangentAt: (t) => curve.getTangentAt(t).normalize()
    };
  }

  addBlade(origin, quat, length, width, arch, flex0, flex1, partId = 0) {
    const base = this.pos.length / 3;
    const rows = [{ t: 0.0, w: 1.0 }, { t: 0.38, w: 0.82 }, { t: 0.74, w: 0.48 }];
    for (let i = 0; i < rows.length; i++) {
      const t = rows[i].t;
      const hw = width * 0.5 * rows[i].w;
      const y = length * (t - 0.12 * t * t * t);
      const z = arch * Math.pow(t, 1.75);
      const flex = THREE.MathUtils.lerp(flex0, flex1, t);
      const shade = THREE.MathUtils.lerp(0.74, 1.0, t);

      _vTmp.set(-hw, y, z).applyQuaternion(quat).add(origin);
      this.push(_vTmp.x, _vTmp.y, _vTmp.z, 0.0, t, flex, shade, partId, t);
      _vTmp.set(hw, y, z).applyQuaternion(quat).add(origin);
      this.push(_vTmp.x, _vTmp.y, _vTmp.z, 1.0, t, flex, shade, partId, t);
    }

    const tip = this.pos.length / 3;
    _vTmp.set(0, length * 0.88, arch).applyQuaternion(quat).add(origin);
    this.push(_vTmp.x, _vTmp.y, _vTmp.z, 0.5, 1.0, flex1, 1.0, partId, 1.0);

    this.idx.push(
      base + 0, base + 1, base + 2, base + 1, base + 3, base + 2,
      base + 2, base + 3, base + 4, base + 3, base + 5, base + 4,
      base + 4, base + 5, tip
    );
  }

  addPuff(origin, quat, rx, ry, rz, rings, segs, flex, partId, lobeFreq = 0, lobeAmp = 0) {
    const base = this.pos.length / 3;
    for (let ir = 0; ir <= rings; ir++) {
      const v = ir / rings;
      const phi = v * Math.PI;
      const sp = Math.sin(phi);
      const cp = Math.cos(phi);
      const y = (cp * 0.5 + 0.5) * ry;
      const subG = 1.0 - v;
      const shade = THREE.MathUtils.lerp(0.72, 1.04, subG);

      for (let is = 0; is <= segs; is++) {
        const u = is / segs;
        const theta = u * Math.PI * 2;
        const lobe = lobeFreq > 0 ? 1.0 + lobeAmp * Math.sin(theta * lobeFreq + 0.4) * sp : 1.0;
        _vTmp.set(Math.cos(theta) * sp * rx * lobe, y, Math.sin(theta) * sp * rz * lobe)
          .applyQuaternion(quat).add(origin);
        this.push(_vTmp.x, _vTmp.y, _vTmp.z, u, subG, flex, shade, partId, subG);
      }
    }

    const stride = segs + 1;
    for (let ir = 0; ir < rings; ir++) {
      for (let is = 0; is < segs; is++) {
        const a = base + ir * stride + is;
        const b = base + (ir + 1) * stride + is;
        const c = base + (ir + 1) * stride + is + 1;
        const d = base + ir * stride + is + 1;
        // Owner 2026-11-27 (as light as possible): the top and bottom rows are a single point, so half of their
        // triangles have no area and are left out. Same shape, fewer triangles.
        if (ir > 0) this.idx.push(a, b, d);
        if (ir < rings - 1) this.idx.push(b, c, d);
      }
    }
  }

  addPetal(origin, quat, length, width, cup, arch, flex, partId) {
    const base = this.pos.length / 3;
    const stops = [0.0, 0.35, 0.72, 0.92, 1.0];
    for (let iv = 0; iv < stops.length; iv++) {
      const v = stops[iv];
      const tipT = Math.max(0.0, (v - 0.68) / 0.32);
      const tipRound = Math.sqrt(Math.max(0.0, 1.0 - tipT * tipT));
      const swell = 0.25 + 0.75 * Math.sin(Math.min(1.0, v / 0.75) * Math.PI * 0.5);
      const hw = width * 0.5 * swell * tipRound;
      const yArch = arch * Math.sin(v * Math.PI * 0.8);

      for (let iu = 0; iu <= 2; iu++) {
        const u = iu / 2;
        const un = u * 2 - 1;
        _vTmp.set(un * hw, yArch + cup * un * un * Math.sin(v * Math.PI), length * v)
          .applyQuaternion(quat).add(origin);
        this.push(_vTmp.x, _vTmp.y, _vTmp.z, u, v, flex, THREE.MathUtils.lerp(0.84, 1.0, v), partId, v);
      }
    }

    for (let iv = 0; iv < stops.length - 1; iv++) {
      for (let iu = 0; iu < 2; iu++) {
        const a = base + iv * 3 + iu;
        const b = base + (iv + 1) * 3 + iu;
        const c = base + (iv + 1) * 3 + iu + 1;
        const d = base + iv * 3 + iu + 1;
        // the last row is a single point (tip): its second triangle has no area
        if (iv === stops.length - 2) this.idx.push(a, b, d);
        else this.idx.push(a, b, d, b, c, d);
      }
    }
  }

  finish(normalUpBlend = 0.0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aVertMeta', new THREE.Float32BufferAttribute(this.meta, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();

    if (normalUpBlend > 0) {
      const n = g.attributes.normal;
      const v = new THREE.Vector3();
      for (let i = 0; i < n.count; i++) {
        v.fromBufferAttribute(n, i).lerp(_vUp, normalUpBlend).normalize();
        n.setXYZ(i, v.x, v.y, v.z);
      }
    }
    return g;
  }
}

// ============================================================================
// CACHED GEOMETRIES FOR ALL 4 BRUSHES
// ============================================================================

let _packGeos = null;

function getPackGeometries() {
  if (_packGeos) return _packGeos;
  _packGeos = {
    shadow: buildShadowQuad(),
    // Golden Wheat
    wheatCluster: buildWheatCluster(),
    shortTurf: buildShortTurf(),
    // Dandelion Patch
    dandelionYellow: buildYellowDandelion(),
    dandelionPuff: buildWhitePuffball(),
    dandelionSeed: buildParachuteSeed(),
  };
  return _packGeos;
}

function buildShadowQuad() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 1, 0], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** 2a. 3-Stalk Golden Wheat / Barley Cluster (curved culms + nodding braided grain ears + fine awns, ~150 tris) */
function buildWheatCluster() {
  const b = new PackMeshBuilder();
  const lite = lightFlowers.on, grains = lite ? 4 : 6; // owner 2026-12-01: lighter, fewer but fuller grains
  const stalks = [
    { ox:  0.00, oz:  0.00, yaw: 0.2, h: 1.00, arch: 0.32 },
    { ox: -0.06, oz:  0.05, yaw: 2.3, h: 0.88, arch: 0.36 },
    { ox:  0.06, oz: -0.04, yaw: 4.5, h: 0.94, arch: 0.34 }
  ];

  const qRot = new THREE.Quaternion();
  const qSpin = new THREE.Quaternion();
  const qLocal = new THREE.Quaternion();

  for (const s of stalks) {
    qRot.setFromAxisAngle(_vUp, s.yaw);
    const pts = [
      new THREE.Vector3(0, 0.0, 0),
      new THREE.Vector3(0, 0.36 * s.h, 0.03 * s.arch),
      new THREE.Vector3(0, 0.72 * s.h, 0.14 * s.arch),
      new THREE.Vector3(0, 0.96 * s.h, 0.42 * s.arch),
      new THREE.Vector3(0, 0.90 * s.h, 0.72 * s.arch)
    ].map((p) => p.applyQuaternion(qRot).add(new THREE.Vector3(s.ox, 0, s.oz)));

    const culm = b.addTube(pts, 0.008, 0.004, 3, lite ? 3 : 4, 0.0, 1.0, 0); // 4 segments (was 5)

    // One slender waving leaf blade emerging halfway up the stalk
    const mid = culm.pointAt(0.35);
    qLocal.setFromEuler(new THREE.Euler(0.45, s.yaw + 0.9, 0, 'YXZ'));
    b.addBlade(mid, qLocal, 0.32 * s.h, 0.042, 0.18, 0.35, 0.65, 0);

    // Heavy nodding braided barley/wheat ear (6 staggered golden spikelet puffs, partId = 2)
    for (let k = 0; k < grains; k++) {
      const f = k / (grains - 1);
      const t = 0.66 + f * 0.32;
      const p = culm.pointAt(t);
      const dir = culm.tangentAt(t);
      const env = Math.sin(Math.pow(f * 0.85 + 0.12, 0.75) * Math.PI);
      const side = (k % 2 === 0 ? 1 : -1) * 0.55;

      qSpin.setFromUnitVectors(_vUp, dir);
      qLocal.setFromEuler(new THREE.Euler(0.28, s.yaw + side, 0, 'YXZ'));
      qSpin.multiply(qLocal);
      const r = (0.017 + 0.012 * env) * (lite ? 1.22 : 1);
      b.addPuff(p, qSpin, r, r * 2.2, r * 0.9, 2, lite ? 3 : 4, t, 2);
    }

    // Fine golden barley awn whisker streaming past the tip of the ear
    const tip = culm.apex;
    qSpin.setFromUnitVectors(_vUp, culm.apexDir);
    b.addBlade(tip, qSpin, 0.16, 0.014, 0.06, 0.96, 1.10, 2);
  }
  return b.finish(0.45);
}

/** 2b. Short Understory Meadow Turf (5 curved blades, 25 tris) */
function buildShortTurf() {
  const b = new PackMeshBuilder(), n = lightFlowers.on ? 3 : 5;
  const q = new THREE.Quaternion();
  const o = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const yaw = (i / n) * Math.PI * 2 + 0.3;
    o.set(Math.cos(yaw) * 0.04, 0, Math.sin(yaw) * 0.04);
    q.setFromEuler(new THREE.Euler(0.25 + (i % 2) * 0.18, yaw, 0, 'YXZ'));
    b.addBlade(o, q, 0.52 + (i % 2) * 0.14, n === 3 ? 0.1 : 0.075, 0.24, 0.0, 0.58, 0);
  }
  return b.finish(0.70);
}

/** 3a. Sunny Yellow Dandelion Bloom (curved stem + basal rosette + 2-ring golden starburst head, ~170 tris) */
function buildYellowDandelion() {
  const b = new PackMeshBuilder();
  const stem = b.addTube(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.015, 0.26, 0.01),
      new THREE.Vector3(0.035, 0.54, 0.025),
      new THREE.Vector3(0.04, 0.78, 0.03)
    ],
    0.012, 0.008, lightFlowers.on ? 3 : 4, lightFlowers.on ? 3 : 5, 0.0, 0.82, 0
  );

  // Low spreading dandelion leaf rosette
  const q = new THREE.Quaternion();
  for (let i = 0; i < 4; i++) {
    q.setFromEuler(new THREE.Euler(0.72 + (i % 2) * 0.15, i * 1.57 + 0.4, 0, 'YXZ'));
    b.addBlade(new THREE.Vector3(0, 0.0, 0), q, 0.28, 0.078, 0.14, 0.0, 0.20, 0);
  }

  const apex = stem.apex;
  const axis = stem.apexDir.clone().lerp(_vUp, 0.65).normalize();
  const hQ = new THREE.Quaternion().setFromUnitVectors(_vUp, axis);

  // Green involucre cup + sunny central disc puff
  b.addPuff(apex.clone().addScaledVector(axis, -0.028), hQ, 0.048, 0.040, 0.048, 2, 6, 0.82, 0);
  b.addPuff(apex.clone().addScaledVector(axis, 0.006), hQ, 0.056, 0.048, 0.056, 2, 6, 0.82, 2);

  // Two dense rings of warm golden dandelion florets (12 outer + 8 inner upright, partId = 2)
  const pQ = new THREE.Quaternion();
  const rad = new THREE.Vector3();
  const outer = lightFlowers.on ? 9 : 12, inner = lightFlowers.on ? 0 : 8, wide = lightFlowers.on ? 1.5 : 1;
  for (let i = 0; i < outer; i++) {
    const yaw = (i / outer) * Math.PI * 2;
    pQ.copy(hQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.08, yaw, 0, 'YXZ')));
    rad.set(Math.sin(yaw), 0.004, Math.cos(yaw)).applyQuaternion(hQ).multiplyScalar(0.030);
    b.addPetal(apex.clone().add(rad), pQ, 0.125, 0.046 * wide, 0.006, 0.014, 0.82, 2);
  }
  for (let i = 0; i < inner; i++) {
    const yaw = (i / inner) * Math.PI * 2 + 0.28;
    pQ.copy(hQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.36, yaw, 0, 'YXZ')));
    rad.set(Math.sin(yaw), 0.014, Math.cos(yaw)).applyQuaternion(hQ).multiplyScalar(0.022);
    b.addPetal(apex.clone().add(rad), pQ, 0.095, 0.042 * wide, 0.008, 0.016, 0.82, 2);
  }

  return b.finish(0.28);
}

/** 3b. Airy White Dandelion Seed Puffball (tall stem + fluffy multi-tuft white globe, ~140 tris) */
function buildWhitePuffball() {
  const b = new PackMeshBuilder();
  const stem = b.addTube(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.015, 0.30, 0.01),
      new THREE.Vector3(0.01, 0.62, 0.025),
      new THREE.Vector3(0.025, 0.90, 0.03)
    ],
    0.011, 0.006, lightFlowers.on ? 3 : 4, lightFlowers.on ? 3 : 5, 0.0, 0.92, 0
  );

  const q = new THREE.Quaternion();
  for (let i = 0; i < 3; i++) {
    q.setFromEuler(new THREE.Euler(0.75, i * 2.1 + 0.2, 0, 'YXZ'));
    b.addBlade(new THREE.Vector3(0, 0.0, 0), q, 0.26, 0.072, 0.13, 0.0, 0.18, 0);
  }

  const apex = stem.apex;
  const hQ = new THREE.Quaternion().setFromUnitVectors(_vUp, stem.apexDir);

  // Reflexed green calyx collar beneath the white globe
  b.addPuff(apex.clone().addScaledVector(stem.apexDir, -0.02), hQ, 0.036, 0.026, 0.036, 2, 5, 0.92, 0);

  // Fluffy multi-lobed white seed puffball (partId = 3 for crisp sunlit rim halo)
  const center = apex.clone().addScaledVector(stem.apexDir, 0.015);
  b.addPuff(center, hQ, 0.118, 0.232, 0.118, lightFlowers.on ? 4 : 4, lightFlowers.on ? 6 : 9, 0.92, 3, 5, lightFlowers.on ? 0.0 : 0.11);

  return b.finish(0.35);
}

/** 3c. Tiny Drifting Dandelion Parachute Seed (6 tris: seed + crossed gossamer umbrella) */
function buildParachuteSeed() {
  const g = new THREE.BufferGeometry();
  const s = 0.026;
  const h = 0.042;
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([
      // Crossed umbrella plane 1 (2 tris)
      0, 0, 0,  -s, h, 0,   s, h, 0,
      // Crossed umbrella plane 2 (2 tris)
      0, 0, 0,   0, h, -s,  0, h, s,
      // Little crown cap (2 tris)
      -s * 0.85, h, 0,   0, h * 1.15, s * 0.85,   s * 0.85, h, 0,
      -s * 0.85, h, 0,   0, h * 1.15, -s * 0.85,  s * 0.85, h, 0
    ], 3)
  );
  g.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute([
      0.5, 0,  0, 1,  1, 1,
      0.5, 0,  0, 1,  1, 1,
      0, 1,  0.5, 1,  1, 1,
      0, 1,  0.5, 1,  1, 1
    ], 2)
  );
  return g;
}

// ============================================================================
// SHARED CEL-TOON SHADERS (3 COMPACT PROGRAMS TOTAL)
// ============================================================================

function createToonPackMaterial(sharedUniforms, growthUniform) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uWindDir: sharedUniforms.uWindDir,
      uWindStrength: sharedUniforms.uWindStrength,
      uSunDirection: sharedUniforms.uSunDirection,
      uSunColor: sharedUniforms.uSunColor,
      uGrowth: growthUniform
    },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aVertMeta;    // x: flex, y: shadeBias, z: partId, w: subGrad
      attribute vec3 aInstColorA;  // base / shadow color
      attribute vec3 aInstColorB;  // mid / primary color
      attribute vec3 aInstColorC;  // highlight / tip / rim color
      attribute vec4 aInstGrowth;  // x: startW, y: endW, z: swayMul, w: phase
      attribute vec4 aInstMorph;   // x: bowAng, y: bowAmt, z: warmth, w: scaleVar

      uniform float uTime;
      uniform vec3 uWindDir;
      uniform float uWindStrength;
      uniform float uGrowth;

      varying vec4 vMeta;
      varying vec2 vUv;
      varying vec3 vColA;
      varying vec3 vColB;
      varying vec3 vColC;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      varying float vGrowth;
      varying float vGust;
      varying float vWarmth;

      vec3 transformNormalSafe(mat3 m, vec3 n) {
        vec3 c0 = cross(m[1], m[2]);
        vec3 c1 = cross(m[2], m[0]);
        vec3 c2 = cross(m[0], m[1]);
        float detSign = dot(m[0], c0) < 0.0 ? -1.0 : 1.0;
        vec3 res = (mat3(c0, c1, c2) * n) * detSign;
        float len = length(res);
        return len > 1e-6 ? res / len : normalize(n);
      }

      void main() {
        float startW = aInstGrowth.x;
        float endW = max(startW + 0.001, aInstGrowth.y);
        float swayMul = aInstGrowth.z;
        float phase = aInstGrowth.w;

        float rawG = clamp((uGrowth - startW) / (endW - startW), 0.0, 1.0);
        float g = rawG * rawG * (3.0 - 2.0 * rawG);
        vGrowth = g;

        if (g <= 0.001) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          return;
        }

        float xzScale = smoothstep(0.0, 0.72, g);
        vec3 localP = vec3(position.x * xzScale, position.y * g, position.z * xzScale);

        // Per-instance organic bow/lean (keeps every tree, wheat stalk, dandelion unique)
        float h = max(0.0, localP.y);
        float bow = aInstMorph.y * h * h;
        localP.x += cos(aInstMorph.x) * bow;
        localP.z += sin(aInstMorph.x) * bow;
        localP.y -= abs(bow) * 0.18 * h;

        vec4 worldPos = modelMatrix * (instanceMatrix * vec4(localP, 1.0));
        vec4 worldRoot = modelMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0));

        // Traveling anime wind wave (zero displacement when swayMul == 0)
        vec3 wDir = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec3(0.94, 0.0, 0.34);
        float proj = dot(worldRoot.xz, wDir.xz);
        float wave = sin(proj * 1.25 - uTime * 2.15) * 0.65 + sin(proj * 0.58 + worldRoot.z * 0.82 - uTime * 1.15) * 0.35;
        float gust = smoothstep(0.04, 0.86, wave);
        float idle = sin(uTime * 1.55 + phase * 6.28318) * 0.24;

        float flex = aVertMeta.x * g;
        float effWind = max(0.05, uWindStrength);
        float disp = ((wave * 0.5 + 0.5) * 0.15 + idle * 0.045) * effWind * swayMul * flex * flex;
        vec3 windOff = wDir * disp + vec3(0.0, -abs(disp) * 0.28 * flex, 0.0);
        worldPos.xyz += windOff;

        mat3 combinedMat = mat3(modelMatrix) * mat3(instanceMatrix);
        vec3 nWorld = transformNormalSafe(combinedMat, normal);
        vWorldNormal = normalize(nWorld + windOff * 1.1);
        vViewDir = cameraPosition - worldPos.xyz;

        vMeta = aVertMeta;
        vUv = uv;
        vColA = aInstColorA;
        vColB = aInstColorB;
        vColC = aInstColorC;
        vGust = gust;
        vWarmth = aInstMorph.z;

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDirection;
      uniform vec3 uSunColor;
      uniform float uWindStrength;

      varying vec4 vMeta;
      varying vec2 vUv;
      varying vec3 vColA;
      varying vec3 vColB;
      varying vec3 vColC;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      varying float vGrowth;
      varying float vGust;
      varying float vWarmth;

      void main() {
        if (vGrowth <= 0.001) discard;

        float flex = vMeta.x;
        float shadeBias = vMeta.y;
        float partId = vMeta.z;
        float subGrad = vMeta.w;

        vec3 baseCol = vColB;
        vec3 shadowTint = vec3(0.48, 0.62, 0.64);
        float rimStrength = 0.28;
        float backGlow = 0.22;

        if (partId < 0.5) {
          // FOLIAGE, CANOPY PUFFS, WHEAT STALKS & FERNS
          baseCol = mix(vColA, vColB, smoothstep(0.08, 0.52, subGrad));
          baseCol = mix(baseCol, vColC, smoothstep(0.55, 0.96, subGrad));
          // Traveling golden-chartreuse anime wind crest on flexing foliage/wheat
          float gustBand = smoothstep(0.32, 0.66, vGust * uWindStrength * flex);
          baseCol = mix(baseCol, vColC * 1.12, gustBand * 0.34);
          rimStrength = 0.26;
          backGlow = 0.28;
        } else if (partId < 1.5) {
          // WOOD / GNARLED BARK / FALLEN LOG (stylized longitudinal bark bands)
          float barkStripe = smoothstep(0.35, 0.65, sin(vUv.x * 25.13 + sin(vUv.y * 8.0) * 1.2) * 0.5 + 0.5);
          baseCol = mix(vColA, vColB, 0.25 + 0.55 * barkStripe + 0.20 * subGrad);
          shadowTint = vec3(0.54, 0.44, 0.52); // Warm umber-violet bark shadow
          rimStrength = 0.16;
          backGlow = 0.04;
        } else if (partId < 2.5) {
          // GOLDEN WHEAT HEADS, YELLOW DANDELIONS, BRACKET SHELF FUNGI
          // Concentric rings for shelf fungi or smooth base->tip for grain/petals
          float ringWave = sin(subGrad * 18.85) * 0.5 + 0.5;
          baseCol = mix(vColB, vColC, smoothstep(0.14, 0.86, subGrad));
          baseCol *= 0.93 + 0.12 * ringWave * (1.0 - vWarmth * 0.5);
          shadowTint = vec3(0.68, 0.52, 0.46);
          rimStrength = 0.44;
          backGlow = 0.36;
        } else if (partId < 3.5) {
          // WHITE DANDELION SEED PUFFBALL (luminous airy cotton dome + bright backlit halo)
          baseCol = mix(vColB, vColC, smoothstep(0.15, 0.82, subGrad));
          shadowTint = vec3(0.76, 0.82, 0.92); // Crisp sky-blue cel shadow on white fluff
          rimStrength = 0.68;
          backGlow = 0.48;
        } else {
          // VELVETY MOSS PILLOWS
          baseCol = mix(vColA, vColB, smoothstep(0.10, 0.58, subGrad));
          baseCol = mix(baseCol, vColC, smoothstep(0.62, 0.95, subGrad));
          shadowTint = vec3(0.42, 0.58, 0.58);
          rimStrength = 0.36;
          backGlow = 0.18;
        }

        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 L = normalize(uSunDirection);
        vec3 V = normalize(vViewDir);

        float ndl = dot(N, L) * shadeBias;
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

        // Two-band cel terminator + warm sunlit cap
        float litBand = smoothstep(-0.08, 0.08, ndl);
        float hiBand = smoothstep(0.54, 0.68, ndl);

        vec3 sunWarm = uSunColor * vec3(1.06, 1.00, 0.88);
        vec3 colShadow = baseCol * shadowTint * 0.88;
        vec3 colMid = baseCol * mix(vec3(1.0), sunWarm, 0.52) * 1.02;
        vec3 colHi = min(vec3(1.18), colMid * 1.15 + sunWarm * 0.08);

        vec3 finalCol = mix(colShadow, colMid, litBand);
        finalCol = mix(finalCol, colHi, hiBand * 0.56);

        // Anime silhouette rim light
        float rim = smoothstep(0.54, 0.74, 1.0 - ndv) * smoothstep(-0.28, 0.30, ndl);
        finalCol += mix(baseCol * 0.55, sunWarm, 0.68) * (rim * rimStrength);

        // Backlit warm glow
        float back = smoothstep(0.42, 0.78, dot(V, -L));
        finalCol += (baseCol * vec3(1.25, 1.12, 0.58)) * sunWarm * (back * backGlow);

        // Soft filmic shoulder
        finalCol = finalCol / (vec3(1.0) + finalCol * 0.15);

        gl_FragColor = vec4(finalCol, 1.0);
        #include <colorspace_fragment>
      }
    `
  });
}

function createToonShadowMaterial(growthUniform) {
  return new THREE.ShaderMaterial({
    uniforms: { uGrowth: growthUniform },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    side: THREE.FrontSide,
    vertexShader: /* glsl */ `
      attribute vec4 aInstGrowth; // x: startW, y: endW, z: opacity, w: seed
      uniform float uGrowth;
      varying vec2 vUv;
      varying float vOpacity;
      varying float vSeed;

      void main() {
        float g = clamp((uGrowth - aInstGrowth.x) / max(0.001, aInstGrowth.y - aInstGrowth.x), 0.0, 1.0);
        g = g * g * (3.0 - 2.0 * g);
        vUv = uv;
        vOpacity = aInstGrowth.z * g;
        vSeed = aInstGrowth.w;
        gl_Position = projectionMatrix * viewMatrix * (modelMatrix * (instanceMatrix * vec4(position * mix(0.35, 1.0, g), 1.0)));
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vOpacity;
      varying float vSeed;

      void main() {
        if (vOpacity <= 0.005) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float a = atan(p.y, p.x);
        float wobble = 1.0 + 0.08 * sin(a * 3.0 + vSeed * 6.283);
        float r = length(p) * wobble;
        float alpha = smoothstep(1.0, 0.44, r) * vOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(0.07, 0.14, 0.08, alpha);
        #include <colorspace_fragment>
      }
    `
  });
}

function createSeedDriftMaterial(sharedUniforms, growthUniform, seedHex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uWindDir: sharedUniforms.uWindDir,
      uWindStrength: sharedUniforms.uWindStrength,
      uSunColor: sharedUniforms.uSunColor,
      uSeedColor: { value: new THREE.Color(seedHex) },
      uGrowth: growthUniform
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aSeedMeta; // x: startW, y: phase, z: driftDist, w: liftH
      uniform float uTime;
      uniform vec3 uWindDir;
      uniform float uWindStrength;
      uniform float uGrowth;

      varying float vAlpha;
      varying float vUvY;

      void main() {
        float g = smoothstep(aSeedMeta.x, min(1.0, aSeedMeta.x + 0.25), uGrowth);
        float ph = aSeedMeta.y;
        float speed = 0.13 + 0.11 * max(0.2, uWindStrength);
        float cyc = fract(uTime * speed + ph);

        // Smooth fade-in as seed lifts off puffball, gentle fade-out downwind
        float env = sin(cyc * 3.14159);
        vAlpha = g * smoothstep(0.0, 0.15, cyc) * smoothstep(1.0, 0.72, cyc);
        vUvY = uv.y;

        if (vAlpha <= 0.01) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          return;
        }

        // Gentle tumbling wobble in local space
        float ang = sin(uTime * 2.4 + ph * 18.0) * 0.35;
        float c = cos(ang), s = sin(ang);
        vec3 p = vec3(position.x * c - position.y * s, position.x * s + position.y * c, position.z) * (0.75 + 0.35 * env);

        vec4 worldPos = modelMatrix * (instanceMatrix * vec4(p, 1.0));
        vec3 wDir = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec3(0.94, 0.0, 0.34);
        vec3 crossDir = normalize(cross(vec3(0.0, 1.0, 0.0), wDir + vec3(0.0005, 0.0, 0.0005)));

        float dist = cyc * aSeedMeta.z * (0.65 + 0.85 * max(0.2, uWindStrength));
        float lift = (sin(cyc * 3.14159) * 0.6 + cyc * 0.7) * aSeedMeta.w;
        float sway = sin(cyc * 6.28318 + ph * 12.0) * 0.09;

        worldPos.xyz += wDir * dist + crossDir * sway + vec3(0.0, lift, 0.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunColor;
      uniform vec3 uSeedColor;
      varying float vAlpha;
      varying float vUvY;

      void main() {
        if (vAlpha <= 0.01) discard;
        // Tiny warm brown seed achene at base (vUvY < 0.25), crisp luminous white parachute above
        vec3 col = mix(vec3(0.32, 0.22, 0.12), mix(uSeedColor, uSunColor * 1.15, 0.3), smoothstep(0.18, 0.42, vUvY));
        gl_FragColor = vec4(col, vAlpha * 0.92);
        #include <colorspace_fragment>
      }
    `
  });
}

// ============================================================================
// INSTANCE BUCKET & COMMON STROKE FINALIZER
// ============================================================================

class PackBucket {
  constructor() {
    this.matrices = [];
    this.colA = [];
    this.colB = [];
    this.colC = [];
    this.growth = [];
    this.morph = [];
    this.count = 0;
  }

  add(mat, cA, cB, cC, startW, endW, swayOrOp, phase, bowAng = 0, bowAmt = 0, warmth = 0.5, extra = 0) {
    const e = mat.elements;
    for (let i = 0; i < 16; i++) this.matrices.push(e[i]);
    if (cA) this.colA.push(cA.r, cA.g, cA.b);
    if (cB) this.colB.push(cB.r, cB.g, cB.b);
    if (cC) this.colC.push(cC.r, cC.g, cC.b);
    this.growth.push(startW, endW, swayOrOp, phase);
    this.morph.push(bowAng, bowAmt, warmth, extra);
    this.count++;
  }

  build(baseGeo, material, withColors = true) {
    if (this.count === 0) return null;
    const geo = baseGeo.clone();
    if (withColors) {
      geo.setAttribute('aInstColorA', new THREE.InstancedBufferAttribute(new Float32Array(this.colA), 3));
      geo.setAttribute('aInstColorB', new THREE.InstancedBufferAttribute(new Float32Array(this.colB), 3));
      geo.setAttribute('aInstColorC', new THREE.InstancedBufferAttribute(new Float32Array(this.colC), 3));
      geo.setAttribute('aInstMorph', new THREE.InstancedBufferAttribute(new Float32Array(this.morph), 4));
    }
    geo.setAttribute('aInstGrowth', new THREE.InstancedBufferAttribute(new Float32Array(this.growth), 4));

    const mesh = new THREE.InstancedMesh(geo, material, this.count);
    mesh.instanceMatrix.array.set(this.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    return mesh;
  }
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qExtra = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _cA = new THREE.Color();
const _cB = new THREE.Color();
const _cC = new THREE.Color();

function jitter(target, src, rng, hAmt = 0.025, sAmt = 0.06, lAmt = 0.05) {
  target.copy(src);
  target.offsetHSL((rng() - 0.5) * hAmt, (rng() - 0.5) * sAmt, (rng() - 0.5) * lAmt);
  return target;
}

function getSharedUniforms(system) {
  return system?.sharedUniforms || {
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector3(0.94, 0, 0.34).normalize() },
    uWindStrength: { value: 0.45 },
    uSunDirection: { value: new THREE.Vector3(0.55, 0.85, 0.45).normalize() },
    uSunColor: { value: new THREE.Color('#ffecd0') }
  };
}

function normalizeScale(options) {
  const raw = typeof options.size === 'number' && options.size > 0 ? options.size : 1.0;
  return raw < 0.25 ? raw / 0.05 : raw;
}

function finalizePackStroke(system, type, seedNum, group, meshes, materials, uGrowth, options, speedBase = 0.65) {
  const id = options.id !== undefined ? options.id : THREE.MathUtils.generateUUID();
  const growthSpeed = THREE.MathUtils.clamp(options.growthSpeed ?? 1.0, 0.2, 2.5);

  const strokeRecord = {
    id,
    type,
    seed: seedNum,
    group,
    materials,
    meshes,
    uGrowth,
    growth: uGrowth.value,
    growthSpeed,
    isGrowing: uGrowth.value < 1.0,
    update(dt) {
      if (this.uGrowth.value < 1.0) {
        this.uGrowth.value = Math.min(1.0, this.uGrowth.value + dt * speedBase * this.growthSpeed);
        this.growth = this.uGrowth.value;
        this.isGrowing = this.uGrowth.value < 1.0;
      }
    },
    setGrowth(val) {
      this.uGrowth.value = THREE.MathUtils.clamp(val, 0.0, 1.0);
      this.growth = this.uGrowth.value;
      this.isGrowing = this.uGrowth.value < 1.0;
    },
    resetGrowth() {
      this.setGrowth(0.0);
    },
    dispose() {
      for (const m of meshes) m.geometry?.dispose();
      for (const mat of materials) mat.dispose();
    }
  };

  group.name = `botanical_stroke_${id}`;
  group.userData.strokeId = id;
  group.userData.strokeRecord = strokeRecord;
  group.userData.update = (dt) => strokeRecord.update(dt);
  group.userData.setGrowth = (v) => strokeRecord.setGrowth(v);

  if (system?.rootGroup) system.rootGroup.add(group);
  if (system?.strokes?.set) system.strokes.set(id, strokeRecord);

  return { group, strokeRecord };
}

// ============================================================================
// 2. GOLDEN WHEAT / BARLEY FIELD (100% Instanced, 3 Draw Calls)
// ============================================================================

export function paintGoldenWheatField(system, points, options = {}) {
  const seedNum = typeof options.seed === 'number' ? Math.floor(options.seed) : Math.floor(Math.random() * 2147483647);
  const rng = createRng(seedNum);
  const palRaw = resolvePalette('golden_wheat', options.palette, seedNum);
  const pal = {
    stalkBase: new THREE.Color(palRaw.stalkBase),
    stalkTip: new THREE.Color(palRaw.stalkTip),
    headBase: new THREE.Color(palRaw.headBase),
    headSun: new THREE.Color(palRaw.headSun),
    turf: new THREE.Color(palRaw.turf)
  };

  const scaleMul = normalizeScale(options);
  const quality = system?.qualityScale ?? 1.0;
  const density = THREE.MathUtils.clamp((options.density ?? 1.0) * quality, 0.35, 1.8);
  const curve = sampleCurve(points);
  const geos = getPackGeometries();

  const uGrowth = { value: THREE.MathUtils.clamp(options.initialGrowth ?? 0.0, 0, 1) };
  const toonMat = createToonPackMaterial(getSharedUniforms(system), uGrowth);
  const shadowMat = createToonShadowMaterial(uGrowth);

  const wheat = new PackBucket();
  const turf = new PackBucket();
  const shadows = new PackBucket();

  const wheatH = 0.62 * scaleMul;
  const halfW = 0.54 * scaleMul;
  const effectiveLen = curve.isPoint ? halfW * 1.6 : curve.totalLength;
  const maxSteps = quality < 0.9 ? 44 : 64;
  const steps = Math.max(5, Math.min(maxSteps, Math.ceil((effectiveLen / (0.12 * scaleMul)) * Math.sqrt(density))));
  const stepSpace = effectiveLen / steps;

  // Prevailing slight lean along the breeze so wheat fields have cohesive painterly flow
  const windDir = getSharedUniforms(system).uWindDir.value;
  const breezeYaw = Math.atan2(windDir.z, windDir.x);

  for (let i = 0; i < steps; i++) {
    const u = steps === 1 ? 0.5 : i / (steps - 1);
    const sample = curve.sampleAt(curve.isPoint ? 0.5 : u);
    const endTaper = curve.isPoint ? 1.0 : 0.45 + 0.55 * Math.sin(u * Math.PI);
    const curW = halfW * endTaper * (0.86 + 0.24 * Math.sin(u * Math.PI * 3.0 + seedNum * 0.3));
    const baseStartW = u * 0.50;

    if (i % 2 === 0 || steps < 8) {
      const shPos = sample.position.clone().addScaledVector(sample.normal, 0.0012);
      _q.setFromUnitVectors(_vUp, sample.normal);
      _q.multiply(_qExtra.setFromEuler(new THREE.Euler(0, rng() * Math.PI * 2, 0)));
      _s.set(curW * 1.02, 1, curW * 0.86);
      _m.compose(shPos, _q, _s);
      shadows.add(_m, null, null, null, baseStartW, Math.min(1, baseStartW + 0.25), 0.24, rng());
    }

    // Dense nodding 3-stalk wheat clusters (arranged in organic loose rows)
    const rows = Math.max(2, Math.round((2.6 + rng() * 1.4) * density * endTaper));
    for (let r = 0; r < rows; r++) {
      const rowNorm = rows === 1 ? 0 : ((r + 0.5) / rows) * 2.0 - 1.0 + (rng() - 0.5) * 0.32;
      const edgeFalloff = 1.0 - Math.min(1.0, Math.abs(rowNorm)) * 0.30;

      _p.copy(sample.position)
        .addScaledVector(sample.bitangent, rowNorm * curW)
        .addScaledVector(sample.tangent, (rng() - 0.5) * stepSpace * 1.35);

      const h = wheatH * (0.82 + rng() * 0.36) * edgeFalloff;
      _q.setFromUnitVectors(_vUp, sample.normal);
      // Align wheat nodding heads loosely with the prevailing breeze + organic jitter
      _e.set((rng() - 0.5) * 0.16, breezeYaw + (rng() - 0.5) * 1.25, (rng() - 0.5) * 0.16, 'YXZ');
      _q.multiply(_qExtra.setFromEuler(_e));
      _s.set(h * (0.90 + rng() * 0.22), h, h * (0.90 + rng() * 0.22));
      _m.compose(_p, _q, _s);

      jitter(_cA, pal.stalkBase, rng, 0.025, 0.06, 0.05);
      jitter(_cB, pal.headBase, rng, 0.025, 0.06, 0.05);
      jitter(_cC, pal.headSun, rng, 0.02, 0.05, 0.05);

      const st = Math.min(0.82, baseStartW + rng() * 0.10);
      wheat.add(_m, _cA, _cB, _cC, st, Math.min(1, st + 0.30), 1.35, rng(), breezeYaw + (rng() - 0.5) * 0.8, 0.10 + rng() * 0.16, 0.85, 0);
    }

    // Low golden-olive understory grass anchoring the stalks
    const turfCount = Math.max(1, Math.round((1.6 + rng() * 1.0) * density * endTaper));
    for (let t = 0; t < turfCount; t++) {
      const latNorm = ((rng() + rng()) - 1.0) * 1.06;
      _p.copy(sample.position)
        .addScaledVector(sample.bitangent, latNorm * curW)
        .addScaledVector(sample.tangent, (rng() - 0.5) * stepSpace * 1.4);

      const h = wheatH * (0.42 + rng() * 0.24) * (1.0 - Math.min(1, Math.abs(latNorm)) * 0.4);
      _q.setFromUnitVectors(_vUp, sample.normal);
      _q.multiply(_qExtra.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.2, rng() * Math.PI * 2, (rng() - 0.5) * 0.2)));
      _s.set(h * 1.15, h, h * 1.15);
      _m.compose(_p, _q, _s);

      jitter(_cA, pal.turf, rng, 0.03, 0.07, 0.05);
      jitter(_cB, pal.stalkBase, rng, 0.02, 0.06, 0.05);
      jitter(_cC, pal.stalkTip, rng, 0.02, 0.05, 0.05);
      const st = Math.min(0.84, baseStartW + rng() * 0.08);
      turf.add(_m, _cA, _cB, _cC, st, Math.min(1, st + 0.26), 0.90, rng(), rng() * Math.PI * 2, 0.08, 0.5, 0);
    }
  }

  const group = new THREE.Group();
  const meshes = [];
  const add = (mesh, order = 0) => { if (mesh) { mesh.renderOrder = order; group.add(mesh); meshes.push(mesh); } };

  add(shadows.build(geos.shadow, shadowMat, false), -1);
  add(turf.build(geos.shortTurf, toonMat, true), 0);
  add(wheat.build(geos.wheatCluster, toonMat, true), 0);

  return finalizePackStroke(system, 'golden_wheat', seedNum, group, meshes, [toonMat, shadowMat], uGrowth, options, 0.68);
}

// ============================================================================
// 3. DANDELION PATCH (100% Instanced, 5 Draw Calls + GPU Drifting Seeds)
// ============================================================================

export function paintDandelionPatch(system, points, options = {}) {
  const seedNum = typeof options.seed === 'number' ? Math.floor(options.seed) : Math.floor(Math.random() * 2147483647);
  const rng = createRng(seedNum);
  const palRaw = resolvePalette('dandelion_patch', options.palette, seedNum);
  const pal = {
    grassMid: new THREE.Color(palRaw.grassMid),
    grassTip: new THREE.Color(palRaw.grassTip),
    yellowBase: new THREE.Color(palRaw.yellowBase),
    yellowTip: new THREE.Color(palRaw.yellowTip),
    puffCore: new THREE.Color(palRaw.puffCore),
    puffTip: new THREE.Color(palRaw.puffTip),
    seedCol: palRaw.seedCol
  };

  const scaleMul = normalizeScale(options);
  const quality = system?.qualityScale ?? 1.0;
  const density = THREE.MathUtils.clamp((options.density ?? 1.0) * quality, 0.35, 1.8);
  const curve = sampleCurve(points);
  const geos = getPackGeometries();

  const sharedUniforms = getSharedUniforms(system);
  const uGrowth = { value: THREE.MathUtils.clamp(options.initialGrowth ?? 0.0, 0, 1) };
  const toonMat = createToonPackMaterial(sharedUniforms, uGrowth);
  const shadowMat = createToonShadowMaterial(uGrowth);
  const seedMat = createSeedDriftMaterial(sharedUniforms, uGrowth, pal.seedCol);

  const yellows = new PackBucket();
  const puffs = new PackBucket();
  const grass = new PackBucket();
  const shadows = new PackBucket();
  const puffTips = []; // Spawn drifting parachute seeds directly from white puffball globes!

  const plantH = 0.38 * scaleMul;
  const halfW = 0.48 * scaleMul;
  const effectiveLen = curve.isPoint ? halfW * 1.5 : curve.totalLength;
  const maxSteps = quality < 0.9 ? 42 : 58;
  const steps = Math.max(4, Math.min(maxSteps, Math.ceil((effectiveLen / (0.12 * scaleMul)) * Math.sqrt(density))));
  const stepSpace = effectiveLen / steps;

  const occupied = [];
  const tryOccupy = (pos, r) => {
    for (let i = occupied.length - 1; i >= Math.max(0, occupied.length - 48); i--) {
      const minD = r + occupied[i].r;
      if (pos.distanceToSquared(occupied[i].p) < minD * minD) return false;
    }
    occupied.push({ p: pos.clone(), r });
    return true;
  };

  for (let i = 0; i < steps; i++) {
    const u = steps === 1 ? 0.5 : i / (steps - 1);
    const sample = curve.sampleAt(curve.isPoint ? 0.5 : u);
    const endTaper = curve.isPoint ? 1.0 : 0.48 + 0.52 * Math.sin(u * Math.PI);
    const curW = halfW * endTaper * (0.82 + 0.30 * Math.sin(u * Math.PI * 2.7 + seedNum));
    const baseStartW = u * 0.50;

    if (i % 2 === 0 || steps < 8) {
      const shPos = sample.position.clone().addScaledVector(sample.normal, 0.0012);
      _q.setFromUnitVectors(_vUp, sample.normal);
      _q.multiply(_qExtra.setFromEuler(new THREE.Euler(0, rng() * Math.PI * 2, 0)));
      _s.set(curW * 0.96, 1, curW * 0.85);
      _m.compose(shPos, _q, _s);
      shadows.add(_m, null, null, null, baseStartW, Math.min(1, baseStartW + 0.25), 0.22, rng());
    }

    // Dandelions: organic ~55% bright yellow sunbursts, ~45% airy white seed puffballs
    const trials = Math.max(1, Math.round((1.8 + rng() * 1.4) * density * endTaper));
    for (let f = 0; f < trials; f++) {
      const latNorm = ((rng() + rng()) - 1.0) * 1.02;
      _p.copy(sample.position)
        .addScaledVector(sample.bitangent, latNorm * curW)
        .addScaledVector(sample.tangent, (rng() - 0.5) * stepSpace * 1.35);

      if (!tryOccupy(_p, 0.075 * scaleMul)) continue;

      const isPuffball = rng() < 0.44;
      const edgeScale = 1.0 - Math.min(1, Math.abs(latNorm)) * 0.28;
      const h = plantH * (isPuffball ? 0.96 + rng() * 0.38 : 0.78 + rng() * 0.36) * edgeScale;

      _q.setFromUnitVectors(_vUp, sample.normal);
      _e.set((rng() - 0.5) * 0.22, rng() * Math.PI * 2, (rng() - 0.5) * 0.22, 'YXZ');
      _q.multiply(_qExtra.setFromEuler(_e));
      _s.set(h * (0.90 + rng() * 0.20), h, h * (0.90 + rng() * 0.20));
      _m.compose(_p, _q, _s);

      jitter(_cA, pal.grassMid, rng, 0.025, 0.06, 0.05);
      const st = Math.min(0.76, baseStartW + 0.08 + rng() * 0.12);
      const end = Math.min(1.0, st + 0.30);
      const bowAng = rng() * Math.PI * 2;
      const bowAmt = (0.06 + rng() * 0.18) * (rng() < 0.5 ? 1 : -1);

      if (isPuffball) {
        jitter(_cB, pal.puffCore, rng, 0.01, 0.03, 0.03);
        jitter(_cC, pal.puffTip, rng, 0.01, 0.02, 0.02);
        puffs.add(_m, _cA, _cB, _cC, st, end, 1.12, rng(), bowAng, bowAmt, 0.4, 0);

        const globePos = _p.clone().addScaledVector(sample.normal, h * 0.96);
        puffTips.push({ pos: globePos, normal: sample.normal.clone(), startW: st, scale: scaleMul });
      } else {
        jitter(_cB, pal.yellowBase, rng, 0.02, 0.05, 0.04);
        jitter(_cC, pal.yellowTip, rng, 0.02, 0.05, 0.04);
        yellows.add(_m, _cA, _cB, _cC, st, end, 1.02, rng(), bowAng, bowAmt, 0.9, 0);
      }
    }

    // Lush lawn grass tufts weaving around the dandelion rosettes
    const gCount = Math.max(2, Math.round((2.6 + rng() * 1.4) * density * endTaper));
    for (let g = 0; g < gCount; g++) {
      const latNorm = ((rng() + rng()) - 1.0) * 1.12;
      _p.copy(sample.position)
        .addScaledVector(sample.bitangent, latNorm * curW)
        .addScaledVector(sample.tangent, (rng() - 0.5) * stepSpace * 1.45);

      const h = plantH * (0.58 + rng() * 0.40) * (1.0 - Math.min(1, Math.abs(latNorm)) * 0.48);
      _q.setFromUnitVectors(_vUp, sample.normal);
      _q.multiply(_qExtra.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.2, rng() * Math.PI * 2, (rng() - 0.5) * 0.2)));
      _s.set(h * 1.12, h, h * 1.12);
      _m.compose(_p, _q, _s);

      jitter(_cA, pal.grassMid, rng, 0.03, 0.07, 0.05);
      jitter(_cB, pal.grassMid, rng, 0.03, 0.07, 0.05);
      jitter(_cC, pal.grassTip, rng, 0.02, 0.06, 0.05);
      const st = Math.min(0.84, baseStartW + rng() * 0.08);
      grass.add(_m, _cA, _cB, _cC, st, Math.min(1, st + 0.26), 0.95, rng(), rng() * Math.PI * 2, 0.08, 0.6, 0);
    }
  }

  const group = new THREE.Group();
  const meshes = [];
  const materials = [toonMat, shadowMat];
  const add = (mesh, order = 0) => { if (mesh) { mesh.renderOrder = order; group.add(mesh); meshes.push(mesh); } };

  add(shadows.build(geos.shadow, shadowMat, false), -1);
  add(grass.build(geos.shortTurf, toonMat, true), 0);
  add(yellows.build(geos.dandelionYellow, toonMat, true), 0);
  add(puffs.build(geos.dandelionPuff, toonMat, true), 0);

  // Instanced GPU-drifting parachute seeds launching continuously from the puffballs
  if (puffTips.length > 0) {
    const seedsPerPuff = quality < 0.9 ? 2 : 3;
    const totalSeeds = Math.min(120, puffTips.length * seedsPerPuff);
    const seedGeo = geos.dandelionSeed.clone();
    const seedMesh = new THREE.InstancedMesh(seedGeo, seedMat, totalSeeds);
    seedMesh.frustumCulled = false;
    seedMesh.renderOrder = 2;

    const meta = new Float32Array(totalSeeds * 4);
    for (let k = 0; k < totalSeeds; k++) {
      const tip = puffTips[k % puffTips.length];
      _q.setFromUnitVectors(_vUp, tip.normal);
      _q.multiply(_qExtra.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.4, rng() * Math.PI * 2, (rng() - 0.5) * 0.4)));
      const sc = tip.scale * (0.75 + rng() * 0.55);
      _s.setScalar(sc);
      _m.compose(tip.pos, _q, _s);
      seedMesh.setMatrixAt(k, _m);

      meta[k * 4 + 0] = Math.min(0.82, tip.startW + 0.14);
      meta[k * 4 + 1] = rng();
      meta[k * 4 + 2] = (0.45 + rng() * 0.75) * scaleMul; // downwind travel distance
      meta[k * 4 + 3] = (0.28 + rng() * 0.42) * scaleMul; // vertical float arc
    }
    seedMesh.instanceMatrix.needsUpdate = true;
    seedGeo.setAttribute('aSeedMeta', new THREE.InstancedBufferAttribute(meta, 4));
    add(seedMesh, 2);
    materials.push(seedMat);
  }

  return finalizePackStroke(system, 'dandelion_patch', seedNum, group, meshes, materials, uGrowth, options, 0.68);
}
