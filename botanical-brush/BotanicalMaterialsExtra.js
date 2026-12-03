// BotanicalMaterialsExtra.js
import * as THREE from 'three';

const BOTANICAL_NORMAL_GLSL = /* glsl */ `
vec3 transformNormalSafe(mat3 m, vec3 n) {
 vec3 c0 = cross(m[1], m[2]);
 vec3 c1 = cross(m[2], m[0]);
 vec3 c2 = cross(m[0], m[1]);
 float detSign = dot(m[0], c0) < 0.0 ? -1.0 : 1.0;
 vec3 res = (mat3(c0, c1, c2) * n) * detSign;
 float len = length(res);
 return len > 1e-6 ? res / len : normalize(n);
}
`;

const BOTANICAL_WIND_GLSL = /* glsl */ `
uniform float uTime; uniform vec3 uWindDir; uniform float uWindStrength;
vec3 computeBotanicalWindOffset(vec3 worldAnchor, float flexWeight, float phaseSeed) {
 vec3 windDirNorm = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec3(1.0, 0.0, 0.3);
 vec3 crossDir = normalize(cross(vec3(0.0, 1.0, 0.0), windDirNorm + vec3(0.001, 0.0, 0.001)));
 float spatialPhase = dot(worldAnchor.xz, windDirNorm.xz) * 1.35 + phaseSeed * 6.28318;
 float slowWave = sin(uTime * 1.35 + spatialPhase) * 0.55 + cos(uTime * 0.85 - spatialPhase * 0.7) * 0.45;
 float gustRaw = 0.5 + 0.5 * sin(uTime * 0.62 - dot(worldAnchor.xz, windDirNorm.xz) * 0.75 + phaseSeed * 2.1);
 float gustRipple = sin(uTime * 3.1 + spatialPhase * 1.9) * gustRaw * gustRaw * gustRaw;
 float effectiveWind = max(0.04, uWindStrength);
 float primaryDisp = (slowWave * 0.030 + gustRipple * 0.052) * effectiveWind * flexWeight;
 float lateralDisp = cos(uTime * 1.7 + spatialPhase * 1.3) * 0.011 * effectiveWind * flexWeight;
 return windDirNorm * primaryDisp + crossDir * lateralDisp + vec3(0.0, -abs(primaryDisp) * 0.20, 0.0);
}
`;

const BOTANICAL_LIGHT_GLSL = /* glsl */ `
uniform vec3 uSunDirection; uniform vec3 uSunColor; uniform vec3 uSkyColor; uniform vec3 uGroundColor;

float hash12(vec2 p) {
 vec3 p3 = fract(vec3(p.xyx) * 0.1031);
 p3 += dot(p3, p3.yzx + 33.33);
 return fract((p3.x + p3.y) * p3.z);
}

float valueNoise2D(vec2 p) {
 vec2 i = floor(p);
 vec2 f = fract(p);
 vec2 u = f * f * (3.0 - 2.0 * f);
 return mix(
   mix(hash12(i + vec2(0.0, 0.0)), hash12(i + vec2(1.0, 0.0)), u.x),
   mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
   u.y
 );
}

vec3 evaluateRealisticBotanicalLight(
 vec3 pigment,
 vec3 worldNormal,
 vec3 viewDir,
 float translucency,
 float roughness,
 float specStrength,
 float velvetStrength,
 float ao
) {
 vec3 N = normalize(worldNormal);
 if (!gl_FrontFacing) N = -N;
 vec3 L = normalize(uSunDirection);
 vec3 V = normalize(viewDir);
 vec3 H = normalize(L + V);

 float ndl = dot(N, L);
 float ndv = clamp(abs(dot(N, V)), 0.001, 1.0);
 float ndh = max(dot(N, H), 0.0);

 float wrapDiffuse = clamp((ndl + 0.44) / 1.44, 0.0, 1.0);
 wrapDiffuse = mix(wrapDiffuse * wrapDiffuse, wrapDiffuse, 0.55);

 float hemi = 0.5 + 0.5 * N.y;
 vec3 coolGround = uGroundColor * vec3(0.84, 0.90, 0.98);
 vec3 ambientTone = mix(coolGround, uSkyColor, hemi) * ao;

 // Saturated subsurface transmission
 vec3 sssDir = normalize(L + N * 0.35);
 float forwardScatter = pow(clamp(dot(V, -sssDir), 0.0, 1.0), 3.0);
 float sssFactor = clamp(-ndl + 0.45, 0.0, 1.0) * 0.50 + forwardScatter * 0.90;
 vec3 sssTint = mix(pigment, pigment * pigment * 1.40 + vec3(0.06, 0.04, 0.0), 0.62);
 vec3 sss = sssTint * uSunColor * (sssFactor * translucency * 0.50);

 // Dielectric cuticle / mineral specular
 float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
 float shininess = mix(92.0, 8.0, clamp(roughness, 0.0, 1.0));
 float specNorm = (shininess + 8.0) / 25.1327;
 float spec = pow(ndh, shininess) * specNorm * max(ndl, 0.0) * specStrength * (0.35 + 0.65 * fresnel);

 // Soft velvet/moss/petal sheen
 float velvet = pow(1.0 - ndv, 2.8) * (0.35 + 0.65 * wrapDiffuse) * velvetStrength;
 vec3 sheenCol = mix(pigment * 1.22 + vec3(0.06), uSunColor, 0.35);
 float skyRim = pow(1.0 - ndv, 3.6) * (0.25 + 0.75 * hemi) * specStrength * 0.20;

 return pigment * (ambientTone * 0.56 + uSunColor * (wrapDiffuse * 0.68))
      + sss + uSunColor * spec + sheenCol * velvet + uSkyColor * skyRim;
}
`;

function buildSharedUniforms(sharedUniforms, growthUniform, extra = {}) {
 return Object.assign(
   {
     uTime: sharedUniforms.uTime,
     uWindDir: sharedUniforms.uWindDir,
     uWindStrength: sharedUniforms.uWindStrength,
     uSunDirection: sharedUniforms.uSunDirection,
     uSunColor: sharedUniforms.uSunColor,
     uSkyColor: sharedUniforms.uSkyColor,
     uGroundColor: sharedUniforms.uGroundColor,
     uLitTint: sharedUniforms.uLitTint,
     uGrowth: growthUniform
   },
   extra
 );
}

function resolveSurfaceMode(opts, translucency, windMultiplier) {
 const map = { foliage: 0, stone: 1, wood: 2, petal: 3, mushroom: 4 };
 if (opts.surface && map[opts.surface] !== undefined) return map[opts.surface];
 if (translucency <= 0.10 && windMultiplier === 0) return 1; // Pebbles, boulders, stepping stones
 if (translucency > 0.10 && translucency <= 0.20) return 2;  // Woody branches & stems
 if (translucency >= 0.70) return 3;                         // Spring blossom petals
 if (Math.abs(translucency - 0.42) < 0.01) return 4;         // Mushrooms
 return 0;                                                   // Foliage, shrubs, moss, clover, ferns, reeds
}

/**
* 1. Standard Instanced Botanical Material
* Auto-selects procedural surface detail (foliage, stone, wood, petal, mushroom) or accepts opts.surface.
*/
export function createExtraBotanicalMaterial(sharedUniforms, growthUniform, opts = {}) {
 const translucency = opts.translucency !== undefined ? opts.translucency : 0.45;
 const windMultiplier = opts.windMultiplier !== undefined ? opts.windMultiplier : 1.0;
 const surfaceMode = resolveSurfaceMode(opts, translucency, windMultiplier);

 return new THREE.ShaderMaterial({
   uniforms: buildSharedUniforms(sharedUniforms, growthUniform, {
     uTranslucency: { value: translucency },
     uWindMultiplier: { value: windMultiplier },
     uSurfaceMode: { value: surfaceMode }
   }),
   side: THREE.DoubleSide,
   vertexShader: /* glsl */ `
     attribute vec3 aColorBase;
     attribute vec3 aColorTip;
     attribute vec4 aGrowthWindow;
     attribute vec4 aStemAnchor;

     uniform float uGrowth;
     uniform float uWindMultiplier;

     varying vec3 vColorBase;
     varying vec3 vColorTip;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying vec2 vUv;
     varying vec3 vLocalPos;
     varying float vSeed;
     varying float vGrowth;

     ${BOTANICAL_NORMAL_GLSL}
     ${BOTANICAL_WIND_GLSL}

     mat3 rotX(float a) {
       float c = cos(a), s = sin(a);
       return mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c);
     }

     void main() {
       float startW = aGrowthWindow.x;
       float endW = max(startW + 0.001, aGrowthWindow.y);
       float unfurlAngle = aGrowthWindow.z;
       float phaseSeed = aGrowthWindow.w;

       float rawG = clamp((uGrowth - startW) / (endW - startW), 0.0, 1.0);
       float g = rawG * rawG * (3.0 - 2.0 * rawG);
       vGrowth = g;

       float curUnfurl = (1.0 - g) * unfurlAngle;
       mat3 unfurlMat = rotX(curUnfurl);

       vec3 localPos = (unfurlMat * position) * g;
       vec3 localNrm = unfurlMat * normal;

       vec4 instWorld = instanceMatrix * vec4(localPos, 1.0);
       vec4 worldPos = modelMatrix * instWorld;

       float vertexFlex = aStemAnchor.w * (0.25 + 0.75 * uv.y) * g * uWindMultiplier;
       vec3 windOffset = computeBotanicalWindOffset(aStemAnchor.xyz, vertexFlex, phaseSeed);
       worldPos.xyz += windOffset;

       mat3 combinedMat = mat3(modelMatrix) * mat3(instanceMatrix);
       vWorldNormal = transformNormalSafe(combinedMat, localNrm);
       vViewDir = cameraPosition - worldPos.xyz;
       vColorBase = aColorBase;
       vColorTip = aColorTip;
       vUv = uv;
       vLocalPos = position;
       vSeed = phaseSeed;

       gl_Position = projectionMatrix * viewMatrix * worldPos;
     }
   `,
   fragmentShader: /* glsl */ `
     // (no precision line: a forced highp broke linking on the app's mediump setting, same fix as the meadows 2026-11-27)

     uniform float uTranslucency;
     uniform float uSurfaceMode;

     varying vec3 vColorBase;
     varying vec3 vColorTip;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying vec2 vUv;
     varying vec3 vLocalPos;
     varying float vSeed;
     varying float vGrowth;

     ${BOTANICAL_LIGHT_GLSL}

     void main() {
       if (vGrowth <= 0.001) discard;

       vec3 pigment = mix(vColorBase, vColorTip, clamp(vUv.y, 0.0, 1.0));
       vec3 N = normalize(vWorldNormal);
       float roughness = 0.50;
       float specStrength = 0.28;
       float velvetStrength = 0.10;
       float ao = mix(0.76, 1.0, smoothstep(0.0, 0.30, vUv.y));

       if (uSurfaceMode > 0.5 && uSurfaceMode < 1.5) {
         // STONE / PEBBLES / BOULDERS: mineral speckle, strata grain, ground contact AO
         vec2 p = vLocalPos.xz * 6.5 + vec2(vLocalPos.y * 4.0) + vSeed * 19.0;
         float coarse = valueNoise2D(p);
         float fine = valueNoise2D(p * 3.8 + 7.1);
         float strata = sin(vLocalPos.y * 16.0 + coarse * 3.0 + vSeed * 6.0) * 0.5 + 0.5;
         float grain = mix(coarse, fine, 0.55);

         pigment *= 0.86 + 0.24 * grain;
         pigment = mix(pigment, pigment * 0.90, strata * 0.22);
         // Sun-bleached slightly warmer dust on upward faces, deeper crevice shade below
         float upFace = smoothstep(0.45, 0.92, N.y);
         pigment = mix(pigment, pigment * vec3(1.05, 1.04, 1.01), upFace * 0.35);

         ao = mix(0.58, 1.0, smoothstep(0.0, 0.28, vUv.y));
         roughness = mix(0.62, 0.88, fine);
         specStrength = mix(0.24, 0.06, fine);
         velvetStrength = 0.02;
       } else if (uSurfaceMode > 1.5 && uSurfaceMode < 2.5) {
         // WOOD / BARK: vertical bark furrows, dry matte ridges
         vec2 bp = vec2(vUv.x * 16.0 + vSeed * 11.0, vUv.y * 5.0);
         float ridge = valueNoise2D(bp);
         float furrow = sin(vUv.x * 37.7 + ridge * 3.8 + vSeed * 5.0) * 0.5 + 0.5;
         float barkCrack = smoothstep(0.18, 0.72, furrow);

         pigment *= 0.74 + 0.36 * barkCrack;
         ao = mix(0.66, 1.0, smoothstep(0.0, 0.22, vUv.y)) * (0.82 + 0.18 * barkCrack);
         roughness = 0.86;
         specStrength = 0.08;
         velvetStrength = 0.04;
       } else if (uSurfaceMode > 2.5 && uSurfaceMode < 3.5) {
         // BLOSSOM PETALS: delicate silk pleats, warm nectar base, velvety sheen
         float across = abs(vUv.x - 0.5) * 2.0;
         float pleats = sin((vUv.x - 0.5) * 22.0 + vSeed * 4.0) * 0.5 + 0.5;
         pigment *= 0.95 + 0.09 * pleats * vUv.y;
         pigment += vec3(0.08, 0.06, 0.01) * (1.0 - smoothstep(0.0, 0.35, vUv.y)) * (1.0 - across * 0.5);

         ao = mix(0.80, 1.0, smoothstep(0.0, 0.25, vUv.y));
         roughness = 0.44;
         specStrength = 0.22;
         velvetStrength = 0.32;
       } else if (uSurfaceMode > 3.5) {
         // MUSHROOMS: soft velvety organic mottling + subtle rim shading
         float mottle = valueNoise2D(vLocalPos.xz * 7.5 + vSeed * 13.0);
         float radialFibers = sin(atan(vLocalPos.z, vLocalPos.x) * 18.0 + mottle * 2.0) * 0.5 + 0.5;
         pigment *= 0.91 + 0.14 * mix(mottle, radialFibers, 0.35);

         ao = mix(0.70, 1.0, smoothstep(0.0, 0.32, vUv.y));
         roughness = 0.58;
         specStrength = 0.18;
         velvetStrength = 0.24;
       } else {
         // FOLIAGE (shrubs, leaves, pine, moss, clover, ferns, reeds)
         float across = abs(vUv.x - 0.5) * 2.0;
         float midrib = exp(-across * 8.5) * (1.0 - vUv.y * 0.4);
         float sideVeins = pow(max(0.0, sin((vUv.y * 9.0 - across * 3.0) * 3.14159)), 8.0)
                         * smoothstep(0.06, 0.25, across) * (1.0 - across * 0.5);
         float dapple = valueNoise2D(vLocalPos.xz * 5.0 + vec2(vLocalPos.y * 4.0) + vSeed * 17.0);

         pigment *= 0.88 + 0.20 * dapple;
         pigment = mix(pigment, vColorTip * vec3(1.10, 1.14, 0.92), clamp(midrib * 0.42 + sideVeins * 0.28, 0.0, 0.65));

         ao = mix(0.68, 1.0, smoothstep(0.0, 0.35, vUv.y)) * (0.88 + 0.12 * dapple);
         roughness = mix(0.36, 0.58, dapple);
         specStrength = mix(0.44, 0.20, dapple);
         velvetStrength = 0.10;
       }

       vec3 lit = evaluateRealisticBotanicalLight(
         pigment,
         vWorldNormal,
         vViewDir,
         uTranslucency,
         roughness,
         specStrength,
         velvetStrength,
         ao
       );
       gl_FragColor = vec4(lit, 1.0);
     }
   `
 });
}

/**
* 3. Dragonfly Material (Iridescent Metallic Body + Veined Gossamer Wings)
*/
export function createDragonflyMaterial(sharedUniforms, growthUniform, isWing = false) {
 return new THREE.ShaderMaterial({
   uniforms: buildSharedUniforms(sharedUniforms, growthUniform, {
     uIsWing: { value: isWing ? 1.0 : 0.0 },
     uTranslucency: { value: isWing ? 0.88 : 0.22 }
   }),
   transparent: isWing,
   depthWrite: !isWing,
   side: THREE.DoubleSide,
   vertexShader: /* glsl */ `
     attribute vec3 aColorBase;
     attribute vec3 aColorTip;
     attribute vec4 aGrowthWindow;
     attribute vec4 aStemAnchor;

     uniform float uGrowth;
     uniform float uIsWing;

     varying vec3 vColor;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying vec2 vUv;
     varying float vGrowth;

     ${BOTANICAL_NORMAL_GLSL}
     ${BOTANICAL_WIND_GLSL}

     mat3 rotY(float a) {
       float c = cos(a), s = sin(a);
       return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
     }

     mat3 rotZ(float a) {
       float c = cos(a), s = sin(a);
       return mat3(c, -s, 0.0, s, c, 0.0, 0.0, 0.0, 1.0);
     }

     void main() {
       float startW = aGrowthWindow.x;
       float endW = max(startW + 0.001, aGrowthWindow.y);
       float hoverRadius = aGrowthWindow.z;
       float phaseSeed = aGrowthWindow.w;

       float rawG = clamp((uGrowth - startW) / (endW - startW), 0.0, 1.0);
       float g = rawG * rawG * (3.0 - 2.0 * rawG);
       vGrowth = g;

       vec3 p = position;
       vec3 n = normal;

       if (uIsWing > 0.5) {
         float sideSign = sign(p.x);
         float flapWave = sin(uTime * 38.0 + phaseSeed * 25.0 + p.z * 8.0);
         float flapAngle = flapWave * 0.52 * sideSign;
         mat3 flapMat = rotZ(flapAngle);
         p = flapMat * p;
         n = flapMat * n;
       }

       float t = uTime * 1.45 + phaseSeed * 6.28318;
       float dartX = sin(t) * hoverRadius + sin(t * 3.0) * (hoverRadius * 0.22);
       float dartZ = sin(t * 2.0) * (hoverRadius * 0.65);
       float dartY = sin(t * 2.7 + 1.1) * (hoverRadius * 0.28);

       float vx = cos(t) + 0.66 * cos(t * 3.0);
       float vz = 1.3 * cos(t * 2.0);
       float yaw = atan(vx, vz) * 0.35;
       mat3 yawMat = rotY(yaw);

       vec3 finalLocal = (yawMat * (p * g)) + vec3(dartX, dartY, dartZ) * g;
       vec3 finalNormal = yawMat * n;

       vec4 worldPos = modelMatrix * (instanceMatrix * vec4(finalLocal, 1.0));
       vec3 windOffset = computeBotanicalWindOffset(aStemAnchor.xyz, aStemAnchor.w * g, phaseSeed);
       worldPos.xyz += windOffset;

       mat3 combinedMat = mat3(modelMatrix) * mat3(instanceMatrix);
       vWorldNormal = transformNormalSafe(combinedMat, finalNormal);
       vViewDir = cameraPosition - worldPos.xyz;
       vColor = mix(aColorBase, aColorTip, clamp(uv.y, 0.0, 1.0));
       vUv = uv;

       gl_Position = projectionMatrix * viewMatrix * worldPos;
     }
   `,
   fragmentShader: /* glsl */ `
     // (no precision line: a forced highp broke linking on the app's mediump setting, same fix as the meadows 2026-11-27)

     uniform float uTranslucency;
     uniform float uIsWing;

     varying vec3 vColor;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying vec2 vUv;
     varying float vGrowth;

     ${BOTANICAL_LIGHT_GLSL}

     void main() {
       if (vGrowth <= 0.001) discard;

       vec3 N = normalize(vWorldNormal);
       if (!gl_FrontFacing) N = -N;
       vec3 V = normalize(vViewDir);
       float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

       // Thin-film iridescent shift
       vec3 irid = 0.5 + 0.5 * cos(6.28318 * (ndv * 0.75 + vec3(0.0, 0.33, 0.67)));

       if (uIsWing > 0.5) {
         // Reticulated wing vein mesh + leading edge spar + gossamer rainbow glint
         float vGrid = max(
           pow(abs(sin(vUv.x * 38.0 + vUv.y * 6.0)), 18.0),
           pow(abs(sin(vUv.y * 24.0 - vUv.x * 5.0)), 18.0)
         );
         float spar = smoothstep(0.62, 0.85, vUv.y) * (1.0 - smoothstep(0.85, 0.96, vUv.y));
         vec3 wingPigment = mix(vColor, irid * 0.9 + vec3(0.15), (1.0 - ndv) * 0.45);
         wingPigment = mix(wingPigment, vColor * 0.55, vGrid * 0.32 + spar * 0.25);

         vec3 lit = evaluateRealisticBotanicalLight(wingPigment, vWorldNormal, vViewDir, uTranslucency, 0.16, 0.95, 0.08, 1.0);
         float alpha = clamp(mix(0.68, 0.32, vUv.x) + vGrid * 0.22 + (1.0 - ndv) * 0.25, 0.18, 0.88);
         gl_FragColor = vec4(lit, alpha);
       } else {
         // Segmented abdomen rings + glossy metallic chitin iridescence
         float rings = smoothstep(0.55, 0.90, sin(vUv.y * 56.0) * 0.5 + 0.5) * (1.0 - smoothstep(0.40, 0.55, vUv.y));
         vec3 bodyCol = mix(vColor, mix(vColor, irid, 0.42), pow(1.0 - ndv, 2.0));
         bodyCol *= mix(1.0, 0.72, rings * 0.45);
         vec3 lit = evaluateRealisticBotanicalLight(bodyCol, vWorldNormal, vViewDir, 0.12, 0.22, 0.85, 0.05, 1.0);
         gl_FragColor = vec4(lit, 1.0);
       }
     }
   `
 });
}

/**
* 5. Animated Water Ripples Material
* Adds crisp sun specular glints along expanding wave crests and smooth Fresnel transparency.
*/
export function createWaterRippleMaterial(sharedUniforms, growthUniform) {
 return new THREE.ShaderMaterial({
   uniforms: buildSharedUniforms(sharedUniforms, growthUniform, {
     uTranslucency: { value: 0.65 }
   }),
   transparent: true,
   depthWrite: false,
   side: THREE.DoubleSide,
   vertexShader: /* glsl */ `
     attribute vec3 aColorBase;
     attribute vec3 aColorTip;
     attribute vec4 aGrowthWindow;
     attribute vec4 aStemAnchor;

     uniform float uGrowth;

     varying vec3 vColor;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying float vAlpha;
     varying float vCrest;

     ${BOTANICAL_NORMAL_GLSL}
     ${BOTANICAL_WIND_GLSL}

     void main() {
       float startW = aGrowthWindow.x;
       float endW = max(startW + 0.001, aGrowthWindow.y);
       float cycleOffset = aGrowthWindow.z;
       float phaseSeed = aGrowthWindow.w;

       float rawG = clamp((uGrowth - startW) / (endW - startW), 0.0, 1.0);
       float g = rawG * rawG * (3.0 - 2.0 * rawG);

       float cycle = fract(uTime * 0.28 + cycleOffset);
       float radialScale = mix(0.22, 1.35, cycle) * g;

       float arcWave = 0.62 + 0.38 * sin(uv.y * 6.28318 * 2.0 + phaseSeed * 6.28318 + uTime * 0.9);
       float crossProfile = sin(clamp(uv.x, 0.0, 1.0) * 3.14159);
       float ringEnvelope = sin(cycle * 3.14159);

       vec3 localPos = vec3(
         position.x * radialScale,
         position.y * g * ringEnvelope,
         position.z * radialScale
       );

       vec4 worldPos = modelMatrix * (instanceMatrix * vec4(localPos, 1.0));

       vec3 windOffset = computeBotanicalWindOffset(aStemAnchor.xyz, aStemAnchor.w * g, phaseSeed);
       worldPos.xz += windOffset.xz * (0.35 + 0.45 * cycle);

       mat3 combinedMat = mat3(modelMatrix) * mat3(instanceMatrix);
       vWorldNormal = transformNormalSafe(combinedMat, normal);
       vViewDir = cameraPosition - worldPos.xyz;

       vCrest = crossProfile * ringEnvelope;
       vColor = mix(aColorBase, aColorTip, crossProfile * (0.55 + 0.45 * (1.0 - cycle)));
       vAlpha = crossProfile * ringEnvelope * arcWave * g * 0.78;

       gl_Position = projectionMatrix * viewMatrix * worldPos;
     }
   `,
   fragmentShader: /* glsl */ `
     // (no precision line: a forced highp broke linking on the app's mediump setting, same fix as the meadows 2026-11-27)

     uniform float uTranslucency;
     uniform vec3 uLitTint;

     varying vec3 vColor;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying float vAlpha;
     varying float vCrest;

     ${BOTANICAL_LIGHT_GLSL}

     void main() {
       if (vAlpha < 0.01) discard;
       vec3 lit = evaluateRealisticBotanicalLight(vColor, vWorldNormal, vViewDir, uTranslucency, 0.10, 1.35, 0.0, 1.0);
       vec3 N = normalize(vWorldNormal);
       vec3 H = normalize(normalize(uSunDirection) + normalize(vViewDir));
       float glint = pow(max(dot(N, H), 0.0), 64.0) * vCrest;
       lit += uSunColor * glint * 0.85;
       gl_FragColor = vec4(lit * uLitTint, min(1.0, vAlpha + glint * 0.35));
     }
   `
 });
}
