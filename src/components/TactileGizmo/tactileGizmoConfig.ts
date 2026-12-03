// Easy-to-edit settings for the Tactile gizmo.
// Colours and look: public/tactile-gizmo/theme.css (edit that file, reload the app).
export const TACTILE_GIZMO_CONFIG = {
  /** Where the gizmo's page lives (inside public/). */
  src: '/tactile-gizmo/tactile-gizmo-v2.html?v=26',
  /** Bump the number after "?v=" above whenever you edit theme.css or the gizmo page, so phones and tablets drop their old copy. */
  /** Size of the gizmo on screen, in pixels. */
  width: 380,
  height: 400,
  /** Overall size of the wheel on screen (1 = full size, 0.8 = a fifth smaller). */
  maxScale: 0.78,
  /** Same, while an option panel is open. */
  panelMaxScale: 1,
  /** Size while one of its option panels is open (taller, so the panel fits). */
  panelWidth: 380,
  panelHeight: 640,
  /** Distance from the bottom right corner of the screen, in pixels. */
  right: 8,
  bottom: 50,
  /** Room to keep clear: above the gizmo (header and top buttons) and on its left (the brush strip), in pixels. */
  topClear: 110,
  leftClear: 90,
  /** It shrinks to fit small screens, but never below this (1 = full size). */
  minScale: 0.5,
  /** How far one gizmo scene unit moves the drawing (1 = same size). */
  unitScale: 0.4,
  /** How strongly the gizmo's camera turns the app's camera (1 = same). */
  orbitScale: 1,
  /** Where the on/off dot sits: pixels from the right edge. */
  dotRight: 156,
} as const;
