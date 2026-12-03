// BotanicalMaterials.js
import * as THREE from 'three';

const COMMON_NORMAL_GLSL = /* glsl */ `
 // Cofactor normal transform: exact inverse-transpose for non-uniform scales and mirrored symmetry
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

const COMMON_WIND_GLSL = /* glsl */ `
 uniform float uTime;
 uniform vec3 uWindDir;
 uniform float uWindStrength;

 vec3 computeBotanicalWindOffset(vec3 worldAnchor, float flexWeight, float phaseSeed) {
   vec3 windDirNorm = length(uWindDir) > 0.001 ? normalize(uWindDir) : vec3(1.0, 0.0, 0.3);
   vec3 crossDir = normalize(cross(vec3(0.0, 1.0, 0.0), windDirNorm + vec3(0.001, 0.0, 0.001)));

   float spatialPhase = dot(worldAnchor.xz, windDirNorm.xz) * 1.35 + phaseSeed * 6.28318;
   float slowWave = sin(uTime * 1.35 + spatialPhase) * 0.55
                  + cos(uTime * 0.85 - spatialPhase * 0.7) * 0.45;

   float gustRaw = 0.5 + 0.5 * sin(uTime * 0.62 - dot(worldAnchor.xz, windDirNorm.xz) * 0.75 + phaseSeed * 2.1);
   float gustEnv = gustRaw * gustRaw * gustRaw;
   float gustRipple = sin(uTime * 3.1 + spatialPhase * 1.9) * gustEnv;

   float effectiveWind = max(0.04, uWindStrength);
   float primaryDisp = (slowWave * 0.030 + gustRipple * 0.052) * effectiveWind * flexWeight;
   float lateralDisp = cos(uTime * 1.7 + spatialPhase * 1.3) * 0.011 * effectiveWind * flexWeight;
   float verticalDip = -abs(primaryDisp) * 0.20;

   return windDirNorm * primaryDisp + crossDir * lateralDisp + vec3(0.0, verticalDip, 0.0);
 }
`;

const COMMON_FRAGMENT_LIGHT_GLSL = /* glsl */ `
 uniform vec3 uSunDirection;
 uniform vec3 uSunColor;
 uniform vec3 uSkyColor;
 uniform vec3 uGroundColor;

 float hash12(vec2 p) {
   vec3 p3 = fract(vec3(p.xyx) * 0.1031);
   p3 += dot(p3, p3.yzx + 33.33);
   return fract((p3.x + p3.y) * p3.z);
 }

 // Physically-grounded botanical shading:
 // - Two-sided wrapped diffuse with cool shadow hue-shift
 // - Saturated pigment subsurface transmission (backlit glow)
 // - Waxy cuticle Blinn-Phong specular (leaves/stems) + velvety sheen (petals)

 // Toon look (owner 2026-11-27, from ToonWildflowerField.js): two crisp light bands, a tinted (never black) shadow,
 // a soft highlight band, a golden edge light and a warm glow when the sun is behind. Only used inside a toon meadow.
 uniform float uToon;
 vec3 toonShade(vec3 baseCol, vec3 shadowTint, float rimStrength, float backGlow, vec3 N, vec3 L, vec3 V, vec3 sunColor) {
   float ndl = dot(N, L);
   float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
   float litBand = smoothstep(-0.08, 0.08, ndl);
   float hiBand = smoothstep(0.56, 0.70, ndl);
   vec3 sunWarm = sunColor * vec3(1.06, 0.99, 0.86);
   vec3 colShadow = baseCol * shadowTint * 0.88;
   vec3 colMid = baseCol * mix(vec3(1.0), sunWarm, 0.55) * 1.02;
   vec3 colHi = min(vec3(1.15), colMid * 1.16 + sunWarm * 0.08);
   vec3 c = mix(colShadow, colMid, litBand);
   c = mix(c, colHi, hiBand * 0.58);
   float rim = smoothstep(0.56, 0.74, 1.0 - ndv) * smoothstep(-0.25, 0.30, ndl);
   c += mix(baseCol * 0.6, sunWarm, 0.65) * (rim * rimStrength);
   float back = smoothstep(0.42, 0.78, dot(V, -L));
   c += (baseCol * vec3(1.3, 1.15, 0.55)) * sunWarm * (back * backGlow);
   return c / (vec3(1.0) + c * 0.16);
 }
 vec3 linearToScreen(vec3 c) {
   c = max(c, vec3(0.0));
   return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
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

   if (uToon > 0.5) {
     float leafy = smoothstep(0.02, 0.12, pigment.g - max(pigment.r, pigment.b));
     vec3 tint = mix(vec3(0.64, 0.58, 0.74), vec3(0.46, 0.62, 0.64), leafy);
     // raw like the realistic path: these colours are tuned without the screen conversion (it washed them out)
     return toonShade(pigment * mix(0.85, 1.0, ao), tint, mix(0.42, 0.22, leafy), mix(0.34, 0.30, leafy), N, L, V, uSunColor);
   }
   vec3 H = normalize(L + V);

   float ndl = dot(N, L);
   float ndv = clamp(abs(dot(N, V)), 0.001, 1.0);
   float ndh = max(dot(N, H), 0.0);

   // Wrapped sun diffuse with gentle terminator softness
   float wrapDiffuse = clamp((ndl + 0.42) / 1.42, 0.0, 1.0);
   wrapDiffuse = mix(wrapDiffuse * wrapDiffuse, wrapDiffuse, 0.55);

   // Hemisphere ambient with cooler shadows and warm bounce
   float hemi = 0.5 + 0.5 * N.y;
   vec3 coolShadowGround = uGroundColor * vec3(0.84, 0.90, 0.98);
   vec3 ambientTone = mix(coolShadowGround, uSkyColor, hemi) * ao;

   // Saturated subsurface scattering (light passing through chlorophyll / petal pigment)
   vec3 sssDir = normalize(L + N * 0.35);
   float forwardScatter = pow(clamp(dot(V, -sssDir), 0.0, 1.0), 3.0);
   float thinRimScatter = clamp(-ndl + 0.45, 0.0, 1.0) * 0.55 + forwardScatter * 0.95;
   vec3 sssTint = mix(pigment, pigment * pigment * 1.45 + vec3(0.08, 0.05, 0.0), 0.65);
   vec3 sss = sssTint * uSunColor * (thinRimScatter * translucency * 0.52);

   // Waxy cuticle dielectric specular (Schlick Fresnel F0 = 0.04)
   float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
   float shininess = mix(96.0, 8.0, clamp(roughness, 0.0, 1.0));
   float specNorm = (shininess + 8.0) / 25.1327;
   float spec = pow(ndh, shininess) * specNorm * max(ndl, 0.0) * specStrength * (0.35 + 0.65 * fresnel);

   // Velvety retro-reflective sheen on petals and buds
   float velvet = pow(1.0 - ndv, 2.8) * (0.35 + 0.65 * wrapDiffuse) * velvetStrength;
   vec3 sheenColor = mix(pigment * 1.25 + vec3(0.08), uSunColor, 0.38);

   // Subtle sky Fresnel grazing reflection on waxy leaves
   float skyRim = pow(1.0 - ndv, 3.5) * (0.25 + 0.75 * hemi) * specStrength * 0.22;

   vec3 direct = pigment * uSunColor * (wrapDiffuse * 0.68);
   vec3 indirect = pigment * ambientTone * 0.56;
   return indirect + direct + sss + uSunColor * spec + sheenColor * velvet + uSkyColor * skyRim;
 }
`;

/**
* Material for procedural stems, vines, branches, and tendrils.
*/
export function createTubeBotanicalMaterial(sharedUniforms) {
 return new THREE.ShaderMaterial({
   uniforms: {
     uGrowth: { value: 1.0 },
     uTime: sharedUniforms.uTime,
     uWindDir: sharedUniforms.uWindDir,
     uWindStrength: sharedUniforms.uWindStrength,
     uSunDirection: sharedUniforms.uSunDirection,
     uSunColor: sharedUniforms.uSunColor,
     uSkyColor: sharedUniforms.uSkyColor,
     uGroundColor: sharedUniforms.uGroundColor,
     uToon: { value: 0 }
   },
   vertexShader: /* glsl */ `
     attribute vec3 aSpinePos;
     attribute vec4 aGrowthCoord; // x: s, y: startWindow, z: endWindow, w: swayWeight
     attribute vec3 color;

     uniform float uGrowth;

     varying vec3 vColor;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying float vTipMargin;
     varying float vSpineS;
     varying float vAngle;
     varying float vPhase;

     ${COMMON_NORMAL_GLSL}
     ${COMMON_WIND_GLSL}

     void main() {
       float s = aGrowthCoord.x;
       float startW = aGrowthCoord.y;
       float endW = aGrowthCoord.z;
       float swayWeight = aGrowthCoord.w;
       float phaseSeed = uv.x;

       float localGrowth = clamp((uGrowth - startW) / max(0.0001, endW - startW), 0.0, 1.0);
       vTipMargin = localGrowth * 1.18 - s;

       float tipTaper = smoothstep(0.0, 0.14, vTipMargin);
       vec3 radialVec = position - aSpinePos;
       vec3 grownPos = aSpinePos + radialVec * tipTaper;

       vec4 worldSpine = modelMatrix * vec4(aSpinePos, 1.0);
       vec4 worldPos = modelMatrix * vec4(grownPos, 1.0);

       // uv.y = sway at the joint (side tubes move with their parent; 0 for main stems), fix 2026-11-27
       float cantileverFlex = uv.y + (s * s) * swayWeight;
       worldPos.xyz += computeBotanicalWindOffset(worldSpine.xyz, cantileverFlex, phaseSeed);

       vWorldNormal = transformNormalSafe(mat3(modelMatrix), normal);
       vViewDir = cameraPosition - worldPos.xyz;
       vSpineS = s;
       vPhase = phaseSeed;
       vec3 rn = length(radialVec) > 1e-5 ? normalize(radialVec) : normal;
       vAngle = atan(rn.z, rn.x);

       float freshTip = smoothstep(0.18, 0.0, max(0.0, vTipMargin));
       vColor = mix(color, color * vec3(1.12, 1.20, 0.90), freshTip * 0.50);

       gl_Position = projectionMatrix * viewMatrix * worldPos;
     }
   `,
   fragmentShader: /* glsl */ `
     precision highp float;

     varying vec3 vColor;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying float vTipMargin;
     varying float vSpineS;
     varying float vAngle;
     varying float vPhase;

     ${COMMON_FRAGMENT_LIGHT_GLSL}

     void main() {
       if (vTipMargin <= 0.0001) discard;

       // Longitudinal vascular fiber striations + subtle internode rings
       float fibers = sin(vAngle * 9.0 + vSpineS * 5.0 + vPhase * 3.1) * 0.5 + 0.5;
       float microFibers = sin(vAngle * 22.0 - vSpineS * 14.0) * 0.5 + 0.5;
       float nodeRing = pow(max(0.0, sin(vSpineS * 25.13 + vPhase * 2.0)), 14.0);

       // Ground contact AO at root (s near 0) and subtle shade under receptacle (s near 1)
       float rootAO = mix(0.62, 1.0, smoothstep(0.0, 0.18, vSpineS));
       float neckAO = mix(1.0, 0.86, smoothstep(0.90, 1.0, vSpineS));

       vec3 pigment = vColor * (0.90 + 0.14 * fibers + 0.06 * microFibers);
       pigment = mix(pigment, pigment * vec3(0.76, 0.82, 0.68), nodeRing * 0.35);

       vec3 finalColor = evaluateRealisticBotanicalLight(
         pigment,
         vWorldNormal,
         vViewDir,
         0.26,
         0.46,
         0.34,
         0.08,
         rootAO * neckAO
       );
       gl_FragColor = vec4(finalColor, 1.0);
     }
   `,
   side: THREE.DoubleSide
 });
}

/**
* Instanced material for petals, leaves, bells, buds, receptacles, and flower centers.
* Special shader modes encoded in aGrowthWindow.z:
*   > 0.0        : Standard petal/leaf unfurl angle
*   -1.5 .. -0.1 : Poppy petal (velvety dark eye blotch + pale halo)
*   < -1.5       : Orchid Labellum / Lip (golden throat callus + spotted freckle pattern)
*/
export function createInstancedFoliageMaterial(sharedUniforms, options = {}) {
 const { isLeaf = false, isCenter = false, translucency = 0.78 } = options;

 return new THREE.ShaderMaterial({
   uniforms: {
     uGrowth: { value: 1.0 },
     uTime: sharedUniforms.uTime,
     uWindDir: sharedUniforms.uWindDir,
     uWindStrength: sharedUniforms.uWindStrength,
     uSunDirection: sharedUniforms.uSunDirection,
     uSunColor: sharedUniforms.uSunColor,
     uSkyColor: sharedUniforms.uSkyColor,
     uGroundColor: sharedUniforms.uGroundColor,
     uToon: { value: 0 },
     uIsLeaf: { value: isLeaf ? 1.0 : 0.0 },
     uIsCenter: { value: isCenter ? 1.0 : 0.0 },
     uTranslucency: { value: translucency }
   },
   vertexShader: /* glsl */ `
     attribute vec3 aColorBase;
     attribute vec3 aColorTip;
     attribute vec4 aGrowthWindow; // x: startW, y: endW, z: encoded unfurlAngle, w: phaseSeed
     attribute vec4 aStemAnchor;   // xyz: exact parent stem node/apex position, w: exact node cantileverFlex

     uniform float uGrowth;

     varying vec3 vColorBase;
     varying vec3 vColorTip;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying vec2 vUv;
     varying float vLocalGrowth;
     varying float vStyleMode;
     varying float vPhase;

     ${COMMON_NORMAL_GLSL}
     ${COMMON_WIND_GLSL}

     void main() {
       float startW = aGrowthWindow.x;
       float endW = aGrowthWindow.y;
       float rawCode = aGrowthWindow.z;
       float phaseSeed = aGrowthWindow.w;

       vStyleMode = 0.0;
       float unfurlMaxAngle = abs(rawCode);
       if (rawCode < -1.5) {
         vStyleMode = 2.0; // Orchid lip
         unfurlMaxAngle = abs(rawCode) - 2.0;
       } else if (rawCode < -0.001) {
         vStyleMode = 1.0; // Poppy blotch
       }

       float g = clamp((uGrowth - startW) / max(0.0001, endW - startW), 0.0, 1.0);
       vLocalGrowth = g;

       float lenScale = smoothstep(0.0, 0.82, g);
       float widthScale = smoothstep(0.06, 1.0, g);
       float oneMinusG = 1.0 - smoothstep(0.05, 1.0, g);
       float curlFactor = oneMinusG * oneMinusG;

       vec3 localPos = vec3(
         position.x * widthScale,
         position.y * lenScale,
         position.z * lenScale
       );

       float theta = curlFactor * unfurlMaxAngle * (0.45 + 0.55 * uv.y);
       float c = cos(theta);
       float s = sin(theta);
       vec3 unfurledPos = vec3(
         localPos.x,
         localPos.y * c + localPos.z * s,
         -localPos.y * s + localPos.z * c
       );
       vec3 unfurledNormal = vec3(
         normal.x,
         normal.y * c + normal.z * s,
         -normal.y * s + normal.z * c
       );

       vec4 instancePos = instanceMatrix * vec4(unfurledPos, 1.0);
       vec4 worldPos = modelMatrix * instancePos;

       vec4 worldAnchor = modelMatrix * vec4(aStemAnchor.xyz, 1.0);
       vec3 primaryWind = computeBotanicalWindOffset(worldAnchor.xyz, aStemAnchor.w, phaseSeed);

       float tipFlutter = (uv.y * uv.y) * 0.14 * smoothstep(0.2, 1.0, g);
       vec3 secondaryWind = computeBotanicalWindOffset(worldPos.xyz, tipFlutter, phaseSeed + 1.7);

       worldPos.xyz += primaryWind + secondaryWind;

       mat3 combinedMat = mat3(modelMatrix) * mat3(instanceMatrix);
       vWorldNormal = transformNormalSafe(combinedMat, unfurledNormal);
       vViewDir = cameraPosition - worldPos.xyz;
       vColorBase = aColorBase;
       vColorTip = aColorTip;
       vUv = uv;
       vPhase = phaseSeed;

       gl_Position = projectionMatrix * viewMatrix * worldPos;
     }
   `,
   fragmentShader: /* glsl */ `
     precision highp float;

     uniform float uIsLeaf;
     uniform float uIsCenter;
     uniform float uTranslucency;

     varying vec3 vColorBase;
     varying vec3 vColorTip;
     varying vec3 vWorldNormal;
     varying vec3 vViewDir;
     varying vec2 vUv;
     varying float vLocalGrowth;
     varying float vStyleMode;
     varying float vPhase;

     ${COMMON_FRAGMENT_LIGHT_GLSL}

     void main() {
       if (vLocalGrowth <= 0.001) discard;

       float distFromCenter = abs(vUv.x - 0.5) * 2.0;
       float gradientT = clamp(vUv.y * 0.85 + distFromCenter * 0.15, 0.0, 1.0);
       vec3 pigment = mix(vColorBase, vColorTip, gradientT);

       float roughness = 0.52;
       float specStrength = 0.25;
       float velvetStrength = 0.24;
       float localTranslucency = uTranslucency;
       float ao = 1.0;

       if (uIsCenter > 0.5) {
         // Phyllotaxis-like disc floret bumps + sunlit golden pollen ring + deeper center core
         float spiralA = sin(vUv.x * 50.26 + vUv.y * 28.0);
         float spiralB = sin(vUv.x * 31.41 - vUv.y * 36.0);
         float florets = smoothstep(-0.3, 0.85, spiralA * spiralB);
         float pollenRing = smoothstep(0.32, 0.78, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
         float coreDip = smoothstep(0.0, 0.45, vUv.y);

         pigment = mix(vColorBase * 0.80, vColorTip, 0.30 + 0.70 * coreDip);
         pigment += vec3(0.24, 0.17, 0.03) * (pollenRing * 0.85 + florets * 0.30);
         ao = mix(0.76, 1.05, 0.35 + 0.65 * florets);
         roughness = 0.78;
         specStrength = 0.08;
         velvetStrength = 0.32;
         localTranslucency = 0.25;
       } else if (uIsLeaf > 0.5) {
         // Botanical leaf anatomy: central midrib + angled lateral pinnate veins + waxy cuticle
         float midrib = exp(-distFromCenter * 10.0) * (1.0 - vUv.y * 0.45);
         float veinCoord = (vUv.y * 10.5 - distFromCenter * 3.8);
         float lateralVeins = pow(max(0.0, sin(veinCoord * 3.14159)), 10.0)
                            * smoothstep(0.04, 0.22, distFromCenter)
                            * (1.0 - smoothstep(0.75, 1.0, distFromCenter))
                            * (1.0 - vUv.y * 0.35);
         float veinMask = clamp(midrib + lateralVeins * 0.65, 0.0, 1.0);

         // Slightly darker chlorophyll in inter-vein cells, paler yellow-green along veins
         pigment *= mix(0.93, 1.06, 1.0 - lateralVeins * 0.4);
         pigment = mix(pigment, vColorTip * vec3(1.12, 1.16, 0.94), veinMask * 0.48);

         // Petiole base AO + sunlit margin translucency
         ao = mix(0.72, 1.0, smoothstep(0.0, 0.24, vUv.y)) * (0.94 + 0.06 * (1.0 - lateralVeins));
         roughness = mix(0.32, 0.56, veinMask);
         specStrength = mix(0.52, 0.22, veinMask);
         velvetStrength = 0.06;
         localTranslucency = uTranslucency * (0.85 + 0.35 * distFromCenter);
       } else if (vStyleMode > 1.5) {
         // Orchid Labellum: golden ribbed throat callus + organic freckle clusters
         float throatZone = (1.0 - smoothstep(0.14, 0.66, vUv.y)) * (1.0 - distFromCenter * 0.62);
         vec3 goldenThroat = vec3(0.98, 0.80, 0.24);
         pigment = mix(pigment, goldenThroat, throatZone * 0.85);

         float ribs = pow(abs(sin((vUv.x - 0.5) * 34.0 + vUv.y * 3.0)), 10.0) * throatZone;
         pigment = mix(pigment, vColorBase * vec3(0.72, 0.22, 0.35), ribs * 0.45);

         vec2 cell = floor(vUv * vec2(26.0, 22.0));
         vec2 f = fract(vUv * vec2(26.0, 22.0)) - 0.5;
         float rnd = hash12(cell + vPhase);
         float spot = (1.0 - smoothstep(0.14, 0.28, length(f))) * step(0.68, rnd) * throatZone;
         pigment = mix(pigment, vColorBase * vec3(0.48, 0.10, 0.28), spot * 0.82);

         ao = mix(0.76, 1.0, smoothstep(0.0, 0.28, vUv.y));
         roughness = 0.44;
         specStrength = 0.26;
         velvetStrength = 0.34;
       } else if (vStyleMode > 0.5) {
         // Poppy petal: crinkly silk pleats + feathery velvety eye blotch
         float pleats = sin((vUv.x - 0.5) * 26.0 + sin(vUv.y * 7.0) * 0.6) * 0.5 + 0.5;
         float blotchNoise = sin(vUv.x * 38.0 + vPhase * 5.0) * 0.06;
         float blotchCoord = vUv.y * 2.65 + distFromCenter * 0.42 + blotchNoise;
         float blotchMask = 1.0 - smoothstep(0.36, 0.64, blotchCoord);
         float halo = smoothstep(0.34, 0.50, blotchCoord) * (1.0 - smoothstep(0.50, 0.72, blotchCoord));

         pigment *= 0.94 + 0.11 * pleats * vUv.y;
         vec3 darkEye = vColorBase * vec3(0.20, 0.10, 0.14);
         pigment = mix(pigment, vColorTip * 1.18, halo * 0.42);
         pigment = mix(pigment, darkEye, blotchMask * 0.88);

         ao = mix(0.74, 1.0, smoothstep(0.0, 0.30, vUv.y));
         roughness = mix(0.42, 0.74, blotchMask);
         specStrength = mix(0.32, 0.08, blotchMask);
         velvetStrength = mix(0.28, 0.46, blotchMask);
       } else {
         // Standard petals/tepals: delicate radiating petal striations + cupped throat depth + thin bright edge
         float radialLines = sin((vUv.x - 0.5) * (18.0 + vUv.y * 12.0) + vPhase * 2.0) * 0.5 + 0.5;
         float fineVein = smoothstep(0.72, 0.98, radialLines) * smoothstep(0.05, 0.35, vUv.y) * (1.0 - vUv.y * 0.35);
         pigment = mix(pigment, vColorBase * 0.90, fineVein * 0.16);
         pigment *= 0.96 + 0.07 * radialLines;

         // Subtle luminous nectar guide near base & extra thin-edge translucency
         float throatWarmth = (1.0 - smoothstep(0.0, 0.36, vUv.y)) * (1.0 - distFromCenter * 0.5);
         pigment += vec3(0.10, 0.08, 0.01) * throatWarmth;

         ao = mix(0.78, 1.0, smoothstep(0.0, 0.25, vUv.y));
         roughness = 0.46;
         specStrength = 0.24;
         velvetStrength = 0.30;
         localTranslucency = uTranslucency * (0.80 + 0.35 * max(distFromCenter, vUv.y));
       }

       vec3 finalColor = evaluateRealisticBotanicalLight(
         pigment,
         vWorldNormal,
         vViewDir,
         localTranslucency,
         roughness,
         specStrength,
         velvetStrength,
         ao
       );
       gl_FragColor = vec4(finalColor, 1.0);
     }
   `,
   side: THREE.DoubleSide
 });
}
