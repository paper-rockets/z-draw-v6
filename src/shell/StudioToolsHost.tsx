import React, { Suspense, lazy, useEffect, useState } from 'react';
import type { StudioEngine } from '../core/studioEngine';
import { setModelSource } from '../core/modelPacking';
import { openColourStudio } from './colourStudioNavigation';

export type StudioId = 'clay' | 'harmony';

/** Fired by the More tools list to open one of the studio windows. */
export const OPEN_STUDIO_EVENT = 'zd:open-studio';
export const openStudio = (id: StudioId): void => {
  if (id === 'harmony') { openColourStudio('harmony'); return; }
  window.dispatchEvent(new CustomEvent(OPEN_STUDIO_EVENT, { detail: { id } }));
};

// Clay is sculpted right in the drawing now (owner 2026-10-30: the old Clay window
// "feels like a different app copy pasted in"); ClayStudioDialog.tsx is no longer opened.
const ClayBar = lazy(() => import('./ClayModeBar').then((m) => ({ default: m.ClayModeBar })));

/** Holds whichever studio window is open. Loaded only when first used. */
export const StudioToolsHost: React.FC<{ startColour?: string; engine: StudioEngine | null }> = ({ startColour, engine }) => {
  const [open, setOpen] = useState<StudioId | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<{ id: StudioId }>).detail.id;
      if (id === 'harmony') { openColourStudio('harmony'); return; }
      setOpen(id);
    };
    window.addEventListener(OPEN_STUDIO_EVENT, on);
    return () => window.removeEventListener(OPEN_STUDIO_EVENT, on);
  }, []);
  if (!open || !engine) return null;
  const close = () => setOpen(null);
  return (
    <Suspense fallback={null}>
      {open === 'clay' && <ClayBar engine={engine} onClose={close} onPlace={(mesh, bytes) => {
        setModelSource(mesh, { via: 'buffer', name: 'Clay.glb', files: [{ fileName: 'Clay.glb', bytes }] });
        engine.addPrimitiveToScene(mesh, 'Clay', { keepPlace: true });
      }} />}
    </Suspense>
  );
};
