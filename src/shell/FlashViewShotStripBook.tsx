import { BookMenuItems } from '../components/menuKit/BookMenuItems';
import React, { useRef } from 'react';
import { MenuButton } from '../components/menuKit/MenuButton';
import { MENU_BOOK, words } from '../components/menuKit/book';
import type { ResolvedBookMenu } from '../components/menuKit/BookMenuItems';
import type { SavedView } from '../types';

export interface FlashViewShotStripBookProps {
  shots: SavedView[];
  selectedIds: string[];
  selecting: boolean;
  onPick: (index: number) => void;
  onHold: (index: number) => void;
  onReplace: (index: number) => void;
  onMove: (direction: -1 | 1) => void;
  onDelete: () => void;
}

const HOLD_MS = 450;

/**
 * MenuKit book adapter for the Camera Shot Strip.
 * Drives shot selection, reordering, replacement and removal from
 * layout-studio/menu-book/view.json ("camera-shots").
 */
export const FlashViewShotStripBook: React.FC<FlashViewShotStripBookProps> = ({
  shots,
  selectedIds,
  selecting,
  onPick,
  onHold,
  onReplace,
  onMove,
  onDelete,
}) => {
  const picked = shots.map((s, i) => (selectedIds.includes(s.id) ? i : -1)).filter((i) => i >= 0);
  const first = picked[0] ?? -1;
  const last = picked[picked.length - 1] ?? -1;
  const holdTimer = useRef<number | null>(null);
  const held = useRef(false);

  const startHold = (i: number) => {
    held.current = false;
    if (holdTimer.current != null) window.clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => {
      held.current = true;
      holdTimer.current = null;
      onHold(i);
    }, HOLD_MS);
  };

  const stopHold = () => {
    if (holdTimer.current != null) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  };

  const stateId =
    picked.length > 1
      ? 'camera-shots-multi-select'
      : picked.length === 1
      ? 'camera-shots-one'
      : shots.length > 0
      ? 'camera-shots-with-shots'
      : 'camera-shots-bar';

  const values: Record<string, unknown> = {
    shots: shots.map((s, i) => ({
      id: s.id,
      name: s.name || `Shot ${i + 1}`,
      words: String(i + 1),
      ariaLabel: `Shot ${i + 1}`,
      thumb: s.thumb,
      fov: s.fov ?? 50,
      flat: Boolean(s.flat),
    })),
    'shots.count': shots.length,
    'shots.hasShots': shots.length > 0,
    'shots.selecting': selecting,
    'shots.hasSelection': picked.length > 0,
    'shots.oneSelected': picked.length === 1,
    'shots.selectedCount': `${picked.length} picked. Tap more shots to add or remove them.`,
  };

  const resolved = MENU_BOOK.getState(stateId, values) as ResolvedBookMenu | null;
  if (!resolved) throw new Error(`FlashViewShotStripBook: missing state "${stateId}".`);
  const bookWords = (id: string) => {
    const item = resolved.items.find((candidate) => candidate.id === id);
    if (!item) throw new Error(`FlashViewShotStripBook: missing book item "${id}".`);
    return words(item.words, resolved.values);
  };
  const shotList = resolved.items.find((item) => item.id === 'shot-list');
  if (!shotList) throw new Error('FlashViewShotStripBook: shot-list is missing from the book.');

  return (
    <>
      <div
        className="zd-strip"
        data-book-kind="list"
        data-book-id="camera-shots.shot-list"
        role="group"
        aria-label="Camera shots in playback order"
      >
        {shots.map((shot, i) => (
          <button
            key={shot.id}
            type="button"
            className="zd-strip-tile"
            data-testid={`shot-thumb-${i + 1}`}
            data-book-id={`${shotList.bookId}.${shot.id}`}
            data-action="camera.shots.select"
            data-list-value={shot.id}
            data-has-picture={shot.thumb ? 'true' : 'false'}
            aria-pressed={selectedIds.includes(shot.id)}
            aria-label={`Shot ${i + 1}`}
            onPointerDown={() => startHold(i)}
            onPointerUp={stopHold}
            onPointerLeave={stopHold}
            onPointerCancel={stopHold}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (held.current) {
                held.current = false;
                return;
              }
              onPick(i);
            }}
          >
            {shot.thumb ? (
              <img src={shot.thumb} alt="" draggable={false} />
            ) : (
              <span className="zd-strip-plain">{i + 1}</span>
            )}
            <span className="zd-strip-num">{i + 1}</span>
          </button>
        ))}
      </div>

      <BookMenuItems items={resolved.items.filter(item => ['shot-selection-hint', 'shot-selection-count'].includes(item.id))} resolved={resolved}
        onAction={() => { throw new Error('Unexpected shot hint action'); }} onNavigate={() => { throw new Error('Unexpected shot hint navigation'); }} />
      <div className="zd-strip-actions m-row-group" role="group" aria-label="Edit the picked shots">
        {picked.length === 1 && <MenuButton
          bookId="camera-shots.shot-replace"
          action="camera.shots.replaceSelected"
          testId="shot-replace"
          disabled={picked.length !== 1}
          label={bookWords('shot-replace')}
          icon="eye"
          short="Go to"
          onClick={() => onReplace(first)}
        >
        </MenuButton>}
        {picked.length > 0 && <><MenuButton
          bookId="camera-shots.shot-earlier"
          action="camera.shots.moveEarlier"
          testId="shot-earlier"
          disabled={picked.length === 0 || first <= 0}
          label={bookWords('shot-earlier')}
          icon="back"
          short="Earlier"
          onClick={() => onMove(-1)}
        >
        </MenuButton>
        <MenuButton
          bookId="camera-shots.shot-later"
          action="camera.shots.moveLater"
          testId="shot-later"
          disabled={picked.length === 0 || last >= shots.length - 1}
          label={bookWords('shot-later')}
          icon="forward"
          short="Later"
          onClick={() => onMove(1)}
        >
        </MenuButton>
        <MenuButton
          bookId="camera-shots.shot-delete"
          action="camera.shots.deleteSelected"
          testId="shot-delete"
          disabled={picked.length === 0}
          label={bookWords('shot-delete')}
          icon="trash"
          short="Delete"
          onClick={onDelete}
        >
        </MenuButton></>}
      </div>
    </>
  );
};
