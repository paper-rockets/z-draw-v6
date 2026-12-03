// Island ground: dry sand, darker wet sand where the waves reach, a thin sheet of water and
// foam that runs up the beach and slides back (same shore maths as the water, so they match).
import * as THREE from 'three';
import { SKY_GLSL } from './sky.js';
import { NOISE_GLSL, TERRAIN_GLSL, SHORE_GLSL, FOAM_GLSL } from './water-glsl.js';

export function createGroundMaterial(water, sky) {
  const u = water.uniforms;
  const uniforms = {
    ...sky,
    tTerrain: u.tTerrain, uMapSize: u.uMapSize, uShoreAmp: u.uShoreAmp, uShorePeriod: u.uShorePeriod, uShoreFoam: u.uShoreFoam,
    tFoam: u.tFoam, uTime: u.uTime, uFog: u.uFog, uAmbient: u.uAmbient, uShallow: u.uShallow, uSand: u.uSand,
    uDebug: u.uDebug, uWetSand: u.uWetSand, uFoamCol: u.uFoamCol, uGrass: u.uGrass, uHighWater: u.uHighWater, uWashGlint: u.uWashGlint,
  };
  return new THREE.ShaderMaterial({ defines: { SAFE_HASH: '', SMOOTH_SHORE: '' },
    uniforms,
    vertexShader: /* glsl */`attribute float aH; varying vec3 vWorld, vNormal; varying float vH;
      void main(){ vec4 w = modelMatrix*vec4(position, 1.0); vWorld = w.xyz; vNormal = normalize(mat3(modelMatrix)*normal);
        vH = aH; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`uniform float uTime, uFog, uDebug, uWashGlint; uniform vec3 uAmbient, uShallow, uSand, uWetSand, uFoamCol, uGrass, uHighWater;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      ${TERRAIN_GLSL}
      ${SHORE_GLSL}
      ${FOAM_GLSL}
      varying vec3 vWorld, vNormal; varying float vH;
      void main(){
        vec2 p = vWorld.xz;
        float y = vH;                                // true ground height (the mesh dips under the sea's edge)
        if (y < -3.0) discard;                       // under the solid sea: never seen
        vec3 N = normalize(vNormal);
        vec3 V = cameraPosition - vWorld; float dist = length(V);
        V /= dist;
        // sand: ripples of colour, a little greener and darker inland
        float n = wNoise(p*0.15)*0.6 + wNoise(p*0.9)*0.4;
        vec3 alb = uSand*(0.88 + 0.22*n);
        alb = mix(alb, uGrass, smoothstep(2.6, 4.5, y)*smoothstep(0.45, 0.7, wNoise(p*0.05))*0.6);
        // the wash: measured from the terrain map (height, shore distance, flood height + slope), so it
        // fits whatever beach it lands on; down = downhill, run = how far up the wash is now
        vec4 sw = vec4(0.0); vec2 down = vec2(0.0); float run = 0.0;
        if (y < 3.0){
          vec3 t3 = terrainAt3(p);
          vec2 g = vec2(terrainAt(p + vec2(0.8, 0.0)).x - t3.x, terrainAt(p + vec2(0.0, 0.8)).x - t3.x)/0.8;
          sw = shoreSwashH(p, t3, g, uTime);
          down = -g/max(length(g), 1e-4);
          run = swashRun(fract(shorePhase(p, 0.0, uTime)));
        }
        // wet sand: darker and a touch warmer, soaked right at the water, drying out further up
        // (sand under the wash is soaked too)
        float wet = max(max(sw.z*0.9, sw.x), smoothstep(0.25, -0.3, y)*0.8);
        alb *= mix(vec3(1.0), uWetSand, wet);   // warm, so the bluish sky light doesn't turn it sage
        alb *= mix(vec3(1.0), uHighWater, sw.w*0.5);   // old high-water lines
        vec3 L = uSunDir;
        vec3 col = alb*(uAmbient*0.8 + uSunColor*max(dot(N, L), 0.0)*0.8);
        // wet sand shines a little: sky sheen, more at low angles
        float Fw = 0.03 + 0.5*pow(1.0 - max(V.y, 0.0), 5.0);
        vec3 R = reflect(-V, vec3(0.0, 1.0, 0.0)); R.y = abs(R.y) + 0.02;
        vec3 sky = skyColor(normalize(R));
        col = mix(col, sky, Fw*wet*0.5);
        // the thin wash of water: clear, so the sand shows through (a little cyan and darker),
        // thicker and bluer further down, mirror-shiny, with a sun glint and a lacy foam net
        float thick = sw.x*sw.x;
        vec3 under = col*mix(vec3(0.9, 0.97, 0.98), uShallow*1.6, 0.12*thick);
        // the sheet is never a flat mirror: small ripples running downhill break the sky and the
        // sun / moon into glints (a flat one showed as one bright slab with a hard edge)
        vec2 rp = p*1.7 - down*uTime*1.2;
        // (the fine ripples fade out with distance, or far away they sparkle like static)
        float nearR = 1.0 - smoothstep(15.0, 50.0, dist);
        vec2 rip = vec2(wNoise(rp) - 0.5, wNoise(rp*1.9 + 4.0) - 0.5)*mix(0.5, 1.0, nearR)
                 + 0.5*nearR*vec2(wNoise(p*4.3 + uTime*0.7) - 0.5, wNoise(p*4.3 - uTime*0.6 + 9.0) - 0.5);
        vec3 Nw = normalize(vec3(-rip.x*0.25, 1.0, -rip.y*0.25));
        float Fs = (0.04 + 0.7*pow(1.0 - max(dot(V, Nw), 0.0), 5.0))*smoothstep(0.0, 0.8, sw.x);   // thin front: little reflection
        vec3 Rw = reflect(-V, Nw); Rw.y = abs(Rw.y) + 0.02;
        vec3 film = mix(under, skyColor(normalize(Rw)), Fs) + uSunColor*pow(max(dot(normalize(L + V), Nw), 0.0), 300.0)*uWashGlint*(1.0 - uCloudCover*0.7);
        col = mix(col, film, sw.x);
        // ?debug=6 (beach): red = wash sheet, green = wet sand
        if (uDebug > 5.5){ gl_FragColor = vec4(sw.x, wet, 0.0, 1.0); return; }
        // the foam net rides up the beach with the water and drains back down, combed downhill
        float foam = foamPatternStreak(p*1.3 + down*run*3.0, down, sw.y);
        col = mix(col, uFoamCol*(uAmbient*0.9 + uSunColor*max(L.y, 0.0)*0.7), foam);
        col = mix(col, skyColor(normalize(vec3(-V.x, 0.02, -V.z))), 1.0 - exp(-dist/uFog));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
