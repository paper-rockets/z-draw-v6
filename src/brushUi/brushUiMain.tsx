// Owner 2026-11-22: "a full working copy of Draw app, html, without all menus, except for brush" + "no engine, just
// really the full ui" + "plus main menu". The real Z Draw bars (main menu) and the real Brush menus (Brush, Edit brush,
// My brushes, Brush size, Opacity) with no 3D drawing behind them. Other bar buttons show but open nothing.
// Built into one stand-alone file by scripts/build-brush-ui.mjs (dist-brush-ui/z-draw-brush-ui.html).
import React, {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../index.css';
import '../../layout-studio/menu-kit.css';
import '../shell/shell-menus.css';
import '../shell/shell-seethrough.css';
import '../shell/shell.css';
import '../components/pro/ProResponsive.css';
import '../shell/shell-boxes.css';
import {QuietShell} from '../shell/QuietShell';
import {LayoutToolbar} from '../components/pro/LayoutToolbar';
import {APP_LAYOUT, editorColourVars, menuStyleVars} from '../components/pro/appLayout';
import {isReadableMenuColour, menuLookIsDark, MENU_COLOURS_EVENT, readMenuColours} from '../shell/customTheme';
import {installLastTapTracker} from '../shell/lastTap';
import {BrushConceptDemo} from './BrushConceptDemo';
import {ColorStudioModal} from '../components/CompactColorStudioModal';

// Brush concept demo (owner 2026-11-22): built with `--mode concept`, or add ?concept to the dev page.
const CONCEPT = import.meta.env.MODE === 'concept' || new URLSearchParams(location.search).has('concept');
import type {BrushSettings, ToolType} from '../types';

document.documentElement.dataset.layout = 'quiet';
if (CONCEPT) document.documentElement.dataset.brushConcept = 'on'; // brushConceptDemo.css hides the app's own Brush menu only then
installLastTapTracker();

/** Same first brush as the app (App.tsx DEFAULT_BRUSH_SETTINGS). */
const FIRST_BRUSH: BrushSettings = {
  size: 0.01, opacity: 1.0, color: '#000000', solidColor: '#000000', roughness: 0.8, metalness: 0.0, emissiveIntensity: 0.0,
  brushPresetId: 'rocket_rect', rocketShape: 'RECT', rocketMaterial: {type: 'FLAT', pattern: 0}, activeLookName: 'Flat Paint',
  pressureSensitivity: true, archSegments: 5, domeFactor: 0.2, surfaceOffset: 0.002, taperLength: 0.05, stencilMasking: false,
  autoRecalculateNormals: true, smoothingAlgorithm: 'streamline', smoothingStrength: 0.85, materialType: 'shadeless',
  profile: 'conformal', patternType: 'none', patternScale: 4.0, patternIntensity: 1.0, patternAngle: 45, patternContrast: 1.0,
  chiselAngle: 45, aspectRatio: 3.5, brushShape: 'wide_flat', brushWidthMultiplier: 1.5, straightLineMode: false,
  magneticEndpointSnapping: true, shapeSnapping: false, shapeSnapTolerance: undefined, predictiveLevel: 3,
  shapeRecognition: false, angleSnapping: true, steadyStrokeLevel: 0, magnetMode: 'none', magnetRadius: 0.05,
};

/** Bar buttons that work here: the brush ones. Every other button is shown but does nothing. */
const BRUSH_KEYS = new Set(['draw', 'brush', 'brushsize', 'size', 'opacity', 'pressure']);
// Brush concept demo: the Colour button works too, so 'Use current colour' can be tried (owner 2026-11-22).
if (CONCEPT) BRUSH_KEYS.add('colour');

function BrushUi() {
  const [settings, setSettings] = useState<BrushSettings>(FIRST_BRUSH);
  const [tool, setTool] = useState<ToolType>('brush' as ToolType);
  const [colourOpen, setColourOpen] = useState(false);

  // Menu colours and look, as ProShell sets them in the app.
  useEffect(() => {
    if (!APP_LAYOUT) return;
    const root = document.documentElement;
    const layout = APP_LAYOUT;
    const style = menuStyleVars(layout.menuStyle);
    const apply = () => {
      const colours = readMenuColours('layout');
      const dark = menuLookIsDark(colours, false);
      const base = editorColourVars(layout.colours, dark ? 'dark' : undefined);
      Object.entries({...base, ...style}).forEach(([name, value]) => root.style.setProperty(name, value));
      root.dataset.editorTheme = dark ? 'dark' : layout.colours.theme;
      root.style.setProperty('--zd-ed-bg', isReadableMenuColour(colours.background, base['--zd-ed-fg']) ? colours.background : base['--zd-ed-bg']);
      root.style.setProperty('--zd-ed-surface', isReadableMenuColour(colours.surface, base['--zd-ed-fg']) ? colours.surface : base['--zd-ed-surface']);
    };
    root.dataset.appLayout = 'on';
    apply();
    window.addEventListener(MENU_COLOURS_EVENT, apply);
    return () => window.removeEventListener(MENU_COLOURS_EVENT, apply);
  }, []);

  // Non-brush bar buttons: swallow the tap before the bar sees it.
  useEffect(() => {
    const stop = (event: Event) => {
      const brick = event.target instanceof Element ? event.target.closest('.zd-applayout-brick') : null;
      const key = brick?.getAttribute('data-key');
      if (brick && key && !BRUSH_KEYS.has(key)) { event.stopPropagation(); event.preventDefault(); }
    };
    const kinds = ['pointerdown', 'pointerup', 'click', 'keydown'];
    kinds.forEach(kind => window.addEventListener(kind, stop, true));
    return () => kinds.forEach(kind => window.removeEventListener(kind, stop, true));
  }, []);

  if (!APP_LAYOUT) return <p style={{padding: 16}}>The bar layout file (layout-studio/app-layout.json) is missing.</p>;
  return (
    <div className="zd-brush-ui" style={{position: 'fixed', inset: 0, background: '#e9e8e4'}}>
      <QuietShell>
        <LayoutToolbar layout={APP_LAYOUT} engine={null} theme="light" tool={tool} setTool={setTool}
          brushSettings={settings} setBrushSettings={setSettings} canUndo={false} canRedo={false}
          onOpenColorStudio={CONCEPT ? () => setColourOpen(true) : undefined} isColorStudioOpen={colourOpen} />
        {CONCEPT && <BrushConceptDemo colour={settings.color} />}
        {/* Brush concept demo: the app's own Colour menu, wired as AppModalHost does, so 'Use current colour' can be tried. */}
        {CONCEPT && <ColorStudioModal isOpen={colourOpen} onClose={() => setColourOpen(false)} theme="light" brushSettings={settings}
          currentColor={settings.color || '#000000'}
          onChangeColor={hex => setSettings(prev => ({...prev, color: hex, solidColor: hex}))}
          onApplyBrushSettings={next => setSettings(prev => ({...prev, ...next}))} />}
      </QuietShell>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<BrushUi />);
