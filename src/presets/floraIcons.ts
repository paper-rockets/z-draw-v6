// Round picture tiles for the flora brushes (shown under Looks > Flora).
// Each one is a small drawn illustration of the flower, built from simple shapes.

const petals = (n: number, dist: number, rx: number, ry: number, fill: string, stroke = 'none', rot = 0, cx = 48, cy = 48, opacity = 1) =>
  Array.from({ length: n }, (_, i) => {
    const a = rot + (360 / n) * i;
    return `<ellipse cx="${cx}" cy="${cy - dist}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${stroke}" stroke-width="1" opacity="${opacity}" transform="rotate(${a} ${cx} ${cy})"/>`;
  }).join('');

const dot = (cx: number, cy: number, r: number, fill: string) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
const leaf = (x: number, y: number, rot: number, s = 1, fill = '#4f9a5e') =>
  `<path d="M0 0C6 -9 18 -9 24 0C18 9 6 9 0 0Z" fill="${fill}" transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"/>`;
const stem = (d: string, color = '#3f8a4f', w = 3) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
const bloom5 = (cx: number, cy: number, s: number, petal: string, centre: string, rot = 0) =>
  petals(5, 9 * s, 6.5 * s, 9 * s, petal, 'none', rot, cx, cy) + dot(cx, cy, 4.5 * s, centre);

const wrap = (id: string, bgA: string, bgB: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><radialGradient id="g${id}" cx="0.35" cy="0.3" r="0.9"><stop offset="0" stop-color="${bgA}"/><stop offset="1" stop-color="${bgB}"/></radialGradient></defs><circle cx="48" cy="48" r="48" fill="url(#g${id})"/>${body}</svg>`;

const art: Record<string, string> = {
  botanical_wildflower: wrap('wf', '#fff3f8', '#f6c9dc',
    stem('M48 62C46 72 50 80 48 90') + leaf(48, 78, -30, 0.8) +
    petals(5, 14, 9, 14, '#e8559a', '#c93d80', 0) + petals(5, 14, 4, 8, '#f58fbd', 'none', 0) + dot(48, 48, 7, '#ffd23f') + dot(48, 48, 3, '#f59e0b')),
  botanical_daisy: wrap('ds', '#f4fbe8', '#bfe3a0',
    petals(18, 17, 3.2, 15, '#ffffff', '#d6dde3', 0) + dot(48, 48, 11, '#f6b800') + dot(45, 45, 3, '#ffe27a') + dot(52, 51, 2, '#c98a00')),
  botanical_bellflower: wrap('bf', '#eef0ff', '#b9b9f2',
    stem('M30 16C52 8 70 24 62 44') + leaf(40, 14, 10, 0.7) +
    '<path d="M50 40C48 54 44 66 38 76C48 80 64 80 74 74C66 66 60 54 62 40Z" fill="#7c6be0"/><path d="M38 76C48 82 64 82 74 74" fill="none" stroke="#5b4bc4" stroke-width="3" stroke-linecap="round"/><path d="M52 44C52 56 50 66 46 74" fill="none" stroke="#a89cf2" stroke-width="3" stroke-linecap="round"/>' + dot(56, 84, 2.5, '#ffe27a')),
  botanical_cluster: wrap('cl', '#fff6f8', '#f7c9d4',
    stem('M12 70C30 54 52 48 82 30', '#8a5a44', 2.5) +
    bloom5(30, 56, 0.9, '#ffd6e2', '#e8559a', 10) + bloom5(52, 42, 1.05, '#ffe2ea', '#e8559a', 30) + bloom5(72, 32, 0.8, '#ffd0de', '#d6407f', 0) + bloom5(46, 68, 0.75, '#ffe9ef', '#f08aa8', 20)),
  botanical_tulip: wrap('tl', '#fff7ec', '#f9cfa6',
    stem('M48 56C48 70 48 80 48 92', '#3f8a4f', 4) + '<path d="M48 84C34 80 26 66 24 52C34 60 44 68 48 84Z" fill="#4f9a5e"/><path d="M48 86C62 82 70 68 72 54C62 62 52 70 48 86Z" fill="#3f8a4f"/>' +
    '<path d="M48 58C34 58 28 42 30 24C38 30 44 34 48 40Z" fill="#e8484f"/><path d="M48 58C62 58 68 42 66 24C58 30 52 34 48 40Z" fill="#cf3340"/><path d="M48 60C40 56 38 42 48 20C58 42 56 56 48 60Z" fill="#f2646a"/>'),
  botanical_poppy: wrap('pp', '#fff4ef', '#f6b9a2',
    petals(4, 15, 17, 19, '#e8402c', '#c42d1c', 45) + petals(4, 10, 11, 13, '#f2634b', 'none', 0) + dot(48, 48, 10, '#2a1a1f') +
    Array.from({ length: 10 }, (_, i) => dot(48 + 14 * Math.cos(i * 0.628), 48 + 14 * Math.sin(i * 0.628), 1.4, '#2a1a1f')).join('')),
  botanical_orchid: wrap('or', '#fbf3ff', '#dcc2f2',
    stem('M20 84C34 70 46 60 52 48', '#4f8a5a', 3) +
    petals(3, 16, 7, 17, '#f4e3fb', '#c9a4e4', 0) + petals(2, 14, 17, 14, '#ffffff', '#c9a4e4', 90, 48, 44) +
    '<path d="M42 50C44 62 52 62 54 50C50 54 46 54 42 50Z" fill="#c2318a"/>' + dot(48, 44, 5, '#ffd23f') + dot(46, 56, 1.3, '#7a1458') + dot(51, 57, 1.3, '#7a1458')),
  botanical_garden: wrap('gd', '#f2fbf0', '#b8e0b0',
    stem('M24 90C24 70 28 58 30 50', '#3f8a4f', 3) + stem('M50 92C50 74 52 60 52 40', '#3f8a4f', 3) + stem('M74 90C74 72 70 62 68 54', '#3f8a4f', 3) +
    leaf(26, 76, -40, 0.8) + leaf(52, 78, -140, 0.8) + leaf(72, 78, -50, 0.7) +
    petals(10, 9, 2.4, 8, '#ffffff', '#cfd8de', 0, 30, 42) + dot(30, 42, 5, '#f6b800') +
    bloom5(52, 30, 1.0, '#ff7aa8', '#ffd23f', 12) + bloom5(68, 48, 0.8, '#ffb347', '#a14a00', 0)),
  botanical_vine: wrap('vn', '#f0faf2', '#a9d8b4',
    stem('M12 78C28 60 20 44 38 38C56 32 50 18 72 16', '#3f8a4f', 3) + leaf(26, 62, -60, 0.9) + leaf(34, 42, 10, 0.9, '#58a868') + leaf(50, 30, -50, 0.85) + leaf(60, 22, 20, 0.8, '#58a868') +
    '<path d="M72 16C84 14 86 28 76 28C70 28 70 22 74 22" fill="none" stroke="#3f8a4f" stroke-width="2.5" stroke-linecap="round"/>'),
  flora_garden: wrap('fg', '#fffaf0', '#f5d9a8',
    stem('M18 84C34 76 40 58 50 48C60 38 66 30 78 22', '#3f8a4f', 3.5) + leaf(30, 74, -70, 0.9) + leaf(44, 56, 20, 0.9, '#58a868') + leaf(58, 40, -70, 0.8) +
    bloom5(80, 22, 1.1, '#ffb59e', '#ffd23f', 20) + bloom5(40, 36, 0.8, '#ff9ab8', '#ffd23f', 0)),
  flora_vine: wrap('fv', '#effaf8', '#a6dcd0',
    stem('M14 22C40 14 40 40 22 46C8 52 20 74 50 72C70 70 82 56 82 40', '#2f8a78', 3) + leaf(30, 16, 10, 0.8, '#3fa58f') + leaf(18, 60, 50, 0.9) + leaf(56, 72, -20, 0.9, '#3fa58f') + leaf(74, 62, -70, 0.8) +
    '<path d="M82 40C90 36 92 24 82 24C76 24 77 31 81 30" fill="none" stroke="#2f8a78" stroke-width="2.5" stroke-linecap="round"/>'),
  flora_blossoms: wrap('fb', '#fff2f2', '#f8b4b4',
    bloom5(48, 46, 1.35, '#ff7f8f', '#ffe27a', 0) + bloom5(24, 26, 0.7, '#ffa5b0', '#ffe27a', 15) + bloom5(74, 24, 0.75, '#ff9aa6', '#ffe27a', 30) + bloom5(22, 72, 0.7, '#ffb3bb', '#ffe27a', 5) + bloom5(76, 72, 0.7, '#ff94a2', '#ffe27a', 40)),
};

export const FLORA_ICONS: Record<string, string> = Object.fromEntries(
  Object.entries(art).map(([id, svg]) => [id, `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`]),
);
