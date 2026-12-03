import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from '../../icons/approvedIcons';
import { BOTANICAL_BRUSHES, applyBotanicalBrush } from '../../presets/botanicalBrushes';
import { FLORA_ICONS } from '../../presets/floraIcons';
import { INSECT_BRUSHES, INSECT_PALETTES, applyInsectBrush } from '../../presets/insectBrushes';
import { getBotanicalLit, getBotanicalWind, setBotanicalLit, setBotanicalWind } from '../../core/botanicalStrokes';
import { ShellSwitch } from '../../shell/ShellPanel';
// @ts-ignore plain JS module without types
import { BOTANICAL_PALETTES } from '../../../botanical-brush/BotanicalPalettesAndMath.js';
import type { BrushSettings } from '../../types';
import { PlainSlider } from './ColourSliders';

type Kind = 'flower' | 'plant' | 'insect';

const SHORT: Record<string, string> = {
  botanical_wildflower: 'Meadow', botanical_daisy: 'Daisy', botanical_bellflower: 'Bell', botanical_cluster: 'Blossom',
  botanical_tulip: 'Tulip', botanical_poppy: 'Poppy', botanical_orchid: 'Orchid', botanical_garden: 'Mixed',
  botanical_vine: 'Vine', flora_garden: 'Garden', flora_vine: 'Tendril', flora_blossoms: 'Sprays',
};
const HOW: Record<Kind, string> = {
  flower: 'Draw a line to grow flowers.',
  plant: 'Draw a line to grow plants.',
  insect: 'Draw its flight path, or tap to make it hover.',
};
const PER_ROW = 3;

/** Captured pictures of the real 3D brushes (transparent), made by scripts/capture-brush-previews.mjs. */
const picture = (id: string) => `${import.meta.env.BASE_URL}brush-previews/${id}.png`;

interface Entry { id: string; name: string; kind: Kind; fallback: string; use: (b: BrushSettings) => BrushSettings }
const ENTRIES: Entry[] = [
  ...BOTANICAL_BRUSHES.map((b) => ({
    id: b.id, name: SHORT[b.id] ?? b.name, kind: (b.category === 'Flowers' ? 'flower' : (b.variety === 'dragonfly' ? 'insect' : 'plant')) as Kind,
    fallback: FLORA_ICONS[b.id], use: (cur: BrushSettings) => applyBotanicalBrush(b, cur),
  })),
  ...INSECT_BRUSHES.map((b) => ({
    id: b.id, name: b.name, kind: 'insect' as Kind,
    fallback: `${import.meta.env.BASE_URL}insects/${b.kind}.png`, use: (cur: BrushSettings) => applyInsectBrush(b, cur),
  })),
];
const PLANT_SETS = Object.entries(BOTANICAL_PALETTES as Record<string, { name: string; flowers: { base: string }[]; leaves: { tip: string }[] }>)
  .map(([id, p]) => ({ id, name: p.name, colors: [p.flowers[0].base, p.flowers[1].base, p.flowers[2].base, p.leaves[0].tip] }));

function Pic({ entry, className }: { entry: Entry; className?: string }) {
  return <img className={className} src={picture(entry.id)} alt="" draggable={false}
    onError={(e) => { if (entry.fallback && e.currentTarget.src !== entry.fallback) e.currentTarget.src = entry.fallback; }} />;
}

interface BrushesTabProps {
  brush?: BrushSettings;
  onApply?: (settings: Partial<BrushSettings>) => void;
}

/** 3D brushes: a picture of the chosen brush, a row to pick from (or all of them), and its settings. Wind moves every plant at once. */
export function BrushesTab({ brush, onApply }: BrushesTabProps) {
  const activeIndex = ENTRIES.findIndex((e) => e.id === brush?.brushPresetId);
  const active = activeIndex >= 0 ? ENTRIES[activeIndex] : null;
  const rows = Math.ceil(ENTRIES.length / PER_ROW);
  const [row, setRow] = useState(() => Math.min(rows - 1, Math.max(0, Math.floor(activeIndex / PER_ROW))));
  const [showAll, setShowAll] = useState(false);
  // Second page of the settings column: wind and light for the whole scene (keeps the first page short, no hidden scrolling).
  const [scenePage, setScenePage] = useState(false);
  const [wind, setWind] = useState(getBotanicalWind);
  const [lit, setLit] = useState(getBotanicalLit);
  const changeWind = (patch: Partial<typeof wind>) => { const next = { ...wind, ...patch }; setWind(next); setBotanicalWind(next); };
  const set = (patch: Partial<BrushSettings>) => onApply?.(patch);
  // The row of three follows the pick, so a brush chosen from All shows up in it.
  const choose = (e: Entry) => { if (brush) onApply?.(e.use(brush)); setRow(Math.floor(ENTRIES.indexOf(e) / PER_ROW)); };
  const shownEntry = active ?? ENTRIES[row * PER_ROW];

  const insect = shownEntry.kind === 'insect';
  const sets = insect ? INSECT_PALETTES.map((p) => ({ id: p.id, name: p.name, colors: p.colors })) : PLANT_SETS;
  const setId = insect ? brush?.insectPalette ?? 'pastel' : brush?.botanicalPalette ?? 'meadowStorybook';
  const setName = sets.find((s) => s.id === setId)?.name ?? sets[0].name;
  const pickSet = (id: string) => set(insect ? { insectPalette: id as BrushSettings['insectPalette'] } : { botanicalPalette: id });

  // Picking from All goes back to the picture and settings, with the pick in the row of three.
  const tile = (e: Entry) => (
    <button key={e.id} type="button" className="zd-cm-tile zd-cm-tile--brush" data-testid={`look-${e.id}`} aria-pressed={active?.id === e.id}
      aria-label={e.name} onClick={() => { choose(e); setShowAll(false); }}>
      <span className="zd-cm-tile-pic"><Pic entry={e} /></span>
      <span className="zd-cm-tile-name">{e.name}</span>
    </button>
  );

  return (
    <div className="zd-cm-page" data-page="brushes" data-all={showAll ? 'true' : undefined}>
      <div className="zd-cm-col zd-cm-col--pick">
        {showAll ? (
          <>
            <button type="button" className="zd-cm-back" onClick={() => setShowAll(false)}><ChevronLeft size={18} />All object brushes</button>
            <div className="zd-cm-brush-grid" role="group" aria-label="All object brushes">{ENTRIES.map(tile)}</div>
          </>
        ) : (
          <>
            <div className="zd-cm-stage" aria-hidden="true"><Pic entry={shownEntry} /></div>
            <div className="zd-cm-pagenav zd-cm-pagenav--wide">
              {/* The arrows stop at the first and last row, so it is clear when there are no more. */}
              <button type="button" className="zd-cm-arrow-btn" aria-label="Previous object brushes" disabled={row <= 0} onClick={() => setRow(Math.max(0, row - 1))}><ChevronLeft size={20} /></button>
              <span className="zd-cm-label">{active ? active.name : 'Pick an object brush'}</span>
              <button type="button" className="zd-cm-arrow-btn" aria-label="Next object brushes" disabled={row >= rows - 1} onClick={() => setRow(Math.min(rows - 1, row + 1))}><ChevronRight size={20} /></button>
            </div>
            <div className="zd-cm-brush-row" role="group" aria-label="Object brushes">{ENTRIES.slice(row * PER_ROW, row * PER_ROW + PER_ROW).map(tile)}</div>
            <button type="button" className="zd-cm-setting zd-cm-link" onClick={() => setShowAll(true)}>
              <span className="zd-cm-label">All object brushes</span><ChevronRight size={18} />
            </button>
            <p className="zd-cm-note">{HOW[shownEntry.kind]}</p>
          </>
        )}
      </div>

      <div className="zd-cm-col zd-cm-col--settings">
        {scenePage ? (
          <>
            <button type="button" className="zd-cm-back" onClick={() => setScenePage(false)}><ChevronLeft size={18} />Wind and light</button>
        <div className="zd-cm-setting zd-cm-setting--tight"><span className="zd-cm-label">Wind</span><span className="zd-cm-muted">Whole scene</span></div>
        <PlainSlider label="Strength" value={wind.strength} min={0} max={2} step={0.05}
          display={wind.strength < 0.03 ? 'Still' : `${Math.round(wind.strength * 50)}%`} onChange={(v) => changeWind({ strength: v })} />
        <PlainSlider label="Direction" value={Math.round(wind.angle)} min={0} max={359} step={1}
          display={`${Math.round(wind.angle)}°`} onChange={(v) => changeWind({ angle: v })} />
        <p className="zd-cm-note zd-cm-wind-note">Wind moves all plants already in your drawing.</p>
        <div className="zd-cm-rule" />
        <div className="zd-cm-setting zd-cm-setting--tight"><span className="zd-cm-label">Lit by the sun</span>
          <ShellSwitch checked={lit} label="Plants lit by the sun" onChange={(on) => { setLit(on); setBotanicalLit(on); }} /></div>
        <p className="zd-cm-note zd-cm-wind-note">Light and shade on all plants follow Studio Lights. Off = flat, as before.</p>
          </>
        ) : (
          <>
        <div className="zd-cm-sethead">
          <h3 className="zd-cm-label">Brush settings</h3>
          <span className="zd-cm-muted">For your next line</span>
        </div>
        <section className="zd-cm-group" aria-label="Colour set">
          <div className="zd-cm-setting zd-cm-setting--tight"><span className="zd-cm-label">Colours</span><span className="zd-cm-muted">{setName}</span></div>
          <div className="zd-cm-sets" role="radiogroup" aria-label="Colour set">
            {sets.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={setId === s.id} aria-label={s.name} title={s.name} onClick={() => pickSet(s.id)}>
                {s.colors.slice(0, 4).map((c, i) => <span key={i} style={{ background: c }} />)}
              </button>
            ))}
          </div>
        </section>
        {insect ? (
          <>
            <PlainSlider label="Flight speed" value={brush?.insectSpeed ?? 1} min={0.3} max={2.5} step={0.05}
              display={`${(brush?.insectSpeed ?? 1).toFixed(1)}x`} onChange={(v) => set({ insectSpeed: v })} />
            <PlainSlider label="Wing speed" value={brush?.insectFlutter ?? 1} min={0.2} max={2} step={0.05}
              display={`${(brush?.insectFlutter ?? 1).toFixed(1)}x`} onChange={(v) => set({ insectFlutter: v })} />
          </>
        ) : (
          <>
            <PlainSlider label="Fullness" value={brush?.botanicalDensity ?? 1} min={0.4} max={2} step={0.05}
              display={`${Math.round((brush?.botanicalDensity ?? 1) * 100)}%`} onChange={(v) => set({ botanicalDensity: v })} />
            <PlainSlider label="Grow speed" value={brush?.botanicalGrowth ?? 0.85} min={0.2} max={2.5} step={0.05}
              display={`${(brush?.botanicalGrowth ?? 0.85).toFixed(1)}x`} onChange={(v) => set({ botanicalGrowth: v })} />
          </>
        )}
        <button type="button" className="zd-cm-setting zd-cm-link" data-testid="brush-scene-page" onClick={() => setScenePage(true)}>
          <span className="zd-cm-label">Wind and light</span><ChevronRight size={18} />
        </button>
          </>
        )}
      </div>
    </div>
  );
}
