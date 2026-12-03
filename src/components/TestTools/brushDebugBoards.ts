import * as THREE from 'three';
import type { BrushSettings, StrokeDescriptor, StrokePoint } from '../../types';
import type { StudioEngine } from '../../core/studioEngine';
import { ALL_ROCKETS_BRUSHES, applyCuratedBrush } from '../../presets/curatedBrushes';
import { worldSizeFromDisplay } from '../../shell/brushSize';
import { ALL_LOOKS, applyLook, looksIn } from '../colour/looks';

/** One test line: the label shown at the left of its row and the exact settings it is drawn with. */
export interface DebugCell { row: string; col: string; settings: BrushSettings }
export interface DebugBoard { rows: string[]; cols: string[]; cells: DebugCell[] }
export type BoardId = 'brushes' | 'materials' | 'looks' | 'shapes' | 'size' | 'opacity';

export const BOARDS: { id: BoardId; label: string }[] = [
  { id: 'brushes', label: 'Brushes: pressure on / off, 2 colours' },
  { id: 'materials', label: 'Materials: flat, shaded, glow' },
  { id: 'looks', label: 'Looks (glass, glowing, toon, moving)' },
  { id: 'shapes', label: '3D brushes (tip shapes)' },
  { id: 'size', label: 'Size only: small, medium, full' },
  { id: 'opacity', label: 'Opacity only: low, medium, full' },
];

const COLOURS: [string, string][] = [['#e0483c', 'red'], ['#2f7de1', 'blue']];
const SHAPES = ['POINTY', 'RECT', 'CUBE', 'MARKER', 'WIDEBRUSH', 'RIBBON'] as const;

const withColour = (s: BrushSettings, hex: string): BrushSettings => ({ ...s, color: hex, solidColor: hex });
const sized = (s: BrushSettings, display: number): BrushSettings => ({ ...s, size: worldSizeFromDisplay(display, s) });
const brush = (base: BrushSettings, id: string): BrushSettings => {
  const curated = ALL_ROCKETS_BRUSHES.find((b) => b.id === id)!;
  return { ...applyCuratedBrush(curated, base), opacity: 1, pressureSensitivity: true };
};

/** Same settings the Colour menu Material row gives (CompactColorStudioModal setRocketMaterial). */
function withMaterial(s: BrushSettings, type: 'FLAT' | 'SHADED' | 'GLOW'): BrushSettings {
  const needsShape = !s.rocketShape && type === 'GLOW';
  return {
    ...s,
    ...(needsShape ? { rocketShape: 'RECT' as const, profile: 'conformal' as const } : {}),
    rocketMaterial: { ...(s.rocketMaterial ?? { pattern: 0 }), type },
    materialType: type === 'SHADED' ? 'shaded' : 'shadeless',
    activeLookName: type === 'SHADED' ? 'Lit' : 'Flat Paint',
    shaderEffect: undefined, animatedEffect: undefined, customShader: undefined, matcapUrl: undefined, matcapTexture: undefined,
  };
}

/** Runs the real look picker code and waits for the settings it hands back (painted looks load a picture first). */
function lookSettings(preset: any, base: BrushSettings): Promise<BrushSettings | null> {
  return new Promise((resolve) => {
    let colour = base.color;
    const timer = window.setTimeout(() => resolve(null), 3000);
    applyLook(preset, {
      target: 'brush',
      onChangeColor: (hex) => { colour = hex; },
      onApplyBrushSettings: (patch) => { window.clearTimeout(timer); resolve({ ...base, color: colour, solidColor: colour, ...patch } as BrushSettings); },
    });
  });
}

export async function buildBoard(id: BoardId, current: BrushSettings): Promise<DebugBoard> {
  const base: BrushSettings = { ...current, rocketShape: undefined, rocketMaterial: undefined, opacity: 1 };
  const brushIds = ALL_ROCKETS_BRUSHES.map((b) => b.id);
  const brushName = (bid: string) => ALL_ROCKETS_BRUSHES.find((b) => b.id === bid)!.name;
  const cells: DebugCell[] = [];

  if (id === 'brushes') {
    const cols = ['pressure on, red', 'pressure on, blue', 'pressure off, red', 'pressure off, blue'];
    for (const bid of brushIds) {
      for (const pressure of [true, false]) {
        for (const [hex, name] of COLOURS) {
          const s = sized(withColour({ ...brush(base, bid), pressureSensitivity: pressure }, hex), 100);
          cells.push({ row: brushName(bid), col: `pressure ${pressure ? 'on' : 'off'}, ${name}`, settings: s });
        }
      }
    }
    return { rows: brushIds.map(brushName), cols, cells };
  }

  if (id === 'materials') {
    const types: ['FLAT' | 'SHADED' | 'GLOW', string][] = [['FLAT', 'flat'], ['SHADED', 'shaded'], ['GLOW', 'glow']];
    const cols: string[] = [];
    for (const [, t] of types) for (const [, c] of COLOURS) cols.push(`${t}, ${c}`);
    for (const bid of brushIds) {
      for (const [type, t] of types) {
        for (const [hex, c] of COLOURS) {
          const s = withMaterial(sized(withColour(brush(base, bid), hex), 100), type);
          cells.push({ row: brushName(bid), col: `${t}, ${c}`, settings: s });
        }
      }
    }
    return { rows: brushIds.map(brushName), cols, cells };
  }

  if (id === 'looks') {
    // Featured looks (glass, toon, metal...) then every moving look (fire, neon, hologram...), on the Flat Ribbon brush.
    const seen = new Set<string>();
    const presets = [...looksIn('featured'), ...ALL_LOOKS.filter((p) => p.type === 'effect' || p.type === 'shader')]
      .filter((p) => (seen.has(p.name) ? false : (seen.add(p.name), true)));
    const flat = sized(brush(base, 'streamline_ink'), 100);
    const rows: string[] = [];
    for (const preset of presets) {
      const s = await lookSettings(preset, flat);
      if (!s) continue;
      rows.push(preset.name);
      cells.push({ row: preset.name, col: 'pressure on', settings: s });
      cells.push({ row: preset.name, col: 'pressure off', settings: { ...s, pressureSensitivity: false } });
    }
    return { rows, cols: ['pressure on', 'pressure off'], cells };
  }

  if (id === 'shapes') {
    const types: ['FLAT' | 'SHADED' | 'GLOW', string][] = [['FLAT', 'flat'], ['SHADED', 'shaded'], ['GLOW', 'glow']];
    const cols: string[] = [];
    for (const [, t] of types) for (const [, c] of COLOURS) cols.push(`${t}, ${c}`);
    for (const shape of SHAPES) {
      for (const [type, t] of types) {
        for (const [hex, c] of COLOURS) {
          const s: BrushSettings = { ...sized(withColour(brush(base, 'conformal_bead'), hex), 100), profile: 'conformal', rocketShape: shape };
          cells.push({ row: shape, col: `${t}, ${c}`, settings: withMaterial(s, type) });
        }
      }
    }
    return { rows: [...SHAPES], cols, cells };
  }

  // One setting changed at a time: size at full opacity, or opacity at medium size.
  const steps: [number, string][] = id === 'size' ? [[10, 'small (10)'], [50, 'medium (50)'], [100, 'full (100)']]
    : [[0.2, 'low (20%)'], [0.5, 'medium (50%)'], [1, 'full (100%)']];
  for (const bid of brushIds) {
    for (const [value, label] of steps) {
      const b = withColour(brush(base, bid), COLOURS[0][0]);
      const s = id === 'size' ? sized(b, value) : { ...sized(b, 50), opacity: value };
      cells.push({ row: brushName(bid), col: label, settings: s });
    }
  }
  return { rows: brushIds.map(brushName), cols: steps.map(([, l]) => l), cells };
}

/** Where the board sits: a flat sheet through the orbit point, facing the camera as it was when drawn. */
export interface BoardFrame { origin: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; normal: THREE.Vector3 }

export const LINE_LENGTH = 0.8;
export const COL_STEP = 1.05;
export const ROW_STEP = 0.42;

export function boardFrame(engine: StudioEngine, board: DebugBoard): BoardFrame {
  const camera = engine.getCamera();
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
  const normal = camera.getWorldDirection(new THREE.Vector3()).negate().normalize();
  const width = board.cols.length * COL_STEP;
  const height = board.rows.length * ROW_STEP;
  const origin = engine.cameraTarget.clone().addScaledVector(right, -width / 2).addScaledVector(up, height / 2);
  return { origin, right, up, normal };
}

/** Start of a cell's line in world space (row 0 at the top). */
export function cellStart(frame: BoardFrame, row: number, col: number): THREE.Vector3 {
  return frame.origin.clone().addScaledVector(frame.right, col * COL_STEP + 0.1).addScaledVector(frame.up, -(row + 0.5) * ROW_STEP);
}

/** Draws every cell as a real stroke through the same path as opened drawings. Returns the new stroke ids. */
export function drawBoard(engine: StudioEngine, board: DebugBoard, frame: BoardFrame, layerId: string): string[] {
  const ids: string[] = [];
  const now = performance.now();
  board.cells.forEach((cell, index) => {
    const row = board.rows.indexOf(cell.row);
    const col = board.cols.indexOf(cell.col);
    const start = cellStart(frame, row, col);
    const count = 24;
    const points: StrokePoint[] = [];
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      // A gentle S curve so twisting and joins show; pressure rises and falls along the line.
      points.push({
        position: start.clone().addScaledVector(frame.right, t * LINE_LENGTH).addScaledVector(frame.up, Math.sin(t * Math.PI * 2) * 0.04),
        normal: frame.normal.clone(),
        surfaceOffset: cell.settings.surfaceOffset || 0.0045,
        pressure: 0.15 + 0.85 * Math.sin(t * Math.PI),
        isSurfaceHit: false,
        time: now + i * 8,
      });
    }
    const descriptor: StrokeDescriptor = {
      id: `brush_debug_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
      layerId,
      tool: 'brush',
      points,
      settings: { ...cell.settings, drawingMode: 'spatial_3d' },
      createdAt: Date.now(),
    };
    try {
      engine.recreateStrokeFromDescriptor(descriptor);
      ids.push(descriptor.id);
    } catch (error) {
      console.error('[brush debug] could not draw', cell.row, cell.col, error);
    }
  });
  engine.markDirty();
  return ids;
}

/** Removes the test lines again through the normal select + delete path. */
export function clearBoard(engine: StudioEngine, ids: string[]): void {
  const alive = new Set(engine.getStrokeIds());
  for (const id of ids) {
    if (!alive.has(id)) continue;
    engine.selectStroke(id);
    engine.deleteSelectedStroke();
  }
  engine.selectStroke(null);
  engine.markDirty();
}
