// Cheap Glow halo (owner OK'd, 2026-10-28): a soft see-through strip around Glow lines only.
// No bloom and no full-screen pass: each Glow line gets one extra draw of its own triangles,
// pushed a few screen pixels outward and faded from the line's middle to nothing at the halo's edge.
// Glow quality (owner 2026-10-28): Low = that one halo; High (PC only) = three halos, a tight bright one,
// a middle one and a wide faint one, for a smoother fade. Still no full-screen pass.
import * as THREE from 'three';

const haloVertex = /* glsl */`
attribute vec4 color;
attribute vec3 normalUp;
attribute vec3 normalSide;
uniform vec2 uResolution;
uniform float uGlow;
uniform float uWidth;
varying vec4 vColor;
varying float vMiddle;
void main() {
  // normalUp + normalSide points from the line's middle out to this corner.
  vec3 out3 = normalize(mat3(modelMatrix) * (normalUp + normalSide));
  vec3 outView = normalize(mat3(viewMatrix) * out3);
  vec4 clip = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  float px = (8.0 + 18.0 * uGlow) * uWidth * max(1.0, uResolution.y / 1000.0);
  clip.xy += outView.xy * px * 2.0 / uResolution * clip.w;
  gl_Position = clip;
  vColor = color;
  // 1 on the corner that faces the eye (the line's middle), 0 on the side corners (the halo's edge).
  vMiddle = 1.0 - length(outView.xy);
}
`;

const haloFragment = /* glsl */`
uniform float uGlow;
uniform float uOpacity;
uniform float uStrength;
uniform float uFall;
varying vec4 vColor;
varying float vMiddle;
void main() {
  float a = pow(clamp(vMiddle, 0.0, 1.0), uFall) * (0.35 + 0.55 * uGlow) * uStrength * vColor.a * uOpacity;
  if (a < 0.004) discard;
  gl_FragColor = sRGBTransferEOTF(vec4(vColor.rgb, a));
  #include <colorspace_fragment>
}
`;

export type GlowQuality = 'low' | 'high';

/** One halo per entry: width (times the Low halo's), strength, fade (higher = fades sooner). */
const LAYERS: Record<GlowQuality, Array<{ width: number; strength: number; fall: number }>> = {
  low: [{ width: 1, strength: 1, fall: 1.3 }],
  high: [
    { width: 0.45, strength: 0.9, fall: 1.0 },
    { width: 1.2, strength: 0.6, fall: 1.3 },
    { width: 2.6, strength: 0.4, fall: 1.8 },
  ],
};

const QUALITY_KEY = 'zd-glow-quality';

/** High is for the PC only: a phone or tablet (touch screen) always uses Low. */
export function canUseHighGlow(): boolean {
  try { return !window.matchMedia?.('(pointer: coarse)').matches; } catch { return true; }
}

let quality: GlowQuality = (() => {
  try { return canUseHighGlow() && localStorage.getItem(QUALITY_KEY) === 'high' ? 'high' : 'low'; } catch { return 'low'; }
})();
let engine: { markDirty(): void } | null = null;

export function getGlowQuality(): GlowQuality { return quality; }

export function setGlowQuality(next: GlowQuality): void {
  quality = next === 'high' && canUseHighGlow() ? 'high' : 'low';
  try { localStorage.setItem(QUALITY_KEY, quality); } catch { /* private window: lasts this visit only */ }
  engine?.markDirty();
}

/** The render loop hands itself over each frame so a quality change redraws at once. */
export function setGlowHaloRedraw(e: { markDirty(): void }): void { engine = e; }

const haloPool = new Map<string, THREE.ShaderMaterial>();

function haloMaterialFor(glow: number, opacity: number, resolution: THREE.IUniform, q: GlowQuality, layer: number): THREE.ShaderMaterial {
  const key = `${glow}|${opacity.toFixed(3)}|${q}|${layer}`;
  const hit = haloPool.get(key);
  if (hit) return hit;
  const l = LAYERS[q][layer];
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uResolution: resolution,
      uGlow: { value: glow },
      uOpacity: { value: opacity },
      uWidth: { value: l.width },
      uStrength: { value: l.strength },
      uFall: { value: l.fall },
    },
    vertexShader: haloVertex,
    fragmentShader: haloFragment,
    side: THREE.FrontSide,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  mat.userData.isGlowHalo = true;
  haloPool.set(key, mat);
  return mat;
}

/** Each line's halos, and the quality they were made for. */
const halos = new WeakMap<THREE.Object3D, { quality: GlowQuality; meshes: THREE.Mesh[] }>();
const noRaycast = () => {};

function isGlowLineMaterial(m: THREE.Material | THREE.Material[] | undefined): m is THREE.ShaderMaterial {
  return !!m && !Array.isArray(m) && (m as THREE.Material).userData?.rocketKind === 'GLOW';
}

function haloMaterialsOf(lineMat: THREE.ShaderMaterial, q: GlowQuality): THREE.ShaderMaterial[] {
  // Kept on the line material (its glow and opacity never change), so each frame is a plain lookup.
  const h = lineMat.userData.glowHalo as { glow: number; opacity: number; mats?: Partial<Record<GlowQuality, THREE.ShaderMaterial[]>> };
  h.mats ??= {};
  // The line's uResolution is the shared one the app updates each frame.
  return h.mats[q] ??= LAYERS[q].map((_, i) => haloMaterialFor(h.glow, h.opacity, lineMat.uniforms.uResolution, q, i));
}

function dropHalos(line: THREE.Object3D): void {
  const set = halos.get(line);
  if (!set) return;
  for (const m of set.meshes) m.removeFromParent();
  halos.delete(line);
}

/** Hooks a Glow line material so every line drawn with it gets its halos (added on its first drawn frame). */
export function attachGlowHalo(lineMat: THREE.ShaderMaterial, glow: number, opacity: number): void {
  lineMat.userData.glowHalo = { glow, opacity };
  lineMat.onBeforeRender = (_r, _s, _c, geometry, object) => {
    const line = object as THREE.Mesh;
    if (!line.isMesh || halos.has(line) || !geometry.getAttribute('normalUp')) return;
    const q = quality;
    const meshes = haloMaterialsOf(lineMat, q).map((mat, i) => {
      const halo = new THREE.Mesh(geometry, mat);
      halo.name = 'GlowHalo';
      halo.userData.isHelper = true;
      halo.userData.isGlowHalo = true;
      halo.raycast = noRaycast;
      halo.castShadow = false;
      halo.receiveShadow = false;
      // Widest drawn first, so the tight bright halo sits on top.
      halo.renderOrder = line.renderOrder + LAYERS[q].length - i;
      // Follow the line: drop the halos when the line stops being Glow or the quality changes
      // (the line's next frame makes new ones), pick up a new geometry or strength.
      halo.onBeforeRender = () => {
        const m = line.material;
        if (halo.parent !== line || !isGlowLineMaterial(m) || quality !== q) {
          dropHalos(line);
          engine?.markDirty();
          return;
        }
        if (halo.geometry !== line.geometry) halo.geometry = line.geometry;
        const want = haloMaterialsOf(m, q)[i];
        if (halo.material !== want) halo.material = want;
      };
      line.add(halo);
      return halo;
    });
    halos.set(line, { quality: q, meshes });
  };
}
