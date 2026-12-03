// Marbled foam picture (tiles seamlessly), like surf seen from above: torn threads of foam with
// big uneven holes, thicker patches where threads meet, fine bubbles inside. Bright = foam first:
// a little foam shows only the threads, a lot fills the patches too (see foamPattern in
// water-glsl.js). Plain maths, no Three.js, so it also runs in Node for checking.
export function marbleFoamData(size = 256, seed = 11) {
  // periodic value noise: the lattice wraps every `per` cells, so the picture tiles
  const rnd = new Float32Array(256*256);
  let s = seed;
  for (let i = 0; i < rnd.length; i++) { s = (s*16807) % 2147483647; rnd[i] = s/2147483647; }
  const noise = (x, y, per) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const ux = fx*fx*(3 - 2*fx), uy = fy*fy*(3 - 2*fy);
    const at = (i, j) => rnd[(((j % per) + per) % per)*256 + (((i % per) + per) % per)];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a)*ux + (c - a)*uy + (a - b - c + d)*ux*uy;
  };
  const fbm = (u, v, per, oct) => {
    let sum = 0, amp = 0.5, norm = 0;
    for (let o = 0; o < oct; o++) { sum += noise(u*per + o*17.3, v*per + o*9.1, per)*amp; norm += amp; per *= 2; amp *= 0.5; }
    return sum/norm;
  };
  const out = new Float32Array(size*size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x/size, v = y/size;
    // swirl the picture (domain warp) so threads curl and stretch like real foam
    const wx = fbm(u, v, 3, 3) - 0.5, wy = fbm(u + 0.37, v + 0.71, 3, 3) - 0.5;
    const qu = u + wx*0.28, qv = v + wy*0.28;
    // threads: thin ridges where a noise crosses its middle; two sizes
    const r1 = 1 - Math.abs(2*fbm(qu, qv, 6, 3) - 1), r2 = 1 - Math.abs(2*fbm(qu + 0.5, qv + 0.2, 14, 2) - 1);
    const r3 = 1 - Math.abs(2*fbm(qu + 0.3, qv + 0.8, 28, 2) - 1);
    const threads = Math.max(Math.pow(r1, 6), Math.pow(r2, 8)*0.8, Math.pow(r3, 10)*0.55);
    // patches where the foam is thick, and fine bubble grain
    const patch = fbm(qu + 0.13, qv + 0.29, 4, 3);
    const grain = fbm(u, v, 48, 2);
    out[y*size + x] = threads*0.6 + Math.pow(patch, 2.2)*0.55 + grain*0.15;
  }
  // even out the spread: a foam amount of 0.3 then covers about 30 % (threads first, then patches)
  // (histogram in 4096 steps: quick enough for phones)
  let lo = Infinity, hi = -Infinity;
  for (const v of out) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const BINS = 4096, hist = new Uint32Array(BINS), bin = v => Math.min(BINS - 1, Math.floor((v - lo)/(hi - lo)*BINS));
  for (const v of out) hist[bin(v)]++;
  const cdf = new Float32Array(BINS);
  for (let b = 0, run = 0; b < BINS; b++) { run += hist[b]; cdf[b] = run/out.length; }
  for (let i = 0; i < out.length; i++) out[i] = cdf[bin(out[i])];
  return out;
}
