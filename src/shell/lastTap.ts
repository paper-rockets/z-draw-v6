/**
 * Where the last tap landed, so a pop-up menu opens on the same side as the button that opened it.
 * Installed from main.tsx: menus load on first use, after the tap that opened them.
 */
let lastTap = { x: 0, at: -Infinity };

export const installLastTapTracker = (): void => {
  window.addEventListener('pointerdown', (event) => { lastTap = { x: event.clientX, at: performance.now() }; }, true);
};

/** Side of the screen of a tap in the last few seconds (a slow phone may take a moment to load the menu). */
export const sideOfLastTap = (): 'left' | 'right' =>
  performance.now() - lastTap.at < 4000 && lastTap.x > window.innerWidth / 2 ? 'right' : 'left';
