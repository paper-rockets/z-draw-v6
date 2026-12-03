/** Owner 2026-11-19 ("move all of these combined together up there instead of scattered"; picked "Two rows"):
 *  the picked-thing controls live in one bar at the top centre of the screen.
 *  Owner 2026-11-19 later: ONE row in one panel with the toolbars' look (the two row boxes are display: contents).
 *  Row 1: what is picked and what to do with it ("1 line | Actions", Copy / Paste / Delete).
 *  Row 2: the arrow settings (Snap Free / 45 / 90, the arrows switch, Minimise, the gear).
 *  The pieces stay in their own components and are drawn here with React portals. */
let dock: HTMLDivElement | null = null;
let timer = 0;
// What place() last wrote: compared with these, never with the page's own (reformatted) copy, so a write never repeats.
let lastTop = '', lastR = '', lastScale = '';

function place() {
  if (!dock) return;
  // Keep clear of a toolbar that was dragged to the top of the screen.
  let top = 8;
  const mid = window.innerWidth / 2;
  for (const bar of document.querySelectorAll<HTMLElement>('.zd-applayout-bar')) {
    const r = bar.getBoundingClientRect();
    if (!r.width || r.width < r.height) continue;
    if (r.top < 120 && r.left < mid + 200 && r.right > mid - 200) top = Math.max(top, Math.round(r.bottom + 8));
  }
  // Owner 2026-11-19 (phone picture: the bar sat under the clock and the camera hole): keep clear of the status bar.
  // The phone's safe gap is used when it gives one; when the page fills the whole screen (status bar drawn over it)
  // a status-bar-sized gap (36 device points, in page pixels) is kept even if the phone reports none.
  const scale = window.screen?.width ? window.innerWidth / window.screen.width : 1;
  const fillsScreen = !!window.screen?.height && window.innerHeight / scale >= window.screen.height - 4 && matchMedia('(pointer: coarse)').matches;
  const statusGap = fillsScreen ? Math.round(36 * scale) : 0;
  const want = `calc(max(env(safe-area-inset-top, 0px), var(--zd-safe-top, 0px), ${statusGap}px) + ${top}px)`;
  if (lastTop !== want) { lastTop = want; dock.style.top = want; }
  // Same corners as the toolbars (they come from the layout file, so they are read, not copied by hand).
  const firstBar = document.querySelector<HTMLElement>('.zd-applayout-bar');
  const r = firstBar ? getComputedStyle(firstBar).borderTopLeftRadius : '';
  if (r && lastR !== r) { lastR = r; dock.style.setProperty('--zd-pick-dock-r', r); }
  // One panel: hide it when nothing in it shows (the Copy / Delete bar stays mounted but hidden).
  // (Not measured: a hidden panel gives its buttons no size. A part switched off sets display: none on itself.)
  const shows = [...dock.querySelectorAll<HTMLElement>('button, .m-note')].some((b) => !b.closest('[style*="display: none"]'));
  if (dock.hidden === shows) dock.hidden = !shows;
  // Keep it ONE row: if the full row is wider than the screen allows, use the tight look (no "Snap" word, less padding).
  if (shows) {
    const room = window.innerWidth - 16;
    const wasTight = dock.hasAttribute('data-tight');
    if (wasTight) dock.removeAttribute('data-tight');
    const tight = dock.scrollWidth > room;
    if (tight) dock.setAttribute('data-tight', '');
    // Very narrow screens (a small PC window): if even the tight row is too wide, the whole row shrinks to fit.
    const fit = Math.max(0.6, Math.min(1, room / dock.scrollWidth));
    const scaleWant = fit < 1 ? String(Math.round(fit * 100) / 100) : '';
    if (lastScale !== scaleWant) {
      lastScale = scaleWant;
      if (scaleWant) dock.style.setProperty('--zd-pick-dock-scale', scaleWant); else dock.style.removeProperty('--zd-pick-dock-scale');
    }
  }
}

export function pickDockRow(row: 1 | 2): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  if (!dock || !dock.isConnected) {
    dock = document.createElement('div');
    dock.className = 'zd-pick-dock';
    dock.setAttribute('data-testid', 'pick-dock');
    for (const n of [1, 2]) {
      const r = document.createElement('div');
      r.className = 'zd-pick-dock-row';
      r.dataset.row = String(n);
      dock.appendChild(r);
    }
    // Taps on the bar must not reach the drawing (a tap on empty space clears the pick).
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) dock.addEventListener(t, (e) => e.stopPropagation());
    document.body.appendChild(dock);
    dock.hidden = true;
    lastTop = lastR = lastScale = '';
    // Only changes inside the bar (a part shown or hidden) count; the bar's own style is written by place() itself.
    new MutationObserver((list) => { if (list.some((m) => m.target !== dock)) place(); }).observe(dock, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    place();
    window.clearInterval(timer);
    timer = window.setInterval(place, 400);
    window.addEventListener('resize', place);
  }
  return dock.querySelector<HTMLElement>(`.zd-pick-dock-row[data-row="${row}"]`);
}
