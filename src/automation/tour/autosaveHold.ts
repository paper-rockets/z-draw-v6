// While the guided tour (or a demo) draws its own practice picture, autosave must not save it
// over the owner's real drawing. The real drawing is saved first and put back afterwards.
let held = false;

export function holdAutosave(on: boolean): void {
  held = on;
}

export function isAutosaveHeld(): boolean {
  return held;
}
