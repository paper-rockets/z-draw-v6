import * as T from 'three';
// Rendering copied from the approved Dot/Dot 2 sandbox. No new appearance.
export function buildDotSvg({camera, target:sel, mode, variant, space:coordSpace, hover=null, active:act=null, filterId="nsh"}) {
const C=150, SZ=190, ARM=SZ*.235, HAND=SZ*.102, HUB=SZ*.072, MIN_RAD=.55;
const TH={ink:'#f2ede6',ghost:'rgba(242,237,230,.32)',hub:'rgba(46,44,41,.96)'};
const AX=variant==='dot2' ? [
{n:'Side',back:'Side',v:[1,0,0],col:'#2f80c4'},
{n:'Up',back:'Down',v:[0,1,0],col:'#e0822a'},
{n:'Front',back:'Back',v:[0,0,1],col:'#3f9a62'}] : [
{n:'X',back:'−X',v:[1,0,0],col:'#e8697c'},
{n:'Y',back:'−Y',v:[0,1,0],col:'#84c94f'},
{n:'Z',back:'−Z',v:[0,0,1],col:'#5e9ff0'}];
const fx={busy:false}, fxDot=()=>false, fxOn=()=>false;
const spring=()=>{throw Error('Disabled effect')}, backOut=x=>x, ease=x=>x;
  function handlesNow() {
    const inv = camera.quaternion.clone().invert(), out = [];
    AX.forEach((a, i) => {
      let base = new T.Vector3(...a.v);
      if (coordSpace === 'local' && sel) {
        base.applyQuaternion(sel.quaternion);
      }
      [1, -1].forEach((sign) => {
        const w = base.clone().multiplyScalar(sign), v = w.clone().applyQuaternion(inv);
        const len = Math.hypot(v.x, v.y), draw = Math.max(len, MIN_RAD), k = len < 1e-6 ? 0 : draw / len, rad = ARM * draw;
        out.push({ a, i, sign, dir: w, p: { x: C + v.x * ARM * k, y: C - v.y * ARM * k, depth: v.z, len, rad } });
      });
    });
    return out;
  }

  const fontFor = (text, r) => { let s = r * 0.66; for (let i = 0; i < 6; i++) { if (text.length * s * 0.6 <= r * 1.62) break; s *= 0.9; } return s; };
  const label = (text, x, y, r, col) => `<text x="${x}" y="${y + 0.5}" text-anchor="middle" dominant-baseline="central" font-size="${fontFor(text, r).toFixed(1)}" font-weight="600" fill="${col || '#fff'}">${text}</text>`;

  // The centre icon, as the real hub draws it.
  function hubIcon(m, cx, cy, r) {
    let s = `<g stroke="${TH.ink}" fill="${TH.ink}" stroke-width="1.5">`;
    if (m === 'move') {
      for (let k = 0; k < 4; k++) s += `<g transform="translate(${cx} ${cy}) rotate(${k * 90})"><line x1="0" y1="0" x2="${r * 0.86}" y2="0"/><polygon stroke="none" points="${r},0 ${r * 0.6},${-r * 0.32} ${r * 0.6},${r * 0.32}"/></g>`;
    } else if (m === 'turn') {
      const R = r * 0.82, x0 = cx + Math.cos(-2.5) * R, y0 = cy + Math.sin(-2.5) * R, x1 = cx + Math.cos(1.7) * R, y1 = cy + Math.sin(1.7) * R;
      s += `<path fill="none" d="M${x0} ${y0} A${R} ${R} 0 1 1 ${x1} ${y1}"/><polygon stroke="none" points="${x1 + 3.6},${y1 - 0.4} ${x1 - 1.5},${y1 + 3.6} ${x1 - 2.8},${y1 - 2.6}"/>`;
    } else if (m === 'size') {
      const q = r * 0.78, k = r * 0.42;
      s += `<path fill="none" d="M${cx - q} ${cy - q + k} L${cx - q} ${cy - q} L${cx - q + k} ${cy - q} M${cx + q} ${cy + q - k} L${cx + q} ${cy + q} L${cx + q - k} ${cy + q} M${cx - q * 0.45} ${cy - q * 0.45} L${cx + q * 0.45} ${cy + q * 0.45}"/>`;
    } else {
      s += `<circle cx="${cx}" cy="${cy}" r="${r * 0.34}" stroke="none"/><circle cx="${cx}" cy="${cy}" r="${r * 0.9}" fill="none"/>`;
    }
    return s + '</g>';
  }
  const hubSvg = (on) => `<circle data-dot-hub="true" cx="${C}" cy="${C}" r="${HUB}" fill="${TH.hub}" stroke="${on ? TH.ink : TH.ghost}" stroke-width="1.4"/>` + hubIcon(mode, C, C, HUB * 0.72);

  // One axis handle (arrow, turn arc or square cap) at its ball, pointing away from the hub.
  function capSvg(h, back, mm, sc) {
    const m = mm || mode, col = h.a.col, p = h.p;
    if (!(p.len > (m === 'turn' ? 0.34 : 0.22))) return '';
    const ang = Math.atan2((p.y - C) / p.rad, (p.x - C) / p.rad) * 180 / Math.PI;
    let s = `<g transform="translate(${p.x} ${p.y}) rotate(${ang})${sc !== undefined ? ` scale(${sc.toFixed(3)})` : ''}" fill="${col}" stroke="${col}">`;
    if (m === 'turn') {
      const R = HAND * (back ? 1.25 : 1.4), ax = Math.cos(0.92) * R, ay = Math.sin(0.92) * R;
      s += `<path fill="none" stroke-width="${back ? 2.2 : 2.6}" d="M${Math.cos(-0.92) * R} ${Math.sin(-0.92) * R} A${R} ${R} 0 0 1 ${ax} ${ay}"/><polygon stroke="none" points="${ax + 3.6},${ay + 1.2} ${ax - 3},${ay + 3.8} ${ax - 1.2},${ay - 2.9}"/>`;
    } else if (m === 'size') {
      const side = HAND * (back ? 0.78 : 0.9);
      s += `<rect stroke="none" x="${HAND * (back ? 1.0 : 1.08)}" y="${-side / 2}" width="${side}" height="${side}"/>`;
    } else {
      const base = HAND * (back ? 0.92 : 1.02), wide = HAND * (back ? 0.5 : 0.56), tip = HAND * (back ? 0.88 : 0.98);
      s += `<polygon stroke="none" points="${base + tip},0 ${base},${-wide} ${base},${wide}"/>`;
    }
    return s + '</g>';
  }
  const SHADOW = `filter="url(#${filterId})"`;
  const defsFor = () => `<defs><filter id="${filterId}" x="-40%" y="-40%" width="180%" height="190%"><feDropShadow dx="0" dy="1.5" stdDeviation="3" flood-color="#000" flood-opacity=".55"/></filter></defs>`;

  function ballsSvg() {
    const hs = handlesNow().sort((p, q) => p.p.depth - q.p.depth);
    const isOn = (h) => act && act.hit && act.hit.i === h.i && act.hit.sign === h.sign;
    const isHov = (h) => !act && hover && hover.i === h.i && hover.sign === h.sign;
    const dot = fxDot();
    if (dot) {
      hs.forEach((h) => {
        let tx = h.p.x, ty = h.p.y;
        // Rubber band: a dragged ball follows the finger part of the way, and springs back when let go.
        if (isOn(h) && act.pull) { tx += act.pull.x; ty += act.pull.y; }
        const q = spring(h.i + ':' + h.sign, tx, ty);
        h.p = { ...h.p, x: q.x, y: q.y, stretch: Math.hypot(q.x - h.p.x, q.y - h.p.y) };
      });
    }
    // Mode morph: the old symbols shrink away and the new ones grow in, one ball after another.
    const capsFor = (h, back) => {
      if (!dot) return capSvg(h, back);
      const t = fx.now - fx.modeT - h.i * 70;
      if (t >= 420) return capSvg(h, back);
      fx.busy = true;
      let c = '';
      if (t < 150 && fx.prevMode !== mode) c += capSvg(h, back, fx.prevMode, 1 - Math.max(0, t) / 150);
      const p = (t - 120) / 300;
      if (p > 0) c += capSvg(h, back, mode, backOut(Math.min(1, p)));
      return c;
    };
    // ...and the centre dot spins once with a small pop.
    const hubNow = (on) => {
      const q = (fx.now - fx.modeT) / 550;
      if (!dot || q >= 1) return hubSvg(on);
      fx.busy = true;
      const e = q < 0.5 ? 2 * q * q : 1 - Math.pow(2 - 2 * q, 2) / 2, sc = 1 + 0.18 * Math.sin(Math.PI * q);
      return `<g transform="translate(${C} ${C}) rotate(${(360 * e).toFixed(1)}) scale(${sc.toFixed(3)}) translate(${-C} ${-C})">${hubSvg(on)}</g>`;
    };
    const stemW = (h, w) => (dot ? w * Math.max(0.45, 1 - (h.p.stretch || 0) / 30) : w).toFixed(2);
    let s = `<g ${SHADOW}>`;
    // Back-facing positive axes sit behind the hub.
    hs.forEach((h) => {
      if (h.sign <= 0 || h.p.depth >= -0.04) return;
      const on = isOn(h), hov = isHov(h), r = HAND * (on || hov ? 1.05 : 0.9);
      s += `<line x1="${C}" y1="${C}" x2="${h.p.x}" y2="${h.p.y}" stroke="${h.a.col}" stroke-width="${stemW(h, 2.2)}" opacity="${on || hov ? 0.9 : 0.6}"/>`;
      s += `<g opacity="${on || hov ? 1 : 0.82}">${capsFor(h, true)}<circle cx="${h.p.x}" cy="${h.p.y}" r="${r}" fill="${h.a.col}"/>${on || hov ? `<circle cx="${h.p.x}" cy="${h.p.y}" r="${HAND * 1.25}" fill="none" stroke="${TH.ink}" stroke-width="2"/>` : ''}${label(h.a.n, h.p.x, h.p.y, r)}</g>`;
    });
    s += hubNow(act && act.type === 'hub');
    s += '</g>';
    // Front-facing stems, then the handles on top.
    hs.forEach((h) => { if (h.sign > 0 && h.p.depth >= -0.04) s += `<line x1="${C}" y1="${C}" x2="${h.p.x}" y2="${h.p.y}" stroke="${h.a.col}" stroke-width="${stemW(h, 2.8)}"/>`; });
    // Short fading trail behind a dragged ball.
    if (dot) {
      const dragged = act && act.moved && hs.find((h) => isOn(h));
      if (dragged) fx.trail.push({ x: dragged.p.x, y: dragged.p.y, t: fx.now, col: dragged.a.col });
      fx.trail = fx.trail.filter((d) => fx.now - d.t < 260).slice(-10);
      fx.trail.forEach((d) => { const a = 1 - (fx.now - d.t) / 260; s += `<circle cx="${d.x}" cy="${d.y}" r="${(HAND * (0.35 + 0.5 * a)).toFixed(2)}" fill="${d.col}" opacity="${(0.3 * a).toFixed(2)}"/>`; });
      if (fx.trail.length) fx.busy = true;
    }
    s += `<g ${SHADOW}>`;
    hs.forEach((h) => {
      if (h.sign <= 0 || h.p.depth < -0.04) return;
      const on = isOn(h), hov = isHov(h), key = h.i + ':' + h.sign;
      let g = on || hov ? 1.08 : 1, ringA = on || hov ? 1 : 0;
      if (fxOn()) { g = fx.grow[key] = ease(fx.grow[key] || 1, on ? 1.16 : hov ? 1.08 : 1); ringA = Math.min(1, (g - 1) / 0.08); }
      s += capsFor(h, false) + `<circle cx="${h.p.x}" cy="${h.p.y}" r="${HAND * g}" fill="${h.a.col}"/>`;
      if (ringA > 0.02) s += `<circle cx="${h.p.x}" cy="${h.p.y}" r="${HAND * (g + 0.28)}" fill="none" stroke="${TH.ink}" stroke-width="2" opacity="${ringA.toFixed(2)}"/>`;
      if (fxOn()) fx.ripples.forEach((rp) => {
        if (rp.key !== key) return;
        const p = (fx.now - rp.t0) / 450; if (p >= 1) return;
        fx.busy = true;
        s += `<circle cx="${h.p.x}" cy="${h.p.y}" r="${HAND * (1.1 + 0.9 * p)}" fill="none" stroke="${h.a.col}" stroke-width="${3 - 2 * p}" opacity="${(0.7 * (1 - p)).toFixed(2)}"/>`;
      });
      s += label(h.a.n, h.p.x, h.p.y, HAND * g);
    });
    s += '</g>';
    // Negative axes: small pips, or the named ball while hovered or dragged.
    hs.forEach((h) => {
      if (h.sign >= 0) return;
      if (isOn(h) || isHov(h)) s += `<circle cx="${h.p.x}" cy="${h.p.y}" r="${HAND * 0.55}" fill="${h.a.col}" opacity=".85"/>` + label(h.a.back, h.p.x, h.p.y, HAND * 0.65);
      else if (h.p.depth >= -0.04) s += `<circle cx="${h.p.x}" cy="${h.p.y}" r="${HAND * 0.32}" fill="${h.a.col}" opacity=".45"/>`;
    });
    // The hub is drawn once more on top so no ball can hide it.
    s += `<g ${SHADOW}><circle cx="${C}" cy="${C}" r="${HUB}" fill="${TH.hub}"/></g>` + hubNow(act && act.type === 'hub');
    return s;
  }


return {svg:defsFor()+`<circle cx="${C}" cy="${C}" r="${SZ*.47}" fill="transparent" data-kind="bg" style="cursor:grab"/>`+ballsSvg(), handles:handlesNow()};
}
