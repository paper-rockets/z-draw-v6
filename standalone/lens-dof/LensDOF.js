// LensDOF: a depth-of-field effect for any three.js (WebGL) app. Only needs `three`.
//
//   import { LensDOF } from './LensDOF.js';
//   const dof = new LensDOF(renderer);          // once
//   dof.setSize(width, height);                 // on every resize (CSS pixels)
//   dof.render(scene, camera);                  // instead of renderer.render(scene, camera)
//   dof.settings.autofocus = false; dof.settings.focusDistance = 4;   // change anything, any time
//
// It draws the scene into an offscreen picture with a depth texture, then blurs it by distance from the
// focus (thin-lens or artistic), gathering over a disc with extra weight on bright spots (bokeh).
// Tone mapping and output colour space come from the renderer, as if you had drawn straight to the screen.
// Same shader as Z Draw (lens-dof-glsl.js).

import * as THREE from 'three';
import { LENS_DOF_UNIFORMS_GLSL, LENS_DOF_FUNCTIONS_GLSL } from './lens-dof-glsl.js';

export const LENS_DOF_DEFAULTS = {
  enabled: true,
  autofocus: true,        // focus on what is at the picture centre
  focusDistance: 2.5,     // scene units, when autofocus is off
  range: 0.4,             // scene units kept sharp (artistic model)
  blur: 0.03,             // artistic blur amount, fraction of picture height
  thinLens: false,        // true: real lens maths (focalLength + fNumber)
  focalLength: 135,       // mm
  fNumber: 1.2,
  samples: 32,            // 4 to 64
  maxRadius: 0.1,         // biggest blur, fraction of picture height
  bokehGain: 0.6,
  bokehThreshold: 0.6,
  bokehPower: 0.5,
  denoise: 1,             // 0 to 1: smooths the grain in blurred parts (sharp parts are never touched)
};

// Their "ultramock" look, read from dof.niccolofanton.dev: artistic, distance 20.25, range 2, 64 samples, radius 0.025.
export const LENS_DOF_PRESETS = {   // all focus on the picture centre, so they suit any scene
  photographic: { thinLens: true, focalLength: 85, fNumber: 1.4, autofocus: true, samples: 40, maxRadius: 0.1 },
  'dreamy portrait': { thinLens: true, focalLength: 135, fNumber: 1.2, autofocus: true, samples: 56, maxRadius: 0.14, bokehGain: 1.2 },
  'deep focus': { thinLens: true, focalLength: 35, fNumber: 11, autofocus: true, samples: 24, maxRadius: 0.04 },
  ultramock: { thinLens: false, autofocus: true, range: 0.4, blur: 0.04, samples: 64, maxRadius: 0.05 },
};

// Real lenses (full-frame, 36 x 24 mm sensor). Pick one with dof.applyLens(name, camera): it sets focal length and f-stop for the blur
// and, if you pass the camera, the matching field of view. Blur SIZE and field of view are physically right; the lens "character"
// (cat-eye corners, swirl, colour fringes, glow wide open) is not simulated.
export const LENS_PRESETS = {
  'Canon 24mm f/1.4': { focalLength: 24, fNumber: 1.4 },
  'Canon 35mm f/1.4': { focalLength: 35, fNumber: 1.4 },
  'Canon 50mm f/1.2': { focalLength: 50, fNumber: 1.2 },
  'Canon 50mm f/1.8': { focalLength: 50, fNumber: 1.8 },
  'Canon 85mm f/1.2': { focalLength: 85, fNumber: 1.2 },
  'Canon 85mm f/1.8': { focalLength: 85, fNumber: 1.8 },
  'Canon 100mm f/2.8 macro': { focalLength: 100, fNumber: 2.8 },
  'Canon 135mm f/2': { focalLength: 135, fNumber: 2 },
  'Canon 200mm f/2': { focalLength: 200, fNumber: 2 },
  'Wide 24mm f/8 (deep focus)': { focalLength: 24, fNumber: 8 },
};

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 uResolution;
${LENS_DOF_UNIFORMS_GLSL}
varying vec2 vUv;
float rand(vec2 co) { return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453); }
${LENS_DOF_FUNCTIONS_GLSL}
void main() {
  vec3 colour = texture2D(tDiffuse, vUv).rgb;
  colour = applyLensBlur(vUv, colour);
  gl_FragColor = vec4(colour, 1.0);
}
`;

// Denoise: smooths only the blurred pixels, so sharp parts stay sharp and the grain of the sample pattern goes.
// How blurred a pixel is comes from the depth (its own blur, or a blurry thing just in front of it), worked out again
// here with the same lens maths. Each neighbour counts as much as it is blurred itself, so sharp edges do not smear.
// Then tone mapping and colour space, as for the screen.
const DENOISE_FRAGMENT = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 uResolution;
${LENS_DOF_UNIFORMS_GLSL}
uniform vec2 uTexel;
uniform float uStrength;
varying vec2 vUv;
float rand(vec2 co) { return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453); }
${LENS_DOF_FUNCTIONS_GLSL}
float blurAmountAt(vec2 p, float focus, float px) {
  return clamp(dofCoc(dofLinearDepth(p), focus) / (6.0 * px) - 0.15, 0.0, 1.0);
}
void main() {
  float px = 1.0 / uResolution.y;
  float focus = uDofAutofocus ? dofLinearDepth(vec2(0.5)) : uFocusDistance;
  float dC = dofLinearDepth(vUv);
  float k = blurAmountAt(vUv, focus, px);
  // A sharp pixel next to a blurry thing in front of it is also an edge that can show grain.
  vec2 reach = vec2(uDofMaxRadius * uResolution.y / uResolution.x, uDofMaxRadius) * 0.5;
  for (int i = 0; i < 4; i++) {
    vec2 dir = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(-1.0, 0.0) : i == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
    vec2 p = vUv + dir * reach;
    if (dofLinearDepth(p) < dC) k = max(k, blurAmountAt(p, focus, px));
  }
  k *= uStrength;
  vec3 c = texture2D(tInput, vUv).rgb;
  vec3 colour = c;
  if (k > 0.01) {
    vec2 d = uTexel * mix(1.0, 2.0, k);
    vec3 sum = c;
    float wsum = 1.0;
    // 8 bilinear taps on a ring: covers about a 5 x 5 neighbourhood.
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.78539816;
      vec2 o = vec2(cos(a), sin(a)) * 1.5 * d;
      float w = max(blurAmountAt(vUv + o, focus, px), k * 0.5);
      sum += texture2D(tInput, vUv + o).rgb * w;
      wsum += w;
    }
    colour = mix(c, sum / wsum, k);
  }
  gl_FragColor = vec4(colour, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class LensDOF {
  constructor(renderer, settings = {}) {
    this.renderer = renderer;
    this.settings = { ...LENS_DOF_DEFAULTS, ...settings };
    this._width = 1;
    this._height = 1;

    this._target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      depthTexture: new THREE.DepthTexture(1, 1),
    });
    // Quarter-size blurred copy for wide blurs. Made by our own pass (4 taps, each a bilinear 2x2 average = a 4x4 box),
    // never by GPU mipmaps: phones built half-float mipmaps wrong (pink wash, blue ring round sharp objects).
    this._low = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    // The blurred picture before denoise (alpha = how blurred each pixel is).
    this._mid = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this._denoiseMaterial = new THREE.ShaderMaterial({
      // Filled in below: shares the lens uniforms of the blur pass (same objects, so they always match).
      uniforms: { tInput: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) }, uStrength: { value: 1 } },
      vertexShader: VERTEX,
      fragmentShader: DENOISE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this._downMaterial = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) } },
      vertexShader: VERTEX,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform vec2 uTexel; varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, -1.0)).rgb
                 + texture2D(tDiffuse, vUv + uTexel * vec2( 1.0, -1.0)).rgb
                 + texture2D(tDiffuse, vUv + uTexel * vec2(-1.0,  1.0)).rgb
                 + texture2D(tDiffuse, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
          gl_FragColor = vec4(c * 0.25, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this._material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uFocusDistance: { value: 2.5 },
        uAperture: { value: 0.03 },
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
        tDofLow: { value: null },
        uDofHasLow: { value: true },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    for (const [name, uniform] of Object.entries(this._material.uniforms)) this._denoiseMaterial.uniforms[name] = uniform;
    // One big triangle covers the screen.
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this._quad = new THREE.Mesh(geometry, this._material);
    this._quad.frustumCulled = false;
    this._scene = new THREE.Scene();
    this._scene.add(this._quad);
    this._camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const size = renderer.getSize(new THREE.Vector2());
    this.setSize(size.x, size.y);
  }

  /** Call on every resize, with the size in CSS pixels (the same numbers you give renderer.setSize). */
  setSize(width, height) {
    this._width = Math.max(1, width);
    this._height = Math.max(1, height);
    const ratio = this.renderer.getPixelRatio();
    const w = Math.max(1, Math.floor(this._width * ratio));
    const h = Math.max(1, Math.floor(this._height * ratio));
    this._target.setSize(w, h);
    this._low.setSize(Math.max(1, Math.floor(w / 4)), Math.max(1, Math.floor(h / 4)));
    this._downMaterial.uniforms.uTexel.value.set(1 / w, 1 / h);
    this._mid.setSize(w, h);
    this._denoiseMaterial.uniforms.uTexel.value.set(1 / w, 1 / h);
    this._material.uniforms.uResolution.value.set(w, h);
  }

  /** Apply one of LENS_DOF_PRESETS (or any partial settings object). */
  applyPreset(preset, camera = null) {
    const spec = typeof preset === 'string' ? LENS_DOF_PRESETS[preset] : preset;
    if (!spec) throw new Error('LensDOF: unknown preset ' + preset);
    Object.assign(this.settings, spec);
    // Real-lens presets also set the camera's field of view, so the picture keeps the lens's framing.
    if (camera && this.settings.thinLens) { camera.fov = 2 * Math.atan(12 / this.settings.focalLength) * 180 / Math.PI; camera.updateProjectionMatrix(); }
  }

  /** Simulate a real lens: thin-lens mode, focal length and f-stop (a LENS_PRESETS name, or {focalLength, fNumber}).
   *  Pass the camera to also set its vertical field of view to match a 24 mm tall sensor. Scene units are read as metres. */
  applyLens(lens, camera = null) {
    const spec = typeof lens === 'string' ? LENS_PRESETS[lens] : lens;
    if (!spec) throw new Error('LensDOF: unknown lens ' + lens);
    Object.assign(this.settings, { thinLens: true, focalLength: spec.focalLength, fNumber: spec.fNumber });
    if (camera) { camera.fov = 2 * Math.atan(12 / spec.focalLength) * 180 / Math.PI; camera.updateProjectionMatrix(); }
  }

  /** Use instead of renderer.render(scene, camera). Draws to the screen, or to `outputTarget` if given. */
  render(scene, camera, outputTarget = null) {
    const r = this.renderer;
    if (!this.settings.enabled) {
      r.setRenderTarget(outputTarget);
      r.render(scene, camera);
      return;
    }
    const s = this.settings;
    const u = this._material.uniforms;
    u.uFocusDistance.value = s.focusDistance;
    u.uAperture.value = s.blur;
    u.uDofAutofocus.value = s.autofocus;
    u.uDofRange.value = s.range;
    u.uDofThinLens.value = s.thinLens;
    u.uDofFocalLength.value = s.focalLength;
    u.uDofFNumber.value = s.fNumber;
    u.uDofSamples.value = Math.max(4, Math.min(64, Math.round(s.samples)));
    u.uDofMaxRadius.value = s.maxRadius;
    u.uBokehGain.value = s.bokehGain;
    u.uBokehThreshold.value = s.bokehThreshold;
    u.uBokehPower.value = s.bokehPower;
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;

    const previous = r.getRenderTarget();
    r.setRenderTarget(this._target);
    r.clear();
    r.render(scene, camera);

    // Quarter-size blurred copy.
    this._quad.material = this._downMaterial;
    this._downMaterial.uniforms.tDiffuse.value = this._target.texture;
    r.setRenderTarget(this._low);
    r.render(this._scene, this._camera);

    this._quad.material = this._material;
    u.tDiffuse.value = this._target.texture;
    u.tDepth.value = this._target.depthTexture;
    u.tDofLow.value = this._low.texture;
    r.setRenderTarget(this._mid);
    r.render(this._scene, this._camera);

    // Denoise the blurred parts, then tone map to the screen (or outputTarget).
    this._quad.material = this._denoiseMaterial;
    this._denoiseMaterial.uniforms.tInput.value = this._mid.texture;
    this._denoiseMaterial.uniforms.uStrength.value = s.denoise;
    r.setRenderTarget(outputTarget);
    r.render(this._scene, this._camera);
    this._quad.material = this._material;
    r.setRenderTarget(previous);
  }

  dispose() {
    this._target.depthTexture?.dispose();
    this._target.dispose();
    this._low.dispose();
    this._mid.dispose();
    this._denoiseMaterial.dispose();
    this._downMaterial.dispose();
    this._material.dispose();
    this._quad.geometry.dispose();
  }
}
