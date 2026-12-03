// Brush concept demo (owner 2026-11-22): "lets update to this style, and merge, A for main and the B editor for extra",
// "make me a demo first", then "ours must use our menu style and icon". The layouts of the owner's two concepts
// (Downloads\Z_Draw_Brush_Concept_A_Wide_Previews.html = Brushes picker, Z_Draw_Brush_Concept_B_Clean.html = Brush Studio)
// built from Z Draw's own menu kit (frame, tabs, tiles, sliders, rows, dropdown) and its icon set.
// Demo only: the 22 brushes are not built yet, so their pictures are flat 2D sketches and nothing draws in 3D.
import React from 'react';
import {MenuFrame} from '../components/menuKit/MenuFrame';
import {MenuPills} from '../components/menuKit/MenuPills';
import {MenuTiles} from '../components/menuKit/MenuTiles';
import {MenuSlider} from '../components/menuKit/MenuSlider';
import {MenuRow} from '../components/menuKit/MenuRow';
import {MenuButton} from '../components/menuKit/MenuButton';
import {MenuSection} from '../components/menuKit/MenuSection';
import {MenuSwitch} from '../components/menuKit/MenuSwitch';
import {MenuNote} from '../components/menuKit/MenuNote';
import {MenuList} from '../components/menuKit/MenuList';
import {renderMenuIcon} from '../components/menuKit/MenuIcon';
import {MenuSelect} from '../components/common/MenuSelect';
import {useMenuPlace} from '../shell/menuPlace';
import {useDismissibleSurface} from '../hooks/useDismissibleSurface';
import {closeSheet, openSheetId, useOpenSheet} from '../components/studio/panelStore';
import './brushConceptDemo.css';

const PRESETS: Record<'Sketch' | 'Paint' | 'Spatial', string[]> = {
  Sketch: ['Technical Pen', 'Graphite Pencil', 'Ink Pen', 'Ballpoint', 'Calligraphy', 'Chisel Marker', 'Highlighter', 'Charcoal', 'Hatching'],
  Paint: ['Dry Brush', 'Gouache', 'Oil / Impasto', 'Watercolor', 'Airbrush'],
  Spatial: ['Tube', 'Ribbon', 'Clay', 'Neon', 'Bristles', 'Particles', 'Botanical', 'Wire'],
};
type Category = keyof typeof PRESETS;
const categoryOf = (name: string) => (Object.keys(PRESETS) as Category[]).find(c => PRESETS[c].includes(name)) ?? 'Sketch';

type Section = 'Stroke' | 'Shape' | 'Texture' | 'Material' | 'Dynamics' | '3D';
const SECTIONS: {value: Section; label: string; icon: string}[] = [
  {value: 'Stroke', label: 'Stroke', icon: 'shape-wave'},
  {value: 'Shape', label: 'Shape', icon: 'shapes'},
  {value: 'Texture', label: 'Texture', icon: 'grain'},
  {value: 'Material', label: 'Material', icon: 'shiny-ball'},
  {value: 'Dynamics', label: 'Dynamics', icon: 'pressure'},
  {value: '3D', label: '3D', icon: 'cube'},
];

interface Values {
  size: number; opacity: number; smoothing: number; taperStart: number; taperEnd: number;
  thickness: number; twist: number; spacing: number; grain: number; scatter: number; softness: number;
  roughness: number; metalness: number; emission: number; flow: number; jitter: number; speed: number; depth: number; volume: number;
}
const FIRST_VALUES: Values = {size: 24, opacity: 100, smoothing: 45, taperStart: 0, taperEnd: 35, thickness: 43, twist: 20, spacing: 18,
  grain: 24, scatter: 12, softness: 35, roughness: 65, metalness: 0, emission: 0, flow: 85, jitter: 6, speed: 0, depth: 30, volume: 50};

/** The concept's sample stroke, drawn in the menu's own text colour. */
function drawStroke(canvas: HTMLCanvasElement, name: string, size: number, opacity: number, zoom = 1) {
  const rect = canvas.getBoundingClientRect(), dpi = Math.min(window.devicePixelRatio || 1, 3);
  const w = Math.max(30, rect.width || 100), h = Math.max(16, rect.height || 40);
  canvas.width = Math.round(w * dpi); canvas.height = Math.round(h * dpi);
  const c = canvas.getContext('2d'); if (!c) return;
  c.scale(dpi, dpi); c.clearRect(0, 0, w, h);
  // Owner 2026-11-22: 'brushes more closeup': the list pictures zoom in on the middle of the stroke (thicker, texture easier
  // to see, the ends run off the sides); the curve is flattened by the same amount so it stays inside the picture.
  const cy = h * .53, flat = (y: number) => cy + (y - cy) / zoom;
  if (zoom !== 1) { c.translate(w / 2, cy); c.scale(zoom, zoom); c.translate(-w / 2, -cy); }
  const col = getComputedStyle(canvas).color || '#333';
  c.strokeStyle = col; c.fillStyle = col;
  const scale = Math.min(1, h / 40);
  const base = Math.max(1, (name === 'Technical Pen' || name === 'Ballpoint' ? 1.1 : name === 'Graphite Pencil' ? 2.4 : name === 'Airbrush' ? 9 : name === 'Oil / Impasto' ? 10 : name === 'Calligraphy' ? 8 : 5) * (.52 + size / 55) * Math.max(.6, scale * 1.4));
  const grainy = /Graphite|Charcoal|Dry Brush|Gouache|Watercolor|Airbrush|Particles/.test(name);
  c.lineCap = 'round'; c.lineJoin = 'round'; c.globalAlpha = opacity / 100 * (name === 'Watercolor' ? .55 : name === 'Highlighter' ? .4 : 1);
  const path = (y = 0) => { c.beginPath(); c.moveTo(w * .05, flat(h * .53) + y); c.bezierCurveTo(w * .28, flat(h * .84) + y, w * .58, flat(h * .10) + y, w * .94, flat(h * .50) + y); };
  if (name === 'Hatching') { c.lineWidth = 1.3; for (let i = 0; i < 20; i++) { const x = w * (.08 + .84 * i / 20); c.beginPath(); c.moveTo(x - 6 * scale, h * .7); c.lineTo(x + 8 * scale, h * .3); c.stroke(); } return; }
  if (name === 'Botanical') { c.lineWidth = 2; path(); c.stroke(); for (let i = 0; i < 8; i++) { const x = w * (.1 + .8 * i / 8), y = h * .53 + Math.sin(i * 1.7) * h * .10; c.save(); c.translate(x, y); c.rotate(i % 2 ? .7 : -.7); c.beginPath(); c.ellipse(0, -6 * scale, 3 * scale, 7 * scale, 0, 0, Math.PI * 2); c.fill(); c.restore(); } return; }
  if (name === 'Bristles' || name === 'Oil / Impasto') { for (let i = -3; i <= 3; i++) { c.lineWidth = Math.max(.8, base / 9); c.globalAlpha = (opacity / 100) * (.52 + .4 * (3 - Math.abs(i)) / 3); path(i * base * .18); c.stroke(); } return; }
  if (grainy) { for (let i = 0; i < 9; i++) { c.lineWidth = Math.max(.35, base / 8); c.setLineDash(i % 3 === 0 ? [2, 3] : [4, 2]); c.globalAlpha = (opacity / 100) * (.2 + i * .055); path((i - 4) * base * .17); c.stroke(); } c.setLineDash([]); return; }
  c.lineWidth = base;
  if (name === 'Neon') { c.shadowColor = col; c.shadowBlur = 10; }
  path(); c.stroke(); c.shadowBlur = 0;
}

/** colour: the current brush colour when 'Use current colour' is on (as the app's Brush menu pictures), else the menu's text colour. */
function Stroke({name, size, opacity, className, colour, zoom = 1}: {name: string; size: number; opacity: number; className?: string; colour?: string; zoom?: number}) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  React.useLayoutEffect(() => { if (ref.current) drawStroke(ref.current, name, size, opacity, zoom); }, [name, size, opacity, colour, zoom]);
  return <canvas ref={ref} className={className} aria-hidden="true" data-colour={colour} data-zoom={zoom} style={colour ? {color: colour} : undefined} />;
}

/** Try-a-stroke pad (Concept B): a small grid you can scribble on with the brush's size and opacity. */
function TryPad({size, opacity, colour}: {size: number; opacity: number; colour?: string}) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const last = React.useRef<{x: number; y: number} | null>(null);
  const paintGrid = React.useCallback(() => {
    const canvas = ref.current; if (!canvas) return;
    const r = canvas.getBoundingClientRect(), dpi = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(r.width * dpi); canvas.height = Math.round(r.height * dpi);
    const c = canvas.getContext('2d'); if (!c) return;
    c.setTransform(dpi, 0, 0, dpi, 0, 0); c.clearRect(0, 0, r.width, r.height);
    c.strokeStyle = getComputedStyle(canvas).borderColor || '#ccc'; c.globalAlpha = .6; c.lineWidth = 1;
    for (let x = 18; x < r.width; x += 18) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, r.height); c.stroke(); }
    for (let y = 18; y < r.height; y += 18) { c.beginPath(); c.moveTo(0, y); c.lineTo(r.width, y); c.stroke(); }
    c.globalAlpha = 1;
  }, []);
  React.useLayoutEffect(paintGrid, [paintGrid]);
  const at = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top}; };
  return <canvas ref={ref} className="zc-pad" data-testid="zc-try-pad" aria-label="Try a stroke"
    onPointerDown={e => { last.current = at(e); try { ref.current?.setPointerCapture(e.pointerId); } catch {} }}
    onPointerMove={e => {
      const c = ref.current?.getContext('2d'); if (!c || !last.current) return;
      const p = at(e);
      c.strokeStyle = colour || getComputedStyle(ref.current!).color; c.globalAlpha = Math.max(.18, opacity / 100);
      c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = Math.max(1, size * .18);
      c.beginPath(); c.moveTo(last.current.x, last.current.y); c.lineTo(p.x, p.y); c.stroke(); last.current = p;
    }}
    onPointerUp={() => { last.current = null; }} onPointerCancel={() => { last.current = null; }} onDoubleClick={paintGrid} />;
}

/** Same lifecycle as the kit's MenuPanel (placement beside the button, closes on an outside tap), plus title-bar buttons. */
function ConceptPanel({sheetId, title, className, headerActions, dismissOnOutside = true, onBack, children}: {
  sheetId: 'brushes' | 'brush-editor'; title: string; className?: string; headerActions?: React.ReactNode;
  dismissOnOutside?: boolean; onBack?: () => void; children: React.ReactNode;
}) {
  const open = useOpenSheet() === sheetId, ref = React.useRef<HTMLElement>(null);
  useMenuPlace(ref, open, 'tool-brush');
  useDismissibleSurface({isOpen: open, onClose: closeSheet, surfaceRef: ref,
    ignoreSelector: dismissOnOutside ? '[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels]' : 'body'});
  if (!open) return null;
  // data-keep-panels: the app's own (hidden) Brush menu must not close this one on a tap inside it.
  return <div data-keep-panels>
    <MenuFrame ref={ref} menuId={`concept-${sheetId}`} testId={`concept-${sheetId}`} sheetId={sheetId} title={title}
      className={['zd-concept', className].filter(Boolean).join(' ')} headerActions={headerActions} onBack={onBack} onClose={closeSheet}>
      {children}
    </MenuFrame>
  </div>;
}

export function BrushConceptDemo({colour}: {colour: string}) {
  // Owner 2026-11-22: 'it should also have current colour preview': the app's Brush menu switch 'Use current colour'.
  const [useColour, setUseColour] = React.useState(true);
  const ink = useColour ? colour : undefined;
  const [category, setCategory] = React.useState<Category>('Sketch');
  const [brush, setBrush] = React.useState('Ink Pen');
  const [v, setV] = React.useState<Values>(FIRST_VALUES);
  const [section, setSection] = React.useState<Section>('Stroke');
  const [pressure, setPressure] = React.useState('Natural');
  const [shape, setShape] = React.useState('Round');
  const [finish, setFinish] = React.useState('Matte');
  const [plane, setPlane] = React.useState('view');
  const [toggles, setToggles] = React.useState({pressureSize: true, tiltOpacity: false, follow: true});
  const [favourite, setFavourite] = React.useState(false);
  const [saved, setSaved] = React.useState(false);
  // The demo opens on the Brushes menu; the bar's Brush button opens and closes it like the app's Brush menu.
  // Menus are placed from the button that opens them, so wait until the bar's Brush button is drawn.
  React.useEffect(() => {
    let frame = 0, tries = 0;
    const openWhenReady = () => {
      const button = document.querySelector<HTMLElement>('.zd-applayout-brick[data-key="brush"] button');
      // Focus marks it as the button the menu came from (shell/lastTap), as a tap on it would.
      if (button && button.getBoundingClientRect().width > 0) { button.focus({preventScroll: true}); openSheetId('brushes'); }
      else if (tries++ < 300) frame = requestAnimationFrame(openWhenReady);
    };
    frame = requestAnimationFrame(openWhenReady);
    return () => cancelAnimationFrame(frame);
  }, []);
  const set = (key: keyof Values) => (value: number) => setV(prev => ({...prev, [key]: value}));
  const slider = (key: keyof Values, label: string, unit = '%', min = 0, max = 100) =>
    <MenuSlider key={key} bookId={`concept.${key}`} label={label} value={v[key]} min={min} max={max} unit={unit || undefined} onChange={set(key)} />;
  // Brush Studio (owner 2026-11-22: 'feels like a big waste of space'): the kit's one-line slider (name, long slider, plain number).
  const studioSlider = (key: keyof Values, label: string, unit = '%', min = 0, max = 100) =>
    <MenuSlider key={key} bookId={`concept.${key}`} label={label} value={v[key]} min={min} max={max} unit={unit || undefined} onChange={set(key)} valueAsText />;
  const pick = (name: string) => { setBrush(name); setCategory(categoryOf(name)); };

  // ---------- A: Brushes ----------
  const brushes = (
    <ConceptPanel sheetId="brushes" title="Brushes" className="zc-brushes"
      headerActions={<button type="button" data-studio aria-label="Open Brush Studio" title="Brush Studio"
        onClick={() => openSheetId('brush-editor')}>{renderMenuIcon('sliders')}</button>}>
      <MenuPills bookId="concept.category" aria-label="Brush family" value={category} onChange={(c: Category) => {
        setCategory(c); if (categoryOf(brush) !== c) setBrush(PRESETS[c][0]);
      }} choices={[{value: 'Sketch', label: 'Sketch'}, {value: 'Paint', label: 'Paint'}, {value: 'Spatial', label: '3D', ariaLabel: '3D brushes'}]} />
      {/* Owner 2026-11-22: 'no scroll bar, just an arrow like we have now': the kit's scrolling list (MenuList scroll),
          as the app's Brush menu uses: no scrollbar, a fade and a small down arrow while more is below. */}
      <MenuList bookId="concept.brushes" className="zc-list" display="tiles" columns={1} scroll
        items={PRESETS[category].map(name => ({id: name}))}
        renderItem={({id: name}) => (
          <button key={name} type="button" className="m-tile zc-brush" data-brush={name} aria-pressed={name === brush} onClick={() => setBrush(name)}>
            <span>{name}</span>
            <Stroke name={name} size={name === brush ? v.size : 23} opacity={name === brush ? v.opacity : 100} colour={ink} zoom={1.8} />
          </button>
        )} />
      <MenuSwitch bookId="concept.preview-colour" label="Use current colour" checked={useColour} onChange={setUseColour} />
      <MenuSection label={<span className="zc-settings-head">Brush settings<small>{brush}</small></span>}>
        {slider('size', 'Size', '', 1, 100)}
        {slider('opacity', 'Opacity', '%', 5, 100)}
        {slider('smoothing', 'Smoothing')}
      </MenuSection>
      <MenuRow bookId="concept.advanced" icon="sliders" label="Advanced brush settings" go onClick={() => openSheetId('brush-editor')} />
    </ConceptPanel>
  );

  // ---------- B: Brush Studio ----------
  const tiles = (label: string, list: string[], current: string, onPick: (x: string) => void) =>
    <MenuTiles bookId={`concept.${label.toLowerCase().replace(/\s+/g, '-')}`} label={label} columns={3} value={current} onChange={onPick}
      choices={list.map(x => ({value: x, label: x}))} />;
  const pressureRow = <MenuPills bookId="concept.pressure" label="Pen pressure" value={pressure} onChange={setPressure}
    choices={['Soft', 'Natural', 'Firm'].map(x => ({value: x, label: x}))} />;
  const fields: Record<Section, React.ReactNode> = {
    Stroke: <>{studioSlider('size', 'Size', '', 1, 100)}{studioSlider('opacity', 'Opacity', '%', 5, 100)}{studioSlider('smoothing', 'Smoothing')}
      {studioSlider('taperStart', 'Start taper')}{studioSlider('taperEnd', 'End taper')}{pressureRow}</>,
    Shape: <>{tiles('Stroke shape', ['Round', 'Ribbon', 'Flat', 'Particles', 'Bristles', 'Stamp'], shape, setShape)}
      {studioSlider('thickness', 'Thickness')}{studioSlider('twist', 'Twist')}{studioSlider('spacing', 'Spacing')}</>,
    Texture: <>{studioSlider('grain', 'Grain')}{studioSlider('scatter', 'Scatter')}{studioSlider('softness', 'Edge softness')}
      <MenuNote>Texture controls change with the brush family.</MenuNote></>,
    Material: <>{tiles('Finish', ['Matte', 'Gloss', 'Unlit'], finish, setFinish)}
      {studioSlider('roughness', 'Roughness')}{studioSlider('metalness', 'Metal')}{studioSlider('emission', 'Glow')}</>,
    Dynamics: <>{pressureRow}
      <MenuSwitch label="Pressure changes size" checked={toggles.pressureSize} onChange={x => setToggles(t => ({...t, pressureSize: x}))} />
      <MenuSwitch label="Tilt changes opacity" checked={toggles.tiltOpacity} onChange={x => setToggles(t => ({...t, tiltOpacity: x}))} />
      {studioSlider('flow', 'Flow')}{studioSlider('jitter', 'Jitter')}{studioSlider('speed', 'Speed change')}</>,
    '3D': <>{studioSlider('depth', 'Depth')}{studioSlider('volume', 'Volume')}
      <div className="m-row zc-select-row"><span>Drawing plane</span>
        <MenuSelect ariaLabel="Drawing plane" value={plane} onChange={setPlane}
          options={[{value: 'view', label: 'Facing you'}, {value: 'front', label: 'Front'}, {value: 'floor', label: 'Floor'}, {value: 'side', label: 'Side'}]} /></div>
      <MenuSwitch label="Follow the stroke" checked={toggles.follow} onChange={x => setToggles(t => ({...t, follow: x}))} /></>,
  };
  const studio = (
    <ConceptPanel sheetId="brush-editor" title="Brush Studio" className="m-wide zc-studio" dismissOnOutside={false}
      onBack={() => openSheetId('brushes')}>
      <div className="m-row zc-select-row"><span>Brush</span>
        <MenuSelect ariaLabel="Brush" value={brush} onChange={pick}
          options={(Object.keys(PRESETS) as Category[]).flatMap(c => PRESETS[c].map(n => ({value: n, label: n})))} /></div>
      <div className="zc-studio-body">
        <MenuTiles bookId="concept.sections" className="zc-sections" aria-label="Brush properties" columns={1} value={section}
          onChange={setSection} choices={SECTIONS.map(s => ({value: s.value, label: s.label, icon: s.icon}))} />
        <div className="zc-fields">
          <div className="zc-try" aria-label="Preview and try">
            <Stroke className="zc-preview" name={brush} size={v.size} opacity={v.opacity} colour={ink} />
            <TryPad size={v.size} opacity={v.opacity} colour={ink} />
          </div>
          {/* Owner 2026-11-22: 'each side menu click changes the height of the menu, annoying'. Every tab is drawn in the same
              grid cell, so the area is always as tall as the tallest tab; only the picked one shows (the others are inert).
              No section title: the lit tab on the left already names it. */}
          <div className="zc-panes">
            {SECTIONS.map(s => (
              <div key={s.value} className="zc-pane" data-on={s.value === section} inert={s.value !== section} aria-hidden={s.value !== section}>
                {fields[s.value]}
              </div>
            ))}
          </div>
        </div>
      </div>
      {saved && <MenuNote>Saved (demo only)</MenuNote>}
      <div className="m-row-group">
        <MenuButton bookId="concept.favourite" icon="star" label={favourite ? 'Favourite' : 'Add to favourites'} short="Favourite"
          className={favourite ? 'zc-on' : undefined} onClick={() => setFavourite(f => !f)} />
        <MenuButton bookId="concept.save" icon="save" label="Save brush" short="Save" onClick={() => { setSaved(true); window.setTimeout(() => setSaved(false), 1800); }} />
        <MenuButton bookId="concept.done" icon="check" label="Done" primary onClick={() => openSheetId('brushes')} />
      </div>
    </ConceptPanel>
  );
  return <>{brushes}{studio}</>;
}
