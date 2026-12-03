// Our own FFT ocean. A wind-driven wave spectrum (tens of thousands of waves) is turned into
// surface pictures on the GPU every frame with a fast Fourier transform.
// Three wave fields of different size (CASCADES) are worked out side by side in one atlas,
// so every step is a single draw for all three. Per field the results are:
//   disp  : RGB = sideways x, height, sideways z (metres)          -> lifts the sea mesh
//   slope : RG = slope x/z, B = slope squared (for distant sparkle), A = whitecap foam
// Foam builds where crests fold over (Jacobian) and fades slowly, so it leaves streaks.
// Calm and storm spectra share the same random numbers, so the sea glides between them.
import * as THREE from 'three';
const GRAV = 9.81;
// size of each wave field in metres, and which wavelengths it owns (no wave counted twice)
export const CASCADES = [250, 47, 9];
const BAND = [0, 2*Math.PI/47*4, 2*Math.PI/9*4, Infinity];
// Wave settings per water type (the water editor changes these). Ocean = open sea; lake and
// river = short wind waves on small water (short fetch), the river's carried by the current.
export const PROFILES = {
 ocean: {
  windAngle: Math.atan2(0.5, 0.86),
  calm: { wind: 6, fetch: 60000 },
  storm: { wind: 15, fetch: 50000 },  // peak wave about 50 m
  spread: 5,             // higher = waves line up more with the wind
  size: 1,               // whole sea bigger/smaller: lengths and heights x size, speed x sqrt(size)
  scale: 1.3,            // overall wave height
  chop: 1.4,             // how much crests sharpen (sideways movement)
  foamCalm: 0.45,        // whitecaps start where the surface squeezes below this (calm sea)
  foamStorm: 0.5,        // ... and below this in a storm (higher = more whitecaps)
  foamLife: [2, 2.5],      // seconds a whitecap streak takes to fade, calm / storm
  gust: 1,               // rough and calmer patches (0 = the same everywhere)
 },
 lake: { windAngle: Math.atan2(0.5, 0.86), calm: { wind: 4, fetch: 1500 }, storm: { wind: 11, fetch: 4000 }, spread: 3,
   size: 1, scale: 1.3, chop: 1.2, foamCalm: 0.3, foamStorm: 0.48, foamLife: [1.5, 3], gust: 1 },
 river: { windAngle: Math.PI/2, calm: { wind: 3, fetch: 400 }, storm: { wind: 9, fetch: 900 }, spread: 2,
   size: 1, scale: 1.3, chop: 1.0, foamCalm: 0.25, foamStorm: 0.45, foamLife: [1, 2], gust: 1 },
};
export const SEA = PROFILES.ocean;   // the open sea (offline checks use it)

function jonswap(omega, U, F) {
  const alpha = 0.076*Math.pow(U*U/(F*GRAV), 0.22), wp = 22*Math.pow(GRAV*GRAV/(U*F), 1/3);
  const sigma = omega <= wp ? 0.07 : 0.09, r = Math.exp(-((omega-wp)**2)/(2*sigma*sigma*wp*wp));
  return alpha*GRAV*GRAV/omega**5*Math.exp(-1.25*(wp/omega)**4)*Math.pow(3.3, r);
}
function spreadNorm(s) {
  let sum = 0; const n = 720;
  for (let i = 0; i < n; i++) { const th = -Math.PI+(i+0.5)*2*Math.PI/n; sum += Math.cos(th/2)**(2*s)*2*Math.PI/n; }
  return 1/sum;
}
function rng(seed) {
  let s = seed;
  const u = () => (s = (s*16807) % 2147483647)/2147483647;
  return () => Math.sqrt(-2*Math.log(Math.max(u(), 1e-9)))*Math.cos(2*Math.PI*u());
}
// Spectrum amplitudes for all three fields: h0(k) and conj(h0(-k)), calm and storm.
export function buildSpectrum(N, sea = SEA, seed = 11) {
  const W = N*CASCADES.length, calm = new Float32Array(W*N*4), storm = new Float32Array(W*N*4);
  const norm = spreadNorm(sea.spread), gauss = rng(seed), modes = [];
  // optional swell (Pro page): long smooth waves from a far storm, on top of the wind sea.
  // sea.swell = { height: significant height (m), length: peak wavelength (m), angle: direction
  // from the wind (rad), spread: how well they line up }. Tall but gentle, so no whitecaps.
  const sw = sea.swell && sea.swell.height > 0 ? sea.swell : null;
  const swWp = sw ? Math.sqrt(2*Math.PI*GRAV/sw.length) : 0, swSig = swWp*0.09;
  const swM0 = sw ? (sw.height/4)**2 : 0, swNorm = sw ? spreadNorm(sw.spread ?? 16) : 0;
  const swellE = (omega, k, th) => {
    const S = swM0/(swSig*Math.sqrt(2*Math.PI))*Math.exp(-((omega - swWp)**2)/(2*swSig*swSig));
    return S*swNorm*Math.abs(Math.cos((th - (sw.angle ?? 0))/2))**(2*(sw.spread ?? 16))*GRAV/(2*omega)/k;
  };
  const amp = new Float32Array(W*N*4*2);   // raw complex h0 for calm/storm before pairing
  const xi = new Float32Array(W*N*2);
  for (let i = 0; i < xi.length; i++) xi[i] = gauss();
  CASCADES.forEach((L, c) => {
    const dk = 2*Math.PI/L;
    for (let m = 0; m < N; m++) for (let n = 0; n < N; n++) {
      const nn = n < N/2 ? n : n-N, mm = m < N/2 ? m : m-N;
      const kx = nn*dk, kz = mm*dk, k = Math.hypot(kx, kz), idx = m*W + c*N + n;
      // the shortest wave a field can hold (n or m = N/2) has no mirror partner: leave it out
      if (k < 1e-6 || k < BAND[c] || k >= BAND[c+1] || n === N/2 || m === N/2) continue;
      const omega = Math.sqrt(GRAV*k), th = Math.atan2(kz, kx)-sea.windAngle;
      const D = norm*Math.abs(Math.cos(th/2))**(2*sea.spread);
      for (const [j, w] of [[0, sea.calm], [1, sea.storm]]) {
        const E = jonswap(omega, w.wind, w.fetch)*D*GRAV/(2*omega)/k + (sw ? swellE(omega, k, th) : 0);
        const a = Math.sqrt(E*dk*dk)/2;
        amp[(j*W*N + idx)*2] = xi[idx*2]*a; amp[(j*W*N + idx)*2+1] = xi[idx*2+1]*a;
      }
    }
  });
  for (let c = 0; c < CASCADES.length; c++) for (let m = 0; m < N; m++) for (let n = 0; n < N; n++) {
    const idx = m*W + c*N + n, mi = ((N-m)%N)*W + c*N + (N-n)%N;
    [calm, storm].forEach((out, j) => {
      const o = j*W*N;
      out[idx*4] = amp[(o+idx)*2]; out[idx*4+1] = amp[(o+idx)*2+1];
      out[idx*4+2] = amp[(o+mi)*2]; out[idx*4+3] = -amp[(o+mi)*2+1];
    });
    // each wave and its mirror (-k) together make one real wave: keep one of the pair
    const nn0 = n < N/2 ? n : n-N, mm0 = m < N/2 ? m : m-N;
    const a = Math.hypot(storm[idx*4], storm[idx*4+1])+Math.hypot(storm[idx*4+2], storm[idx*4+3]);
    if (a > 0 && (nn0 > 0 || (nn0 === 0 && mm0 > 0))) {
      const dk = 2*Math.PI/CASCADES[c], nn = n < N/2 ? n : n-N, mm = m < N/2 ? m : m-N;
      modes.push({ kx: nn*dk, kz: mm*dk, a, cascade: c, c: calm.slice(idx*4, idx*4+4), s: storm.slice(idx*4, idx*4+4) });
    }
  }
  return { calm, storm, modes };
}

// The strongest waves of the same spectrum, for the boat and other CPU height checks.
export function cpuModes(modes, count = 256) {
  return [...modes].sort((p, q) => q.a-p.a).slice(0, count).map(m => ({ kx: m.kx, kz: m.kz, cascade: m.cascade, w: Math.sqrt(GRAV*Math.hypot(m.kx, m.kz)), c: m.c, s: m.s }));
}
export function cpuHeight(modes, x, z, t, storm, scale = SEA.scale) {
  let h = 0;
  for (const m of modes) {
    const ar = m.c[0]+(m.s[0]-m.c[0])*storm, ai = m.c[1]+(m.s[1]-m.c[1])*storm;
    const br = m.c[2]+(m.s[2]-m.c[2])*storm, bi = m.c[3]+(m.s[3]-m.c[3])*storm;
    const ph = m.w*t, cp = Math.cos(ph), sp = Math.sin(ph);
    // h(k,t) = a e^{iwt} + b e^{-iwt}
    const hr = ar*cp-ai*sp + br*cp+bi*sp, hi = ar*sp+ai*cp + bi*cp-br*sp;
    const q = m.kx*x+m.kz*z;
    h += 2*(hr*Math.cos(q)-hi*Math.sin(q));   // the mirror wave adds the same again
  }
  return h*scale;
}

export const QUAD_VERT ='void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }';
const CMUL = 'vec2 cmul(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}';
// Spectrum at time t. Atlas: x = field, y block 0 = (Dx + i Dy, Dz + i dDx/dz),
// y block 1 = (dh/dx + i dh/dz, dDx/dx + i dDz/dz).
export const SPECTRUM_FRAG = `
uniform sampler2D tCalm,tStorm; uniform float uTime,uN,uStorm; uniform vec3 uL;
${CMUL}
void main(){
 vec2 fc=floor(gl_FragCoord.xy);
 float c=floor(fc.x/uN),part=floor(fc.y/uN);
 vec2 idx=fc-vec2(c,part)*uN;
 vec2 nm=idx-uN*step(uN*0.5,idx);
 float L=c<0.5?uL.x:c<1.5?uL.y:uL.z;
 vec2 k=nm*6.2831853/L; float kl=max(length(k),1e-6);
 vec2 uv=(vec2(fc.x,idx.y)+0.5)/vec2(uN*3.0,uN);
 vec4 a=mix(texture2D(tCalm,uv),texture2D(tStorm,uv),uStorm);
 float ph=sqrt(9.81*kl)*uTime; vec2 e=vec2(cos(ph),sin(ph));
 vec2 h=cmul(a.xy,e)+cmul(a.zw,vec2(e.x,-e.y));
 vec2 ih=vec2(-h.y,h.x);
 vec2 A,B,C2,D;
 if(part<0.5){ A=-ih*k.x/kl; B=h; C2=-ih*k.y/kl; D=h*k.x*k.y/kl; }
 else { A=ih*k.x; B=ih*k.y; C2=h*k.x*k.x/kl; D=h*k.y*k.y/kl; }
 gl_FragColor=vec4(A.x-B.y,A.y+B.x,C2.x-D.y,C2.y+D.x);
}`;
// One butterfly stage of the inverse FFT (Stockham), along x or y, for every block at once.
export const FFT_FRAG = `
uniform sampler2D tIn; uniform float uN,uSub,uHoriz; uniform vec2 uSize;
${CMUL}
void main(){
 vec2 fc=floor(gl_FragCoord.xy);
 float pos=uHoriz>0.5?fc.x:fc.y, block=floor(pos/uN), index=pos-block*uN, hs=uSub*0.5;
 float evenIndex=block*uN+floor(index/uSub)*hs+mod(index,hs);
 vec2 ec=uHoriz>0.5?vec2(evenIndex,fc.y):vec2(fc.x,evenIndex);
 vec2 oc=uHoriz>0.5?vec2(evenIndex+uN*0.5,fc.y):vec2(fc.x,evenIndex+uN*0.5);
 vec4 even=texture2D(tIn,(ec+0.5)/uSize),odd=texture2D(tIn,(oc+0.5)/uSize);
 float arg=6.2831853*index/uSub; vec2 tw=vec2(cos(arg),sin(arg));
 gl_FragColor=vec4(even.xy+cmul(tw,odd.xy),even.zw+cmul(tw,odd.zw));
}`;
// Reads one field out of the atlas: its displacement, or its slopes + foam.
export const OUT_FRAG = `
uniform sampler2D tIn,tPrev; uniform float uN,uC,uPart,uScale,uChop,uFoamStart,uFoamFade,uLen;
void main(){
 vec2 fc=floor(gl_FragCoord.xy); vec2 size=vec2(uN*3.0,uN*2.0);
 vec4 p1=texture2D(tIn,(vec2(uC*uN+fc.x,fc.y)+0.5)/size);
 vec4 p2=texture2D(tIn,(vec2(uC*uN+fc.x,uN+fc.y)+0.5)/size);
 if(uPart<0.5){ gl_FragColor=vec4(-uChop*p1.x,p1.y,-uChop*p1.z,0.0)*uScale*uLen; return; }
 float jxx=1.0-uChop*uScale*p2.z,jzz=1.0-uChop*uScale*p2.w,jxz=-uChop*uScale*p1.w;
 float J=jxx*jzz-jxz*jxz;
 vec2 s=vec2(p2.x/max(jxx,0.3),p2.y/max(jzz,0.3))*uScale;
 float prev=texture2D(tPrev,(fc+0.5)/uN).a;
 float foam=max(prev*uFoamFade,smoothstep(uFoamStart,uFoamStart-0.35,J));
 gl_FragColor=vec4(s,dot(s,s),foam);
}`;

export function createFFTOcean(renderer, G, { size = 128, profiles = structuredClone(PROFILES), anisotropy = 1 } = {}) {
  let P = profiles.ocean;
  let disposed = false;
  const floatOK = renderer.extensions.has('EXT_color_buffer_float');
  const workType = floatOK ? THREE.FloatType : THREE.HalfFloatType;
  const work = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: workType, format: THREE.RGBAFormat,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
  // anisotropy (optional): keeps the wave pictures sharp at low viewing angles, far across the sea
  const out = n => new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, format: THREE.RGBAFormat,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, depthBuffer: false,
    anisotropy: Math.min(anisotropy, renderer.capabilities.getMaxAnisotropy()) });
  const cam = new THREE.Camera(), scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; scene.add(quad);
  const mat = frag => new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: frag, uniforms: {}, depthTest: false, depthWrite: false });
  const spectrum = mat(SPECTRUM_FRAG), fft = mat(FFT_FRAG), final = mat(OUT_FRAG);
  const uStorm = G.uStorm;
  let N, A, B, calmTex, stormTex, disp = [], slope = [], flip = 0, modes = [];
  const api = { disp: [], slope: [], modes: [], size: 0 };
  function build(n) {
    N = n; api.size = n;
    [A, B, calmTex, stormTex, ...disp, ...slope.flat()].forEach(t => t?.dispose());
    A = work(N*3, N*2); B = work(N*3, N*2);
    const spec = buildSpectrum(N, P);
    const tex = d => { const t = new THREE.DataTexture(d, N*3, N, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    calmTex = tex(spec.calm); stormTex = tex(spec.storm);
    modes = cpuModes(spec.modes); api.modes = modes;
    disp = CASCADES.map(() => out(N)); slope = CASCADES.map(() => [out(N), out(N)]);
    api.disp = disp.map(t => t.texture); api.slope = slope.map(p => p[0].texture);
    // fill the SAME uniform objects: after the first draw three.js keeps using the object it
    // first saw, so replacing it left the GPU reading deleted pictures (flat sea after a switch)
    Object.assign(spectrum.uniforms, { tCalm: { value: calmTex }, tStorm: { value: stormTex }, uTime: { value: 0 }, uN: { value: N }, uStorm, uL: { value: new THREE.Vector3(...CASCADES) } });
    Object.assign(fft.uniforms, { tIn: { value: null }, uN: { value: N }, uSub: { value: 2 }, uHoriz: { value: 1 }, uSize: { value: new THREE.Vector2(N*3, N*2) } });
    Object.assign(final.uniforms, { tIn: { value: null }, tPrev: { value: null }, uN: { value: N }, uC: { value: 0 }, uPart: { value: 0 },
      uScale: { value: P.scale }, uChop: { value: P.chop }, uFoamStart: { value: 0.55 }, uFoamFade: { value: 0.98 }, uLen: { value: 1 } });
  }
  function draw(material, target) { quad.material = material; renderer.setRenderTarget(target); renderer.render(scene, cam); }
  let lastT = -Infinity;
  function update(t, dt = 1/60, force = false) {
    if (disposed) throw new Error('FFT water has been disposed');
    if (!force && t === lastT) return; lastT = t;
    const prev = renderer.getRenderTarget();
    spectrum.uniforms.uTime.value = t/Math.sqrt(P.size);
    draw(spectrum, A);
    let src = A, dst = B;
    for (const horiz of [1, 0]) for (let sub = 2; sub <= N; sub *= 2) {
      fft.uniforms.tIn.value = src.texture; fft.uniforms.uSub.value = sub; fft.uniforms.uHoriz.value = horiz;
      draw(fft, dst); [src, dst] = [dst, src];
    }
    // whitecaps start on steeper folds in calm water, and fade over about 3 seconds
    const s = uStorm.value, f = final.uniforms;
    f.tIn.value = src.texture; f.uScale.value = P.scale; f.uChop.value = P.chop; f.uLen.value = P.size;
    f.uFoamStart.value = P.foamCalm+(P.foamStorm-P.foamCalm)*s;
    f.uFoamFade.value = Math.exp(-Math.max(dt, 0)/(P.foamLife[0]+(P.foamLife[1]-P.foamLife[0])*s));
    for (let c = 0; c < CASCADES.length; c++) {
      f.uC.value = c;
      f.uPart.value = 0; draw(final, disp[c]);
      const [read, write] = flip ? [slope[c][1], slope[c][0]] : [slope[c][0], slope[c][1]];
      f.uPart.value = 1; f.tPrev.value = read.texture; draw(final, write);
      api.slope[c] = write.texture;
    }
    flip ^= 1;
    renderer.setRenderTarget(prev);
  }
  function setSize(n, a = anisotropy) { if (n !== N || a !== anisotropy) { anisotropy = a; build(n); lastT = -Infinity; } }
  // after a wind direction or alignment change: new spectrum, same random numbers
  function rebuild() { build(N); lastT = -Infinity; }
  // Boat contacts, camera and splashes share the same time/storm. Work out their temporal
  // coefficients once, preserving the exact strongest-mode sum without reducing wave detail.
  let heightTime, heightStorm, heightModes, coefficients = new Float64Array(0);
  function prepare(t, storm) {
    const time = t/Math.sqrt(P.size);
    if (time !== heightTime || storm !== heightStorm || modes !== heightModes) {
      heightTime=time; heightStorm=storm; heightModes=modes;
      if(coefficients.length!==modes.length*2)coefficients=new Float64Array(modes.length*2);
      modes.forEach((m,i)=>{
        const ar=m.c[0]+(m.s[0]-m.c[0])*storm,ai=m.c[1]+(m.s[1]-m.c[1])*storm;
        const br=m.c[2]+(m.s[2]-m.c[2])*storm,bi=m.c[3]+(m.s[3]-m.c[3])*storm;
        const cp=Math.cos(m.w*time),sp=Math.sin(m.w*time);
        coefficients[i*2]=ar*cp-ai*sp+br*cp+bi*sp;
        coefficients[i*2+1]=ar*sp+ai*cp+bi*cp-br*sp;
      });
    }
  }
  function heightAt(x, z, t, storm) {
    prepare(t, storm);
    let h=0;x/=P.size;z/=P.size;
    for(let i=0;i<modes.length;i++){
      const m=modes[i],q=m.kx*x+m.kz*z;
      h+=2*(coefficients[i*2]*Math.cos(q)-coefficients[i*2+1]*Math.sin(q));
    }
    return h*P.scale*P.size;
  }
  // Height of the drawn surface right above (x, z): the GPU also pushes the water sideways
  // (chop), so a crest is drawn narrower and steeper than heightAt's plain sum. Walk back to the
  // rest point that the sideways push moves onto (x, z), then take the height there. For boats.
  function surfaceAt(x, z, t, storm) {
    prepare(t, storm);
    const sx = x/P.size, sz = z/P.size, k = -P.chop*P.scale*2;
    let x0 = sx, z0 = sz, h = 0;
    for (let it = 0; it < 3; it++) {
      let hh = 0, dx = 0, dz = 0;
      for (let i = 0; i < modes.length; i++) {
        const m = modes[i], q = m.kx*x0 + m.kz*z0, c = Math.cos(q), sn = Math.sin(q);
        const cr = coefficients[i*2], ci = coefficients[i*2 + 1], im = cr*sn + ci*c;
        hh += cr*c - ci*sn;
        const kl = Math.hypot(m.kx, m.kz) || 1;
        dx += im*m.kx/kl; dz += im*m.kz/kl;
      }
      h = hh;
      if (it < 2) { x0 = sx - k*dx; z0 = sz - k*dz; }
    }
    return 2*h*P.scale*P.size;
  }
  build(size);
  // debug: min/max of one field's picture (part 'disp' or 'slope'), read back from the GPU
  function stats(c = 0, part = 'slope') {
    const rt = part === 'disp' ? disp[c] : slope[c][flip ? 1 : 0], buf = new Uint16Array(N*N*4);
    renderer.readRenderTargetPixels(rt, 0, 0, N, N, buf);
    const f = THREE.DataUtils.fromHalfFloat, lo = [1e9, 1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9, -1e9], mean = [0, 0, 0, 0];
    for (let i = 0; i < buf.length; i++) { const v = f(buf[i]), j = i % 4; lo[j] = Math.min(lo[j], v); hi[j] = Math.max(hi[j], v); mean[j] += v/(N*N); }
    return { lo, hi, mean };
  }
  // switch to another water type's wave settings (new spectrum, same random numbers)
  function setProfile(name) { if (profiles[name] && profiles[name] !== P) { P = profiles[name]; rebuild(); } }
  function dispose() {
    if (disposed) return;
    disposed = true;
    [A, B, calmTex, stormTex, ...disp, ...slope.flat()].forEach(t => t?.dispose());
    spectrum.dispose(); fft.dispose(); final.dispose(); quad.geometry.dispose();
    scene.clear(); api.disp = []; api.slope = []; api.modes = [];
  }
  // live getters (Object.assign would copy their value once and freeze it)
  Object.defineProperties(api, { sea: { get: () => P }, N: { get: () => N } });
  return Object.assign(api, { profiles, setProfile, update, setSize, rebuild, stats, dispose, heightAt, surfaceAt, height: (x, z, t) => heightAt(x, z, t, uStorm.value) });
}
