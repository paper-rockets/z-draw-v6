import * as THREE from 'three';

// ============================================================================
// GLSL3 SHADER SOURCES
// ============================================================================

export const fullscreenVertexShader = /* glsl */ `precision highp float;

in vec3 position;
in vec2 uv;

out vec2 vUv;

void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const backplateFragmentShader = /* glsl */ `precision highp float;

in vec2 vUv;

uniform vec3 uBackgroundColor;
uniform sampler2D tBackplate;
uniform bool uHasBackplate;

layout(location = 0) out vec4 gColor;
layout(location = 1) out vec4 gBloom;

void main() {
    vec4 bg = uHasBackplate ? texture(tBackplate, vUv) : vec4(uBackgroundColor, 1.0);
    gColor = bg;
    gBloom = vec4(0.0);
}
`;

export const mrtStrokeVertexShader = /* glsl */ `precision highp float;

in vec3 position;
in vec3 normal;
in vec2 uv;
in vec4 color;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform mat3 normalMatrix;

out vec3 vNormal;
out vec2 vUv;
out vec4 vColor;
out vec3 vViewPosition;

void main() {
    vec4 viewPos = modelViewMatrix * vec4(position, 1.0);
    vViewPosition = -viewPos.xyz;
    vNormal = normalize(normalMatrix * normal);
    vUv = uv;
    vColor = color;
    gl_Position = projectionMatrix * viewPos;
}
`;

export const mrtStrokeFragmentShader = /* glsl */ `precision highp float;

in vec3 vNormal;
in vec2 vUv;
in vec4 vColor;
in vec3 vViewPosition;

uniform vec3 uBaseColor;
uniform float uOpacity;
uniform vec3 uLightDirection;
uniform vec3 uShadowColor;
uniform int uBrushMaterial; // 0: STANDARD (70/30), 1: MARKER, 2: SCREENTONE, 3: GLOW, 4: SHADOW
uniform float uScreentoneScale;
uniform float uGlowEmissiveMultiplier;

layout(location = 0) out vec4 gColor;
layout(location = 1) out vec4 gBloom;

float computeScreentone(vec2 screenPos, float toneLevel, float scale) {
    vec2 grid = fract(screenPos / scale) - 0.5;
    float dist = length(grid);
    float radius = sqrt(clamp(1.0 - toneLevel, 0.0, 1.0)) * 0.7071;
    return smoothstep(radius - 0.08, radius + 0.08, dist);
}

void main() {
    vec3 baseCol = uBaseColor * vColor.rgb;
    float alpha = uOpacity * vColor.a;

    // 70/30 Cel-Shaded Stroke Ratio
    float ndotl = dot(normalize(vNormal), normalize(uLightDirection));
    float shadeMask = smoothstep(-0.2, -0.15, ndotl); // Binary 70% lit / 30% shadow split
    vec3 shadedColor = mix(baseCol * uShadowColor, baseCol, shadeMask);

    if (uBrushMaterial == 2) {
        // Screentone Brush
        float tone = computeScreentone(gl_FragCoord.xy, ndotl * 0.5 + 0.5, uScreentoneScale);
        shadedColor = mix(baseCol * uShadowColor, baseCol, tone);
    } else if (uBrushMaterial == 1) {
        // Marker Brush: Flat pigment for predictable multi-pass alpha buildup
        shadedColor = baseCol;
    } else if (uBrushMaterial == 4) {
        // Ground Shadow
        shadedColor = uShadowColor;
    }

    if (uBrushMaterial == 3) {
        // GLOW Brush: Write pure emissive core to gColor and HDR energy to gBloom
        vec3 emissive = baseCol * uGlowEmissiveMultiplier;
        gColor = vec4(baseCol, alpha);
        gBloom = vec4(emissive * alpha, alpha);
    } else {
        // Non-glowing strokes write pure black vec4(0.0) to Location 1
        gColor = vec4(shadedColor, alpha);
        gBloom = vec4(0.0);
    }
}
`;

export const bokehFragmentShader = /* glsl */ `precision highp float;

in vec2 vUv;

uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexelSize;
uniform float uFocusDistance;
uniform float uFocusRange;
uniform float uMaxBokehRadius;
uniform float uNear;
uniform float uFar;
uniform float uChromaticAberration;

out vec4 fragColor;

const int SAMPLE_COUNT = 32;
const float GOLDEN_ANGLE = 2.39996323;

// Convert non-linear hardware depth [0, 1] to linear eye-space depth in meters
float linearizeDepth(float depthSample) {
    float zNdc = depthSample * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / (uFar + uNear - zNdc * (uFar - uNear));
}

float computeCoC(float rawDepth) {
    // Background skybox / unrendered clear depth stays sharp or uses far plane
    if (rawDepth >= 0.99999) {
        return 0.0;
    }
    float z = linearizeDepth(rawDepth);
    return clamp(abs(z - uFocusDistance) / max(uFocusRange, 0.0001), 0.0, 1.0) * uMaxBokehRadius;
}

vec3 sampleChromatic(vec2 uv, vec2 dir, float cocFactor) {
    vec2 fringeOffset = dir * uTexelSize * uChromaticAberration * cocFactor;
    float r = texture(tColor, uv + fringeOffset).r;
    float g = texture(tColor, uv).g;
    float b = texture(tColor, uv - fringeOffset).b;
    return vec3(r, g, b);
}

void main() {
    float centerDepth = texture(tDepth, vUv).r;
    float centerCoC = computeCoC(centerDepth);

    if (centerCoC < 0.5) {
        fragColor = texture(tColor, vUv);
        return;
    }

    vec3 accumColor = texture(tColor, vUv).rgb;
    float totalWeight = 1.0;

    for (int i = 1; i < SAMPLE_COUNT; i++) {
        float fi = float(i);
        float r = sqrt(fi / float(SAMPLE_COUNT));
        float theta = fi * GOLDEN_ANGLE;
        vec2 diskDir = vec2(cos(theta), sin(theta));
        vec2 sampleOffset = diskDir * r * centerCoC * uTexelSize;
        vec2 sampleUv = clamp(vUv + sampleOffset, vec2(0.001), vec2(0.999));

        float sampleDepth = texture(tDepth, sampleUv).r;
        float sampleCoC = computeCoC(sampleDepth);

        // Prevent sharp foreground pixels from bleeding into blurred backgrounds
        float weight = (sampleDepth < centerDepth) ? clamp(sampleCoC / max(centerCoC, 0.001), 0.0, 1.0) : 1.0;
        float cocNorm = centerCoC / max(uMaxBokehRadius, 1.0);

        vec3 sColor = sampleChromatic(sampleUv, diskDir, cocNorm * r);
        accumColor += sColor * weight;
        totalWeight += weight;
    }

    fragColor = vec4(accumColor / totalWeight, 1.0);
}
`;

export const bloomGaussianFragmentShader = /* glsl */ `precision highp float;

in vec2 vUv;

uniform sampler2D tInput;
uniform vec2 uDirection; // (1.0 / width, 0.0) or (0.0, 1.0 / height)

out vec4 fragColor;

void main() {
    // 9-tap separable Gaussian kernel using hardware bilinear weights (5 fetches)
    const float weights[3] = float[3](0.2270270270, 0.3162162162, 0.0702702703);
    const float offsets[3] = float[3](0.0, 1.3846153846, 3.2307692308);

    vec4 result = texture(tInput, vUv) * weights[0];

    for (int i = 1; i < 3; i++) {
        vec2 offset = uDirection * offsets[i];
        result += texture(tInput, vUv + offset) * weights[i];
        result += texture(tInput, vUv - offset) * weights[i];
    }

    fragColor = result;
}
`;

export const bloomUpsampleFragmentShader = /* glsl */ `precision highp float;

in vec2 vUv;

uniform sampler2D tCurrentMip;
uniform sampler2D tLowerMip;
uniform vec2 uTexelSize;
uniform float uRadius;

out vec4 fragColor;

void main() {
    // 9-tap tent filter on the lower-resolution mip level
    vec4 d = uTexelSize.xyxy * vec4(1.0, 1.0, -1.0, 0.0) * uRadius;

    vec4 s = texture(tLowerMip, vUv - d.xy);
    s += texture(tLowerMip, vUv - d.wy) * 2.0;
    s += texture(tLowerMip, vUv - d.zy);

    s += texture(tLowerMip, vUv + d.zw) * 2.0;
    s += texture(tLowerMip, vUv)        * 4.0;
    s += texture(tLowerMip, vUv + d.xw) * 2.0;

    s += texture(tLowerMip, vUv + d.zy);
    s += texture(tLowerMip, vUv + d.wy) * 2.0;
    s += texture(tLowerMip, vUv + d.xy);

    vec4 upsampled = s * (1.0 / 16.0);
    vec4 current = texture(tCurrentMip, vUv);

    fragColor = current + upsampled;
}
`;

export const linearCompositeFragmentShader = /* glsl */ `precision highp float;

in vec2 vUv;

uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloomIntensity;

out vec4 fragColor;

void main() {
    vec4 sceneLinear = texture(tScene, vUv);
    vec4 bloomLinear = texture(tBloom, vUv);

    // Linear sRGB additive energy composite
    vec3 finalLinear = sceneLinear.rgb + bloomLinear.rgb * uBloomIntensity;
    fragColor = vec4(finalLinear, sceneLinear.a);
}
`;

export const postFilterFragmentShader = /* glsl */ `precision highp float;

in vec2 vUv;

uniform sampler2D tInput;
uniform vec2 uResolution;
uniform float uTime;
uniform float uFilmGrainIntensity;
uniform float uPixelationSize;
uniform bool uEnablePixelation;

out vec4 fragColor;

// Fast screen-space hash without trigonometric mobile precision artifacts
float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
}

vec3 linearToSRGB(vec3 linearRGB) {
    bvec3 cutoff = lessThan(linearRGB, vec3(0.0031308));
    vec3 higher = vec3(1.055) * pow(max(linearRGB, vec3(0.0)), vec3(1.0 / 2.4)) - vec3(0.055);
    vec3 lower = linearRGB * vec3(12.92);
    return mix(higher, lower, cutoff);
}

void main() {
    vec2 sampleUv = vUv;

    // Optional Retro Pixelation Step
    if (uEnablePixelation && uPixelationSize > 1.0) {
        vec2 grid = uResolution / uPixelationSize;
        sampleUv = (floor(vUv * grid) + 0.5) / grid;
    }

    vec4 color = texture(tInput, sampleUv);

    // Convert from Linear working space to display sRGB
    vec3 srgb = linearToSRGB(color.rgb);

    // Procedural Animated Film Grain
    if (uFilmGrainIntensity > 0.0) {
        float noise = hash13(vec3(gl_FragCoord.xy, fract(uTime * 60.0))) * 2.0 - 1.0;
        // Weight grain subtly toward midtones to preserve pure blacks
        float luma = dot(srgb, vec3(0.299, 0.587, 0.114));
        float grainWeight = mix(0.35, 1.0, smoothstep(0.0, 0.2, luma));
        srgb += noise * uFilmGrainIntensity * grainWeight;
    }

    fragColor = vec4(clamp(srgb, 0.0, 1.0), color.a);
}
`;

// ============================================================================
// CORE ENGINE IMPLEMENTATION
// ============================================================================

const BLOOM_TIERS = 4;

export class PaperRocketsRenderer {
    /**
     * @param {HTMLCanvasElement} canvas
     * @param {Object} [options]
     */
    constructor(canvas, options = {}) {
        this.canvas = canvas;
        this.options = {
            width: options.width || canvas.clientWidth || 1024,
            height: options.height || canvas.clientHeight || 768,
            pixelRatio: options.pixelRatio || Math.min(window.devicePixelRatio || 1, 2),
            draftMSAA: options.draftMSAA ?? 4,
            presentationMSAA: options.presentationMSAA ?? 16,
            focusDistance: options.focusDistance ?? 5.0,
            focusRange: options.focusRange ?? 3.0,
            maxBokehRadius: options.maxBokehRadius ?? 14.0,
            chromaticAberration: options.chromaticAberration ?? 1.25,
            bloomStrength: options.bloomStrength ?? 0.85,
            filmGrainIntensity: options.filmGrainIntensity ?? 0.025,
            enablePixelation: options.enablePixelation ?? false,
            pixelationSize: options.pixelationSize ?? 1.0,
            backgroundColor: options.backgroundColor || new THREE.Color(0x141418),
            backplateTexture: options.backplateTexture || null,
            idlePromotionDelayMs: options.idlePromotionDelayMs ?? 150
        };

        this.isDraftMode = options.isDraftMode !== undefined ? Boolean(options.isDraftMode) : true;
        this._idleTimeoutId = null;
        this._clock = new THREE.Clock();

        // Initialize WebGL2 context with antialias off on default framebuffer
        // (Hardware MSAA is explicitly managed inside the offscreen MRT target)
        const gl = canvas.getContext('webgl2', {
            alpha: false,
            depth: false,
            stencil: false,
            antialias: false,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: false
        });

        if (!gl) {
            throw new Error('PaperRocketsRenderer requires a WebGL2-capable device.');
        }

        this.gl = gl;
        const maxSupportedSamples = gl.getParameter(gl.MAX_SAMPLES) || 4;
        this.presentationSamples = Math.min(this.options.presentationMSAA, maxSupportedSamples);
        this.draftSamples = Math.min(this.options.draftMSAA, maxSupportedSamples);

        this.renderer = new THREE.WebGLRenderer({
            canvas,
            context: gl,
            powerPreference: 'high-performance',
            antialias: false
        });

        this.renderer.autoClear = false;
        this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

        // Enforce strict Painter's Order Draw List (no WBOIT)
        this.renderer.sortObjects = true;
        this.renderer.setTransparentSort(this._paintersOrderComparator.bind(this));
        this.renderer.setOpaqueSort(this._paintersOrderComparator.bind(this));

        this._initFullscreenPassHelper();
        this._initMaterials();
        this._allocateRenderTargets(
            this.options.width * this.options.pixelRatio,
            this.options.height * this.options.pixelRatio
        );
    }

    /**
     * Strict Painter's Order comparator: sorts strokes deterministically by
     * layer hierarchy index first, then chronological stroke index.
     */
    _paintersOrderComparator(a, b) {
        const layerA = a.object?.userData?.layerIndex ?? a.groupOrder ?? 0;
        const layerB = b.object?.userData?.layerIndex ?? b.groupOrder ?? 0;
        if (layerA !== layerB) return layerA - layerB;

        const strokeA = a.object?.userData?.strokeIndex ?? a.renderOrder ?? 0;
        const strokeB = b.object?.userData?.strokeIndex ?? b.renderOrder ?? 0;
        if (strokeA !== strokeB) return strokeA - strokeB;

        return a.id - b.id;
    }

    /**
     * Sets up a single clip-space quad used by all post-processing passes.
     */
    _initFullscreenPassHelper() {
        this._fsCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this._fsGeometry = new THREE.BufferGeometry();
        this._fsGeometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)
        );
        this._fsGeometry.setAttribute(
            'uv',
            new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)
        );
        this._fsMesh = new THREE.Mesh(this._fsGeometry, null);
        this._fsMesh.frustumCulled = false;
        this._fsScene = new THREE.Scene();
        this._fsScene.add(this._fsMesh);
    }

    /**
     * Compiles all multi-pass compositor shaders.
     */
    _initMaterials() {
        // Pass 1: Backplate / Clear MRT Material
        this.backplateMaterial = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: fullscreenVertexShader,
            fragmentShader: backplateFragmentShader,
            uniforms: {
                uBackgroundColor: { value: this.options.backgroundColor },
                tBackplate: { value: this.options.backplateTexture },
                uHasBackplate: { value: Boolean(this.options.backplateTexture) }
            },
            depthTest: false,
            depthWrite: false
        });

        // Pass 3: Bokeh Depth of Field Material
        this.bokehMaterial = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: fullscreenVertexShader,
            fragmentShader: bokehFragmentShader,
            uniforms: {
                tColor: { value: null },
                tDepth: { value: null },
                uTexelSize: { value: new THREE.Vector2() },
                uFocusDistance: { value: this.options.focusDistance },
                uFocusRange: { value: this.options.focusRange },
                uMaxBokehRadius: { value: this.options.maxBokehRadius },
                uNear: { value: 0.1 },
                uFar: { value: 1000.0 },
                uChromaticAberration: { value: this.options.chromaticAberration }
            },
            depthTest: false,
            depthWrite: false
        });

        // Pass 4A: Separable Gaussian Blur Material (Downsample & Horizontal/Vertical passes)
        this.bloomGaussianMaterial = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: fullscreenVertexShader,
            fragmentShader: bloomGaussianFragmentShader,
            uniforms: {
                tInput: { value: null },
                uDirection: { value: new THREE.Vector2() }
            },
            depthTest: false,
            depthWrite: false
        });

        // Pass 4B: Bloom Tent Upsample Material
        this.bloomUpsampleMaterial = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: fullscreenVertexShader,
            fragmentShader: bloomUpsampleFragmentShader,
            uniforms: {
                tCurrentMip: { value: null },
                tLowerMip: { value: null },
                uTexelSize: { value: new THREE.Vector2() },
                uRadius: { value: 1.0 }
            },
            depthTest: false,
            depthWrite: false
        });

        // Pass 5: Linear Composite Mixer (mixMaterial)
        this.mixMaterial = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: fullscreenVertexShader,
            fragmentShader: linearCompositeFragmentShader,
            uniforms: {
                tScene: { value: null },
                tBloom: { value: null },
                uBloomIntensity: { value: this.options.bloomStrength }
            },
            depthTest: false,
            depthWrite: false
        });

        // Pass 6: Screen Post-Filters Material
        this.postFilterMaterial = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: fullscreenVertexShader,
            fragmentShader: postFilterFragmentShader,
            uniforms: {
                tInput: { value: null },
                uResolution: { value: new THREE.Vector2() },
                uTime: { value: 0.0 },
                uFilmGrainIntensity: { value: this.options.filmGrainIntensity },
                uPixelationSize: { value: this.options.pixelationSize },
                uEnablePixelation: { value: this.options.enablePixelation }
            },
            depthTest: false,
            depthWrite: false
        });
    }

    /**
     * Allocates MRT, Depth, Bokeh DOF, Bloom Pyramid, and Linear Composite targets.
     */
    _allocateRenderTargets(width, height) {
        this._disposeRenderTargets();

        const safeW = Math.max(1, Math.floor(width));
        const safeH = Math.max(1, Math.floor(height));
        this._bufferWidth = safeW;
        this._bufferHeight = safeH;

        // 32-bit Floating-Point Depth Texture for optical DOF and silhouette clipping
        this.depthTexture = new THREE.DepthTexture(safeW, safeH);
        this.depthTexture.format = THREE.DepthFormat;
        this.depthTexture.type = THREE.FloatType;
        this.depthTexture.minFilter = THREE.NearestFilter;
        this.depthTexture.magFilter = THREE.NearestFilter;
        this.depthTexture.generateMipmaps = false;

        // 16-bit Half-Float Multiple Render Target (2 attachments: gColor + gBloom)
        const activeSamples = this.isDraftMode ? this.draftSamples : this.presentationSamples;
        const mrtOptions = {
            format: THREE.RGBAFormat,
            type: THREE.HalfFloatType,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            depthBuffer: true,
            stencilBuffer: false,
            depthTexture: this.depthTexture,
            samples: activeSamples
        };

        if (THREE.WebGLMultipleRenderTargets) {
            this.mrtTarget = new THREE.WebGLMultipleRenderTargets(safeW, safeH, 2, mrtOptions);
        } else {
            this.mrtTarget = new THREE.WebGLRenderTarget(safeW, safeH, { ...mrtOptions, count: 2 });
        }

        if (!this.mrtTarget.textures) {
            this.mrtTarget.textures = Array.isArray(this.mrtTarget.texture)
                ? this.mrtTarget.texture
                : [this.mrtTarget.texture];
        }

        this.mrtTarget.textures[0].name = 'gColor';
        if (this.mrtTarget.textures[1]) {
            this.mrtTarget.textures[1].name = 'gBloom';
        }

        const rtOptions = {
            format: THREE.RGBAFormat,
            type: THREE.HalfFloatType,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            depthBuffer: false,
            stencilBuffer: false
        };

        // Pass 3 Target: Bokeh DOF output
        this.dofTarget = new THREE.WebGLRenderTarget(safeW, safeH, rtOptions);

        // Pass 4 Targets: 4-Tier Downsample/Upsample Separable Gaussian Pyramid
        this.bloomMipsH = [];
        this.bloomMipsV = [];
        this.bloomUpsampleTargets = [];

        let mipW = Math.max(1, Math.floor(safeW / 2));
        let mipH = Math.max(1, Math.floor(safeH / 2));

        for (let i = 0; i < BLOOM_TIERS; i++) {
            this.bloomMipsH.push(new THREE.WebGLRenderTarget(mipW, mipH, rtOptions));
            this.bloomMipsV.push(new THREE.WebGLRenderTarget(mipW, mipH, rtOptions));
            this.bloomUpsampleTargets.push(new THREE.WebGLRenderTarget(mipW, mipH, rtOptions));
            mipW = Math.max(1, Math.floor(mipW / 2));
            mipH = Math.max(1, Math.floor(mipH / 2));
        }

        // Pass 5 Target: Linear Composite output
        this.compositeTarget = new THREE.WebGLRenderTarget(safeW, safeH, rtOptions);

        // Update resolution uniforms
        this.bokehMaterial.uniforms.uTexelSize.value.set(1.0 / safeW, 1.0 / safeH);
        this.postFilterMaterial.uniforms.uResolution.value.set(safeW, safeH);
    }

    /**
     * Properly releases all GPU framebuffers and textures to prevent mobile VRAM leaks.
     */
    _disposeRenderTargets() {
        if (this.mrtTarget) {
            this.mrtTarget.dispose();
            this.mrtTarget = null;
        }
        if (this.depthTexture) {
            this.depthTexture.dispose();
            this.depthTexture = null;
        }
        if (this.dofTarget) {
            this.dofTarget.dispose();
            this.dofTarget = null;
        }
        if (this.compositeTarget) {
            this.compositeTarget.dispose();
            this.compositeTarget = null;
        }
        if (this.bloomMipsH) {
            for (let i = 0; i < this.bloomMipsH.length; i++) {
                this.bloomMipsH[i].dispose();
                this.bloomMipsV[i].dispose();
                this.bloomUpsampleTargets[i].dispose();
            }
            this.bloomMipsH = [];
            this.bloomMipsV = [];
            this.bloomUpsampleTargets = [];
        }
    }

    /**
     * Helper to create a stroke material compatible with the 2-attachment MRT pass
     * and Painter's Order layer blending.
     */
    static createStrokeMaterial(params = {}) {
        const isMarker = params.brushMaterial === 1;
        return new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: mrtStrokeVertexShader,
            fragmentShader: mrtStrokeFragmentShader,
            uniforms: {
                uBaseColor: { value: new THREE.Color(params.color ?? 0xffffff) },
                uOpacity: { value: params.opacity ?? 1.0 },
                uLightDirection: { value: params.lightDirection || new THREE.Vector3(0.5, 0.8, 0.6).normalize() },
                uShadowColor: { value: new THREE.Color(params.shadowColor ?? 0x4a4e69) },
                uBrushMaterial: { value: params.brushMaterial ?? 0 },
                uScreentoneScale: { value: params.screentoneScale ?? 6.0 },
                uGlowEmissiveMultiplier: { value: params.glowMultiplier ?? 3.5 }
            },
            transparent: isMarker || (params.opacity !== undefined && params.opacity < 1.0),
            depthTest: true,
            depthWrite: true,
            blending: THREE.NormalBlending
        });
    }

    /**
     * Executes a full-screen quad draw with the specified shader material into target.
     */
    _renderFullscreenQuad(material, target) {
        this._fsMesh.material = material;
        this.renderer.setRenderTarget(target);
        this.renderer.render(this._fsScene, this._fsCamera);
    }

    // ========================================================================
    // PUBLIC API
    // ========================================================================

    /**
     * Resizes the renderer and reallocates all offscreen MRT and mip pyramid buffers.
     * @param {number} width
     * @param {number} height
     */
    resize(width, height) {
        this.options.width = width;
        this.options.height = height;
        this.renderer.setSize(width, height, false);
        this.renderer.setPixelRatio(this.options.pixelRatio);

        const physicalW = Math.floor(width * this.options.pixelRatio);
        const physicalH = Math.floor(height * this.options.pixelRatio);
        this._allocateRenderTargets(physicalW, physicalH);
    }

    /**
     * Switches between Draft Mode (4x MSAA, DOF/Bloom bypassed for 120 FPS drawing)
     * and Presentation Mode (16x MSAA, full 6-pass pipeline).
     * @param {boolean} isDraft
     */
    setDraftMode(isDraft) {
        const nextDraftState = Boolean(isDraft);

        if (this._idleTimeoutId) {
            clearTimeout(this._idleTimeoutId);
            this._idleTimeoutId = null;
        }

        if (this.isDraftMode === nextDraftState) {
            return;
        }

        this.isDraftMode = nextDraftState;
        const desiredSamples = this.isDraftMode ? this.draftSamples : this.presentationSamples;

        if (this.mrtTarget && this.mrtTarget.samples !== desiredSamples) {
            this.mrtTarget.samples = desiredSamples;
        }
    }

    setPresentationMode() {
        this.setDraftMode(false);
    }

    /**
     * Convenience hook for pointer/camera orbit events: engages Draft Mode immediately
     * and automatically promotes back to Presentation Mode after 150ms of inactivity.
     */
    notifyInteraction() {
        this.setDraftMode(true);
        this._idleTimeoutId = setTimeout(() => {
            this.setDraftMode(false);
        }, this.options.idlePromotionDelayMs);
    }

    /**
     * Updates optical Depth of Field focus parameters (in meters).
     * @param {number} distance
     * @param {number} range
     */
    setFocusDistance(distance, range) {
        this.options.focusDistance = distance;
        this.options.focusRange = range;
        this.bokehMaterial.uniforms.uFocusDistance.value = distance;
        this.bokehMaterial.uniforms.uFocusRange.value = Math.max(0.0001, range);
    }

    /**
     * Updates the linear sRGB bloom composite intensity.
     * @param {number} strength
     */
    setBloomStrength(strength) {
        this.options.bloomStrength = strength;
        this.mixMaterial.uniforms.uBloomIntensity.value = strength;
    }

    /**
     * Executes the 6-pass PaperRocketsEngine compositing pipeline.
     * @param {THREE.Scene} scene
     * @param {THREE.Camera} camera
     */
    render(scene, camera) {
        const elapsedTime = this._clock.getElapsedTime();

        // --------------------------------------------------------------------
        // PASS 1: Background Clear (into gColor, zeroes gBloom, Depth = 1.0)
        // --------------------------------------------------------------------
        this.renderer.setRenderTarget(this.mrtTarget);
        this.renderer.setClearColor(0x000000, 0.0);
        this.renderer.clear(true, true, false);
        this._renderFullscreenQuad(this.backplateMaterial, this.mrtTarget);

        // --------------------------------------------------------------------
        // PASS 2: 3D Geometry Pass (Painter's Order + 16x/4x MSAA MRT)
        // --------------------------------------------------------------------
        this.renderer.render(scene, camera);

        // Fast-path exit for Draft Mode: bypass Bokeh DOF (Pass 3), Bloom Pyramid (Pass 4),
        // and Linear Composite (Pass 5) to maintain a locked 120 FPS on tablets.
        if (this.isDraftMode) {
            this.postFilterMaterial.uniforms.tInput.value = this.mrtTarget.textures[0];
            this.postFilterMaterial.uniforms.uTime.value = elapsedTime;
            this._renderFullscreenQuad(this.postFilterMaterial, null);
            return;
        }

        // --------------------------------------------------------------------
        // PASS 3: Bokeh Depth of Field (DOF)
        // --------------------------------------------------------------------
        this.bokehMaterial.uniforms.tColor.value = this.mrtTarget.textures[0];
        this.bokehMaterial.uniforms.tDepth.value = this.mrtTarget.depthTexture;
        this.bokehMaterial.uniforms.uNear.value = camera.near ?? 0.1;
        this.bokehMaterial.uniforms.uFar.value = camera.far ?? 1000.0;
        this._renderFullscreenQuad(this.bokehMaterial, this.dofTarget);

        // --------------------------------------------------------------------
        // PASS 4: 4-Tier Multi-Scale Bloom Pyramid (Separable Gaussian + Upsample)
        // --------------------------------------------------------------------
        let inputTex = this.mrtTarget.textures[1]; // gBloom (Location 1)

        // 4A. Downsample & Separable H/V Gaussian Blur across 4 tiers
        for (let i = 0; i < BLOOM_TIERS; i++) {
            const targetH = this.bloomMipsH[i];
            const targetV = this.bloomMipsV[i];

            // Horizontal Gaussian Pass
            this.bloomGaussianMaterial.uniforms.tInput.value = inputTex;
            this.bloomGaussianMaterial.uniforms.uDirection.value.set(1.0 / targetH.width, 0.0);
            this._renderFullscreenQuad(this.bloomGaussianMaterial, targetH);

            // Vertical Gaussian Pass
            this.bloomGaussianMaterial.uniforms.tInput.value = targetH.texture;
            this.bloomGaussianMaterial.uniforms.uDirection.value.set(0.0, 1.0 / targetV.height);
            this._renderFullscreenQuad(this.bloomGaussianMaterial, targetV);

            inputTex = targetV.texture;
        }

        // 4B. Progressive Upsample Pyramid
        let lowerMipTex = this.bloomMipsV[BLOOM_TIERS - 1].texture;
        for (let i = BLOOM_TIERS - 2; i >= 0; i--) {
            const currentMipTex = this.bloomMipsV[i].texture;
            const destTarget = this.bloomUpsampleTargets[i];
            const lowerTarget = this.bloomMipsV[i + 1];

            this.bloomUpsampleMaterial.uniforms.tCurrentMip.value = currentMipTex;
            this.bloomUpsampleMaterial.uniforms.tLowerMip.value = lowerMipTex;
            this.bloomUpsampleMaterial.uniforms.uTexelSize.value.set(
                1.0 / lowerTarget.width,
                1.0 / lowerTarget.height
            );
            this._renderFullscreenQuad(this.bloomUpsampleMaterial, destTarget);

            lowerMipTex = destTarget.texture;
        }

        // --------------------------------------------------------------------
        // PASS 5: Linear Composite Mixer (Scene + Bloom * bloomIntensity)
        // --------------------------------------------------------------------
        this.mixMaterial.uniforms.tScene.value = this.dofTarget.texture;
        this.mixMaterial.uniforms.tBloom.value = lowerMipTex;
        this._renderFullscreenQuad(this.mixMaterial, this.compositeTarget);

        // --------------------------------------------------------------------
        // PASS 6: Screen Post-Filters (Pixelation, Film Grain, sRGB Encoding)
        // --------------------------------------------------------------------
        this.postFilterMaterial.uniforms.tInput.value = this.compositeTarget.texture;
        this.postFilterMaterial.uniforms.uTime.value = elapsedTime;
        this._renderFullscreenQuad(this.postFilterMaterial, null);
    }

    /**
     * Releases all WebGL2 resources, framebuffers, textures, geometries, and materials.
     */
    dispose() {
        if (this._idleTimeoutId) {
            clearTimeout(this._idleTimeoutId);
            this._idleTimeoutId = null;
        }

        this._disposeRenderTargets();

        if (this._fsGeometry) this._fsGeometry.dispose();
        if (this.backplateMaterial) this.backplateMaterial.dispose();
        if (this.bokehMaterial) this.bokehMaterial.dispose();
        if (this.bloomGaussianMaterial) this.bloomGaussianMaterial.dispose();
        if (this.bloomUpsampleMaterial) this.bloomUpsampleMaterial.dispose();
        if (this.mixMaterial) this.mixMaterial.dispose();
        if (this.postFilterMaterial) this.postFilterMaterial.dispose();

        if (this.renderer) {
            this.renderer.dispose();
        }
    }
}

