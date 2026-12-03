// Toon "net" picture + the GLSL that draws from it: the bright wobbly light net in the shallows,
// big soft light patches over the open sea, lacy foam (lines with round holes) and scalloped
// foam edges. One small seamless picture made at start, no extra passes.
//   R = distance to the nearest cell edge, big cells (8 per tile)    -> light net, lace
//   G = distance to the nearest cell corner, big cells                -> round blobs where lines meet
//   B = distance to the nearest cell edge, small cells (20 per tile)  -> fine lace
//   A = distance to the cell middle, big cells                        -> round bumps (scallops)
// All in cell widths x2, clamped to 0..1.
import * as THREE from 'three';

function cellLayer(n, seed) {
  let s = seed;
  const rnd = () => (s = (s*16807) % 2147483647)/2147483647;
  const pts = [];
  for (let j = 0; j < n*n; j++) pts.push([0.15 + 0.7*rnd(), 0.15 + 0.7*rnd()]);
  return (x, y) => {
    const ci = Math.floor(x*n), cj = Math.floor(y*n);
    let d1 = 9, d2 = 9, d3 = 9;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const ii = ((ci + di) % n + n) % n, jj = ((cj + dj) % n + n) % n, q = pts[jj*n + ii];   // wrapped = seamless
      const dx = x*n - (ci + di + q[0]), dy = y*n - (cj + dj + q[1]);
      const d = Math.sqrt(dx*dx + dy*dy);
      if (d < d1) { d3 = d2; d2 = d1; d1 = d; } else if (d < d2) { d3 = d2; d2 = d; } else if (d < d3) d3 = d;
    }
    return [d2 - d1, d3 - d1, d1];
  };
}

export function createNetTexture(size = 512) {
  const big = cellLayer(8, 11), small = cellLayer(20, 29);
  const data = new Uint8Array(size*size*4);
  const c = v => Math.round(THREE.MathUtils.clamp(v, 0, 1)*255);
  // bend the picture with waves that repeat exactly across the tile, so the cell edges come out
  // curvy (painted light net), not straight like cracked glass
  const T = Math.PI*2;
  const bendX = (u, v) => 0.022*Math.sin(T*(3*u + 2*v) + 1.3) + 0.012*Math.sin(T*(7*u - 5*v) + 4.1) + 0.006*Math.sin(T*(13*u + 11*v));
  const bendY = (u, v) => 0.022*Math.sin(T*(-2*u + 3*v) + 2.2) + 0.012*Math.sin(T*(5*u + 7*v) + 0.7) + 0.006*Math.sin(T*(11*u - 13*v) + 3.0);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u0 = (x + 0.5)/size, v0 = (y + 0.5)/size;
    const u = u0 + bendX(u0, v0), v = v0 + bendY(u0, v0);
    const b = big(u, v), s = small(u0 + bendX(v0, u0)*0.6, v0 + bendY(v0, u0)*0.6), k = (y*size + x)*4;
    data[k] = c(b[0]*2); data[k + 1] = c(b[1]*2); data[k + 2] = c(s[0]*2); data[k + 3] = c(b[2]*1.4);
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// needs NOISE_GLSL before it
export const TOON_NET_GLSL = /* glsl */`
uniform sampler2D tNet;
float aaStep(float edge, float x){ float w = max(fwidth(x), 1e-4); return smoothstep(edge - w, edge + w, x); }
// net picture at p (metres), cell size in metres, lines pushed about by slow noise so they wobble
vec4 netAt(vec2 p, float cell, float t){
  vec2 q = p/cell;
  q += (vec2(wNoise(q*0.4 + vec2(t*0.11, 0.0)), wNoise(q*0.4 + vec2(5.2, -t*0.09))) - 0.5)*0.7
     + (vec2(wNoise(q*1.3 + vec2(1.7, t*0.2)), wNoise(q*1.3 + vec2(-t*0.17, 8.1))) - 0.5)*0.3;   // two sizes of wobble: curvy lines
  return texture2D(tNet, q/8.0);
}
// the light net: thin bright lines joining into cells, round blobs where they meet; 0..1
float lightNet(vec2 p, float cell, float t, float width){
  vec4 n = netAt(p, cell, t);
  width *= 0.55 + 0.9*wNoise(p/cell*0.7 + 2.0);   // lines thicker in places, thinner in others
  float line = 1.0 - aaStep(width, n.r);
  float blob = 1.0 - aaStep(width*2.2, n.g);
  float fade = 1.0 - smoothstep(0.06, 0.2, fwidth(n.r));   // too small on screen: fade out, no shimmer
  return max(line, blob)*fade;
}
// lacy foam: amount 0..1 thickens the net lines until the holes close (1 = solid white)
// (n = netAt(p, 1.6, t*0.5), fine = foamFine(p, n): worked out once when foam and rim both need them)
float foamFine(vec2 p, vec4 n){ return texture2D(tNet, p/(0.55*20.0) + n.ba*0.05).b; }
float foamLaceAt(vec4 n, float fine, float amount){
  if (amount < 0.02) return 0.0;
  float a = clamp(amount, 0.0, 1.0);
  float big = 1.0 - aaStep(a*0.62 + 0.02, n.r);
  float small = (1.0 - aaStep(a*0.5, fine))*smoothstep(0.45, 0.75, a);   // fine lace only in thick foam (no lone dots)
  return max(big, small)*smoothstep(0.02, 0.12, amount);
}
float foamLace(vec2 p, float amount, float t){
  if (amount < 0.02) return 0.0;
  vec4 n = netAt(p, 1.6, t*0.5);
  return foamLaceAt(n, foamFine(p, n), amount);
}
// round bumps along a foam edge (0..1, rounded tops): makes the edge scalloped
float scallop(vec2 p, float cell){ return 1.0 - texture2D(tNet, p/(cell*8.0)).a; }
`;
