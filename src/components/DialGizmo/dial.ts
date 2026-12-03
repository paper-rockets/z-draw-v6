// DIAL 8 on the wall (owner 2026-11-24: "as a new dial"). A copy of Dial 4 (../v2/dial.ts, left untouched) plus: a View tool on the
// left key (the knob turns the camera, the pills swing with the view), every menu as tabs on the rim like Dial 6 (top ball = views,
// or poses on the Shape tool; hold the left key = tools), and hold the ring = turn step (Free, 15, 45, 90). Styles: Dial 4's (v2/dial.css).
// The real dial, stage 1 (SIMPLE set). Contract: faces/BUILD-SPEC.md sections 2 and 3.
// No three.js here: the dial only draws itself, reads fingers and calls the hooks the page gives it.
// (the styles are served on their own, scoped to this version: /all/dials.css)

export type FaceId = 'view' | 'shape' | 'brush' | 'colour';   // 'view' added 2026-11-24: the knob turns the camera
export type BrushKind = 'pen' | 'marker' | 'soft' | 'eraser' | 'push';
export type SetId = 'simple' | 'full';
export type Axis = 'x' | 'y' | 'z';
export type ViewName = 'top' | 'right' | 'back' | 'front' | 'left' | 'home';
export type PoseName = 'upright' | 'flat' | 'side' | 'tilt' | 'square' | 'reset';
export type Feel = 'tick' | 'click' | 'pop' | 'snap' | 'swap';
/** Z Draw V6 paint finishes: Flat and Shaded (Colour tab), and Lit finishes (Studio Metal, Ceramic, Plastic, Glass). */
export type Finish = 'flat' | 'shaded' | 'lit-metal' | 'lit-ceramic' | 'lit-plastic' | 'lit-glass';
const FINISHES: { id: Finish; label: string }[] = [
  { id: 'flat', label: 'Flat' }, { id: 'shaded', label: 'Shaded' }, { id: 'lit-metal', label: 'Metal' },
  { id: 'lit-ceramic', label: 'Ceramic' }, { id: 'lit-plastic', label: 'Plastic' }, { id: 'lit-glass', label: 'Glass' },
];
export interface BrushState { size: number; opacity: number; colour: string; kind: BrushKind; finish?: Finish } // size in px (real drawn width), opacity 0..1, colour as css

export interface DialHooks {
  view(name: ViewName): void;
  ortho(on: boolean): void;
  moveFree(dx: number, dy: number): void;
  moveAxis(axis: Axis, px: number): void;
  roll(dx: number, dy: number): void;
  turn(deg: number, axis: Axis | null): void;      // Full, Shape ring: turn the picked shape; axis = the locked letter or null
  turnView?(deg: number): void;                    // Gizmo dial, Shape inner ring: turn the picked shape round the line pointing at you (+ = clockwise on screen)
  size(factor: number, axis?: Axis | null): void;  // axis given = stretch along that one direction only
  putBack(): void;
  axisOnScreen(axis: Axis): { x: number; y: number; depth: number; len?: number };   // len: how much of the axis shows (1 = flat to the screen)
  // View tool and quick poses (2026-11-24); a page that leaves one out just loses that function
  orbit?(dx: number, dy: number): void;            // turn the camera, finger pixels
  spin?(deg: number): void;                        // turn the camera level, degrees
  zoom?(factor: number): void;                     // below 1 = closer
  quickSet?(name: PoseName): void;                 // stand the picked shape in a set pose
  sizePercent(): number;
  brush(state: BrushState): void;
  feel(kind: Feel): void;
  faceChanged?(face: FaceId): void;
  // owner 2026-11-25 "3 scales" + "switch to dark mode" + "must be IN the gizmo ... some gesture on the 3 dots under":
  // hold the three dots = a fan with Small / Medium / Large / Light / Dark. The page sizes the dial (setScale) and may keep the look
  setScale?(id: DialScale): void;
  lookChanged?(look: 'dark' | 'light'): void;
  // owner 2026-11-26 "have them all 3 as option, long press, adding another fan": the three-dots fan gets a Dial tab that opens a
  // second fan with the dials the page offers (Z Draw V6: Dial 4 / 6 / 7); none given = no Dial tab
  dialChoices?(): { id: string; label: string; on: boolean }[];
  pickDial?(id: string): void;
}
export type DialScale = 's' | 'm' | 'l';
export type DialSize = 'small' | 'medium' | 'large' | number;   // a number = the exact width in pixels (the sandbox)
// one screen held open for a picture (the sandbox): a tool, plus one of its fans, the free-turn ball, or the small ball
// dotScale: the working dial's pixels per drawing unit, so an enlarged picture shows the brush dot in the same proportion
export interface PinState { face: FaceId; rim?: 'jump' | 'tool' | 'step' | 'brush' | 'recent' | 'set' | 'dials'; fan?: boolean; roll?: boolean; shrunk?: boolean; dotScale?: number }
// keys: 'side' = tool key on the left middle and the jump ball on top (as before); 'low' = both in one ear turned down to the lower left
export interface DialOptions { set: SetId; look: 'dark' | 'light'; size: DialSize; accent?: Partial<Record<FaceId, string>>; keys?: 'side' | 'low'; faces?: FaceId[]; avoid?: () => DOMRect[]; scale?: DialScale; fanLook?: 'a' | 'b'; cutFans?: ('tool' | 'set')[]; pillLook?: 'tri'; ringLook?: 'd1' | 'd6'; skin?: 'v2'; modeCue?: boolean; knobFree?: boolean }   // faces: the tools this dial has (owner 2026-11-25 'disconnect Brush + Color from Cam and Movement': two dials, View + Shape and Brush + Colour); none = all four
export interface Dial {
  setFace(f: FaceId): void; getFace(): FaceId;
  setSet(s: SetId): void; setLook(l: 'dark' | 'light'): void; setSize(s: DialSize): void;
  pin(p: PinState): void;                     // shows that screen and keeps it open (nothing times out or closes)
  setAccent(f: FaceId, colour: string): void;
  resetPosition(): void;
  noteColourUsed(): void;                     // the page calls this when a stroke is started; the dial remembers the colour
  destroy(): void;
}

// ---------------------------------------------------------------- numbers and helpers
const CX = 170, CY = 186, VBW = 340, RH = 96;
const SIZES = { small: 220, medium: 260, large: 300 } as const;
const PILLS: { axis: Axis; x: number; y: number; w: number; h: number }[] = [
  { axis: 'x', x: -66, y: 0, w: 32, h: 20 }, { axis: 'y', x: 0, y: -66, w: 20, h: 32 }, { axis: 'z', x: 66, y: 0, w: 32, h: 20 }];
const AXC: Record<Axis, string> = { x: '#dd7285', y: '#57ad83', z: '#7197e6' };
// owner 2026-11-25 "apply Dial 7 style to Dial 8" (option pillLook 'tri'): the three pills are drawn as Dial 7's two-tone triangles
// (pages-copy/later-versions/transform-axis-handles-preview.html, move-handle-x/y/z): the same shapes and colours, pointing out from
// the middle, Y on top, X lower right, Z lower left (TRI_ANG, degrees from straight up). They work exactly like the pills.
const TRI_ANG: Record<Axis, number> = { y: 0, x: 120, z: -120 };
const TRI_C: Record<Axis, [string, string]> = { x: ['#d36b69', '#b45654'], y: ['#5ab56f', '#489659'], z: ['#6a8bd7', '#5271b8'] };
const TRI_MID = 46;   // how far the triangle's middle is from the dial's middle (its tip reaches 67, its base 26, as on Dial 7)
const TRI_SIZE = 1.3;   // times Dial 7's size, grown round their own middle: 1.3 on 2026-11-25 ("make triangles larger"), 2026-11-26 "scale down the triangles" (1.1), then 2026-11-26 "revert back the triangle size" (1.3)
const TRI_GROW = 1.3;   // owner 2026-11-25 "make them grow larger when pulled" (1.6), then "grows too much": a pulled triangle grows to 1.3 times (first was 1.21)
// owner 2026-11-26 Version 2 (pictures of the dials, "designed exactly like this"): the three triangles fit together into one
// big triangle round the knob, one flat colour each. Same moves and sizes as above; only the shape drawn differs.
const TRI_V = 68;   // how far the big triangle's tips reach from the middle (76, then 2026-11-27 "a hint too large and touch the ring")
const triV2Markup = (a: Axis) => {
  const k = TRI_SIZE, r = Math.max(TRI_MID, 34 * k + 2), V = TRI_V, mx = V * Math.sin(Math.PI / 3) / 2, my = -V / 4;
  const L = (x: number, y: number) => `${(x / k).toFixed(2)} ${((y + r) / k - TRI_MID).toFixed(2)}`;
  return `<g data-n="tri-${a}" style="display:none"><path d="M${L(0, -V)} L${L(mx, my)} L${L(0, 0)} L${L(-mx, my)} Z" fill="${TRI_C[a][0]}" stroke="${TRI_C[a][0]}" stroke-width="3" stroke-linejoin="round"/></g>`;
};
const triMarkup = (a: Axis) => `<g data-n="tri-${a}" style="display:none"><path d="M-2.5 -62 Q0 -67 2.5 -62 L22 -31 Q24 -26 18 -26 H-18 Q-24 -26 -22 -31 Z" fill="${TRI_C[a][0]}"/><path d="M0 -59 L15 -29 H0 Z" fill="${TRI_C[a][1]}"/></g>`;
// owner 2026-11-25 (picture of Dial 1 and Dial 6) "do the same, copy style to Dial 8 (copies of course)": option ringLook draws the
// Shape tool's ring like Dial 1 (d1: three coloured arcs, src-copy/current RING3) or like Dial 6 (d6: thin arcs on a dark track with
// the letters Y X Z beside them, pages-copy transform-gizmo-preview.html). Look only: the ring still turns like Dial 8's.
const RA_C: Record<Axis, string> = { x: '#d36b69', y: '#5ab56f', z: '#6a8bd7' };
const RA1: { axis: Axis; a0: number; a1: number }[] = [{ axis: 'z', a0: -30, a1: 90 }, { axis: 'x', a0: 90, a1: 210 }, { axis: 'y', a0: 210, a1: 330 }];
const RA6: { axis: Axis; a0: number; a1: number }[] = [{ axis: 'z', a0: 43, a1: 127 }, { axis: 'x', a0: 133, a1: 219 }, { axis: 'y', a0: 225, a1: 317 }];
// owner 2026-11-25 "for all 3" (the arcs should pick the turn axis, as on Dial 1 and 6): the ring part nearest the finger (svg degrees)
const ringPartOf = (parts: { axis: Axis; a0: number; a1: number }[], deg: number): Axis => {
  let best = parts[0].axis, bd = 1e9;
  for (const r of parts) { let d = Math.abs(((deg - (r.a0 + r.a1) / 2) % 360 + 540) % 360 - 180); if (d < bd) { bd = d; best = r.axis; } }
  return best;
};
// owner 2026-11-24: menus are tabs on the rim like Dial 6 (they were round buttons inside the dial)
const VIEWS: { id: ViewName | 'ortho'; label: string }[] = [
  { id: 'left', label: 'Left' }, { id: 'front', label: 'Front' }, { id: 'right', label: 'Right' },
  { id: 'back', label: 'Back' }, { id: 'top', label: 'Top' }, { id: 'ortho', label: 'Ortho' },
];
const POSES: { id: PoseName; label: string }[] = [
  { id: 'upright', label: 'Upright' }, { id: 'flat', label: 'Flat' }, { id: 'side', label: 'Side' },
  { id: 'tilt', label: '45°' }, { id: 'square', label: 'Square' }, { id: 'reset', label: 'Reset' },
];
const STEPS = [0, 15, 45, 90];          // turn step of the ring on the Shape tool (0 = free, with soft stops every 15)
const RIM_MAX = 6, RIM_SPAN = 21, RIM_IN = 5, RIM_OUT = 45;   // most tabs, each tab's angle, where the tabs start and end outside the body
const REC_ANG = [-124, -90, -56];       // the three used-colour dots (Full, colour face)
const POS_KEY = 'zd.dial.pos';   // Z Draw V6 remembers where the dial was dragged to (a change from the sandbox's copy)
// Z Draw V6, owner 2026-11-29 (picture of the small dial stopping short of the corner): the small dial (pebble) can be
// dragged on its own, anywhere on the screen down to PEB_GAP px from its edges, and its spot is remembered.
const PEB_KEY = 'zd.dial.pebble', PEB_GAP = 2;
const TAP_PX = 8, TAP_MS = 300, HOLD_MS = 450, HOLD_RING_FROM = 120, DOUBLE_MS = 300, DOUBLE_PX = 30;
const PUCK_MAX = 11, THUMB_MAX = 22;
const FACE_ORDER: FaceId[] = ['view', 'shape', 'brush', 'colour'];
const FACE_NAME: Record<FaceId, string> = { view: 'View', shape: 'Shape', brush: 'Brush', colour: 'Colour' };
const BRUSHES: { id: BrushKind; label: string; ang: number }[] = [
  { id: 'pen', label: 'Pen', ang: -170 }, { id: 'marker', label: 'Marker', ang: -125 }, { id: 'soft', label: 'Soft', ang: -90 },
  { id: 'eraser', label: 'Eraser', ang: -55 }, { id: 'push', label: 'Push', ang: -10 },
];
const BRUSH_R = 58;
// the brush icons, copied as they are from Z Draw V6 (src/assets/icons: pen, brush-shape, pressure, erase, surface), 24 x 24 box
const BRUSH_ICON: Record<BrushKind, string> = {
  pen: 'M16.808 2.192L18.538 2.192L20.462 3.923L22 5.846L21.808 7L11.038 17.577L6.423 12.577ZM5.077 13.923L9.885 18.346L9.885 18.923L9.115 19.692L2.385 21.808L2 20.846L2.577 19.115L4.115 14.885Z',
  marker: 'M19.573 2L21.126 2.388L21.903 3.359L21.515 5.689L15.107 12.097L14.136 14.427L12.971 14.816L9.67 11.709L9.67 10.738L11.223 9.767L18.214 2.583ZM8.505 12.874L9.087 12.874L11.612 15.592L12.583 15.981L12.194 18.505L11.417 19.864L9.282 21.612L7.728 22L4.816 21.612L2.68 20.058L2.097 18.505L3.845 18.311L6.951 14.039Z',
  soft: 'M18.32 2.88L19.12 2.88L21.52 4.32L22 5.6L18.32 11.52L17.68 11.84L14.48 9.92L14.16 9.28ZM8.56 6.88L10 7.2L10 9.6L11.12 9.76L9.52 12.96L8.72 12.8L7.12 10.08L7.6 9.6L8.24 9.76ZM13.36 10.72L14 10.72L17.2 13.12L16.08 15.2L11.92 17.92L11.44 17.6L11.44 16.64L12.08 12.16ZM6.32 17.44L9.2 17.6L10.32 17.92L10.64 18.88L12.56 18.88L14.64 19.68L20.24 19.52L15.92 21.12L11.12 21.12L6.16 20L2 20.32L3.76 18.4Z',
  eraser: 'M15.231 2.615L16.462 2.615L21.385 7.538L22 8.154L22 9.385L14 17.385L13.385 17.385L7.231 11.231L7.231 10.308L7.846 10.308L8.154 9.385L9.692 7.846L10.308 7.846L12.462 5.692L12.462 5.077ZM5.692 12.154L6.615 12.154L12.769 18.615L5.692 18.615L5.692 18L4.462 17.385L3.538 16.154L3.538 14.308ZM2.615 20.154L21.692 20.154L22 21.385L2 21.385L2 20.462Z',
  push: 'M20.365 4.704L21.119 4.83L22 6.214L17.472 11.119L16.465 10.994L15.585 9.987L15.711 9.233ZM12.063 10.491L13.195 10.491L12.063 13.258L8.289 13.509L6.654 14.39L5.774 15.522L6.654 15.648L9.17 14.264L14.075 14.516L16.088 13.509L18.226 11.497L20.994 13.384L18.352 19.296L14.83 17.409L11.56 16.528L6.78 16.906L4.138 18.038L2.629 19.296L2 19.17L6.654 12.503L8.792 11.245ZM14.453 10.491L16.34 12.126L13.195 13.761L13.321 12.503Z',
};
const ICON_PX = 20;   // an icon on a rim tab, svg units

const rad = (d: number) => d * Math.PI / 180;
const P = (r: number, deg: number): [number, number] => [CX + r * Math.cos(rad(deg)), CY + r * Math.sin(rad(deg))];
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
// owner 2026-11-25 "we should reduce spacing between the ones, and idealy icons": pictures for the fan tabs in the new fan looks
// (24 x 24, one filled path each, holes by even-odd). Turn steps, tool finishes and Ortho keep their words.
const iC = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const iB = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`;
const FAN_ICON: Record<string, string> = {
  // the view keys are drawn as a cube (viewArt, inside createDial); the pose keys are words, only Reset has a picture
  reset: 'M12 4a8 8 0 1 1-7.4 5h2.2A6 6 0 1 0 12 6v2.5L7.5 5 12 1.5Z',
  // size and look
  s: iC(12, 12, 4.2) + iC(12, 12, 2.4), m: iC(12, 12, 6.6) + iC(12, 12, 4.8), l: iC(12, 12, 9.2) + iC(12, 12, 7.4),
  light: iC(12, 12, 4.2) + [0, 45, 90, 135, 180, 225, 270, 315].map(a => iC(+(12 + 8.6 * Math.cos(rad(a))).toFixed(2), +(12 + 8.6 * Math.sin(rad(a))).toFixed(2), 1.15)).join(''),
  dark: 'M14 3.7A8.5 8.5 0 1 0 20.3 14A6.6 6.6 0 0 1 14 3.7Z',
  // the Dial tab: a small dial (ring with a dot)
  dials: iC(12, 12, 9) + iC(12, 12, 6.6) + iC(12, 12, 2.6),
  // tools
  view: 'M2 12C5 6.5 8.5 5 12 5s7 1.5 10 7c-3 5.5-6.5 7-10 7s-7-1.5-10-7Z' + 'M4.3 12C6.6 8.3 9.2 7 12 7s5.4 1.3 7.7 5c-2.3 3.7-4.9 5-7.7 5s-5.4-1.3-7.7-5Z' + iC(12, 12, 3),
  shape: 'M12 2l3.5 4h-2.5v5h5v-2.5l4 3.5-4 3.5v-2.5h-5v5h2.5l-3.5 4-3.5-4h2.5v-5h-5v2.5l-4-3.5 4-3.5v2.5h5v-5h-2.5Z',
};
const ease = (t: number) => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
// grows 0 -> 1 with a slight overshoot on the way
const over = (u: number) => { if (u <= 0) return 0; if (u >= 1) return 1; const v = u - 1; return 1 + 2.2 * v * v * v + 1.2 * v * v; };
const arc = (r: number, a0: number, a1: number, ox = CX, oy = CY) => {
  const x0 = ox + r * Math.cos(rad(a0)), y0 = oy + r * Math.sin(rad(a0)), x1 = ox + r * Math.cos(rad(a1)), y1 = oy + r * Math.sin(rad(a1));
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 1 : 0} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
};
// soft edge: follows the finger 1:1 up to a knee, then eases toward the limit
const rubber = (m: number, L: number) => { const knee = .75 * L; return m <= knee ? m : knee + (L - knee) * (1 - Math.exp(-(m - knee) / (L - knee))); };

// the body outline: the round body plus a smooth ear on the right (ported from the storyboard)
function bodyPath(R: number, left = true): string {
  const D = R - 2, H = 30, r = 19, f = 14, ax = CX + D, ay = CY - H;
  const dx = ax - CX, dy = ay - CY, d = Math.hypot(dx, dy), r1 = R + f, r2 = r + f;
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const mx = CX + a * dx / d, my = CY + a * dy / d;
  const c1 = [mx + h * dy / d, my - h * dx / d], c2 = [mx - h * dy / d, my + h * dx / d];
  const F = c1[1] < c2[1] ? c1 : c2;
  const T1 = [CX + (F[0] - CX) * R / r1, CY + (F[1] - CY) * R / r1], T2 = [ax + (F[0] - ax) * r / r2, ay + (F[1] - ay) * r / r2];
  const n = (v: number) => v.toFixed(1), p = (q: number[]) => n(q[0]) + ' ' + n(q[1]), m = (q: number[]) => [q[0], 2 * CY - q[1]];
  const right = `M${p(T1)}A${f} ${f} 0 0 0 ${p(T2)}A${r} ${r} 0 0 1 ${n(ax + r)} ${n(ay)}L${n(ax + r)} ${n(CY + H)}A${r} ${r} 0 0 1 ${p(m(T2))}A${f} ${f} 0 0 0 ${p(m(T1))}`;
  if (!left) return `${right}A${R} ${R} 0 1 1 ${p(T1)}Z`;
  // the mirror ear on the left: same outline, walked on round the bottom, up the left side and over the top
  const l = (q: number[]) => [2 * CX - q[0], q[1]], pl = (q: number[]) => p(l(q));
  const lx = n(2 * CX - (ax + r));
  return `${right}A${R} ${R} 0 0 1 ${pl(m(T1))}A${f} ${f} 0 0 0 ${pl(m(T2))}A${r} ${r} 0 0 1 ${lx} ${n(CY + H)}L${lx} ${n(ay)}A${r} ${r} 0 0 1 ${pl(T2)}A${f} ${f} 0 0 0 ${pl(T1)}A${R} ${R} 0 0 1 ${p(T1)}Z`;
}

// ---- owner 2026-11-24 "move that left bar lower ... put the dot from the top in it, two dots": the 'low' version.
// The left ear turns down to LOW_ANG (degrees, 0 = right, 90 = straight down) and holds two keys: the tool key (upper end)
// and the jump ball that used to sit on top (lower end). One number to change: LOW_ANG.
// owner 2026-11-25: longer left bar (option B). Then "not one dot, make it elongated, remove the ortho": the round tool key at the top,
// below it one long key (the jump key) filling the rest of the bar. LOW_H: half the bar's straight length; LONG: the long key's length
// owner 2026-11-25 "It should be longer": LONG 54 -> 74, the long key now reaches the end of the bar
const LOW_ANG = 135, LOW_H = 40, LONG = 74;
// one ear at any angle: the same shape as the side ears (fillets into the body), worked out pointing right and turned.
// half = half the straight length; returns the outline from its first body joint to its last, and the joints' angle offset
function earSeg(R: number, angDeg: number, half: number) {
  const D = R - 2, r = 19, f = 14, ax = D, ay = -half;
  const d = Math.hypot(ax, ay), r1 = R + f, r2 = r + f;
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const mx = a * ax / d, my = a * ay / d;
  const c1 = [mx + h * ay / d, my - h * ax / d], c2 = [mx - h * ay / d, my + h * ax / d];
  const F = c1[1] < c2[1] ? c1 : c2;
  const T1 = [F[0] * R / r1, F[1] * R / r1], T2 = [ax + (F[0] - ax) * r / r2, ay + (F[1] - ay) * r / r2];
  const c = Math.cos(rad(angDeg)), sn = Math.sin(rad(angDeg));
  const n = (v: number) => v.toFixed(1), p = (q: number[]) => n(CX + q[0] * c - q[1] * sn) + ' ' + n(CY + q[0] * sn + q[1] * c), m = (q: number[]) => [q[0], -q[1]];
  const seg = `A${f} ${f} 0 0 0 ${p(T2)}A${r} ${r} 0 0 1 ${p([ax + r, ay])}L${p([ax + r, -ay])}A${r} ${r} 0 0 1 ${p(m(T2))}A${f} ${f} 0 0 0 ${p(m(T1))}`;
  return { start: p(T1), end: p(m(T1)), seg, off: Math.atan2(-T1[1], T1[0]) * 180 / Math.PI };
}
function bodyPathLow(R: number): string {
  const rt = earSeg(R, 0, 30), lf = earSeg(R, LOW_ANG, LOW_H);
  const s1 = (LOW_ANG - lf.off) - rt.off, s2 = (360 - rt.off) - (LOW_ANG + lf.off);
  return `M${rt.start}${rt.seg}A${R} ${R} 0 ${s1 > 180 ? 1 : 0} 1 ${lf.start}${lf.seg}A${R} ${R} 0 ${s2 > 180 ? 1 : 0} 1 ${rt.start}Z`;
}
// where the tool key and the jump ball sit (svg units): side = left middle and top; low = the two ends of the turned-down ear
// how far a point is from the line between a and b (for the long key; a single point when a = b)
function segDist(u: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy, t = L ? Math.max(0, Math.min(1, ((u.x - a.x) * vx + (u.y - a.y) * vy) / L)) : 0;
  return Math.hypot(u.x - a.x - t * vx, u.y - a.y - t * vy);
}
function keyPos(R: number, low: boolean) {
  if (!low) { const j = { x: CX, y: CY - R }; return { tool: { x: CX - (R - 2), y: CY }, jump: j, jumpA: j, jumpB: j, ang: 0 }; }
  const c = Math.cos(rad(LOW_ANG)), sn = Math.sin(rad(LOW_ANG)), D = R - 2;
  const at = (y: number) => ({ x: CX + D * c - y * sn, y: CY + D * sn + y * c });
  // +y of the turned ear points up the side, so the tool key is the upper one; the long key runs from jumpA to jumpB, ang = its slant
  const half = (LONG - 27) / 2, cy = LOW_H - 13.5 - 6 - LONG / 2;   // a 6 unit gap under the tool key
  return { tool: at(LOW_H), jump: at(cy), jumpA: at(cy + half), jumpB: at(cy - half), ang: LOW_ANG + 90 };
}

// ---------------------------------------------------------------- drawing
function svgMarkup(uid: string, v2 = false): string {
  let hueSeg = '';
  for (let i = 0; i < 240; i++) { const a0 = -90 + i * 1.5, a1 = a0 + 2; hueSeg += `<path d="${arc(RH, a0, a1)}" stroke="hsl(${(i * 1.5).toFixed(1)} 80% 52%)" stroke-width="12" fill="none"/>`; }
  const sphere = (hid: string) => `<ellipse cx="0" cy="43" rx="27" ry="5" fill="#000" opacity=".16"/><circle r="40" fill="url(#${uid}-sphG)" stroke="var(--edge)" stroke-width="1"/><ellipse data-n="${hid}" cx="-13" cy="-17" rx="12" ry="8" fill="#ffffff" style="opacity:var(--sphHi)"/>`;
  let rimTabs = '';
  for (let i = 0; i < RIM_MAX; i++) rimTabs += `<g data-n="rt${i}"><path data-n="rtp${i}" class="f-mid bodyhit" stroke="var(--edge)" stroke-width="1"/><text data-n="rtt${i}" text-anchor="middle" font-size="9" font-weight="700" class="f-midink"></text><path data-n="rti${i}" class="f-midink" fill-rule="evenodd" style="display:none"/><g data-n="rta${i}"></g></g>`;
  const brushIcon = (k: BrushKind) => k === 'pen' ? `<circle r="6.5" class="f-midink"/>`
    : k === 'marker' ? `<rect x="-6.5" y="-6.5" width="13" height="13" rx="3" class="f-midink"/>`
    : k === 'soft' ? `<circle r="10.5" class="f-midink" opacity=".3"/><circle r="6" class="f-midink"/>`
    : k === 'eraser' ? `<circle r="7" fill="#ffffff" stroke="#14171c" stroke-width="1.3"/>`
    : `<g transform="scale(.5)"><path d="M-20 4q7 -14 13.5 0t13.5 0t13.5 0" class="s-midink" stroke-width="4" stroke-linecap="round"/><path d="M-6 -16l6 -6l6 6" class="s-midink" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  const brushFan = BRUSHES.map((b, i) => `<g data-n="bf${i}"><circle r="20" class="f-mid" stroke="var(--edge)" stroke-width="1.5"/>${brushIcon(b.id)}<circle class="hit hit-fan" r="26"/></g>`).join('');
  const earIcons = FACE_ORDER.map(f => `<g data-n="eic-${f}" transform="scale(.8) translate(-22 -22)" style="display:none">${miniInner(f, uid)}</g>`).join('');
  let checker = '';
  for (let y = -40; y < 40; y += 10) for (let x = -40; x < 40; x += 10) if (((x + y) / 10) % 2 === 0) checker += `<rect x="${x}" y="${y}" width="10" height="10" fill="#b9c0ca"/>`;
  let ticks = '';
  for (let i = 0; i < 36; i++) { const long = i % 9 === 0, [x0, y0] = P(109, i * 10), [x1, y1] = P(long ? 119 : 115, i * 10); ticks += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke-width="${long ? 2.4 : 1.4}"/>`; }
  const tabs = (['x', 'y', 'z'] as Axis[]).map(k => `<g data-n="tab-${k}"><rect data-n="tabr-${k}" x="-21" y="-12" width="42" height="24" rx="12" class="f-tab"/><text data-n="tabt-${k}" y="5.5" text-anchor="middle" font-size="15" font-weight="700" fill="${AXC[k]}">${k.toUpperCase()}</text></g>`).join('');
  const recent = REC_ANG.map((a, i) => { const [x, y] = P(68, a); return `<circle data-n="rec-${i}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="10" fill="none" stroke="var(--mute)" stroke-width="1.5"/>`; }).join('');
  return `<svg class="dial-svg" viewBox="0 0 340 392" role="group" aria-label="Gizmo dial">
  <defs>
    <clipPath id="${uid}-clipMid"><circle r="40"/></clipPath>
    <linearGradient id="${uid}-groove" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#8d98a8"/><stop offset="1" stop-color="#0c0d10"/></linearGradient>
    <radialGradient id="${uid}-sphG" cx="36%" cy="30%" r="78%"><stop offset="0" style="stop-color:var(--sph1)"/><stop offset=".55" style="stop-color:var(--sph2)"/><stop offset="1" style="stop-color:var(--sph3)"/></radialGradient>
  </defs>
  <g data-n="whole">
    <path data-n="shadow" fill="#000" opacity=".16" transform="translate(0 5)" d="${bodyPath(100)}"/>
    <circle data-n="bodyC" class="f-body bodyhit" cx="${CX}" cy="${CY}" r="100"/>
    <path data-n="earBody" class="f-body bodyhit" d="${bodyPath(100)}"/>
    <g data-n="ear" transform="translate(98 0)">
      <rect data-n="groove" x="${CX - 14}" y="${CY - 44}" width="28" height="88" rx="14" class="f-well"/>
      <path d="M${CX - 5} ${CY - 31}l5 -6l5 6M${CX - 5} ${CY + 31}l5 6l5 -6" class="s-mute" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle data-n="thumb" cx="${CX}" cy="${CY}" r="11" fill="#5aa9e6" stroke="var(--edge)" stroke-width="1.5"/>
      <rect class="hit hit-slider" x="${CX - 30}" y="${CY - 55}" width="60" height="110"/>
    </g>
    <g data-n="earL" transform="translate(-98 0)">
      <!-- owner 2026-11-24: the left key crowded the turn ring; now half-width like the slider groove (about 14), so it stands clear -->
      <circle cx="${CX}" cy="${CY}" r="13.5" class="f-well"/>
      <circle data-n="earRing" cx="${CX}" cy="${CY}" r="13.5" fill="none" stroke="#8d98a8" stroke-width="1.6"/>
      <g transform="translate(${CX} ${CY})">${earIcons}</g>
      <circle data-n="holdRingE" cx="${CX}" cy="${CY}" r="18" fill="none" stroke="var(--mint)" stroke-width="3.5" stroke-linecap="round" transform="rotate(-90 ${CX} ${CY})" stroke-dasharray="0 999" style="opacity:0"/>
      <circle data-n="earHit" class="hit hit-ear" cx="${CX}" cy="${CY}" r="34"/>
    </g>
    <g data-n="qv" transform="translate(${CX} ${CY - 100})">
      <circle data-n="qvC" r="15" fill="var(--mid)" stroke="var(--edge)" stroke-width="1.2"/>
      <rect data-n="qvP" x="${-LONG / 2}" y="-13.5" width="${LONG}" height="27" rx="13.5" fill="var(--well)" stroke="var(--edge)" stroke-width="2.2" style="display:none"/>
      <!-- owner 2026-11-25 "the bottom left button needs to be more visible": a sunk well with an outline in the tool's colour, and three grip marks -->
      <path data-n="qvG" d="M-8 -5.5V5.5M0 -5.5V5.5M8 -5.5V5.5" fill="none" stroke-width="2.2" stroke-linecap="round" style="display:none"/>
      <rect data-n="holdRingP" x="${-(LONG + 7) / 2}" y="-17" width="${LONG + 7}" height="34" rx="17" pathLength="100" fill="none" stroke="var(--mint)" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="0 999" style="opacity:0"/>
      <circle data-n="holdRingQ" r="18" fill="none" stroke="var(--mint)" stroke-width="3.5" stroke-linecap="round" transform="rotate(-90)" stroke-dasharray="0 999" style="opacity:0"/>
      <circle data-n="qvHit" class="hit hit-qv" r="34"/>
    </g>
    <g data-n="parts">
      <g data-n="ringG" style="display:none">
        <circle data-n="track" cx="${CX}" cy="${CY}" r="100" class="f-track" stroke-width="12"/>
        <g data-n="ra1" style="display:none">${RA1.map(r => `<path data-n="ra1-${r.axis}" d="${arc(100, r.a0 + 3, r.a1 - 3)}" fill="none" stroke="${RA_C[r.axis]}" stroke-width="6" stroke-linecap="round"/>`).join('')}</g>
        <g data-n="ra6" style="display:none">${RA6.map(r => { const m = (r.a0 + r.a1) / 2 * Math.PI / 180; return `<path d="${arc(100, r.a0, r.a1)}" fill="none" stroke="var(--track)" stroke-width="9" stroke-linecap="round"/><path data-n="ra6-${r.axis}" d="${arc(100, r.a0, r.a1)}" fill="none" stroke="${RA_C[r.axis]}" stroke-width="4.5" stroke-linecap="round" opacity=".68"/><text x="${(CX + 112 * Math.cos(m)).toFixed(1)}" y="${(CY + 112 * Math.sin(m)).toFixed(1)}" dy=".35em" text-anchor="middle" font-size="13" font-weight="700" fill="${RA_C[r.axis]}">${r.axis.toUpperCase()}</text>`; }).join('')}</g>
        <circle data-n="ringCol" cx="${CX}" cy="${CY}" r="100" fill="none" stroke-width="4"/>
        <g data-n="ticks" class="s-ink" style="opacity:0">${ticks}</g>
        <g data-n="tabs" style="display:none">${tabs}</g>
      </g>
      <g data-n="hueW" style="opacity:0">${hueSeg}<circle data-n="hMark" r="8" fill="none" stroke="#fff" stroke-width="3"/><circle data-n="hMark2" r="8" fill="none" stroke="#14171c" stroke-width="1"/></g>
    </g>
    <circle cx="${CX}" cy="${CY}" r="62" class="f-well"/>
    <g data-n="iring" style="display:none"><circle data-n="iringBand" cx="${CX}" cy="${CY}" r="62" fill="none" stroke="var(--mute)" stroke-width="9" style="opacity:.55"/></g>
    <g data-n="recent" style="display:none">${recent}</g>
    <path data-n="gaugeBg" class="f-track info" d="${arc(80, -225, 45)}" stroke-width="7" stroke-linecap="round"/>
    <path data-n="gauge" class="info" d="${arc(80, -225, 45)}" fill="none" stroke-width="7" stroke-linecap="round" stroke-dasharray="0 999"/>
    <line data-n="axisLine" x1="0" y1="0" x2="0" y2="0" stroke-width="3" stroke-linecap="round" style="opacity:0"/>
    <line data-n="stem" x1="${CX}" y1="${CY}" x2="${CX}" y2="${CY}" class="s-mute" stroke-width="2" style="opacity:0"/>
    <!-- owner 2026-11-24 "increase the knob size to match" Dial 6: the same still ring round the knob, under the pills -->
    <circle data-n="puckWell" cx="${CX}" cy="${CY}" r="42" fill="var(--track)" stroke="var(--edge)" style="display:none"/>
    <g data-n="pills" style="display:none">${PILLS.map(q => `<rect data-n="pill-${q.axis}" x="${CX + q.x - q.w / 2}" y="${CY + q.y - q.h / 2}" width="${q.w}" height="${q.h}" rx="10" fill="${AXC[q.axis]}" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.25))"/>`).join('')}${PILLS.map(q => (v2 ? triV2Markup : triMarkup)(q.axis)).join('')}</g>
    <g data-n="mid">
      <g data-n="m-puck" class="mid"><rect x="-36" y="-36" width="72" height="72" rx="36" class="f-mid"/><circle r="8" class="f-midink" opacity=".28"/><path class="cue-ic" d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" fill="none" stroke="var(--cue)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="scale(1.7) translate(-12 -12)"/></g>
      <g data-n="m-view" class="mid"><rect x="-36" y="-36" width="72" height="72" rx="36" class="f-mid"/><circle r="8" class="f-midink" opacity=".28"/><path class="cue-ic" d="M3.5 8.5A1.5 1.5 0 0 1 5 7h2.2l1.6-2.5h6.4L16.8 7H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5zM15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z" fill="none" stroke="var(--cue)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="scale(1.7) translate(-12 -12)"/></g>
      <g data-n="m-roll" class="mid">${sphere('rollHi')}</g>
      <g data-n="m-dot" class="mid"><g clip-path="url(#${uid}-clipMid)"><rect x="-40" y="-40" width="80" height="80" fill="#e8ebf0"/>${checker}</g><circle r="40" fill="none" stroke="var(--edge)"/><circle data-n="penDot" r="14" fill="#3f6fd8"/><rect data-n="penSq" x="-14" y="-14" width="28" height="28" rx="5" fill="#3f6fd8" style="display:none"/><circle data-n="softRing" r="14" fill="none" stroke="#ffffff" stroke-opacity=".5" stroke-width="5" style="display:none"/></g>
      <!-- owner 2026-11-25 "I don't like the icon in the center": the Push brush shows Z Draw V6's icon (surface), as on its tab -->
      <g data-n="m-push" class="mid"><circle r="38" class="f-mid"/><path d="${BRUSH_ICON.push}" class="f-midink" transform="scale(1.75) translate(-12 -12)"/></g>
      <g data-n="m-swatch" class="mid"><circle data-n="swatchC" r="38" fill="#5aa9e6" stroke="var(--edge)" stroke-width="1.5"/></g>
    </g>
    <g data-n="rim" style="display:none"><path data-n="rimSh" fill="#000" opacity=".16" transform="translate(0 4)" style="display:none"/><path data-n="rimBand" fill="var(--body)" stroke="var(--edge)" stroke-width="1.2" style="display:none"/><path data-n="rimDiv" fill="none" stroke="var(--edge)" stroke-width="1.2" stroke-linecap="round" style="display:none"/>${rimTabs}<path data-n="rimBar" fill="none" stroke-width="3" stroke-linecap="round" style="display:none"/></g>
    <g data-n="bfan" style="display:none">${brushFan}</g>
    <circle data-n="homeRing" cx="${CX}" cy="${CY}" r="40" fill="none" stroke-width="3" style="opacity:0"/>
    <circle data-n="holdRing" cx="${CX}" cy="${CY}" r="50" fill="none" stroke="var(--mint)" stroke-width="4" stroke-linecap="round" transform="rotate(-90 ${CX} ${CY})" stroke-dasharray="0 999" style="opacity:0"/>
    <g data-n="num" class="info"><text data-n="numT" x="${CX}" y="${CY + 15}" text-anchor="middle" font-size="42" font-weight="700" class="f-ink">100</text><text data-n="numU" x="${CX}" y="${CY + 36}" text-anchor="middle" font-size="13" font-weight="600" class="f-mute"></text></g>
    <text data-n="small" class="info f-ink" x="${CX}" y="${CY + 60}" text-anchor="middle" font-size="13" font-weight="700"></text>
    <g data-n="grip" class="f-mute" transform="translate(0 100)">
      <rect x="${CX - 22}" y="${CY + 11}" width="44" height="16" rx="8" class="f-body"/>
      <circle cx="${CX - 12}" cy="${CY + 19}" r="3.2"/><circle cx="${CX}" cy="${CY + 19}" r="3.2"/><circle cx="${CX + 12}" cy="${CY + 19}" r="3.2"/>
      <rect class="hit hit-grip" x="${CX - 45}" y="${CY - 1}" width="90" height="40"/>
    </g>
  </g>
  <circle data-n="pebbleHit" class="hit hit-pebble" cx="${CX}" cy="${CY}" r="30"/>
</svg>`;
}

// the small picture of a tool (puck, blue dot, rainbow ring), drawn in a 44 x 44 box
function miniInner(f: FaceId, uid: string): string {
  void uid;
  let inner = '';
  if (f === 'view') inner = `<g transform="translate(22 22)" class="s-midink" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M-9 -4h4l2 -3h6l2 3h4v10h-18z"/><circle cx="0" cy="1" r="3"/></g>`;
  else if (f === 'shape') inner = `<circle cx="22" cy="22" r="13" class="f-mid"/><circle cx="22" cy="22" r="4" class="f-midink" opacity=".28"/>`;
  else if (f === 'brush') inner = `<circle cx="22" cy="22" r="7" fill="#3f6fd8"/>`;
  else for (let i = 0; i < 36; i++) { const a0 = -90 + i * 10; inner += `<path d="${arc(13, a0, a0 + 11, 22, 22)}" stroke="hsl(${i * 10} 80% 52%)" stroke-width="5" fill="none"/>`; }
  return inner;
}

// ---------------------------------------------------------------- the control
type GKind = 'iring' | 'puck' | 'roll' | 'dot' | 'push' | 'hue' | 'slider' | 'grip' | 'pebble' | 'ring' | 'tab' | 'used' | 'ear' | 'qv' | 'fan' | 'rim' | 'orbit' | 'vpill';
type RimKind = 'jump' | 'tool' | 'step' | 'brush' | 'recent' | 'set' | 'dials';   // 'dials': the Dial tab on the three-dots fan   // 'set': hold the three dots (size and look)   // 'recent': the long key on the Colour tool (lit and shaded colours)   // top ball, left key, hold the ring, hold the brush dot
interface RimItem { label: string; on: boolean; pick: () => void; icon?: string; art?: string; acFace?: FaceId; colour?: string }   // colour: the tab is filled with it   // icon: a 24 x 24 path shown instead of the word
type InfoKind = 'size' | 'turn' | 'pen' | null;
interface Gesture {
  id: number; kind: GKind; target: Element;
  x0: number; y0: number; lx: number; ly: number; t0: number; lt: number;
  moved: number; swapped: boolean; special: boolean; holdArmed: boolean;
  vx: number; vy: number;
  acc: number;                                   // slider: summed log change since the drag began
  decided: boolean; axis: Axis | null; nx: number; ny: number; pushing: boolean; pdx: number; pdy: number; // puck
  dragging: boolean; gx: number; gy: number;     // grip: moving the whole dial
  vi: number;                                    // views: which button was pressed (-1 home); used: which dot
  prev: number; raw: number; cnt: number; stop: number | null; // ring: last finger angle, raw total, counted (with soft stops), stop it sits on
  numKind: InfoKind;                             // a press on the middle while a number shows: a tap opens the ruler
  fan: boolean;                                  // this press opened a fan by holding (release over a button picks it)
  rim: boolean;                                  // this press opened rim tabs by holding (nudge toward a tab, let go to pick it)
}

let uidCounter = 0;

export function createDial(host: HTMLElement, hooks: DialHooks, opts: DialOptions): Dial {
  const uid = 'v3' + (++uidCounter);
  const TOOLS: FaceId[] = opts.faces?.length ? FACE_ORDER.filter(f => opts.faces!.includes(f)) : FACE_ORDER;
  let face: FaceId = TOOLS.includes('shape') ? 'shape' : TOOLS[0];
  let setId: SetId = opts.set;
  let look: 'dark' | 'light' = opts.look;
  let scaleNow: DialScale = opts.scale || 'm';
  let sizeName: DialSize = opts.size;
  const low = opts.keys === 'low';
  const FL = opts.fanLook;
  // owner 2026-11-25 "skip 7 and 8, no need" + "Cut both fans": cutFans 'tool' = holding the left key does nothing (a tap still switches
  // tools), 'set' = holding the three dots does nothing (no Small / Medium / Large / Light / Dark on the dial; a tap still shrinks it)
  const CUT_TOOL = !!opts.cutFans?.includes('tool'), CUT_SET = !!opts.cutFans?.includes('set');                        // owner 2026-11-25 'i dont like the looks of the fans' + 'find me 2 versions': a = one band, b = soft keys; none = the fans as before
  const widthOf = (z: DialSize): number => typeof z === 'number' ? z : SIZES[z];
  let pinned = false;                             // a picture held open (see pin): fans do not close
  let pinDot = 0;                                 // a picture: the scale the brush dot is worked out at (0 = its own)
  const accent: Record<FaceId, string> = { view: '#8f7cf7', shape: '#e3a23c', brush: '#8d98a8', colour: '#8d98a8' };
  // owner 2026-11-25 (picture of Dial 7) "the original is purple and has no ring": with Dial 7's triangles the Shape tool wears the same purple
  if (opts.pillLook === 'tri') accent.shape = '#8f7cf7';
  if (opts.ringLook === 'd6') accent.shape = '#5aa9e6';   // Dial 6's blue slider dot
  if (opts.accent) for (const k of Object.keys(opts.accent) as FaceId[]) { const v = opts.accent[k]; if (v && k in accent) accent[k] = v; }
  // owner 2026-11-25 "make the paint smaller to match Brush": on a dial with its own tools list (the paint dial) Colour is as small as Brush
  const faceR = (f: FaceId) => f === 'colour' ? (opts.faces?.length ? 100 : 124) : f === 'brush' ? 100 : (setId === 'full' ? 124 : 100);
  const dialFace = () => face === 'shape' || face === 'view';   // the faces with the ring, the pills and a knob that springs back
  const rm = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };

  // pen and colour
  let bSize = 14, bOp = 1, hue = 205, light = 52;
  let bKind: BrushKind = 'pen';
  let finish: Finish = 'flat';
  const alt = { shape: false };                   // Shape face: false = puck, true = roll sphere
  let orthoOn = false;
  const colourCss = () => `hsl(${Math.round(hue)} 78% ${Math.round(light)}%)`;
  const emitBrush = () => hooks.brush({ size: bSize, opacity: bOp, colour: colourCss(), kind: bKind, finish });

  // ---- build the dom
  const root = document.createElement('div');
  root.className = 'dial-root d8' + (opts.skin === 'v2' ? ' v2' : '') + (opts.modeCue ? ' cue' : '');
  // owner 2026-11-27 "no clear change when you switch from cam to move", picked "Icon + tint": with modeCue the knob shows a camera
  // (View) or four arrows (Shape) in the tool's colour, and the dial's body takes a soft tint of that colour (--cue, set in render)
  if (!document.getElementById('d8-cue')) {
    const st = document.createElement('style'); st.id = 'd8-cue';
    st.textContent = '.dial-root .cue-ic { display: none; }'
      + '.dial-root.cue .cue-ic { display: inline; } .dial-root.cue [data-n="m-puck"] > circle, .dial-root.cue [data-n="m-view"] > circle { display: none; }';   // owner 2026-11-27 "no revert, but keep icon": the soft body tint was taken off again, the icon stays
    document.head.appendChild(st);
  }
  // owner 2026-11-26 Version 2 (pictures of the dials): warm charcoal body in the dark look, warm cream in the light look
  if (opts.skin === 'v2' && !document.getElementById('d8-v2')) {
    const st = document.createElement('style'); st.id = 'd8-v2';
    st.textContent = '.dial-root.d8.d8.v2[data-look="dark"] { --body: #3b3732; --edge: #27241f; --well: #332f2b; --track: #2c2925; --ink: #f3efe8; --mute: #9a9184;'
      + ' --mid: #2c2925; --midink: #f6f2ea; --pill: #f6f2ea; --pillink: #3b3732; --tab: #4a453f; --ghost: #46413b; --sph1: #2c2925; --sph2: #2c2925; --sph3: #2c2925; }'
      + '.dial-root.d8.d8.v2[data-look="light"] { --body: #f4efe6; --edge: #d6ccbb; --well: #e8e0d2; --track: #ddd4c4; --ink: #3b362f; --mute: #9a917f;'
      + ' --mid: #fbf8f2; --midink: #3b362f; --pill: #ffffff; --pillink: #3b362f; --tab: #fbf8f2; --ghost: #e3dccf; --sph1: #ffffff; --sph2: #f4efe6; --sph3: #d6ccbb; }'
      + '.dial-root.d8.v2 [data-n="m-puck"] circle { r: 5px; opacity: .8; }';   // the pictures: a small clear dot in the knob
    document.head.appendChild(st);
  }
  // owner 2026-11-24: while sizing or turning (the big number shows), the outer colour ring and the pills step back,
  // so the number and its gauge stand out. Dial 8 only (Dial 4 wears the same styles file, so this lives here).
  if (!document.getElementById('d8-dim')) {
    const st = document.createElement('style'); st.id = 'd8-dim';
    // owner 2026-11-24 'Don't make these transparent': the pills go a solid dark shade of their colour (nothing shows through); the ring still fades
    st.textContent = '.dial-root.d8 [data-n="ringCol"] { transition: opacity .2s ease; } .dial-root.d8 [data-n="pills"] { transition: filter .2s ease; }'
      + '.dial-root.d8[data-dim="1"] [data-n="ringCol"] { opacity: .22; } .dial-root.d8[data-dim="1"] [data-n="pills"] { filter: saturate(.45) brightness(.42); }'
      // owner 2026-11-25 "the dimming stays too long after rotation": ring, pills and knob come back 0.3 s after letting go (data-dim), the number fades on its own
      + '.dial-root.d8[data-adj="1"]:not([data-dim="1"]) .mid.on { opacity: 1; }'
      // owner 2026-11-24 'Make them match the light theme' (knob and keys circled): in the light look the knob, both keys,
      // the free-turn ball and the fan tabs are cream-white with dark marks, not dark
      + '.dial-root.d8.d8[data-look="light"] { --mid: #fdfbf6; --midink: #2b3240; --sph1: #ffffff; --sph2: #f3efe5; --sph3: #d6cfbf; }'
      + '.dial-root.d8[data-look="light"] .mid .f-mid, .dial-root.d8[data-look="light"] [data-n^="eic-"] .f-mid { stroke: var(--edge); stroke-width: 1.2; }'
      // owner 2026-11-25 "that was only to remove durin the transformation": on the Gizmo dial the pills, knob and the ring round it hide while turning or sizing
      + '.dial-root.d8[data-inner="1"] [data-n="pills"], .dial-root.d8[data-inner="1"] [data-n="m-puck"], .dial-root.d8[data-inner="1"] [data-n="puckWell"] { transition: opacity .15s ease, filter .2s ease; }'
      + '.dial-root.d8[data-inner="1"][data-dim="1"] [data-n="pills"], .dial-root.d8[data-inner="1"][data-dim="1"] [data-n="m-puck"], .dial-root.d8[data-inner="1"][data-dim="1"] [data-n="puckWell"] { opacity: 0 !important; }';
    document.head.appendChild(st);
  }
  root.dataset.look = look;
  root.dataset.face = face;
  root.dataset.adj = '0';
  root.innerHTML = `${svgMarkup(uid, opts.skin === 'v2')}`
    + `<div class="dial-ruler"><button type="button" class="rk" data-k="minus" aria-label="One step down">-</button><div class="rv"><div class="rticks"></div><div class="rnum"></div><input class="rin" type="text" inputmode="decimal" aria-label="Exact value"></div><button type="button" class="rk" data-k="plus" aria-label="One step up">+</button></div>`;
  host.appendChild(root);
  const svg = root.querySelector('svg.dial-svg') as SVGSVGElement;
  const E: Record<string, SVGElement> = {};
  svg.querySelectorAll('[data-n]').forEach(n => { E[(n as SVGElement).dataset.n as string] = n as SVGElement; });
  const setA = (el: Element, o: Record<string, string | number>) => { for (const k in o) el.setAttribute(k, String(o[k])); };
  // the paint dial's smaller Colour body (faceR): its hue wheel and the 3 used-colour dots shrink with it, round the middle
  const CK = faceR('colour') / 124;
  if (CK < 1) for (const n of ['hueW', 'recent']) E[n].setAttribute('transform', `translate(${CX} ${CY}) scale(${CK}) translate(${-CX} ${-CY})`);
  // owner 2026-11-25 (picture of the 3 used-colour circles): "remove these, make color wheel wider": on the paint dial the circles are gone
  // and the wheel band is 26 wide instead of 12 (it grows inward, into the room the circles left)
  const PAINT_DIAL = CK < 1;
  // owner 2026-11-25 (circled the band between the pills and the middle, picked "inner ring", "but remove the 3 pills"): on the Gizmo
  // dial's Shape (move) tool the band holds a ring. Then (picture of option C, pills and dot crossed out) "add this instead of the ring":
  // the band is a ticked strip with four dots. Then "no, it should only rotate": drag round the band = the shape turns round the line
  // pointing at you, the way the finger goes; hold it = turn steps. Then "my bad, put back the way it was, with the second ring": the plain
  // grey ring again (no ticks or dots); the pills and knob stay and hide only while turning or sizing
  const INNER = !!opts.faces?.length && TOOLS.includes('shape');
  // owner 2026-11-25: the pills, the knob, the ring round it and its dot were asked away, then "ahhh, that was only to remove durin the
  // transformation": they stay, and on the Gizmo dial they hide only while the dial is turning or sizing (root data-dim, see d8-dim style)
  root.dataset.inner = INNER ? '1' : '0';
  let iringTurning = false, turnSrc: 'ring' | 'iring' = 'ring';   // which ring turned last: the exact-number ruler turns the same way
  // owner 2026-11-25 (picture of the scene's axis arrows) "blue red and green to match this" + "same for the pills": on a dial with a
  // faces list the pills use the arrows' own colours (all-gizmos dial8.ts AXC) and so do the light look's tool colours (LIGHT_AC)
  // owner 2026-11-25 "can we make the overall colors more muted": same three hues, less strong (were #ef5350 #4cc96a #4f7ff0)
  const ARROW: Record<Axis, string> = { x: '#d36b69', y: '#5ab56f', z: '#6a8bd7' };
  // owner 2026-11-25 "cubes, but is there a way that cube stays same position?", "there no cube for Ortho?": the view keys of the new fan
  // looks show ONE cube, always drawn the same (top, front = lower left, right = lower right). Front, Right and Top fill the face you
  // see in its axis colour; Left and Back are on the far side, so they are a coloured band round that side; Ortho is the cube with a grid.
  const viewArt = (id: string): string => {
    const s = 9.5, h = 0.866 * s, f = (v: number) => v.toFixed(2), q = (p: number[]) => f(p[0]) + ' ' + f(p[1]);
    const T = [0, -s], RT = [h, -s / 2], RB = [h, s / 2], B = [0, s], LB = [-h, s / 2], LT = [-h, -s / 2], C = [0, 0];
    const poly = (ps: number[][]) => 'M' + ps.map(q).join('L'), hex = poly([T, RT, RB, B, LB, LT]) + 'Z';
    const lines = `<path d="${hex}${poly([C, LT])}${poly([C, RT])}${poly([C, B])}" fill="none" stroke="var(--ink)" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (id === 'ortho') {
      const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], grid = (p: number[][]) => poly([mid(p[0], p[1]), mid(p[3], p[2])]) + poly([mid(p[0], p[3]), mid(p[1], p[2])]);
      return `<path d="${grid([T, RT, C, LT]) + grid([LT, C, B, LB]) + grid([C, RT, RB, B])}" fill="none" stroke="var(--ink)" stroke-width=".9" stroke-linecap="round" opacity=".7"/>` + lines;
    }
    const col = id === 'top' ? ARROW.y : id === 'front' || id === 'back' ? ARROW.z : ARROW.x;
    const seen = id === 'front' ? [LT, C, B, LB] : id === 'right' ? [C, RT, RB, B] : id === 'top' ? [T, RT, C, LT] : null;
    if (seen) return `<path d="${poly(seen)}Z" fill="${col}"/>` + lines;
    return `<path d="${poly(id === 'left' ? [LB, LT, T] : [T, RT, RB])}" fill="none" stroke="${col}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><path d="${hex}" fill="var(--body)"/>` + lines;
  };
  // owner 2026-11-25 pictures of the Poses, Turn step and Tools fans: "we need icons", then "build 3, but at number in the Degree and
  // make colors less inteanse" (Size and look crossed out: its icons are not changed). Same language as the view cube: one solid object,
  // a soft colour mark. SOFT = how strong the colour fills are. var(--ac) is set on each key's art when it is drawn (the tool's colour).
  const SOFT = '.55', INKLINE = 'stroke="var(--ink)" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"';
  type V3 = [number, number, number];
  // a box seen like the view cube (x goes down right, z goes down left, y up), turned by rot; its front face is blue, or it carries a blue mark
  const isoBox = (w: number, h: number, d: number, rot: (p: V3) => V3, mark?: V3[]): string => {
    const a = w / 2, b = h / 2, c = d / 2, f = (v: number) => v.toFixed(2), pr = (p: V3) => { const q = rot(p); return [(q[0] - q[2]) * 0.866, (q[0] + q[2]) * 0.5 - q[1]]; };
    const faces: { n: V3; p: V3[]; front?: boolean }[] = [
      { n: [0, 0, 1], p: [[-a, -b, c], [a, -b, c], [a, b, c], [-a, b, c]], front: true }, { n: [0, 0, -1], p: [[-a, -b, -c], [a, -b, -c], [a, b, -c], [-a, b, -c]] },
      { n: [1, 0, 0], p: [[a, -b, -c], [a, b, -c], [a, b, c], [a, -b, c]] }, { n: [-1, 0, 0], p: [[-a, -b, -c], [-a, b, -c], [-a, b, c], [-a, -b, c]] },
      { n: [0, 1, 0], p: [[-a, b, -c], [a, b, -c], [a, b, c], [-a, b, c]] }, { n: [0, -1, 0], p: [[-a, -b, -c], [a, -b, -c], [a, -b, c], [-a, -b, c]] },
    ];
    let out = '', x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const F of faces) {
      const n = rot(F.n); if (n[0] + n[1] + n[2] <= 0.02) continue;   // only the faces turned toward you
      const pts = F.p.map(pr); pts.forEach(q => { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
      const d = 'M' + pts.map(q => f(q[0]) + ' ' + f(q[1])).join('L') + 'Z';
      out += `<path d="${d}" fill="var(--body)"/>` + (F.front && !mark ? `<path d="${d}" fill="${ARROW.z}" fill-opacity="${SOFT}"/>` : '') + `<path d="${d}" fill="none" ${INKLINE}/>`;
    }
    if (mark) out += `<path d="M${mark.map(pr).map(q => f(q[0]) + ' ' + f(q[1])).join('L')}" fill="none" stroke="${ARROW.z}" stroke-opacity=".75" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    return `<g transform="translate(${f(-(x0 + x1) / 2)} ${f(-(y0 + y1) / 2)})">${out}</g>`;
  };
  const turnX = (deg: number) => (p: V3): V3 => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]; };
  const turnY = (deg: number) => (p: V3): V3 => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]; };
  // poses: a flat block like a book, drawn in that pose (the 45 one leans back so its face shows); Square = a cube with a right-angle mark
  const poseArt = (id: PoseName): string | undefined => id === 'reset' ? undefined
    : id === 'square' ? isoBox(9.5, 9.5, 9.5, p => p, [[-4.75, -1, 4.75], [-1, -1, 4.75], [-1, -4.75, 4.75]])
    : isoBox(11.5, 13, 3.6, id === 'flat' ? turnX(-90) : id === 'side' ? turnY(90) : id === 'tilt' ? turnX(-45) : p => p);
  // turn steps: the angle as a wedge in the tool's colour with its number under it; Free = the whole circle
  const stepArt = (deg: number): string => {
    const f = (v: number) => v.toFixed(2), word = `<text text-anchor="middle" y="9.6" font-size="8.5" font-weight="700" fill="var(--ink)">${deg ? deg + '°' : 'Free'}</text>`;
    if (!deg) return `<circle cy="-6.5" r="6.5" fill="var(--ac)" fill-opacity="${SOFT}" ${INKLINE}/><circle cy="-6.5" r="1.3" fill="var(--ink)"/>` + word;
    const r = 13, a = deg * Math.PI / 180, ex = r * Math.cos(a), ey = -r * Math.sin(a);
    return `<g transform="translate(${f(-(Math.min(0, ex) + r) / 2)} ${f(-6.5 - ey / 2)})"><path d="M0 0L${r} 0A${r} ${r} 0 0 0 ${f(ex)} ${f(ey)}Z" fill="var(--ac)" fill-opacity="${SOFT}"/><path d="M${r} 0L0 0L${f(ex)} ${f(ey)}" fill="none" ${INKLINE}/></g>` + word;
  };
  // tools: a camera for View, a solid shape for Shape, each in its own tool colour (Brush and Colour keep their words)
  const toolArt = (fc: FaceId): string | undefined => {
    if (fc === 'view') return `<path d="M-10 -6.5h13a1.5 1.5 0 0 1 1.5 1.5v2.6l5.5-3.4v11.6l-5.5-3.4v2.6a1.5 1.5 0 0 1-1.5 1.5h-13a1.5 1.5 0 0 1-1.5-1.5v-10a1.5 1.5 0 0 1 1.5-1.5Z" fill="var(--ac)" fill-opacity="${SOFT}" ${INKLINE}/>`;
    if (fc !== 'shape') return undefined;
    const s = 9.5, h = (0.866 * s).toFixed(2);
    return `<path d="M0 ${-s}L${h} ${-s / 2}L${h} ${s / 2}L0 ${s}L-${h} ${s / 2}L-${h} ${-s / 2}Z" fill="var(--ac)" fill-opacity="${SOFT}" ${INKLINE}/><path d="M0 0L-${h} ${-s / 2}M0 0L${h} ${-s / 2}M0 0L0 ${s}" fill="none" ${INKLINE}/>`;
  };
  const axc: Record<Axis, string> = opts.faces?.length ? ARROW : AXC;
  if (opts.faces?.length) for (const a of ['x', 'y', 'z'] as Axis[]) E['pill-' + a]?.setAttribute('fill', ARROW[a]);
  const TRI = opts.pillLook === 'tri';
  // the three Dial 8 copies (Dial 7, Dial 1 and Dial 6 style): where the finger starts on the outer ring picks the axis, as on Dial 1;
  // finger clockwise = the shape turns clockwise as you see it (Dial 1's rule). Target (Dial 7 style) uses Dial 1's three parts.
  const PICK = TRI || !!opts.ringLook, PARTS = opts.ringLook === 'd6' ? RA6 : RA1;
  let ringPick: Axis | null = null, ringSign = 1;
  if (TRI) for (const a of ['x', 'y', 'z'] as Axis[]) { E['pill-' + a].style.display = 'none'; E['tri-' + a].style.display = ''; }
  // owner 2026-11-25 "Gizmo, remove cam icon, replace with same type as in move": on a dial with its own tools list the View key
  // shows the same round icon as Shape (the key's colour still tells them apart: purple View, amber Shape)
  if (opts.faces?.length && E['eic-view']) E['eic-view'].innerHTML = miniInner('shape', uid);
  const HUE_R = PAINT_DIAL ? RH - 7 : RH;   // the band's middle: the outer edge stays where it was
  if (PAINT_DIAL) E.hueW.querySelectorAll('path').forEach((pth, i) => { pth.setAttribute('stroke-width', '26'); pth.setAttribute('d', arc(HUE_R, -90 + i * 1.5, -90 + i * 1.5 + 2)); });
  if (PAINT_DIAL) for (const n of ['hMark', 'hMark2']) E[n].setAttribute('r', '12');
  const MIDS = ['puck', 'view', 'roll', 'dot', 'push', 'swatch'];

  // ---- position and size on screen
  let S: number = widthOf(sizeName), s = S / VBW;
  let cx = 0, cy = 0, anchored = true;
  let pox = 92, poy = 120;                 // where the pebble sits, svg units from the centre
  let alive = true;
  const hostSize = () => { const r = host.getBoundingClientRect(); return { W: r.width || window.innerWidth, H: r.height || window.innerHeight }; };
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (raw) { const o = JSON.parse(raw); if (o && typeof o.fx === 'number' && typeof o.fy === 'number') { const { W, H } = hostSize(); cx = o.fx * W; cy = o.fy * H; anchored = false; } }
  } catch (e) { /* no storage: fine */ }
  // The pebble's own spot as fractions of the window, once it has been dragged; until then it sits beside the dial.
  let peb: { fx: number; fy: number } | null = null;
  try {
    const o = JSON.parse(localStorage.getItem(PEB_KEY) || 'null');
    if (o && typeof o.fx === 'number' && typeof o.fy === 'number') peb = { fx: o.fx, fy: o.fy };
  } catch (e) { /* no storage: fine */ }
  // Where the pebble may sit for a wanted spot (window pixels): inside the screen, and beside a toolbar rather than under it.
  function pebbleAt(x: number, y: number): { x: number; y: number } {
    const W = window.innerWidth, H = window.innerHeight, rad = (faceR(face) + 4) * .27 * (S / VBW) + PEB_GAP;
    const inX = (v: number) => Math.max(rad, Math.min(W - rad, v)), inY = (v: number) => Math.max(rad, Math.min(H - rad, v));
    let at = { x: inX(x), y: inY(y) };
    const solid = (opts.avoid?.() ?? []).filter(b => b.width > 0 && b.height > 0);
    for (let pass = 0; pass < 4; pass++) {
      const b = solid.find(r => at.x > r.left - rad + .5 && at.x < r.right + rad - .5 && at.y > r.top - rad + .5 && at.y < r.bottom + rad - .5);
      if (!b) break;
      const ways = [{ x: b.left - rad, y: at.y }, { x: b.right + rad, y: at.y }, { x: at.x, y: b.top - rad }, { x: at.x, y: b.bottom + rad }]
        .filter(w => w.x >= rad && w.x <= W - rad && w.y >= rad && w.y <= H - rad)
        .sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y));
      if (!ways.length) break;
      at = ways[0];
    }
    return at;
  }
  function savePebble() {
    try { if (peb) localStorage.setItem(PEB_KEY, JSON.stringify(peb)); } catch (e) { /* ignore */ }
  }
  function savePos() {
    try { const { W, H } = hostSize(); localStorage.setItem(POS_KEY, JSON.stringify({ fx: cx / W, fy: cy / H })); } catch (e) { /* ignore */ }
  }
  function layout() {
    S = widthOf(sizeName); s = S / VBW;
    const { W, H } = hostSize(), m = 10;
    // worst case extents (colour face, body radius 124, ears left and right, quick-view button above, grip pad below)
    const loX = m + 143 * s, hiX = W - m - 143 * s, loY = m + 139 * s, hiY = H - m - 163 * s;
    const cl = (v: number, lo: number, hi: number) => hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v));
    if (anchored) { cx = hiX; cy = hiY; }
    cx = cl(cx, loX, hiX); cy = cl(cy, loY, hiY);
    root.style.width = S + 'px';
    root.style.left = (cx - CX * s).toFixed(1) + 'px';
    root.style.top = (cy - CY * s).toFixed(1) + 'px';
    if (peb) {
      const at = pebbleAt(peb.fx * window.innerWidth, peb.fy * window.innerHeight), r = host.getBoundingClientRect();
      pox = (at.x - r.left - cx) / s; poy = (at.y - r.top - cy) / s;
    } else {
      const px = clamp(cx + 92 * s, m + 24, W - m - 24), py = clamp(cy + 120 * s, m + 24, H - m - 24);
      pox = (px - cx) / s; poy = (py - cy) / s;
    }
    kick();
  }

  // ---- runtime state
  let g: Gesture | null = null;
  const PILL_GROW = 1.35, pillK: Record<Axis, number> = { x: 0, y: 0, z: 0 };   // how much each pill has grown (0 to 1) while pulled
  // owner 2026-11-24 "when pushing using the knob, the corresponding pill needs to enlarge": a knob drag that caught an axis grows that pill too
  const PULLED = (): Axis | null => !g || g.swapped ? null
    : (g.kind === 'puck' || g.kind === 'vpill') && g.vi >= 100 && g.vi < 100 + PILLS.length ? PILLS[g.vi - 100].axis
    : g.kind === 'puck' && g.axis ? g.axis
    // owner 2026-11-25 "make triangles go larger when middle knob is moved too": Dial 7 style, a knob push that is not locked to one axis
    // grows the triangle it is pushed toward
    : TRI && g.kind === 'puck' && Math.hypot(mx, my) > 3 ? towardTri() : null;
  const towardTri = (): Axis => {
    let best: Axis = 'y', bd = -Infinity;
    for (const a of ['x', 'y', 'z'] as Axis[]) { const p = pillPos[a], d = (p.x - CX) * mx + (p.y - CY) * my; if (d > bd) { bd = d; best = a; } }
    return best;
  };
  // where each pill is now (svg units). Shape tool: fixed left, top, right. View tool: they swing with the view, like Dial 5.
  const pillPos: Record<Axis, { x: number; y: number }> = { x: { x: CX - 66, y: CY }, y: { x: CX, y: CY - 66 }, z: { x: CX + 66, y: CY } };
  const pillDir: Record<Axis, { x: number; y: number }> = { x: { x: -1, y: 0 }, y: { x: 0, y: -1 }, z: { x: 1, y: 0 } };
  let pillSig = '';
  let turnStep = 0;                               // Shape ring: 0 = free (soft stops every 15), else it turns in steps of this many degrees
  let lastJump = '';                              // the straight view the dial last asked for (a second tap on a pill gives the other side)
  let Rcur = faceR(face), Ra0 = Rcur, Ra1 = Rcur, Rt0 = -1e9, lastR = -1;
  let mx = 0, my = 0, mvx = 0, mvy = 0;           // puck / pad offset (units) and its speed
  let ty = 0, tv = 0, sliderDown = false;         // thumb offset and speed
  let coast: { vx: number; vy: number } | null = null;   // the roll sphere keeps turning after a flick
  let phiR = 28, tiltR = 20;                      // highlight slide of the roll sphere
  // the brush fan round the dot, and the rim tabs (top ball, left key, hold the ring)
  let fan: { type: 'brush'; t0: number; closing: boolean; c0: number } | null = null, fanHover = -1, fanTimer = 0;
  let rim: { kind: RimKind; items: RimItem[]; t0: number; closing: boolean; c0: number } | null = null, rimHover = -1, rimTimer = 0;
  let popT0 = -1;
  let homeT0 = -1;
  let lockAxis: Axis | null = null, lockNx = 0, lockNy = 0;
  let shrunk = false, shT0 = -1e9;
  let infoTimer = 0, dimTimer = 0;
  let infoKind: InfoKind = null;                  // which number is showing (Full: a tap on it opens the ruler)
  let lockedTab: Axis | null = null;              // Full, shape face: the chosen letter
  let ringTurning = false, ringAng = 0, lastTurn = 0;
  const tabPos: Record<Axis, { x: number; y: number }> = { x: { x: 0, y: 0 }, y: { x: 0, y: 0 }, z: { x: 0, y: 0 } };
  const used: { hue: number; light: number; css: string }[] = [];   // colours used, newest first (Full)
  let dirty = false;
  let lastTap: { t: number; x: number; y: number } | null = null;
  let lastWhich = '';
  let raf = 0, lastNow = 0;

  // ---- info (big number, small text, gauge)
  function gaugeFrac(f: number) {
    const len = 2 * Math.PI * 80 * 270 / 360;
    setA(E.gauge, { 'stroke-dasharray': `${(len * clamp(f)).toFixed(1)} 999` });
  }
  function showNum(txt: string, unit: string, frac: number, kind: InfoKind = null) {   // frac < 0 = no gauge
    clearTimeout(infoTimer);
    infoKind = kind;
    E.numT.textContent = txt; E.numU.textContent = unit;
    E.num.classList.add('on');
    if (frac >= 0) { gaugeFrac(frac); E.gauge.classList.add('on'); E.gaugeBg.classList.add('on'); }
    else { E.gauge.classList.remove('on'); E.gaugeBg.classList.remove('on'); }
    root.dataset.adj = '1'; root.dataset.dim = '1'; clearTimeout(dimTimer);
  }
  function showSmall(txt: string, kind: InfoKind = null) {
    clearTimeout(infoTimer);
    infoKind = kind;
    E.small.textContent = txt; E.small.classList.add('on');
  }
  function hideInfo() {
    clearTimeout(infoTimer);
    infoKind = null;
    E.num.classList.remove('on'); E.gauge.classList.remove('on'); E.gaugeBg.classList.remove('on'); E.small.classList.remove('on');
    root.dataset.adj = '0'; root.dataset.dim = '0'; clearTimeout(dimTimer);
  }
  function rememberColour() {
    const css = colourCss();
    if (used[0] && used[0].css === css) return;
    const i = used.findIndex(c => c.css === css); if (i >= 0) used.splice(i, 1);
    used.unshift({ hue, light, css }); if (used.length > 6) used.length = 6;
    kick();
  }
  function scheduleHide() {
    clearTimeout(infoTimer);
    clearTimeout(dimTimer); dimTimer = window.setTimeout(() => { root.dataset.dim = '0'; }, 300);
    // owner 2026-11-25 "When rotating, the number stays on too long": on the Gizmo dial the turn number goes 0.8 s after letting go (was 2.5 s)
    const keep = setId === 'full' && infoKind ? (infoKind === 'turn' && INNER ? 800 : 2500) : 600;
    infoTimer = window.setTimeout(() => { if (!rulerKind) hideInfo(); }, keep);
  }

  // ---- Full: the exact-number ruler (HTML, so the keys can be real 44 px+ buttons and the number can be typed)
  const rulerEl = root.querySelector('.dial-ruler') as HTMLElement;
  const rNum = rulerEl.querySelector('.rnum') as HTMLElement;
  const rIn = rulerEl.querySelector('.rin') as HTMLInputElement;
  const rTicks = rulerEl.querySelector('.rticks') as HTMLElement;
  const rView = rulerEl.querySelector('.rv') as HTMLElement;
  let rulerKind: InfoKind = null, rulerVal = 0, rulerOff = 0, rulerTimer = 0;
  let rg: { id: number; x0: number; lx: number; t0: number; moved: number; onNum: boolean } | null = null;
  const rulerStep = () => rulerKind === 'size' ? 5 : rulerKind === 'turn' ? 15 : 1;
  const rulerRate = () => rulerKind === 'size' ? .5 : rulerKind === 'turn' ? .72 : .25;
  function rulerText() {
    const v = rulerVal;
    return rulerKind === 'size' ? v.toFixed(1) + '%' : rulerKind === 'turn' ? (v > 0 ? '+' : '') + v.toFixed(1) + '°' : v.toFixed(1) + ' px';
  }
  function armRuler() { clearTimeout(rulerTimer); rulerTimer = window.setTimeout(() => closeRuler(), 6000); }
  function openRuler(kind: InfoKind) {
    if (!kind) return;
    rulerKind = kind;
    rulerVal = kind === 'size' ? hooks.sizePercent() : kind === 'pen' ? bSize : lastTurn;
    rulerOff = 0; clearTimeout(infoTimer);
    rulerEl.classList.add('on'); rNum.textContent = rulerText(); rTicks.style.backgroundPositionX = '0px';
    closeInput(); armRuler(); kick();
  }
  function closeRuler() {
    if (!rulerKind) return;
    rulerKind = null; rg = null; clearTimeout(rulerTimer);
    rulerEl.classList.remove('on'); closeInput();
    scheduleHide(); kick();
  }
  function applyRuler(v: number) {
    if (!rulerKind) return;
    if (rulerKind === 'size') {
      const cur = hooks.sizePercent(), target = Math.max(1, v);
      if (cur > 0 && target !== cur) hooks.size(target / cur, lockedTab);
      rulerVal = hooks.sizePercent();
      showNum(String(Math.round(rulerVal)), '%', frac4(rulerVal / 100), 'size');
    } else if (rulerKind === 'turn') {
      const delta = v - rulerVal;
      if (delta !== 0) { if (turnSrc === 'iring' && INNER) hooks.turnView?.(delta); else if (PICK && ringPick && turnSrc === 'ring') hooks.turn(delta * ringSign, ringPick); else hooks.turn(delta, lockedTab); }
      rulerVal = v; lastTurn = v;
      showNum((v > 0 ? '+' : '') + Math.round(v) + '°', '', -1, 'turn');
    } else {
      bSize = clamp(v, 1, 130); rulerVal = bSize; emitBrush();
      showSmall(Math.round(bSize) + ' px', 'pen');
    }
    rNum.textContent = rulerText();
    kick();
  }
  function openInput() {
    rIn.value = rulerVal.toFixed(1); rIn.style.display = 'block'; rNum.style.visibility = 'hidden';
    rIn.focus(); rIn.select();
  }
  function closeInput() {
    if (rIn.style.display === 'block') { rIn.style.display = 'none'; rIn.blur(); }
    rNum.style.visibility = '';
  }
  rulerEl.addEventListener('click', e => {
    const b = (e.target as Element).closest('.rk') as HTMLElement | null;
    if (!b || !rulerKind) return;
    armRuler(); hooks.feel('click');
    applyRuler(rulerVal + (b.dataset.k === 'plus' ? 1 : -1) * rulerStep());
  });
  rulerEl.addEventListener('pointerdown', e => {
    e.stopPropagation();
    if (!rulerKind) return;
    armRuler();
    const t = e.target as Element;
    if (t.closest('.rk') || t.closest('.rin')) return;
    e.preventDefault();
    rg = { id: e.pointerId, x0: e.clientX, lx: e.clientX, t0: performance.now(), moved: 0, onNum: !!t.closest('.rnum') };
    try { rView.setPointerCapture(e.pointerId); } catch (err) { /* window listeners still work */ }
  });
  function onRMove(e: PointerEvent) {
    if (!rg || e.pointerId !== rg.id || !rulerKind) return;
    const dx = e.clientX - rg.lx; rg.lx = e.clientX;
    rg.moved = Math.max(rg.moved, Math.abs(e.clientX - rg.x0));
    armRuler();
    if (rg.moved < TAP_PX) return;
    rulerOff += dx; rTicks.style.backgroundPositionX = rulerOff + 'px';
    applyRuler(rulerVal - dx * rulerRate());   // the ticks follow the finger, so the number runs the other way
  }
  function onRUp(e: PointerEvent) {
    if (!rg || e.pointerId !== rg.id) return;
    const r = rg; rg = null;
    try { rView.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (e.type !== 'pointercancel' && r.moved < TAP_PX && performance.now() - r.t0 < TAP_MS && r.onNum) openInput();
  }
  rIn.addEventListener('keydown', e => {
    e.stopPropagation(); armRuler();
    if (e.key === 'Enter') {
      const v = parseFloat(rIn.value.replace(',', '.'));
      closeInput();
      if (isFinite(v)) applyRuler(v);
    } else if (e.key === 'Escape') closeInput();
  });
  rIn.addEventListener('blur', () => { if (rIn.style.display === 'block') closeInput(); });
  function placeRuler() {
    const { W, H } = hostSize(), rw = 260, rh = 60;
    const left = clamp(cx - rw / 2, 8, W - 8 - rw), top = Math.min(cy + (Rcur + 6) * s, H - 8 - rh);
    rulerEl.style.left = (left - (cx - CX * s)).toFixed(1) + 'px';
    rulerEl.style.top = (top - (cy - CY * s)).toFixed(1) + 'px';
  }
  const frac4 = (ratio: number) => 0.5 + Math.log(Math.max(1e-6, ratio)) / (2 * Math.log(4));

  // ---- rim tabs (owner 2026-11-24, like Dial 6): the top ball = jump (views, or poses on the Shape tool), the left key = tools,
  //      hold the ring = turn step. Tap a tab, or hold the key, nudge toward a tab and let go.
  function note(txt: string) { showSmall(txt, null); infoTimer = window.setTimeout(() => { if (!rulerKind) hideInfo(); }, 1200); }
  function jumpTo(name: ViewName, label: string) { hooks.view(name); lastJump = name; note(label); }
  function rimItems(kind: RimKind): RimItem[] {
    if (kind === 'set') {
      const sizes: [DialScale, string][] = [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']];
      return [
        ...sizes.map(([id, label]) => ({ label, icon: FL ? FAN_ICON[id] : undefined, on: scaleNow === id, pick: () => { scaleNow = id; hooks.setScale?.(id); note(label); } })),
        ...(['light', 'dark'] as const).map(l => ({ label: l === 'light' ? 'Light' : 'Dark', icon: FL ? FAN_ICON[l] : undefined, on: look === l, pick: () => { look = l; root.dataset.look = l; hooks.lookChanged?.(l); note(l === 'light' ? 'Light' : 'Dark'); kick(); } })),
        ...(hooks.dialChoices && hooks.pickDial ? [{ label: 'Dial', icon: FL ? FAN_ICON.dials : undefined, on: false, pick: () => openRim('dials') }] : []),
      ];
    }
    if (kind === 'dials') return (hooks.dialChoices?.() ?? []).map(d => ({ label: d.label, on: d.on, pick: () => { note(d.label); hooks.pickDial?.(d.id); } }));
    if (kind === 'tool') return TOOLS.map(f => ({ label: FACE_NAME[f], icon: FL && !toolArt(f) ? FAN_ICON[f] : undefined, art: FL ? toolArt(f) : undefined, acFace: f, on: f === face, pick: () => setFace(f) }));
    // owner 2026-11-25 "for colors, we have Lit and Shaded colors" + "start Draw V6": the long key on the Colour tool gives
    // Z Draw V6's own paint finishes (Colour tab: Flat / Shaded; Lit finishes under Shaded = the Studio material family,
    // names as Draw V6's Material grid shows them).
    if (kind === 'recent') return FINISHES.map(f => ({ label: f.label, on: finish === f.id, pick: () => { finish = f.id; emitBrush(); note(f.label); } }));
    if (kind === 'brush') return BRUSHES.map(b => ({ label: b.label, icon: BRUSH_ICON[b.id], on: b.id === bKind, pick: () => { bKind = b.id; emitBrush(); note(b.label); } }));
    if (kind === 'step') return STEPS.map(v => ({ label: v ? v + '°' : 'Free', art: FL ? stepArt(v) : undefined, on: turnStep === v, pick: () => { turnStep = v; note(v ? 'Step ' + v + '°' : 'Free turn'); } }));
    if (face === 'shape' && hooks.quickSet) return POSES.map(p => ({ label: p.label, icon: FL && p.id === 'reset' ? FAN_ICON.reset : undefined, art: FL ? poseArt(p.id) : undefined, on: false, pick: () => { hooks.quickSet!(p.id); note(p.label); } }));
    return VIEWS.map(v => ({ label: v.label, art: FL ? viewArt(v.id) : undefined, on: v.id === 'ortho' && orthoOn, pick: () => {
      if (v.id === 'ortho') { orthoOn = !orthoOn; hooks.ortho(orthoOn); note(orthoOn ? 'Ortho on' : 'Ortho off'); } else jumpTo(v.id, v.label);
    } }));
  }
  // what the long key / top ball opens on each tool
  function qvKind(): RimKind { return face === 'brush' ? 'brush' : face === 'colour' ? 'recent' : 'jump'; }
  function openRim(kind: RimKind) {
    closeFanNow();
    rim = { kind, items: rimItems(kind).slice(0, RIM_MAX), t0: performance.now(), closing: false, c0: 0 }; rimHover = -1;
    rim.items.forEach((it, i) => { E['rtt' + i].textContent = it.icon || it.art ? '' : it.label; E['rta' + i].innerHTML = it.art || ''; const ic = E['rti' + i]; if (it.icon) { ic.setAttribute('d', it.icon); ic.style.display = ''; } else ic.style.display = 'none'; });
    for (let i = rim.items.length; i < RIM_MAX; i++) E['rti' + i].style.display = 'none';
    armRim(); kick();
  }
  function armRim() { clearTimeout(rimTimer); rimTimer = window.setTimeout(() => closeRim(), 4000); }
  function closeRim() {
    clearTimeout(rimTimer);
    if (pinned || !rim || rim.closing) return;
    if (rm()) { rim = null; rimHover = -1; kick(); return; }
    rim.closing = true; rim.c0 = performance.now(); kick();
  }
  function closeRimNow() { clearTimeout(rimTimer); rim = null; rimHover = -1; }
  function pickRim(i: number) {
    if (!rim || i < 0 || i >= rim.items.length) return;
    const it = rim.items[i];
    closeRim(); hooks.feel('snap'); it.pick(); kick();
  }
  // which tab an angle falls on (degrees, 0 = right, -90 = up); slack lets a nudge just past the end tabs still count
  function rimIndexAng(deg: number, slack: number): number {
    if (!rim || rim.closing) return -1;
    const n = rim.items.length, a0 = -90 - n * RIM_SPAN / 2;
    const w = ((deg - a0 + 180) % 360 + 360) % 360 - 180;   // degrees past the start of the first tab, -180 to 180
    if (w < -slack || w > n * RIM_SPAN + slack) return -1;
    return Math.max(0, Math.min(n - 1, Math.floor(w / RIM_SPAN)));
  }
  function rimIndexU(ux: number, uy: number): number {
    const d = Math.hypot(ux - CX, uy - CY);
    if (d < Rcur + 1 || d > Rcur + RIM_OUT + 8) return -1;
    return rimIndexAng(Math.atan2(uy - CY, ux - CX) * 180 / Math.PI, 0);
  }
  // the tab under the finger; while the key is still held, the way the finger nudged also picks one (no need to reach the tab)
  function rimIndexAt(clientX: number, clientY: number, gg: Gesture | null): number {
    const rect = svg.getBoundingClientRect();
    const i = rimIndexU((clientX - rect.left) / s, (clientY - rect.top) / s);
    if (i >= 0 || !gg || !gg.rim || gg.moved <= 14) return i;
    return rimIndexAng(Math.atan2(clientY - gg.y0, clientX - gg.x0) * 180 / Math.PI, 10);
  }
  // ---- the brush fan (hold the brush dot = five brushes)
  const fanCount = () => 5;
  function fanPos(type: 'brush', i: number): [number, number] {
    void type;
    return P(BRUSH_R, BRUSHES[i].ang);
  }
  function fanIndexAt(clientX: number, clientY: number): number {
    const rect = svg.getBoundingClientRect();
    return fanIndexU((clientX - rect.left) / s, (clientY - rect.top) / s);
  }
  function fanIndexU(ux: number, uy: number): number {
    if (!fan || fan.closing) return -1;
    let best = -1, bd = Math.max(26, 24 / s);
    for (let i = 0; i < fanCount(); i++) { const [x, y] = fanPos(fan.type, i), d = Math.hypot(ux - x, uy - y); if (d < bd) { bd = d; best = i; } }
    return best;
  }
  function openFan(type: 'brush') {
    closeRimNow(); clearTimeout(fanTimer);
    fan = { type, t0: performance.now(), closing: false, c0: 0 }; fanHover = -1;
    fanTimer = window.setTimeout(() => closeFan(), 4000);
    kick();
  }
  function closeFan() {
    clearTimeout(fanTimer);
    if (pinned || !fan || fan.closing) return;
    if (rm()) { fan = null; fanHover = -1; kick(); return; }
    fan.closing = true; fan.c0 = performance.now(); kick();
  }
  function closeFanNow() { clearTimeout(fanTimer); fan = null; fanHover = -1; }
  function pickFan(i: number) {
    if (!fan || i < 0) return;
    closeFan();
    bKind = BRUSHES[i].id; hooks.feel('snap'); emitBrush();
    note(BRUSHES[i].label);
    kick();
  }
  // a tap on the left key swaps Shape and View (the two used most); the other tools are in its hold menu
  // tap the tool key: View <-> Shape on the full dial; a two-tool dial swaps its own two
  function nextTool() { if (TOOLS.length === 2) setFace(TOOLS[0] === face ? TOOLS[1] : TOOLS[0]); else setFace(face === 'shape' ? 'view' : 'shape'); }
  // View tool: a tap on a pill looks from that side; a second tap gives the other side
  function jumpAxis(a: Axis) {
    if (a === 'y') jumpTo('top', 'Top');
    else if (a === 'x') { if (lastJump === 'right') jumpTo('left', 'Left'); else jumpTo('right', 'Right'); }
    else if (lastJump === 'front') jumpTo('back', 'Back'); else jumpTo('front', 'Front');
    hooks.feel('snap');
  }

  // ---- hit testing (svg units, origin = top left of the svg box)
  function hitTest(u: { x: number; y: number }): { kind: GKind; vi?: number } | null {
    const dx = u.x - CX, dy = u.y - CY, dist = Math.hypot(dx, dy), R = Rcur;
    if (shrunk) return Math.hypot(u.x - (CX + pox), u.y - (CY + poy)) <= 24 / s ? { kind: 'pebble' } : null;
    if (rim && !rim.closing) { const i = rimIndexU(u.x, u.y); return i >= 0 ? { kind: 'rim', vi: i } : null; }   // while tabs are open, nothing else takes a touch
    if (fan && !fan.closing) { const i = fanIndexU(u.x, u.y); return i >= 0 ? { kind: 'fan', vi: i } : null; }
    if (!rulerKind && Math.abs(u.x - CX) <= 45 && Math.abs(u.y - (CY + 19 + R)) <= 20) return { kind: 'grip' };
    const kp = keyPos(R, low), dQ = segDist(u, kp.jumpA, kp.jumpB), dE = Math.hypot(u.x - kp.tool.x, u.y - kp.tool.y);
    // the key touch areas stop at the turn ring's outer edge, so the ring turns there too ('side': only the left key, as before)
    const onRing = setId === 'full' && dialFace() && dist <= R - 16;
    const onEar = !onRing && dE <= Math.max(24, 22 / s);
    const keyLive = dialFace() || (low && (face === 'brush' || face === 'colour'));   // owner 2026-11-25 "for all of them": on Brush the long key opens the brushes
    const onQv = keyLive && !(low && onRing) && dQ <= Math.max(22, 22 / s) && !(low && onEar && dE < dQ);   // 'low': the two keys share an ear, the nearer one wins
    if (setId === 'full' && dialFace()) {
      // the three pills round the middle (the letter keys on the ring are off). Shape: drag = move that way. View: tap = look from that side.
      if (!fan && !shrunk && dist > 37) for (let i = 0; i < PILLS.length; i++) {   // owner 2026-11-24: the pills were blocking the knob; a touch on the knob is the knob
        const q = PILLS[i], pp = pillPos[q.axis];
        if (face === 'view') { if (Math.hypot(u.x - pp.x, u.y - pp.y) <= 21) return { kind: 'vpill', vi: 100 + i }; }
        else if (TRI ? Math.hypot(u.x - pp.x, u.y - pp.y) <= 23 * TRI_SIZE : Math.abs(u.x - pp.x) <= q.w / 2 + 7 && Math.abs(u.y - pp.y) <= q.h / 2 + 7) return { kind: 'puck', vi: 100 + i };
      }
    }
    if (onQv) return { kind: 'qv' };
    if (onEar) return { kind: 'ear' };
    if (Math.abs(u.x - (CX + R - 2)) <= 30 && Math.abs(dy) <= 55 && dist > (face === 'colour' ? 106 * CK : 66)) return { kind: 'slider' };
    const full = setId === 'full';
    if (face === 'colour') {
      if (full && !PAINT_DIAL) {
        const rr = Math.max(14, 24 / s);
        for (let i = 0; i < 3; i++) { const [x, y] = P(68 * CK, REC_ANG[i]); if (Math.hypot(u.x - x, u.y - y) <= rr * CK) return { kind: 'used', vi: i }; }
      }
      return dist >= 50 * CK && dist <= 112 * CK ? { kind: 'hue' } : null;
    }
    // the X Y Z letter keys on the ring are not shown, so they take no touch (owner 2026-11-24: they silently locked the knob)
    if (INNER && face === 'shape' && dist >= 50 && dist <= 80) return { kind: 'iring' };
    if (full && dialFace() && dist >= 86 && dist <= 116) return { kind: 'ring' };
    if (dist <= 64) {
      if (face === 'view') return { kind: 'orbit' };
      if (face === 'shape') return { kind: alt.shape ? 'roll' : 'puck' };
      return { kind: bKind === 'push' ? 'push' : 'dot' };
    }
    return null;
  }

  // ---- pointer handling
  function onDown(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if (g) return;
    const now = performance.now();
    const rect = svg.getBoundingClientRect();
    if (rect.width > 0) s = rect.width / VBW;
    const u = { x: (e.clientX - rect.left) / s, y: (e.clientY - rect.top) / s };
    coast = null;
    const h = hitTest(u);
    if (rim && !rim.closing) { if (!h) { closeRim(); return; } armRim(); }   // a touch anywhere but on a tab closes the tabs
    if (!h) { if (fan && !fan.closing) closeFan(); return; }
    const k = h.kind;
    const ng: Gesture = {
      id: e.pointerId, kind: k, target: e.target as Element,
      x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, t0: now, lt: now,
      moved: 0, swapped: false, special: false,
      // owner 2026-11-25 (picture of the free-turn ball) "remove long press sphere": on the Gizmo dial holding the middle does nothing;
      // holding either ring opens the turn steps (Free / 15 / 45 / 90, owner "option for precise adj, sets, Free, and increments like 45 90")
      holdArmed: (k === 'puck' && !INNER) || k === 'roll' || (k === 'iring' && face === 'shape') || k === 'dot' || k === 'push' || (k === 'ear' && !CUT_TOOL) || k === 'qv' || (k === 'ring' && face === 'shape') || (k === 'grip' && !!hooks.setScale && !CUT_SET),
      vx: 0, vy: 0, acc: 0, decided: false, axis: null, nx: 0, ny: 0, pushing: false, pdx: 0, pdy: 0,
      dragging: false, gx: cx, gy: cy, vi: h.vi === undefined ? -2 : h.vi,
      prev: 0, raw: 0, cnt: 0, stop: 0,
      numKind: setId === 'full' && (k === 'puck' || k === 'dot') ? infoKind : null,
      fan: false, rim: false,
    };
    if (k === 'pebble') { ng.gx = rect.left + (CX + pox) * s; ng.gy = rect.top + (CY + poy) * s; }   // dragged from where it sits
    g = ng;
    try { ng.target.setPointerCapture(e.pointerId); } catch (err) { /* not capturable: window listeners still work */ }
    hooks.feel('click');
    mvx = 0; mvy = 0;
    if (k === 'rim') { rimHover = ng.vi; }
    else if (k === 'hue') { setHueFrom(e.clientX, e.clientY); }
    else if (k === 'used') {
      const c = used[ng.vi];
      if (c) { hue = c.hue; light = c.light; emitBrush(); }
    }
    else if (k === 'ring' || k === 'iring') {
      ng.prev = ringAngle(e.clientX, e.clientY); if (k === 'ring') ringTurning = true; else { iringTurning = true; coast = null; } turnSrc = k; ringAng = 0;
      if (PICK && k === 'ring' && face === 'shape') { ringPick = ringPartOf(PARTS, ng.prev); ringSign = hooks.axisOnScreen(ringPick).depth < 0 ? -1 : 1; }
      showNum('+0°', PICK && k === 'ring' && face === 'shape' && ringPick ? (ringPick === 'y' ? 'spin Y' : 'turn ' + ringPick.toUpperCase()) : '', -1, 'turn');
    }
    else if (k === 'puck' && ng.vi >= 100) {
      const a = (['x', 'y', 'z'] as Axis[])[ng.vi - 100], v = hooks.axisOnScreen(a), len = Math.hypot(v.x, v.y);
      ng.decided = true; ng.axis = a; ng.nx = len > .05 ? v.x / len : 1; ng.ny = len > .05 ? v.y / len : 0;
    }
    else if (k === 'puck' && lockedTab) {
      const v = hooks.axisOnScreen(lockedTab), len = Math.hypot(v.x, v.y);
      ng.decided = true; ng.axis = lockedTab; ng.nx = len > .05 ? v.x / len : 1; ng.ny = len > .05 ? v.y / len : 0;
    }
    else if (k === 'slider') {
      sliderDown = true; tv = 0;
      if (face === 'shape') { const p = Math.round(hooks.sizePercent()); showNum(String(p), '%', frac4(p / 100), 'size'); }
      else if (face === 'brush') showSmall(Math.round(bSize) + ' px', 'pen');
      else if (face === 'view') showSmall('Zoom', null);
    }
    kick();
  }

  function ringAngle(x: number, y: number) {
    const r = svg.getBoundingClientRect();
    return Math.atan2((y - r.top) / s - CY, (x - r.left) / s - CX) * 180 / Math.PI;
  }
  // turn with soft stops: the raw angle counts, but within 4 degrees of a multiple of 15 it sticks to that multiple
  function ringMove(gg: Gesture, x: number, y: number) {
    const a = ringAngle(x, y);
    let d = a - gg.prev; if (d > 180) d -= 360; if (d < -180) d += 360;
    gg.prev = a; gg.raw += d;
    // Shape tool with a turn step chosen (hold the ring): it turns only in whole steps
    const st = face === 'shape' ? turnStep : 0, q = st || 15;
    const m = Math.round(gg.raw / q) * q, stuck = st > 0 || Math.abs(gg.raw - m) < 4, cnt = stuck ? m : gg.raw;
    const delta = cnt - gg.cnt; gg.cnt = cnt; ringAng = cnt;
    if (stuck) { if (gg.stop !== m) { gg.stop = m; hooks.feel('tick'); } } else gg.stop = null;
    if (delta !== 0) { if (gg.kind === 'iring') hooks.turnView?.(delta); else if (face === 'view') { hooks.spin?.(-delta); lastJump = ''; } else if (PICK && ringPick) hooks.turn(delta * ringSign, ringPick); else hooks.turn(delta, lockedTab); }
    lastTurn = cnt; showNum((cnt > 0 ? '+' : '') + Math.round(cnt) + '°', '', -1, 'turn');
  }

  function setHueFrom(clientX: number, clientY: number) {
    const rect = svg.getBoundingClientRect();
    const dx = (clientX - rect.left) / s - CX, dy = (clientY - rect.top) / s - CY;
    hue = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360;
    emitBrush(); kick();
  }

  function trackSpeed(gg: Gesture, dx: number, dy: number, dtm: number) {
    gg.vx = .4 * gg.vx + .6 * dx * 16.7 / dtm;
    gg.vy = .4 * gg.vy + .6 * dy * 16.7 / dtm;
  }

  function onMove(e: PointerEvent) {
    const gg = g;
    if (!gg || e.pointerId !== gg.id) return;
    const now = performance.now();
    const dx = e.clientX - gg.lx, dy = e.clientY - gg.ly;
    gg.lx = e.clientX; gg.ly = e.clientY;
    const tx = e.clientX - gg.x0, tyy = e.clientY - gg.y0;
    gg.moved = Math.max(gg.moved, Math.hypot(tx, tyy));
    if (gg.holdArmed && gg.moved > 8 * s) gg.holdArmed = false;
    if (gg.rim || gg.kind === 'rim') {   // rim tabs: light the tab under the finger, or the one the finger nudged toward
      const hv = rimIndexAt(e.clientX, e.clientY, gg);
      if (hv !== rimHover) { rimHover = hv; if (hv >= 0) hooks.feel('tick'); kick(); }   // a buzz as the finger reaches each tab
      return;
    }
    if (gg.fan || gg.kind === 'fan') {   // sliding over a fan: light the button under the finger
      const hv = fanIndexAt(e.clientX, e.clientY);
      if (hv !== fanHover) { fanHover = hv; kick(); }
      return;
    }
    if (gg.swapped) return;
    const dtm = Math.max(4, now - gg.lt); gg.lt = now;
    switch (gg.kind) {
      case 'roll':
        hooks.roll(dx, dy); trackSpeed(gg, dx, dy, dtm); phiR += dx * .9; tiltR += dy * .9; break;
      case 'puck': puckMove(gg, dx, dy, tx, tyy); break;
      case 'orbit': {   // View tool: the knob turns the camera, and leans after the finger like the Shape knob
        hooks.orbit?.(dx, dy); lastJump = '';
        const m = Math.hypot(tx, tyy) / s, k = m > 0 ? rubber(m, PUCK_MAX) / m : 0;
        mx = tx / s * k; my = tyy / s * k;
        break;
      }
      case 'vpill':     // View tool: drag a pill = turn that way only (green sideways, red up and down, blue both)
        if (gg.moved >= TAP_PX) { const a = PILLS[gg.vi - 100].axis; hooks.orbit?.(a === 'x' ? 0 : dx, a === 'y' ? 0 : dy); lastJump = ''; }
        break;
      case 'dot':
        if (dy !== 0) { bOp = clamp(bOp + .0063 * -dy, .05, 1); showSmall(Math.round(bOp * 100) + ' %', null); emitBrush(); }
        break;
      case 'hue': setHueFrom(e.clientX, e.clientY); break;
      case 'ring': ringMove(gg, e.clientX, e.clientY); break;
      case 'iring': ringMove(gg, e.clientX, e.clientY); break;
      case 'slider': sliderMove(gg, dy, e.clientY); break;
      case 'grip':
        if (!gg.dragging && gg.moved >= TAP_PX) gg.dragging = true;
        if (gg.dragging) { cx = gg.gx + tx; cy = gg.gy + tyy; anchored = false; layout(); }
        break;
      case 'pebble':
        if (!gg.dragging && gg.moved >= TAP_PX) gg.dragging = true;
        if (gg.dragging) {
          const at = pebbleAt(gg.gx + tx, gg.gy + tyy);
          peb = { fx: at.x / window.innerWidth, fy: at.y / window.innerHeight }; layout();
        }
        break;
      default: break;
    }
    kick();
  }

  function puckMove(gg: Gesture, dx: number, dy: number, tx: number, tyy: number) {
    const total = Math.hypot(tx, tyy);
    // owner 2026-11-27 ("when turning center knob there locks"): with knobFree the knob never catches an axis, it always moves freely
    // (the triangles / pills give the one-axis moves)
    if (!gg.decided && opts.knobFree) gg.decided = true;
    if (!gg.decided && total >= 10) {
      gg.decided = true;
      let best = 10, bestAxis: Axis | null = null, bnx = 0, bny = 0;
      for (const a of ['x', 'y', 'z'] as Axis[]) {
        const v = hooks.axisOnScreen(a), len = Math.hypot(v.x, v.y);
        if (Math.abs(v.depth) > .85 || len < .05) continue;
        const nx = v.x / len, ny = v.y / len;
        const ang = Math.acos(Math.min(1, Math.abs(tx * nx + tyy * ny) / total)) * 180 / Math.PI;
        if (ang < best) { best = ang; bestAxis = a; bnx = nx; bny = ny; }
      }
      if (bestAxis) { gg.axis = bestAxis; gg.nx = bnx; gg.ny = bny; lockAxis = bestAxis; lockNx = bnx; lockNy = bny; hooks.feel('tick'); }
    }
    if (gg.axis) {
      hooks.moveAxis(gg.axis, dx * gg.nx + dy * gg.ny);
      const proj = (tx * gg.nx + tyy * gg.ny) / s, d = rubber(Math.abs(proj), PUCK_MAX) * Math.sign(proj);
      mx = d * gg.nx; my = d * gg.ny;
      gg.pdx = Math.sign(proj) * gg.nx; gg.pdy = Math.sign(proj) * gg.ny;
    } else {
      hooks.moveFree(dx, dy);
      const m = total / s, k = m > 0 ? rubber(m, PUCK_MAX) / m : 0;
      mx = tx / s * k; my = tyy / s * k;
      gg.pdx = total > 0 ? tx / total : 0; gg.pdy = total > 0 ? tyy / total : 0;
    }
    gg.pushing = Math.hypot(mx, my) >= .9 * PUCK_MAX;
  }

  function sliderMove(gg: Gesture, dy: number, clientY: number) {
    const dyUp = -dy, totalUp = gg.y0 - clientY;
    ty = -clamp(totalUp / s, -THUMB_MAX, THUMB_MAX);
    // owner 2026-11-23 on the phone: the slider was too fast; speeds halved
    if (face === 'shape') {
      hooks.size(Math.exp(.003 * dyUp), lockedTab);
      const p = hooks.sizePercent(); showNum(String(Math.round(p)), '%', frac4(p / 100), 'size');
    } else if (face === 'view') {
      hooks.zoom?.(Math.exp(-.004 * dyUp));   // up = closer
    } else if (face === 'brush') {
      bSize = clamp(bSize + .27 * dyUp, 1, 130); showSmall(Math.round(bSize) + ' px', 'pen'); emitBrush();
    } else {
      light = clamp(light + .2 * dyUp, 8, 92); emitBrush();
    }
  }

  // the finger stayed still long enough: Shape puck <-> roll sphere, or open a fan (left ear = tools, brush dot = brushes)
  function doHold(gg: Gesture, now: number) {
    gg.holdArmed = false;
    // rim tabs: top ball = jump, left key = tools, ring = turn step, brush dot = brushes
    // (owner 2026-11-24 "brush menu is terrible": the round bubbles round the dot are now tabs on the rim like the other menus)
    if (gg.kind === 'qv' || gg.kind === 'ear' || gg.kind === 'ring' || gg.kind === 'iring' || gg.kind === 'dot' || gg.kind === 'push') {
      gg.swapped = true; gg.rim = true;
      mx = 0; my = 0; mvx = 0; mvy = 0; coast = null; lockAxis = null;
      if (gg.kind === 'ring' || gg.kind === 'iring' || gg.kind === 'dot' || gg.kind === 'push') { ringTurning = false; iringTurning = false; hideInfo(); }
      openRim(gg.kind === 'qv' ? qvKind() : gg.kind === 'ear' ? 'tool' : gg.kind === 'ring' || gg.kind === 'iring' ? 'step' : 'brush'); hooks.feel('swap');
      clearTimeout(rimTimer);   // stays open while the finger is down
      return;
    }
    if (gg.kind === 'grip') {   // hold the three dots: size and look
      gg.swapped = true; gg.rim = true; openRim('set'); hooks.feel('swap'); clearTimeout(rimTimer);
      return;
    }
    if ((gg.kind as string) === 'dot' || (gg.kind as string) === 'push') {   // Draw V6 copy: cast only, for the app's type check
      gg.swapped = true; gg.fan = true;
      mx = 0; my = 0; mvx = 0; mvy = 0; coast = null; lockAxis = null;
      openFan('brush');
      hooks.feel('swap');
      return;
    }
    if (face !== 'shape' || INNER) return;
    alt.shape = !alt.shape;
    gg.swapped = true;
    mx = 0; my = 0; mvx = 0; mvy = 0; coast = null; lockAxis = null;
    popT0 = now;
    hooks.feel('swap');
  }

  function onUp(e: PointerEvent) {
    const gg = g;
    if (!gg || e.pointerId !== gg.id) return;
    g = null;
    try { gg.target.releasePointerCapture(e.pointerId); } catch (err) { /* already gone */ }
    endGesture(gg, e.type === 'pointercancel', e.clientX, e.clientY);
    kick();
  }

  function endGesture(gg: Gesture, cancelled: boolean, ex: number, ey: number) {
    const now = performance.now();
    lockAxis = null;
    if (gg.swapped) {
      if (gg.rim) {   // let go on (or nudged toward) a tab = that one; let go where it began = the tabs wait for a tap; elsewhere = close
        const i = rimIndexAt(ex, ey, gg);
        rimHover = -1;
        if (!cancelled && gg.moved > 10 && i >= 0) pickRim(i);
        else if (cancelled || gg.moved > 10) closeRim();
        else armRim();
        hooks.feel('pop'); return;
      }
      if (gg.fan) {   // released over a button = that one; released where it began = the fan waits for a tap; elsewhere = close
        const i = fanIndexAt(ex, ey);
        if (!cancelled && gg.moved > 10 && i >= 0) pickFan(i);
        else if (cancelled || gg.moved > 10) closeFan();
        else { clearTimeout(fanTimer); fanTimer = window.setTimeout(() => closeFan(), 4000); }
        fanHover = -1;
      }
      hooks.feel('pop'); return;
    }
    const isTap = !cancelled && gg.moved < TAP_PX && now - gg.t0 < TAP_MS;
    if (isTap && gg.numKind) { openRuler(gg.numKind); hooks.feel('pop'); return; }   // Full: tap on the number
    switch (gg.kind) {
      case 'ring': ringTurning = false; scheduleHide(); break;
      case 'iring': iringTurning = false; scheduleHide(); break;
      case 'tab': {
        const a = (['x', 'y', 'z'] as Axis[])[gg.vi];
        if (isTap && a) lockedTab = lockedTab === a ? null : a;
        break;
      }
      case 'roll':
        if (!rm() && now - gg.lt <= 100 && Math.hypot(gg.vx, gg.vy) > .4) {
          const sp = Math.hypot(gg.vx, gg.vy), cap = sp > 30 ? 30 / sp : 1;   // a very fast flick cannot spin wildly
          coast = { vx: gg.vx * cap, vy: gg.vy * cap };
        }
        break;
      case 'qv': if (isTap) openRim(qvKind()); break;
      case 'ear': if (isTap) nextTool(); break;
      case 'rim': {
        const i = rimIndexAt(ex, ey, null);
        rimHover = -1;
        if (!cancelled && i >= 0) { pickRim(i); gg.special = true; } else closeRim();
        break;
      }
      case 'orbit':
        if (isTap) {   // double tap = the home view
          if (lastTap && now - lastTap.t <= DOUBLE_MS && Math.hypot(ex - lastTap.x, ey - lastTap.y) <= DOUBLE_PX) {
            lastTap = null; hooks.view('home'); lastJump = ''; hooks.feel('snap'); gg.special = true; homeT0 = now;
          } else lastTap = { t: now, x: ex, y: ey };
        } else lastTap = null;
        if (rm()) { mx = 0; my = 0; }
        break;
      case 'vpill':
        if (isTap) { jumpAxis(PILLS[gg.vi - 100].axis); gg.special = true; }
        break;
      case 'fan': {
        const i = fanIndexAt(ex, ey);
        if (!cancelled && i >= 0) pickFan(i); else closeFan();
        fanHover = -1;
        break;
      }
      case 'puck':
        if (isTap) {
          if (lastTap && now - lastTap.t <= DOUBLE_MS && Math.hypot(ex - lastTap.x, ey - lastTap.y) <= DOUBLE_PX) {
            lastTap = null; hooks.putBack(); hooks.feel('snap'); gg.special = true; homeT0 = now;
          } else lastTap = { t: now, x: ex, y: ey };
        } else lastTap = null;
        if (rm()) { mx = 0; my = 0; }
        break;
      case 'hue': rememberColour(); break;
      case 'slider':
        if (face === 'colour') rememberColour();
        sliderDown = false; tv = 0; if (rm()) ty = 0;
        scheduleHide();
        break;
      case 'dot': scheduleHide(); break;
      case 'grip':
        if (gg.dragging) savePos();
        else if (isTap) { shrunk = true; shT0 = now; closeRimNow(); closeFanNow(); closeRuler(); }
        break;
      case 'pebble':
        if (gg.dragging) savePebble();
        else if (isTap) { shrunk = false; shT0 = now; }
        break;
      default: break;
    }
    if (!gg.special) hooks.feel('pop');
  }

  function onOutside(e: PointerEvent) {
    if (rim && !rim.closing && !root.contains(e.target as Node)) closeRim();
    if (fan && !fan.closing && !root.contains(e.target as Node)) closeFan();
    if (rulerKind && !rulerEl.contains(e.target as Node)) closeRuler();
  }
  function onResize() { layout(); }

  // ---- the one animation loop: runs only while something moves
  function kick() {
    dirty = true;
    if (raf || !alive) return;
    lastNow = performance.now();
    raf = requestAnimationFrame(frame);
  }
  // Full, shape face: the X Y Z tabs follow where the axes point, so a light loop keeps running (it only moves the tabs)
  const tabsLive = () => setId === 'full' && dialFace() && !shrunk;
  function frame(now: number) {
    raf = 0;
    if (!alive) return;
    const dt = clamp(now - lastNow, 0, 50); lastNow = now;
    const moving = step(now, dt);
    if (moving || dirty) { dirty = false; render(now); } else if (tabsLive()) renderTabs();
    if (moving || tabsLive()) raf = requestAnimationFrame(frame);
  }
  let tabSig = '';
  // the three pills: sized (a pulled one grows round its own centre) and placed. On the View tool they swing with the view:
  // each points where its direction points on screen, slides in under the knob as it turns toward or away from you, and fades when it points away.
  function renderPills() {
    const swing = face === 'view';
    const dirs: Partial<Record<Axis, { x: number; y: number; away: boolean; len: number }>> = {};
    let sig: string = face;
    for (const q of PILLS) {
      sig += pillK[q.axis].toFixed(3);
      if (!swing) continue;
      const v = hooks.axisOnScreen(q.axis), len = v.len === undefined ? 1 : Math.min(1, v.len);
      if (len > .08) pillDir[q.axis] = { x: v.x, y: v.y };   // nearly end-on: keep the last direction, it would only flicker
      dirs[q.axis] = { x: pillDir[q.axis].x, y: pillDir[q.axis].y, away: v.depth > 1e-7, len };
      sig += pillDir[q.axis].x.toFixed(3) + pillDir[q.axis].y.toFixed(3) + (v.depth > 1e-7 ? 'a' : 't') + len.toFixed(2);
    }
    if (sig === pillSig) return;
    pillSig = sig;
    for (const q of PILLS) {
      const el = E['pill-' + q.axis], kk = 1 + (PILL_GROW - 1) * ease(pillK[q.axis]), d = dirs[q.axis];
      if (TRI) {   // Dial 7's triangle: turned to point its way, grown round its own middle when pulled
        const tg = E['tri-' + q.axis], k3 = TRI_SIZE * (1 + (TRI_GROW - 1) * ease(pillK[q.axis]));
        let ang = TRI_ANG[q.axis], push = 0;
        if (swing && d) { ang = Math.atan2(d.x, -d.y) * 180 / Math.PI; push = (1 - d.len) * 18; }   // nearly end-on: it slides in under the knob
        // owner 2026-11-25 "it overlaps the other triangles": a grown triangle also slides outward, just enough that its two inner
        // corners stay inside its own third of the dial (corner half width 24 * k3, 20 * k3 below its middle: 24 / tan 60 = 13.9),
        // and the pulled one is drawn on top
        const r = Math.max(TRI_MID, 34 * k3 + 2) - push, rad = ang * Math.PI / 180;
        if (pillK[q.axis] > .01 && tg.parentNode && tg.parentNode.lastChild !== tg) tg.parentNode.appendChild(tg);
        pillPos[q.axis] = { x: CX + Math.sin(rad) * r, y: CY - Math.cos(rad) * r };
        tg.setAttribute('transform', `translate(${CX} ${CY}) rotate(${ang.toFixed(1)}) translate(0 ${(-r).toFixed(2)}) scale(${k3.toFixed(3)}) translate(0 ${TRI_MID})`);
        tg.style.opacity = swing && d && d.away ? '.4' : '';
        continue;
      }
      if (swing && d) {
        const dist = 30 + 36 * d.len, px = CX + d.x * dist, py = CY + d.y * dist, w = 32 * kk, h = 20 * kk;
        pillPos[q.axis] = { x: px, y: py };
        setA(el, { x: (px - w / 2).toFixed(2), y: (py - h / 2).toFixed(2), width: w.toFixed(2), height: h.toFixed(2), transform: `rotate(${(Math.atan2(d.y, d.x) * 180 / Math.PI).toFixed(1)} ${px.toFixed(2)} ${py.toFixed(2)})` });
        el.style.opacity = d.away ? '.4' : '1';
      } else {
        const w = q.w * kk, h = q.h * kk;
        pillPos[q.axis] = { x: CX + q.x, y: CY + q.y };
        setA(el, { x: CX + q.x - w / 2, y: CY + q.y - h / 2, width: w, height: h });
        el.removeAttribute('transform'); el.style.opacity = '';
      }
    }
  }
  function renderTabs() {
    const on = setId === 'full' && face === 'shape';
    E.tabs.style.display = on ? '' : 'none';
    const pillsOn = setId === 'full' && dialFace() && !(fan && !fan.closing);
    E.iring.style.display = INNER && face === 'shape' ? '' : 'none';
    const bandC = iringTurning ? (look === 'light' && opts.faces?.length && !opts.accent?.shape ? ARROW.y : accent.shape) : 'var(--mute)';
    E.iringBand.setAttribute('stroke', bandC); E.iringBand.style.opacity = iringTurning ? '1' : TRI || opts.ringLook ? '0' : '.55';   // Dial 7 style: no grey ring; it still turns there and shows only while turning
    E.pills.style.display = pillsOn ? '' : 'none';
    if (pillsOn) renderPills();
    if (!on) { tabSig = ''; return; }
    const info = (['x', 'y', 'z'] as Axis[]).map(a => { const v = hooks.axisOnScreen(a); return { a, ang: Math.atan2(v.y, v.x) * 180 / Math.PI, depth: v.depth }; });
    // keep the letters out of the side slider's area (right side, about -32 to +32 degrees) and off the left ear (180 +- 30)
    const keepOut = (d: number) => {
      const w = ((d + 540) % 360) - 180;
      if (Math.abs(w) < 32) return w < 0 ? -32 : 32;
      const l = ((w + 360) % 360) - 180;   // angle measured from the left ear
      return Math.abs(l) < 30 ? ((w + (l < 0 ? -30 - l : 30 - l) + 540) % 360) - 180 : w;
    };
    info.forEach(o => { o.ang = keepOut(o.ang); });
    const order = info.slice().sort((p, q) => p.ang - q.ang), ang = order.map(o => o.ang);
    for (let pass = 0; pass < 8; pass++) for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, gap = (((ang[j] - ang[i]) % 360) + 360) % 360;
      if (gap < 26) { const d = (26 - gap) / 2; ang[i] -= d; ang[j] += d; }
    }
    const sig = order.map((o, i) => o.a + ang[i].toFixed(1) + (Math.abs(o.depth) > .85 ? 'f' : '') ).join() + (lockedTab || '') + accent.shape;
    if (sig === tabSig) return;
    tabSig = sig;
    order.forEach((o, i) => {
      const [x, y] = P(100, ang[i]);
      tabPos[o.a] = { x, y };
      setA(E['tab-' + o.a], { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` });
      E['tab-' + o.a].style.opacity = Math.abs(o.depth) > .85 ? '.35' : '1';
      const lk = lockedTab === o.a;
      E['tabr-' + o.a].style.fill = axc[o.a]; E['tabr-' + o.a].style.stroke = lk ? '#ffffff' : ''; E['tabr-' + o.a].style.strokeWidth = lk ? '2.5' : '';
      E['tabt-' + o.a].setAttribute('fill', '#ffffff');
    });
  }

  function springStep(x: number, v: number, k: number, c: number, dt: number): [number, number] {
    const n = Math.max(1, Math.ceil(dt / 8)), h = dt / 1000 / n;
    for (let i = 0; i < n; i++) { v += (-k * x - c * v) * h; x += v * h; }
    return [x, v];
  }

  function step(now: number, dt: number): boolean {
    let mv = false;
    const rmv = rm();
    if (now - Rt0 < 220 && !rmv) mv = true;
    // sphere coasting after a flick
    if (coast) {
      const k = dt / 16.7, dx = coast.vx * k, dy = coast.vy * k;
      hooks.roll(dx, dy); phiR += dx * .9; tiltR += dy * .9;
      const f = Math.pow(.93, k); coast.vx *= f; coast.vy *= f;
      if (Math.hypot(coast.vx, coast.vy) < .08) coast = null; else mv = true;
    }
    // puck spring back (critically damped, about 0.28 s)
    const holding = g !== null && (g.kind === 'puck' || g.kind === 'orbit') && !g.swapped;
    if (!holding && (mx !== 0 || my !== 0 || mvx !== 0 || mvy !== 0)) {
      const rx = springStep(mx, mvx, 196, 28, dt), ry = springStep(my, mvy, 196, 28, dt);
      mx = rx[0]; mvx = rx[1]; my = ry[0]; mvy = ry[1];
      if (Math.abs(mx) + Math.abs(my) < .05 && Math.abs(mvx) + Math.abs(mvy) < .5) { mx = 0; my = 0; mvx = 0; mvy = 0; } else mv = true;
    }
    // edge push: puck held out past 90 percent keeps moving the shape
    if (g && g.kind === 'puck' && !g.swapped && g.pushing) {
      const r = clamp((Math.hypot(mx, my) / PUCK_MAX - .9) / .1);
      // owner 2026-11-23: "too fast" (was 650 px/s); gentle and easing in
      const px = 110 * r * r * dt / 1000;
      if (px > 0) {
        if (g.axis) hooks.moveAxis(g.axis, (g.pdx * g.nx + g.pdy * g.ny) * px);
        else hooks.moveFree(g.pdx * px, g.pdy * px);
      }
      mv = true;
    }
    // thumb spring back with a small overshoot
    if (!sliderDown && (ty !== 0 || tv !== 0)) {
      if (rmv) { ty = 0; tv = 0; }
      else {
        const r = springStep(ty, tv, 420, 22, dt); ty = r[0]; tv = r[1];
        if (Math.abs(ty) < .05 && Math.abs(tv) < .5) { ty = 0; tv = 0; } else mv = true;
      }
    }
    // hold: finger still long enough = swap the middle
    if (g && g.holdArmed) { if (now - g.t0 >= HOLD_MS) doHold(g, now); else mv = true; }
    if (fan) {
      if (fan.closing) { if (now - fan.c0 >= 180) { fan = null; fanHover = -1; mv = true; } else mv = true; }
      else if (now - fan.t0 < 22 * 5 + 250 && !rmv) mv = true;
    }
    if (popT0 >= 0) { if (now - popT0 < 220 && !rmv) mv = true; else popT0 = -1; }
    if (homeT0 >= 0) { if (now - homeT0 < 450 && !rmv) mv = true; else homeT0 = -1; }
    if (rim) {
      if (rim.closing) { if (now - rim.c0 >= 180) { rim = null; rimHover = -1; mv = true; } else mv = true; }   // mv on close: draw once more so the top ball comes back (it hides while tabs are open)
      else if (now - rim.t0 < 18 * RIM_MAX + 220 && !rmv) mv = true;
    }
    // owner 2026-11-24 "make pills increase size when pulled": the pulled pill grows (about 0.1 s), and shrinks back when let go
    for (const a of ['x', 'y', 'z'] as const) {
      const want = PULLED() === a ? 1 : 0, d = want - pillK[a];
      if (Math.abs(d) > .002) { pillK[a] += d * Math.min(1, dt / 60); mv = true; } else pillK[a] = want;
    }
    if (now - shT0 < 280 && !rmv) mv = true;
    return mv;
  }

  // ---- write the state to the drawing
  const hiPos = (el: SVGElement, phi: number, tilt: number) => {
    setA(el, { cx: (-13 + 9 * Math.sin(rad(phi - 28))).toFixed(1), cy: (-17 + 7 * Math.sin(rad(tilt - 20))).toFixed(1) });
  };

  function render(now: number) {
    pillSig = '';   // the pills are drawn again below (renderTabs)
    const rmv = rm();
    // owner 2026-11-25 "light mode, move, change the color to green" + "cam to blue": on the Gizmo dial (a dial with a faces list),
    // in the light look, Shape is green and View is blue
    const LIGHT_AC: Partial<Record<FaceId, string>> = { shape: ARROW.y, view: ARROW.z };
    // a colour the dial was given (opts.accent) holds in both looks (Draw V6 2026-11-26: View green, Shape purple)
    const acOf = (fc: FaceId) => look === 'light' && opts.faces?.length && LIGHT_AC[fc] && !opts.accent?.[fc] ? LIGHT_AC[fc]! : accent[fc];
    const ac = acOf(face);
    // body radius
    Rcur = lerp(Ra0, Ra1, ease(rmv ? 1 : clamp((now - Rt0) / 220)));
    const R = Rcur;
    if (R !== lastR) {
      lastR = R;
      const d = low ? bodyPathLow(R) : bodyPath(R), kp = keyPos(R, low);
      E.bodyC.setAttribute('r', R.toFixed(2)); E.earBody.setAttribute('d', d); E.shadow.setAttribute('d', d);
      E.ear.setAttribute('transform', `translate(${(R - 2).toFixed(2)} 0)`);
      E.earL.setAttribute('transform', `translate(${(kp.tool.x - CX).toFixed(2)} ${(kp.tool.y - CY).toFixed(2)})`);
      E.qv.setAttribute('transform', `translate(${kp.jump.x.toFixed(2)} ${kp.jump.y.toFixed(2)})` + (low ? ` rotate(${kp.ang})` : ''));
      E.qvC.style.display = low ? 'none' : ''; E.qvP.style.display = low ? '' : 'none'; E.qvG.style.display = low ? '' : 'none';
      if (low) E.qvC.setAttribute('r', '13.5');   // as big as the tool key beside it
      E.grip.setAttribute('transform', `translate(0 ${R.toFixed(2)})`);
    }
    setA(E.earHit, { r: Math.max(24, 22 / s).toFixed(1) }); setA(E.qvHit, { r: Math.max(22, 22 / s).toFixed(1) });

    // shrink to a pebble and back
    const u = rmv ? 1 : clamp((now - shT0) / 280);
    const k = shrunk ? over(u) : 1 - over(u);
    const sc = lerp(1, .27, k);
    E.whole.setAttribute('transform', k === 0 ? '' : `translate(${(CX + k * pox).toFixed(2)} ${(CY + k * poy).toFixed(2)}) scale(${sc.toFixed(3)}) translate(${-CX} ${-CY})`);
    const fade = clamp(1 - k * 1.4);
    E.earBody.style.opacity = String(fade); E.shadow.style.opacity = String(fade * .16); E.ear.style.opacity = String(fade);
    E.earL.style.opacity = String(fade); E.qv.style.opacity = String(fade);
    E.parts.style.opacity = String(fade); E.grip.style.opacity = String(rulerKind ? 0 : fade);   // the ruler takes the grip dots' place
    E.recent.style.opacity = String(fade);
    if (rulerKind) placeRuler();
    root.classList.toggle('is-shrunk', shrunk);
    setA(E.pebbleHit, { cx: CX + pox, cy: CY + poy, r: (24 / s).toFixed(1) });

    // side slider
    if (opts.modeCue) root.style.setProperty('--cue', ac);
    setA(E.thumb, { fill: ac, r: sliderDown ? 13 : 11, transform: `translate(0 ${ty.toFixed(2)})` });
    E.groove.style.fill = face === 'colour' ? `url(#${uid}-groove)` : '';   // the Colour tool's slider shows lightness: lit at the top, shaded at the bottom (owner 2026-11-25: keep it)
    E.gauge.setAttribute('stroke', ac);

    // middle tool
    let which = 'swatch';
    if (face === 'view') which = 'view';
    else if (face === 'shape') which = alt.shape ? 'roll' : 'puck';
    else if (face === 'brush') which = bKind === 'push' ? 'push' : 'dot';
    // the left ear shows the picture of the tool that is showing
    E.earRing.setAttribute('stroke', ac);
    if (low) { E.qvP.style.stroke = ac; E.qvG.style.stroke = ac; }   // the long key wears the tool's colour, like the tool key
    for (const f of FACE_ORDER) E['eic-' + f].style.display = f === face ? '' : 'none';
    if (which !== lastWhich) { lastWhich = which; for (const n of MIDS) E['m-' + n].classList.toggle('on', n === which); E.puckWell.style.display = which === 'puck' || which === 'view' ? '' : 'none'; }
    const bounce = popT0 >= 0 && !rmv ? 1 + .16 * Math.sin(clamp((now - popT0) / 220) * Math.PI) : 1;
    let vScale = 1;
    // rim tabs: they grow out of the rim one after another; the top ball steps aside while they are open
    E.rim.style.display = rim ? '' : 'none';
    E.qv.style.display = !(dialFace() || (low && (face === 'brush' || face === 'colour'))) || (rim && !low) ? 'none' : '';   // owner 2026-11-24: views belong to the View tool, so no jump ball on Brush or Colour   // 'side': the top ball steps aside for the tabs; 'low': it is not in their way
    if (rim) {
      const tOpen = rmv ? 1e6 : now - rim.t0, closeK = rim.closing ? ease(clamp((now - rim.c0) / 180)) : 0;
      const n = rim.items.length, a0 = -90 - n * RIM_SPAN / 2, f2 = (v: number) => v.toFixed(2);
      if (FL) {
        // a ring piece with round corners (cr), from radius r1 to r2 and angle b0 to b1
        const piece = (r1: number, r2: number, b0: number, b1: number, cr0: number) => {
          const cr = Math.max(.1, Math.min(cr0, (r2 - r1) / 2)), d1 = cr / r1 * 180 / Math.PI, d2 = cr / r2 * 180 / Math.PI, q = (r: number, a: number) => { const p = P(r, a); return f2(p[0]) + ' ' + f2(p[1]); };
          return `M${q(r2, b0 + d2)}A${f2(r2)} ${f2(r2)} 0 0 1 ${q(r2, b1 - d2)}Q${q(r2, b1)} ${q(r2 - cr, b1)}L${q(r1 + cr, b1)}Q${q(r1, b1)} ${q(r1, b1 - d1)}A${f2(r1)} ${f2(r1)} 0 0 0 ${q(r1, b0 + d1)}Q${q(r1, b0)} ${q(r1 + cr, b0)}L${q(r2 - cr, b0)}Q${q(r2, b0)} ${q(r2, b0 + d2)}Z`;
        };
        const all = clamp(over(clamp(tOpen / 200)) * (1 - closeK), 0, 1.06), r1 = R + RIM_IN, rFull = R + RIM_OUT;
        let shD = '', divD = '', barD = '';
        E.rimBand.style.display = FL === 'a' ? '' : 'none'; E.rimDiv.style.display = FL === 'a' ? '' : 'none'; E.rimSh.style.display = ''; E.rimBar.style.display = FL === 'b' ? '' : 'none';
        if (FL === 'a') {   // one band in the dial's own colour; the tabs are places in it
          const band = piece(r1, r1 + (RIM_OUT - RIM_IN) * Math.max(all, .04), a0 - 1.2, a0 + n * RIM_SPAN + 1.2, 13);
          E.rimBand.setAttribute('d', band); shD = band; E.rimBand.style.opacity = String(clamp(all * 2));
        }
        for (let i = 0; i < RIM_MAX; i++) {
          const el = E['rt' + i];
          if (i >= n) { el.style.display = 'none'; continue; }
          el.style.display = '';
          const sv = clamp(over(clamp((tOpen - 18 * i) / 200)) * (1 - closeK), 0, 1.06);
          const it = rim.items[i], hot = rimHover === i, pth = E['rtp' + i], txt = E['rtt' + i], ic = E['rti' + i], k = ICON_PX / 24;
          const pm = P(R + (RIM_IN + RIM_OUT) / 2, a0 + (i + .5) * RIM_SPAN);
          if (FL === 'a') {
            const lit = hot || it.on || !!it.colour;
            pth.setAttribute('d', piece(r1 + 3.5, r1 + 3.5 + (RIM_OUT - RIM_IN - 7) * Math.max(Math.min(all, 1), .04), a0 + i * RIM_SPAN + 1.5, a0 + (i + 1) * RIM_SPAN - 1.5, 9.5));
            pth.style.fill = it.colour || (hot ? ac : it.on ? 'var(--well)' : 'transparent');
            pth.style.stroke = hot || it.on ? ac : it.colour ? 'var(--edge)' : 'none'; pth.style.strokeWidth = it.colour && hot ? '3.5' : it.on && !hot ? '2' : '1';
            if (i > 0 && !lit && !(rimHover === i - 1 || rim.items[i - 1].on || rim.items[i - 1].colour)) { const b = a0 + i * RIM_SPAN, pa = P(r1 + 11, b), pb = P(rFull - 11, b); divD += `M${f2(pa[0])} ${f2(pa[1])}L${f2(pb[0])} ${f2(pb[1])}`; }
          } else {            // soft keys: each tab its own round-cornered key, the chosen one marked by a bar on its inner edge
            const b0 = a0 + i * RIM_SPAN + .55, b1 = a0 + (i + 1) * RIM_SPAN - .55, d = piece(r1, r1 + (RIM_OUT - RIM_IN) * Math.max(sv, .04), b0, b1, 8);
            pth.setAttribute('d', d); if (sv > .5) shD += d;
            pth.style.fill = it.colour || (hot ? ac : 'var(--body)'); pth.style.stroke = hot ? ac : 'var(--edge)'; pth.style.strokeWidth = it.colour && hot ? '3.5' : '1.2';
            if (it.on && !hot && sv > .8) { const pa = P(r1 + 5, b0 + 5), pb = P(r1 + 5, b1 - 5); barD += `M${f2(pa[0])} ${f2(pa[1])}A${f2(r1 + 5)} ${f2(r1 + 5)} 0 0 1 ${f2(pb[0])} ${f2(pb[1])}`; }
          }
          const ty = FL === 'b' ? P(R + (RIM_IN + RIM_OUT) / 2 + 2, a0 + (i + .5) * RIM_SPAN) : pm;
          setA(txt, { x: f2(ty[0]), y: f2(ty[1] + 3.2) }); txt.style.fill = hot ? '#14171c' : 'var(--ink)'; txt.style.opacity = String(clamp((sv - .5) * 2));
          if (it.icon) { setA(ic, { transform: 'translate(' + f2(ty[0] - ICON_PX / 2) + ' ' + f2(ty[1] - ICON_PX / 2) + ') scale(' + k + ')' }); ic.style.fill = hot ? '#14171c' : 'var(--ink)'; ic.style.opacity = txt.style.opacity; }
          if (it.art) { const ar = E['rta' + i]; setA(ar, { transform: 'translate(' + f2(ty[0]) + ' ' + f2(ty[1]) + ')' }); ar.style.opacity = txt.style.opacity; ar.style.setProperty('--ink', hot ? '#14171c' : ''); ar.style.setProperty('--ac', it.acFace ? acOf(it.acFace) : ac); }
          el.style.opacity = String(clamp(sv * 2));
        }
        E.rimSh.setAttribute('d', shD); E.rimDiv.setAttribute('d', divD); E.rimBar.setAttribute('d', barD); E.rimBar.style.stroke = ac;
        E.rimDiv.style.opacity = String(clamp((all - .6) * 2.5));
      }
      else for (let i = 0; i < RIM_MAX; i++) {
        const el = E['rt' + i];
        if (i >= n) { el.style.display = 'none'; continue; }
        el.style.display = '';
        const sv = clamp(over(clamp((tOpen - 18 * i) / 200)) * (1 - closeK), 0, 1.06);
        const b0 = a0 + i * RIM_SPAN + .9, b1 = a0 + (i + 1) * RIM_SPAN - .9, r1 = R + RIM_IN, r2 = r1 + (RIM_OUT - RIM_IN) * Math.max(sv, .04);
        const p1 = P(r2, b0), p2 = P(r2, b1), p3 = P(r1, b1), p4 = P(r1, b0), pm = P(R + (RIM_IN + RIM_OUT) / 2, (b0 + b1) / 2);
        const it = rim.items[i], hot = rimHover === i, pth = E['rtp' + i], txt = E['rtt' + i];
        pth.setAttribute('d', `M${f2(p1[0])} ${f2(p1[1])}A${f2(r2)} ${f2(r2)} 0 0 1 ${f2(p2[0])} ${f2(p2[1])}L${f2(p3[0])} ${f2(p3[1])}A${f2(r1)} ${f2(r1)} 0 0 0 ${f2(p4[0])} ${f2(p4[1])}Z`);
        pth.style.fill = it.colour || (hot ? ac : ''); if (it.colour && hot) { pth.style.stroke = ac; pth.style.strokeWidth = '4'; } if (!(it.colour && hot)) { pth.style.stroke = it.on && !hot ? ac : ''; pth.style.strokeWidth = it.on && !hot ? '2.5' : ''; }
        setA(txt, { x: f2(pm[0]), y: f2(pm[1] + 3.2) }); txt.style.fill = hot ? '#14171c' : ''; txt.style.opacity = String(clamp((sv - .5) * 2));
        const ic = E['rti' + i], k = ICON_PX / 24;   // an icon sits in the tab's middle, upright
        if (it.icon) { setA(ic, { transform: 'translate(' + f2(pm[0] - ICON_PX / 2) + ' ' + f2(pm[1] - ICON_PX / 2) + ') scale(' + k + ')' }); ic.style.fill = hot ? '#14171c' : ''; ic.style.opacity = txt.style.opacity; }
        el.style.opacity = String(clamp(sv * 2));
      }
    }
    // the brush fan: five brushes round the dot
    E.bfan.style.display = fan ? '' : 'none';
    if (fan) {
      const tOpen = rmv ? 1e6 : now - fan.t0, closeK = fan.closing ? ease(clamp((now - fan.c0) / 180)) : 0;
      vScale = 1 - .4 * ease(clamp(tOpen / 250)) * (1 - closeK);
      const n = fanCount();
      for (let i = 0; i < n; i++) {
        const sv = over(clamp((tOpen - 22 * i) / 230)) * (1 - closeK);
        const [tx2, ty2] = fanPos(fan.type, i);
        const bx = CX + (tx2 - CX) * sv, by = CY + (ty2 - CY) * sv;
        const el = E['bf' + i];
        const hot = fanHover === i, cur = BRUSHES[i].id === bKind;
        el.setAttribute('transform', `translate(${bx.toFixed(1)} ${by.toFixed(1)}) scale(${(Math.max(sv, .001) * (hot ? 1.12 : 1)).toFixed(3)})`);
        const c0 = el.children[0] as SVGElement;
        c0.style.stroke = hot ? ac : cur ? ac : ''; c0.style.strokeWidth = hot ? '3.5' : cur ? '2.5' : '';
      }
    }
    const showMid = which === 'puck' || which === 'view';
    const ox = showMid ? mx : 0, oy = showMid ? my : 0;
    E.mid.setAttribute('transform', `translate(${(CX + ox).toFixed(2)} ${(CY + oy).toFixed(2)}) scale(${(bounce * vScale).toFixed(3)})`);
    const mag = Math.hypot(mx, my);
    setA(E.stem, { x2: (CX + mx).toFixed(2), y2: (CY + my).toFixed(2) });
    // the line through the well: a locked letter (Full) or the direction the puck caught
    let la: Axis | null = null, lnx = 0, lny = 0;
    if (lockedTab && face === 'shape' && setId === 'full') {
      la = lockedTab; const v = hooks.axisOnScreen(la), len = Math.hypot(v.x, v.y);
      lnx = len > .05 ? v.x / len : 1; lny = len > .05 ? v.y / len : 0;
    } else if (lockAxis) { la = lockAxis; lnx = lockNx; lny = lockNy; }
    E.stem.style.opacity = '0';
    if (la) {
      setA(E.axisLine, { x1: (CX - 56 * lnx).toFixed(1), y1: (CY - 56 * lny).toFixed(1), x2: (CX + 56 * lnx).toFixed(1), y2: (CY + 56 * lny).toFixed(1), stroke: axc[la] });
      E.axisLine.style.opacity = '0';
    } else E.axisLine.style.opacity = '0';

    // Full: the ring, the letter tabs, the colours you used
    const full = setId === 'full';
    const ringOn = full && dialFace();
    E.ringG.style.display = ringOn ? '' : 'none';
    if (ringOn) {
      E.ringCol.setAttribute('stroke', ac); E.ringCol.style.strokeWidth = ringTurning ? '9' : '4';
      // Dial 1 / Dial 6 ring look on the Shape tool: the arcs instead of the one colour ring, which shows again only while turning
      const rl = face === 'shape' ? opts.ringLook : undefined;
      E.ra1.style.display = rl === 'd1' ? '' : 'none'; E.ra6.style.display = rl === 'd6' ? '' : 'none';
      E.ringCol.style.visibility = rl ? 'hidden' : '';   // the arcs show the turn themselves: the touched one thickens
      const hot = PICK && ringTurning && face === 'shape' ? ringPick : null;
      if (hot && !rl) E.ringCol.setAttribute('stroke', RA_C[hot]);   // Target: the ring lights in the axis colour while turning
      for (const a of ['x', 'y', 'z'] as Axis[]) {
        E['ra1-' + a].style.strokeWidth = hot === a ? '10' : '6';
        E['ra6-' + a].style.strokeWidth = hot === a ? '6.5' : '4.5'; E['ra6-' + a].style.opacity = hot === a ? '1' : '';
      }
      if (rl) E.track.style.visibility = 'hidden'; else E.track.style.visibility = '';
      E.ticks.style.opacity = ringTurning ? '1' : '0'; E.ticks.setAttribute('transform', `rotate(${ringAng.toFixed(1)} ${CX} ${CY})`);
    }
    tabSig = ''; renderTabs();
    const recOn = full && face === 'colour' && !PAINT_DIAL;
    E.recent.style.display = recOn ? '' : 'none';
    if (recOn) for (let i = 0; i < 3; i++) {
      const c = used[i], el = E['rec-' + i];
      el.setAttribute('fill', c ? c.css : 'none'); el.setAttribute('stroke', c ? 'var(--edge)' : 'var(--mute)'); el.style.opacity = c ? '1' : '.45';
    }
    hiPos(E.rollHi, phiR, tiltR);

    // brush dot (shows the chosen brush) and colour
    const rDot = Math.max(1.5, Math.min(36, bSize / 2 / (pinDot || s)));
    const kd = bKind;
    E.penDot.style.display = kd === 'marker' ? 'none' : '';
    E.penSq.style.display = kd === 'marker' ? '' : 'none';
    E.softRing.style.display = kd === 'soft' ? '' : 'none';
    if (kd === 'eraser') setA(E.penDot, { r: rDot.toFixed(1), fill: '#ffffff', stroke: '#14171c', 'stroke-width': 1.2, opacity: 1 });
    else setA(E.penDot, { r: rDot.toFixed(1), fill: colourCss(), stroke: 'none', 'stroke-width': 0, opacity: bOp.toFixed(2) });
    setA(E.penSq, { x: (-rDot).toFixed(1), y: (-rDot).toFixed(1), width: (2 * rDot).toFixed(1), height: (2 * rDot).toFixed(1), rx: (rDot * .3).toFixed(1), fill: colourCss(), opacity: (bOp * .7).toFixed(2) });
    setA(E.softRing, { r: rDot.toFixed(1), opacity: bOp.toFixed(2) });
    E.swatchC.setAttribute('fill', colourCss());
    E.hueW.style.opacity = face === 'colour' ? '1' : '0';
    const [hx, hy] = P(HUE_R, -90 + hue);
    setA(E.hMark, { cx: hx.toFixed(1), cy: hy.toFixed(1) }); setA(E.hMark2, { cx: hx.toFixed(1), cy: hy.toFixed(1) });

    // hold ring
    const hp = g && g.holdArmed ? clamp((now - g.t0 - HOLD_RING_FROM) / (HOLD_MS - HOLD_RING_FROM)) : 0;
    const onEar = !!g && g.kind === 'ear', onQvH = low && !!g && g.kind === 'qv';   // 'low': holding the jump ball fills a ring round it, not round the middle
    const hpM = onEar || onQvH || (!!g && g.kind === 'grip') ? 0 : hp, hpE = onEar ? hp : 0, hpQ = onQvH ? hp : 0;
    setA(E.holdRingP, { 'stroke-dasharray': `${(100 * hpQ).toFixed(1)} 999` });   // round the long key
    E.holdRingP.style.opacity = hpQ > 0 && hpQ < 1 ? '1' : '0';
    setA(E.holdRing, { 'stroke-dasharray': `${(2 * Math.PI * 50 * hpM).toFixed(1)} 999` });
    E.holdRing.style.opacity = hpM > 0 && hpM < 1 ? '1' : '0';
    setA(E.holdRingE, { 'stroke-dasharray': `${(2 * Math.PI * 18 * hpE).toFixed(1)} 999` });
    E.holdRingE.style.opacity = hpE > 0 && hpE < 1 ? '1' : '0';

    // double tap ring
    if (homeT0 >= 0 && !rmv) {
      const q = clamp((now - homeT0) / 450);
      setA(E.homeRing, { r: lerp(40, 78, ease(q)).toFixed(1), stroke: ac }); E.homeRing.style.opacity = (1 - q) * .9 + '';
    } else E.homeRing.style.opacity = '0';
  }

  // ---- the public object
  function setFace(f: FaceId) {
    if (f === face || !TOOLS.includes(f)) return;
    if (g) { try { g.target.releasePointerCapture(g.id); } catch (err) { /* ignore */ } g = null; }
    closeRimNow(); closeFanNow(); coast = null; lockAxis = null; mx = 0; my = 0; mvx = 0; mvy = 0; sliderDown = false; lastTap = null;
    closeRuler(); hideInfo(); ringTurning = false;
    if (f !== 'shape') lockedTab = null;
    Ra0 = Rcur; Ra1 = faceR(f); Rt0 = performance.now();
    face = f; root.dataset.face = f;
    if (f === 'brush' || f === 'colour') emitBrush();
    hooks.faceChanged?.(f);
    kick();
  }

  root.addEventListener('pointerdown', onDown);
  root.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  window.addEventListener('pointermove', onRMove);
  window.addEventListener('pointerup', onRUp);
  window.addEventListener('pointercancel', onRUp);
  window.addEventListener('pointerdown', onOutside, true);
  window.addEventListener('resize', onResize);

  layout();
  emitBrush();
  kick();

  return {
    setFace,
    getFace: () => face,
    setSet(sid) {
      if (sid === setId) return;
      setId = sid;
      closeRuler(); hideInfo(); ringTurning = false; lockedTab = null; closeRimNow(); closeFanNow();
      Ra0 = Rcur; Ra1 = faceR(face); Rt0 = performance.now();   // the body grows or shrinks; the current face stays
      kick();
    },
    noteColourUsed() { rememberColour(); },
    setLook(l) { look = l; root.dataset.look = l; kick(); },
    setSize(sz) { sizeName = sz; layout(); },
    pin(p) {
      pinned = false;
      setFace(p.face); closeRimNow(); closeFanNow();
      alt.shape = !!p.roll; shrunk = !!p.shrunk; shT0 = -1e9;
      if (p.rim) openRim(p.rim); else if (p.fan) openFan('brush');
      clearTimeout(rimTimer); clearTimeout(fanTimer);
      pinned = true; pinDot = p.dotScale || 0; kick();
    },
    setAccent(f, colour) { accent[f] = colour; kick(); },
    resetPosition() {
      anchored = true;
      peb = null;
      try { localStorage.removeItem(POS_KEY); localStorage.removeItem(PEB_KEY); } catch (e) { /* ignore */ }
      layout();
    },
    destroy() {
      alive = false;
      cancelAnimationFrame(raf); raf = 0;
      clearTimeout(infoTimer); clearTimeout(rimTimer); clearTimeout(fanTimer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('pointermove', onRMove);
      window.removeEventListener('pointerup', onRUp);
      window.removeEventListener('pointercancel', onRUp);
      clearTimeout(rulerTimer);
      window.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('resize', onResize);
      root.remove();
      void setId; void look;
    },
  };
}
