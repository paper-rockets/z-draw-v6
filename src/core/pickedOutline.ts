import * as THREE from 'three';
import type { StudioEngine } from './studioEngine';

/**
 * Owner 2026-11-30 ("when they are selected I don't want a massive box, simply each item has a surrounding selection
 * line"): one thin line around every picked line, plant and insect. Drawn on the screen after the picture is finished:
 * each picked item is first drawn on its own, in its own number, into a small hidden picture; that is widened by a few
 * pixels, and a line is drawn where the numbers change. Nothing is added to the drawing and nothing runs with no pick.
 */
const REACH = 5; // how far from the item the line runs, in screen pixels
const COLOUR = new THREE.Vector3(0.03, 0.52, 0.86);
const pickId = { value: 0 };
const masks = new WeakMap<THREE.Material, THREE.Material>();
const plainMask = new THREE.ShaderMaterial({
  uniforms: { uPickId: pickId },
  vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform float uPickId; void main() { gl_FragColor = vec4(uPickId, 0.0, 0.0, 1.0); }',
  side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false,
});

/** The item's own material (so wind, growth and cut-out leaves stay true), writing its number instead of its colour. */
function maskOf(original: THREE.Material): THREE.Material {
  const made = masks.get(original);
  if (made) return made;
  const copy = original.clone();
  const write = 'gl_FragColor = vec4(uPickId, 0.0, 0.0, 1.0);';
  if ((original as THREE.ShaderMaterial).isShaderMaterial) {
    const from = original as THREE.ShaderMaterial, to = copy as THREE.ShaderMaterial;
    to.uniforms = { ...from.uniforms, uPickId: pickId };
    to.fragmentShader = from.fragmentShader.replace(/void\s+main\s*\(\s*(void)?\s*\)/, 'void zdPickedMain()')
      + `\nuniform float uPickId;\nvoid main() { zdPickedMain(); ${write} }\n`;
  } else {
    copy.onBeforeCompile = (shader, renderer) => {
      original.onBeforeCompile(shader, renderer);
      shader.uniforms.uPickId = pickId;
      shader.fragmentShader = 'uniform float uPickId;\n' + shader.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${write}`);
    };
    copy.customProgramCacheKey = () => original.customProgramCacheKey() + '|picked';
  }
  copy.blending = THREE.NoBlending;
  copy.transparent = false;
  copy.depthTest = false;
  copy.depthWrite = false;
  original.addEventListener('dispose', () => copy.dispose());
  masks.set(original, copy);
  return copy;
}

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
let gear: ReturnType<typeof build> | null = null;
function build() {
  const target = () => new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
  const spread = new THREE.ShaderMaterial({
    uniforms: { tMask: { value: null }, uStep: { value: new THREE.Vector2() }, uDiagonal: { value: 0 } },
    vertexShader: VERT,
    fragmentShader: `varying vec2 vUv; uniform sampler2D tMask; uniform vec2 uStep; uniform float uDiagonal;
      float at(float x, float y) { return texture2D(tMask, vUv + uStep * vec2(x, y)).r; }
      void main() {
        float m = max(at(0.0, 0.0), max(max(at(1.0, 0.0), at(-1.0, 0.0)), max(at(0.0, 1.0), at(0.0, -1.0))));
        if (uDiagonal > 0.5) m = max(m, max(max(at(1.0, 1.0), at(-1.0, 1.0)), max(at(1.0, -1.0), at(-1.0, -1.0))));
        gl_FragColor = vec4(m, 0.0, 0.0, 1.0);
      }`,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const line = new THREE.ShaderMaterial({
    uniforms: { tMask: { value: null }, uPx: { value: new THREE.Vector2() }, uColour: { value: COLOUR } },
    vertexShader: VERT,
    fragmentShader: `varying vec2 vUv; uniform sampler2D tMask; uniform vec2 uPx; uniform vec3 uColour;
      float at(vec2 o) { return texture2D(tMask, vUv + uPx * o).r; }
      void main() {
        float c = at(vec2(0.0)), n = 0.0;
        n += step(0.002, abs(at(vec2(1.0, 0.0)) - c)); n += step(0.002, abs(at(vec2(-1.0, 0.0)) - c));
        n += step(0.002, abs(at(vec2(0.0, 1.0)) - c)); n += step(0.002, abs(at(vec2(0.0, -1.0)) - c));
        n += 0.7 * step(0.002, abs(at(vec2(0.7, 0.7)) - c)); n += 0.7 * step(0.002, abs(at(vec2(-0.7, 0.7)) - c));
        n += 0.7 * step(0.002, abs(at(vec2(0.7, -0.7)) - c)); n += 0.7 * step(0.002, abs(at(vec2(-0.7, -0.7)) - c));
        if (n < 0.5) discard;
        gl_FragColor = vec4(uColour, min(1.0, n * 0.6));
      }`,
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), spread);
  quad.frustumCulled = false;
  return { a: target(), b: target(), spread, line, quad, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), size: new THREE.Vector2(), clear: new THREE.Color() };
}

/** Which lines get a surrounding line: the picked ones, or the whole layer / all lines when that is the target. */
function pickedIds(engine: StudioEngine): string[] {
  const scope = engine.outlineScope;
  if (scope === 'active_layer' || scope === 'strokes') {
    return [...engine.strokes].filter(([, s]) => scope === 'strokes' || s.descriptor.layerId === engine.activeLayerId).map(([id]) => id);
  }
  return engine.selectedStrokeIds;
}

/** Draws the lines round what is picked, on top of the finished picture. Called by the render loop. */
export function drawPickedOutline(engine: StudioEngine): void {
  const ids = pickedIds(engine);
  if (ids.length === 0 || engine.renderer.xr?.isPresenting) return;
  const renderer = engine.renderer;
  const g = (gear ??= build());
  renderer.getDrawingBufferSize(g.size);
  // Half size on a sharp (phone, tablet) screen, where a step that small cannot be seen.
  const ratio = renderer.getPixelRatio(), scale = ratio >= 1.5 ? 0.5 : 1;
  const w = Math.max(1, Math.round(g.size.x * scale)), h = Math.max(1, Math.round(g.size.y * scale));
  if (g.a.width !== w || g.a.height !== h) { g.a.setSize(w, h); g.b.setSize(w, h); }

  const autoClear = renderer.autoClear, alpha = renderer.getClearAlpha(), shadows = renderer.shadowMap.autoUpdate;
  const target = renderer.getRenderTarget();
  renderer.getClearColor(g.clear);
  renderer.autoClear = false;
  renderer.shadowMap.autoUpdate = false;
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(g.a);
  renderer.clear();

  ids.forEach((id, n) => {
    const entry = engine.strokes.get(id);
    if (!entry) return;
    pickId.value = ((n % 250) + 1) / 255;
    for (const mesh of entry.meshes) {
      if (!mesh.visible) continue;
      const put: [THREE.Mesh, THREE.Material | THREE.Material[], boolean][] = [];
      const living = !!mesh.userData?.botanicalId || !!mesh.userData?.insect;
      const parts: THREE.Mesh[] = [];
      mesh.traverse((o) => { if ((o as THREE.Mesh).material) parts.push(o as THREE.Mesh); });
      // Soft ground shadows are not part of the plant (unless it is made of nothing else, as rain and water are).
      const soft = (o: THREE.Mesh) => { const m = Array.isArray(o.material) ? o.material[0] : o.material; return o !== mesh && m.transparent && !m.depthWrite; };
      const allSoft = parts.every((o) => o === mesh || soft(o));
      for (const o of parts) {
        put.push([o, o.material, o.visible]);
        if (o === mesh) o.material = plainMask;
        else if (living && (allSoft || !soft(o))) o.material = Array.isArray(o.material) ? o.material.map(maskOf) : maskOf(o.material);
        else o.visible = false; // not part of the shape (soft shadow, cutout outline)
      }
      renderer.render(mesh, engine.camera);
      for (const [o, m, v] of put) { o.material = m; o.visible = v; }
    }
  });

  // Grown one step at a time, every other step with the corners, which makes the line's bends round.
  g.quad.material = g.spread;
  g.spread.uniforms.uStep.value.set(1 / w, 1 / h);
  const steps = Math.max(2, Math.min(8, Math.round(REACH * ratio * scale)));
  let from = g.a, to = g.b;
  for (let i = 0; i < steps; i++) {
    g.spread.uniforms.tMask.value = from.texture;
    g.spread.uniforms.uDiagonal.value = i % 2;
    renderer.setRenderTarget(to);
    renderer.render(g.quad, g.camera);
    [from, to] = [to, from];
  }

  g.quad.material = g.line;
  g.line.uniforms.tMask.value = from.texture;
  const px = Math.max(1, ratio);
  g.line.uniforms.uPx.value.set(px / g.size.x, px / g.size.y);
  renderer.setRenderTarget(null);
  renderer.render(g.quad, g.camera);

  renderer.setRenderTarget(target);
  renderer.setClearColor(g.clear, alpha);
  renderer.shadowMap.autoUpdate = shadows;
  renderer.autoClear = autoClear;
}
