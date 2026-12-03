import React, { useEffect, useState } from 'react';
import type { StudioEngine } from '../../core/studioEngine';
import { ADDED_LIGHTS_EVENT, type AddedLightInfo } from '../../core/addedLights';

const slider: React.CSSProperties = { flex: 1, minWidth: 0, accentColor: 'var(--zd-q-accent)' };

/** Scene tab rows for lights the owner added (the add buttons are in the Add menu since 2026-11-01):
 *  per light on/off, brightness, colour, position, delete. */
export const AddedLightsRows: React.FC<{ engine?: StudioEngine | null }> = ({ engine }) => {
  const controller = engine?.lightingController?.addedLights;
  const [lights, setLights] = useState<AddedLightInfo[]>(() => controller?.list() ?? []);
  // A light dragged in the scene (or cleared) shows its new place here too.
  useEffect(() => {
    if (!controller) return;
    const onChange = () => setLights(controller.list());
    window.addEventListener(ADDED_LIGHTS_EVENT, onChange);
    return () => window.removeEventListener(ADDED_LIGHTS_EVENT, onChange);
  }, [controller]);
  if (!controller) return null;

  const refresh = () => setLights(controller.list());
  const set = (id: number, patch: Parameters<typeof controller.update>[1]) => {
    controller.update(id, patch);
    refresh();
  };

  return (
    <>
      {lights.length > 0 && <li className="zd-group-label zd-look-head">Lights</li>}
      {lights.length > 0 && <li className="zd-scene-row"><span className="count">Drag a light's dot in the scene to move it.</span></li>}
      {lights.map((l) => (
        <React.Fragment key={l.id}>
          <li className="zd-scene-row">
            <span className="name">{l.label}</span>
            <input type="color" value={l.color} aria-label={`${l.label} colour`}
              onChange={(e) => set(l.id, { color: e.target.value })} style={{ width: 44, height: 44 }} />
            <button type="button" className="zd-btn" style={{ minHeight: 44, padding: '0 12px', borderRadius: 12 }}
              onClick={() => set(l.id, { on: !l.on })}>{l.on ? 'On' : 'Off'}</button>
            <button type="button" className="zd-btn" style={{ minHeight: 44, padding: '0 12px', borderRadius: 12 }}
              onClick={() => { controller.remove(l.id); refresh(); }}>Delete</button>
          </li>
          <li className="zd-scene-row"><span className="name">Brightness</span>
            <input type="range" min="0.1" max="3" step="0.1" value={l.brightness} style={slider} aria-label={`${l.label} brightness`}
              onChange={(e) => set(l.id, { brightness: parseFloat(e.target.value) })} /></li>
          <li className="zd-scene-row"><span className="name">Left / right</span>
            <input type="range" min="-5" max="5" step="0.1" value={l.x} style={slider} aria-label={`${l.label} left right`}
              onChange={(e) => set(l.id, { x: parseFloat(e.target.value) })} /></li>
          <li className="zd-scene-row"><span className="name">Height</span>
            <input type="range" min="-1" max="6" step="0.1" value={l.y} style={slider} aria-label={`${l.label} height`}
              onChange={(e) => set(l.id, { y: parseFloat(e.target.value) })} /></li>
          <li className="zd-scene-row"><span className="name">Front / back</span>
            <input type="range" min="-5" max="5" step="0.1" value={l.z} style={slider} aria-label={`${l.label} front back`}
              onChange={(e) => set(l.id, { z: parseFloat(e.target.value) })} /></li>
        </React.Fragment>
      ))}
    </>
  );
};
