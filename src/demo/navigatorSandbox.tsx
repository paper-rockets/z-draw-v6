// Navigator sandbox (owner 2026-10-30: "make sandbox with the other gizmos that are in the code").
// The real StudioEngine with a few sample lines, and one navigator at a time, each mounted exactly as the app mounts it
// (same host component, same engine calls). "Pick the lines" selects the sample lines, as a tap with Select would.
// Not in the production build list. Open https://localhost:5252/navigator-sandbox.html (?g=<id> opens one).
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import '../index.css';
import { StudioEngine } from '../core/studioEngine';
import type { BrushSettings, StrokeDescriptor, StrokePoint, TransformTargetScope } from '../types';
import { TactileGizmoHost } from '../components/TactileGizmo/TactileGizmoHost';
import { DotGizmoHost } from '../components/DotGizmo/DotGizmoHost';
import { SpatialGizmoHost } from '../components/SpatialGizmo/SpatialGizmoHost';
import { SelectArrowsHost } from '../components/SelectArrows/SelectArrowsHost';

document.documentElement.dataset.layout = 'quiet';
document.documentElement.classList.add('dark');

const engine = new StudioEngine(document.getElementById('view')!);

// Sample lines: the app's first-launch brush (rect tip, flat paint), drawn through the same path as opened drawings.
const LINE: BrushSettings = {
  size: 0.02, opacity: 1, color: '#e0483c', solidColor: '#e0483c', brushPresetId: 'rocket_rect', rocketShape: 'RECT',
  rocketMaterial: { type: 'FLAT', pattern: 0 }, activeLookName: 'Flat Paint', pressureSensitivity: false,
  surfaceOffset: 0.002, materialType: 'shadeless', profile: 'conformal', drawingMode: 'spatial_3d',
} as BrushSettings;
const sampleIds: string[] = [];
['#e0483c', '#2f7de1', '#f2c14e', '#76b041'].forEach((colour, row) => {
  const points: StrokePoint[] = [];
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    points.push({
      position: new THREE.Vector3(-0.9 + t * 1.8, 0.4 + row * 0.28 + Math.sin(t * Math.PI * 2 + row) * 0.1, -0.2 + row * 0.15),
      normal: new THREE.Vector3(0, 0, 1), pressure: 1, isSurfaceHit: false, time: performance.now() + i * 8,
    } as StrokePoint);
  }
  const descriptor: StrokeDescriptor = {
    id: `sandbox_line_${row}`, layerId: engine.activeLayerId, tool: 'brush', points,
    settings: { ...LINE, color: colour, solidColor: colour }, createdAt: Date.now(),
  };
  engine.recreateStrokeFromDescriptor(descriptor);
  sampleIds.push(descriptor.id);
});
engine.markDirty();

// Owner 2026-10-30: just 5, one of each kind (no Dot 2, no old Joystick layouts, no old Sphere).
type Id = 'tactile' | 'arrows' | 'multi' | 'dot' | 'spatial';
const NAVIGATORS: { id: Id; label: string; hint: string; inApp: string }[] = [
  { id: 'tactile', label: 'Wheel (Tactile)', inApp: 'in the app now', hint: 'Drag the white ball or the arrows. Moves the camera, or the picked lines.' },
  { id: 'arrows', label: 'Select arrows', inApp: 'in the app now (shows with picked lines)', hint: 'Pick the lines first. Thin arrows move, the flat ring turns, the standing ring leans, the square sizes.' },
  { id: 'multi', label: 'Crown & Crescent', inApp: 'in the app (?gizmo=multi)', hint: 'Drag a ring, a dot or the middle.' },
  { id: 'dot', label: 'Dot', inApp: 'in the app (?gizmo=dot)', hint: 'Drag a dot or the middle.' },
  { id: 'spatial', label: 'Spatial', inApp: 'in the app (Test tools > Spatial gizmo)', hint: 'Drag its parts.' },
];

const readStart = (): Id => {
  const q = new URLSearchParams(window.location.search).get('g');
  return (NAVIGATORS.find((n) => n.id === q)?.id ?? 'tactile');
};

const Sandbox: React.FC = () => {
  const [pick, setPick] = useState<Id>(readStart);
  const [picked, setPicked] = useState(false);
  const scope: TransformTargetScope = picked ? 'selected_strokes' : 'none';
  useEffect(() => {
    engine.setSelectedStrokes(picked ? sampleIds : []);
    engine.markDirty();
  }, [picked]);
  useEffect(() => { (window as any).__sandboxPick = setPick; (window as any).__sandboxEngine = engine; }, []);
  const info = NAVIGATORS.find((n) => n.id === pick)!;
  const noop = () => {};
  return (
    <>
      <div id="sandbox-bar">
        {NAVIGATORS.map((n) => (
          <button key={n.id} type="button" data-testid={`sandbox-${n.id}`} aria-pressed={pick === n.id} onClick={() => setPick(n.id)}>{n.label}</button>
        ))}
        <button type="button" data-testid="sandbox-pick" aria-pressed={picked} onClick={() => setPicked((p) => !p)}>
          {picked ? 'Lines picked' : 'Pick the lines'}
        </button>
      </div>
      <div id="sandbox-hint">{info.label}: {info.inApp}. {info.hint}</div>
      {pick === 'tactile' && <TactileGizmoHost key="tactile" engine={engine} targetScope={scope} onUndo={() => engine.undo()} />}
      {pick === 'arrows' && <SelectArrowsHost key="arrows" engine={engine} targetScope={scope} />}
      {(pick === 'multi' || pick === 'dot') && <DotGizmoHost key={pick} engine={engine} variant={pick} targetScope={scope} setTool={noop} />}
      {pick === 'spatial' && <SpatialGizmoHost key="spatial" engine={engine} targetScope={scope} onUndo={() => engine.undo()} />}
    </>
  );
};

createRoot(document.getElementById('root')!).render(<Sandbox />);
