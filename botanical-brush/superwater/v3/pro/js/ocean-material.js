// Water material: one pass, solid (no see-through), no extra scene renders. Reflections come from
// the analytic sky (same function as the sky dome), so this costs one draw of the sea mesh.
import * as THREE from 'three';
import { SKY_GLSL } from './sky.js';
import { NOISE_GLSL, TERRAIN_GLSL, SHORE_GLSL, FOAM_GLSL } from './water-glsl.js';
import { marbleFoamData } from './foam-texture.js';

export const VERT = /* glsl */`
uniform sampler2D tDisp0, tDisp1, tDisp2, tWake;
uniform vec3 uL, uFade; uniform vec4 uWakeRect; uniform float uTime, uEdgeCut;
${NOISE_GLSL}
${TERRAIN_GLSL}
${SHORE_GLSL}
varying vec3 vWorld; varying vec2 vRest; varying float vHeight, vSurf; varying vec4 vTer;
void main(){
  vec3 w = (modelMatrix*vec4(position, 1.0)).xyz;
  vec2 p = w.xz;
  float dist = length(p - cameraPosition.xz);
  vec2 ter = terrainAt(p);
  float shallow = mix(0.15, 1.0, smoothstep(0.5, 14.0, -ter.x));
  // the three wave fields; the small ones stop moving the mesh far away (cells too big to carry them)
  vec3 d = textureLod(tDisp0, p/uL.x, 0.0).xyz*(1.0 - smoothstep(uFade.x*0.6, uFade.x, dist))
         + textureLod(tDisp1, p/uL.y, 0.0).xyz*(1.0 - smoothstep(uFade.y*0.6, uFade.y, dist))
         + textureLod(tDisp2, p/uL.z, 0.0).xyz*(1.0 - smoothstep(uFade.z*0.6, uFade.z, dist));
  d *= shallow;
  float wake = 0.0;
  if (uWakeRect.w > 0.5){
    vec2 wuv = (p - uWakeRect.xy)/uWakeRect.z + 0.5;
    vec2 e = smoothstep(0.0, 0.04, wuv)*smoothstep(1.0, 0.96, wuv);
    if (e.x*e.y > 0.0) wake = textureLod(tWake, wuv, 0.0).r*e.x*e.y;
  }
  vec2 sh = shoreWave(p, ter, uTime);
  w.x += d.x; w.z += d.z;
  // uEdgeCut = 1 (Pro): the sea's edge on the beach is cut per pixel (fragment shader), so the mesh
  // is not pushed down at all (far away its cells are ~15 m wide, and a pushed-down cell cut the
  // beach along its straight sides). 0 (Toon page): old mesh-only edge
  vSurf = d.y + sh.x + wake;
  w.y = vSurf - (uEdgeCut > 0.5 ? 0.0 : smoothstep(0.3, 1.2, ter.x)*3.0);
  vWorld = w; vRest = p; vHeight = d.y; vTer = vec4(ter, sh);
  gl_Position = projectionMatrix*viewMatrix*vec4(w, 1.0);
}`;

const FRAG = /* glsl */`
uniform sampler2D tSlope0, tSlope1, tSlope2, tWake, tDisp0, tDisp1;
uniform vec3 uL, uFade, uDeep, uScatter, uShallow, uSand, uAmbient;
uniform sampler2D tPlaneHull; uniform vec4 uPlaneHullBounds; uniform mat4 uPlaneInv; uniform float uPlaneHullReady,uPlaneImpact;
uniform sampler2D tHullMask; uniform vec4 uHullMaskBounds; uniform float uHullMaskReady;
uniform vec4 uWakeRect, uShipHull; uniform mat4 uShipInv; uniform vec2 uHullW[32]; uniform float uShipSpeed;
// small boats (scale-boats.js): A = centre x, z + direction along the hull; B = half length, half width,
// foam 0..1, speed (m/s; negative = the bow is at the -along end)
// C = hull bottom height at the centre, its slope along and across (pitch, roll)
uniform vec4 uBoatA[4], uBoatB[4], uBoatC[4]; uniform float uBoatN;
uniform float uTime, uFoamAmount, uFog, uRain, uDebug, uFlat, uClarity; uniform vec2 uWindDir;
// editor fine-tuning (editor.js); defaults = the original built-in numbers
uniform float uReflect, uGlint, uRough, uRipple, uCrestLight, uFaceLight, uReef, uHullFoam; uniform vec3 uReefCol, uWetSand, uFoamCol;
${SKY_GLSL}
${NOISE_GLSL}
${TERRAIN_GLSL}
${SHORE_GLSL}
${FOAM_GLSL}
varying vec3 vWorld; varying vec2 vRest; varying float vHeight, vSurf; varying vec4 vTer;
void main(){
  vec2 terP = terrainAt(vWorld.xz);
  // no water inside the ship's hull: measured outline (ship.js hullProfile), 32 slices from
  // uShipHull.x (stern) to .y (bow); x = hole half-width, y = real hull side at the waterline.
  // Around the hull: white water where the sea slaps against the planks (more at the bow, with speed)
  float hullFoam = 0.0;
  if (uShipHull.w > 0.5){
    vec3 lp = (uShipInv*vec4(vWorld, 1.0)).xyz;
    float f = (lp.z - uShipHull.x)/(uShipHull.y - uShipHull.x)*31.0;
      // Discard only inside the mesh's measured vertical interval at this exact X/Z.
      // The shallow stern has its own floor; there is no rectangular hole under the keel.
      vec2 huv=(lp.xz-uHullMaskBounds.xy)/uHullMaskBounds.zw;
      if(uHullMaskReady>0.5 && all(greaterThanEqual(huv,vec2(0.0))) && all(lessThanEqual(huv,vec2(1.0)))) {
        vec3 hull=texture2D(tHullMask,huv).rgb;
        if(hull.b>0.5 && lp.y>hull.r+0.01 && lp.y<hull.g) discard;
      }
    if (lp.y < uShipHull.z && lp.y > -2.0 && f > -8.0 && f < 39.0){
      float fc = clamp(f, 0.0, 30.999); int i = int(fc);
      vec2 w = mix(uHullW[i], uHullW[i + 1], fract(fc));
      float along = max(max(uShipHull.x - lp.z, lp.z - uShipHull.y), 0.0);   // past the stem / stern post
      float gap = length(vec2(max(abs(lp.x) - w.y, 0.0), along));
      float bowK = smoothstep(0.5, 1.0, f/31.0), go = min(uShipSpeed/6.0, 1.3);
      hullFoam = uHullFoam*exp(-gap/(0.3 + 0.6*bowK*go))*(0.35 + 0.3*go + 0.25*bowK*go)
               *(0.7 + 0.6*wNoise(vec2(lp.z*0.6 + uTime*0.8*go, uTime*0.7)));
    }
  }
  if(uPlaneHullReady>0.5) {
    vec3 lp=(uPlaneInv*vec4(vWorld,1.0)).xyz;
    vec2 uv=(lp.xz-uPlaneHullBounds.xy)/uPlaneHullBounds.zw;
    if(all(greaterThanEqual(uv,vec2(0.0))) && all(lessThanEqual(uv,vec2(1.0)))) {
      vec4 hull=texture2D(tPlaneHull,uv);
      if(hull.b>0.5 && lp.y>hull.r+0.01 && lp.y<hull.g) discard;
      float contact=(1.0-smoothstep(0.10,0.55,max(hull.a,0.0)))*(1.0-smoothstep(0.2,0.75,abs(lp.y)));
      hullFoam=max(hullFoam,contact*(0.32+0.45*uPlaneImpact)*(0.55+0.45*wNoise(lp.xz*4.0+uTime*0.8)));
    }
  }
  // small boats: no sea inside the hull (oval outline), and white water round it where the waves
  // slap against it (B.z goes up when a wave hits hard, set by scale-boats.js)
  int nb = uTime < -1e9 ? 0 : int(uBoatN + 0.5);
  for (int i = 0; i < 4; i++){
    if (i >= nb) break;
    vec4 A = uBoatA[i], B = uBoatB[i];
    vec2 d = vWorld.xz - A.xy;
    vec2 l = vec2(dot(d, A.zw), dot(d, vec2(-A.w, A.z)))/B.xy;
    float r = length(l);
    float go = min(abs(B.w)/6.0, 1.3), fb = B.w < 0.0 ? -l.x : l.x;   // fb: + toward the bow
    float behind = (-fb - 1.0)*B.x;                  // metres behind the stern
    if (r > 2.5 && (go < 0.05 || behind < 0.0 || behind > 30.0 || abs(l.y)*B.y > 1.5*B.y + 0.25*behind)) continue;
    // (only where the sea stands higher than the hull's bottom: a boat lifted clear keeps its water)
    vec3 C = uBoatC[i].xyz;
    if (r < 0.88 && vWorld.y > C.x + C.y*l.x*B.x + C.z*l.y*B.y + 0.12) discard;
    float gap = max(r - 0.95, 0.0)*B.y;            // metres out from the hull side (roughly)
    float slap = B.z*exp(-gap/(0.35 + 0.5*B.z))*(0.55 + 0.7*wNoise(vec2(atan(l.y, l.x)*3.0 + uTime*0.6, uTime*0.9 + float(i)*7.0)));
    // under way: the bow pushes up more white water, and a short churned trail is left behind
    slap *= 1.0 + go*1.2*smoothstep(-0.2, 0.9, fb);
    float trail = go*0.75*exp(-max(behind, 0.0)/(4.0 + 3.0*B.x))*smoothstep(-0.5, 0.5, behind)
                * exp(-pow(l.y*B.y/(0.7*B.y + 0.12*max(behind, 0.0)), 2.0))*(0.55 + 0.7*wNoise(vWorld.xz*0.9 + uTime*0.3));
    hullFoam = max(hullFoam, max(slap, trail));
  }
  vec3 V = cameraPosition - vWorld; float dist = length(V); V /= dist;
  vec2 p = vRest;
  float depth = -terP.x;
  float shallow = mix(0.15, 1.0, smoothstep(0.5, 14.0, depth));
  vec4 s0 = texture2D(tSlope0, p/uL.x), s1 = texture2D(tSlope1, p/uL.y), s2 = texture2D(tSlope2, p/uL.z);
  // small ripples: their picture is read anyway, so the shading keeps them at least as far as High
  // does on every quality level (only the mesh movement fades sooner on Low/Medium)
  float fz = max(uFade.z, 260.0);
  float near2 = 1.0 - smoothstep(fz*0.5, fz*2.0, dist);
  vec2 slope = (s0.xy + s1.xy + s2.xy*near2)*shallow;
  // from high up the 250 m and 47 m wave tiles show as a grid: far away, blend in a second turned and
  // stretched copy of each (picked by slow random patches) and let the roughness wander in patches.
  // Close up nothing changes, so the shading still matches the moving mesh.
  // Break the periodic 250/47 m pictures only in distant, deep-water shading.
  // The near normal field and the actual FFT vertex displacement are unchanged.
  float far = smoothstep(120.0, 400.0, dist)*smoothstep(12.0, 30.0, depth);
  vec2 warp = (vec2(wNoise(p*0.0027 + vec2(5.3, 17.1)), wNoise(p*0.0021 + vec2(91.7, 2.6))) - 0.5)*190.0;
  vec2 qa = p + warp;
  vec2 qb = mat2(0.97, 0.24, -0.24, 0.97)*p*0.87 + vec2(37.0, 91.0) + warp.yx*0.73;
  vec4 fa0 = texture2D(tSlope0, qa/uL.x), fa1 = texture2D(tSlope1, (p + warp*0.47)/uL.y);
  vec4 fb0 = texture2D(tSlope0, qb/uL.x), fb1 = texture2D(tSlope1, qb/uL.y + 0.31);
  float m0 = 0.25 + 0.5*wNoise(p*0.0031 + vec2(3.0, 7.0)), m1 = 0.25 + 0.5*wNoise(p*0.0083 + vec2(9.0, 21.0));
  float k0 = inversesqrt((1.0 - m0)*(1.0 - m0) + m0*m0), k1 = inversesqrt((1.0 - m1)*(1.0 - m1) + m1*m1);
  float patches = 0.75 + 0.3*wNoise(p*0.0016 + vec2(uTime*0.004, 5.0)) + 0.2*wNoise(p*0.0047 - 2.0);
  vec2 slopeFar = (mix(fa0.xy, fb0.xy, m0)*k0 + mix(fa1.xy, fb1.xy, m1)*k1 + s2.xy*near2)*shallow*patches;
  slope = mix(slope, slopeFar, far)*uRipple;
  float whitecapNear = max(max(s0.a, s1.a*0.9), s2.a*0.6*near2);
  float whitecapFar = max(max(mix(fa0.a,fb0.a,m0),mix(fa1.a,fb1.a,m1)*0.9),s2.a*0.6*near2);
  float whitecap = mix(whitecapNear, whitecapFar, far)*shallow;

  // shore waves: height at 3 points for the slope (one loop, so the function is compiled once)
  // (and the same 3 points give seaDir = which way the open sea is, for combing the foam)
  float shoreFoam = 0.0, shoreH = 0.0; vec2 shoreSlope = vec2(0.0), seaDir = vec2(0.0);
  if (vTer.y < 95.0 && vTer.y > -1.0 && uShoreAmp > 0.0){
    float e = 0.7, h0 = 0.0, hx = 0.0, hz = 0.0, d0 = 0.0, dx = 0.0, dz = 0.0;
    int n = uTime < -1e9 ? 0 : 3;
    for (int i = 0; i < n; i++){
      vec2 q = p + (i == 1 ? vec2(e, 0.0) : i == 2 ? vec2(0.0, e) : vec2(0.0));
      vec2 tq = terrainAt(q);
      vec2 sw = shoreWave(q, tq, uTime);
      if (i == 0){ h0 = sw.x; shoreFoam = sw.y; d0 = tq.y; } else if (i == 1){ hx = sw.x; dx = tq.y; } else { hz = sw.x; dz = tq.y; }
    }
    shoreSlope = vec2(hx - h0, hz - h0)/e;
    vec2 g = vec2(dx - d0, dz - d0);
    seaDir = g/max(length(g), 1e-4);
    shoreH = h0;
  }
  // the beach: dry where the (smooth) ground is above the water here, so the edge is a clean curve.
  // The shore wave height is this pixel's own (h0), not the one spread over the mesh cell (vTer.z)
  float film = vSurf - vTer.z + shoreH - terP.x;
  if (film < 0.0 && terP.y < 30.0) discard;
  // ship wake: height (r), foam (g), how much it smooths the ripples (b)
  float wakeFoam = 0.0, wakeChurn = 0.0; vec2 wakeSlope = vec2(0.0);
  if (uWakeRect.w > 0.5){
    vec2 wuv = (p - uWakeRect.xy)/uWakeRect.z + 0.5;
    vec2 e = smoothstep(0.0, 0.04, wuv)*smoothstep(1.0, 0.96, wuv);
    float k = e.x*e.y;
    if (k > 0.0){
      float px = 1.0/512.0;
      vec4 a = texture2D(tWake, wuv);
      float bx = texture2D(tWake, wuv + vec2(px, 0.0)).r, bz = texture2D(tWake, wuv + vec2(0.0, px)).r;
      wakeSlope = vec2(bx - a.r, bz - a.r)/(uWakeRect.z*px)*k;
      wakeFoam = a.g*k; wakeChurn = clamp(a.b*k, 0.0, 1.0);
      slope *= 1.0 - min(wakeChurn*0.25, 0.25);
    }
  }
  slope += shoreSlope + wakeSlope;
  // rain: little rings near the camera
  if (uRain > 0.01 && dist < 45.0){
    vec2 g = p*1.6, c = floor(g), f = fract(g) - 0.5;
    float h = wHash(c), ph = fract(uTime*1.3 + h*7.0);
    vec2 o = vec2(wHash(c + 3.1), wHash(c + 5.7)) - 0.5;
    float r = length(f - o*0.5), ring = sin((r - ph*0.4)*50.0)*exp(-pow((r - ph*0.4)*9.0, 2.0))*(1.0 - ph);
    slope += normalize(f - o*0.5 + 1e-4)*ring*0.5*uRain*(1.0 - dist/45.0);
  }
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  N = normalize(mix(N, vec3(0.0, 1.0, 0.0), smoothstep(uFlat, uFlat*11.0, dist)*0.7));

  vec3 L = uSunDir, H = normalize(L + V);
  float NdV = max(dot(N, V), 0.0), NdL = max(dot(N, L), 0.0);
  // Millimetres of wash over sand must not become an opaque blue sky mirror.
  // Fade optical depth at the water/terrain intersection AND the shallow ground.
  // Shore-wave interpolation can exaggerate film thickness at a steep rock edge.
  float filmOptics = smoothstep(0.015, 0.45, max(film, 0.0))*smoothstep(0.02, 0.8, max(depth, 0.0));
  float F = min((0.02 + 0.98*pow(1.0 - NdV, 5.0))*uReflect, 1.0)*filmOptics;
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.01;
  vec3 refl = skyColor(normalize(R));
  refl = mix(refl, uCloudDark, uCloudCover*0.4*smoothstep(0.0, 0.25, R.y));
  float rough = uRough + 0.2*smoothstep(40.0, 3000.0, dist) + uRain*0.12;
  float a2 = rough*rough, NdH = max(dot(N, H), 0.0), dd = NdH*NdH*(a2 - 1.0) + 1.0;
  vec3 spec = uGlint*uSunColor*min(a2/(3.14159*dd*dd), 22.0)*F*NdL*uSunSize*(1.0 - uCloudCover*0.7);

  // the water itself: deep colour lit by the sky, plus sunlight through the thin wave tops
  vec3 light = uAmbient + uSunColor*max(L.y, 0.0)*0.35;
  vec3 body = uDeep*light;
  // Distant crest tint must follow the same nonperiodic field as its normals;
  // keeping original vHeight here still painted the 250 m repeats as bright stripes.
  float farHeight = mix(texture2D(tDisp0,qa/uL.x).y,texture2D(tDisp0,qb/uL.x).y,m0)*k0
                  + mix(texture2D(tDisp1,(p+warp*0.47)/uL.y).y,texture2D(tDisp1,qb/uL.y+0.31).y,m1)*k1;
  float crest = clamp(mix(vHeight,farHeight,far)*0.3 + 0.25, 0.0, 1.6);
  float sss = pow(clamp(dot(V, -normalize(L + N*0.5)), 0.0, 1.0), 3.0);
  body += uCrestLight*uScatter*(uSunColor*(sss*0.7 + 0.1)*crest + uAmbient*0.18*crest);
  // shallow water near the island: the sand shows through, tinted by the water above it
  // (wet sand, lit like the beach's own wet sand, so the sea's edge melts into it; the water over
  // it is measured per pixel from the real surface, so the last few cm are almost clear)
  if (depth < 14.0){
    vec3 sand = uSand*uWetSand*(uAmbient*0.8 + uSunColor*max(L.y, 0.0)*0.8);
    // dark patches of reef and weed on the sand, not right at the beach
    // (noise turned and warped, so the patches don't line up in rows)
    vec2 rq = mat2(0.8, 0.6, -0.6, 0.8)*p + (vec2(wNoise(p*0.02), wNoise(p*0.02 + 7.0)) - 0.5)*30.0;
    float rn = wNoise(rq*0.045 + 11.0)*0.6 + wNoise(rq*0.13 - 4.0)*0.28 + wNoise(p*0.41)*0.12;
    float reef = min(uReef*smoothstep(0.56, 0.74, rn)*smoothstep(1.2, 3.5, depth), 1.0);
    sand *= mix(vec3(1.0), uReefCol, reef);
    // uClarity (preset): 1 = normal, 2 = see the sand twice as deep (clear tropical water)
    vec3 absorb = exp(-vec3(0.5, 0.13, 0.09)*max(min(depth, film*3.0), 0.0)*1.6/uClarity);
    vec3 shal = mix(uShallow*light*0.55, sand*vec3(0.9, 0.97, 0.98), absorb);
    body = mix(body, shal, exp(-max(depth, 0.0)*0.2/uClarity)*smoothstep(14.0, 8.0, depth));
  }
  // the steep shore-side face of a shore wave about to break is thin: sunlight comes through it
  // (lighter green). shoreSlope points uphill; on that face uphill = toward the open sea
  float face = smoothstep(0.06, 0.5, dot(shoreSlope, seaDir))*smoothstep(0.05, 0.5, vTer.z);
  body = mix(body, uScatter*light*1.3 + uShallow*light*0.25, face*uFaceLight*filmOptics);
  // churned water behind the ship is full of air: a little paler and greener
  body = mix(body, uScatter*light*1.3 + body*0.5, wakeChurn*0.12);
  vec3 col = mix(body, refl, F) + spec;

  // whitecaps are torn into streaks along the wind; shore foam is combed toward the open sea; the wake's and
  // the hull's white water use a finer bubble pattern (their shape already comes from wake.js / the hull)
  vec2 wq = vec2(dot(p, uWindDir), dot(p, vec2(-uWindDir.y, uWindDir.x)));
  float capAmt = clamp(whitecap*uFoamAmount, 0.0, 0.7);
  float shipAmt = clamp(wakeFoam + hullFoam, 0.0, 1.0);
  float foamAmt = max(max(capAmt, shoreFoam), shipAmt);
  float foam = max(max(foamPattern(vec2(wq.x*0.6, wq.y*1.7) + slope*0.6, capAmt), foamPatternStreak(p + slope*0.6, seaDir, clamp(shoreFoam, 0.0, 1.0))),
                   foamPattern(p*2.2 + slope*0.4, shipAmt));
  vec3 foamCol = uFoamCol*(uAmbient*0.9 + uSunColor*(NdL*0.6 + 0.15));
  col = mix(col, foamCol, foam);

  // haze: far sea melts into the horizon colour of the sky
  float fogK = 1.0 - exp(-dist/uFog);
  vec3 fogCol = skyColor(normalize(vec3(-V.x, 0.02, -V.z)));
  col = mix(col, fogCol, fogK);
  // debug views (?debug=1..5): normal, foam amount, reflection share, water body, whitecap source
  if (uDebug > 0.5){
    col = uDebug < 1.5 ? N*0.5 + 0.5 : uDebug < 2.5 ? vec3(foamAmt) : uDebug < 3.5 ? vec3(F) : uDebug < 4.5 ? body : uDebug < 5.5 ? vec3(whitecap, shoreFoam, wakeFoam)
        : vec3(0.0, 0.0, 0.3 + clamp(film, 0.0, 0.7));   // 6 = beach: sea blue (brighter = deeper film)
    gl_FragColor = vec4(col, 1.0); return;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createOceanMaterial({ terrainTex, mapSize, foamTex, wakeTex, sky }) {
  const uniforms = {
    ...sky,
    tDisp0: { value: null }, tDisp1: { value: null }, tDisp2: { value: null },
    tSlope0: { value: null }, tSlope1: { value: null }, tSlope2: { value: null },
    uL: { value: new THREE.Vector3() }, uFade: { value: new THREE.Vector3(5000, 900, 160) },
    uTime: { value: 0 }, uEdgeCut: { value: 1 }, uFlat: { value: 600 }, uClarity: { value: 1 },
    tTerrain: { value: terrainTex }, uMapSize: { value: mapSize },
    uShoreAmp: { value: 0.8 }, uShorePeriod: { value: 7 }, uShoreFoam: { value: 1 },
    tFoam: { value: foamTex },
    tWake: { value: wakeTex }, uWakeRect: { value: new THREE.Vector4(0, 0, 400, 0) },
    uShipInv: { value: new THREE.Matrix4() }, uShipHull: { value: new THREE.Vector4(-9, 7, 3, 0) },
    tPlaneHull: { value: terrainTex }, uPlaneHullBounds: { value: new THREE.Vector4() }, uPlaneInv: { value: new THREE.Matrix4() }, uPlaneHullReady: { value: 0 }, uPlaneImpact: { value: 0 },
    tHullMask: { value: terrainTex }, uHullMaskBounds: { value: new THREE.Vector4() }, uHullMaskReady: { value: 0 },
    uHullW: { value: Array.from({ length: 32 }, () => new THREE.Vector2()) }, uShipSpeed: { value: 0 },
    uBoatA: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uBoatB: { value: Array.from({ length: 4 }, () => new THREE.Vector4(1, 1, 0, 0)) },
    uBoatC: { value: Array.from({ length: 4 }, () => new THREE.Vector4(-99, 0, 0, 0)) }, uBoatN: { value: 0 },
    uDeep: { value: new THREE.Color() }, uScatter: { value: new THREE.Color() }, uShallow: { value: new THREE.Color() },
    uSand: { value: new THREE.Color('#d8bf8f') }, uAmbient: { value: new THREE.Color(0.5, 0.6, 0.7) },
    uFoamAmount: { value: 1 }, uFog: { value: 3000 }, uRain: { value: 0 },
    uWindDir: { value: new THREE.Vector2(Math.cos(Math.atan2(0.5, 0.86)), Math.sin(Math.atan2(0.5, 0.86))) },   // = fft-ocean windAngle
    uDebug: { value: +(new URLSearchParams(location.search).get('debug') || 0) },
    // editor fine-tuning (editor.js); defaults = the original built-in numbers. The beach material
    // (ground-material.js) shares uWetSand + uFoamCol and reads its own ones from here too.
    uReflect: { value: 1 }, uGlint: { value: 1 }, uRough: { value: 0.1 }, uRipple: { value: 1 }, uCrestLight: { value: 1 },
    uFaceLight: { value: 0.3 }, uReef: { value: 1 }, uHullFoam: { value: 1 },
    uReefCol: { value: new THREE.Color(0.32, 0.4, 0.34) }, uWetSand: { value: new THREE.Color(0.7, 0.6, 0.47) },
    uFoamCol: { value: new THREE.Color(0.93, 0.95, 0.97) },
    uGrass: { value: new THREE.Color(0.32, 0.36, 0.17) }, uHighWater: { value: new THREE.Color(0.6, 0.5, 0.38) }, uWashGlint: { value: 2 },
  };
  return new THREE.ShaderMaterial({ defines: { SAFE_HASH: '', SMOOTH_SHORE: '' }, uniforms, vertexShader: VERT, fragmentShader: FRAG });
}

// Pro's foam picture: marbled threads and patches (foam-texture.js), like surf seen from above
export function createMarbleFoamTexture(size = 256) {
  const v = marbleFoamData(size), data = new Uint8Array(size*size*4);
  for (let i = 0; i < size*size; i++) { data[i*4] = data[i*4 + 1] = data[i*4 + 2] = Math.round(v[i]*255); data[i*4 + 3] = 255; }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// soft bubbly foam picture (tiles seamlessly): distance-to-cell-edge of two cell sizes (Toon page)
export function createFoamTexture(size = 256) {
  const data = new Uint8Array(size*size*4);
  const cells = (n, seed) => {
    const pts = [];
    let s = seed;
    const rnd = () => (s = (s*16807) % 2147483647)/2147483647;
    for (let j = 0; j < n*n; j++) pts.push([rnd(), rnd()]);   // one point per cell, offset inside it
    return (x, y) => {
      const ci = Math.floor(x*n), cj = Math.floor(y*n);
      let d1 = 9, d2 = 9;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = (ci + di + n) % n, jj = (cj + dj + n) % n, q = pts[jj*n + ii];   // wrapped cell = seamless tile
        const dx = x - (ci + di + q[0])/n, dy = y - (cj + dj + q[1])/n;
        const d = dx*dx + dy*dy;
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
      return Math.sqrt(d2) - Math.sqrt(d1);
    };
  };
  const big = cells(10, 7), small = cells(26, 13);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5)/size, v = (y + 0.5)/size;
    const a = Math.min(big(u, v)*10*1.2, 1), b = Math.min(small(u, v)*26*1.4, 1);
    const val = Math.pow(a, 0.6)*0.6 + Math.pow(b, 0.8)*0.4;          // bright foam, dark holes at the cell middles
    const k = (y*size + x)*4;
    data[k] = data[k + 1] = data[k + 2] = Math.round(THREE.MathUtils.clamp(1 - val, 0, 1)*255); data[k + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
