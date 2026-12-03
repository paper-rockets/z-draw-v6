// Living Ink: six dynamic ink looks (chameleon, dual tone, wet watercolour, candy stripes, metallic gel, neon).
// Shader maths copied from Z Reverse\LivingInkShaders.js; the colours are made from the stroke colour so the
// colour picker still works. Each preset declares the starting colour shown in its preview.
// They use the app's standard stroke vertex shader.

const COMMON = `precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform vec3 uLightDirection;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewPosition;
varying vec3 vWorldPosition;

vec3 inkShift(vec3 c, float amt) {
  vec3 rot = vec3(c.b, c.r, c.g);
  vec3 rot2 = vec3(c.g, c.b, c.r);
  return mix(c, amt > 0.0 ? rot : rot2, abs(amt));
}
// All lighting vectors stay in view space. Follow the line's UV direction,
// rather than the screen's horizontal derivative, so highlights survive orbiting.
vec3 inkNormal() {
  vec3 n = normalize(vNormal);
  return dot(n, vViewPosition) < 0.0 ? -n : n;
}
vec3 inkLight() { return normalize(mat3(viewMatrix) * uLightDirection); }
vec3 inkTangent() {
  vec3 dx = -dFdx(vViewPosition);
  vec3 dy = -dFdy(vViewPosition);
  vec2 ux = dFdx(vUv);
  vec2 uy = dFdy(vUv);
  vec3 t = dy * ux.x - dx * uy.x;
  if (dot(t,t) < 1e-12) t = dx;
  return normalize(t + vec3(1e-8));
}
vec3 inkHue(vec3 c, float turn) {
  // Rotate hue without mixing complementary RGB colours into brown/grey.
  vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b,c.g));
  vec4 q = mix(vec4(p.xyw,c.r), vec4(c.r,p.yzx), step(p.x,c.r));
  float d = q.x - min(q.w,q.y);
  float h = abs(q.z + (q.w-q.y)/(6.0*d+1e-8)) + turn;
  float sat = d / (q.x+1e-8);
  vec3 wheel = clamp(abs(fract(h + vec3(0.0,2.0/3.0,1.0/3.0))*6.0-3.0)-1.0,0.0,1.0);
  return q.x * mix(vec3(1.0),wheel,sat);
}
float inkPearl(vec3 p) {
  vec3 cell = floor(p);
  float h = fract(sin(dot(cell,vec3(127.1,311.7,74.7)))*43758.5453);
  vec3 local = fract(p)-0.5;
  float radius = length(local);
  float aa = max(fwidth(radius),0.015);
  float dotMask = 1.0-smoothstep(0.20-aa,0.20+aa,radius);
  return step(0.86,h)*dotMask;
}
`;

const circleThumb = (stops) => (ctx, w, h) => {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  stops.forEach(([t, c]) => grad.addColorStop(t, c));
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2); ctx.fill();
};

export const LIVING_INK_PRESETS = [
  {
    id: 'livingink_chameleon',
    color: '#0f9d9a',
    name: 'Chameleon Multichrome Ink',
    category: '🖋 Living Ink',
    type: 'shader',
    description: 'Colour that shifts with the viewing angle, with tiny pearl flakes.',
    generate: circleThumb([[0, '#7c3aed'], [0.5, '#0f9d9a'], [1, '#f5b301']]),
    fragmentShader: COMMON + `
void main() {
  vec3 N = inkNormal();
  vec3 V = normalize(vViewPosition);
  vec3 L = inkLight();
  float face = clamp(dot(N,V),0.0,1.0);
  float turn = mix(-0.28,0.16,smoothstep(0.0,1.0,face));
  turn += (vUv.x-0.5)*0.16;
  vec3 pigment = inkHue(uColor,turn);
  float sheen = pow(max(dot(N,normalize(L+V)),0.0),36.0);
  float pearl = inkPearl(vWorldPosition*220.0);
  float glint = pow(max(dot(N,normalize(L+V)),0.0),8.0);
  vec3 rgb = pigment*(0.80+0.20*max(dot(N,L),0.0));
  rgb += mix(pigment,vec3(1.0),0.7)*(sheen*0.35+pearl*glint*0.65);
  gl_FragColor = vec4(rgb,uOpacity);
  #include <colorspace_fragment>
}
`,
  },
  {
    id: 'livingink_dualtone',
    color: '#f97316',
    name: 'Dual-Tone Gradient Ink',
    category: '🖋 Living Ink',
    type: 'shader',
    description: 'Two colours across the width of the line, with a soft middle tone.',
    generate: circleThumb([[0, '#f97316'], [0.5, '#fde68a'], [1, '#ec4899']]),
    fragmentShader: COMMON + `
void main() {
  vec3 N = inkNormal();
  vec3 V = normalize(vViewPosition);
  vec3 L = inkLight();
  float t = clamp(vUv.x,0.0,1.0);
  vec3 orange = uColor;
  vec3 pink = inkHue(uColor,-0.12);
  vec3 middle = mix(mix(orange,pink,0.5),vec3(1.0),0.52);
  vec3 pigment = t < 0.5 ? mix(orange,middle,smoothstep(0.0,0.5,t)) : mix(middle,pink,smoothstep(0.5,1.0,t));
  float gloss = pow(max(dot(N,normalize(L+V)),0.0),48.0)*0.22;
  gl_FragColor = vec4(pigment*(0.82+0.18*max(dot(N,L),0.0))+gloss,uOpacity);
  #include <colorspace_fragment>
}
`,
  },
  {
    id: 'livingink_wetwatercolour',
    color: '#60a5fa',
    name: 'Wet Wash Pooled Edge',
    category: '🖋 Living Ink',
    type: 'shader',
    description: 'Soft wash with darker pooled pigment along the edges and paper grain.',
    generate: circleThumb([[0, '#bfdbfe'], [0.7, '#60a5fa'], [1, '#1d4ed8']]),
    fragmentShader: COMMON + `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x*34.0)+1.0)*x); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
  m = m*m; m = m*m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0*a0 + h*h);
  vec3 g;
  g.x  = a0.x  * x0.x  + h.x  * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
void main() {
  vec3 colorA = mix(uColor, vec3(1.0), 0.25);
  vec3 colorB = uColor * 0.55;
  float distFromCenter = abs(vUv.x - 0.5) * 2.0;
  vec2 noiseCoord = vWorldPosition.xy * 24.0 + vUv * 4.0;
  float paperNoise = snoise(noiseCoord) * 0.12 + snoise(noiseCoord * 2.4) * 0.06;
  float perturbed = distFromCenter + paperNoise;
  float rimPooling = smoothstep(0.72, 0.96, perturbed) * 1.1;
  vec3 pigment = mix(colorA, colorB, rimPooling);
  pigment = mix(pigment, pigment * 0.65, rimPooling * 0.55);
  pigment *= 1.0 - paperNoise * 0.85;
  float edgeAlpha = 1.0 - smoothstep(0.94, 1.0, perturbed);
  gl_FragColor = vec4(pigment, clamp(edgeAlpha * 0.85 * uOpacity, 0.0, 1.0));
  #include <colorspace_fragment>
}`,
  },
  {
    id: 'livingink_candystripe',
    color: '#ef4444',
    name: 'Candy Stripe Ribbon',
    category: '🖋 Living Ink',
    type: 'shader',
    description: 'Glossy parallel stripes along the line, like candy or a racing ribbon.',
    generate: circleThumb([[0, '#ef4444'], [0.33, '#ffffff'], [0.66, '#ef4444'], [1, '#ffffff']]),
    fragmentShader: COMMON + `
void main() {
  vec3 N = inkNormal();
  vec3 V = normalize(vViewPosition);
  vec3 L = inkLight();
  float phase = vUv.x*18.8495559;
  float wave = cos(phase);
  float aa = max(fwidth(phase),0.001);
  float band = smoothstep(-aa,aa,wave);
  vec3 stripe = mix(uColor,vec3(1.0),band);
  float gloss = pow(max(dot(N,normalize(L+V)),0.0),64.0)*0.32;
  gl_FragColor = vec4(stripe*(0.86+0.14*max(dot(N,L),0.0))+gloss,uOpacity);
  #include <colorspace_fragment>
}
`,
  },
  {
    id: 'livingink_metallicgel',
    color: '#d4a017',
    name: 'Liquid Metallic Gel Pen',
    category: '🖋 Living Ink',
    type: 'shader',
    description: 'Shiny metal gel pen with a bright streak along the line and tiny glitter.',
    generate: circleThumb([[0, '#fff3c4'], [0.4, '#d4a017'], [1, '#6b4a00']]),
    fragmentShader: COMMON + `
void main() {
  vec3 N = inkNormal();
  vec3 V = normalize(vViewPosition);
  vec3 L = inkLight();
  vec3 H = normalize(L+V);
  float face = clamp(dot(N,V),0.0,1.0);
  float streak = exp(-pow((vUv.x-0.36)*11.0,2.0));
  float gloss = pow(max(dot(N,H),0.0),60.0);
  float rim = pow(1.0-face,4.0);
  float pearl = inkPearl(vWorldPosition*260.0);
  vec3 shine = mix(uColor,vec3(1.0),0.78);
  vec3 rgb = uColor*(0.72+0.28*max(dot(N,L),0.0));
  rgb += shine*(streak*0.42+gloss*0.45+rim*0.12+pearl*gloss*0.65);
  float edge = smoothstep(0.86,1.0,abs(vUv.x-0.5)*2.0);
  rgb *= 1.0-edge*0.12;
  gl_FragColor = vec4(rgb,uOpacity);
  #include <colorspace_fragment>
}
`,
  },
  {
    id: 'livingink_neonslime',
    color: '#84cc16',
    name: 'Neon Slime Highlighter',
    category: '🖋 Living Ink',
    type: 'shader',
    description: 'Glowing translucent line that pulses softly, bright in the middle.',
    generate: circleThumb([[0, '#ecfccb'], [0.5, '#84cc16'], [1, '#14532d']]),
    fragmentShader: COMMON + `
void main() {
  vec3 colorA = uColor;
  vec3 colorB = mix(uColor, vec3(1.0), 0.35);
  vec3 N = inkNormal();
  vec3 V = normalize(vViewPosition);
  float dist = abs(vUv.x - 0.5) * 2.0;
  float core = exp(-dist * dist * 4.5);
  vec3 coreGlow = colorA * 1.6 * core;
  float edgeFresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.5);
  vec3 edgeGlow = colorB * edgeFresnel * 1.4;
  float pulse = sin(uTime * 2.5 + vUv.y * 12.0) * 0.1 + 0.9;
  vec3 hdr = (coreGlow + edgeGlow * pulse + colorA * 0.5) * 1.3;
  float bodyAlpha = mix(0.92, 0.35, dist);
  gl_FragColor = vec4(hdr, clamp(bodyAlpha * uOpacity, 0.0, 1.0));
  #include <colorspace_fragment>
}`,
  },
];
