// Toon island ground: bright sand, a grass top with a wobbly hard edge, two-tone sunlight,
// darker wet sand where the waves reach, and the wash running up the beach: a see-through
// turquoise sheet with lacy foam, a fat white scalloped front and a soft shadow on the sand
// in front of it (like the user's illustration). Uses Pro's shore timing, so it matches the sea.
import * as THREE from 'three';
import { SKY_GLSL } from '../../pro/js/sky.js';
import { NOISE_GLSL, TERRAIN_GLSL, SHORE_GLSL } from '../../pro/js/water-glsl.js';
import { TOON_PALETTE_GLSL } from './toon-water.js';
import { TOON_NET_GLSL } from './toon-net.js';

export function createToonGroundMaterial(water, sky) {
  const u = water.uniforms;
  const uniforms = {
    ...sky,
    tTerrain: u.tTerrain, uMapSize: u.uMapSize, uShoreAmp: u.uShoreAmp, uShorePeriod: u.uShorePeriod, uShoreFoam: u.uShoreFoam,
    uTime: u.uTime, uFog: u.uFog, uAmbient: u.uAmbient, tNet: u.tNet,
    uTShallow: u.uTShallow, uTMid: u.uTMid, uTDeep: u.uTDeep, uTFar: u.uTFar, uTCrest: u.uTCrest, uTSand: u.uTSand,
    uSandC: u.uTSand, uGrassC: { value: new THREE.Color('#79c257') },
  };
  return new THREE.ShaderMaterial({ defines: { SAFE_HASH: '' },   // phone-safe noise
    uniforms,
    vertexShader: /* glsl */`attribute float aH; varying float vGroundH; varying vec3 vWorld, vNormal;
      void main(){ vec4 w = modelMatrix*vec4(position, 1.0); vWorld = w.xyz; vGroundH = aH; vNormal = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`uniform float uTime, uFog; uniform vec3 uAmbient, uSandC, uGrassC;
      ${TOON_PALETTE_GLSL}
      ${SKY_GLSL}
      ${NOISE_GLSL}
      ${TERRAIN_GLSL}
      ${SHORE_GLSL}
      ${TOON_NET_GLSL}
      varying float vGroundH; varying vec3 vWorld, vNormal;
      // the wash (same timing and reach as Pro's shoreSwashH): x = metres behind the front
      // (+ = under the water), y = moving up/down (0 = still), z = wet sand
      vec3 toonSwash(vec2 p, vec2 ter, float t){
        float sd = ter.y;
        if (sd > 40.0 || sd < -150.0 || uShoreAmp <= 0.0) return vec3(-99.0, 0.0, 0.0);
        vec2 g = vec2(terrainAt(p + vec2(0.8, 0.0)).x - ter.x, terrainAt(p + vec2(0.0, 0.8)).x - ter.x)/0.8;
        float y = ter.x, slope = max(length(g), 0.01);
        float ph = shorePhase(p, 0.0, t), uu = fract(ph), r = swashRun(uu);
        float sets = 0.45 + 0.55*wNoise(p*0.011 + vec2(t*0.021, -t*0.013));
        float top = 0.15 + 0.7*uShoreAmp;
        float tongue = min(wNoise(p*0.06 + vec2(floor(ph)*5.31, 2.0)), wNoise(p*0.1 + vec2(-3.7, floor(ph)*2.9)));
        float secs = smoothstep(0.28, 0.62, wNoise(p*0.03 + vec2(ph*0.29, -ph*0.19)));
        float frontH = top*sets*r*mix(0.45, 1.3, smoothstep(0.1, 0.7, tongue))*mix(0.3, 1.0, secs);
        float behind = (frontH - y)/slope + (wNoise(p*0.3 + t*0.2) - 0.5)*0.6;
        float moving = smoothstep(0.0, 0.05, uu)*(1.0 - smoothstep(0.65, 0.9, uu));
        float wet = smoothstep(top*0.95*(0.7 + 0.6*wNoise(p*0.03) + 0.15*wNoise(p*0.12)), top*0.3, y);
        return vec3(behind*smoothstep(40.0, 25.0, sd) - 99.0*(1.0 - smoothstep(40.0, 25.0, sd)), moving*mix(0.4, 1.0, secs), wet);
      }
      void main(){
        vec2 p = vWorld.xz;
        float y = vGroundH;
        if (y < -3.0) discard;
        vec3 N = normalize(vNormal);
        // grass on the higher, flatter ground; the edge wobbles (no straight lines in nature)
        float g = y + (wNoise(p*0.09) - 0.5)*1.4 + (wNoise(p*0.4) - 0.5)*0.3;
        float grass = aaStep(2.1, g)*aaStep(0.55, N.y);
        vec3 alb = mix(uSandC, uGrassC, grass);
        // a darker, lusher grass patch here and there, and a pale grass rim at the beach
        alb = mix(alb, uGrassC*vec3(0.72, 0.85, 0.7), grass*aaStep(0.62, wNoise(p*0.035)));
        alb = mix(alb, mix(uSandC, uGrassC, 0.55), aaStep(2.1, g)*(1.0 - aaStep(2.6, g))*grass);
        vec3 sw = vec3(-99.0, 0.0, 0.0);
        if (y < 3.0) sw = toonSwash(p, terrainAt(p), uTime);
        alb *= mix(1.0, 0.86, smoothstep(0.2, 0.6, max(sw.z, smoothstep(0.2, -0.3, y))));   // wet sand band
        // two-tone sunlight with a soft step
        vec3 L = uSunDir;
        float nl = dot(N, L);
        float lit = smoothstep(0.05, 0.2, nl);
        vec3 col = alb*toonLight(uAmbient*0.8 + uSunColor*mix(0.07, 0.3, lit));
        vec3 light = toonLight(uAmbient*0.75 + uSunColor*max(L.y, 0.0)*0.32)*0.88;
        vec3 foamCol = vec3(0.97, 1.0, 1.0)*(uAmbient*0.6 + uSunColor*max(L.y, 0.0)*0.35 + 0.08);
        // the wash: front pushed into round bumps (scalloped), a see-through turquoise sheet behind
        float b = sw.x + (scallop(p, 0.9) - 0.5)*0.5*sw.y;
        float sheet = smoothstep(-0.6 - fwidth(b), 1.2 + fwidth(b), b);
        float frontW = mix(0.12, 0.55, sw.y);
        float front = exp(-pow((b - 0.15)/(frontW + 0.35 + fwidth(b)), 2.0))*sheet*sw.y;
        front *= mix(0.2, 1.0, smoothstep(0.25, 0.65, wNoise(p*0.18 + vec2(uTime*0.1, 0.0))));
        // soft shadow on the sand just in front of the foam (the foam stands up off the sand)
        float shadow = (1.0 - sheet)*smoothstep(-0.9, 0.0, b)*sw.y;
        col *= 1.0 - 0.22*shadow;
        col = mix(col, uTShallow*light, sheet*smoothstep(-0.5, 2.0, b)*mix(0.12, 0.25, sw.y));
        // lacy foam over the sheet, thick near the front, thinning out behind it
        float lace = foamLace(p, sheet*mix(0.15, 0.6, exp(-max(b, 0.0)/3.0))*mix(0.5, 1.0, sw.y)*uShoreFoam, uTime);
        col = mix(col, mix(col, foamCol, 0.7), lace*sheet*smoothstep(-0.4, 1.6, b));
        col = mix(col, foamCol, front*uShoreFoam);
        vec3 V = cameraPosition - vWorld; float dist = length(V);
        V /= dist;
        col = mix(col, skyColor(normalize(vec3(-V.x, 0.02, -V.z))), 1.0 - exp(-dist/uFog));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
