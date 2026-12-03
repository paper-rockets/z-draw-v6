import React, { useMemo, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { ChevronLeft, ChevronRight } from '../../icons/approvedIcons';
import { ALL_LOOKS, LOOK_COLLECTIONS, LOOK_TINTS, canTint, lookKind, lookLabel, lookPreviewUrl, looksIn } from './looks';
import { MenuSelect } from '../common/MenuSelect';

const PER_PAGE = 9;

interface ShadersTabProps {
  selectedId: string;
  onPick: (preset: any) => void;
  target: 'brush' | 'model';
  onTargetChange?: (target: 'brush' | 'model') => void;
  tint: string;
  onTint: (hex: string) => void;
  favourites: string[];
  onToggleFavourite: (id: string) => void;
}

/** Shaders: big preview with star and Tint beside a three by three grid (pages by arrows or a sideways swipe), and Apply to.
 *  Phones show the grid only; Tint sits on the Tint page. Moving shaders keep their own colours, so they get no Tint at all.
 *  Shine and Metal live on the Colour tab (Shaded only): they do nothing on shaders. */
export function ShadersTab({ selectedId, onPick, target, onTargetChange, tint, onTint, favourites, onToggleFavourite }: ShadersTabProps) {
  const [collection, setCollection] = useState('featured');
  const [page, setPage] = useState(0);
  const [finishOpen, setFinishOpen] = useState(false);
  const favouriteLooks = useMemo(() => ALL_LOOKS.filter((l) => favourites.includes(l.id)), [favourites]);
  const activeCollection = collection === 'favourites' && favouriteLooks.length === 0 ? 'featured' : collection;
  const looks = useMemo(() => (activeCollection === 'favourites' ? favouriteLooks : looksIn(activeCollection)), [activeCollection, favouriteLooks]);
  const pages = Math.max(1, Math.ceil(looks.length / PER_PAGE));
  const current = Math.min(page, pages - 1);
  const shown = useMemo(() => looks.slice(current * PER_PAGE, current * PER_PAGE + PER_PAGE)
    .map((preset) => ({ preset, url: lookPreviewUrl(preset) })), [looks, current]);
  const swipeX = useRef<number | null>(null);
  // Arrows (and swipes) stop at the first and last page, so it is clear when there are no more.
  const turn = (delta: number) => setPage(Math.min(pages - 1, Math.max(0, current + delta)));

  // The big preview shows the shader that is on; before one is picked it shows the first Featured one.
  const chosen = ALL_LOOKS.find((l) => l.id === selectedId);
  const focus = chosen ?? looksIn('featured')[0];
  const focusUrl = useMemo(() => lookPreviewUrl(focus), [focus]);
  const isFavourite = !!focus && favourites.includes(focus.id);
  const tintable = !!chosen && canTint(chosen);

  const star = (extra = '') => focus && (
    <button type="button" className={`zd-cm-shader-star ${extra}`} aria-pressed={isFavourite} disabled={!chosen}
      aria-label={isFavourite ? `Remove ${lookLabel(focus.name)} from favourites` : `Add ${lookLabel(focus.name)} to favourites`}
      onClick={() => onToggleFavourite(focus.id)}>
      <Star size={20} strokeWidth={1.6} fill={isFavourite ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  );
  const tintRow = tintable && (
    <div className="zd-cm-setting">
      <span className="zd-cm-label">Tint</span>
      <div className="zd-cm-tints" role="radiogroup" aria-label="Tint">
        {LOOK_TINTS.map(([hex, name]) => (
          <button key={hex} type="button" role="radio" className="zd-cm-swatch" aria-checked={tint === hex} aria-pressed={tint === hex}
            aria-label={name} title={name}
            style={{ '--zd-cm-swatch': hex } as React.CSSProperties} onClick={() => onTint(hex)} />
        ))}
      </div>
    </div>
  );

  if (finishOpen && tintable) {
    return (
      <div className="zd-cm-page" data-page="finish">
        <div className="zd-cm-col">
          <button type="button" className="zd-cm-back" onClick={() => setFinishOpen(false)}><ChevronLeft size={18} />Tint</button>
          {tintRow}
        </div>
      </div>
    );
  }

  return (
    <div className="zd-cm-page" data-page="shaders">
      <div className="zd-cm-col zd-cm-col--detail">
        <div className="zd-cm-stage zd-cm-shader-stage">
          {focusUrl && (
            <span className="zd-cm-shader-ball">
              <img src={focusUrl} alt="" draggable={false} />
              {tintable && tint !== '#ffffff' && <span className="zd-cm-shader-tint" style={{ backgroundColor: tint }} />}
            </span>
          )}
          {star('zd-cm-shader-star--stage')}
        </div>
        <div className="zd-cm-setting zd-cm-setting--tight">
          <span className="zd-cm-label" data-testid="shader-now">{chosen ? lookLabel(chosen.name) : 'Pick a material'}</span>
          <span className="zd-cm-muted">{chosen && lookKind(chosen) !== lookLabel(chosen.name) ? lookKind(chosen) : ''}</span>
        </div>
        {tintRow}
      </div>
      <div className="zd-cm-col zd-cm-col--pick">
        <div className="zd-cm-setting zd-cm-collection">
          <span className="zd-cm-label">Collection</span>
          <MenuSelect ariaLabel="Material collection" value={activeCollection} onChange={(v) => { setCollection(v); setPage(0); }}
            options={[...(favouriteLooks.length > 0 ? [{ value: 'favourites', label: 'Favourites' }] : []), ...LOOK_COLLECTIONS.map(([id, label]) => ({ value: id, label }))]} />
        </div>
        <div className="zd-cm-look-grid" role="group" aria-label={`Materials, page ${current + 1} of ${pages}`}
          onPointerDown={(e) => { swipeX.current = e.clientX; }}
          onPointerUp={(e) => { if (swipeX.current !== null && Math.abs(e.clientX - swipeX.current) > 48) turn(e.clientX < swipeX.current ? 1 : -1); swipeX.current = null; }}>
          {shown.length === 0 && <p className="zd-cm-note">No materials in this collection yet.</p>}
          {shown.map(({ preset, url }) => (
            <button key={preset.id} type="button" className="zd-cm-tile" aria-pressed={selectedId === preset.id} title={preset.name} onClick={() => onPick(preset)}>
              <span className="zd-cm-tile-pic">{url && <img src={url} alt="" loading="lazy" draggable={false} />}</span>
              <span className="zd-cm-tile-name">{lookLabel(preset.name)}</span>
            </button>
          ))}
          {Array.from({ length: shown.length ? PER_PAGE - shown.length : 0 }, (_, i) => <span key={'pad' + i} className="zd-cm-tile zd-cm-tile--pad" aria-hidden="true" />)}
        </div>
      </div>
      <div className="zd-cm-pagehead zd-cm-shader-pager">
        <span className="zd-cm-shader-now">
          {star()}
          <span className="zd-cm-label">{chosen ? lookLabel(chosen.name) : ''}</span>
        </span>
        <div className="zd-cm-pagenav">
          <button type="button" className="zd-cm-arrow-btn" aria-label="Previous materials" disabled={current <= 0} onClick={() => turn(-1)}><ChevronLeft size={18} /></button>
          <span className="zd-cm-count" aria-live="polite">{current + 1} / {pages}</span>
          <button type="button" className="zd-cm-arrow-btn" aria-label="Next materials" disabled={current >= pages - 1} onClick={() => turn(1)}><ChevronRight size={18} /></button>
        </div>
      </div>
      <div className="zd-cm-foot">
        {onTargetChange && (
          <div className="zd-cm-setting">
            <span className="zd-cm-label zd-cm-muted">Apply to</span>
            <div className="zd-cm-segment zd-cm-segment--inline" role="radiogroup" aria-label="Apply the shader to">
              <button type="button" role="radio" aria-checked={target === 'brush'} onClick={() => onTargetChange('brush')}>New lines</button>
              <button type="button" role="radio" aria-checked={target === 'model'} onClick={() => onTargetChange('model')}>Model</button>
            </div>
          </div>
        )}
        {tintable && (
          <button type="button" className="zd-cm-setting zd-cm-link zd-cm-finish-link" onClick={() => setFinishOpen(true)}>
            <span className="zd-cm-label">Tint</span>
            <span className="zd-cm-muted">{LOOK_TINTS.find(([hex]) => hex === tint)?.[1] ?? 'As painted'} <ChevronRight size={16} /></span>
          </button>
        )}
      </div>
    </div>
  );
}
