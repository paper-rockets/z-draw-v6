import React from 'react';
import {BookMenuItems, type BookMenuItem, type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MenuPanel} from '../menuKit/MenuPanel';
import {MENU_BOOK} from '../menuKit/book';
import {openSheetId} from '../studio/panelStore';
import {paperrocketsShapeFor} from '../../core/paperrockets/paperrocketsShapes';
import {renderBrushPreview} from '../../core/brushPreview';
import {getQualityProfile} from '../../utils/deviceProfile';
import type {StudioEngine} from '../../core/studioEngine';
import type {BrushSettings} from '../../types';
import {PAPERROCKETS_BRUSHES, applyPaperRocketsBrush} from '../../presets/paperrocketsBrushes';

/**
 * Edit brush (owner 2026-11-21: "an actual editor for the brush, so I can change the width, length, all of that,
 * like a real editor"; owner picked: length = taper at the ends AND tip shape; groups Shape, Steadiness, Pattern,
 * Surface; its own page with a big live preview). The rows come from the menu book (drawing.json, brush-editor).
 * Every slider changes the brush you draw with straight away (so it can be tried on the canvas); Cancel puts the
 * brush back as it was, Save keeps it in My brushes. Rows that would do nothing for this brush are hidden.
 */

const CURATED_PATTERNS = new Set(['dot', 'line', 'cross', 'terrazzo', 'stipple']);
const GLOW_MIN = 0.6, GLOW_MAX = 2; // materialCache: glow = max(1.5, emissiveIntensity * 2.5), so below 0.6 nothing changes

/** What this brush can change, so the editor only shows rows that do something. */
function abilities(s: BrushSettings) {
  const paperBuilder = Boolean(paperrocketsShapeFor(s)) && s.materialType !== 'cutout';
  const chosenLook = s.materialType === 'animated_fx' || s.materialType === 'matcap' || s.materialType === 'glow' || s.materialType === 'cutout' || (s.materialType === 'shaded' && !!s.litFinish);
  const paperMaterial = Boolean(s.rocketShape) && !chosenLook;
  const rocketPattern = paperMaterial && (s.rocketMaterial?.type === 'FLAT' || s.rocketMaterial?.type === 'SHADED') && (s.rocketMaterial?.pattern ?? 0) > 0;
  const curatedPattern = !paperMaterial && CURATED_PATTERNS.has(String(s.patternType));
  const canShine = !paperMaterial && !curatedPattern && s.materialType === 'shaded' && !s.litFinish && getQualityProfile().materialTier !== 'simple';
  const rocketGlow = paperMaterial && s.rocketMaterial?.type === 'GLOW';
  const canGlow = rocketGlow || (!paperMaterial && s.materialType === 'glow');
  return {
    paperBuilder, rocketPattern, curatedPattern, canShine, rocketGlow, canGlow,
    canTipAngle: !paperBuilder && s.profile === 'marker',
    canSmooth: !((s.steadyStrokeLevel ?? 0) > 0),
  };
}

const pct = (v: number | undefined, fallback: number) => Math.round((v ?? fallback) * 100);

/** The settings this editor owns that a new tip shape must not reset. */
function editorFields(s: BrushSettings): Partial<BrushSettings> {
  return {
    brushStartTaper: s.brushStartTaper, brushEndTaper: s.brushEndTaper, brushTipStretch: s.brushTipStretch,
    jitterStrength: s.jitterStrength, spatialJitterEnabled: s.spatialJitterEnabled, jitterFrequency: s.jitterFrequency,
    jitterAxis: s.jitterAxis, smoothingStrength: s.smoothingStrength, smoothingAlgorithm: s.smoothingAlgorithm, opacity: s.opacity,
  };
}

export interface BrushEditorSession {savedId?: string; previous: BrushSettings; name: string}

export const BrushEditorPanel: React.FC<{
  settings: BrushSettings;
  setBrushSettings: React.Dispatch<React.SetStateAction<BrushSettings>>;
  engine?: StudioEngine | null;
  session: BrushEditorSession;
  saveLabel: string;
  saveBlocked: boolean;
  onSave: () => void;
  onCancel: () => void;
}> = ({settings, setBrushSettings, engine, session, saveLabel, saveBlocked, onSave, onCancel}) => {
  const can = abilities(settings);
  const endTaper = settings.brushEndTaper ?? (settings.brushShape === 'line' ? settings.taperLength : 0) ?? 0;
  // Brush Studio (owner 2026-11-22): side tabs; Texture and Material show only for brushes that have them.
  const hasPattern = can.rocketPattern || can.curatedPattern;
  const hasMaterial = can.canShine || can.canGlow;
  // The 22 lab brushes (owner 2026-11-22): their own settings, shown only where the lab's editor showed them.
  const lab = settings.labBrush;
  const labIs = (...kinds: string[]) => Boolean(lab && kinds.includes(lab.kind));
  const canLabGrain = labIs('ribbon', 'wash', 'impasto', 'bristles', 'grain');
  const hasTexture = hasPattern || canLabGrain;
  // Glow for the lit lab brushes (the lab's Emission); flat ones (pens, dots, wash, hatch) have no lighting to glow with.
  const canLabGlow = Boolean(lab) && !labIs('wash', 'grain', 'spray', 'particles', 'hatch') && !lab?.unlit;
  const hasMaterialTab = hasMaterial || canLabGlow;
  const [tab, setTab] = React.useState('stroke');
  const editorTab = (tab === 'texture' && !hasTexture) || (tab === 'material' && !hasMaterialTab) || (tab === 'dynamics' && lab) ? 'stroke' : tab;
  const values = {
    editorSaveLabel: saveLabel,
    editorSaveBlocked: saveBlocked,
    editorTab,
    isLab: Boolean(lab),
    hasTexture,
    canLabDepth: labIs('tube', 'impasto'),
    canLabTwist: labIs('tube', 'ribbon', 'wash', 'impasto', 'bristles', 'hatch', 'leaves'),
    canLabScatter: labIs('grain', 'spray', 'particles', 'bristles'),
    canLabGrain,
    labDepth: Math.round((lab?.depth ?? 0.3) * 100),
    labTwist: Math.round((lab?.twist ?? 0) * 100),
    labSpacing: Math.round((lab?.spacing ?? 0.25) * 100),
    labScatter: Math.round((lab?.scatter ?? 0.35) * 100),
    labGrain: Math.round((lab?.grain ?? 0.25) * 100),
    canLabGlow,
    labTaper: Math.round((lab?.taper ?? 0.2) * 100),
    labGlow: Math.round((lab?.emission ?? 0) * 100),
    rocketShape: Boolean(settings.rocketShape),
    canTipAngle: can.canTipAngle,
    hasPattern,
    hasMaterial: hasMaterialTab,
    canWobbleDirection: !can.paperBuilder,
    canShine: can.canShine,
    canGlow: can.canGlow,
    pressure: Boolean(settings.pressureSensitivity),
    tipWidth: pct(settings.brushTipStretch, 1),
    tipAngle: Math.round(settings.chiselAngle ?? 45),
    startTaper: pct(settings.brushStartTaper ?? endTaper, 0),
    endTaper: pct(endTaper, 0),
    profile: settings.profile || 'ribbon',
    rocketTip: settings.rocketShape ?? 'RECT',
    wobble: pct(settings.jitterStrength ?? (settings.spatialJitterEnabled ? 0.25 : 0), 0),
    hasWobble: (settings.jitterStrength ?? (settings.spatialJitterEnabled ? 0.25 : 0)) > 0.001,
    wobbleWaves: Math.round(settings.jitterFrequency ?? 8),
    wobbleDirection: settings.jitterAxis || 'binormal',
    patternAmount: pct(can.rocketPattern ? settings.rocketMaterial?.density : settings.patternIntensity, can.rocketPattern ? 0.5 : 1),
    patternAngle: Math.round((can.rocketPattern ? settings.rocketMaterial?.rotation : settings.patternAngle) ?? 45),
    patternContrast: pct(can.rocketPattern ? settings.rocketMaterial?.contrast : settings.patternContrast, 1),
    shine: Math.round((1 - (settings.roughness ?? 0.35)) * 100),
    metal: pct(settings.metalness, 0.15),
    glow: can.rocketGlow ? pct(settings.rocketMaterial?.glow, 0.5)
      : Math.round(((Math.min(GLOW_MAX, Math.max(GLOW_MIN, settings.emissiveIntensity || 1)) - GLOW_MIN) / (GLOW_MAX - GLOW_MIN)) * 100),
  };
  const state = values.hasPattern ? 'brush-editor-pattern' : 'brush-editor';
  const base: ResolvedBookMenu | null = MENU_BOOK.getState(state, values);
  if (!base) throw new Error(`BrushEditorPanel: menu book state "${state}" is missing.`);
  // The brush name sits in the title (owner 2026-11-21: the old grey 'Editing ...' line was hard to read).
  const resolved: ResolvedBookMenu = {...base, title: `${base.title}: ${session.name}`};

  const set = (patch: (s: BrushSettings) => Partial<BrushSettings>) => setBrushSettings(previous => ({...previous, ...patch(previous)}));
  const setLab = (patch: Partial<NonNullable<BrushSettings['labBrush']>>) =>
    set(s => (s.labBrush ? {labBrush: {...s.labBrush, ...patch}} : {}));
  const setRocket = (patch: Partial<NonNullable<BrushSettings['rocketMaterial']>>) =>
    set(s => ({rocketMaterial: {...(s.rocketMaterial ?? {type: 'SHADED', pattern: 0}), ...patch}}));

  const onAction = (action: string, value: unknown, item: BookMenuItem) => {
    const n = Number(value);
    switch (action) {
      case 'brush.edit.tab': setTab(String(value)); return;
      case 'brush.edit.lab_depth': setLab({depth: n / 100}); return;
      case 'brush.edit.lab_twist': setLab({twist: n / 100}); return;
      case 'brush.edit.lab_spacing': setLab({spacing: n / 100}); return;
      case 'brush.edit.lab_scatter': setLab({scatter: n / 100}); return;
      case 'brush.edit.lab_grain': setLab({grain: n / 100}); return;
      case 'brush.edit.lab_taper': setLab({taper: n / 100}); return;
      case 'brush.edit.lab_glow': setLab({emission: n / 100}); return;
      case 'brush.pressure.toggle': set(() => ({pressureSensitivity: Boolean(value)})); return;
      case 'brush.edit.tip_width': set(() => ({brushTipStretch: n / 100})); return;
      case 'brush.edit.tip_angle': set(() => ({chiselAngle: n})); return;
      // The start keeps its own value once either end is moved, so moving one end never moves the other.
      case 'brush.edit.start_taper': set(s => ({brushStartTaper: n / 100, brushEndTaper: s.brushEndTaper ?? endTaper})); return;
      case 'brush.edit.end_taper': set(s => ({brushEndTaper: n / 100, brushStartTaper: s.brushStartTaper ?? endTaper})); return;
      case 'brush.edit.profile': set(() => ({profile: String(value) as BrushSettings['profile']})); return;
      case 'brush.edit.rocket_shape': {
        const tip = PAPERROCKETS_BRUSHES.find(brush => brush.shape === value);
        if (!tip) throw new Error(`BrushEditorPanel: unknown tip shape "${String(value)}".`);
        // A new tip keeps everything set in this editor (applyPaperRocketsBrush clears the taper).
        setBrushSettings(previous => ({...applyPaperRocketsBrush(tip, previous), ...editorFields(previous)}));
        return;
      }
      case 'brush.edit.wobble_waves': set(() => ({jitterFrequency: n})); return;
      case 'brush.edit.wobble_direction': set(() => ({jitterAxis: String(value) as BrushSettings['jitterAxis']})); return;
      case 'brush.edit.wobble': set(() => ({jitterStrength: n / 100, spatialJitterEnabled: n > 0})); return;
      case 'brush.edit.pattern_amount': if (can.rocketPattern) setRocket({density: n / 100}); else set(() => ({patternIntensity: n / 100})); return;
      case 'brush.edit.pattern_angle': if (can.rocketPattern) setRocket({rotation: n}); else set(() => ({patternAngle: n})); return;
      case 'brush.edit.pattern_contrast': if (can.rocketPattern) setRocket({contrast: n / 100}); else set(() => ({patternContrast: n / 100})); return;
      case 'brush.edit.shine': set(() => ({roughness: Math.max(0.05, 1 - n / 100)})); return;
      case 'brush.edit.metal': set(() => ({metalness: n / 100})); return;
      case 'brush.edit.glow':
        if (can.rocketGlow) setRocket({glow: n / 100});
        else set(() => ({emissiveIntensity: GLOW_MIN + (GLOW_MAX - GLOW_MIN) * n / 100}));
        return;
      case 'brush.edit.save': if (!saveBlocked) onSave(); return;
      case 'brush.edit.cancel': onCancel(); return;
      default: throw new Error(`BrushEditorPanel: unexpected action "${action}" at ${item.bookId}.`);
    }
  };

  const renderWidget = (item: BookMenuItem) => {
    if (item.widget !== 'brush-preview') throw new Error(`BrushEditorPanel: unexpected widget "${String(item.widget)}" at ${item.bookId}.`);
    return <BrushPreviewCanvas item={item} engine={engine} settings={settings} />;
  };

  // Back (owner 2026-11-22: "there's no Back"): returns to Brushes and keeps the changes on the brush in hand, like the X.
  const navigate = (go: string) => {
    if (go === 'brush') { openSheetId('brushes'); return; }
    throw new Error(`BrushEditorPanel: unexpected navigation to "${go}".`);
  };
  return <MenuPanel sheetId="brush-editor" resolved={resolved} trigger="tool-brush" dismissOnOutside={false} onNavigate={navigate}>
    <BookMenuItems items={resolved.items} resolved={resolved} onAction={onAction} renderWidget={renderWidget} onNavigate={navigate} />
  </MenuPanel>;
};

/** The live sample line: redrawn (once per frame at most) whenever the brush changes. */
function BrushPreviewCanvas({item, engine, settings}: {item: BookMenuItem; engine?: StudioEngine | null; settings: BrushSettings}) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const latest = React.useRef(settings);
  latest.current = settings;
  const {matcapTexture: _texture, ...plain} = settings;
  const signature = JSON.stringify(plain);
  React.useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !engine) return;
    let frame = 0, retry = 0;
    const draw = () => {
      const box = canvas.getBoundingClientRect();
      // Owner 2026-11-21 'brush preview is pixelated': the canvas matches the screen's own sharpness (phones are 3x),
      // and the line is drawn at twice that and shrunk down, which smooths its edges (the 3D picture has no edge smoothing).
      const ratio = Math.min(3, window.devicePixelRatio || 1);
      const width = Math.max(2, Math.round(box.width * ratio)), height = Math.max(2, Math.round(box.height * ratio));
      const scale = Math.min(2, 2400 / width);
      const bigWidth = Math.round(width * scale), bigHeight = Math.round(height * scale);
      const background = getComputedStyle(canvas).backgroundColor;
      const bg = /^rgb/.test(background) ? rgbToHex(background) : '#d0d0cc';
      const picture = renderBrushPreview(engine, latest.current, bigWidth, bigHeight, bg);
      if (!picture) return;
      const big = document.createElement('canvas');
      big.width = bigWidth; big.height = bigHeight;
      big.getContext('2d')?.putImageData(picture, 0, 0);
      canvas.width = width; canvas.height = height;
      const g = canvas.getContext('2d');
      if (!g) return;
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(big, 0, 0, width, height);
    };
    frame = requestAnimationFrame(draw);
    // Picture looks (matcaps) load their picture after the first draw: draw once more a moment later.
    retry = window.setTimeout(() => { frame = requestAnimationFrame(draw); }, 400);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(retry); };
  }, [engine, signature]);
  return <canvas ref={ref} className="m-brush-preview" data-menu-widget="brush-preview" data-book-id={item.bookId}
    data-book-kind={item.kind} role="img" aria-label={item.words} />;
}

function rgbToHex(css: string): string {
  const [r, g, b] = (css.match(/\d+(\.\d+)?/g) ?? ['208', '208', '204']).map(Number);
  return '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
}
