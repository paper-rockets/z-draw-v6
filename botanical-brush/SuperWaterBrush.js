// SuperWaterBrush.js - owner 2026-12-01: the Super Water shaders themselves (botanical-brush/superwater, copied unchanged) on
// painted water. Toon from Super Water Toon, Realistic from Super Water V3. Only what the sea did not need is added here:
// a water level per place, waves sized to each water, rivers that carry the pattern along, white water in rapids.
import * as THREE from 'three';
import { createOcean } from './superwater/pro/js/ocean.js';
import { SKY_UNIFORMS } from './superwater/pro/js/sky.js';
import { createFoamTexture } from './superwater/pro/js/ocean-material.js';
import { createGroundMaterial } from './superwater/pro/js/ground-material.js';
import { createToonWaterMaterial } from './superwater/toon/js/toon-water.js';
import { createToonGroundMaterial } from './superwater/toon/js/toon-ground.js';
import { createOceanMaterial, createMarbleFoamTexture } from './superwater/v3/pro/js/ocean-material.js';
import { N, SIZE } from './WaterLand.js';

function change(code, pairs) {
  for (const [a, b, optional] of pairs) { if (!code.includes(a)) { if (optional) continue; throw new Error(`Super Water line not found: ${a}`); } code = code.split(a).join(b); }
  return code;
}
// past the painted map there is land, not sea; the shore wave height comes from each water's size
const COMMON = [
  ['vec2(-60.0, 1000.0)', 'vec2(40.0, -900.0)'], ['vec3(-60.0, 1000.0, -60.0)', 'vec3(40.0, -900.0, 40.0)', true],
  ['uniform float uShoreAmp, uShorePeriod, uShoreFoam;', 'uniform float uShorePeriod, uShoreFoam; float uShoreAmp = 0.0;'],
  ['float env = smoothstep(95.0, 45.0, sd);', 'float env = smoothstep(20.0, 7.0, sd);'], // breakers belong near the beach: no rings across a lake
  ['float env = smoothstep(40.0, 15.0, sd);', 'float env = smoothstep(20.0, 7.0, sd);', true],
  ['0.31*sqrt(max(sd, 0.0) + 1.0)', '0.8*sqrt(max(sd, 0.0) + 1.0)', true], // lake breakers are short and close together
  ['wNoise(p*0.03 + vec2(ph*0.29, -ph*0.19))', 'wNoise(p*0.055 + vec2(ph*0.29, -ph*0.19))'],
  ['const float secMin = 0.12;', 'const float secMin = 0.0;'],
  // lake waves: long unbroken crest lines that follow the shore (owner 2026-12-02: 'fix the waves'), not scattered flecks
  ['(wNoise(p*0.012) - 0.5)*1.4', '(wNoise(p*0.012) - 0.5)*0.35', true], // crest lines run along the shore, not wandering
  ['smoothstep(0.38, 0.62, wNoise(p*0.055', 'smoothstep(-0.2, 0.2, wNoise(p*0.055', true], // sections join into a line
  ['smoothstep(0.28, 0.62, wNoise(p*0.055', 'smoothstep(-0.2, 0.2, wNoise(p*0.055', true],
  ['smoothstep(0.25, 0.7, wNoise(p*0.07 +', 'smoothstep(-0.3, 0.2, wNoise(p*0.07 +', true], // the foam lip is kept along the whole crest
  ['float env = smoothstep(20.0, 7.0, sd);', 'float env = smoothstep(32.0, 12.0, sd);'], // waves reach further out into the lake
  ['smoothstep(0.495, 0.5,', 'smoothstep(0.495, 0.5,', true],
  ['smoothstep(0.45, 0.5,', 'smoothstep(0.495, 0.5,', true], // the map's border blends to land over the last 1 %, not the last 5 %
];
const VERTEX = [...COMMON,
  ['void main(){', 'attribute float aLevel; attribute vec4 aK, aM; attribute vec2 aFlow; varying vec4 vBody, vM; varying vec2 vFlow; uniform float uRiver, uFlow, uWaveK;\nvoid main(){\n  vBody = aK; vM = aM; vFlow = aFlow; uShoreAmp = aK.y*uWaveK*0.4;'],
  ['float shallow = mix(0.15, 1.0, smoothstep(0.5, 14.0, -ter.x));', 'float shallow = mix(0.15, 1.0, smoothstep(0.5, 14.0, -ter.x))*aK.x*uWaveK;'],
  ['w.y = vSurf -', 'w.y = aLevel + uRiver*0.06 + vSurf -'],
  ['vRest = p;', 'vRest = uRiver > 0.5 ? vec2(aFlow.x - uTime*uFlow*2.5, aFlow.y) : p;'],
];
const FRAGMENT = [...COMMON,
  ['void main(){', 'varying vec4 vBody, vM; varying vec2 vFlow; uniform float uRiver, uFlow, uWaveK, uLakeRip;\nvoid main(){\n  uShoreAmp = vBody.y*uWaveK*0.4;'],
  ['float shallow = mix(0.15, 1.0, smoothstep(0.5, 14.0, depth));', 'float shallow = mix(0.15, 1.0, smoothstep(0.5, 14.0, depth))*vBody.x*uWaveK;'],
];
// white water follows the real drop of the river: calm = none, riffle = a few thin streaks, rapids = white lanes. The pattern is drawn
// twice, half a cycle apart, and cross-faded, so a changing speed never smears it. In the mouth it fans out and fades.
const RIVER_FOAM = `
  float runA = 0.0;
  if (uRiver > 0.5) {
    float gr = vM.x, rap = smoothstep(0.10, 0.24, gr), rif = smoothstep(0.015, 0.07, gr);
    float sp = vM.y*3.0, ph0 = fract(uTime*uFlow*0.2), ph1 = fract(ph0 + 0.5), w0 = sin(3.14159*ph0); w0 *= w0;
    float fan = 1.0 + 1.5*vM.z;
    vec2 qa = vec2(vFlow.x - sp*5.0*ph0, vFlow.y/fan), qb = vec2(vFlow.x - sp*5.0*ph1 + 31.0, vFlow.y/fan + 17.0);
    float la = wNoise(qa*vec2(0.10, 0.45))*0.65 + wNoise(qa*vec2(0.27, 1.1) + 7.0)*0.35, lb = wNoise(qb*vec2(0.10, 0.45))*0.65 + wNoise(qb*vec2(0.27, 1.1) + 7.0)*0.35;
    float lane = mix(lb, la, w0);
    float rapA = smoothstep(0.76 - 0.18*rap, 1.0 - 0.2*rap, lane)*rap, rifA = smoothstep(0.74, 0.97, lane)*rif*0.4*(1.0 - rap);
    runA = (rapA*0.5 + rifA)*(1.0 - vM.z)*smoothstep(0.1, 0.5, depth);
  }`;

// a pond or puddle: the sky only as a sheen at flat angles, never a grey wash
const MIRROR = `if (uRiver < 0.5 && vBody.z > 0.5) {
    float fr = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    vec3 up = reflect(-V, normalize(mix(vec3(0.0, 1.0, 0.0), N, 0.25))); up.y = abs(up.y) + 0.02; up = normalize(up); vec4 cl = skyClouds(up);
    col = mix(col, mix(skyColor(up), cl.rgb, cl.a*0.6), 0.04 + 0.5*fr);
  }
  gl_FragColor = vec4(col, vBody.w);`;

/** The toon light the rocks and plants share with the ground (set when the water is made). */
export const TOON_LIGHT = { ambient: null };

export function createSuperWater(renderer, quality, opts = {}) {
  const tex = new THREE.DataTexture(new Uint16Array(N * N * 4), N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  const none = new THREE.DataTexture(new Uint8Array(4), 1, 1); none.needsUpdate = true;
  const ocean = createOcean(renderer, { quality, terrainTex: tex, mapSize: SIZE, foamTex: createFoamTexture(), wakeTex: none, sky: SKY_UNIFORMS });
  const own = { uFlow: { value: 1 }, uWaveK: { value: 1 }, uLakeRip: { value: 0 } };
  const toon = createToonWaterMaterial(ocean.uniforms), tu = toon.uniforms;
  tu.uEdgeCut.value = 1;
  TOON_LIGHT.ambient = ocean.uniforms.uAmbient;
  const real = createOceanMaterial({ terrainTex: tex, mapSize: SIZE, foamTex: createMarbleFoamTexture(), wakeTex: none, sky: SKY_UNIFORMS });
  for (const k of Object.keys(real.uniforms)) if (ocean.uniforms[k] && k !== 'tFoam') real.uniforms[k] = ocean.uniforms[k]; // one sea, two ways of drawing it
  real.uniforms.uRough.value = 0.2; real.uniforms.uGlint.value = 0.45; real.uniforms.uClarity.value = 2.2; real.uniforms.uSand.value.set('#c9b896');
  const finish = (m, fragment, river) => {
    const c = new THREE.ShaderMaterial({ defines: { ...m.defines }, uniforms: { ...m.uniforms, ...own, uRiver: { value: river ? 1 : 0 } }, vertexShader: change(m.vertexShader, VERTEX), fragmentShader: change(m.fragmentShader, [...FRAGMENT, ...fragment, ['gl_FragColor = vec4(col, vBody.w);', MIRROR]]), precision: 'highp' });
    if (river) { c.transparent = true; c.polygonOffset = true; c.polygonOffsetFactor = -2; c.polygonOffsetUnits = -4; }
    return c;
  };
  const toonLines = [
    ['vec2 slope = (s0.xy + s1.xy*0.45)*shallow;', 'vec2 slope = (s0.xy + s1.xy*0.45 + s2.xy*uLakeRip*near*mix(0.3, 1.0, smoothstep(4.5, 1.5, vM.w))*smoothstep(0.4, 3.0, depth))*shallow;'], // fine wind ripples (the small wave picture) read as an even sparkle; ponds stay almost glassy
    ['lightNet(p, 2.6, t, 0.075)*netK', 'lightNet(p, 1.4, t, 0.05)*netK*0.7'], // the light net in the shallows: finer and softer
    ['varying vec3 vWorld; varying vec2 vRest; varying float vHeight, vSurf; varying vec4 vTer;', `varying vec3 vWorld; varying vec2 vRest; varying float vHeight, vSurf; varying vec4 vTer;
// stones of a river bed, made from maths: round cells of varied size on a jittered grid (the nearest of 4 cells); returns the distance in stone radii (1 = the stone's edge)
float stoneD(vec2 p, out float id){
  vec2 q = p/0.55, ci = floor(q), f = fract(q), sg = vec2(f.x > 0.5 ? 1.0 : -1.0, f.y > 0.5 ? 1.0 : -1.0);
  float best = 9.0; id = 0.0;
  int n = uTime < -1e9 ? 0 : 4;
  for (int k = 0; k < n; k++){
    vec2 off = vec2((k == 1 || k == 3) ? sg.x : 0.0, k >= 2 ? sg.y : 0.0), c = ci + off;
    vec3 h = vec3(wHash(c), wHash(c + 7.3), wHash(c + 3.1));
    float d = length(f - off - (0.25 + 0.5*h.xy))/(0.4 + 0.26*h.z);
    if (d < best){ best = d; id = h.z; }
  }
  return best;
}
// what the water lies over: sand, or in a river a bed of round pebbles; soft light patterns on it in the shallows
vec3 bedColor(vec2 p, float depth, float riv, float t){
  vec3 res = uTSand*0.86;
  if (riv > 0.5){
    float id, d = stoneD(p, id);
    vec3 sc = mix(vec3(0.60, 0.55, 0.49), vec3(0.50, 0.38, 0.27), id)*(0.82 + 0.35*wHash(vec2(id*91.0, 3.7)))*(1.12 - 0.3*d*d);
    res = mix(res, mix(vec3(0.36, 0.33, 0.29), sc, 1.0 - smoothstep(0.8, 1.0, d)), clamp(riv*2.0 - 1.0, 0.0, 1.0)); // the pebbles thin out into sand as the river runs into a lake
  }
  float shal = 1.0 - smoothstep(0.2, 2.4, depth);
  if (shal > 0.0) res += vec3(1.0, 1.0, 0.85)*lightNet(p, 1.1, t, 0.06)*0.3*shal;
  return res;
}`],
    ['vec3 bed = uTSand*0.86*toonLight(uAmbient*0.8 + uSunColor*0.3);', 'vec3 bed = bedColor(p, depth, 0.0 /* owner 2026-12-01: "remove these fake looking rocks": no painted pebble bed, plain sand under the river */, t)*toonLight(uAmbient*0.8 + uSunColor*0.3);'],
    ['vec3 transmission = exp(-vec3(0.85, 0.20, 0.12)*film);', 'vec3 transmission = exp(-vec3(0.85, 0.20, 0.12)*film*(1.0 - 0.45*uRiver));'], // a river is clear: you see its stones
    ['float amt = max(capA, wakeA);', `${RIVER_FOAM}\n  float amt = max(max(capA, wakeA), runA*0.6);
  if (false){ float sid, sdn = stoneD(p, sid); amt = max(amt, smoothstep(0.85, 1.0, sdn)*(1.0 - smoothstep(1.0, 1.3, sdn))*smoothstep(0.1, 0.24, vM.x)*smoothstep(0.1, 0.5, depth)*0.45*(1.0 - smoothstep(0.05, 0.55, vM.z))); }`],
    ['col = mix(col, throughWater, clearK);', 'col = mix(col, throughWater, clearK*(1.0 - smoothstep(20.0, 90.0, sd)));', true],
    ['float soft = mix(0.04, 0.35, uSoft) + fwidth(lit);', 'float soft = mix(0.04, 0.35, uSoft) + fwidth(lit) + 0.6*(1.0 - smoothstep(3.0, 45.0, sd));'], // near a shore the light and dark bands are soft: no hard rings across the shallows
    ['float edge = 0.0;', 'float edge = (1.0 - aaStep(0.04 + 0.09*wNoise(p*0.6), waterFilm))*(1.0 - smoothstep(0.0, 0.12, uShoreAmp))*(1.0 - smoothstep(0.15, 0.6, sd))*0.75*(1.0 - vBody.z*(1.0 - uRiver))*mix(1.0, smoothstep(0.4, 0.7, wNoise(vFlow*vec2(0.15, 0.9) + 3.0))*(1.0 - vM.z), uRiver); foam = max(foam, edge);'], // still water: a thin white line; a river: a thin broken one
    ['if (depth < 5.0 && sd < 35.0){', 'if (depth*vM.w < 5.0){'], // V3 surface-blend: no set distance from the shore
    ['(1.0 - smoothstep(1.0, 5.0, depth))*(1.0 - smoothstep(1.8, 4.0, film))', '(1.0 - smoothstep(1.0, 5.0, depth*vM.w))*(1.0 - smoothstep(1.8, 4.0, film))'],
    ['float dz = max(depth + wob, 0.0);', 'float dz = max((depth + wob)*vM.w, 0.0);'], // colour by depth, scaled to the size of the water, so a pond still goes from clear edge to deeper middle
    ['float netK = (1.0 - smoothstep(4.0, 16.0, depth))*smoothstep(-0.5, 1.0, sd);', 'float netK = (1.0 - smoothstep(4.0, 16.0, depth))*smoothstep(-0.5, 1.0, sd)*(1.0 - 0.9*uRiver);'], // no bright light net on a river
    ['float shoreA = smoothstep(0.025, 0.55, shoreFoam)*mix(0.18, 0.70, shorePulse);', 'float shoreA = smoothstep(0.025, 0.55, shoreFoam)*mix(0.12, 0.55, shorePulse)*mix(0.3, 1.0, smoothstep(0.1, 0.3, uShoreAmp));'], // breakers lower and softer; a small water only laps
    ...(opts.lace === false ? [['if (shoreA > 0.02){', 'if (false){']] : []),
    ['gl_FragColor = vec4(col, 1.0);', 'gl_FragColor = vec4(col, vBody.w);'],
    ['smoothstep(1.0, 6.0, dz)', 'smoothstep(0.6, 4.0, dz)'], ['smoothstep(5.0, 20.0, dz)', 'smoothstep(3.5, 13.0, dz)'], // lakes are shallower than the sea
  ];
  const realLines = [
    ['absorb = exp(-vec3(0.5, 0.13, 0.09)*max(min(depth, film*3.0), 0.0)*1.6/uClarity);', 'absorb = exp(-vec3(0.5, 0.13, 0.09)*max(min(depth, film*3.0), 0.0)*1.6*vM.w/uClarity);', true],
    ['float shipAmt = clamp(wakeFoam + hullFoam, 0.0, 1.0);', `${RIVER_FOAM}\n  float shipAmt = clamp(wakeFoam + hullFoam + runA*0.8, 0.0, 1.0);`],
    ['  gl_FragColor = vec4(col, 1.0);\n  #include <tonemapping_fragment>', '  gl_FragColor = vec4(col, vBody.w);\n  #include <tonemapping_fragment>'],
  ];
  // the ground: sand, wet sand and the wash running up the beach, with the grass starting closer to small waters
  const GROUND_V = [['void main(){', 'attribute vec2 aBody; varying vec2 vBody;\nvoid main(){ vBody = aBody;']];
  const GROUND_F = [...COMMON, ['void main(){', 'varying vec2 vBody; uniform float uWaveK;\nvoid main(){ uShoreAmp = vBody.x*uWaveK*0.4;']];
  const toonGround = createToonGroundMaterial({ uniforms: tu }, SKY_UNIFORMS), realGround = createGroundMaterial({ uniforms: real.uniforms }, SKY_UNIFORMS);
  const groundOf = (m, lines) => new THREE.ShaderMaterial({ defines: { ...m.defines }, uniforms: { ...m.uniforms, ...own, uGrassC: m.uniforms.uGrassC ?? { value: new THREE.Color() } }, vertexShader: change(m.vertexShader, GROUND_V), fragmentShader: change(m.fragmentShader, [...GROUND_F, ...lines]), precision: 'highp' });
  const grounds = {
    toon: groundOf(toonGround, [
      ['if (y < -3.0) discard;', ''],
      ['vec2 g = vec2(terrainAt(p + vec2(0.8, 0.0)).x - ter.x, terrainAt(p + vec2(0.0, 0.8)).x - ter.x)/0.8;', 'vec2 g = vec2(terrainAt(p + vec2(2.5, 0.0)).x - terrainAt(p - vec2(2.5, 0.0)).x, terrainAt(p + vec2(0.0, 2.5)).x - terrainAt(p - vec2(0.0, 2.5)).x)/5.0;'], // the slope of the wash from readings 2.5 m apart: a whole sheet, not blocks
      ['return vec3(behind*smoothstep(40.0, 25.0, sd) - 99.0*(1.0 - smoothstep(40.0, 25.0, sd)), moving*mix(0.4, 1.0, secs), wet);', 'float reachK = smoothstep(-(4.0 + 14.0*uShoreAmp), -(1.5 + 5.0*uShoreAmp), sd); return vec3(behind*reachK - 99.0*(1.0 - reachK), moving*mix(0.4, 1.0, secs)*reachK, wet);'], // the wash always joins the water line and fades at its back: no islands on dry sand
      ['*mix(0.5, 1.0, sw.y)*uShoreFoam, uTime)', '*mix(0.0, 1.0, sw.y)*uShoreFoam, uTime)'], // foam goes as the wash drains
      ['col *= 1.0 - 0.22*shadow;', 'col *= 1.0 - 0.06*shadow;'],
      ['sheet*smoothstep(-0.5, 2.0, b)*mix(0.12, 0.25, sw.y)', 'sheet*smoothstep(-0.5, 2.0, b)*mix(0.04, 0.16, sw.y)'],
      // a still water (pond, puddle, small waves): no wash sheet, no lace, no grey shadow; only a damp band that laps a little
      ['if (y < 3.0) sw = toonSwash(p, terrainAt(p), uTime);', 'if (y < 3.0) sw = toonSwash(p, terG, uTime); sw.x = sw.x*(1.0 - stillK) - 99.0*stillK; sw.y *= 1.0 - stillK; sw.z *= 1.0 - stillK;'],
      ['float grass = aaStep(2.1, g)*aaStep(0.55, N.y);', 'float start = 1.75*vBody.y*mix(1.0, mix(0.3, 1.2, smoothstep(0.2, 0.8, wNoise(p*0.32))), 1.0 - smoothstep(0.3, 0.5, vBody.y)); g = y + ((wNoise(p*0.09) - 0.5)*1.4 + (wNoise(p*0.4) - 0.5)*0.5)*vBody.y; float grass = aaStep(start, g);\n float rimW = mix(0.0, 1.3, smoothstep(0.5, 0.8, wNoise(p*0.3 + 3.0))) + 0.04 + (wNoise(p*1.4) - 0.5)*0.12; // small waters: the earth rim is 0.1 to 1.6 m wide, grass reaches the water in places; the edge comes from the terrain picture and noise, not from mesh triangles\n if (smallK > 0.5) grass = aaStep(rimW, dl);'],
      ['aaStep(2.1, g)*(1.0 - aaStep(2.6, g))', '(1.0 - smallK)*0.75*smoothstep(start - 0.05, start + 0.1, g)*(1.0 - smoothstep(start + 0.08, start + 0.1 + 0.25*vBody.y, g))'], // the pale grass rim: none round small waters, thin and soft on a lake beach
      ['vec2 p = vWorld.xz;', 'vec2 p = vWorld.xz; vec2 terG = terrainAt(p); float dl = -terG.y; float smallK = 1.0 - smoothstep(0.2, 0.5, vBody.y), stillK = 1.0 - smoothstep(0.04, 0.08, vBody.x); float steep = 1.0 - smoothstep(0.40, 0.58, normalize(vNormal).y + (wNoise(p*0.2) - 0.5)*0.16 + (wNoise(p*0.7) - 0.5)*0.08);'],
      ['alb *= mix(1.0, 0.86,', 'alb = mix(alb, mix(vec3(0.36, 0.23, 0.10), vec3(0.48, 0.33, 0.16), wNoise(vec2(p.x + p.y, vWorld.y*3.0)*0.35)), steep*grass);\n vec3 earth = mix(vec3(0.43, 0.32, 0.17), vec3(0.50, 0.40, 0.22), clamp(smoothstep(0.2, 1.4, dl)*0.7 + 0.3*wNoise(p*0.9), 0.0, 1.0));\n alb = mix(alb, earth, smallK*(1.0 - grass));\n float lapW = 0.1 + 0.06*sin(uTime*0.8 + 6.0*wNoise(p*0.35));\n alb *= mix(vec3(1.0), vec3(0.86, 0.79, 0.68), smallK*smoothstep(lapW + 0.1, lapW - 0.04, dl));\n alb *= mix(vec3(1.0), mix(vec3(0.70, 0.73, 0.78), vec3(0.8, 0.76, 0.7), smallK),'], // dug earth on steep faces only; small waters a narrow damp-earth rim; wet sand clearly darker
    ]),
    real: groundOf(realGround, [
      ['if (y < -3.0) discard;', ''],
      ['alb = mix(alb, uGrass, smoothstep(2.6, 4.5, y)*smoothstep(0.45, 0.7, wNoise(p*0.05))*0.6);',
        `float start = 1.5*vBody.y, green = smoothstep(start, start + 1.1*vBody.y, y + ((wNoise(p*0.09) - 0.5)*1.4 + (wNoise(p*0.6) - 0.5)*0.8)*vBody.y);
        vec3 turf = mix(vec3(0.13, 0.20, 0.055), vec3(0.23, 0.29, 0.085), wNoise(p*0.045)*0.6 + wNoise(p*0.31)*0.4)*(0.8 + 0.4*wNoise(p*2.3));
        float steep = 1.0 - smoothstep(0.44, 0.64, N.y + (wNoise(p*0.2) - 0.5)*0.1);
        alb = mix(alb, alb*vec3(0.55, 0.43, 0.32), 1.0 - smoothstep(0.15, 0.5, vBody.y));
        alb = mix(alb, mix(turf, vec3(0.19, 0.13, 0.08)*(0.7 + 0.6*wNoise(vec2(p.x + p.y, vWorld.y*3.0)*0.4)), steep), green);`],
    ]),
  };
  // a lake in a light breeze: wavelets of a few centimetres to about a metre, which from up here read as an even fine sparkle (the
  // spectrum peaks near 1.8 m; the 250 m and 47 m wave pictures hold almost nothing). The ripple picture is added to the toon colouring.
  const setLakeWaves = () => { ocean.setWaves(3.2, 1.8, 0); own.uLakeRip.value = 1; tu.uPatches.value = 0; tu.uCaps.value = 0; tu.uSeaNet.value = 0.3; }; // a light breeze: no whitecaps or drifting lace patches on a lake, only a faint light net
  return {
    tex, ocean, sky: SKY_UNIFORMS, uniforms: own, tu, grounds, setLakeWaves,
    still: { toon: finish(toon, toonLines, false), real: finish(real, realLines, false) },
    river: { toon: finish(toon, toonLines, true), real: finish(real, realLines, true) },
  };
}
