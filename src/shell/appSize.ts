/**
 * App size (owner 2026-10-25, on every device since 2026-10-26; 80 and 90 added 2026-10-26): 80 / 90 / 100 / 110 / 120 %. A phone lays the app
 * out at a different page width (index.html, phone base 631 since 2026-11-13: 789 / 701 / 631 / 574 / 526 px); a PC or tablet zooms the whole page.
 */
export type AppSize = 80 | 90 | 100 | 110 | 120;
const KEY = 'zd_app_size';

export const readAppSize = (): AppSize => {
  try {
    const n = Number(localStorage.getItem(KEY));
    return n === 80 || n === 90 || n === 110 || n === 120 ? n : 100;
  } catch {
    return 100;
  }
};

/**
 * Bar size (owner 2026-11-30: separate the menu bars' scale from the rest): the side and bottom bars have their own
 * 80 to 120 %. App size is now shown as 'Menu size' (it still sizes everything else). Until a bar size is picked,
 * the bars have the same size as before.
 */
const BAR_KEY = 'zd_bar_size';
export const BAR_SIZE_EVENT = 'zd:bar-size';

export const readBarSize = (): AppSize => {
  try {
    const n = Number(localStorage.getItem(BAR_KEY));
    return n === 80 || n === 90 || n === 100 || n === 110 || n === 120 ? n : readAppSize();
  } catch {
    return readAppSize();
  }
};

export const writeBarSize = (size: AppSize) => {
  try { localStorage.setItem(BAR_KEY, String(size)); } catch { /* private window: size lasts this visit only */ }
  window.dispatchEvent(new Event(BAR_SIZE_EVENT));
  // Open menus move to stay beside their button.
  [60, 200, 500].forEach(ms => window.setTimeout(() => window.dispatchEvent(new Event('resize')), ms));
};

/** How much the bars differ from the size everything else has. */
export const barFactor = (): number => readBarSize() / readAppSize();

export const writeAppSize = (size: AppSize) => {
  // Changing Menu size must not carry the bars with it: keep the size they have now.
  try { if (!localStorage.getItem(BAR_KEY)) localStorage.setItem(BAR_KEY, String(readAppSize())); } catch { /* storage unavailable */ }
  try { localStorage.setItem(KEY, String(size)); } catch { /* private window: size lasts this visit only */ }
  (window as Window & { zdApplyPageWidth?: () => void }).zdApplyPageWidth?.();
  // Owner 2026-11-17: an open menu kept its old place when App size changed (the bars move a moment after the zoom).
  // Tell the open menus again once the bars have settled, so they sit beside their button at the new size.
  [60, 200, 500].forEach(ms => window.setTimeout(() => window.dispatchEvent(new Event('resize')), ms));
};
