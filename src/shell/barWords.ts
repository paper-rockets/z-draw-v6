/** Words under the bar buttons (owner 2026-11-17): on by default, Settings > Look > Button names turns them off. */
// New key 2026-12-02 (owner: names were off in one browser, "Yes, names"): an old saved "off" is forgotten, so names show again everywhere.
const KEY = 'zd.bar.words.v2';

export const readBarWords = (): boolean => {
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
};

/** Marks the page so layoutToolbar.css shows or hides the words. */
export const applyBarWords = (): void => {
  document.documentElement.dataset.barWords = readBarWords() ? 'on' : 'off';
};

export const writeBarWords = (on: boolean): void => {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* not remembered */ }
  applyBarWords();
  // The bars are a little taller with names on (room under the last word): place them again.
  window.dispatchEvent(new Event('resize'));
};
