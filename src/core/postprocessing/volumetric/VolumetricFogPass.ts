import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export interface VolumetricFogOptions {
  /** Base extinction/scattering density coefficient (sigma_t). Default: 0.035 */
  fogDensity?: number;
  /** Henyey-Greenstein asymmetry factor g in [0.2, 0.8]. Default: 0.65 */
  scatteringAnisotropy?: number;
  /** Scattered sun/fog tint color. Default: 0xffffff */
  fogColor?: THREE.ColorRepresentation;
  /** Raymarch steps N (32 recommended for desktop, 16 for mobile). Default: 32 */
  stepCount?: number;
  /** Sun radiance multiplier (L_sun intensity). Default: 2.5 */
  lightIntensity?: number;
  /** Maximum raymarch distance in world units to clamp sky rays. Default: 150.0 */
  maxDistance?: number;
  /** Internal raymarch & blur resolution scale. Default: 0.5 */
  resolutionScale?: number;
  /** Depth sensitivity for bilateral edge stopping. Default: 0.5 */
  bilateralDepthSigma?: number;
  /** Shadow map normal/depth bias to prevent volumetric acne. Default: 0.0005 */
  shadowBias?: number;
  /** Optional explicit 32-bit hardware depth texture if not attached to readBuffer. */
  depthTexture?: THREE.DepthTexture | null;
  /** Animate noise offset per frame for TAA compatibility. Default: false */
  animateJitter?: boolean;
  /**
   * Always draw the pass's own depth pre-pass, even when readBuffer has a depth texture.
   * Needed when the scene draws its lines with depthWrite off (they would read as sky). Default: false
   */
  forceDepthPrepass?: boolean;
  /** Write sRGB-encoded colour (for a following pass that expects sRGB values). Default: false */
  encodeOutput?: boolean;
}

// ============================================================================
// SHARED GLSL 3.0 ES VERTEX SHADER
// ============================================================================
const COMMON_VERTEX_SHADER = /* glsl */ `
precision highp float;

in vec3 position;
in vec2 uv;

out vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position, 1.0);
}
`;

// ============================================================================
// PASS 1: VOLUMETRIC RAYMARCHING FRAGMENT SHADER (0.5x Resolution)
// ============================================================================
const VOLUMETRIC_RAYMARCH_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D tDepth;
uniform sampler2D tShadowMap;

uniform mat4 uInvViewProjMatrix;
uniform mat4 uShadowMatrix;

uniform vec3 uCameraPos;
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uMaxDistance;

uniform vec3 uSunDirection; // Normalized vector pointing TOWARD the sun
uniform vec3 uFogColor;
uniform float uLightIntensity;
uniform float uFogDensity;
uniform float uAnisotropyG;
uniform int uStepCount;
uniform float uShadowBias;
uniform float uFrameJitter;
uniform bool uHasShadowMap;
uniform bool uUnpackShadowDepth;

const float PI = 3.141592653589793;
const float INV_FOUR_PI = 1.0 / (4.0 * PI);

// Three.js standard RGBA depth unpacking (for WebGLShadowMap default RGBADepthPacking)
const float UnpackDownscale = 255.0 / 256.0;
const vec3 PackFactors = vec3(256.0 * 256.0 * 256.0, 256.0 * 256.0, 256.0);
const vec4 UnpackFactors = UnpackDownscale / vec4(PackFactors, 1.0);

float unpackRGBAToDepth(const in vec4 v) {
  return dot(v, UnpackFactors);
}

// Interleaved Gradient Noise (Jimenez 2014) for screen-space ray dithering
float interleavedGradientNoise(vec2 pixelCoord) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(pixelCoord + uFrameJitter, magic.xy)));
}

// Henyey-Greenstein Phase Function:
// p(theta) = (1 / 4pi) * ((1 - g^2) / (1 + g^2 - 2g * cos(theta))^1.5)
float henyeyGreenstein(float cosTheta, float g) {
  float g2 = g * g;
  float denom = max(1e-4, 1.0 + g2 - 2.0 * g * cosTheta);
  return INV_FOUR_PI * ((1.0 - g2) / (denom * sqrt(denom)));
}

// Reconstruct world-space position from UV and non-linear hardware depth [0, 1]
vec3 reconstructWorldPosition(vec2 uv, float depth) {
  vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 worldPos = uInvViewProjMatrix * ndc;
  return worldPos.xyz / worldPos.w;
}

// Sample directional light shadow map at world position P
float sampleShadowVisibility(vec3 worldPos) {
  if (!uHasShadowMap) {
    return 1.0;
  }

  vec4 shadowClip = uShadowMatrix * vec4(worldPos, 1.0);
  vec3 shadowCoord = shadowClip.xyz / shadowClip.w;

  // Outside shadow frustum bounds -> assume lit so god rays don't hard-clip in sky
  if (
    shadowCoord.x < 0.0 || shadowCoord.x > 1.0 ||
    shadowCoord.y < 0.0 || shadowCoord.y > 1.0 ||
    shadowCoord.z < 0.0 || shadowCoord.z > 1.0
  ) {
    return 1.0;
  }

  vec4 rawShadow = texture(tShadowMap, shadowCoord.xy);
  float closestDepth = uUnpackShadowDepth ? unpackRGBAToDepth(rawShadow) : rawShadow.r;
  float currentDepth = shadowCoord.z - uShadowBias;

  return (currentDepth <= closestDepth) ? 1.0 : 0.0;
}

void main() {
  float rawDepth = texture(tDepth, vUv).r;

  // Reconstruct near-plane and scene surface points in world space
  vec3 nearWorldPos = reconstructWorldPosition(vUv, 0.0);
  vec3 sceneWorldPos = reconstructWorldPosition(vUv, rawDepth);

  vec3 rayVector = sceneWorldPos - uCameraPos;
  float distToSurface = length(rayVector);
  vec3 rayDir = rayVector / max(distToSurface, 1e-6);

  // 1. Raymarch Interval [t_near, t_scene]
  float tNear = length(nearWorldPos - uCameraPos);
  float tScene = min(distToSurface, uMaxDistance);

  // If surface is behind near plane, output zero fog and full transmittance
  if (tScene <= tNear) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  float rayLength = tScene - tNear;
  float stepSize = rayLength / float(uStepCount);

  // 5. Dithering & Jittering: t0 = t_near + stepSize * noise(uv)
  float noise = interleavedGradientNoise(gl_FragCoord.xy);
  float t0 = tNear + stepSize * noise;

  // 3. Henyey-Greenstein Phase Function: cos(theta) = R_d . L_dir
  float cosTheta = dot(rayDir, uSunDirection);
  float phase = henyeyGreenstein(cosTheta, uAnisotropyG);

  // Sun radiance L_sun
  vec3 sunRadiance = uFogColor * uLightIntensity;

  // Homogeneous medium density rho(P) = sigma_t = uFogDensity
  float sigmaT = uFogDensity;
  float rho = uFogDensity;

  vec3 accumulatedRadiance = vec3(0.0);

  // 2. In-Scattering & Shadow Map Sampling Loop
  for (int i = 0; i < 128; ++i) {
    if (i >= uStepCount) break;

    float t = t0 + float(i) * stepSize;
    vec3 samplePos = uCameraPos + t * rayDir;

    // Project P into directional light's shadow map
    float shadowVis = sampleShadowVisibility(samplePos);

    if (shadowVis > 0.0) {
      // 4. Beer-Lambert Transmittance: T(0, t) = exp(-sigma_t * t)
      float transmittance = exp(-sigmaT * t);

      // Delta L = L_sun * rho(P) * p(theta) * T(0, t) * dt
      vec3 deltaL = sunRadiance * rho * phase * transmittance * stepSize;
      accumulatedRadiance += shadowVis * deltaL;
    }
  }

  // Total transmittance from camera to scene surface T(0, t_scene).
  // Sky / background pixels (nothing drawn there) keep their colour: the rays are added on top.
  float sceneTransmittance = rawDepth >= 0.99999 ? 1.0 : exp(-sigmaT * tScene);

  // Pack accumulated in-scattered radiance (RGB) and scene transmittance (A)
  fragColor = vec4(accumulatedRadiance, sceneTransmittance);
}
`;

// ============================================================================
// PASS 2: SEPARABLE BILATERAL DEPTH-AWARE BLUR SHADER (0.5x Resolution)
// ============================================================================
const BILATERAL_BLUR_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D tFog;
uniform sampler2D tDepth;

uniform vec2 uBlurDirection; // (1.0 / width, 0.0) or (0.0, 1.0 / height)
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uDepthSigma;

// Convert non-linear hardware depth [0, 1] to linear eye-space depth
float linearizeDepth(float depth) {
  float z = depth * 2.0 - 1.0;
  return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
}

void main() {
  vec4 centerFog = texture(tFog, vUv);
  float centerDepth = linearizeDepth(texture(tDepth, vUv).r);

  // 9-tap Gaussian spatial weights (radius = 4)
  const float spatialWeights[5] = float[5](
    0.2270270270,
    0.1945945946,
    0.1216216216,
    0.0540540541,
    0.0162162162
  );

  vec4 totalFog = centerFog * spatialWeights[0];
  float totalWeight = spatialWeights[0];

  // Relative depth stopping threshold scaled to local depth
  float depthThreshold = max(0.05, centerDepth * 0.05 * uDepthSigma);
  float invTwoSigmaSq = 1.0 / (2.0 * depthThreshold * depthThreshold);

  for (int i = 1; i <= 4; ++i) {
    vec2 offset = uBlurDirection * float(i);

    // Positive tap
    vec2 uvPos = vUv + offset;
    vec4 fogPos = texture(tFog, uvPos);
    float depthPos = linearizeDepth(texture(tDepth, uvPos).r);
    float diffPos = abs(centerDepth - depthPos);
    float weightPos = spatialWeights[i] * exp(-(diffPos * diffPos) * invTwoSigmaSq);
    totalFog += fogPos * weightPos;
    totalWeight += weightPos;

    // Negative tap
    vec2 uvNeg = vUv - offset;
    vec4 fogNeg = texture(tFog, uvNeg);
    float depthNeg = linearizeDepth(texture(tDepth, uvNeg).r);
    float diffNeg = abs(centerDepth - depthNeg);
    float weightNeg = spatialWeights[i] * exp(-(diffNeg * diffNeg) * invTwoSigmaSq);
    totalFog += fogNeg * weightNeg;
    totalWeight += weightNeg;
  }

  fragColor = totalFog / max(totalWeight, 1e-5);
}
`;

// ============================================================================
// PASS 3: JOINT-BILATERAL UPSAMPLE & COMPOSITE SHADER (1.0x Resolution)
// ============================================================================
const COMPOSITE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D tSceneColor;
uniform sampler2D tFog;
uniform sampler2D tDepth;

uniform vec2 uLowResTexelSize;
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uDepthSigma;
uniform bool uSceneEncoded;
uniform bool uEncodeOutput;

float linearizeDepth(float depth) {
  float z = depth * 2.0 - 1.0;
  return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
}

vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}

vec3 linearToSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

// 4-tap Joint Bilateral Upsample prevents half-res fog from bleeding across thin 3D curves
vec4 bilateralUpsample(vec2 uv, float fullResLinearDepth) {
  vec2 lowResCoord = uv / uLowResTexelSize - 0.5;
  vec2 baseTexel = floor(lowResCoord);
  vec2 f = fract(lowResCoord);

  vec2 uv00 = (baseTexel + vec2(0.5, 0.5)) * uLowResTexelSize;
  vec2 uv10 = (baseTexel + vec2(1.5, 0.5)) * uLowResTexelSize;
  vec2 uv01 = (baseTexel + vec2(0.5, 1.5)) * uLowResTexelSize;
  vec2 uv11 = (baseTexel + vec2(1.5, 1.5)) * uLowResTexelSize;

  // Bilinear weights
  float w00 = (1.0 - f.x) * (1.0 - f.y);
  float w10 = f.x * (1.0 - f.y);
  float w01 = (1.0 - f.x) * f.y;
  float w11 = f.x * f.y;

  // Depth weights comparing full-res depth against the 4 half-res tap centers
  float d00 = linearizeDepth(texture(tDepth, uv00).r);
  float d10 = linearizeDepth(texture(tDepth, uv10).r);
  float d01 = linearizeDepth(texture(tDepth, uv01).r);
  float d11 = linearizeDepth(texture(tDepth, uv11).r);

  float threshold = max(0.02, fullResLinearDepth * 0.03 * uDepthSigma);
  float invTwoSigmaSq = 1.0 / (2.0 * threshold * threshold);

  float diff00 = fullResLinearDepth - d00;
  float diff10 = fullResLinearDepth - d10;
  float diff01 = fullResLinearDepth - d01;
  float diff11 = fullResLinearDepth - d11;

  float dw00 = w00 * exp(-(diff00 * diff00) * invTwoSigmaSq);
  float dw10 = w10 * exp(-(diff10 * diff10) * invTwoSigmaSq);
  float dw01 = w01 * exp(-(diff01 * diff01) * invTwoSigmaSq);
  float dw11 = w11 * exp(-(diff11 * diff11) * invTwoSigmaSq);

  float weightSum = dw00 + dw10 + dw01 + dw11;

  // Fallback to standard bilinear if all 4 neighbors lie across a steep depth discontinuity
  if (weightSum < 1e-4) {
    return texture(tFog, uv);
  }

  vec4 fog00 = texture(tFog, uv00);
  vec4 fog10 = texture(tFog, uv10);
  vec4 fog01 = texture(tFog, uv01);
  vec4 fog11 = texture(tFog, uv11);

  return (fog00 * dw00 + fog10 * dw10 + fog01 * dw01 + fog11 * dw11) / weightSum;
}

void main() {
  vec4 sceneColor = texture(tSceneColor, vUv);
  // Off in practice: three.js render targets hold linear values (see render()).
  if (uSceneEncoded) sceneColor.rgb = srgbToLinear(sceneColor.rgb);
  float fullResLinearDepth = linearizeDepth(texture(tDepth, vUv).r);

  // Depth-aware upsample of (RGB = AccumulatedFog, A = T(0, t_scene))
  vec4 upsampledFog = bilateralUpsample(vUv, fullResLinearDepth);
  vec3 accumulatedFog = upsampledFog.rgb;
  float transmittance = upsampledFog.a;

  // FinalColor = SceneColor * T(0, t_scene) + AccumulatedFog
  vec3 finalColor = sceneColor.rgb * transmittance + accumulatedFog;

  fragColor = vec4(uEncodeOutput ? linearToSrgb(finalColor) : finalColor, sceneColor.a);
}
`;

// ============================================================================
// VOLUMETRIC FOG PASS IMPLEMENTATION
// ============================================================================
export class VolumetricFogPass extends Pass {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  private directionalLight: THREE.DirectionalLight;

  public declare renderToScreen: boolean;
  public declare clear: boolean;
  public declare needsSwap: boolean;

  private resolutionScale: number;
  private animateJitter: boolean;
  private externalDepthTexture: THREE.DepthTexture | null;
  private forceDepthPrepass: boolean;

  // Half-resolution offscreen render targets (RGBA16F)
  private raymarchTarget: THREE.WebGLRenderTarget;
  private blurTargetH: THREE.WebGLRenderTarget;
  private blurTargetV: THREE.WebGLRenderTarget;

  // Fallback depth target if EffectComposer readBuffer has no depthTexture attached
  private fallbackDepthTarget: THREE.WebGLRenderTarget | null = null;
  private fallbackDepthMaterial: THREE.MeshDepthMaterial | null = null;

  // Materials & FullScreenQuads
  private raymarchMaterial: THREE.RawShaderMaterial;
  private blurMaterial: THREE.RawShaderMaterial;
  private compositeMaterial: THREE.RawShaderMaterial;

  private raymarchQuad: FullScreenQuad;
  private blurQuad: FullScreenQuad;
  private compositeQuad: FullScreenQuad;

  // Pre-allocated math scratch objects to avoid GC pressure during render()
  private invViewProjMatrix = new THREE.Matrix4();
  private shadowMatrix = new THREE.Matrix4();
  private sunDirection = new THREE.Vector3(0, 1, 0);
  private tempLightPos = new THREE.Vector3();
  private tempTargetPos = new THREE.Vector3();
  private frameCounter = 0;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    directionalLight: THREE.DirectionalLight,
    options: VolumetricFogOptions = {}
  ) {
    super();

    this.scene = scene;
    this.camera = camera;
    this.directionalLight = directionalLight;

    const isMobile =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    const fogDensity = options.fogDensity ?? 0.035;
    const scatteringAnisotropy = THREE.MathUtils.clamp(
      options.scatteringAnisotropy ?? 0.65,
      0.2,
      0.8
    );
    const fogColor = new THREE.Color(options.fogColor ?? 0xffffff);
    const stepCount = options.stepCount ?? (isMobile ? 16 : 32);
    const lightIntensity = options.lightIntensity ?? 2.5;
    const maxDistance = options.maxDistance ?? 150.0;
    const bilateralDepthSigma = options.bilateralDepthSigma ?? 0.5;
    const shadowBias = options.shadowBias ?? 0.0005;

    this.resolutionScale = options.resolutionScale ?? 0.5;
    this.animateJitter = options.animateJitter ?? false;
    this.externalDepthTexture = options.depthTexture ?? null;
    this.forceDepthPrepass = options.forceDepthPrepass ?? false;

    // Compute initial sun direction from directionalLight
    this.updateSunDirectionFromLight();

    // Configure half-resolution floating-point render targets
    const rtParams: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
    };

    const initWidth = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const initHeight = typeof window !== 'undefined' ? window.innerHeight : 768;
    const halfWidth = Math.max(1, Math.floor(initWidth * this.resolutionScale));
    const halfHeight = Math.max(1, Math.floor(initHeight * this.resolutionScale));

    this.raymarchTarget = new THREE.WebGLRenderTarget(halfWidth, halfHeight, rtParams);
    this.raymarchTarget.texture.name = 'VolumetricFog.Raymarch';

    this.blurTargetH = new THREE.WebGLRenderTarget(halfWidth, halfHeight, rtParams);
    this.blurTargetH.texture.name = 'VolumetricFog.BlurH';

    this.blurTargetV = new THREE.WebGLRenderTarget(halfWidth, halfHeight, rtParams);
    this.blurTargetV.texture.name = 'VolumetricFog.BlurV';

    // 1. Volumetric Raymarching Material
    this.raymarchMaterial = new THREE.RawShaderMaterial({
      vertexShader: COMMON_VERTEX_SHADER,
      fragmentShader: VOLUMETRIC_RAYMARCH_FRAGMENT_SHADER,
      uniforms: {
        tDepth: { value: null },
        tShadowMap: { value: null },
        uInvViewProjMatrix: { value: new THREE.Matrix4() },
        uShadowMatrix: { value: new THREE.Matrix4() },
        uCameraPos: { value: new THREE.Vector3() },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
        uMaxDistance: { value: maxDistance },
        uSunDirection: { value: this.sunDirection.clone() },
        uFogColor: { value: fogColor },
        uLightIntensity: { value: lightIntensity },
        uFogDensity: { value: fogDensity },
        uAnisotropyG: { value: scatteringAnisotropy },
        uStepCount: { value: stepCount },
        uShadowBias: { value: shadowBias },
        uFrameJitter: { value: 0.0 },
        uHasShadowMap: { value: false },
        uUnpackShadowDepth: { value: true },
      },
      depthTest: false,
      depthWrite: false,
      glslVersion: THREE.GLSL3,
    });

    // 2. Bilateral Blur Material
    this.blurMaterial = new THREE.RawShaderMaterial({
      vertexShader: COMMON_VERTEX_SHADER,
      fragmentShader: BILATERAL_BLUR_FRAGMENT_SHADER,
      uniforms: {
        tFog: { value: null },
        tDepth: { value: null },
        uBlurDirection: { value: new THREE.Vector2(1.0 / halfWidth, 0.0) },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
        uDepthSigma: { value: bilateralDepthSigma },
      },
      depthTest: false,
      depthWrite: false,
      glslVersion: THREE.GLSL3,
    });

    // 3. Final Composite Material
    this.compositeMaterial = new THREE.RawShaderMaterial({
      vertexShader: COMMON_VERTEX_SHADER,
      fragmentShader: COMPOSITE_FRAGMENT_SHADER,
      uniforms: {
        tSceneColor: { value: null },
        tFog: { value: this.blurTargetV.texture },
        tDepth: { value: null },
        uLowResTexelSize: { value: new THREE.Vector2(1.0 / halfWidth, 1.0 / halfHeight) },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
        uDepthSigma: { value: bilateralDepthSigma },
        uSceneEncoded: { value: false },
        uEncodeOutput: { value: options.encodeOutput ?? false },
      },
      depthTest: false,
      depthWrite: false,
      glslVersion: THREE.GLSL3,
    });

    this.raymarchQuad = new FullScreenQuad(this.raymarchMaterial);
    this.blurQuad = new FullScreenQuad(this.blurMaterial);
    this.compositeQuad = new FullScreenQuad(this.compositeMaterial);
  }

  /**
   * Explicitly sets the normalized direction pointing toward the sun/light source.
   */
  public setSunDirection(dir: THREE.Vector3): void {
    this.sunDirection.copy(dir).normalize();
    this.raymarchMaterial.uniforms.uSunDirection.value.copy(this.sunDirection);
  }

  /**
   * Sets the bound directional light and updates direction.
   */
  public setDirectionalLight(light: THREE.DirectionalLight): void {
    this.directionalLight = light;
    this.updateSunDirectionFromLight();
  }

  /**
   * Updates the Beer-Lambert extinction and in-scattering fog density (sigma_t).
   */
  public setDensity(density: number): void {
    this.raymarchMaterial.uniforms.uFogDensity.value = Math.max(0.0, density);
  }

  public getDensity(): number {
    return this.raymarchMaterial.uniforms.uFogDensity.value as number;
  }

  /**
   * Updates the Henyey-Greenstein forward scattering anisotropy factor g in [0.2, 0.8].
   */
  public setAnisotropy(g: number): void {
    this.raymarchMaterial.uniforms.uAnisotropyG.value = THREE.MathUtils.clamp(g, 0.2, 0.8);
  }

  public getAnisotropy(): number {
    return this.raymarchMaterial.uniforms.uAnisotropyG.value as number;
  }

  public setFogColor(color: THREE.ColorRepresentation): void {
    (this.raymarchMaterial.uniforms.uFogColor.value as THREE.Color).set(color);
  }

  public getFogColor(): THREE.Color {
    return this.raymarchMaterial.uniforms.uFogColor.value as THREE.Color;
  }

  public setLightIntensity(intensity: number): void {
    this.raymarchMaterial.uniforms.uLightIntensity.value = intensity;
  }

  public getLightIntensity(): number {
    return this.raymarchMaterial.uniforms.uLightIntensity.value as number;
  }

  public setStepCount(stepCount: number): void {
    this.raymarchMaterial.uniforms.uStepCount.value = stepCount;
  }

  public setMaxDistance(dist: number): void {
    this.raymarchMaterial.uniforms.uMaxDistance.value = dist;
  }

  public setShadowBias(bias: number): void {
    this.raymarchMaterial.uniforms.uShadowBias.value = bias;
  }

  public setDepthSigma(sigma: number): void {
    this.blurMaterial.uniforms.uDepthSigma.value = sigma;
    this.compositeMaterial.uniforms.uDepthSigma.value = sigma;
  }

  public setAnimateJitter(animate: boolean): void {
    this.animateJitter = animate;
  }

  /**
   * Synchronizes the sun direction vector from the bound THREE.DirectionalLight.
   */
  public updateSunDirectionFromLight(): void {
    if (!this.directionalLight) return;
    this.directionalLight.getWorldPosition(this.tempLightPos);
    this.directionalLight.target.getWorldPosition(this.tempTargetPos);
    this.sunDirection.subVectors(this.tempLightPos, this.tempTargetPos).normalize();
    if (this.raymarchMaterial) {
      this.raymarchMaterial.uniforms.uSunDirection.value.copy(this.sunDirection);
    }
  }

  /**
   * Executes the half-res raymarch, bilateral depth-aware blur, and full-res composite.
   */
  public override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    _deltaTime?: number,
    _maskActive?: boolean
  ): void {
    // 1. Resolve 32-bit hardware depth texture
    let depthTexture: THREE.Texture | null = this.forceDepthPrepass
      ? null
      : this.externalDepthTexture ?? readBuffer.depthTexture ?? null;

    if (!depthTexture) {
      depthTexture = this.renderFallbackDepthBuffer(renderer, readBuffer.width, readBuffer.height);
    }

    // 2. Update camera matrices & uniforms
    this.camera.updateMatrixWorld();
    this.invViewProjMatrix
      .copy(this.camera.matrixWorld)
      .multiply(this.camera.projectionMatrixInverse);

    this.raymarchMaterial.uniforms.tDepth.value = depthTexture;
    this.raymarchMaterial.uniforms.uInvViewProjMatrix.value.copy(this.invViewProjMatrix);
    this.camera.getWorldPosition(this.raymarchMaterial.uniforms.uCameraPos.value);
    this.raymarchMaterial.uniforms.uCameraNear.value = this.camera.near;
    this.raymarchMaterial.uniforms.uCameraFar.value = this.camera.far;

    if (this.animateJitter) {
      this.frameCounter = (this.frameCounter + 1) % 64;
      this.raymarchMaterial.uniforms.uFrameJitter.value = this.frameCounter * 5.588238;
    }

    // 3. Update directional light shadow map & shadow projection matrix
    const shadow = this.directionalLight?.shadow;
    if (this.directionalLight && this.directionalLight.castShadow && shadow && shadow.map) {
      shadow.camera.updateMatrixWorld();

      // Bias matrix mapping clip space [-1, 1] -> texture UV/Z [0, 1]
      this.shadowMatrix.set(
        0.5, 0.0, 0.0, 0.5,
        0.0, 0.5, 0.0, 0.5,
        0.0, 0.0, 0.5, 0.5,
        0.0, 0.0, 0.0, 1.0
      );
      this.shadowMatrix.multiply(shadow.camera.projectionMatrix);
      this.shadowMatrix.multiply(shadow.camera.matrixWorldInverse);

      const hasHardwareShadowDepth = Boolean(shadow.map.depthTexture);
      this.raymarchMaterial.uniforms.tShadowMap.value = hasHardwareShadowDepth
        ? shadow.map.depthTexture
        : shadow.map.texture;
      this.raymarchMaterial.uniforms.uUnpackShadowDepth.value = !hasHardwareShadowDepth;
      this.raymarchMaterial.uniforms.uShadowMatrix.value.copy(this.shadowMatrix);
      this.raymarchMaterial.uniforms.uHasShadowMap.value = true;
    } else {
      this.raymarchMaterial.uniforms.uHasShadowMap.value = false;
    }

    // ------------------------------------------------------------------------
    // STAGE 1: Half-Resolution Volumetric Raymarching Pass
    // ------------------------------------------------------------------------
    renderer.setRenderTarget(this.raymarchTarget);
    this.raymarchQuad.render(renderer);

    // ------------------------------------------------------------------------
    // STAGE 2: Separable Bilateral Depth-Aware Blur (0.5x H -> 0.5x V)
    // ------------------------------------------------------------------------
    const halfWidth = this.raymarchTarget.width;
    const halfHeight = this.raymarchTarget.height;

    this.blurMaterial.uniforms.tDepth.value = depthTexture;
    this.blurMaterial.uniforms.uCameraNear.value = this.camera.near;
    this.blurMaterial.uniforms.uCameraFar.value = this.camera.far;

    // Horizontal pass
    this.blurMaterial.uniforms.tFog.value = this.raymarchTarget.texture;
    this.blurMaterial.uniforms.uBlurDirection.value.set(1.0 / halfWidth, 0.0);
    renderer.setRenderTarget(this.blurTargetH);
    this.blurQuad.render(renderer);

    // Vertical pass
    this.blurMaterial.uniforms.tFog.value = this.blurTargetH.texture;
    this.blurMaterial.uniforms.uBlurDirection.value.set(0.0, 1.0 / halfHeight);
    renderer.setRenderTarget(this.blurTargetV);
    this.blurQuad.render(renderer);

    // ------------------------------------------------------------------------
    // STAGE 3: Joint Bilateral Upsample & Final Composite Pass (1.0x)
    // ------------------------------------------------------------------------
    this.compositeMaterial.uniforms.tSceneColor.value = readBuffer.texture;
    // three.js writes linear values into every render target (float or 8-bit), so the scene never needs
    // decoding here. Decoding a float target darkened the whole picture (near-black background with God rays on).
    this.compositeMaterial.uniforms.uSceneEncoded.value = false;
    this.compositeMaterial.uniforms.tFog.value = this.blurTargetV.texture;
    this.compositeMaterial.uniforms.tDepth.value = depthTexture;
    this.compositeMaterial.uniforms.uLowResTexelSize.value.set(1.0 / halfWidth, 1.0 / halfHeight);
    this.compositeMaterial.uniforms.uCameraNear.value = this.camera.near;
    this.compositeMaterial.uniforms.uCameraFar.value = this.camera.far;

    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
    }

    this.compositeQuad.render(renderer);
  }

  /**
   * Resizes the internal 0.5x raymarch and bilateral filter buffers.
   */
  public override setSize(width: number, height: number): void {
    const halfWidth = Math.max(1, Math.floor(width * this.resolutionScale));
    const halfHeight = Math.max(1, Math.floor(height * this.resolutionScale));

    this.raymarchTarget.setSize(halfWidth, halfHeight);
    this.blurTargetH.setSize(halfWidth, halfHeight);
    this.blurTargetV.setSize(halfWidth, halfHeight);

    if (this.fallbackDepthTarget) {
      this.fallbackDepthTarget.setSize(width, height);
    }
  }

  /**
   * Automatic 32-bit float depth pre-pass fallback if readBuffer has no depthTexture.
   */
  private renderFallbackDepthBuffer(
    renderer: THREE.WebGLRenderer,
    width: number,
    height: number
  ): THREE.DepthTexture {
    if (!this.fallbackDepthTarget) {
      const depthTexture = new THREE.DepthTexture(width, height);
      depthTexture.format = THREE.DepthFormat;
      depthTexture.type = THREE.FloatType; // 32-bit hardware depth buffer
      depthTexture.minFilter = THREE.NearestFilter;
      depthTexture.magFilter = THREE.NearestFilter;

      this.fallbackDepthTarget = new THREE.WebGLRenderTarget(width, height, {
        depthTexture,
        depthBuffer: true,
        stencilBuffer: false,
      });
      this.fallbackDepthMaterial = new THREE.MeshDepthMaterial();
    }

    const prevOverride = this.scene.overrideMaterial;
    this.scene.overrideMaterial = this.fallbackDepthMaterial;
    renderer.setRenderTarget(this.fallbackDepthTarget);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    this.scene.overrideMaterial = prevOverride;

    return this.fallbackDepthTarget.depthTexture!;
  }

  /**
   * Releases GPU render targets, shaders, and fullscreen quad geometries.
   */
  public override dispose(): void {
    this.raymarchTarget.dispose();
    this.blurTargetH.dispose();
    this.blurTargetV.dispose();

    if (this.fallbackDepthTarget) {
      this.fallbackDepthTarget.dispose();
      this.fallbackDepthTarget.depthTexture?.dispose();
    }
    this.fallbackDepthMaterial?.dispose();

    this.raymarchMaterial.dispose();
    this.blurMaterial.dispose();
    this.compositeMaterial.dispose();

    this.raymarchQuad.dispose();
    this.blurQuad.dispose();
    this.compositeQuad.dispose();
  }
}
