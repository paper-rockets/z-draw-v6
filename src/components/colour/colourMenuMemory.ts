// Owner 2026-11-20 ('can it remember last selected tab for 10-20 seconds?'): the Colour menu keeps where you were
// (tab, Painted / Lit, the group of each, More open) for 20 seconds after it closes. Opened again within that time it
// comes back the same; later it opens fresh (Colour page, small) as before.
export const COLOUR_MENU_REMEMBER_MS = 20_000;

export const colourMenuMemory: {
  closedAt: number;
  collection?: string;
  groupByKind?: Record<string, string>;
  more?: boolean;
} = { closedAt: 0 };

/** True when the menu closed less than 20 seconds ago. */
export const colourMenuRemembered = (): boolean => colourMenuMemory.closedAt > 0 && Date.now() - colourMenuMemory.closedAt < COLOUR_MENU_REMEMBER_MS;
