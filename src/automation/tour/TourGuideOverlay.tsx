import React, { useEffect } from 'react';
import { Cursor, FlipHorizontal, FloppyDisk, HandPointing, HandTap, Note, PlayCircle, PlusCircle, Stack, Sun } from '@phosphor-icons/react';
import { useSpotLayout } from './GuidedTourOverlay';
import { TOUR_CHAPTERS, TourChapter } from './chapters';
import { stepsOnScreen, type TourGuide } from './useTourGuide';
import './tourGuide.css';

/** Guided tour: the chapter list, a playing chapter and the done card, in the house look. */

const PAD = 8;
const EDGE = 12;
const GAP = 16;
const CARD_H = 200;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

type Layout = ReturnType<typeof useSpotLayout>;
type Box = NonNullable<Layout>['rect'];

/**
 * Settings > Look > App size (80 to 120 %) zooms the whole page on a PC or tablet (index.html sets
 * zoom on the page). Buttons are measured in screen pixels, but the tour draws inside the zoomed
 * page, so every measured place is divided by the zoom before the ring, dim, hand or card use it.
 * Without this the ring missed the button at any App size other than 100 %.
 */
const pageZoom = () => parseFloat(document.documentElement.style.zoom) || 1;

const unzoomBox = (b: Box, z: number): Box => ({
  left: b.left / z,
  top: b.top / z,
  right: b.right / z,
  bottom: b.bottom / z,
  width: b.width / z,
  height: b.height / z,
});

const unzoomLayout = (layout: Layout, z: number): Layout =>
  layout && z !== 1 ? { rect: unzoomBox(layout.rect, z), clear: unzoomBox(layout.clear, z) } : layout;

/**
 * Where the card goes: under or over the lit-up button and its open menu, else beside them,
 * so the card never sits on the thing it is talking about (unless the screen has no room left).
 * Works in the zoomed page's own units (see pageZoom).
 */
function placeCard(layout: Layout, z: number): React.CSSProperties {
  const vw = window.innerWidth / z;
  const vh = window.innerHeight / z;
  const width = Math.min(300, vw - EDGE * 2);
  if (!layout) return { width, left: (vw - width) / 2, top: 64 };
  const { rect, clear } = layout;
  const left = clamp(rect.left + rect.width / 2 - width / 2, EDGE, vw - width - EDGE);
  const above = clear.top;
  const below = vh - clear.bottom;
  const need = CARD_H + GAP + EDGE;
  if (Math.max(above, below) >= need) return above > below ? { width, left, bottom: vh - clear.top + GAP } : { width, left, top: clear.bottom + GAP };
  const top = clamp(rect.top, EDGE, vh - CARD_H - EDGE);
  if (vw - clear.right >= width + GAP + EDGE) return { width, left: clear.right + GAP, top };
  if (clear.left >= width + GAP + EDGE) return { width, left: clear.left - GAP - width, top };
  return above > below ? { width, left, top: EDGE } : { width, left, bottom: EDGE };
}

/** Small looping pictures on the chapter cards: each one moves the way its chapter does. */
const ART_ICONS = { sheet: Note, add: PlusCircle, select: Cursor, layers: Stack, light: Sun, mirror: FlipHorizontal, save: FloppyDisk, moves: HandTap, show: PlayCircle };

const ChapterArt: React.FC<{ kind: TourChapter['art'] }> = ({ kind }) => {
  if (kind === 'draw') {
    return (
      <svg viewBox="0 0 120 72" className="zt-art-svg" aria-hidden="true">
        <path className="zt-art-line zt-art-draw" pathLength={100} d="M12 48 C 30 12, 44 12, 58 38 S 88 64, 108 22" />
        <circle className="zt-art-pen" r="5" />
      </svg>
    );
  }
  if (kind === 'brush') {
    return (
      <svg viewBox="0 0 120 72" className="zt-art-svg" aria-hidden="true">
        <path className="zt-art-line zt-art-b1" pathLength={100} d="M14 20 C 40 8, 70 30, 106 16" />
        <path className="zt-art-line zt-art-b2" pathLength={100} d="M14 38 C 40 26, 70 48, 106 34" />
        <path className="zt-art-line zt-art-b3" pathLength={100} d="M14 58 C 40 46, 70 66, 106 54" />
      </svg>
    );
  }
  // Chapters without a moving picture yet show a plain icon (the moving ones come with the menu kit tile).
  if (kind !== 'look') {
    const Icon = ART_ICONS[kind];
    return <span className="zt-art-icon" aria-hidden="true"><Icon size={36} weight="regular" /></span>;
  }
  return (
    <svg viewBox="0 0 120 72" className="zt-art-svg" aria-hidden="true">
      <ellipse className="zt-art-orbit" cx="60" cy="38" rx="46" ry="14" />
      <g className="zt-art-turn">
        <path className="zt-art-line" d="M46 50 L46 24 L60 16 L74 24 L74 50 L60 58 Z M46 24 L60 32 L74 24 M60 32 L60 58" />
      </g>
      <circle className="zt-art-eye" r="4.5" />
    </svg>
  );
};

/** A tick that draws itself, with a ring of dots flying out. */
const Tick: React.FC<{ small?: boolean }> = ({ small }) => (
  <span className={`zt-tick${small ? ' zt-tick-small' : ''}`} aria-hidden="true">
    <svg viewBox="0 0 48 48">
      <circle className="zt-tick-ring" cx="24" cy="24" r="20" pathLength={100} />
      <path className="zt-tick-mark" pathLength={100} d="M14 25 L21 32 L34 17" />
    </svg>
    {!small && Array.from({ length: 8 }, (_, i) => <i key={i} style={{ ['--zt-turn' as string]: `${i * 45}deg` }} />)}
  </span>
);

const Picker: React.FC<{ t: TourGuide }> = ({ t }) => {
  const firstOpen = Math.max(0, TOUR_CHAPTERS.findIndex((c) => !t.done.includes(c.id)));
  const allDone = t.done.length >= TOUR_CHAPTERS.length;
  return (
    <>
      <div className="zt-scrim" />
      <section className="zt-sheet" data-testid="tourguide-picker">
        <header className="zt-sheet-head">
          <div className="zt-h" role="heading" aria-level={2}><span className="zt-mark">Guided tour</span></div>
          <p className="zt-sub">
            {t.closing
              ? 'Putting your drawing back.'
              : t.tryIt
                ? 'Pick a chapter. Watch the move, then try it yourself.'
                : 'Pick a chapter and watch it play on the real tools.'}
          </p>
        </header>
        <ol className="zt-chapters">
          {TOUR_CHAPTERS.map((c, i) => {
            const done = t.done.includes(c.id);
            return (
              <li key={c.id} className={`zt-li${done ? ' is-done' : ''}${i === firstOpen && !allDone ? ' is-next' : ''}`} style={{ ['--zt-i' as string]: i }}>
                <button type="button" className="zt-chapter" data-testid={`tourguide-chapter-${c.id}`} disabled={t.closing} onClick={() => void t.play(i)}>
                  <span className="zt-art"><ChapterArt kind={c.art} /></span>
                  <span className="zt-num">{done ? <Tick small /> : i + 1}</span>
                  <span className="zt-ch-words">
                    <span className="zt-ch-title">{c.title}</span>
                    <span className="zt-ch-blurb">{c.blurb}</span>
                    <span className="zt-ch-meta">{done ? 'Done' : `${stepsOnScreen(c).length} steps`}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <footer className="zt-foot">
          <button type="button" className="zt-btn zt-try" data-testid="tourguide-try" aria-pressed={t.tryIt} disabled={t.closing} onClick={() => t.setTryIt(!t.tryIt)}>
            {t.tryIt ? 'Try it yourself: on' : 'Try it yourself: off'}
          </button>
          <button type="button" className="zt-btn" data-testid="tourguide-close" disabled={t.closing} onClick={() => void t.close()}>
            Close
          </button>
          <button type="button" className="zt-btn zt-btn-main" data-testid="tourguide-start" disabled={t.closing} onClick={() => void t.play(allDone ? 0 : firstOpen)}>
            {allDone ? 'Play again' : t.done.length ? 'Continue' : 'Start'}
          </button>
        </footer>
      </section>
    </>
  );
};

const Done: React.FC<{ t: TourGuide }> = ({ t }) => {
  const chapter = TOUR_CHAPTERS[t.chapter];
  const hasNext = t.chapter + 1 < TOUR_CHAPTERS.length;
  return (
    <>
      <div className="zt-scrim" />
      <section className="zt-sheet zt-done" data-testid="tourguide-done">
        <Tick />
        <div className="zt-h" role="heading" aria-level={2}>{chapter.title}: done</div>
        <p className="zt-sub">{hasNext ? `Next: ${TOUR_CHAPTERS[t.chapter + 1].title}.` : 'That was the last chapter.'}</p>
        <footer className="zt-foot">
          <button type="button" className="zt-btn" data-testid="tourguide-chapters" onClick={t.toPicker}>
            Chapters
          </button>
          {hasNext ? (
            <button type="button" className="zt-btn zt-btn-main" data-testid="tourguide-next-chapter" onClick={() => void t.play(t.chapter + 1)}>
              Next chapter
            </button>
          ) : (
            <button type="button" className="zt-btn zt-btn-main" data-testid="tourguide-finish" onClick={() => void t.close()}>
              Finish
            </button>
          )}
        </footer>
      </section>
    </>
  );
};

const Playing: React.FC<{ t: TourGuide }> = ({ t }) => {
  const z = pageZoom();
  const layout = unzoomLayout(useSpotLayout(t.spot), z);
  const cardStyle = placeCard(layout, z);
  const chapter = TOUR_CHAPTERS[t.chapter];
  const trying = t.phase === 'try';
  // The hand's place comes from screen pixels too.
  const p = t.pointer && z !== 1
    ? {
        ...t.pointer,
        x: t.pointer.x / z,
        y: t.pointer.y / z,
        secondaryTouch: t.pointer.secondaryTouch ? { ...t.pointer.secondaryTouch, x: t.pointer.secondaryTouch.x / z, y: t.pointer.secondaryTouch.y / z } : t.pointer.secondaryTouch,
      }
    : t.pointer;
  // The lit-up area: the button, and any menu it opened.
  const lit = layout?.clear ?? null;
  const rect = layout?.rect ?? null;
  return (
    <>
      {/* While a move is shown, stray taps are caught. On the watcher's turn the app is free. */}
      {!trying && <div className="zt-block" onPointerDown={(e) => e.preventDefault()} />}
      {lit && (
        <div className={`zt-hole${trying ? ' is-free' : ''}`} style={{ left: lit.left - PAD, top: lit.top - PAD, width: lit.width + PAD * 2, height: lit.height + PAD * 2 }} />
      )}
      {rect && (
        <div className={`zt-ring${trying ? ' is-try' : ''}`} style={{ left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }} />
      )}
      {p?.visible && (
        <>
          <div className={`zt-ptr${p.isDown ? ' is-down' : ''}${trying ? ' is-bob' : ''}`} style={{ transform: `translate(${p.x}px, ${p.y}px)` }}>
            {p.ripple && <i key={p.rippleKey} className="zt-tap" />}
            <span className="zt-hand zt-hand-e">
              <HandPointing size={40} weight="fill" className="zt-hand-fill" />
              <HandPointing size={40} weight="regular" className="zt-hand-line" />
            </span>
          </div>
          {p.secondaryTouch && (
            <div className="zt-ptr is-down" style={{ transform: `translate(${p.secondaryTouch.x}px, ${p.secondaryTouch.y}px)` }}>
              <i className="zt-dot" />
            </div>
          )}
        </>
      )}
      {t.caption && (
        <section
          key={`${t.step}-${t.phase === 'show' ? 'show' : 'turn'}`}
          className={`zt-card zt-phase-${t.phase}`}
          style={cardStyle}
          data-testid="tourguide-card"
        >
          <div className="zt-card-top">
            <span className="zt-chip">{chapter.title}</span>
            {t.tryIt && t.steps[t.step]?.tryIt && <span className="zt-turn">{t.phase === 'show' ? 'Watch' : t.phase === 'try' ? 'Your turn' : 'Well done'}</span>}
          </div>
          <div className="zt-card-title" role="heading" aria-level={3}><span className="zt-mark">{t.caption.title}</span></div>
          <p className="zt-card-text">{t.caption.text}</p>
          <div className="zt-progress" data-testid="tourguide-progress" aria-label={`Step ${t.step + 1} of ${t.steps.length}`}>
            {t.steps.map((s, i) => (
              <i key={s.id} className={i < t.step || (i === t.step && t.phase === 'ok') ? 'is-done' : i === t.step ? 'is-now' : ''} />
            ))}
          </div>
          {t.phase === 'ok' ? (
            <div className="zt-foot"><Tick /></div>
          ) : (
            <div className="zt-foot">
              <button type="button" className="zt-btn" data-testid="tourguide-stop" onClick={t.stop}>
                Stop
              </button>
              <button type="button" className="zt-btn zt-btn-main" data-testid="tourguide-next" onClick={t.next}>
                {trying ? 'Skip' : 'Next'}
              </button>
            </div>
          )}
        </section>
      )}
    </>
  );
};

export const TourGuideOverlay: React.FC<{ t: TourGuide }> = ({ t }) => {
  const { open, view, stop, close } = t;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (view === 'playing') stop();
      else void close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, view, stop, close]);

  if (!open) return null;
  // What the watcher has to do now: the test reads it from the root element.
  const tryIt = view === 'playing' && t.phase === 'try' ? t.steps[t.step]?.tryIt : undefined;
  return (
    <div
      className="zt zt-e"
      role="dialog"
      aria-label="Guided tour"
      aria-live="polite"
      data-testid="tourguide"
      data-view={view}
      data-phase={t.phase}
      data-try-kind={tryIt?.kind}
      data-try-target={tryIt?.kind === 'tap' ? tryIt.target : undefined}
    >
      {view === 'picker' && <Picker t={t} />}
      {view === 'playing' && <Playing t={t} />}
      {view === 'done' && <Done t={t} />}
    </div>
  );
};
