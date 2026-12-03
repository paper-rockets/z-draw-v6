import * as THREE from 'three';
import { PostProcessSettings } from '../types';
import { OKLAB_FULL_PIPELINE_GLSL } from './colorMath';
import { getQualityProfile, QualityProfile } from '../utils/deviceProfile';
import { LENS_DOF_UNIFORMS_GLSL, LENS_DOF_FUNCTIONS_GLSL } from "../../standalone/lens-dof/lens-dof-glsl.js";
import { VolumetricFogPass } from './postprocessing/volumetric';

/**
 * Post-Processing & Render Modifiers Engine
 *
 * Implements high-performance Paper Rocket-style render modes:
 * - Draft Mode: Direct zero-latency hardware rasterization
 * - Render Mode: Multi-effect compositing pass with:
 *   - 2-Pass Downsampled Separable Gaussian Bloom (1/4 resolution, ~95% fillrate reduction)
 *   - Toon / Cel-shading luminance quantization (hard-banded light steps in OKLab)
 *   - Optimized Depth of Field (DoF) focal blur tethered to camera orbit fulcrum
 *   - Film Grain & Retro Pixelation Grid
 *   - Locked sRGB swapchains and Linear RGB post-processing calculations
 */

// 1. Bright-pass & Downsample Shader (Extracts HDR / emissive glow fragments)
const BRIGHT_PASS_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BRIGHT_PASS_FRAGMENT = `
  ${OKLAB_FULL_PIPELINE_GLSL}
  uniform sampler2D tDiffuse;
  uniform float uBloomThreshold;
  uniform bool uInputLinear;
  varying vec2 vUv;

  void main() {
    vec4 col = texture2D(tDiffuse, vUv);
    vec3 linear = uInputLinear ? col.rgb : srgb_to_linear(col.rgb);
    float brightness = dot(linear, vec3(0.2126, 0.7152, 0.0722));
    // Only the part above the threshold glows, so a bright white roof no longer blows out.
    float over = max(brightness - uBloomThreshold, 0.0) / max(brightness, 0.0001);
    gl_FragColor = vec4(linear * over, 1.0);
  }
`;

// 2. 1D Separable 9-Tap Gaussian Blur Shader
const BLUR_1D_FRAGMENT = `
  uniform sampler2D tInput;
  uniform vec2 uDirection; // (1/w, 0) for H blur, (0, 1/h) for V blur
  varying vec2 vUv;

  void main() {
    vec3 sum = vec3(0.0);
    // 9-Tap discrete Gaussian kernel weights (sigma ~ 2.5)
    sum += texture2D(tInput, vUv - uDirection * 4.0).rgb * 0.0162162162;
    sum += texture2D(tInput, vUv - uDirection * 3.0).rgb * 0.0540540541;
    sum += texture2D(tInput, vUv - uDirection * 2.0).rgb * 0.1216216216;
    sum += texture2D(tInput, vUv - uDirection * 1.0).rgb * 0.1945945946;
    sum += texture2D(tInput, vUv).rgb * 0.2270270270;
    sum += texture2D(tInput, vUv + uDirection * 1.0).rgb * 0.1945945946;
    sum += texture2D(tInput, vUv + uDirection * 2.0).rgb * 0.1216216216;
    sum += texture2D(tInput, vUv + uDirection * 3.0).rgb * 0.0540540541;
    sum += texture2D(tInput, vUv + uDirection * 4.0).rgb * 0.0162162162;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

export class PostProcessingEngine {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

  // Render targets for multi-pass compositing.
  // Allocated lazily: in draft mode (the default, and the only mode on low-power
  // hardware) nothing here is needed, and at DPR 2 on a 1200x2000 panel a single
  // full-resolution HalfFloat target is ~77 MB of VRAM.
  private renderTargetA: THREE.WebGLRenderTarget | null = null;
  private bloomTargetDown: THREE.WebGLRenderTarget | null = null;
  private bloomTargetH: THREE.WebGLRenderTarget | null = null;
  private bloomTargetV: THREE.WebGLRenderTarget | null = null;
  // Depth of field: quarter-size blurred copy of the scene picture (owner 2026-11-21, 'make it look like theirs': wide
  // blurs read this, so bright spots become smooth discs instead of speckled rings). Made by our own 4-tap pass, never GPU
  // mipmaps (phones built half-float mipmaps wrong: pink wash, blue ring). Only made while depth of field is on.
  private dofLowTarget: THREE.WebGLRenderTarget | null = null;
  private dofDownMaterial: THREE.ShaderMaterial | null = null;
  // The blur drawn on its own (alpha = how blurred each pixel is), so the composite can smooth only the blurred parts.
  private dofMidTarget: THREE.WebGLRenderTarget | null = null;
  private dofPassMaterial: THREE.ShaderMaterial | null = null;

  // Lets the owner substitute its own multi-pass scene draw (e.g. the
  // single-pass painter's order draw) for the plain scene render, in both draft and render modes.
  private sceneRenderer: ((target: THREE.WebGLRenderTarget | null) => void) | null = null;

  public setSceneRenderer(fn: (target: THREE.WebGLRenderTarget | null) => void): void {
    this.sceneRenderer = fn;
  }

  private drawScene(target: THREE.WebGLRenderTarget | null): void {
    if (this.sceneRenderer) {
      this.sceneRenderer(target);
      return;
    }
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  private profile: QualityProfile;
  private width: number;
  private height: number;

  // Fullscreen Quad & Cameras
  private quadScene: THREE.Scene;
  private quadCamera: THREE.OrthographicCamera;
  private quadMesh: THREE.Mesh;

  // Pass materials
  private brightPassMaterial: THREE.ShaderMaterial;
  private blurHMaterial: THREE.ShaderMaterial;
  private blurVMaterial: THREE.ShaderMaterial;
  private postMaterial: THREE.ShaderMaterial;

  // Volumetric Fog / God Rays Pass (optional)
  private volumetricFogPass: VolumetricFogPass | null = null;
  private volumetricFogEnabled: boolean = false;
  private renderTargetB: THREE.WebGLRenderTarget | null = null;
  private directionalLight: THREE.DirectionalLight | null = null;

  private settings: PostProcessSettings = {
    renderMode: 'draft',
    toonShading: false,
    toonSteps: 3,
    bloom: true,
    bloomIntensity: 0.6,
    bloomRadius: 0.8,
    bloomThreshold: 0.9,
    vibrance: 0.22,
    dof: false,
    dofFocusDistance: 2.5,
    dofAperture: 0.015,
    grain: false,
    grainIntensity: 0.08,
    pixelation: false,
    pixelSize: 4,
    rayTracing: false,
    contactShadowSharpness: 1.5,
    denoiser: true,
    antiAliasing: true,
    volumetricFog: false,
    volumetricFogDensity: 0.035,
    volumetricFogAnisotropy: 0.65,
  };

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.profile = getQualityProfile();
    this.width = width;
    this.height = height;

    const bw = this.bloomWidth();
    const bh = this.bloomHeight();

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // 1. Bright Pass Material
    this.brightPassMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uBloomThreshold: { value: 0.9 },
        uInputLinear: { value: true },
      },
      vertexShader: BRIGHT_PASS_VERTEX,
      fragmentShader: BRIGHT_PASS_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    // 2. Horizontal Blur Material
    this.blurHMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tInput: { value: null },
        uDirection: { value: new THREE.Vector2(1.0 / bw, 0.0) },
      },
      vertexShader: BRIGHT_PASS_VERTEX,
      fragmentShader: BLUR_1D_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    // 3. Vertical Blur Material
    this.blurVMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tInput: { value: null },
        uDirection: { value: new THREE.Vector2(0.0, 1.0 / bh) },
      },
      vertexShader: BRIGHT_PASS_VERTEX,
      fragmentShader: BLUR_1D_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    // 4. Main Compositing Material
    this.postMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tBloom: { value: null },
        uResolution: { value: new THREE.Vector2(this.targetWidth(), this.targetHeight()) },
        uTime: { value: 0.0 },
        uRenderMode: { value: 0 },
        uToonShading: { value: false },
        uToonSteps: { value: 3.0 },
        tDepth: { value: null },
        uHasDepth: { value: false },
        uBloom: { value: true },
        uBloomIntensity: { value: 0.6 },
        uVibrance: { value: 0.22 },
        uDoF: { value: false },
        uFocusDistance: { value: 2.5 },
        uAperture: { value: 0.015 },
        uDofAutofocus: { value: true },
        uDofRange: { value: 0.4 },
        uDofThinLens: { value: false },
        uDofFocalLength: { value: 135 },
        uDofFNumber: { value: 1.2 },
        uDofSamples: { value: 32 },
        uDofMaxRadius: { value: 0.05 },
        uBokehGain: { value: 0.6 },
        uBokehThreshold: { value: 0.6 },
        uBokehPower: { value: 0.5 },
        uNear: { value: 0.1 },
        uFar: { value: 1000 },
        // Quarter-size blurred copy for wide blurs (made in render() while depth of field is on).
        tDofLow: { value: null },
        uDofHasLow: { value: false },
        // Owner 2026-11-21: the blur is drawn in its own pass into tDofMid (alpha = how blurred), then this composite
        // smooths only the blurred pixels (like dof.niccolofanton.dev's denoise), so the sample pattern does not show as grain.
        tDofMid: { value: null },
        uDofPre: { value: false },
        uDofDenoise: { value: 0.55 },
        uGrain: { value: false },
        uGrainIntensity: { value: 0.08 },
        uPixelation: { value: false },
        uPixelSize: { value: 4.0 },
        uAntiAliasing: { value: true },
        uInputLinear: { value: true },
        uOpaque: { value: true },
      },
      vertexShader: BRIGHT_PASS_VERTEX,
      fragmentShader: `
        ${OKLAB_FULL_PIPELINE_GLSL}

        // Owner 2026-11-15: with a backdrop the picture is always opaque. Soft transparent things (the lamp's glow) left alpha below 1 at their edges,
        // so in render mode (toon shading) their whole square showed up black over the page.
        uniform bool uOpaque;
        // true: tDiffuse holds linear values (the scene target); false: sRGB values (the fog target).
        uniform bool uInputLinear;
        vec3 inputToLinear(vec3 c) { return uInputLinear ? c : srgb_to_linear(c); }

        uniform sampler2D tDiffuse;
        uniform sampler2D tBloom;
        uniform vec2 uResolution;
        uniform float uTime;
        uniform int uRenderMode;
        uniform bool uToonShading;
        uniform float uToonSteps;
        // Scene depth: pixels left at the cleared far value are only sky or backdrop.
        uniform sampler2D tDepth;
        uniform bool uHasDepth;
        uniform bool uBloom;
        uniform float uBloomIntensity;
        uniform float uVibrance;
        uniform bool uDoF;
        ${LENS_DOF_UNIFORMS_GLSL}
        uniform sampler2D tDofMid;
        uniform bool uDofPre;
        uniform float uDofDenoise;
        uniform bool uGrain;
        uniform float uGrainIntensity;
        uniform bool uPixelation;
        uniform float uPixelSize;
        uniform bool uAntiAliasing;

        varying vec2 vUv;

        float rand(vec2 co) {
          return fract(sin(dot(co.xy ,vec2(12.9898,78.233))) * 43758.5453);
        }

        // Fast Approximate Anti-Aliasing (FXAA) edge smoothing
        vec3 applyFXAA(sampler2D tex, vec2 coords, vec2 resolution) {
          vec2 rcpFrame = 1.0 / resolution;
          vec3 rgbNW = texture2D(tex, coords + vec2(-0.5, -0.5) * rcpFrame).rgb;
          vec3 rgbNE = texture2D(tex, coords + vec2(0.5, -0.5) * rcpFrame).rgb;
          vec3 rgbSW = texture2D(tex, coords + vec2(-0.5, 0.5) * rcpFrame).rgb;
          vec3 rgbSE = texture2D(tex, coords + vec2(0.5, 0.5) * rcpFrame).rgb;
          vec3 rgbM  = texture2D(tex, coords).rgb;

          vec3 luma = vec3(0.299, 0.587, 0.114);
          float lumaNW = dot(rgbNW, luma);
          float lumaNE = dot(rgbNE, luma);
          float lumaSW = dot(rgbSW, luma);
          float lumaSE = dot(rgbSE, luma);
          float lumaM  = dot(rgbM,  luma);

          float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
          float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));

          vec2 dir;
          dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
          dir.y =  ((lumaNW + lumaSW) - (lumaNE + lumaSE));

          float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * (0.25 * 0.125), 0.0078125);
          float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
          dir = min(vec2(8.0), max(vec2(-8.0), dir * rcpDirMin)) * rcpFrame;

          vec3 rgbA = 0.5 * (
            texture2D(tex, coords + dir * (1.0 / 3.0 - 0.5)).rgb +
            texture2D(tex, coords + dir * (2.0 / 3.0 - 0.5)).rgb);
          vec3 rgbB = rgbA * 0.5 + 0.25 * (
            texture2D(tex, coords + dir * -0.5).rgb +
            texture2D(tex, coords + dir * 0.5).rgb);

          float lumaB = dot(rgbB, luma);
          if ((lumaB < lumaMin) || (lumaB > lumaMax)) {
            return rgbA;
          } else {
            return rgbB;
          }
        }

        ${LENS_DOF_FUNCTIONS_GLSL}

        void main() {
          vec2 uv = vUv;

          // 1. Retro Pixelation
          if (uPixelation && uPixelSize > 1.0) {
            vec2 dxy = uPixelSize / uResolution;
            uv = dxy * floor(uv / dxy);
          }

          vec4 baseColor = texture2D(tDiffuse, uv);
          if (uAntiAliasing && (!uPixelation || uPixelSize <= 1.0)) {
            baseColor.rgb = applyFXAA(tDiffuse, uv, uResolution);
          }

          // Depth of field works in draft and render mode alike (it needs the scene depth).
          if (uDoF && uHasDepth) {
            if (uDofPre) {
              // Blur already drawn (tDofMid, alpha = how blurred). Smooth the blurred pixels with a 3x3 tent whose size
              // grows with the blur (dof.niccolofanton.dev's denoise); sharp pixels keep their (anti-aliased) colour.
              vec4 S = texture2D(tDofMid, uv);
              float L = S.a * uDofDenoise * 3.5;
              if (L > 0.05) {
                vec2 k = L / uResolution;
                vec3 V = S.rgb * 4.0
                  + (texture2D(tDofMid, uv + vec2(k.x, 0.0)).rgb + texture2D(tDofMid, uv - vec2(k.x, 0.0)).rgb
                   + texture2D(tDofMid, uv + vec2(0.0, k.y)).rgb + texture2D(tDofMid, uv - vec2(0.0, k.y)).rgb) * 2.0
                  + texture2D(tDofMid, uv + k).rgb + texture2D(tDofMid, uv - k).rgb
                  + texture2D(tDofMid, uv + vec2(k.x, -k.y)).rgb + texture2D(tDofMid, uv + vec2(-k.x, k.y)).rgb;
                baseColor.rgb = V / 16.0;
              } else if (S.a > 0.0) {
                baseColor.rgb = S.rgb;
              }
            } else {
              baseColor.rgb = applyLensBlur(uv, baseColor.rgb);
            }
          }

          // If Draft Mode, pass through directly
          if (uRenderMode == 0) {
            gl_FragColor = uInputLinear ? vec4(linear_to_srgb(clamp(baseColor.rgb, 0.0, 1.0)), baseColor.a) : baseColor;
            return;
          }

          // Convert to Linear RGB for physical post-processing calculations
          vec3 linearColor = inputToLinear(baseColor.rgb);

          // 2. Depth of field is applied above, straight after the base colour is read.

          // 3. Bloom Additive Composite (from 2-pass separable 1/4 res target)
          if (uBloom) {
            vec3 bloomSample = texture2D(tBloom, uv).rgb;
            linearColor += bloomSample * uBloomIntensity;
          }

          // Camera-style vibrance in the same perceptual space used by paint
          // blending. It retains OKLab lightness and hue, while lifting only
          // the chroma of muted colours; already-vivid strokes are protected.
          if (uVibrance > 0.0) {
            vec3 oklab = linear_srgb_to_oklab(linearColor);
            float chroma = length(oklab.yz);
            float mutedness = 1.0 - clamp(chroma / 0.32, 0.0, 1.0);
            oklab.yz *= 1.0 + uVibrance * mutedness;
            linearColor = oklab_to_linear_srgb(oklab);
          }

          // 4. Toon / Cel Shading Quantization in OKLab
          // Sky and backdrop are skipped, so a sky gradient keeps its smooth blend instead of hard bands.
          bool isBackdrop = uHasDepth && texture2D(tDepth, uv).x >= 0.99999;
          if (uToonShading && !isBackdrop) {
            // No negative or NaN values into the colour-space maths (they came out black).
            linearColor = clamp(linearColor, 0.0, 32.0);
            vec3 oklab = linear_srgb_to_oklab(linearColor);
            float steppedL = floor(oklab.x * uToonSteps + 0.5) / uToonSteps;
            oklab.x = mix(oklab.x, steppedL, 0.85);
            linearColor = oklab_to_linear_srgb(oklab);
          }

          // 5. Film Grain Noise
          if (uGrain) {
            float noise = (rand(uv + fract(uTime * 0.05)) - 0.5) * uGrainIntensity;
            linearColor += vec3(noise);
          }

          gl_FragColor = vec4(linear_to_srgb(clamp(linearColor, 0.0, 1.0)), uOpaque ? 1.0 : baseColor.a);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMaterial);
    this.quadScene.add(this.quadMesh);
  }

  // --- Target sizing helpers -------------------------------------------
  private targetWidth(): number {
    return Math.max(1, Math.floor(this.width * this.renderer.getPixelRatio()));
  }

  private targetHeight(): number {
    return Math.max(1, Math.floor(this.height * this.renderer.getPixelRatio()));
  }

  private bloomWidth(): number {
    return Math.max(1, Math.floor(this.targetWidth() / this.profile.bloomDivisor));
  }

  private bloomHeight(): number {
    return Math.max(1, Math.floor(this.targetHeight() / this.profile.bloomDivisor));
  }

  /**
   * Allocates the offscreen targets on first use.
   *
   * Nothing here is touched in draft mode, so a device that never leaves draft
   * (every low-power device, and most sessions on any device) never pays the
   * VRAM cost at all. HalfFloat is downgraded to UnsignedByte where the profile
   * asks for it, halving the bandwidth of every full-screen read and write.
   */
  private ensureTargets(): boolean {
    if (this.renderTargetA) return true;

    const w = this.targetWidth();
    const h = this.targetHeight();
    const bw = this.bloomWidth();
    const bh = this.bloomHeight();
    const hdrType = this.profile.halfFloatTargets ? THREE.HalfFloatType : THREE.UnsignedByteType;

    const msaaSamples = (this.settings.antiAliasing !== false && this.profile.postProcessing) ? 4 : 0;

    // The depth texture must match the MSAA depth-stencil renderbuffer (DEPTH24_STENCIL8).
    // A depth-only float texture made the MSAA resolve blit fail on Adreno, so the
    // whole frame came out black as soon as render mode (toon shading) was on.
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedInt248Type);
    depthTexture.format = THREE.DepthStencilFormat;

    this.renderTargetA = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: hdrType,
      stencilBuffer: true,
      depthBuffer: true,
      depthTexture,
      colorSpace: THREE.SRGBColorSpace,
      samples: msaaSamples,
    });

    if (this.volumetricFogEnabled && !this.renderTargetB) {
      this.renderTargetB = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        type: hdrType,
        stencilBuffer: false,
        depthBuffer: false,
        // No colour space: the fog pass already writes sRGB values (encodeOutput).
      });
    }

    const bloomOptions: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: hdrType,
      stencilBuffer: false,
      depthBuffer: false,
    };

    this.bloomTargetDown = new THREE.WebGLRenderTarget(bw, bh, bloomOptions);
    this.bloomTargetH = new THREE.WebGLRenderTarget(bw, bh, bloomOptions);
    this.bloomTargetV = new THREE.WebGLRenderTarget(bw, bh, bloomOptions);

    this.blurHMaterial.uniforms.uDirection.value.set(1.0 / bw, 0.0);
    this.blurVMaterial.uniforms.uDirection.value.set(0.0, 1.0 / bh);
    this.postMaterial.uniforms.uResolution.value.set(w, h);

    return true;
  }

  // --- Volumetric Fog API ----------------------------------------------
  public getVolumetricFogPass(): VolumetricFogPass | null {
    return this.volumetricFogPass;
  }

  public setDirectionalLight(light: THREE.DirectionalLight): void {
    this.directionalLight = light;
    if (this.volumetricFogPass) {
      this.volumetricFogPass.setDirectionalLight(light);
    }
  }

  public setVolumetricFogEnabled(enabled: boolean, dirLight?: THREE.DirectionalLight): void {
    this.volumetricFogEnabled = enabled;
    if (dirLight) {
      this.directionalLight = dirLight;
    }

    if (enabled && !this.volumetricFogPass) {
      let light = this.directionalLight;
      if (!light) {
        this.scene.traverse((obj) => {
          if (!light && (obj as THREE.DirectionalLight).isDirectionalLight) {
            light = obj as THREE.DirectionalLight;
          }
        });
      }
      if (light) {
        this.directionalLight = light;
        this.volumetricFogPass = new VolumetricFogPass(
          this.scene,
          this.camera,
          light,
          {
            fogDensity: this.settings.volumetricFogDensity ?? 0.035,
            scatteringAnisotropy: this.settings.volumetricFogAnisotropy ?? 0.65,
            stepCount: 32,
            lightIntensity: 2.5,
            resolutionScale: 0.5,
            // Lines draw with depthWrite off, so the scene target's depth reads as empty sky
            // and the fog swallowed every line. The pass draws its own depth instead.
            forceDepthPrepass: true,
            // renderTargetB holds sRGB values, which both the draft pass-through and the
            // render-mode srgb_to_linear in postMaterial expect.
            encodeOutput: true,
          }
        );
        this.volumetricFogPass.setSize(this.targetWidth(), this.targetHeight());
      }
    }

    if (this.volumetricFogPass) {
      this.volumetricFogPass.enabled = enabled;
    }
  }

  public isVolumetricFogEnabled(): boolean {
    return this.volumetricFogEnabled;
  }

  /** Releases the offscreen targets without tearing down the engine. */
  private releaseTargets(): void {
    this.renderTargetA?.dispose();
    this.renderTargetB?.dispose();
    this.bloomTargetDown?.dispose();
    this.bloomTargetH?.dispose();
    this.bloomTargetV?.dispose();
    this.dofLowTarget?.dispose();
    this.dofLowTarget = null;
    this.dofMidTarget?.dispose();
    this.dofMidTarget = null;
    this.renderTargetA = null;
    this.renderTargetB = null;
    this.bloomTargetDown = null;
    this.bloomTargetH = null;
    this.bloomTargetV = null;
  }

  public setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;

    const w = this.targetWidth();
    const h = this.targetHeight();
    const bw = this.bloomWidth();
    const bh = this.bloomHeight();

    // Only resize what actually exists; allocation still happens on demand.
    this.renderTargetA?.setSize(w, h);
    this.renderTargetB?.setSize(w, h);
    this.bloomTargetDown?.setSize(bw, bh);
    this.bloomTargetH?.setSize(bw, bh);
    this.bloomTargetV?.setSize(bw, bh);
    this.volumetricFogPass?.setSize(w, h);

    this.blurHMaterial.uniforms.uDirection.value.set(1.0 / bw, 0.0);
    this.blurVMaterial.uniforms.uDirection.value.set(0.0, 1.0 / bh);
    this.postMaterial.uniforms.uResolution.value.set(w, h);
  }

  public updateSettings(newSettings: Partial<PostProcessSettings>): void {
    const wasRenderMode = this.settings.renderMode === 'render' || this.settings.dof;
    this.settings = { ...this.settings, ...newSettings };

    // Low-power hardware stays in draft: the compositor's full-screen passes are
    // pure fill-rate on a GPU that is already the bottleneck.
    if (!this.profile.postProcessing) {
      this.settings.renderMode = 'draft';
    }

    // Leaving render mode frees several megabytes of VRAM immediately rather than
    // holding the targets for a mode the user may never return to.
    if (wasRenderMode && this.settings.renderMode !== 'render' && !this.settings.dof && !this.volumetricFogEnabled) {
      this.releaseTargets();
    }

    if (newSettings.volumetricFog !== undefined) {
      this.setVolumetricFogEnabled(newSettings.volumetricFog);
    }
    if (newSettings.volumetricFogDensity !== undefined && this.volumetricFogPass) {
      this.volumetricFogPass.setDensity(newSettings.volumetricFogDensity);
    }
    if (newSettings.volumetricFogAnisotropy !== undefined && this.volumetricFogPass) {
      this.volumetricFogPass.setAnisotropy(newSettings.volumetricFogAnisotropy);
    }

    const u = this.postMaterial.uniforms;
    u.uRenderMode.value = this.settings.renderMode === 'render' ? 1 : 0;
    u.uToonShading.value = this.settings.toonShading;
    u.uToonSteps.value = this.settings.toonSteps;
    u.uBloom.value = this.settings.bloom;
    u.uBloomIntensity.value = this.settings.bloomIntensity;
    u.uVibrance.value = this.settings.vibrance;
    this.brightPassMaterial.uniforms.uBloomThreshold.value = this.settings.bloomThreshold;

    u.uDoF.value = this.settings.dof;
    u.uFocusDistance.value = this.settings.dofFocusDistance;
    u.uAperture.value = this.settings.dofAperture;
    u.uDofAutofocus.value = this.settings.dofAutofocus ?? true;
    u.uDofRange.value = this.settings.dofRange ?? 0.4;
    u.uDofThinLens.value = this.settings.dofThinLens ?? false;
    u.uDofFocalLength.value = this.settings.dofFocalLength ?? 135;
    u.uDofFNumber.value = this.settings.dofFNumber ?? 1.2;
    u.uDofSamples.value = Math.max(4, Math.min(64, Math.round(this.settings.dofSamples ?? 32)));
    u.uDofMaxRadius.value = this.settings.dofMaxRadius ?? 0.05;
    u.uBokehGain.value = this.settings.bokehGain ?? 0.6;
    u.uBokehThreshold.value = this.settings.bokehThreshold ?? 0.6;
    u.uBokehPower.value = this.settings.bokehPower ?? 0.5;
    u.uGrain.value = this.settings.grain;
    u.uGrainIntensity.value = this.settings.grainIntensity;
    u.uPixelation.value = this.settings.pixelation;
    u.uPixelSize.value = this.settings.pixelSize;
    u.uAntiAliasing.value = this.settings.antiAliasing !== false;
  }

  public getSettings(): PostProcessSettings {
    return {
      ...this.settings,
      volumetricFog: this.volumetricFogEnabled,
      volumetricFogDensity: this.volumetricFogPass ? this.volumetricFogPass.getDensity() : (this.settings.volumetricFogDensity ?? 0.035),
      volumetricFogAnisotropy: this.volumetricFogPass ? this.volumetricFogPass.getAnisotropy() : (this.settings.volumetricFogAnisotropy ?? 0.65),
    };
  }

  /**
   * Main render loop call:
   * 1. If Draft Mode, renders scene directly to default framebuffer.
   * 2. If Render Mode:
   *    a. Renders scene to full-resolution renderTargetA.
   *    b. If Bloom is enabled:
   *       - Extracts bright pass to 1/4 resolution bloomTargetDown.
   *       - Horizontal Gaussian blur to bloomTargetH.
   *       - Vertical Gaussian blur to bloomTargetV.
   *    c. Composites all passes onto the screen quad in a single final shader step.
   */
  public render(time: number = 0): void {
    const isVolumetricActive = this.volumetricFogEnabled && !!this.volumetricFogPass && this.volumetricFogPass.enabled;

    // Draft mode (and every low-power session) renders straight to the swapchain:
    // no offscreen target, no extra full-screen passes, no extra bandwidth.
    // Depth of field is the one effect that also runs in draft mode (it needs the offscreen picture and depth).
    const dofActive = this.settings.dof && this.profile.postProcessing;
    if ((this.settings.renderMode === 'draft' || !this.profile.postProcessing) && !isVolumetricActive && !dofActive) {
      this.drawScene(null);
      return;
    }

    this.ensureTargets();

    const targetA = this.renderTargetA;
    const down = this.bloomTargetDown;
    const blurH = this.bloomTargetH;
    const blurV = this.bloomTargetV;

    if (!targetA) {
      this.drawScene(null);
      return;
    }

    const bloomEnabled = this.settings.bloom && this.profile.bloom && !!down && !!blurH && !!blurV;

    // Pass 1: Render 3D scene to full-res target A (with hardware depth buffer)
    this.drawScene(targetA);

    // Pass 1.5: Volumetric Fog / Atmospheric Raymarching (if enabled)
    let sceneColorTarget = targetA;
    if (isVolumetricActive && this.volumetricFogPass) {
      if (!this.renderTargetB) {
        const w = this.targetWidth();
        const h = this.targetHeight();
        const hdrType = this.profile.halfFloatTargets ? THREE.HalfFloatType : THREE.UnsignedByteType;
        this.renderTargetB = new THREE.WebGLRenderTarget(w, h, {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          format: THREE.RGBAFormat,
          type: hdrType,
          stencilBuffer: false,
          depthBuffer: false,
          // No colour space: the fog pass already writes sRGB values (encodeOutput).
        });
      }
      this.volumetricFogPass.updateSunDirectionFromLight();
      this.volumetricFogPass.render(this.renderer, this.renderTargetB, targetA);
      sceneColorTarget = this.renderTargetB;
    }
    // three.js writes linear values into render targets (and an sRGB target decodes back to linear when
    // read), so target A reads as linear; only the fog target holds sRGB. Treating A as sRGB darkened it
    // twice: the grey studio background came out near black whenever render mode (toon shading) was on.
    const inputLinear = sceneColorTarget === targetA;
    this.brightPassMaterial.uniforms.uInputLinear.value = inputLinear;
    this.postMaterial.uniforms.uInputLinear.value = inputLinear;
    this.postMaterial.uniforms.uOpaque.value = !!this.scene.background;
    this.postMaterial.uniforms.uNear.value = this.camera.near;
    this.postMaterial.uniforms.uFar.value = this.camera.far;

    // Pass 2: Bloom downsample & 2-pass separable blur (downsampled)
    if (bloomEnabled) {
      // 2a. Bright Pass & Downsample (sceneColorTarget -> bloomTargetDown)
      this.quadMesh.material = this.brightPassMaterial;
      this.brightPassMaterial.uniforms.tDiffuse.value = sceneColorTarget.texture;
      this.renderer.setRenderTarget(down);
      this.renderer.render(this.quadScene, this.quadCamera);

      // 2b. Horizontal Blur (bloomTargetDown -> bloomTargetH)
      this.quadMesh.material = this.blurHMaterial;
      this.blurHMaterial.uniforms.tInput.value = down!.texture;
      this.renderer.setRenderTarget(blurH);
      this.renderer.render(this.quadScene, this.quadCamera);

      // 2c. Vertical Blur (bloomTargetH -> bloomTargetV)
      this.quadMesh.material = this.blurVMaterial;
      this.blurVMaterial.uniforms.tInput.value = blurH!.texture;
      this.renderer.setRenderTarget(blurV);
      this.renderer.render(this.quadScene, this.quadCamera);
    }

    // Pass 2.5: depth of field's quarter-size blurred copy (read by the blur for wide blurs).
    let dofLow: THREE.Texture | null = null;
    if (dofActive) {
      const sw = sceneColorTarget.width, sh = sceneColorTarget.height;
      const lw = Math.max(1, Math.floor(sw / 4)), lh = Math.max(1, Math.floor(sh / 4));
      if (!this.dofLowTarget) {
        this.dofLowTarget = new THREE.WebGLRenderTarget(lw, lh, {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          format: THREE.RGBAFormat,
          type: this.profile.halfFloatTargets ? THREE.HalfFloatType : THREE.UnsignedByteType,
          stencilBuffer: false,
          depthBuffer: false,
        });
      } else if (this.dofLowTarget.width !== lw || this.dofLowTarget.height !== lh) {
        this.dofLowTarget.setSize(lw, lh);
      }
      if (!this.dofDownMaterial) {
        this.dofDownMaterial = new THREE.ShaderMaterial({
          uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) } },
          vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
          // 4 bilinear taps, each a 2x2 average: a 4x4 box, enough for a quarter-size copy.
          fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uTexel; varying vec2 vUv;
            void main() {
              vec4 c = texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, -1.0)) + texture2D(tDiffuse, vUv + uTexel * vec2(1.0, -1.0))
                     + texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, 1.0)) + texture2D(tDiffuse, vUv + uTexel * vec2(1.0, 1.0));
              gl_FragColor = c * 0.25;
            }`,
          depthTest: false,
          depthWrite: false,
        });
      }
      this.dofDownMaterial.uniforms.tDiffuse.value = sceneColorTarget.texture;
      this.dofDownMaterial.uniforms.uTexel.value.set(1 / sw, 1 / sh);
      this.quadMesh.material = this.dofDownMaterial;
      this.renderer.setRenderTarget(this.dofLowTarget);
      this.renderer.render(this.quadScene, this.quadCamera);
      dofLow = this.dofLowTarget.texture;
    }
    this.postMaterial.uniforms.tDofLow.value = dofLow;
    this.postMaterial.uniforms.uDofHasLow.value = !!dofLow;

    // Pass 2.6: the blur on its own into dofMidTarget (alpha = how blurred); the composite then smooths the blurred parts.
    let dofPre = false;
    if (dofActive && targetA.depthTexture) {
      const sw = sceneColorTarget.width, sh = sceneColorTarget.height;
      if (!this.dofMidTarget) {
        this.dofMidTarget = new THREE.WebGLRenderTarget(sw, sh, {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          format: THREE.RGBAFormat,
          type: this.profile.halfFloatTargets ? THREE.HalfFloatType : THREE.UnsignedByteType,
          stencilBuffer: false,
          depthBuffer: false,
        });
      } else if (this.dofMidTarget.width !== sw || this.dofMidTarget.height !== sh) {
        this.dofMidTarget.setSize(sw, sh);
      }
      if (!this.dofPassMaterial) {
        this.dofPassMaterial = new THREE.ShaderMaterial({
          // Same uniform objects as the composite: the lens settings always match.
          uniforms: this.postMaterial.uniforms,
          vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
          fragmentShader: `
            uniform sampler2D tDiffuse;
            uniform sampler2D tDepth;
            uniform vec2 uResolution;
            ${LENS_DOF_UNIFORMS_GLSL}
            varying vec2 vUv;
            float rand(vec2 co) { return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453); }
            ${LENS_DOF_FUNCTIONS_GLSL}
            void main() {
              vec3 c = texture2D(tDiffuse, vUv).rgb;
              vec3 b = applyLensBlur(vUv, c);
              gl_FragColor = vec4(b, dofBlurAmount);
            }`,
          depthTest: false,
          depthWrite: false,
        });
      }
      this.postMaterial.uniforms.tDiffuse.value = sceneColorTarget.texture;
      this.postMaterial.uniforms.tDepth.value = targetA.depthTexture;
      this.quadMesh.material = this.dofPassMaterial;
      this.renderer.setRenderTarget(this.dofMidTarget);
      this.renderer.render(this.quadScene, this.quadCamera);
      dofPre = true;
    }
    this.postMaterial.uniforms.tDofMid.value = dofPre ? this.dofMidTarget!.texture : null;
    this.postMaterial.uniforms.uDofPre.value = dofPre;

    // Pass 3: Final Composite to Screen
    this.quadMesh.material = this.postMaterial;
    this.postMaterial.uniforms.tDiffuse.value = sceneColorTarget.texture;
    this.postMaterial.uniforms.uBloom.value = bloomEnabled;
    this.postMaterial.uniforms.tBloom.value = bloomEnabled ? blurV!.texture : null;
    this.postMaterial.uniforms.uTime.value = time;
    this.postMaterial.uniforms.tDepth.value = targetA.depthTexture;
    this.postMaterial.uniforms.uHasDepth.value = !!targetA.depthTexture;

    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  public dispose(): void {
    this.releaseTargets();
    this.volumetricFogPass?.dispose();
    this.volumetricFogPass = null;
    this.brightPassMaterial.dispose();
    this.blurHMaterial.dispose();
    this.blurVMaterial.dispose();
    this.dofDownMaterial?.dispose();
    this.dofDownMaterial = null;
    this.dofPassMaterial?.dispose();
    this.dofPassMaterial = null;
    this.postMaterial.dispose();
    this.quadMesh.geometry.dispose();
    this.quadScene.clear();
  }
}
