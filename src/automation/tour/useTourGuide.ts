import { useCallback, useEffect, useRef, useState } from 'react';
import { PointerVisualState } from '../types';
import { CURATED_BRUSHES, applyCuratedBrush } from '../../presets/curatedBrushes';
import { closeSheet } from '../../components/studio/panelStore';
import { TourCaption, TourDirector, TourStopped, isShown } from './tourDirector';
import type { GuidedTourDeps } from './useGuidedTour';
import { TOUR_CHAPTERS, SampleStep, TourChapter, TryIt } from './chapters';
import { closeAll, findButton, pointAt, selectorOf } from './chapters/types';

export type TourView = 'picker' | 'playing' | 'done';
export type TourPhase = 'show' | 'try' | 'ok';

export interface TourState {
  /** True while the tour (the chapter list, a chapter or the done card) is on the screen. */
  open: boolean;
  /** "Try it yourself": after each move is shown, it is the watcher's turn. */
  tryIt: boolean;
  view: TourView;
  chapter: number;
  step: number;
  /** The steps of the playing chapter that are on this screen. */
  steps: SampleStep[];
  phase: TourPhase;
  caption: TourCaption | null;
  /** Ids of the chapters played to the end. */
  done: string[];
  closing: boolean;
}

const DONE_KEY = 'zd.tour.done';
const TRY_KEY = 'zd.tour.tryIt';

/** Finished chapter ids, remembered across reloads. Storage can throw, so the page works without it. */
function loadDone(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function loadTryIt(): boolean {
  try {
    return localStorage.getItem(TRY_KEY) !== '0';
  } catch {
    return true;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage is blocked: the tour still works, it just forgets */
  }
}

const IDLE: TourState = { open: false, tryIt: true, view: 'picker', chapter: 0, step: 0, steps: [], phase: 'show', caption: null, done: [], closing: false };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The steps of a chapter whose button is on this screen (a phone has fewer buttons than a PC). */
export const stepsOnScreen = (chapter: TourChapter): SampleStep[] =>
  chapter.steps.filter((s) => !s.needs || findButton(s.needs) !== null);

/**
 * Guided tour (2026-11-22): a chapter list and a way to play each chapter, on the tour player
 * (TourDirector), so the real buttons are pressed and real lines are drawn. With "Try it yourself"
 * on, the watcher does each move after it is shown. The owner's drawing is put away when the tour
 * opens and comes back when it closes.
 */
export function useTourGuide(deps: GuidedTourDeps, protectWork: () => Promise<() => Promise<void>>) {
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const protectRef = useRef(protectWork);
  protectRef.current = protectWork;
  const restoreRef = useRef<(() => Promise<void>) | null>(null);
  const directorRef = useRef<TourDirector | null>(null);
  const skipTryRef = useRef(false);
  const [state, setState] = useState<TourState>(() => ({ ...IDLE, tryIt: loadTryIt(), done: loadDone() }));
  const stateRef = useRef(state);
  stateRef.current = state;
  const [spot, setSpot] = useState<Element | null>(null);
  const [pointer, setPointer] = useState<PointerVisualState | null>(null);

  const openTour = useCallback(async () => {
    const d = depsRef.current;
    if (!d.engine || restoreRef.current) return;
    // Same as the old tour: put away any open menu or window, so none stays under the chapter list.
    closeSheet();
    d.closeAllModals();
    await closeAll();
    restoreRef.current = await protectRef.current();
    setState((s) => ({ ...IDLE, tryIt: s.tryIt, done: s.done, open: true }));
  }, []);

  const close = useCallback(async () => {
    if (!restoreRef.current || directorRef.current) return;
    setState((s) => ({ ...s, closing: true }));
    try {
      await restoreRef.current();
    } catch (err) {
      console.error('Guided tour could not put the drawing back:', err);
    }
    restoreRef.current = null;
    setState((s) => ({ ...IDLE, tryIt: s.tryIt, done: s.done }));
  }, []);

  /** Waits until the watcher has done the move themself. False when they pressed Skip. */
  const waitForUser = async (tryIt: TryIt, director: TourDirector): Promise<boolean> => {
    const engine = director.engine;
    const count0 = engine.getStrokeCount();
    let cam0 = engine.getCameraSpherical();
    // The shown move may still be easing out. Take the starting view only once the camera rests,
    // or the leftover glide would count as the watcher's own turn. It stops following the camera
    // the moment the watcher touches the screen or rolls the wheel, so a quick try still counts.
    if (tryIt.kind === 'turn' || tryIt.kind === 'zoom') {
      let touched = false;
      const onTouch = () => { touched = true; };
      document.addEventListener('pointerdown', onTouch, true);
      document.addEventListener('wheel', onTouch, { capture: true, passive: true });
      try {
        for (let i = 0; i < 12 && !touched; i++) {
          await director.wait(120);
          if (touched) break;
          const c = engine.getCameraSpherical();
          const still = Math.abs(c.theta - cam0.theta) < 0.004 && Math.abs(c.phi - cam0.phi) < 0.004 && Math.abs(c.radius / cam0.radius - 1) < 0.004;
          cam0 = c;
          if (still) break;
        }
      } finally {
        document.removeEventListener('pointerdown', onTouch, true);
        document.removeEventListener('wheel', onTouch, true);
      }
    }
    let tapped = false;
    const onClick = (e: Event) => {
      const t = e.target as Element | null;
      if (tryIt.kind === 'tap' && t?.closest?.(selectorOf(tryIt.target))) tapped = true;
    };
    // Erasing can leave the number of lines the same, so it counts once the eraser was rubbed on the sheet.
    let rubbed = false;
    const onUp = (e: Event) => {
      const t = e.target as Element | null;
      if (tryIt.kind === 'erase' && depsRef.current.getTool() === 'eraser' && t?.closest?.('[data-zd-canvas]')) rubbed = true;
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('pointerup', onUp, true);
    try {
      for (;;) {
        await director.wait(120);
        if (skipTryRef.current) return false;
        const cam = engine.getCameraSpherical();
        if (tryIt.kind === 'tap' && tapped) return true;
        if (tryIt.kind === 'erase' && rubbed) return true;
        if (tryIt.kind === 'strokes' && engine.getStrokeCount() !== count0) return true;
        if (tryIt.kind === 'turn' && (Math.abs(cam.theta - cam0.theta) > 0.25 || Math.abs(cam.phi - cam0.phi) > 0.15)) return true;
        if (tryIt.kind === 'zoom' && Math.abs(cam.radius / cam0.radius - 1) > 0.08) return true;
      }
    } finally {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('pointerup', onUp, true);
    }
  };

  const play = useCallback(async (index: number) => {
    const d = depsRef.current;
    const engine = d.engine;
    const chapter = TOUR_CHAPTERS[index];
    const tryIt = stateRef.current.tryIt;
    if (!engine || !chapter || !stateRef.current.open || directorRef.current || !restoreRef.current) return;

    const director = new TourDirector({
      engine,
      setTool: (t) => depsRef.current.setTool(t),
      getBrushSettings: () => depsRef.current.getBrushSettings(),
      getActiveLayer: () => depsRef.current.getActiveLayer(),
      getSymmetry: () => depsRef.current.getSymmetry(),
      setBrushSettings: (fn) => depsRef.current.setBrushSettings(fn),
      setSymmetry: (m) => depsRef.current.setSymmetry(m),
      onPointer: setPointer,
      onSpot: setSpot,
      onCaption: () => {},
    });
    directorRef.current = director;

    // Every chapter starts from the same clean sheet, so chapters do not depend on each other.
    engine.clearAllStrokes();
    engine.resetCamera(true);
    d.setSymmetry('none');
    d.setTool('brush');
    const flat = CURATED_BRUSHES.find((b) => b.id === 'streamline_ink');
    d.setBrushSettings((prev) => ({ ...(flat ? applyCuratedBrush(flat, prev) : prev), color: '#3f8f4a', solidColor: '#3f8f4a', size: 0.06, opacity: 1 }));

    const steps = stepsOnScreen(chapter);
    setState((s) => ({ ...s, view: 'playing', chapter: index, step: 0, steps, phase: 'show', caption: { title: chapter.title, text: chapter.blurb } }));
    await sleep(300);

    let finished = false;
    try {
      director.beginStep();
      await director.wait(900);
      if (chapter.setup) await chapter.setup(director);
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        director.beginStep();
        skipTryRef.current = false;
        setState((s) => ({ ...s, step: i, phase: 'show', caption: { title: step.title, text: step.text } }));
        try {
          if (tryIt && step.tryIt) {
            // Watch: a button is only pointed at (unless the step asks to be watched first);
            // a move on the sheet is played once.
            if (step.tryIt.kind !== 'tap' || step.watchFirst) await step.show(director);
            if (step.beforeTry) await step.beforeTry(director);
            if (step.tryIt.kind === 'tap') await pointAt(director, step.tryIt.target);
            director.beginStep();
            if (step.tryIt.kind !== 'tap') {
              setSpot(null);
              director.hidePointer();
            }
            setState((s) => ({ ...s, phase: 'try', caption: { title: step.title, text: step.tryText ?? step.text } }));
            const didIt = await waitForUser(step.tryIt, director);
            setSpot(null);
            director.hidePointer();
            if (didIt) {
              setState((s) => ({ ...s, phase: 'ok' }));
              await director.wait(1500);
            }
            await step.after?.(director);
          } else {
            await step.show(director);
          }
        } catch (err) {
          if (err instanceof TourStopped) throw err;
          console.warn('Guided tour step failed, moving on:', step.id, err);
        }
      }
      finished = true;
    } catch (err) {
      if (!(err instanceof TourStopped)) console.warn('Guided tour ended early:', err);
    } finally {
      directorRef.current = null;
      setSpot(null);
      setPointer(null);
      await closeAll();
      const newDone = finished && !stateRef.current.done.includes(chapter.id) ? [...stateRef.current.done, chapter.id] : stateRef.current.done;
      if (newDone !== stateRef.current.done) save(DONE_KEY, JSON.stringify(newDone));
      setState((s) => ({ ...s, view: finished ? 'done' : 'picker', caption: null, phase: 'show', done: newDone }));
    }
  }, []);

  /** Next: fast-forwards the move being shown, or gives up on the watcher's turn. */
  const next = useCallback(() => {
    if (stateRef.current.phase === 'try') skipTryRef.current = true;
    else directorRef.current?.skip();
  }, []);

  /** Stop: ends the chapter and goes back to the chapter list. */
  const stop = useCallback(() => directorRef.current?.stop(), []);
  const toPicker = useCallback(() => setState((s) => (s.view === 'done' ? { ...s, view: 'picker' } : s)), []);

  /** Turns "Try it yourself" on or off, and remembers it. */
  const setTryIt = useCallback((on: boolean) => {
    save(TRY_KEY, on ? '1' : '0');
    setState((s) => ({ ...s, tryIt: on }));
  }, []);

  // Tests: window.__ZD_TOUR__.open(). The address ?tour=1 opens the chapter list once the app is ready.
  const ready = !!deps.engine;
  useEffect(() => {
    if (!ready) return;
    (window as any).__ZD_TOUR__ = { open: openTour, close, setTryIt };
    if (new URLSearchParams(window.location.search).get('tour') !== '1') return;
    const timer = setTimeout(() => void openTour(), 1200);
    return () => clearTimeout(timer);
  }, [ready, openTour, close, setTryIt]);

  return { ...state, spot, pointer, openTour, close, play, next, stop, toPicker, setTryIt };
}

export type TourGuide = ReturnType<typeof useTourGuide>;
