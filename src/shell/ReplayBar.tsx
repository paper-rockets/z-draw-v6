import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { StudioEngine } from '../core/studioEngine';
import { type ReplaySpeed, type ReplayState, StrokeReplay } from '../core/strokeReplay';
import { closeSheet } from '../components/studio/panelStore';
import { MenuStrip } from '../components/menuKit/MenuStrip';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from '../components/menuKit/BookMenuItems';
import { MENU_BOOK } from '../components/menuKit/book';
import './replay.css';

/** Window event that starts a replay (sent by View > Replay drawing). */
export const REPLAY_START_EVENT = 'zd:replay-start';

/**
 * Replay you can spin. Owns the replay and its bar; App only places it. While it plays, fingers,
 * mouse and the navigator still turn and zoom the view, and drawing is locked.
 * Migrated to shared menu kit (view.json "replay").
 */
export const ReplayHost: React.FC<{ engine: StudioEngine | null }> = ({ engine }) => {
  const replayRef = useRef<StrokeReplay | null>(null);
  const [state, setState] = useState<ReplayState | null>(null);
  const [empty, setEmpty] = useState(false);

  const close = useCallback(() => {
    replayRef.current?.stop();
    replayRef.current = null;
    setState(null);
    setEmpty(false);
  }, []);

  const start = useCallback(() => {
    if (!engine) return;
    closeSheet();
    if (!replayRef.current) replayRef.current = new StrokeReplay(engine, setState);
    if (!replayRef.current.start()) {
      replayRef.current.stop();
      replayRef.current = null;
      setState(null);
      setEmpty(true);
    } else {
      setEmpty(false);
    }
  }, [engine]);

  useEffect(() => {
    const onStart = () => start();
    window.addEventListener(REPLAY_START_EVENT, onStart);
    return () => window.removeEventListener(REPLAY_START_EVENT, onStart);
  }, [start]);

  // Leaving the page or swapping the engine always puts the drawing back.
  useEffect(() => () => replayRef.current?.stop(), [engine]);

  useEffect(() => {
    if (!state && !empty) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === ' ' && state) {
        e.preventDefault();
        if (state.status === 'playing') replayRef.current?.pause();
        else if (state.status === 'paused') replayRef.current?.resume();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, empty, close]);

  const onAction = useCallback(
    (action: string, value: unknown) => {
      const r = replayRef.current;
      switch (action) {
        case 'replay.toggle':
          if (state?.status === 'playing') r?.pause();
          else if (state?.status === 'paused') r?.resume();
          else if (state?.status === 'done') start();
          break;
        case 'replay.pause':
          r?.pause();
          break;
        case 'replay.start':
          start();
          break;
        case 'replay.speed':
          r?.setSpeed(Number(value) as ReplaySpeed);
          break;
        case 'replay.autoTurn':
          r?.setAutoTurn(Boolean(value));
          break;
        case 'replay.stop':
          close();
          break;
        default:
          throw new Error(`ReplayHost: unhandled book action "${action}".`);
      }
    },
    [state, start, close]
  );

  if (!state && !empty) return null;

  const isDone = state?.status === 'done';
  const isPlaying = state?.status === 'playing';
  const hasLines = Boolean(state && state.total > 0);

  const stateId = empty
    ? 'replay-empty'
    : isDone
    ? 'replay-done'
    : state?.status === 'paused'
    ? 'replay-paused'
    : 'replay-bar';

  const values: Record<string, unknown> = empty
    ? {
        'replay.status': 'empty',
        'replay.count': 'Nothing to replay yet',
        'replay.speed': 1,
        'replay.autoTurn': false,
        'replay.active': false,
        'replay.playLabel': 'Play',
        'replay.hasLines': false,
      }
    : {
        'replay.status': state?.status ?? 'playing',
        'replay.count': `${state?.shown ?? 0} of ${state?.total ?? 0} lines`,
        'replay.speed': state?.speed ?? 1,
        'replay.autoTurn': Boolean(state?.autoTurn),
        'replay.active': !isDone,
        'replay.playLabel': isPlaying ? 'Pause' : 'Play',
        'replay.hasLines': hasLines,
      };

  const resolved = MENU_BOOK.getState(stateId, values) as ResolvedBookMenu | null;
  if (!resolved) {
    throw new Error(`ReplayHost: menu book state "${stateId}" is missing.`);
  }

  const items: BookMenuItem[] = resolved.items.map((item) => {
      if (item.id === 'replay-play-pause') {
        return {
          ...item,
          testId: 'replay-play',
        };
      }
      if (item.id === 'replay-again') {
        return { ...item, testId: 'replay-again' };
      }
      if (item.id === 'replay-close') {
        return { ...item, testId: 'replay-close' };
      }
      if (item.id === 'replay-count') {
        return {
          ...item,
          testId: 'replay-count',
          hint: empty ? 'Draw a few lines first, then watch them come back one by one.' : undefined,
        };
      }
      if (item.id === 'replay-speed' && Array.isArray(item.choices)) {
        return {
          ...item,
          choices: item.choices.map((choice: Record<string, unknown>) => ({
            ...choice,
            testId: `replay-speed-${choice.value}`,
          })),
        };
      }
      return item;
    });

  return (
    <MenuStrip
      testId="replay-bar"
      bookId={resolved.id}
      menuId={resolved.menuId}
      bookValues={resolved.values}
      surface="strip"
      title={resolved.title}
      icon={resolved.icon}
      onClose={close}
      role={empty ? 'status' : 'toolbar'}
      aria-label="Replay"
      style={{
        position: 'fixed',
        zIndex: 60,
        top: 'calc(var(--zd-safe-top, 0px) + 64px)',
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(var(--zd-menu-m, 320px), calc(100vw - 32px))',
      }}
    >
      <BookMenuItems
        items={items}
        resolved={resolved}
        onAction={onAction}
        onNavigate={(go) => { throw new Error(`ReplayHost: unexpected navigation "${go}".`); }}
      />
      {hasLines && state && (
        <div
          className="zd-replay-progress"
          aria-hidden="true"
          style={{
            width: '100%',
            height: 3,
            background: 'var(--mk-line)',
            borderRadius: 2,
            overflow: 'hidden',
            marginTop: 4,
          }}
        >
          <span
            style={{
              display: 'block',
              height: '100%',
              background: 'var(--mk-accent)',
              transform: `scaleX(${state.total ? state.shown / state.total : 0})`,
              transformOrigin: 'left center',
              transition: 'transform 0.25s ease',
            }}
          />
        </div>
      )}
    </MenuStrip>
  );
};
