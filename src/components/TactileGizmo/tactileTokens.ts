import menuStyles from '../../shell/menu-gizmo.css?raw';
// The gizmo page is an iframe, so it cannot read the app's CSS variables. This copies the menu tokens
// (src/shell/menu-tokens.css) into the iframe, on load and whenever the app theme changes.
// public/tactile-gizmo/theme.css reads them with var(--zd-m-...), so one change in menu-tokens.css reaches the gizmo too.
const TOKENS = [
  '--zd-font-ui', '--zd-font-mono',
  '--zd-menu-m', '--zd-menu-head-h', '--zd-menu-close',
  '--zd-m-border', '--zd-m-line-height', '--zd-m-title-line-height',
  '--zd-m-head-padding', '--zd-m-head-gap', '--zd-m-body-padding',
  '--zd-m-control-radius', '--zd-m-item-gap', '--zd-m-row-h', '--zd-m-icon-size', '--zd-m-icon-stroke',
  '--zd-ui-font-size', '--zd-ui-icon-size',
  '--zd-m-shadow',
  '--zd-m-surface', '--zd-m-surface-2', '--zd-m-line', '--zd-m-ink', '--zd-m-muted',
  '--zd-m-accent', '--zd-m-accent-soft', '--zd-m-on-accent', '--zd-m-danger', '--zd-m-radius',
  '--zd-m-title-size', '--zd-m-title-weight', '--zd-m-row-size', '--zd-m-row-weight', '--zd-m-sub-size', '--zd-m-sub-weight',
];

function copyFontFaces(doc: Document) {
  if (doc.getElementById('zd-font-faces')) return;
  let css = '';
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        if (rule.constructor.name === 'CSSFontFaceRule' && /geist/i.test(rule.cssText)) css += rule.cssText + '\n';
      }
    } catch { /* a sheet from another site cannot be read: skip it */ }
  }
  if (!css) return;
  const style = doc.createElement('style');
  style.id = 'zd-font-faces';
  style.textContent = css;
  doc.head.appendChild(style);
}

export function syncTokens(frame: HTMLIFrameElement) {
  const doc = frame.contentDocument;
  if (!doc) return;
  const cs = getComputedStyle(document.documentElement);
  for (const name of TOKENS) {
    const v = cs.getPropertyValue(name).trim();
    if (v) doc.documentElement.style.setProperty(name, v);
  }
  doc.documentElement.classList.toggle('dark', document.documentElement.classList.contains('dark'));
  const scale = frame.offsetWidth ? frame.getBoundingClientRect().width / frame.offsetWidth : 1;
  doc.documentElement.style.setProperty('--zd-ui-render-scale', String(scale || 1));
  copyFontFaces(doc);
  if (!doc.getElementById('zd-menu-contract')) {
    const style = doc.createElement('style');
    style.id = 'zd-menu-contract';
    style.textContent = menuStyles;
    doc.head.appendChild(style);
  }
  if (!doc.getElementById('zd-interface-type')) {
    const style = doc.createElement('style');
    style.id = 'zd-interface-type';
    style.textContent = 'html body :not(svg):not(svg *):not(canvas) { font-size:calc(var(--zd-ui-font-size,15px) / var(--zd-ui-render-scale,1)) !important; font-family:var(--zd-font-ui) !important; }';
    doc.head.appendChild(style);
  }
}

/** Keeps the iframe in step with the app theme. Returns a function that stops watching. */
export function watchTokens(frame: HTMLIFrameElement): () => void {
  syncTokens(frame);
  const mo = new MutationObserver(() => syncTokens(frame));
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-layout'] });
  const size = new ResizeObserver(() => syncTokens(frame));
  size.observe(frame);
  const box = frame.closest('.zd-tg-box');
  const position = new MutationObserver(() => syncTokens(frame));
  if (box) position.observe(box, { attributes: true, attributeFilter: ['style'] });
  return () => { mo.disconnect(); size.disconnect(); position.disconnect(); };
}
