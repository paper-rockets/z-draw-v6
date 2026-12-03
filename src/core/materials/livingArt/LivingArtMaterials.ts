import * as THREE from 'three';

// ============================================================================
// 1. TYPES & INTERFACES
// ============================================================================

export interface WatercolorUniforms {
  [uniform: string]: THREE.IUniform<any>;
  uPaperTexture: THREE.IUniform<THREE.Texture>;
  uPigmentDensity: THREE.IUniform<number>;
  uBleedRoughness: THREE.IUniform<number>;
  uBaseColor: THREE.IUniform<THREE.Color>;
  uDarkPigmentColor: THREE.IUniform<THREE.Color>;
  uPaperScale: THREE.IUniform<number>;
  uGranulationStrength: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
}

export interface WatercolorMaterialOptions {
  uPaperTexture?: THREE.Texture;
  uPigmentDensity?: number;
  uBleedRoughness?: number;
  baseColor?: THREE.ColorRepresentation;
  darkPigmentColor?: THREE.ColorRepresentation;
  paperScale?: number;
  granulationStrength?: number;
  opacity?: number;
  side?: THREE.Side;
}

export interface ImpastoUniforms {
  [uniform: string]: THREE.IUniform<any>;
  uBristleDensity: THREE.IUniform<number>;
  uRidgeHeight: THREE.IUniform<number>;
  uWetness: THREE.IUniform<number>;
  uBaseColor: THREE.IUniform<THREE.Color>;
  uCavityColor: THREE.IUniform<THREE.Color>;
  uSpecularColor: THREE.IUniform<THREE.Color>;
  uLightDirection: THREE.IUniform<THREE.Vector3>;
  uAmbientIntensity: THREE.IUniform<number>;
}

export interface ImpastoMaterialOptions {
  uBristleDensity?: number;
  uRidgeHeight?: number;
  uWetness?: number;
  baseColor?: THREE.ColorRepresentation;
  cavityColor?: THREE.ColorRepresentation;
  specularColor?: THREE.ColorRepresentation;
  lightDirection?: THREE.Vector3;
  ambientIntensity?: number;
  side?: THREE.Side;
}

export interface HolographicUniforms {
  [uniform: string]: THREE.IUniform<any>;
  uRainbowSpread: THREE.IUniform<number>;
  uFoilBrightness: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
  uBaseMetalColor: THREE.IUniform<THREE.Color>;
  uFresnelPower: THREE.IUniform<number>;
  uGratingDensity: THREE.IUniform<number>;
  uLightDirection: THREE.IUniform<THREE.Vector3>;
}

export interface HolographicMaterialOptions {
  uRainbowSpread?: number;
  uFoilBrightness?: number;
  uTime?: number;
  baseMetalColor?: THREE.ColorRepresentation;
  fresnelPower?: number;
  gratingDensity?: number;
  lightDirection?: THREE.Vector3;
  side?: THREE.Side;
}

export type WatercolorShaderMaterial = THREE.ShaderMaterial & {
  uniforms: WatercolorUniforms;
};

export type ImpastoShaderMaterial = THREE.ShaderMaterial & {
  uniforms: ImpastoUniforms;
};

export type HolographicShaderMaterial = THREE.ShaderMaterial & {
  uniforms: HolographicUniforms;
};

// ============================================================================
// 2. PROCEDURAL COLD-PRESS PAPER FALLBACK TEXTURE
// ============================================================================

let cachedDefaultPaperTexture: THREE.DataTexture | null = null;

/**
 * Generates a tileable 256x256 procedural cold-press watercolor paper height/grain map
 * so createWatercolorMaterial() works out-of-the-box without external assets.
 */
export function createDefaultPaperTexture(size = 256): THREE.DataTexture {
  if (cachedDefaultPaperTexture) {
    return cachedDefaultPaperTexture;
  }

  const data = new Uint8Array(size * size * 4);

  const hash = (x: number, y: number): number => {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return h - Math.floor(h);
  };

  const tileableNoise = (nx: number, ny: number, period: number): number => {
    const x0 = Math.floor(nx) % period;
    const y0 = Math.floor(ny) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;

    const fx = nx - Math.floor(nx);
    const fy = ny - Math.floor(ny);
    const ux = fx * fx * (3.0 - 2.0 * fx);
    const uy = fy * fy * (3.0 - 2.0 * fy);

    const n00 = hash(x0, y0);
    const n10 = hash(x1, y0);
    const n01 = hash(x0, y1);
    const n11 = hash(x1, y1);

    const nx0 = n00 + ux * (n10 - n00);
    const nx1 = n01 + ux * (n11 - n01);
    return nx0 + uy * (nx1 - nx0);
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;

      // Multi-octave cellular + fibrous grain simulation
      const n1 = tileableNoise(u * 16, v * 16, 16) * 0.5;
      const n2 = tileableNoise(u * 32, v * 32, 32) * 0.25;
      const n3 = tileableNoise(u * 64, v * 64, 64) * 0.15;
      const n4 = tileableNoise(u * 128, v * 128, 128) * 0.1;

      // Cross-linked linen/cotton fiber directional weave
      const fiberX = Math.sin(u * Math.PI * 48.0 + n2 * 6.0) * 0.04;
      const fiberY = Math.cos(v * Math.PI * 48.0 + n1 * 6.0) * 0.04;

      const heightVal = Math.min(1.0, Math.max(0.0, n1 + n2 + n3 + n4 + fiberX + fiberY));
      const byteVal = Math.floor(heightVal * 255);

      const idx = (y * size + x) * 4;
      data[idx] = byteVal;     // R: Macro paper height (peaks vs valleys)
      data[idx + 1] = Math.floor(Math.min(1.0, Math.max(0.0, n3 * 3.5 + n4 * 4.0)) * 255); // G: Micro fiber tooth
      data[idx + 2] = Math.floor(Math.min(1.0, Math.max(0.0, 1.0 - heightVal)) * 255);     // B: Inverted absorption cavity
      data[idx + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;

  cachedDefaultPaperTexture = texture;
  return texture;
}

// ============================================================================
// 3. SHADER 1: WATERCOLOR BLEED & PAPER SOAK (GLSL 3.0 ES)
// ============================================================================

export const WATERCOLOR_VERTEX_SHADER = /* glsl */ `
precision highp float;

out vec2 vUv;
out vec3 vPaperPosition;
out vec3 vPaperNormal;

void main() {
  vUv = uv;
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vPaperPosition = position;
  vPaperNormal = normal;

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const WATERCOLOR_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uPaperTexture;
uniform float uPigmentDensity;
uniform float uBleedRoughness;
uniform vec3 uBaseColor;
uniform vec3 uDarkPigmentColor;
uniform float uPaperScale;
uniform float uGranulationStrength;
uniform float uOpacity;

in vec2 vUv;
in vec3 vPaperPosition;
in vec3 vPaperNormal;

out vec4 fragColor;

// --- 2D Simplex Noise (Ashima / Gustavson) ---
vec3 mod289(vec3 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}

vec2 mod289(vec2 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}

vec3 permute(vec3 x) {
  return mod289(((x * 34.0) + 10.0) * x);
}

float snoise(vec2 v) {
  const vec4 C = vec4(
    0.211324865405187,  // (3.0 - sqrt(3.0)) / 6.0
    0.366025403784439,  // 0.5 * (sqrt(3.0) - 1.0)
    -0.577350269189626, // -1.0 + 2.0 * C.x
    0.024390243902439   // 1.0 / 41.0
  );

  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);

  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;

  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));

  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;

  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;

  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);

  vec3 g;
  g.x  = a0.x  * x0.x  + h.x  * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

// --- Fractal Brownian Motion (fBm) for Soft Wet Bleed ---
float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  float frequency = 1.0;
  mat2 rot = mat2(cos(0.5), sin(0.5), -sin(0.5), cos(0.5));
  for (int i = 0; i < 4; i++) {
    value += amplitude * snoise(p * frequency);
    p = rot * p * 2.02 + vec2(13.7, 9.2);
    amplitude *= 0.5;
  }
  return value;
}

// --- Saturation & Darkening Helper for Wet Pigment Rim ---
vec3 boostSaturation(vec3 rgb, float adjustment) {
  const vec3 W = vec3(0.2125, 0.7154, 0.0721);
  vec3 intensity = vec3(dot(rgb, W));
  return clamp(mix(intensity, rgb, adjustment), 0.0, 1.0);
}

void main() {
  // --------------------------------------------------------------------------
  // 3. Soft Wet Bleed: Low-frequency fBm coordinate jittering
  // --------------------------------------------------------------------------
  // Geometry stores width in U and distance along the stroke in V.
  // Use object-space paper coordinates so long strokes do not stretch grain into stripes.
  vec2 bleedUv = vec2(dot(vPaperPosition, vec3(0.73, 0.35, 0.59)),
                      dot(vPaperPosition, vec3(-0.42, 0.91, 0.18)));
  float lowFreqBleed = fbm(bleedUv * 6.0);
  float fineEdgeJitter = snoise(bleedUv * 28.0) * 0.35;
  float bleedJitter  = (lowFreqBleed + fineEdgeJitter) * uBleedRoughness * 0.14;

  // Apply organic fBm warp to the lateral ribbon coordinate
  vec2 warpedUv = vUv;
  warpedUv.x = clamp(vUv.x + bleedJitter, 0.0, 1.0);

  // --------------------------------------------------------------------------
  // 1. Edge Darkening (Pigment Pooling / Coffee-Ring Effect)
  // --------------------------------------------------------------------------
  float centerDist = abs(warpedUv.x - 0.5) * 2.0;

  // Core requirement equation: edgeFactor = smoothstep(0.60, 0.98, abs(uv.x - 0.5) * 2.0)
  float edgeFactor = smoothstep(0.60, 0.98, centerDist);

  // Pool pigment at the longitudinal ends (V near 0.0 or 1.0)
  float tipDist = abs(vUv.y - 0.5) * 2.0;
  float tipPooling = smoothstep(0.78, 0.98, tipDist) * 0.45;
  float combinedEdgeFactor = clamp(max(edgeFactor, tipPooling), 0.0, 1.0);

  // Darken and saturate base color along the rim:
  // Color = mix(BaseColor, DarkPigmentColor, edgeFactor * 0.65)
  vec3 saturatedDarkPigment = boostSaturation(uDarkPigmentColor, 1.35);
  float poolingWeight = clamp(combinedEdgeFactor * 0.65 * uPigmentDensity, 0.0, 1.0);
  vec3 Color = mix(uBaseColor, saturatedDarkPigment, poolingWeight);

  // --------------------------------------------------------------------------
  // 2. Paper Fiber Interaction (Texture + Procedural Simplex Grain)
  // --------------------------------------------------------------------------
  // Triplanar paper keeps the same grain scale on sheets, models and air ribbons.
  // A single XY projection collapses to lines on upright/edge-on strokes.
  vec3 paperPosition = vPaperPosition * uPaperScale;
  vec3 paperWeights = pow(abs(normalize(vPaperNormal)), vec3(4.0));
  paperWeights /= max(dot(paperWeights, vec3(1.0)), 0.0001);
  float paperHeight = dot(vec3(texture(uPaperTexture, paperPosition.yz).r,
                               texture(uPaperTexture, paperPosition.xz).r,
                               texture(uPaperTexture, paperPosition.xy).r), paperWeights);
  float procGrain = 0.5 + 0.5 * snoise(bleedUv * uPaperScale * 18.0);
  float paperPeak = mix(paperHeight, procGrain, 0.35); // 1.0 = peak, 0.0 = valley
  float paperValley = 1.0 - paperPeak;

  // Pigment settles into paper valleys (granulation) and skims across paper peaks
  float granulation = mix(1.0, paperValley * 1.65, uGranulationStrength);
  float opticalThickness = uPigmentDensity * granulation * (0.75 + 0.55 * combinedEdgeFactor);

  // Beer-Lambert transmittance over warm white watercolor paper
  vec3 warmPaperColor = vec3(0.98, 0.965, 0.93);
  vec3 absorptionCoeff = max(vec3(0.05), 1.0 - Color);
  vec3 transmittedColor = exp(-absorptionCoeff * opticalThickness * 2.4);
  vec3 finalColor = mix(warmPaperColor, Color * transmittedColor, clamp(opticalThickness * 0.85, 0.0, 1.0));

  // Extra dark pigment accumulation in deep paper valleys along the drying edge
  finalColor = mix(finalColor, saturatedDarkPigment * 0.75, combinedEdgeFactor * paperValley * 0.35);

  // Soft organic boundary alpha with dry-brush paper peak breakup at the outer rim
  float outerBoundary = 1.0 - smoothstep(0.88 - uBleedRoughness * 0.12, 0.995, centerDist + paperPeak * 0.08 * uBleedRoughness);
  float fiberAlphaMod = mix(0.72, 1.0, paperValley * 0.6 + combinedEdgeFactor * 0.4);
  float finalAlpha = clamp(outerBoundary * fiberAlphaMod * uOpacity, 0.0, 1.0);

  if (finalAlpha < 0.01) {
    discard;
  }

  fragColor = vec4(finalColor, finalAlpha);
}
`;

// ============================================================================
// 4. SHADER 2: THICK OIL PAINT & IMPASTO (GLSL 3.0 ES)
// ============================================================================

export const IMPASTO_VERTEX_SHADER = /* glsl */ `
precision highp float;

uniform float uBristleDensity;
uniform float uRidgeHeight;

out vec2 vUv;
out vec3 vWorldPosition;
out vec3 vWorldNormal;
out float vBristleHeight;

// Procedural multi-frequency bristle profile for physical silhouette relief
float computeBristleProfile(vec2 strokeUv, float density) {
  float primaryFurrow   = sin(strokeUv.y * density);
  float secondaryFurrow = sin(strokeUv.y * density * 2.37 + 1.4) * 0.45;
  float microBristle    = cos(strokeUv.y * density * 5.13 - strokeUv.x * 4.0) * 0.2;
  float knifeChatter    = sin(strokeUv.x * 35.0 + primaryFurrow * 0.5) * 0.15;

  // Ridges pile up thicker along the outer borders of the palette knife / brush
  float edgePile = smoothstep(0.65, 0.92, abs(strokeUv.y - 0.5) * 2.0) * 0.45;

  return (primaryFurrow + secondaryFurrow + microBristle + knifeChatter) * 0.5 + edgePile;
}

void main() {
  vUv = uv;
  float bristleProfile = computeBristleProfile(uv, uBristleDensity);
  vBristleHeight = bristleProfile;

  // Displace vertices along surface normal for a low ridge relief (6 cm made the line a zig-zag of spikes)
  vec3 displacedPosition = position + normal * (bristleProfile * uRidgeHeight * 0.004);

  vec4 worldPos = modelMatrix * vec4(displacedPosition, 1.0);
  vWorldPosition = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const IMPASTO_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uBristleDensity;
uniform float uRidgeHeight;
uniform float uWetness;
uniform vec3 uBaseColor;
uniform vec3 uCavityColor;
uniform vec3 uSpecularColor;
uniform vec3 uLightDirection;
uniform float uAmbientIntensity;

in vec2 vUv;
in vec3 vWorldPosition;
in vec3 vWorldNormal;
in float vBristleHeight;

out vec4 fragColor;

const float PI = 3.14159265359;

// Construct cotangent frame from screen-space derivatives (works without tangent attribute)
mat3 cotangentFrame(vec3 N, vec3 p, vec2 uv) {
  vec3 dp1 = dFdx(p);
  vec3 dp2 = dFdy(p);
  vec2 duv1 = dFdx(uv);
  vec2 duv2 = dFdy(uv);

  vec3 dp2perp = cross(dp2, N);
  vec3 dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;

  float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-8);
  return mat3(T * invmax, B * invmax, N);
}

// Cook-Torrance GGX Normal Distribution Function
float distributionGGX(vec3 N, vec3 H, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float NdotH = max(dot(N, H), 0.0);
  float NdotH2 = NdotH * NdotH;

  float num = a2;
  float denom = (NdotH2 * (a2 - 1.0) + 1.0);
  denom = PI * denom * denom;

  return num / max(denom, 1e-6);
}

// Smith's Schlick-GGX Geometry Function
float geometrySchlickGGX(float NdotV, float roughness) {
  float r = (roughness + 1.0);
  float k = (r * r) / 8.0;
  return NdotV / max(NdotV * (1.0 - k) + k, 1e-6);
}

float geometrySmith(vec3 N, vec3 V, vec3 L, float roughness) {
  float NdotV = max(dot(N, V), 0.0);
  float NdotL = max(dot(N, L), 0.0);
  return geometrySchlickGGX(NdotV, roughness) * geometrySchlickGGX(NdotL, roughness);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPosition);
  vec3 L = normalize(uLightDirection);
  vec3 H = normalize(V + L);

  // --------------------------------------------------------------------------
  // 1. Brush-Bristle Micro-Normals
  // --------------------------------------------------------------------------
  // Required longitudinal anisotropic normal streak perturbation:
  // N_bristle = normalize(N + vec3(0.0, sin(uv.x * 80.0) * 0.25, 0.0))
  vec3 N_longitudinal = normalize(N + vec3(0.0, sin(vUv.x * 80.0) * 0.25 * uRidgeHeight, 0.0));

  // Combine with tangent-space lateral bristle ridges and palette-knife marks
  mat3 TBN = cotangentFrame(N_longitudinal, vWorldPosition, vUv);
  float density = uBristleDensity;

  float dHeightDy = (
    cos(vUv.y * density) * 1.0 +
    cos(vUv.y * density * 2.37 + 1.4) * 0.85 -
    sin(vUv.y * density * 5.13 - vUv.x * 4.0) * 0.55
  ) * uRidgeHeight;

  float dHeightDx = cos(vUv.x * 80.0) * 0.25 * uRidgeHeight;

  vec3 tangentPerturbation = normalize(vec3(-dHeightDx * 0.45, -dHeightDy * 0.65, 1.0));
  vec3 N_bristle = normalize(TBN * tangentPerturbation);

  // --------------------------------------------------------------------------
  // 2. Impasto Ridge Specular (Cook-Torrance + Crisp Wet Glints)
  // --------------------------------------------------------------------------
  // Base roughness centered at tight 0.15 as specified, modulated by uWetness
  float baseRoughness = mix(0.38, 0.15, clamp(uWetness, 0.0, 1.0));
  // Ridge peaks are smoother (burnished by palette knife); deep valleys are slightly rougher
  float heightNorm = clamp(vBristleHeight * 0.5 + 0.5, 0.0, 1.0);
  float roughness = clamp(baseRoughness * mix(1.25, 0.75, heightNorm), 0.05, 0.95);

  float NDF = distributionGGX(N_bristle, H, roughness);
  float G   = geometrySmith(N_bristle, V, L, roughness);
  vec3 F0   = vec3(mix(0.04, 0.075, uWetness)); // Linseed oil medium refractive index (~1.48)
  vec3 F    = fresnelSchlick(max(dot(H, V), 0.0), F0);

  float NdotL = max(dot(N_bristle, L), 0.0);
  float NdotV = max(dot(N_bristle, V), 0.0);

  vec3 numerator = NDF * G * F;
  float denominator = 4.0 * NdotV * NdotL + 0.0001;
  vec3 cookTorranceSpec = (numerator / denominator) * uSpecularColor * NdotL * (1.2 + uWetness * 1.5);

  // Secondary tight Blinn-Phong wet clearcoat glint on raised ridge crests
  float shininess = mix(48.0, 180.0, uWetness);
  float blinnSpec = pow(max(dot(N_bristle, H), 0.0), shininess) * smoothstep(0.35, 0.85, heightNorm);
  vec3 totalSpecular = cookTorranceSpec + uSpecularColor * blinnSpec * (0.45 * uWetness);

  // --------------------------------------------------------------------------
  // 3. Thick Paint Shadow Cavities (Micro-Cavity Self-Shadowing Occlusion)
  // --------------------------------------------------------------------------
  float microGroove = 0.5 + 0.5 * sin(vUv.y * density);
  float secondGroove = 0.5 + 0.5 * sin(vUv.y * density * 2.37 + 1.4);
  float rawCavity = clamp(microGroove * 0.65 + secondGroove * 0.35, 0.0, 1.0);

  // Deepen crevices based on ridge height and grazing light angle (horizon self-shadowing)
  float lightGrazingShadow = smoothstep(-0.2, 0.65, dot(N, L));
  float cavityOcclusion = mix(1.0, pow(rawCavity, 1.45) * (0.55 + 0.45 * lightGrazingShadow), clamp(uRidgeHeight * 0.85, 0.0, 1.0));

  // Rich subsurface pigment shift in deep oil paint crevices
  vec3 pigmentAlbedo = mix(uCavityColor, uBaseColor, cavityOcclusion);

  // Wrap diffuse lighting for thick translucent linseed oil pigment suspension
  float wrapNdotL = max(0.0, (dot(N_bristle, L) + 0.25) / 1.25);
  vec3 kD = vec3(1.0) - F;
  vec3 diffuse = kD * pigmentAlbedo * (uAmbientIntensity + (1.0 - uAmbientIntensity) * wrapNdotL);

  // Self-shadowing attenuation on specular inside deep bristle valleys
  float specHorizonOcclusion = smoothstep(0.15, 0.65, rawCavity);
  vec3 finalColor = diffuse * cavityOcclusion + totalSpecular * specHorizonOcclusion;

  fragColor = vec4(finalColor, 1.0);
}
`;

// ============================================================================
// 5. SHADER 3: HOLOGRAPHIC & IRIDESCENT FOIL (GLSL 3.0 ES)
// ============================================================================

export const HOLOGRAPHIC_VERTEX_SHADER = /* glsl */ `
precision highp float;

out vec2 vUv;
out vec3 vWorldPosition;
out vec3 vWorldNormal;

void main() {
  vUv = uv;
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPosition = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const HOLOGRAPHIC_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uRainbowSpread;
uniform float uFoilBrightness;
uniform float uTime;
uniform vec3 uBaseMetalColor;
uniform float uFresnelPower;
uniform float uGratingDensity;
uniform vec3 uLightDirection;

in vec2 vUv;
in vec3 vWorldPosition;
in vec3 vWorldNormal;

out vec4 fragColor;

const float TWO_PI = 6.28318530718;

// High-frequency metallic micro-flake hash for holographic sticker sparkle
float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPosition);
  vec3 L = normalize(uLightDirection);

  // Subtle micro-diffraction grating normal ripple along the foil surface
  // Fade the ripple and the glitter out when one pixel covers a whole ripple / cell (thin or far lines),
  // otherwise they alias into noisy stripes and blocks.
  float uvStep = max(fwidth(vUv.x), fwidth(vUv.y));
  float gratingFade = 1.0 - smoothstep(0.25, 1.0, uvStep * uGratingDensity);
  float flakeFade = 1.0 - smoothstep(0.15, 0.6, uvStep * 160.0);
  float gratingWave = sin(vUv.x * uGratingDensity + vUv.y * (uGratingDensity * 0.5)) * 0.04 * gratingFade;
  vec3 N_foil = normalize(N + vec3(gratingWave, -gratingWave, 0.0));

  // --------------------------------------------------------------------------
  // 1. Thin-Film Optical Interference
  // --------------------------------------------------------------------------
  // Evaluate view-angle dot product: cos(theta) = clamp(N . V, 0.0, 1.0)
  float cosTheta = clamp(dot(N_foil, V), 0.0, 1.0);

  // --------------------------------------------------------------------------
  // 2. Spectral Hue Shifting
  // --------------------------------------------------------------------------
  // Map the view incidence angle directly across the full rainbow spectral wavelength:
  // Hue = fract(cos(theta) * 1.5 + uv.x * 0.5 + uTime * 0.1)
  float Hue = fract(cosTheta * 1.5 * uRainbowSpread + vUv.x * 0.5 + uTime * 0.1);

  // Convert hue to RGB using standard smooth cosine spectrum:
  // SpectralColor = 0.5 + 0.5 * cos(2pi * (Hue + vec3(0.0, 0.33, 0.67)))
  vec3 SpectralColor = 0.5 + 0.5 * cos(TWO_PI * (Hue + vec3(0.0, 0.33, 0.67)));

  // Second harmonic interference order for extra pearlescent depth
  float secondOrderHue = fract(cosTheta * 2.75 * uRainbowSpread - vUv.y * 0.35 + uTime * 0.07);
  vec3 secondOrderSpectrum = 0.5 + 0.5 * cos(TWO_PI * (secondOrderHue + vec3(0.0, 0.33, 0.67)));
  vec3 ThinFilmIridescence = mix(SpectralColor, secondOrderSpectrum, 0.25);

  // --------------------------------------------------------------------------
  // 3. Metallic Fresnel Blend
  // --------------------------------------------------------------------------
  // Reflective chrome/gold base with anisotropic studio environment reflection
  vec3 R = reflect(-V, N_foil);
  float envHorizon = 0.5 + 0.5 * sin(R.y * 4.5 + R.x * 2.5);
  float envBand    = smoothstep(0.35, 0.95, envHorizon);
  vec3 metallicBase = uBaseMetalColor * (0.45 + 0.95 * envBand);

  // Crisp directional specular highlight on metallic foil
  vec3 H = normalize(V + L);
  float foilSpec = pow(max(dot(N_foil, H), 0.0), 96.0);

  // Sharp Schlick Fresnel rim
  vec3 F0 = mix(vec3(0.85), uBaseMetalColor, 0.7);
  float schlickRim = pow(clamp(1.0 - cosTheta, 0.0, 1.0), uFresnelPower);
  vec3 fresnelTerm = F0 + (1.0 - F0) * schlickRim;

  // Holographic micro-glitter sparkle when viewing angle aligns with micro-facets
  vec2 flakeCell = floor(vUv * vec2(160.0, 40.0));
  float flakePhase = hash21(flakeCell);
  float sparkle = pow(max(0.0, sin(flakePhase * TWO_PI + cosTheta * 14.0 + uTime * 2.5)), 24.0) * 0.45 * flakeFade;

  // Blend spectral shimmer over the reflective chrome/gold base using Fresnel and grazing angle
  float iridescenceMask = clamp(0.35 + schlickRim * 0.85 + envBand * 0.25, 0.0, 1.0);
  vec3 compositeFoil = mix(metallicBase, ThinFilmIridescence * fresnelTerm, iridescenceMask);

  // Add metallic specular glint, micro-sparkle, and brightness multiplier
  vec3 finalColor = (compositeFoil + foilSpec * ThinFilmIridescence + sparkle * SpectralColor) * uFoilBrightness;

  fragColor = vec4(finalColor, 1.0);
}
`;

// ============================================================================
// 6. MATERIAL FACTORY FUNCTIONS
// ============================================================================

/**
 * Creates Shader 1: Watercolor Bleed & Paper Soak (WatercolorMaterial)
 */
export function createWatercolorMaterial(
  options: WatercolorMaterialOptions = {}
): WatercolorShaderMaterial {
  const baseColor = new THREE.Color(options.baseColor ?? 0x2b7bba);
  const defaultDarkPigment = baseColor.clone().multiplyScalar(0.45);
  const darkPigmentColor =
    options.darkPigmentColor !== undefined
      ? new THREE.Color(options.darkPigmentColor)
      : defaultDarkPigment;

  const uniforms: WatercolorUniforms = {
    uPaperTexture: { value: options.uPaperTexture ?? createDefaultPaperTexture() },
    uPigmentDensity: { value: options.uPigmentDensity ?? 1.15 },
    uBleedRoughness: { value: options.uBleedRoughness ?? 0.65 },
    uBaseColor: { value: baseColor },
    uDarkPigmentColor: { value: darkPigmentColor },
    uPaperScale: { value: options.paperScale ?? 0.35 },
    uGranulationStrength: { value: options.granulationStrength ?? 0.7 },
    uOpacity: { value: options.opacity ?? 0.92 },
  };

  return new THREE.ShaderMaterial({
    name: 'WatercolorMaterial',
    glslVersion: THREE.GLSL3,
    vertexShader: WATERCOLOR_VERTEX_SHADER,
    fragmentShader: WATERCOLOR_FRAGMENT_SHADER,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: options.side ?? THREE.DoubleSide,
  }) as WatercolorShaderMaterial;
}

/**
 * Creates Shader 2: Thick Oil Paint & Impasto (ImpastoOilMaterial)
 */
export function createImpastoMaterial(
  options: ImpastoMaterialOptions = {}
): ImpastoShaderMaterial {
  const baseColor = new THREE.Color(options.baseColor ?? 0xe64825);
  const defaultCavityColor = baseColor.clone().multiplyScalar(0.32);
  const cavityColor =
    options.cavityColor !== undefined
      ? new THREE.Color(options.cavityColor)
      : defaultCavityColor;

  const uniforms: ImpastoUniforms = {
    uBristleDensity: { value: options.uBristleDensity ?? 85.0 },
    uRidgeHeight: { value: options.uRidgeHeight ?? 1.0 },
    uWetness: { value: options.uWetness ?? 0.85 },
    uBaseColor: { value: baseColor },
    uCavityColor: { value: cavityColor },
    uSpecularColor: { value: new THREE.Color(options.specularColor ?? 0xfff8eb) },
    uLightDirection: {
      value: (options.lightDirection ?? new THREE.Vector3(0.6, 0.8, 0.7)).clone().normalize(),
    },
    uAmbientIntensity: { value: options.ambientIntensity ?? 0.28 },
  };

  return new THREE.ShaderMaterial({
    name: 'ImpastoOilMaterial',
    glslVersion: THREE.GLSL3,
    vertexShader: IMPASTO_VERTEX_SHADER,
    fragmentShader: IMPASTO_FRAGMENT_SHADER,
    uniforms,
    transparent: false,
    side: options.side ?? THREE.DoubleSide,
  }) as ImpastoShaderMaterial;
}

/**
 * Creates Shader 3: Holographic & Iridescent Foil (HolographicFoilMaterial)
 */
export function createHolographicMaterial(
  options: HolographicMaterialOptions = {}
): HolographicShaderMaterial {
  const uniforms: HolographicUniforms = {
    uRainbowSpread: { value: options.uRainbowSpread ?? 1.0 },
    uFoilBrightness: { value: options.uFoilBrightness ?? 1.25 },
    uTime: { value: options.uTime ?? 0.0 },
    uBaseMetalColor: { value: new THREE.Color(options.baseMetalColor ?? 0xd8dce3) },
    uFresnelPower: { value: options.fresnelPower ?? 3.5 },
    uGratingDensity: { value: options.gratingDensity ?? 120.0 },
    uLightDirection: {
      value: (options.lightDirection ?? new THREE.Vector3(0.5, 0.8, 0.6)).clone().normalize(),
    },
  };

  return new THREE.ShaderMaterial({
    name: 'HolographicFoilMaterial',
    glslVersion: THREE.GLSL3,
    vertexShader: HOLOGRAPHIC_VERTEX_SHADER,
    fragmentShader: HOLOGRAPHIC_FRAGMENT_SHADER,
    uniforms,
    transparent: false,
    side: options.side ?? THREE.DoubleSide,
  }) as HolographicShaderMaterial;
}
