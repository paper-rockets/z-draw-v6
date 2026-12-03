import * as THREE from 'three';

/**
 * 1. Puffy Foliage Blob (for Bushy Shrub and Moss cushions)
 * Uses a 3-lobed Ghibli cumulus-cloud dome with tucked bottom skirt and smooth normals.
 * Triangle count: 96 triangles
 */
export function createFoliageBlobGeometry() {
  const segsU = 12;
  const segsV = 5;
  const positions = [];
  const uvs = [];
  const indices = [];

  // Bottom center vertex
  positions.push(0.0, 0.02, 0.0);
  uvs.push(0.0, 0.0);

  for (let iv = 1; iv <= segsV; iv++) {
    const vFrac = iv / (segsV + 1);
    const phi = (1.0 - vFrac) * Math.PI * 0.88; // from bottom tuck to top crown
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let iu = 0; iu < segsU; iu++) {
      const theta = (iu / segsU) * Math.PI * 2;
      // 3-lobe + 5-lobe harmonic puffiness so silhouette looks like clustered foliage puffs
      const lobe3 = Math.sin(theta * 3.0 + 0.4) * 0.10 * sinPhi;
      const lobe5 = Math.cos(theta * 5.0 - 0.8) * 0.05 * sinPhi;
      const crownBillow = Math.sin(vFrac * Math.PI) * 0.08;
      const r = (0.94 + lobe3 + lobe5 + crownBillow);

      const x = Math.cos(theta) * sinPhi * r * 1.06;
      const z = Math.sin(theta) * sinPhi * r * 1.06;
      const y = (cosPhi * 0.62 + 0.62) * (1.0 + lobe3 * 0.35);

      positions.push(x, y, z);
      uvs.push(sinPhi, Math.max(0.0, Math.min(1.0, y / 1.28)));
    }
  }

  // Top center vertex
  const topIdx = positions.length / 3;
  positions.push(0.0, 1.26, 0.0);
  uvs.push(0.0, 1.0);

  // Bottom cap fan (12 tris)
  for (let iu = 0; iu < segsU; iu++) {
    const next = (iu + 1) % segsU;
    indices.push(0, 1 + iu, 1 + next);
  }

  // Middle quad bands (4 bands x 12 segs x 2 = 96 tris -> total 108 tris, or with 4 rings = 84 tris)
  for (let iv = 0; iv < segsV - 1; iv++) {
    const r0 = 1 + iv * segsU;
    const r1 = 1 + (iv + 1) * segsU;
    for (let iu = 0; iu < segsU; iu++) {
      const next = (iu + 1) % segsU;
      indices.push(r0 + iu, r1 + iu, r0 + next);
      indices.push(r0 + next, r1 + iu, r1 + next);
    }
  }

  // Top cap fan (12 tris)
  const lastRing = 1 + (segsV - 1) * segsU;
  for (let iu = 0; iu < segsU; iu++) {
    const next = (iu + 1) % segsU;
    indices.push(lastRing + iu, topIdx, lastRing + next);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 8. Three-Leaf Clover (curved cylindrical petiole stalk + 3 plump V-creased heart leaflets)
 * Triangle count: 42 triangles (12 for curved stalk + 10 per heart leaflet x 3)
 */
export function createCloverLeafGeometry() {
  const positions = [];
  const uvs = [];
  const indices = [];

  // 6-sided curved stalk (12 triangles)
  const stalkSegs = 6;
  const stalkH = 0.44;
  for (let ring = 0; ring <= 1; ring++) {
    const t = ring;
    const y = t * stalkH;
    const r = ring === 0 ? 0.032 : 0.022;
    const bendZ = t * 0.035;
    for (let s = 0; s < stalkSegs; s++) {
      const a = (s / stalkSegs) * Math.PI * 2;
      positions.push(Math.cos(a) * r, y, Math.sin(a) * r + bendZ);
      uvs.push(0.5, t * 0.42);
    }
  }
  for (let s = 0; s < stalkSegs; s++) {
    const next = (s + 1) % stalkSegs;
    indices.push(s, stalkSegs + s, next);
    indices.push(next, stalkSegs + s, stalkSegs + next);
  }

  // 3 heart-shaped 3D leaflets with a folded central midrib and rounded lobes (10 tris each)
  for (let l = 0; l < 3; l++) {
    const vOff = positions.length / 3;
    const yaw = (l / 3) * Math.PI * 2 + 0.52;
    const cosA = Math.cos(yaw);
    const sinA = Math.sin(yaw);

    // [forwardR, sideW, localY, u, v]
    const leafletVerts = [
      [0.01,  0.00, 0.00,  0.50, 0.45], // 0: stem hub
      [0.16, -0.13, 0.05,  0.15, 0.65], // 1: lower left edge
      [0.18,  0.00, 0.02,  0.50, 0.66], // 2: lower midrib crease (dipped for 3D V-fold)
      [0.16,  0.13, 0.05,  0.85, 0.65], // 3: lower right edge
      [0.34, -0.21, 0.09,  0.05, 0.88], // 4: outer left lobe
      [0.42, -0.11, 0.08,  0.25, 0.98], // 5: top left heart peak
      [0.35,  0.00, 0.04,  0.50, 0.90], // 6: center heart notch
      [0.42,  0.11, 0.08,  0.75, 0.98], // 7: top right heart peak
      [0.34,  0.21, 0.09,  0.95, 0.88]  // 8: outer right lobe
    ];

    for (let i = 0; i < leafletVerts.length; i++) {
      const lv = leafletVerts[i];
      const wx = lv[0] * cosA - lv[1] * sinA;
      const wz = lv[0] * sinA + lv[1] * cosA + 0.035;
      positions.push(wx, stalkH + lv[2], wz);
      uvs.push(lv[3], lv[4]);
    }

    indices.push(
      vOff + 0, vOff + 2, vOff + 1,
      vOff + 0, vOff + 3, vOff + 2,
      vOff + 1, vOff + 2, vOff + 4,
      vOff + 2, vOff + 5, vOff + 4,
      vOff + 2, vOff + 6, vOff + 5,
      vOff + 2, vOff + 7, vOff + 6,
      vOff + 2, vOff + 8, vOff + 7,
      vOff + 2, vOff + 3, vOff + 8
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
* 9. Natural River Cobble / Boulder (flattened resting base + subtle organic stone faceting)
* Triangle count: 96 triangles
*/
export function createSmoothPebbleGeometry() {
 const segsU = 12;
 const segsV = 4;
 const positions = [];
 const uvs = [];
 const indices = [];

 positions.push(0.0, 0.0, 0.0);
 uvs.push(0.0, 0.0);

 for (let iv = 1; iv <= segsV; iv++) {
   const vFrac = iv / (segsV + 1);
   const phi = (1.0 - vFrac) * Math.PI;
   const sinPhi = Math.sin(phi);
   const cosPhi = Math.cos(phi);

   for (let iu = 0; iu < segsU; iu++) {
     const theta = (iu / segsU) * Math.PI * 2;
     // Multi-harmonic organic rock profile with slightly beveled faces
     const asym = 1.0
       + 0.11 * Math.cos(theta * 2.0 + 0.5)
       + 0.07 * Math.sin(theta * 3.0 - 0.8)
       + 0.04 * Math.cos(theta * 5.0 + vFrac * 2.2);
     const x = Math.cos(theta) * sinPhi * 1.18 * asym;
     const z = Math.sin(theta) * sinPhi * 0.90 * (2.0 - asym * 0.92);
     // Flatter resting underside so rocks embed cleanly without looking like eggs
     const yBase = cosPhi < 0.0 ? cosPhi * 0.22 : Math.pow(cosPhi, 0.82) * 0.58;
     const yFacet = 0.035 * Math.sin(theta * 3.0 + 1.1) * sinPhi;
     const y = yBase + 0.22 + yFacet;

     positions.push(x, Math.max(0.0, y), z);
     uvs.push(sinPhi, Math.max(0.0, Math.min(1.0, y / 0.84)));
   }
 }

 const topIdx = positions.length / 3;
 positions.push(0.04, 0.80, -0.02);
 uvs.push(0.0, 1.0);

 for (let iu = 0; iu < segsU; iu++) {
   const next = (iu + 1) % segsU;
   indices.push(0, 1 + iu, 1 + next);
 }

 for (let iv = 0; iv < segsV - 1; iv++) {
   const r0 = 1 + iv * segsU;
   const r1 = 1 + (iv + 1) * segsU;
   for (let iu = 0; iu < segsU; iu++) {
     const next = (iu + 1) % segsU;
     indices.push(r0 + iu, r1 + iu, r0 + next);
     indices.push(r0 + next, r1 + iu, r1 + next);
   }
 }

 const lastRing = 1 + (segsV - 1) * segsU;
 for (let iu = 0; iu < segsU; iu++) {
   const next = (iu + 1) % segsU;
   indices.push(lastRing + iu, topIdx, lastRing + next);
 }

 const geo = new THREE.BufferGeometry();
 geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
 geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
 geo.setIndex(indices);
 geo.computeVertexNormals();
 return geo;
}

/**
 * 11. Dragonfly Body (8-sided smooth rounded head, plump thorax, and segmented tapering tail)
 * Triangle count: 112 triangles (8 radial sides x 7 profile sections x 2 tris)
 */
export function createDragonflyBodyGeometry() {
  const profile = [
    { z:  0.42, rx: 0.015, ry: 0.015, yOff:  0.025, v: 0.98 }, // nose tip
    { z:  0.33, rx: 0.145, ry: 0.115, yOff:  0.032, v: 0.88 }, // compound eyes head
    { z:  0.22, rx: 0.065, ry: 0.065, yOff:  0.015, v: 0.74 }, // neck
    { z:  0.06, rx: 0.145, ry: 0.135, yOff:  0.025, v: 0.56 }, // rounded thorax
    { z: -0.10, rx: 0.055, ry: 0.055, yOff:  0.000, v: 0.42 }, // waist constriction
    { z: -0.52, rx: 0.044, ry: 0.044, yOff: -0.018, v: 0.22 }, // slender abdomen
    { z: -0.90, rx: 0.036, ry: 0.036, yOff: -0.028, v: 0.06 }, // tail tip club
    { z: -1.02, rx: 0.006, ry: 0.006, yOff: -0.030, v: 0.00 }  // tail point
  ];

  const segs = 8;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let p = 0; p < profile.length; p++) {
    const ring = profile[p];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      positions.push(
        Math.cos(a) * ring.rx,
        Math.sin(a) * ring.ry + ring.yOff,
        ring.z
      );
      uvs.push(s / segs, ring.v);
    }
  }

  for (let p = 0; p < profile.length - 1; p++) {
    for (let s = 0; s < segs; s++) {
      const next = (s + 1) % segs;
      const a = p * segs + s;
      const b = p * segs + next;
      const c = (p + 1) * segs + s;
      const d = (p + 1) * segs + next;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 12. Dragonfly Wing Set (4 cambered, elliptical gossamer wings; sign(x) drives opposite flap)
 * Triangle count: 40 triangles (4 wings x 10 triangles each)
 */
export function createDragonflyWingsGeometry() {
  const positions = [];
  const uvs = [];
  const indices = [];

  const wingSpecs = [
    { side:  1, zBase:  0.11, span: 0.96, chord: 0.22, sweep:  0.07, dihedral:  0.09 },
    { side: -1, zBase:  0.11, span: 0.96, chord: 0.22, sweep:  0.07, dihedral:  0.09 },
    { side:  1, zBase: -0.02, span: 0.84, chord: 0.26, sweep: -0.09, dihedral: -0.02 },
    { side: -1, zBase: -0.02, span: 0.84, chord: 0.26, sweep: -0.09, dihedral: -0.02 }
  ];

  for (let w = 0; w < wingSpecs.length; w++) {
    const spec = wingSpecs[w];
    const s = spec.side;
    const L = spec.span;
    const C = spec.chord;
    const Z0 = spec.zBase;
    const vOff = positions.length / 3;

    // 4 spanwise stations with raised leading-edge spar camber
    const localPts = [
      // 0: hinge root
      [s * 0.04, 0.05, Z0, 0.0, 0.20],
      // 1, 2, 3: inner-mid station (t = 0.35)
      [s * L * 0.35, 0.05, Z0 + C * 0.45 + spec.sweep * 0.35, 0.35, 0.70],
      [s * L * 0.35, 0.072, Z0 + spec.sweep * 0.35,           0.35, 0.55],
      [s * L * 0.35, 0.042, Z0 - C * 0.50 + spec.sweep * 0.35, 0.35, 0.35],
      // 4, 5, 6: outer-wide station (t = 0.74)
      [s * L * 0.74, 0.05, Z0 + C * 0.42 + spec.sweep * 0.74, 0.74, 0.90],
      [s * L * 0.74, 0.070, Z0 + spec.sweep * 0.74,           0.74, 0.75],
      [s * L * 0.74, 0.040, Z0 - C * 0.45 + spec.sweep * 0.74, 0.74, 0.55],
      // 7, 8: rounded wingtip shoulder (t = 0.94)
      [s * L * 0.94, 0.052, Z0 + C * 0.20 + spec.sweep * 0.94, 0.94, 0.98],
      [s * L * 0.94, 0.045, Z0 - C * 0.20 + spec.sweep * 0.94, 0.94, 0.88],
      // 9: extreme tip
      [s * L * 1.00, 0.050, Z0 + spec.sweep,                   1.00, 1.00]
    ];

    for (let i = 0; i < localPts.length; i++) {
      const p = localPts[i];
      positions.push(p[0], p[1] + Math.abs(p[0]) * spec.dihedral, p[2]);
      uvs.push(p[3], p[4]);
    }

    const tris = [
      [0, 1, 2], [0, 2, 3],
      [1, 4, 2], [2, 4, 5], [2, 5, 3], [3, 5, 6],
      [4, 7, 5], [5, 7, 8], [5, 8, 6],
      [7, 9, 8]
    ];

    for (let t = 0; t < tris.length; t++) {
      const tr = tris[t];
      if (s > 0) {
        indices.push(vOff + tr[0], vOff + tr[1], vOff + tr[2]);
      } else {
        indices.push(vOff + tr[0], vOff + tr[2], vOff + tr[1]);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 14. Arching Reed Leaf Blade (smoothly curved 5-tier V-creased marsh blade)
 * Triangle count: 18 triangles
 */
export function createReedBladeGeometry() {
  const tiers = [
    { y: 0.00, w: 0.032, zArch: 0.000, vFold: 0.012 },
    { y: 0.26, w: 0.050, zArch: 0.030, vFold: 0.018 },
    { y: 0.54, w: 0.046, zArch: 0.105, vFold: 0.016 },
    { y: 0.78, w: 0.032, zArch: 0.220, vFold: 0.011 },
    { y: 0.92, w: 0.016, zArch: 0.310, vFold: 0.005 }
  ];

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let t = 0; t < tiers.length; t++) {
    const tier = tiers[t];
    positions.push(-tier.w, tier.y, tier.zArch);
    uvs.push(0.0, tier.y);

    positions.push(0.0, tier.y, tier.zArch - tier.vFold);
    uvs.push(0.5, tier.y);

    positions.push(tier.w, tier.y, tier.zArch);
    uvs.push(1.0, tier.y);
  }

  // Single clean tip vertex (no zero-area edge triangles)
  const tipIdx = positions.length / 3;
  positions.push(0.0, 1.00, 0.38);
  uvs.push(0.5, 1.0);

  for (let t = 0; t < tiers.length - 1; t++) {
    const r0 = t * 3;
    const r1 = (t + 1) * 3;
    indices.push(r0 + 0, r1 + 0, r0 + 1);
    indices.push(r0 + 1, r1 + 0, r1 + 1);
    indices.push(r0 + 1, r1 + 1, r0 + 2);
    indices.push(r0 + 2, r1 + 1, r1 + 2);
  }

  const lastRow = (tiers.length - 1) * 3;
  indices.push(lastRow + 0, tipIdx, lastRow + 1);
  indices.push(lastRow + 1, tipIdx, lastRow + 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 15. Concentric Water Ripple Ring (smooth 20-segment organic wave crest ring)
 * Triangle count: 80 triangles (20 segments x 2 bevel slopes x 2 tris)
 */
export function createWaterRippleRingGeometry() {
  const segs = 20;
  const radii = [
    { r: 0.74, y: 0.000, u: 0.0 },
    { r: 0.87, y: 0.022, u: 0.5 },
    { r: 1.00, y: 0.000, u: 1.0 }
  ];

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let ring = 0; ring < radii.length; ring++) {
    const spec = radii[ring];
    for (let s = 0; s <= segs; s++) {
      const frac = s / segs;
      const a = frac * Math.PI * 2;
      const wobble = 1.0 + 0.035 * Math.sin(a * 3.0 + 0.7) + 0.02 * Math.cos(a * 5.0);
      positions.push(
        Math.cos(a) * spec.r * wobble,
        spec.y,
        Math.sin(a) * spec.r * wobble
      );
      uvs.push(spec.u, frac);
    }
  }

  const stride = segs + 1;
  for (let ring = 0; ring < 2; ring++) {
    for (let s = 0; s < segs; s++) {
      const a = ring * stride + s;
      const b = ring * stride + s + 1;
      const c = (ring + 1) * stride + s;
      const d = (ring + 1) * stride + s + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
* 16. Pinnate Fern Frond (arching central rachis + 8 pairs of tapering angled pinnae leaflets)
* Triangle count: 44 triangles
*/
export function createFernFrondGeometry() {
 const positions = [];
 const uvs = [];
 const indices = [];

 const pairs = 8;
 const spine = (t) => ({
   y: Math.sin(t * Math.PI * 0.56) * 0.78 + t * 0.16,
   z: t * t * 0.55 + t * 0.12
 });

 // Tapered central rachis strip (12 tris)
 const rachisSegs = 6;
 for (let i = 0; i <= rachisSegs; i++) {
   const t = i / rachisSegs;
   const p = spine(t);
   const hw = THREE.MathUtils.lerp(0.020, 0.004, t);
   positions.push(-hw, p.y, p.z, hw, p.y, p.z);
   uvs.push(0.46, t, 0.54, t);
 }
 for (let i = 0; i < rachisSegs; i++) {
   const r0 = i * 2;
   const r1 = (i + 1) * 2;
   indices.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
 }

 // 8 pairs of cupped, tapering pinnae leaflets (16 x 2 = 32 tris)
 for (let p = 0; p < pairs; p++) {
   const t = 0.14 + (p / (pairs - 1)) * 0.80;
   const env = Math.sin(Math.pow((t - 0.06) / 0.96, 0.72) * Math.PI);
   const len = 0.08 + env * 0.24;
   const wid = 0.036 * (0.55 + 0.45 * env);
   const s0 = spine(t);
   const s1 = spine(Math.min(1.0, t + 0.08));
   const fwdY = s1.y - s0.y;
   const fwdZ = s1.z - s0.z;

   for (const side of [-1, 1]) {
     const vOff = positions.length / 3;
     const baseY = s0.y;
     const baseZ = s0.z;
     const midX = side * len * 0.55;
     const tipX = side * len;
     const cupUp = 0.022 * env;

     // 0: rachis attach, 1: forward edge mid, 2: trailing edge mid, 3: pointed tip
     positions.push(
       side * 0.008, baseY, baseZ,
       midX, baseY + fwdY * 0.55 + wid * 0.45 + cupUp, baseZ + fwdZ * 0.55 + wid * 0.35,
       midX, baseY - wid * 0.35 + cupUp * 0.4,          baseZ - wid * 0.35,
       tipX, baseY + fwdY * 0.90 + cupUp * 0.5,         baseZ + fwdZ * 0.95
     );
     uvs.push(
       0.5, t,
       side > 0 ? 0.85 : 0.15, Math.min(1.0, t + 0.04),
       side > 0 ? 0.85 : 0.15, Math.max(0.0, t - 0.03),
       side > 0 ? 1.0 : 0.0,   Math.min(1.0, t + 0.06)
     );

     if (side > 0) {
       indices.push(vOff, vOff + 1, vOff + 3, vOff, vOff + 3, vOff + 2);
     } else {
       indices.push(vOff, vOff + 3, vOff + 1, vOff, vOff + 2, vOff + 3);
     }
   }
 }

 const geo = new THREE.BufferGeometry();
 geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
 geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
 geo.setIndex(indices);
 geo.computeVertexNormals();
 return geo;
}

