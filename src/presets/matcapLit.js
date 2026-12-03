// Matcap-coloured lit material (owner 2026-11-20: twins must match their matcap but react to light; kept self-contained
// for reuse in other projects: needs only three.js, no app code).
//
// The colour is read from a matcap picture exactly like THREE.MeshMatcapMaterial (by the direction the surface faces
// the viewer), then the real scene light works on top: shine, clear-coat, reflections, shading from the light and
// shadows (cast and received). Part of the matcap colour is kept as its own light so the look stays true to the
// picture even on the shadow side; the rest is lit by the scene.
//
// Use:
//   import { createMatcapLitMaterial } from './matcapLit.js';
//   const mat = createMatcapLitMaterial(THREE, matcapTexture, { light: 0.55, roughness: 0.3, clearcoat: 0.5 });
//   mesh.material = mat; mesh.castShadow = mesh.receiveShadow = true;
// or merge the hooks into your own MeshPhysicalMaterial / MeshStandardMaterial params:
//   new THREE.MeshPhysicalMaterial({ ...params, ...matcapLitHooks(matcapTexture, { light: 0.55 }) })
//
// Options for the hooks:
//   light (0..1, default 0.55): how much of the colour is lit by the scene. 0 = looks exactly like the matcap and
//     ignores light (no shading, no received shadows); 1 = fully lit (shadows and shading strongest, may drift from
//     the picture). 0.4..0.7 is the useful range.
//   gain (default 0.85): brightness of the lit part, so a surface facing the key light looks about as bright as the picture.
// The matcap texture should have colorSpace = THREE.SRGBColorSpace (done by createMatcapLitMaterial / loadMatcapTexture).

/** onBeforeCompile + customProgramCacheKey for any MeshStandardMaterial / MeshPhysicalMaterial. */
export function matcapLitHooks(matcapTexture, opts = {}) {
  if (!matcapTexture) return {};
  const uniforms = {
    zdMatcap: { value: matcapTexture },
    zdMLight: { value: Math.max(0, Math.min(1, opts.light ?? 0.55)) },
    zdMGain: { value: opts.gain ?? 0.85 },
  };
  return {
    customProgramCacheKey: () => 'zd-matcap-lit-v1',
    onBeforeCompile: (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D zdMatcap; uniform float zdMLight; uniform float zdMGain;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  // Same picture lookup as MeshMatcapMaterial.
  vec3 zdView = normalize(vViewPosition);
  vec3 zdX = normalize(vec3(zdView.z, 0.0, -zdView.x));
  vec3 zdY = cross(zdView, zdX);
  vec2 zdUv = vec2(dot(zdX, normal), dot(zdY, normal)) * 0.495 + 0.5;
  vec3 zdCol = texture2D(zdMatcap, zdUv).rgb;
  diffuseColor.rgb = zdCol * zdMLight * zdMGain;          // lit by the scene (shading, shadows)
  totalEmissiveRadiance += zdCol * (1.0 - zdMLight);       // kept as painted
}`);
    },
  };
}

/** Loads a matcap picture (URL or data URL) as an sRGB texture. Cached per URL. */
const textureCache = new Map();
export function loadMatcapTexture(THREE, url) {
  if (!url) return null;
  if (textureCache.has(url)) return textureCache.get(url);
  const tex = new THREE.TextureLoader().load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(url, tex);
  return tex;
}

/** Resolves once every matcap picture loaded so far has arrived (for drawing pictures of the looks). */
export function matcapTexturesReady(timeoutMs = 10000) {
  const pending = [...textureCache.values()].map((t) => new Promise((res) => {
    const ok = () => t.image && (t.image.complete ?? true) && (t.image.naturalWidth ?? t.image.width ?? 1) > 0;
    if (ok()) return res();
    const id = setInterval(() => { if (ok()) { clearInterval(id); res(); } }, 50);
    setTimeout(() => { clearInterval(id); res(); }, timeoutMs);
  }));
  return Promise.all(pending);
}

/** Defaults that keep the colour true to the picture: weak room reflection (it washes colours out), soft shine. */
export const MATCAP_LIT_DEFAULTS = { roughness: 0.35, metalness: 0, envMapIntensity: 0.08, specularIntensity: 0.3 };

/** A ready MeshPhysicalMaterial. `matcap` is a THREE.Texture or a URL. Other options are MeshPhysicalMaterial params. */
export function createMatcapLitMaterial(THREE, matcap, opts = {}) {
  const { light, gain, ...params } = opts;
  const tex = typeof matcap === 'string' ? loadMatcapTexture(THREE, matcap) : matcap;
  return new THREE.MeshPhysicalMaterial({ color: 0xffffff, ...MATCAP_LIT_DEFAULTS, ...params, ...matcapLitHooks(tex, { light, gain }) });
}
