import { useCallback, useRef, useState } from 'react';
import { StudioEngine } from '../../core/studioEngine';
import { BrushSettings, Layer, ProjectSaveData, SavedProjectSession, SymmetryMode, ToolType } from '../../types';
import { PointerVisualState } from '../types';
import { CURATED_BRUSHES, applyCuratedBrush } from '../../presets/curatedBrushes';
import { closeSheet } from '../../components/studio/panelStore';
import { HistoryCarry } from '../../core/historyCarry';
import { holdAutosave } from './autosaveHold';
import { TourCaption, TourDirector, TourStopped, isShown } from './tourDirector';
import { TourStep } from './tourSteps';
import { BASICS_STEPS } from './basicsTour';

export interface GuidedTourDeps {
  engine: StudioEngine | null;
  projectName: string;
  getLayers: () => Layer[];
  getActiveLayer: () => Layer;
  getActiveLayerId: () => string;
  setActiveLayerId: (id: string) => void;
  getTool: () => ToolType;
  setTool: (tool: ToolType) => void;
  getBrushSettings: () => BrushSettings;
  setBrushSettings: (fn: (prev: BrushSettings) => BrushSettings) => void;
  getSymmetry: () => SymmetryMode;
  setSymmetry: (s: SymmetryMode) => void;
  /** The app's own "open a saved drawing" path, so layers, lights and names come back too. */
  loadSession: (session: SavedProjectSession) => Promise<void>;
  flushAutoSave: () => Promise<void>;
  closeAllModals: () => void;
}

interface WorkSnapshot {
  project: ProjectSaveData;
  activeLayerId: string;
  tool: ToolType;
  brush: BrushSettings;
  symmetry: SymmetryMode;
  /** Undo / Redo as it was; reloading the drawing alone would lose it. */
  history: HistoryCarry;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Plays the guided tour on a clean canvas and then puts the owner's drawing back exactly as it was.
 * protectWork() gives the same safety to anything else that draws its own picture (the older demos).
 */
export function useGuidedTour(deps: GuidedTourDeps) {
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const directorRef = useRef<TourDirector | null>(null);
  const [active, setActive] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [caption, setCaption] = useState<TourCaption | null>(null);
  const [spot, setSpot] = useState<Element | null>(null);
  const [pointer, setPointer] = useState<PointerVisualState | null>(null);
  const [step, setStep] = useState(0);
  const [total, setTotal] = useState(BASICS_STEPS.length);

  /** Saves the real drawing, pauses autosave, and returns the function that brings it all back. */
  const protectWork = useCallback(async (): Promise<() => Promise<void>> => {
    const d = depsRef.current;
    const engine = d.engine;
    if (!engine) return async () => {};
    await d.flushAutoSave();
    const snap: WorkSnapshot = {
      project: engine.exportProjectData(d.projectName, d.getLayers()),
      activeLayerId: d.getActiveLayerId(),
      tool: d.getTool(),
      brush: { ...d.getBrushSettings() },
      symmetry: d.getSymmetry(),
      history: engine.keepHistory(),
    };
    holdAutosave(true);
    let restored = false;
    return async () => {
      if (restored) return;
      restored = true;
      const now = depsRef.current;
      try {
        closeSheet();
        engine.cancelStroke();
        await now.loadSession({
          id: 'guided-tour-restore',
          name: snap.project.name || now.projectName,
          timestamp: Date.now(),
          strokeCount: snap.project.strokes?.length ?? 0,
          layerCount: snap.project.layers?.length ?? 0,
          projectData: snap.project,
        });
        engine.putHistoryBack(snap.history);
        if (snap.project.layers?.some((l) => l.id === snap.activeLayerId)) now.setActiveLayerId(snap.activeLayerId);
        now.setTool(snap.tool);
        now.setBrushSettings(() => snap.brush);
        now.setSymmetry(snap.symmetry);
      } finally {
        holdAutosave(false);
      }
    };
  }, []);

  const stop = useCallback(() => directorRef.current?.stop(), []);
  const skip = useCallback(() => directorRef.current?.skip(), []);

  /** Plays the tour, or another drawing made of the same kind of steps (for example the coffee cup). */
  const start = useCallback(async (script: TourStep[] = BASICS_STEPS) => {
    const d = depsRef.current;
    const engine = d.engine;
    if (!engine || directorRef.current) return;
    closeSheet();
    d.closeAllModals();
    const restore = await protectWork();

    const director = new TourDirector({
      engine,
      setTool: (t) => depsRef.current.setTool(t),
      getBrushSettings: () => depsRef.current.getBrushSettings(),
      getActiveLayer: () => depsRef.current.getActiveLayer(),
      getSymmetry: () => depsRef.current.getSymmetry(),
      setBrushSettings: (fn) => depsRef.current.setBrushSettings(fn),
      setSymmetry: (mode) => depsRef.current.setSymmetry(mode),
      onPointer: setPointer,
      onSpot: setSpot,
      onCaption: setCaption,
    });
    directorRef.current = director;
    setActive(true);
    setFinishing(false);

    // A clean practice canvas with an everyday brush, so the tour looks the same for everyone.
    engine.clearAllStrokes();
    engine.resetCamera(true);
    d.setSymmetry('none');
    d.setTool('brush');
    const flat = CURATED_BRUSHES.find((b) => b.id === 'streamline_ink');
    d.setBrushSettings((prev) => ({ ...(flat ? applyCuratedBrush(flat, prev) : prev), color: '#3f8f4a', opacity: 1 }));
    await sleep(250);

    // Steps whose button is not on this screen size (for example Export on a phone) are left out.
    const steps = script.filter(
      (s) => !s.needs || Array.from(document.querySelectorAll(`[data-testid="${s.needs}"]`)).some((el) => isShown(el))
    );
    setTotal(steps.length);
    try {
      for (let i = 0; i < steps.length; i++) {
        director.beginStep();
        setStep(i + 1);
        setCaption({ title: steps[i].title, text: steps[i].text });
        try {
          await steps[i].run(director);
        } catch (err) {
          if (err instanceof TourStopped) throw err;
          console.warn('Guided tour step failed, moving on:', steps[i].id, err);
        }
      }
    } catch (err) {
      if (!(err instanceof TourStopped)) console.warn('Guided tour ended early:', err);
    } finally {
      setFinishing(true);
      setSpot(null);
      setPointer(null);
      closeSheet();
      try {
        await restore();
      } catch (err) {
        console.error('Guided tour could not put the drawing back:', err);
      }
      directorRef.current = null;
      setActive(false);
      setFinishing(false);
      setCaption(null);
    }
  }, [protectWork]);

  return { active, finishing, caption, spot, pointer, step, total, start, stop, skip, protectWork };
}
