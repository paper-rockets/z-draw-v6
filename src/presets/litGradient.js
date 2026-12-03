// Owner 2026-11-20: colour blend for Lit twins ('gradient' in docs/lit-twins-fix/PROMPT-fix-twins.md) and the
// patchy dichroic coating ('dichroic').
// gradient: f = pow(1 - facing, power): 0 where the surface faces the viewer, 1 at the edge. The body colour blends
//   centre > middle > edge (or centre > edge) by f, optional hard toon bands (steps), optional glow at the centre or edge.
//   On a metal the body colour is the reflection colour, so the blend tints the reflection.
// flake: { amount 0..1, scale }: glitter flakes (tiny tilted glossy cells that catch the light).
// dichroic: { scale, swirl, speed }: the thin-film coating (MeshPhysicalMaterial iridescence) gets a thickness that
//   changes across the surface (smooth 3D noise in object space) instead of one thickness everywhere, so the colours
//   flow in patches like dichroic glass or oil on water. Needs iridescence > 0 and a thickness range (iridescenceThicknessMinimum / Maximum).
// The real light, shine, clear-coat, reflections and shadows still work on top (MeshPhysicalMaterial + onBeforeCompile).
// Returns material settings to merge into the MeshPhysicalMaterial params: { onBeforeCompile, customProgramCacheKey }.
export function litGradientHooks(g, T, d, f) {
  const hasG = !!(g && g.centre && g.edge);
  const hasD = !!d;
  const hasF = !!(f && f.amount > 0);
  if (!hasG && !hasD && !hasF) return {};
  const lin = (hex) => new T.Color(hex); // working (linear) colour space
  const uniforms = hasG ? {
    zdGCentre: { value: lin(g.centre) },
    zdGMiddle: { value: lin(g.middle || g.centre) },
    zdGEdge: { value: lin(g.edge) },
    zdGPower: { value: Math.max(0.1, Number(g.power) || 1.5) },
    zdGHasMid: { value: g.middle ? 1 : 0 },
    zdGSteps: { value: Math.max(0, Math.round(Number(g.steps) || 0)) },
    zdGCentreGlow: { value: Number(g.centreGlow) || 0 },
    zdGEdgeGlow: { value: Number(g.edgeGlow) || 0 },
  } : {};
  if (hasD) Object.assign(uniforms, {
    zdDScale: { value: Number(d.scale) || 1.5 },
    zdDSwirl: { value: Number(d.swirl) || 0.6 },
  });
  if (hasF) Object.assign(uniforms, {
    zdFAmount: { value: Math.min(1, Number(f.amount)) },
    zdFScale: { value: Number(f.scale) || 70 },
  });
  const key = `zd-gradient-v3-${hasG ? 'g' : ''}${hasD ? 'd' : ''}${hasF ? 'f' : ''}`;
  return {
    customProgramCacheKey: () => key,
    onBeforeCompile: (shader) => {
      Object.assign(shader.uniforms, uniforms);
      if (hasD || hasF) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 zdObj;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nzdObj = position;');
      }
      let head = '';
      if (hasG) head += `
uniform vec3 zdGCentre; uniform vec3 zdGMiddle; uniform vec3 zdGEdge;
uniform float zdGPower; uniform float zdGHasMid; uniform float zdGSteps; uniform float zdGCentreGlow; uniform float zdGEdgeGlow;`;
      if (hasD || hasF) head += `
varying vec3 zdObj;
float zdHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`;
      if (hasF) head += `
uniform float zdFAmount; uniform float zdFScale;`;
      if (hasD) head += `
uniform float zdDScale; uniform float zdDSwirl;
float zdNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(zdHash(i), zdHash(i + vec3(1,0,0)), f.x), mix(zdHash(i + vec3(0,1,0)), zdHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(zdHash(i + vec3(0,0,1)), zdHash(i + vec3(1,0,1)), f.x), mix(zdHash(i + vec3(0,1,1)), zdHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>' + head);
      // Glitter flakes (Glaze 'flake'): some tiny cells get a tilted, glossy normal, so they catch the light as you turn.
      // Replaced first so it runs AFTER the colour blend below (the blend reads the smooth normal).
      if (hasF) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 zdC = floor(zdObj * zdFScale);
  if (zdHash(zdC + 0.37) > 1.0 - zdFAmount * 0.45) {
    vec3 zdR = vec3(zdHash(zdC + 1.3), zdHash(zdC + 2.7), zdHash(zdC + 4.1)) * 2.0 - 1.0;
    normal = normalize(normal + zdR * 0.85);
    roughnessFactor = min(roughnessFactor, 0.1);
  }
}`);
      if (hasG) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float zdF = pow(clamp(1.0 - abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), zdGPower);
  if (zdGSteps > 1.5) zdF = min(floor(zdF * zdGSteps) / (zdGSteps - 1.0), 1.0);
  vec3 zdCol = zdGHasMid > 0.5
    ? (zdF < 0.5 ? mix(zdGCentre, zdGMiddle, zdF * 2.0) : mix(zdGMiddle, zdGEdge, zdF * 2.0 - 1.0))
    : mix(zdGCentre, zdGEdge, zdF);
  diffuseColor.rgb = zdCol;
  totalEmissiveRadiance += zdGCentre * zdGCentreGlow * (1.0 - zdF) + zdGEdge * zdGEdgeGlow * zdF;
}`);
      if (hasD) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_IRIDESCENCE
{
  vec3 zdP = zdObj * zdDScale;
  zdP += zdDSwirl * vec3(zdNoise(zdP + 11.3), zdNoise(zdP + 27.1), zdNoise(zdP + 5.7)); // swirl: bends the patches
  float zdN = zdNoise(zdP) * 0.65 + zdNoise(zdP * 2.3 + 3.1) * 0.35;
  material.iridescenceThickness = mix(iridescenceThicknessMinimum, iridescenceThicknessMaximum, smoothstep(0.15, 0.85, zdN));
}
#endif`);
    },
  };
}
