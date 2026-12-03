import { useLayoutEffect, useSyncExternalStore, type RefObject } from 'react';
import { RAIL_MOVED_EVENT } from '../components/pro/railStore';
import { getMenuOverride } from '../components/pro/appLayout';
import './menu-place.css';

// Gap between every menu and its box; and margin from screen edge.
// Values read from src/shell/menu-tokens.css (--zd-menu-gap, --zd-menu-edge) with 16 / 8 fallback.
function readTokenPx(name: string, fallback: number): number {
  if (typeof document === 'undefined') return fallback;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

export const MENU_GAP = 16;
export const getMenuGap = () => readTokenPx('--zd-menu-gap', MENU_GAP);
export const getMenuEdge = () => readTokenPx('--zd-menu-edge', 8);
export const getMenuSideGap = () => readTokenPx('--zd-menu-side-gap', 11);
const BOXES = '.zd-header-left,.zd-qtools .zd-qgroup,.zd-qpen,.zd-qpaint,.zd-qhistory,.zd-qmodes,.zd-applayout-bar';
// Bars placed from layout-studio/app-layout.json: a bar in the lower half acts like the bottom box, one in the upper half like a header.
// A tall placed bar is a side column (owner's "Nice" layout): its menus open beside it, like the old left column.
const sideBar = (el: Element) => el.matches('.zd-applayout-bar') && el.getBoundingClientRect().height > el.getBoundingClientRect().width * 1.5;
const lowerBar = (el: Element) => el.matches('.zd-applayout-bar') && !sideBar(el) && el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2 > innerHeight / 2;
let origin: HTMLElement | null = null;
const remember = (event: Event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target || target.closest('[role="dialog"]')) return;
  // Owner 2026-11-19: buttons in the top bar of picked-thing controls (pickDock.ts) open their menus from there.
  const dockButton = target.closest<HTMLElement>('.zd-pick-dock button');
  if (dockButton) { origin = dockButton; return; }
  const box = target.closest(BOXES);
  // A button in the placed Tools list closes the list, so its menu opens from the Tools button instead.
  const toolsButton = target.closest('[data-book-menu="tools"]') && target.closest('[data-layout-tools]')?.querySelector<HTMLElement>('[data-testid="layout-tools"]');
  if (box) origin = toolsButton || (target.closest<HTMLElement>('button,[role="slider"],[data-testid]') ?? box as HTMLElement);
};
// Capture before React closes a parent menu. Submenus keep the original toolbar button.
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', remember, true);
  document.addEventListener('click', remember, true);
  document.addEventListener('focusin', remember, true);
  import.meta.hot?.dispose(() => {
    document.removeEventListener('pointerdown', remember, true);
    document.removeEventListener('click', remember, true);
    document.removeEventListener('focusin', remember, true);
  });
}

const visible = (element: Element) => {
  const r = element.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(element).visibility !== 'hidden';
};
export function menuTrigger(fallback = 'top-project'): HTMLElement | null {
  if (origin?.isConnected && visible(origin)) return origin;
  const button = document.querySelector<HTMLElement>(`[data-testid="${fallback}"]`);
  // The header cube is hidden while the placed toolbar is on; its placed Project button stands in.
  if (fallback === 'top-project' && (!button || !visible(button))) return document.querySelector<HTMLElement>('[data-testid="layout-project"]') ?? button;
  return button;
}
function zoomOf(element: HTMLElement): number {
  let zoom = 1;
  for (let el: HTMLElement | null = element; el; el = el.parentElement) zoom *= parseFloat(getComputedStyle(el).zoom) || 1;
  return zoom;
}

/** All coordinates are measured screen pixels, converted to the menu's CSS zoom only at the end. */
export function menuPlace(button: HTMLElement, panel: HTMLElement) {
  const gap = getMenuGap();
  const edge = getMenuEdge();
  const boxes = [...document.querySelectorAll<HTMLElement>(BOXES)].filter(visible);
  const b = button.getBoundingClientRect();
  const box = button.closest<HTMLElement>(BOXES) ?? button;
  const menuId = panel.dataset.bookMenu || panel.getAttribute('data-book-menu') || panel.closest('[data-book-menu]')?.getAttribute('data-book-menu') || '';
  const override = menuId ? getMenuOverride(menuId) : undefined;
  const anchor = (override?.side && override.side !== 'auto') ? b : box.getBoundingClientRect();
  const headers = boxes.filter(el => el.matches('.zd-header-left,.zd-qgroup') || (el.matches('.zd-applayout-bar') && !lowerBar(el) && !sideBar(el)));
  const headerBottom = Math.max(gap, ...headers.map(el => el.getBoundingClientRect().bottom + gap));
  const zoom = zoomOf(panel);
  if (override?.width) {
    const wVal = `${override.width}px`;
    if (panel.style.width !== wVal) panel.style.width = wVal;
  }
  const rect = panel.getBoundingClientRect();
  const content = panel.querySelector<HTMLElement>('.zd-panel-body,.zd-dialog-body,.zd-cm-body,.m-body');
  const natural = content ? rect.height - content.clientHeight * zoom + content.scrollHeight * zoom : rect.height;
  const width = override?.width ? override.width * zoom : rect.width;
  let left = anchor.left;
  let top = anchor.bottom + gap;
  let bottom = innerHeight - edge;
  let side: 'left' | 'right' | 'column' | 'bottom' = 'left';
  let leftOfPuck: DOMRect | null = null;
  const livePuck = [...document.querySelectorAll<HTMLElement>('.zd-puck')].find(visible) ?? null;
  // The gizmo gear (Crown, Collar, Spatial) floats like the Puck: its Transform options open beside it, never over it.
  // Owner 2026-11-19: a menu opened from the top bar of picked-thing controls (pickDock.ts, e.g. the gear's Transform options)
  // opens straight below that bar with the whole screen height below it (beside the gear it got about 100 px and was cut off).
  const pickDock = button.closest<HTMLElement>('.zd-pick-dock');
  const puck = pickDock ? null : button.closest<HTMLElement>('.zd-puck') ?? (panel.matches('[data-testid="gizmo-options"]') ? [...document.querySelectorAll<HTMLElement>('[data-testid="gizmo-options-gear"]')].find(visible) ?? null : null) ?? (panel.matches('[data-testid="puck-options-menu"],[data-testid="gizmo-options"]') ? livePuck : null);
  if (pickDock) {
    const d = pickDock.getBoundingClientRect();
    side = 'bottom';
    left = b.left + b.width / 2 - width / 2;
    top = d.bottom + gap;
    bottom = innerHeight - edge;
  } else if (override?.side === 'above') {
    left = b.left + b.width / 2 - width / 2;
    bottom = anchor.top - gap;
    top = Math.max(edge, bottom - natural);
    side = 'bottom';
  } else if (override?.side === 'below') {
    left = b.left + b.width / 2 - width / 2;
    top = anchor.bottom + gap;
    bottom = Math.min(innerHeight - edge, top + natural);
    side = 'bottom';
  } else if (override?.side === 'left') {
    left = anchor.left - getMenuSideGap() - width;
    top = sideBar(box) ? box.getBoundingClientRect().top + box.getBoundingClientRect().height / 2 - natural / 2 : b.top;
    side = 'column';
  } else if (override?.side === 'right') {
    left = anchor.right + getMenuSideGap();
    top = sideBar(box) ? box.getBoundingClientRect().top + box.getBoundingClientRect().height / 2 - natural / 2 : b.top;
    side = 'right';
  } else if (puck) {
    // The Puck is a floating control: open beside it (left, else right), never over it.
    const p = puck.getBoundingClientRect();
    const room = p.left - getMenuSideGap() - edge;
    side = 'right';
    left = room >= width ? p.left - getMenuSideGap() - width : p.right + getMenuSideGap();
    if (room >= width) leftOfPuck = p;
    bottom = Math.min(innerHeight - edge, p.bottom);
    top = Math.max(edge, bottom - natural);
  } else if (box.matches('.zd-qgroup')) {
    side = 'right'; left = anchor.right - width;
  } else if (box.matches('.zd-qpaint,.zd-qpen,.zd-qhistory')) {
    side = 'column';
    // Use the whole column's right edge, not the icon or the narrower slider face.
    left = Math.max(...boxes.filter(el=>el.matches('.zd-qpaint,.zd-qpen,.zd-qhistory')).map(el=>el.getBoundingClientRect().right)) + gap;
    top = b.top;
  } else if (sideBar(box)) {
    // Beside the column, on the side with more room. Owner 2026-11-14: the menu's middle lines up with the bar's middle.
    const onLeft = anchor.left + anchor.width / 2 < innerWidth / 2;
    side = onLeft ? 'column' : 'right';
    left = onLeft ? anchor.right + getMenuSideGap() : anchor.left - getMenuSideGap() - width;
    // Owner 2026-11-14: the small Brush size and Opacity slider pop-ups open level with the button that was tapped, not centred on the bar.
    top = /^brush-(size|opacity)$/.test(menuId) ? b.top + b.height / 2 - natural / 2 : anchor.top + anchor.height / 2 - natural / 2;
  } else if (box.matches('.zd-qmodes') || lowerBar(box)) {
    side = 'bottom'; left = b.left + b.width / 2 - width / 2;
    bottom = anchor.top - gap;
    top = Math.max(headerBottom, bottom - natural);
  } else if (box.matches('.zd-applayout-bar') && anchor.left + anchor.width / 2 > innerWidth / 2) {
    side = 'right'; left = anchor.right - width;
  } else {
    // Owner approved 2026-10-26: keep the column clear instead of aligning over it.
    left = Math.max(anchor.left, ...boxes.filter(el=>el.matches('.zd-qpaint,.zd-qpen,.zd-qhistory')).map(el=>el.getBoundingClientRect().right + gap));
  }
  if (override?.dx) {
    left += override.dx * zoom;
  }
  if (override?.dy) {
    top += override.dy * zoom;
    bottom += override.dy * zoom;
  }
  // Owner 2026-10-31: every menu keeps the same gap from a side toolbar column as the Tools list does (it opened
  // flush over the left column on a phone). Columns beside the menu's height limit its room; if the room is
  // narrower than the menu, the menu gets narrower.
  const sideGap = getMenuSideGap();
  let minLeft = edge;
  let maxRight = innerWidth - edge;
  const spanTop = top;
  const spanBottom = Math.min(bottom, top + natural);
  // Puck options must not sit over the puck or the picked bar (Copy / Paste): take the room left between them (menu gets narrower).
  if (leftOfPuck) {
    maxRight = Math.min(maxRight, leftOfPuck.left - sideGap);
    const pickBar = document.querySelector<HTMLElement>('[data-book-id="copy-paste-delete-bar.to-ground"]')?.parentElement;
    const pr = pickBar && visible(pickBar) ? pickBar.getBoundingClientRect() : null;
    if (pr && pr.bottom > spanTop && pr.top < spanBottom && pr.left + pr.width / 2 < maxRight) minLeft = Math.max(minLeft, pr.right + sideGap);
  }
  for (const el of boxes.filter(sideBar)) {
    const r = el.getBoundingClientRect();
    if (r.bottom <= spanTop || r.top >= spanBottom) continue;
    if (r.left + r.width / 2 < innerWidth / 2) minLeft = Math.max(minLeft, r.right + sideGap);
    else maxRight = Math.min(maxRight, r.left - sideGap);
  }
  // Owner 2026-11-18: a menu is never squeezed narrower than its own width (words got cut off when a moved bar stood in the
  // middle of the screen). If keeping clear of the bars leaves too little room, the menu uses the whole screen width and sits over them.
  if (maxRight - minLeft < width) { minLeft = edge; maxRight = innerWidth - edge; }
  const maxWidth = Math.max(160, maxRight - minLeft);
  const fitWidth = Math.min(width, maxWidth);
  left = Math.max(minLeft, Math.min(left, maxRight - fitWidth));
  left = Math.max(edge, Math.min(left, innerWidth - fitWidth - edge));
  // Bottom boxes set the available height only if they are actually in the menu's path.
  for (const el of boxes.filter(el=>el.matches('.zd-qmodes') || lowerBar(el))) {
    const r = el.getBoundingClientRect();
    if (r.right > left && r.left < left + width) bottom = Math.min(bottom, r.top - gap);
  }
  // The 3D guide strip (Move handles / Done / Cancel) is in the menu's path too: stop above it, so Done stays tappable.
  if (!box.closest('#paperrocket-guide-control-bar')) {
    for (const guideBar of document.querySelectorAll<HTMLElement>('#paperrocket-guide-control-bar,[data-guide-segments],.zd-selection-bar.zd-qselect')) {
      const gr = visible(guideBar) ? guideBar.getBoundingClientRect() : null;
      if (gr && gr.right > left && gr.left < left + width) bottom = Math.min(bottom, gr.top - gap);
    }
  }
  if (puck) {
    // Stop above the selection strip (Actions) when it is in the menu's path.
    const strip = document.querySelector<HTMLElement>('[data-testid="select-workspace"]')?.parentElement;
    const sr = strip && visible(strip) ? strip.getBoundingClientRect() : null;
    if (sr && sr.right > left && sr.left < left + width) bottom = Math.min(bottom, sr.top - gap);
    top = Math.max(edge, Math.min(top, bottom - natural));
  }
  if (side === 'column' || sideBar(box)) top = Math.max(sideBar(box) ? edge : headerBottom, Math.min(top, bottom - natural));
  const maxHeight = Math.max(0, bottom - top);
  // Whole screen pixels (owner 2026-11-17, sharpness): a menu at left 109.75 draws its words and borders soft.
  const whole = (v: number) => Math.round(v) / zoom;
  return {left: whole(left), top: whole(top), maxHeight: maxHeight / zoom, maxWidth: maxWidth / zoom, side};
}

// Owner 2026-10-30 (Codex F06): while a menu opened from the right toolbar is open, the gizmo hides (it sat under the menu).
const rightMenus = new Set<HTMLElement>();
const rightListeners = new Set<() => void>();
function markRight(panel: HTMLElement, right: boolean) {
  if (right === rightMenus.has(panel)) return;
  if (right) rightMenus.add(panel); else rightMenus.delete(panel);
  rightListeners.forEach((fn) => fn());
}
export function useRightMenuOpen(): boolean {
  return useSyncExternalStore((fn) => { rightListeners.add(fn); return () => { rightListeners.delete(fn); }; }, () => rightMenus.size > 0, () => false);
}

/** Shared lifecycle: follows resizes, moved toolbars, and changing menu content. */
export function useMenuPlace(ref: RefObject<HTMLElement | null>, open: boolean, fallback = 'top-project') {
  useLayoutEffect(() => {
    if (!open) return;
    const panel = ref.current;
    if (!panel) return;
    const trigger = menuTrigger(fallback);
    let frame = 0;
    const place = () => {
      if (document.documentElement.dataset.layout !== 'quiet') {
        panel.removeAttribute('data-menu-placed');
        markRight(panel, false);
        return;
      }
      if (!trigger?.isConnected) return;
      const menuId = panel.dataset.bookMenu || panel.getAttribute('data-book-menu') || panel.closest('[data-book-menu]')?.getAttribute('data-book-menu') || '';
      const override = menuId ? getMenuOverride(menuId) : undefined;
      if (override?.width) {
        const wStr = `${override.width}px`;
        if (panel.style.width !== wStr) panel.style.width = wStr;
      } else if (panel.style.width) {
        panel.style.width = '';
      }
      const p = menuPlace(trigger, panel);
      const values = {'--zd-menu-left':`${p.left}px`,'--zd-menu-top':`${p.top}px`,'--zd-menu-max-height':`${p.maxHeight}px`,'--zd-menu-max-width':`${p.maxWidth}px`};
      for (const [key,value] of Object.entries(values)) if (panel.style.getPropertyValue(key)!==value) panel.style.setProperty(key,value);
      panel.dataset.menuPlaced = p.side;
      markRight(panel, p.side === 'right');
    };
    const schedule = () => {cancelAnimationFrame(frame); frame=requestAnimationFrame(place);};
    place(); schedule();
    const observer = new ResizeObserver(schedule);
    observer.observe(panel);
    panel.querySelectorAll('.zd-panel-body,.zd-dialog-body,.zd-cm-body,.m-body').forEach(el=>{
      observer.observe(el);
      if(el.firstElementChild) observer.observe(el.firstElementChild);
    });
    document.querySelectorAll(BOXES).forEach(el=>observer.observe(el));
    const contents = new MutationObserver(schedule);
    contents.observe(panel,{childList:true,subtree:true});
    window.addEventListener('resize',schedule);
    window.addEventListener(RAIL_MOVED_EVENT,schedule);
    document.addEventListener('scroll',schedule,true);
    return () => {
      cancelAnimationFrame(frame); observer.disconnect(); contents.disconnect();
      window.removeEventListener('resize',schedule);
      window.removeEventListener(RAIL_MOVED_EVENT,schedule);
      document.removeEventListener('scroll',schedule,true);
      panel.removeAttribute('data-menu-placed');
      markRight(panel, false);
      panel.style.width = '';
    };
  },[ref,open,fallback]);
}

// Older helpers from this copy (kept so any remaining callers still work).
export const MENU_BUTTON_GAP = 10;

export const menuTopLine = () => {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;height:0;top:calc(var(--zd-safe-top) + var(--zd-gap) + var(--zd-header-h) + 10px)';
  document.body.appendChild(probe);
  const top = probe.getBoundingClientRect().top;
  probe.remove();
  return top > 0 ? top : 82;
};

export const stripMenuLeft = (buttonRight: number) => buttonRight + MENU_BUTTON_GAP;

/** A floating tray or settings menu that must never cover the selection strip (Actions): lifts it just above the strip when they overlap. */
export function useClearOfActions(getEl: () => HTMLElement | null, deps: unknown[]) {
  useLayoutEffect(() => {
    const el = getEl();
    if (!el) return;
    const fix = () => {
      el.style.translate = '';
      const strip = document.querySelector<HTMLElement>('[data-testid="select-workspace"]')?.parentElement;
      const sr = strip && visible(strip) ? strip.getBoundingClientRect() : null;
      const r = el.getBoundingClientRect();
      if (sr && r.right > sr.left && r.left < sr.right && r.bottom > sr.top && r.top < sr.bottom) {
        el.style.translate = `0 ${-Math.round((r.bottom - sr.top + getMenuGap()) / zoomOf(el))}px`;
      }
    };
    fix();
    const timer = window.setInterval(fix, 300);
    window.addEventListener('resize', fix);
    return () => { window.clearInterval(timer); window.removeEventListener('resize', fix); el.style.translate = ''; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
