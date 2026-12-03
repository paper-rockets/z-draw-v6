/** How far the toolbars reach in from each side of the screen (moved from DialGizmoHost.tsx so the sheet marks can use it). */
export function freeArea(extra = '') {
  const W = window.innerWidth, H = window.innerHeight;
  const edge = { top: 0, right: 0, bottom: 0, left: 0 };
  const bars = document.querySelectorAll<HTMLElement>(`.zd-applayout-bar, [data-testid="guide-control-bar"]${extra ? `, ${extra}` : ''}`);
  bars.forEach((bar) => {
    const r = bar.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) return;
    if (r.height > r.width * 1.5) {
      if (r.left + r.width / 2 < W / 2) edge.left = Math.max(edge.left, r.right); else edge.right = Math.max(edge.right, W - r.left);
    } else if (r.top + r.height / 2 < H / 2) edge.top = Math.max(edge.top, r.bottom);
    else edge.bottom = Math.max(edge.bottom, H - r.top);
  });
  return edge;
}
