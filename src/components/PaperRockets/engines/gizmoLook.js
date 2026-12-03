/**
 * gizmoLook.js
 * The one look shared by all 7 Paper Rockets gizmos (owner's pick, 2026-10-30):
 * a white ring with a dot in the middle, a thin line up to a small dark label,
 * and thin pale guide lines. Look only: no behaviour lives here.
 */

export const INK = '#f2efe8';
export const INK_HEX = 0xf2efe8;
export const LABEL_BG = '#262624';
// Single quotes inside, so labelStyle() can also go into an HTML style="..." attribute
export const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const HIT = 48; // touch area
const RING = 34; // drawn ring

// 'ring' (the app's look) or 'square' (soft grey square, only tried in gizmo-sandbox.html, owner 2026-10-30).
// Handles made after a change use the new shape.
let handleShape = 'ring';
export function setHandleShape(shape) {
  handleShape = shape === 'square' ? 'square' : 'ring';
}

/** Small dark label with a thin pale edge; used beside handles and for readouts / buttons. */
export function labelStyle() {
  return `
    background: ${LABEL_BG};
    color: #ffffff;
    font-family: ${FONT};
    font-size: 13px;
    font-weight: 600;
    letter-spacing: -0.1px;
    padding: 4px 9px;
    border-radius: 6px;
    border: 1px solid rgba(242, 239, 232, 0.45);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
    white-space: nowrap;
  `;
}

/**
 * The ring handle as a DOM element, centred on its left/top point.
 * Options: label (text, '' hides the label and its line), interactive (takes pointer events), ring (false = label only).
 * Returns { el, ring, dot, label, setLabel(text), press(on) }.
 */
export function makeRingHandle({ label = '', interactive = false, ring = true } = {}) {
  const square = handleShape === 'square';
  const el = document.createElement('div');
  el.style.cssText = `
    position: absolute;
    top: 0;
    left: 0;
    width: ${HIT}px;
    height: ${HIT}px;
    transform: translate(-50%, -50%);
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: ${interactive ? 'auto' : 'none'};
    cursor: ${interactive ? 'grab' : 'default'};
    touch-action: none;
    user-select: none;
  `;

  const ringEl = document.createElement('div');
  ringEl.style.cssText = `
    position: absolute;
    width: ${RING}px;
    height: ${RING}px;
    box-sizing: border-box;
    border-radius: ${square ? '9px' : '50%'};
    border: ${square ? '1px solid rgba(242, 239, 232, 0.5)' : `3px solid ${INK}`};
    background: ${square ? 'rgba(200, 198, 192, 0.55)' : 'rgba(20, 20, 18, 0.18)'};
    box-shadow: ${square ? '0 1px 4px rgba(0, 0, 0, 0.35)' : '0 0 0 1px rgba(0, 0, 0, 0.35), inset 0 0 0 1px rgba(0, 0, 0, 0.25), 0 1px 4px rgba(0, 0, 0, 0.4)'};
    transition: transform 0.1s ease;
    display: ${ring ? 'block' : 'none'};
  `;

  const dot = document.createElement('div');
  dot.style.cssText = `
    position: absolute;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: ${INK};
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
    display: ${ring && !square ? 'block' : 'none'};
  `;

  // Thin line from the ring's upper-right edge (the square's corner) to the label's lower-left corner
  const c = HIT / 2;
  const edge = square ? RING / 2 - 3 : (RING / 2) * Math.SQRT1_2;
  const leader = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  leader.setAttribute('width', '1');
  leader.setAttribute('height', '1');
  leader.style.cssText = 'position: absolute; left: 0; top: 0; overflow: visible; pointer-events: none;';
  leader.innerHTML = `<line x1="${c + edge}" y1="${c - edge}" x2="${c + 26}" y2="${c - 26}" stroke="${INK}" stroke-width="1.5" stroke-linecap="round" opacity="0.9"/>`;

  const labelEl = document.createElement('div');
  labelEl.style.cssText = `
    position: absolute;
    left: ${c + 24}px;
    bottom: ${c + 24}px;
    pointer-events: none;
    ${labelStyle()}
  `;

  el.appendChild(ringEl);
  el.appendChild(dot);
  el.appendChild(leader);
  el.appendChild(labelEl);

  const setLabel = (text) => {
    labelEl.textContent = text;
    const show = text ? 'block' : 'none';
    labelEl.style.display = show;
    leader.style.display = show;
  };
  setLabel(label);

  return {
    el,
    ring: ringEl,
    dot,
    label: labelEl,
    setLabel,
    press: (on) => { ringEl.style.transform = on ? 'scale(0.9)' : 'scale(1)'; }
  };
}
