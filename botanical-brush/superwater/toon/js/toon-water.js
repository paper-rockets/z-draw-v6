// Toon water: the same moving surface as Pro (FFT waves, shore waves, ship wake, all from Pro's
// vertex shader) drawn as a cartoon, after the user's reference pictures (refs\toon): smooth
// sand -> turquoise -> deep blue, a bright wobbly light net in the shallows, big soft light patches
// out at sea, lacy foam (lines with round holes) for
// whitecaps, wake and surf, a fat scalloped white edge at the beach with a soft shadow beside it,
// and the sun sparkles. One pass, no extra scene renders.
import * as THREE from 'three';
import { SKY_GLSL } from '../../pro/js/sky.js';
import { VERT } from '../../pro/js/ocean-material.js';
import { NOISE_GLSL, TERRAIN_GLSL, SHORE_GLSL } from '../../pro/js/water-glsl.js';
import { TOON_NET_GLSL, createNetTexture } from './toon-net.js';
import { BOAT_WATERLINE_GLSL } from './boat-waterline.js';

// Geometry uses a cheap measured hull envelope; per-pixel depth uses the exact profile.
// Avoid a dynamically indexed 32-slice array on every distant ocean vertex.
const CONTACT_VERT = VERT.replace('void main(){', `
uniform vec4 uShipHull; uniform mat4 uShipInv; uniform float uContactBeam;
vec3 boatVertexWaterline(vec3 world){
  if (uShipHull.w < 0.5 || uContactBeam <= 0.0) return world;
  vec3 p = (uShipInv*vec4(world, 1.0)).xyz;
  float halfLength = max((uShipHull.y - uShipHull.x)*0.5, 0.01);
  float middle = (uShipHull.x + uShipHull.y)*0.5;
  float radius = length(vec2(p.x/uContactBeam, (p.z - middle)/halfLength));
  float contact = 1.0 - smoothstep(0.9, 1.35, radius), up = uShipInv[1][1];
  if (abs(up) > 0.1) world.y -= p.y/up*contact;
  return world;
}
void main(){`)
  .replace('vWorld = w;', 'w = boatVertexWaterline(w); vWorld = w;');

// toon colours, shared with the toon island (wash on the sand uses uTShallow)
export const TOON_PALETTE_GLSL = /* glsl */`
uniform vec3 uTShallow, uTMid, uTDeep, uTFar, uTCrest, uTSand;
// light for toon colours: keeps only part of its tint, so an orange sunset warms the turquoise
// instead of turning it brown
vec3 toonLight(vec3 c){
  float l = dot(c, vec3(0.3, 0.55, 0.15));
  float k = l/(l + 0.45)*1.45;   // dim light (dawn, sunset, storm) is lifted, so the colours stay bright
  return k*mix(vec3(1.0), c/max(l, 1e-3), 0.4);
}`;

const FRAG = /* glsl */`
uniform mat4 projectionMatrix;
uniform sampler2D tSlope0, tSlope1, tSlope2, tWake, tDisp0;
uniform vec3 uL, uFade, uAmbient;
uniform vec4 uWakeRect, uShipHull; uniform mat4 uShipInv; uniform vec2 uHullW[32]; uniform vec2 uWindDir;
uniform float uTime, uFoamAmount, uFog, uRain, uSoft, uWind;
// open sea strengths (Toon editor, 1 = default): colour bands, foam caps, foam patches, light net
uniform sampler2D tHullMask; uniform vec4 uHullMaskRect; uniform vec2 uHullMaskX; uniform float uHullMaskReady;
uniform vec2 uHullB[32];   // hull bottom per slice (ship space): x = keel, y = bilge; water below it is not inside the boat
uniform float uWakeK;   // boat size (galleon = 1): a small boat churns up less white water
uniform float uBands, uCaps, uPatches, uSeaNet, uBigShapes, uFarVariation, uShallowSheen; uniform vec3 uFoamTint;
${TOON_PALETTE_GLSL}
${SKY_GLSL}
${NOISE_GLSL}
${TERRAIN_GLSL}
${SHORE_GLSL}
${TOON_NET_GLSL}
${BOAT_WATERLINE_GLSL}
varying vec3 vWorld; varying vec2 vRest; varying float vHeight, vSurf; varying vec4 vTer;
// shoreWave(...).x only: the same height, without the foam (Toon: no SMOOTH_SHORE). Keep it equal
// to shoreWave in pro/js/water-glsl.js if that changes (toon/js/drawn-water.js copies it too).
float shoreWaveH(vec2 p, vec2 ter, float t){
  float sd = ter.y, d = max(-ter.x, 0.0);
  if (sd > 95.0 || sd < -1.0 || uShoreAmp <= 0.0) return 0.0;
  float ph = shorePhase(p, sd, t), f = fract(ph);
  float shape = max(exp(-f*4.5), pow(smoothstep(0.78, 1.0, f), 2.0));
  float env = smoothstep(95.0, 45.0, sd);
  float sets = 0.45 + 0.55*wNoise(p*0.011 + vec2(t*0.021, -t*0.013));
  float shoal = clamp(pow(4.0/max(d, 0.8), 0.35), 1.0, 1.8) * mix(0.45, 1.0, smoothstep(0.2, 1.4, d));
  float secs = smoothstep(0.28, 0.62, wNoise(p*0.03 + vec2(ph*0.29, -ph*0.19)));
  float A = uShoreAmp*env*sets*shoal*mix(0.12, 1.0, secs);
  return A*(shape - 0.18);
}
// a wave slope picture read twice far away (second copy turned and stretched, mixed in by slow
// noise), so the tiles never line up into a grid when seen from high up
vec4 slopeAt(sampler2D tex, vec2 uv, float mixK){
  vec4 a = texture2D(tex, uv);
  if (mixK < 0.01) return a;
  const mat2 R = mat2(0.799, 0.602, -0.602, 0.799);
  vec4 b = texture2D(tex, R*uv*1.37 + 0.31);
  b.xy = (transpose(R)*b.xy)*1.37;
  return mix(a, b, mixK);
}
// the same wave picture turned (and shifted) for the big drifting areas seen from high up; the
// slope is turned back so the light still falls the right way on it
const mat2 TURN_B = mat2(0.530, 0.848, -0.848, 0.530), TURN_C = mat2(0.682, -0.731, 0.731, 0.682);   // 58 and -47 degrees
// (explicit blur level from the pixel's footprint gx/gy: then the graphics card can really skip
// reads that are not needed, instead of doing every read in every branch)
vec4 turnedAt(sampler2D tex, vec2 q, vec2 gx, vec2 gy, float size, mat2 R, vec2 shift){
  vec4 s = textureGrad(tex, (R*q + shift)/size, R*gx/size, R*gy/size);
  s.xy = transpose(R)*s.xy;
  return s;
}
void main(){
  // Never discard the sea under a boat: that exposes the sky when a crest overtakes it.
  // Resolve contact in ship space from the measured waterline, for every imported hull.
  vec3 surfaceWorld = boatWaterline(vWorld);
  float shipNear = 0.0;
  if (uShipHull.w > 0.5){
    vec3 lp = (uShipInv*vec4(surfaceWorld, 1.0)).xyz;
    shipNear = 1.0 - smoothstep(6.0, 16.0, length(lp.xz - vec2(0.0, (uShipHull.x + uShipHull.y)*0.5)));
  }
  vec4 waterClip = projectionMatrix*viewMatrix*vec4(surfaceWorld, 1.0);
  gl_FragDepth = waterClip.z/waterClip.w*0.5 + 0.5;
  vec3 V = cameraPosition - surfaceWorld; float dist = length(V); V /= dist;
  vec2 p = vRest;
  vec2 gx = dFdx(p), gy = dFdy(p);   // pixel footprint, for the turned wave pictures
  float t = uTime;
  vec2 terP = terrainAt(surfaceWorld.xz);
  float depth = -terP.x, sd = terP.y;
  if (terP.x >= 0.0) discard;   // under dry sand: dropped further down anyway, skip all the work first
  float shallow = mix(0.15, 1.0, smoothstep(0.5, 14.0, depth));
  float far = smoothstep(60.0, 260.0, dist);
  // Match the readable close view at <=180 m. Distant painted crests and
  // mixed FFT copies otherwise become oversized turquoise pools in every angle.
  float rangeLOD = smoothstep(180.0, 650.0, dist)*(1.0 - shipNear);
  // Distant deep-water patterns use a slow, world-anchored warp. No changes to displacement,
  // near water, shore or hull contacts; this breaks the repeating FFT picture from high above.
  float variation = clamp(uFarVariation, 0.0, 2.0)*smoothstep(100.0, 320.0, dist)
                  *smoothstep(12.0, 35.0, depth)*(1.0 - shipNear);
  float variationK = min(variation, 1.0);
  vec2 patternP = p; float fieldN = 0.5, surfaceHeight = vHeight;
  float turnB = 0.0, turnC = 0.0;   // share of the turned wave pictures (high up only)
  const vec2 SHIFT_B = vec2(173.0, -61.0), SHIFT_C = vec2(-97.0, 211.0);
  if (variation > 0.001){
    vec2 warp = vec2(wNoise(p*0.0031 + vec2(t*0.001, 11.3)),
                     wNoise(p*0.0027 + vec2(37.1, -t*0.0013))) - 0.5;
    patternP += warp*mix(220.0, 40.0, rangeLOD)*variation;
    fieldN = wNoise(patternP*0.0063 + vec2(19.7, t*0.001))*0.65
           + wNoise(patternP*0.0171 + vec2(-t*0.002, 43.8))*0.35;
    // Big slowly drifting areas show the wave picture turned and shifted, blended softly between,
    // so the rows of wave tops stop running the same way across the whole sea. Colours and foam
    // only: the real wave heights (boats, plane, shore) are unchanged.
    // (the areas come from the warp's own slow noise: no extra noise per pixel; narrow blend
    // edges, so few pixels need more than one picture)
    turnB = smoothstep(-0.05, 0.05, warp.x)*variationK;
    turnC = smoothstep(-0.03, 0.07, warp.y)*(1.0 - turnB)*variationK;
    float hP = (1.0 - turnB)*(1.0 - turnC) < 0.01 ? 0.0 : textureGrad(tDisp0, patternP/uL.x, gx/uL.x, gy/uL.x).y;
    if (turnB > 0.01) hP = mix(hP, turnedAt(tDisp0, patternP, gx, gy, uL.x, TURN_B, SHIFT_B).y, turnB);
    if (turnC > 0.01) hP = mix(hP, turnedAt(tDisp0, patternP, gx, gy, uL.x, TURN_C, SHIFT_C).y, turnC);
    surfaceHeight = mix(vHeight, hP*shallow, variationK*mix(1.0, 0.35, rangeLOD));
  }
  float mixK = 0.0;   // (0 near the camera: skip its noise there)
  if (far > 0.0) mixK = far*smoothstep(0.3, 0.7, wNoise(patternP*0.004 + 3.0))*(1.0 - rangeLOD*0.7);
  // (slopes stay unturned: turning them too cost ~10% more GPU time from high up, and the rows
  // read mostly through the height colours and wave-top foam, which are turned above)
  vec4 s0 = slopeAt(tSlope0, patternP/uL.x, mixK), s1 = slopeAt(tSlope1, patternP/uL.y, mixK), s2 = texture2D(tSlope2, p/uL.z);
  float near = 1.0 - smoothstep(uFade.z*0.5, uFade.z*2.0, dist);
  // broad wave faces only: the small ripples would break the flat colours into noise
  vec2 slope = (s0.xy + s1.xy*0.45)*shallow;
  // whitecaps only where the deep sea really breaks (no white dust in the shallows)
  float whitecap = max(s0.a, s1.a*0.9)*smoothstep(4.0, 12.0, depth)*uFoamAmount;

  // shore waves: height at 3 points for the slope (one loop, compiled once)
  float shoreFoam = 0.0, shorePulse = 0.0, shoreH = 0.0; vec2 shoreSlope = vec2(0.0), shoreDir = vec2(0.0);
  if (sd < 95.0 && sd > -1.0 && uShoreAmp > 0.0){
    float e = 0.7, h0 = 0.0, hx = 0.0, hz = 0.0, d0 = 0.0, dx = 0.0, dz = 0.0;
    vec2 tq0 = terrainAt(p), sw0 = shoreWave(p, tq0, uTime);
    h0 = sw0.x; shoreFoam = sw0.y; d0 = tq0.y;
    // the two slope points need only the height (the foam part of shoreWave is ~2/3 of its cost)
    int n = uTime < -1e9 ? 0 : 2;
    for (int i = 0; i < n; i++){
      vec2 q = p + (i == 0 ? vec2(e, 0.0) : vec2(0.0, e));
      vec2 tq = terrainAt(q);
      float hq = shoreWaveH(q, tq, uTime);
      if (i == 0){ hx = hq; dx = tq.y; } else { hz = hq; dz = tq.y; }
    }
    shoreSlope = vec2(hx - h0, hz - h0)/e;
    vec2 dg = vec2(dx - d0, dz - d0);
    shoreDir = dg/max(length(dg), 1e-4);
    shoreH = h0;
    shorePulse = smoothstep(-0.04, 0.35, h0/max(uShoreAmp, 0.1));
  }
  // Replace interpolated shore height with this fragment's shore height. The
  // underlying sand is slightly lowered solely for depth ordering; its true height
  // still drives its colour and wash. No triangle edge determines the shoreline.
  float waterFilm = vSurf - vTer.z + shoreH - terP.x;
  // Run-up on positive-height sand belongs to the ground's thin wash shader.
  // Letting coarse FFT triangles cover that sand produced large cut-out tongues.
  if (terP.x >= 0.0 || (waterFilm < 0.0 && sd < 30.0)) discard;
  // ship wake: height (r), foam (g), calming (b)
  float wakeFoam = 0.0, calm = 0.0; vec2 wakeSlope = vec2(0.0);
  if (uWakeRect.w > 0.5){
    vec2 wuv = (p - uWakeRect.xy)/uWakeRect.z + 0.5;
    vec2 e = smoothstep(0.0, 0.04, wuv)*smoothstep(1.0, 0.96, wuv);
    float k = e.x*e.y;
    if (k > 0.0){
      float px = 1.0/512.0;
      vec4 a = texture2D(tWake, wuv);
      float bx = texture2D(tWake, wuv + vec2(px, 0.0)).r, bz = texture2D(tWake, wuv + vec2(0.0, px)).r;
      wakeSlope = vec2(bx - a.r, bz - a.r)/(uWakeRect.z*px)*k;
      // small boats keep a clear white wake: foam shrinks with the boat far less than the calming does
      float foamK = clamp(pow(uWakeK, 0.4)*0.95, 0.0, 1.0);
      wakeFoam = a.g*k*foamK;
      calm = clamp(a.b*k*uWakeK, 0.0, 0.7);
      slope *= 1.0 - calm*0.4;
    }
  }
  slope += shoreSlope*0.6 + wakeSlope*0.2;
  // rain: little rings near the camera
  if (uRain > 0.01 && dist < 45.0){
    vec2 g = p*1.6, c = floor(g), f = fract(g) - 0.5;
    float h = wHash(c), ph = fract(uTime*1.3 + h*7.0);
    vec2 o = vec2(wHash(c + 3.1), wHash(c + 5.7)) - 0.5;
    float r = length(f - o*0.5), ring = sin((r - ph*0.4)*50.0)*exp(-pow((r - ph*0.4)*9.0, 2.0))*(1.0 - ph);
    slope += normalize(f - o*0.5 + 1e-4)*ring*0.5*uRain*(1.0 - dist/45.0);
  }
  float farK = smoothstep(300.0, 4000.0, dist);
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  N = normalize(mix(N, vec3(0.0, 1.0, 0.0), farK*0.8));
  vec3 L = uSunDir;
  vec3 light = toonLight(uAmbient*0.75 + uSunColor*max(L.y, 0.0)*0.32)*0.88;

  // ---- colour by depth: see-through sand at the edge -> pale aqua -> turquoise -> deep blue,
  // a smooth painted gradient with a slow wobble (no hard rings)
  // (the wobble is at most 0.75 m: deeper than 20.8 m every step below is already full deep blue)
  float wob = 0.0;
  if (depth < 20.8) wob = (wNoise(p*0.05 + t*0.02) - 0.5)*1.2 + (wNoise(p*0.2) - 0.5)*0.3;
  float dz = max(depth + wob, 0.0);
  vec3 col = mix(mix(uTSand, uTShallow, 0.55), uTShallow, smoothstep(0.0, 1.6, dz));
  col = mix(col, uTMid, smoothstep(1.0, 6.0, dz));
  col = mix(col, uTDeep, smoothstep(5.0, 20.0, dz));
  col = mix(col, uTFar, smoothstep(250.0, 2500.0, dist));

  // ---- the light net: thin bright wobbly lines over the shallows, fading out as it deepens
  // (in drifting patches, strong in some places and gone in others, never one even tiling)
  float netK = (1.0 - smoothstep(4.0, 16.0, depth))*smoothstep(-0.5, 1.0, sd);
  if (netK > 0.0) netK *= smoothstep(0.2, 0.65, wNoise(p*0.025 + vec2(t*0.01, 0.0))*0.7 + wNoise(p*0.09)*0.3)*0.85;
  if (netK > 0.0) col = mix(col, mix(col, vec3(0.92, 1.0, 0.98), 0.55), lightNet(p, 2.6, t, 0.075)*netK);
  // out at sea: big soft rounded light patches drifting over the water (never flat, never a grid)
  float seaK = smoothstep(6.0, 18.0, depth);
  if (seaK*(1.0 - farK) > 0.0){   // (no effect in the shallows: skip the lookup there)
    vec4 big = netAt(patternP + vec2(t*0.6, t*0.25), 34.0, t*0.4);
    float patchK = smoothstep(0.75, 0.25, big.a);   // round soft blobs (cell middles), no cell edges
    col *= mix(1.0, mix(mix(0.93, 0.88, rangeLOD), mix(1.1, 1.16, rangeLOD), patchK), seaK*(1.0 - farK));
  }
  // the light net out at sea: the shallows' bright wobbly lines made big and soft, in drifting
  // patches over the deep water (fades by itself where the lines get too small on screen)
  float seaNetK = seaK*(1.0 - smoothstep(90.0, 220.0, dist))*uSeaNet;
  if (seaNetK > 0.0) seaNetK *= smoothstep(0.38, 0.68, wNoise(p*0.011 + vec2(0.0, t*0.008)));
  if (seaNetK > 0.01) col = mix(col, mix(col, vec3(0.85, 1.0, 1.0), 0.3), lightNet(p + vec2(t*0.35, 0.0), 3.6, t*0.6, 0.06)*min(seaNetK, 1.0));
  // seen from high up: big painted shapes that stay when the small detail has faded.
  // Two-tone patches with soft painted edges (lighter / deeper blue, drifting slowly) ...
  if (seaK*uBigShapes > 0.0){   // (no effect in the shallows: skip the noise there)
    float bigN = wNoise(p*0.0045 + vec2(t*0.004, -t*0.003))*0.6 + wNoise(p*0.014 + 5.0)*0.4;
    bigN = mix(bigN, fieldN, variationK);
    float bwN = 0.04 + fwidth(bigN);
    float bigT = smoothstep(0.42 - bwN, 0.42 + bwN, bigN) + smoothstep(0.62 - bwN, 0.62 + bwN, bigN);
    col *= mix(1.0, mix(0.9, 1.1, bigT*0.5), seaK*(1.0 - farK*0.6)*uBigShapes);
  }
  // wave colour bands: the swell drawn in clear blues, dark in the dips, light turquoise on the
  // tops, so the big waves read as they roll (height measured against this wind's usual waves)
  float hb = surfaceHeight/(0.3 + uWind*0.06);
  float bw = 0.1 + fwidth(hb);
  float lowB = 1.0 - smoothstep(-0.4 - bw, -0.4 + bw, hb), topB = smoothstep(0.45 - bw, 0.45 + bw, hb);
  // Distant height colours stay subtle: preserve readable wave faces without painted stripes.
  float bandK = seaK*(1.0 - farK)*uBands*(1.0 - variationK*0.4)*(1.0 - rangeLOD*0.3);
  col = mix(col, uTDeep*0.8, clamp(lowB*0.4*bandK, 0.0, 1.0));
  col = mix(col, mix(col, uTCrest, 0.6), clamp(topB*0.55*bandK*(1.0 - far*0.5), 0.0, 1.0));

  // ---- painted wave light: faces toward the sun lighter, troughs darker, crests turquoise
  // (gentler far away so the wave tiles do not show)
  vec2 lxz = normalize(L.xz + vec2(1e-3));
  float lit = dot(N.xz, lxz)*2.6 + surfaceHeight*0.18*(1.0 - variationK*0.65);
  float soft = mix(0.04, 0.35, uSoft) + fwidth(lit);
  float tone = smoothstep(-0.25 - soft, -0.25 + soft, lit)*0.5 + smoothstep(0.3 - soft, 0.3 + soft, lit)*0.5;
  col *= mix(mix(0.7, mix(0.86, 0.9, rangeLOD), far), mix(1.16, mix(1.06, 1.1, rangeLOD), far), tone);
  float crest = smoothstep(0.35, 1.6, surfaceHeight*shallow)*(1.0 - farK);
  col = mix(col, uTCrest, crest*0.5*(1.0 - variationK*0.4)*(1.0 - rangeLOD*0.4));
  col *= light;

  // Thin flooded sand transmits the seabed colour. Use the displaced fragment's
  // actual water depth, not the coarse vertex depth or an opaque cyan wash.
  if (depth < 5.0 && sd < 35.0){
    float film = max(waterFilm, 0.0);
    vec3 bed = uTSand*0.86*toonLight(uAmbient*0.8 + uSunColor*0.3);
    vec3 transmission = exp(-vec3(0.85, 0.20, 0.12)*film);
    vec3 throughWater = mix(uTShallow*light, bed, transmission);
    float clearK = (1.0 - smoothstep(1.0, 5.0, depth))*(1.0 - smoothstep(1.8, 4.0, film))*(1.0 - rangeLOD*0.65);
    col = mix(col, throughWater, clearK);
  }

  // ---- sky at grazing angles: a soft pale band toward the horizon, kept in the toon colours
  float NdV = max(dot(N, V), 0.0);
  float F = pow(1.0 - NdV, 4.0);
  if (F > 0.25){   // (below 0.25 it adds nothing: skip the sky colour)
    vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02;
    vec3 skyC = mix(skyColor(normalize(R)), uTFar*light, 0.35);
    col = mix(col, skyC*1.05, smoothstep(0.25, 0.75, F)*0.45);
  }

  // Realistic dielectric sky reflection and GGX sun response on the same moving
  // ripple normals. Foam is drawn afterward, so only the exposed water shines.
  float sheenZone = smoothstep(-0.2, 0.6, depth)*(1.0 - smoothstep(8.0, 22.0, depth));
  if (uShallowSheen > 0.001 && sheenZone > 0.001){
    float rippleNear = 1.0 - smoothstep(130.0, 520.0, dist);
    vec2 sheenSlope = (s0.xy + s1.xy + s2.xy*rippleNear)*max(shallow, 0.35)
                    + shoreSlope*0.85 + wakeSlope*0.2;
    vec3 sheenN = normalize(vec3(-sheenSlope.x, 1.0, -sheenSlope.y));
    float sheenF = 0.02 + 0.98*pow(1.0 - max(dot(sheenN, V), 0.0), 5.0);
    vec3 sheenR = reflect(-V, sheenN); sheenR.y = abs(sheenR.y) + 0.01;
    vec3 sheenSky = skyColor(normalize(sheenR));
    sheenSky = mix(sheenSky, uCloudDark, uCloudCover*0.4*smoothstep(0.0, 0.25, sheenR.y));
    float sheenK = clamp(uShallowSheen, 0.0, 1.0)*sheenZone*(1.0 - rangeLOD*0.8);
    col = mix(col, sheenSky, sheenK*sheenF);
    float rough = 0.12 + uRain*0.12;
    float a2 = rough*rough, nh = max(dot(sheenN, normalize(L + V)), 0.0);
    float dd = nh*nh*(a2 - 1.0) + 1.0;
    float sunSheen = min(a2/(3.14159*dd*dd), 22.0)*sheenF*max(dot(sheenN, L), 0.0);
    col += uSunColor*sunSheen*sheenK*2.0*uSunSize*(1.0 - uCloudCover*0.7);
  }

  // ---- foam: lace (bright lines with round holes) that closes up to solid white where it is
  // thick. Whitecaps torn along the wind, surf and wake as lace, a pale rim round all of it
  vec2 wq = vec2(dot(p, uWindDir), dot(p, vec2(-uWindDir.y, uWindDir.x)));
  float capA = 0.0;   // (streak is 0..1: below 0.45/1.3 the caps stay 0, skip the noise)
  if (whitecap*1.31 > 0.45){
    float streak = wNoise(vec2(wq.x*0.06, wq.y*0.3) + vec2(t*0.03, 0.0));
    capA = smoothstep(0.45, 1.1, whitecap*(0.4 + 0.9*streak));
  }
  // Irregular busy areas separated by quieter water, rather than an even carpet of flecks.
  float foamRegion = mix(1.0, 0.06 + 0.94*smoothstep(0.28, 0.68, fieldN), variationK);
  capA *= foamRegion;
  // Preserve the incoming crest/trail contrast: linear foam amounts made Sunny surf read
  // as tiny flecks from above. Keep the maximum below solid-fill lace.
  float shoreA = smoothstep(0.025, 0.55, shoreFoam)*mix(0.18, 0.70, shorePulse);
  float wakeA = smoothstep(0.04, 0.8, wakeFoam)*0.5;   // always lace with holes, never a solid flat patch
  // only a faint paler tint right under the foam (no wide light-blue carpet round it)
  col = mix(col, mix(uTShallow, uTMid, 0.5)*light, smoothstep(0.02, 0.3, wakeFoam)*0.2);
  float amt = max(capA, wakeA);
  // open sea foam: lacy caps on the wave tops and thin drifting lace patches (more with wind)
  float windK = smoothstep(4.0, 16.0, uWind);
  // far away the whole pattern must visibly travel: drift speeds up with distance (about 3x at 600 m)
  float farMove = smoothstep(150.0, 600.0, dist);
  // foam is kept at distance (stronger and coarser the higher/further you look) so the high view is not bare blue
  float seaFoamK = seaK*(1.0 - smoothstep(1200.0, 3000.0, dist))*(1.0 - shipNear)*(1.0 + 1.1*smoothstep(250.0, 700.0, dist));
  float topCap = 0.0, capH = smoothstep(0.55, 1.1, hb);   // (only on wave tops at sea: skip the noise elsewhere)
  if (capH*seaFoamK*uCaps > 0.0) topCap = capH*smoothstep(0.4, 0.7, wNoise(vec2(wq.x*0.08, wq.y*0.2) + t*0.05*(1.0 + 2.0*farMove)))*(0.35 + 0.4*windK)*uCaps*foamRegion;   // high up: busy and quiet areas, not every crest alike
  vec2 drift = patternP*0.035 + vec2(t*0.025, -t*0.017)*(1.0 + 2.0*farMove);
  float patchA = 0.0;   // (only used with seaK: none in the shallows)
  if (seaK > 0.0){
    float pn = wNoise(drift)*0.7 + wNoise(drift*1.93 + vec2(17.2, 9.4))*0.3;
    patchA = smoothstep(0.64 - windK*0.12, 0.86, pn)*0.32*uPatches*foamRegion;
  }
  amt = max(amt, max(topCap, patchA)*seaFoamK);
  // far away the lace gets too small to draw: the patches turn into soft pale drifts instead
  float farPatch = patchA*seaK*smoothstep(260.0, 520.0, dist)*(1.0 - smoothstep(1800.0, 3500.0, dist))*(1.0 - rangeLOD*0.85);
  // Bigger readable lace groups at altitude; shore/wake retain their original fine pattern.
  float foamVariation = variationK*(1.0 - smoothstep(0.01, 0.25, max(shoreA, wakeA)));
  float foam = 0.0, rim = 0.0;
  if (foamVariation < 0.999){
    // foam and rim read the same lace picture: work it out once
    float rimAmt = amt*1.35 + 0.06*step(0.02, amt);
    if (max(amt, rimAmt) >= 0.02){
      vec4 laceN = netAt(p, 1.6, t*0.5);
      float laceFine = foamFine(p, laceN);
      foam = foamLaceAt(laceN, laceFine, amt);
      rim = max(foamLaceAt(laceN, laceFine, rimAmt) - foam, 0.0);
    }
  }
  if (foamVariation > 0.001 && amt > 0.02){
    // One coarse net sample replaces the fine distant lace: stable world scale, no zoom-swimming.
    // flecks slide along the wind and the lace wobbles faster, so the far foam is seen to move
    vec2 fleckP = patternP + uWindDir*t*(1.2 + 2.6*farMove);
    vec4 distantNet = netAt(fleckP, mix(5.2, 11.0, smoothstep(300.0, 1000.0, dist)), t*mix(0.5, 1.6, farMove));
    float breathe = 1.0 - farMove*0.45*(0.5 + 0.5*sin(t*0.9 + wNoise(patternP*0.02)*12.0));   // patches swell and fade
    float broadFoam = (1.0 - aaStep(clamp(amt*breathe, 0.0, 1.0)*0.62 + 0.02, distantNet.r))*smoothstep(0.02, 0.12, amt);
    float broadRim = max((1.0 - aaStep(clamp(amt*1.35 + 0.06, 0.0, 1.0)*0.62 + 0.02, distantNet.r)) - broadFoam, 0.0);
    foam = mix(foam, broadFoam, foamVariation); rim = mix(rim, broadRim, foamVariation);
  }

  // Shore lace has larger holes than whitecaps/wake, so successive moving surf bands
  // remain readable from above and at low angles. Only the existing shore-wave source
  // drives it; no new static ring, inland fill, or change to physical wave motion.
  if (shoreA > 0.02){
    vec4 surfNet = netAt(p + shoreDir*t*1.4, 3.4, t*0.5);
    float surfLace = (1.0 - aaStep(shoreA*0.62 + 0.02, surfNet.r))*smoothstep(0.02, 0.12, shoreA);
    foam = max(foam, surfLace);
  }

  amt = max(amt, shoreA);

  // Foam and its rim drain to zero across the last centimetres of the film.
  // The moving ground wash supplies the run-up front, so there is no permanent
  // white ring or lacy patch chopped by the water/ground intersection.
  float contactFade = smoothstep(0.0, 0.16, waterFilm)*smoothstep(0.0, 2.0, sd);
  foam *= contactFade; rim *= contactFade;
  float edge = 0.0;

  vec3 foamCol = vec3(0.97, 1.0, 1.0)*uFoamTint*(uAmbient*0.6 + uSunColor*max(L.y, 0.0)*0.35 + 0.08);
  col = mix(col, mix(col, foamCol, 0.4), rim);
  col = mix(col, mix(foamCol, uTCrest*light*1.25, 0.45), farPatch*0.6);
  // thin lace in the surf reads pale turquoise, thick foam pure white
  col = mix(col, mix(mix(col, foamCol, 0.75), foamCol, smoothstep(0.35, 0.8, amt + edge)), foam);

  // ---- sparkles: little four-point stars that twinkle where the sun catches the waves. One
  // possible star per cell (cells grow with distance, so the count on screen stays about even):
  // a few clear glints instead of a cloud of single-pixel specks
  vec3 Ns = normalize(vec3(-(slope.x + s2.x*near*0.5), 1.0, -(slope.y + s2.y*near*0.5)));
  float glint = pow(max(dot(Ns, normalize(L + V)), 0.0), 350.0);
  float okSp = (1.0 - foam)*(1.0 - rim)*(1.0 - shipNear)*(1.0 - calm)*smoothstep(5.0, 12.0, depth)*step(0.0, L.y);
  if (glint*okSp > 0.02){
    float cs = 1.4*max(1.0, dist/35.0);
    vec2 g = p/cs, c = floor(g);
    float h = wHash(c + 0.37);
    vec2 d = (g - c - 0.5 - (vec2(wHash(c + 1.9), wHash(c + 4.3)) - 0.5)*0.5)*cs;   // metres from the star
    float px = max(fwidth(p.x), fwidth(p.y));
    float r = max(0.26*cs*(0.6 + 0.8*h), px*5.0);
    float star = max(1.0 - smoothstep(0.0, r, abs(d.x) + abs(d.y)*7.0), 1.0 - smoothstep(0.0, r, abs(d.y) + abs(d.x)*7.0));
    star = max(star, 1.0 - smoothstep(0.0, r*0.35, length(d)));
    float tw = sin(fract(t*0.9 + h*17.0)*3.14159);
    float sp = star*step(h, 0.6)*tw*smoothstep(0.02, 0.25, glint*okSp);
    col += uSunColor*sp*0.7*uSunSize*(1.0 - smoothstep(250.0, 900.0, dist));
  }

  // haze: far sea melts into the sky's horizon colour
  float fogK = 1.0 - exp(-dist/uFog);
  col = mix(col, skyColor(normalize(vec3(-V.x, 0.02, -V.z))), fogK);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createToonWaterMaterial(waterUniforms) {
  const uniforms = Object.assign({}, waterUniforms, {
    uTShallow: { value: new THREE.Color() }, uTMid: { value: new THREE.Color() }, uTDeep: { value: new THREE.Color() },
    uTFar: { value: new THREE.Color() }, uTCrest: { value: new THREE.Color() }, uTSand: { value: new THREE.Color('#f3dfa6') },
    uSoft: { value: 0.5 }, uWind: { value: 9 }, uShallowSheen: { value: 0.35 },
    tNet: { value: createNetTexture() },
    tHullMask: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) }, uHullMaskRect: { value: new THREE.Vector4() }, uHullMaskX: { value: new THREE.Vector2() }, uHullMaskReady: { value: 0 },
    uContactBeam: { value: 0 }, uWakeK: { value: 1 }, uHullB: { value: Array.from({ length: 32 }, () => new THREE.Vector2(-2, -2)) }, uBands: { value: 1 }, uCaps: { value: 1 }, uPatches: { value: 1 }, uSeaNet: { value: 1 }, uBigShapes: { value: 1 }, uFarVariation: { value: 1 }, uFoamTint: { value: new THREE.Color(1, 1, 1) },
  });
  return new THREE.ShaderMaterial({ defines: { SAFE_HASH: '' }, uniforms, vertexShader: CONTACT_VERT, fragmentShader: FRAG });   // phone-safe noise
}




