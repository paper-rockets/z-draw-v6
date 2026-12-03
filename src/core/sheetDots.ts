import * as THREE from 'three';

/**
 * The pattern printed on drawing sheets: faint grid lines or faint dots, both lighting up near the pen.
 * The dots are copied from Z Sketch 3D (concepts/sketch-lab/main.js, glassMat) on the owner's ask (2026-11-28:
 * "almost invisible dots that get highlighted a little when it detects your pen near it"). Owner, same day:
 * "grid or dotted ... both faint, but when the pen gets closer, that's when it highlights where you are",
 * plus a size the user picks (Sheet > Look > Pattern, Grid size).
 * The mesh keeps the old name 'DrawingPlaneGrid' so the sheet looks still find it.
 */

export type SheetPattern = 'lines' | 'dots';
const KEY = 'zd.sheet.pattern';

const read = (): { pattern: SheetPattern; size: number } => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { pattern: v.pattern === 'dots' ? 'dots' : 'lines', size: Number.isFinite(v.size) ? v.size : 100 };
  } catch { return { pattern: 'lines', size: 100 }; }
};
let settings = read();

// Shared by every sheet: one pen spot, one pattern, one size.
const penUniform = { value: new THREE.Vector3(1e6, 1e6, 1e6) };
const nearUniform = { value: 0 };
const modeUniform = { value: settings.pattern === 'dots' ? 1 : 0 };
const scaleUniform = { value: settings.size / 100 };
const allDots = new Set<THREE.Mesh>();
const listeners = new Set<() => void>();

export const getSheetPattern = () => settings;
export function setSheetPattern(change: Partial<{ pattern: SheetPattern; size: number }>): void {
  settings = { ...settings, ...change };
  settings.size = Math.min(200, Math.max(50, settings.size));
  modeUniform.value = settings.pattern === 'dots' ? 1 : 0;
  scaleUniform.value = settings.size / 100;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode: still works this visit */ }
  listeners.forEach((f) => f());
}
export function onSheetPatternChange(f: () => void): () => void { listeners.add(f); return () => listeners.delete(f); }

export function makeSheetDots(width: number, height: number, step: number): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    uniforms: {
      uDot: { value: new THREE.Color('#d4d4d8') },
      uA: { value: 0.3 },
      uStep: { value: step },
      uPen: penUniform,
      uNear: nearUniform,
      uMode: modeUniform,
      uScale: scaleUniform,
    },
    vertexShader: `varying vec2 vL; varying vec3 vW;
      void main() {
        // A sheet pulled wider or taller (sheet marks, 2026-11-30) gets more squares, not stretched ones.
        vL = position.xy * vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `uniform vec3 uDot; uniform float uA, uStep, uNear, uMode, uScale; uniform vec3 uPen;
      varying vec2 vL; varying vec3 vW;
      void main() {
        vec2 g = vL / (uStep * uScale);
        vec2 f = abs(fract(g + 0.5) - 0.5);          // distance to the nearest grid line, in steps
        float nd = 1.0 - smoothstep(0.2, 1.1, distance(vW, uPen));
        float near = uNear * nd;
        float m;
        if (uMode > 0.5) {                            // dots: one at every crossing, a little bigger near the pen
          float d = length(f);
          float r = 0.055 + near * 0.03;
          float aa = max(fwidth(d), 0.004);
          m = 1.0 - smoothstep(r - aa, r + aa, d);
        } else {                                      // lines: thin, a little bolder near the pen
          vec2 aa2 = max(fwidth(g), vec2(0.004));
          vec2 w = vec2(0.012 + near * 0.012) + aa2 * 0.5;
          vec2 l = 1.0 - smoothstep(w - aa2, w + aa2, f);
          m = max(l.x, l.y);
        }
        float base = uMode > 0.5 ? uA : uA * 0.4;      // lines cover more of the sheet, so they rest fainter than dots
        float a = m * (base + near * 0.55);
        if (a < 0.003) discard;
        gl_FragColor = vec4(uDot, a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.position.z = 0.001;
  mesh.name = 'DrawingPlaneGrid';
  mesh.raycast = () => {};
  mesh.renderOrder = 1;
  allDots.add(mesh);
  return mesh;
}

/** Colour and strength of a sheet's pattern (the old grid line colour and opacity). */
export function setSheetDotsLook(grid: THREE.Object3D, color: THREE.ColorRepresentation, opacity: number): void {
  const mat = (grid as THREE.Mesh).material as THREE.ShaderMaterial | THREE.LineBasicMaterial;
  if ((mat as THREE.ShaderMaterial).isShaderMaterial) {
    const u = (mat as THREE.ShaderMaterial).uniforms;
    u.uDot.value.set(color);
    u.uA.value = Math.min(1, opacity * 0.9); // almost invisible until the pen comes near
  } else {
    (mat as THREE.LineBasicMaterial).color.set(color);
    mat.opacity = opacity;
  }
}

const raycaster = new THREE.Raycaster();
const hits: THREE.Intersection[] = [];

/** Moves the glow to where the pen points (normalised screen coords), or hides it with null. */
export function updateSheetPen(camera: THREE.Camera, ndc: { x: number; y: number } | null): void {
  if (!ndc) { nearUniform.value = 0; return; }
  raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  let best: THREE.Intersection | null = null;
  for (const dots of allDots) {
    const sheet = dots.parent;
    if (!sheet || !sheet.parent) { if (!sheet) allDots.delete(dots); continue; }
    if (!dots.visible || !sheet.visible) continue;
    hits.length = 0;
    raycaster.intersectObject(sheet, false, hits);
    if (hits[0] && (!best || hits[0].distance < best.distance)) best = hits[0];
  }
  if (best) { penUniform.value.copy(best.point); nearUniform.value = 1; } else nearUniform.value = 0;
}
