import React, { useMemo, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { ChevronLeft, ChevronRight } from '../../icons/approvedIcons';
import { ColourPicker } from '../../shell/ColourPicker';
import { normalizeHexColor } from '../../core/materialCache';
import { FAVOURITES_MAX } from './colourStore';
import { PALETTES, type Palette } from './palettes';
import { PlainSlider } from './ColourSliders';
import { useSwatchHoldDrag } from './useSwatchHoldDrag';
import { MaterialPatternRows, type RocketMaterial } from './MaterialPatternRows';

type Finish = 'shadeless' | 'shaded';

interface ColourTabProps {
  color: string;
  onPick: (hex: string, commit: boolean) => void;
  finish: Finish;
  onFinishChange: (finish: Finish) => void;
  /** Shine and Metal change only Shaded paint, so they show only when Shaded is on. */
  roughness: number;
  metalness: number;
  onFinishSettings: (patch: { roughness?: number; metalness?: number }) => void;
  lastUsed: string[];
  favourites: string[];
  onToggleFavourite: () => void;
  /** A look is active, so no plain swatch should show as chosen. */
  lookActive: boolean;
  /** Lines with a Paper Rockets shape: Material and Pattern rows replace the Flat / Shaded toggle. */
  rocket?: { material: RocketMaterial; onChange: (next: RocketMaterial) => void };
}

/** Colour tab: wheel, pages of ready colours, star + last used, Flat / Shaded (+ Shine and Metal when Shaded). */
export function ColourTab(p: ColourTabProps) {
  const hex = normalizeHexColor(p.color, '#000000').toLowerCase();
  const isFavourite = p.favourites.includes(hex);
  const pages: Palette[] = useMemo(() => (p.favourites.length
    ? [{ id: 'favourites', name: 'Favourites', colors: p.favourites }, ...PALETTES] : PALETTES), [p.favourites]);
  // The page is kept by name, so it stays put when the Favourites page appears or goes.
  const [pageId, setPageId] = useState(pages[0].id);
  const current = Math.max(0, pages.findIndex((pg) => pg.id === pageId));
  const turn = (delta: number) => setPageId(pages[(current + delta + pages.length) % pages.length].id);
  const toggleFavourite = () => { if (!isFavourite) setPageId('favourites'); p.onToggleFavourite(); };
  const swipeX = useRef<number | null>(null);
  const holdDrag = useSwatchHoldDrag(p.onPick);
  const shine = Math.round((1 - p.roughness) * 100);
  const metal = Math.round(p.metalness * 100);
  const dataFinish = p.rocket ? (p.rocket.material.type === 'SHADED' || (p.rocket.material.pattern || 0) > 0 ? 'shaded' : 'shadeless') : p.finish;

  const swatch = (value: string, where: string, i: number) => (
    <button key={where + i} type="button" className="zd-cm-swatch" style={{ '--zd-cm-swatch': value } as React.CSSProperties}
      aria-label={`${where} colour ${value.toUpperCase()}`} title={value.toUpperCase()}
      aria-pressed={!p.lookActive && value === hex} {...holdDrag.bind(value)}
      onClick={() => { if (!holdDrag.ignoreClick()) p.onPick(value, true); }} />
  );

  return (
    <div className="zd-cm-page" data-page="colour" data-finish={dataFinish}>
      <div className="zd-cm-col">
        <div className="zd-cm-mixer"><ColourPicker color={hex} onPick={p.onPick} /></div>
      </div>
      <div className="zd-cm-col">
        {holdDrag.label && <div className="zd-cm-holdlabel" role="status" data-testid="swatch-drag-label">{holdDrag.label}</div>}
        <section className="zd-cm-group" aria-label="Ready colours">
          <div className="zd-cm-pagehead">
            <h3 className="zd-cm-label">{pages[current].name}</h3>
            <div className="zd-cm-pagenav">
              <button type="button" className="zd-cm-arrow-btn" aria-label="Previous colours" onClick={() => turn(-1)}><ChevronLeft size={18} /></button>
              <span className="zd-cm-count" aria-live="polite">{current + 1} / {pages.length}</span>
              <button type="button" className="zd-cm-arrow-btn" aria-label="Next colours" onClick={() => turn(1)}><ChevronRight size={18} /></button>
            </div>
          </div>
          <div className="zd-cm-palette"
            onPointerDown={(e) => { swipeX.current = e.clientX; }}
            onPointerUp={(e) => { if (swipeX.current !== null && Math.abs(e.clientX - swipeX.current) > 48) turn(e.clientX < swipeX.current ? 1 : -1); swipeX.current = null; }}>
            {pages[current].colors.map((value, i) => swatch(value, pages[current].name, i))}
          </div>
        </section>

        <div className="zd-cm-recent" role="group" aria-label="Last used colours">
          <button type="button" className="zd-cm-swatch zd-cm-fav-toggle" aria-pressed={isFavourite} onClick={toggleFavourite}
            disabled={!isFavourite && p.favourites.length >= FAVOURITES_MAX}
            aria-label={isFavourite ? 'Remove this colour from favourites' : 'Save this colour to favourites'}
            title={isFavourite ? 'Remove from favourites' : 'Save to favourites'}>
            <Star size={22} strokeWidth={1.6} fill={isFavourite ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
          {p.lastUsed.map((value, i) => swatch(value, 'Last used', i))}
        </div>

        {p.rocket && <MaterialPatternRows material={p.rocket.material} onChange={p.rocket.onChange}
          roughness={p.roughness} metalness={p.metalness} onFinishSettings={p.onFinishSettings} />}
        {!p.rocket && <div className="zd-cm-segment zd-cm-finish" role="radiogroup" aria-label="Paint finish">
          <button type="button" role="radio" aria-checked={p.finish === 'shadeless'} onClick={() => p.onFinishChange('shadeless')} title="Same colour all over, no shadows">Flat</button>
          <button type="button" role="radio" aria-checked={p.finish === 'shaded'} onClick={() => p.onFinishChange('shaded')} title="Lit like a 3D object, with light and shadow">Shaded</button>
        </div>}
        {!p.rocket && p.finish === 'shaded' && (
          <div className="zd-cm-shine-metal">
            <PlainSlider label="Shine" value={shine} min={0} max={100} step={1} display={`${shine}%`} onChange={(v) => p.onFinishSettings({ roughness: 1 - v / 100 })} />
            <PlainSlider label="Metal" value={metal} min={0} max={100} step={1} display={`${metal}%`} onChange={(v) => p.onFinishSettings({ metalness: v / 100 })} />
          </div>
        )}
      </div>
    </div>
  );
}
