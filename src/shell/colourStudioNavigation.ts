export const APPLY_COLOUR_EVENT = 'zd:apply-colour';
export const OPEN_COLOUR_EVENT = 'zd:open-colour';
// 'brushes' opens the object brushes on their own, from the Brush menu (Codex F05).
export type ColourSection = 'colour' | 'harmony' | 'brushes';
let pendingSection: ColourSection | null = null;

/** Older menu links use the same colour panel, including when it is lazy loaded. */
export function openColourStudio(section: ColourSection = 'colour') {
  pendingSection = section;
  window.dispatchEvent(new CustomEvent(OPEN_COLOUR_EVENT));
}

export function takeColourSection(): ColourSection | null {
  const section = pendingSection;
  pendingSection = null;
  return section;
}
