import type React from 'react';
import { haptics } from '../../utils/haptics';
import { closeSheet, openAddWithNotice } from '../studio/panelStore';
import { BrushSettings, ActiveGuideReference, TransformTargetScope, ToolType } from '../../types';
import type { Placement } from './dockData';

export interface PlacementArgs {
  settings: BrushSettings;
  setBrushSettings?: React.Dispatch<React.SetStateAction<BrushSettings>>;
  setTool?: (tool: ToolType) => void;
  activeGuide?: ActiveGuideReference | null;
  targetScope?: TransformTargetScope;
  onSelectTargetScope?: (scope: TransformTargetScope) => void;
}

/** Where the pen draws now (surface, open air or guide rail) and how to change it. Shared by the Where panel and the new bottom strip. */
export function usePlacement({ settings, setBrushSettings, setTool, activeGuide = null, targetScope, onSelectTargetScope }: PlacementArgs) {
  const placement: Placement =
    activeGuide && targetScope === 'guide'
      ? 'guide'
      : settings.drawingMode === 'spatial_3d'
        ? 'space'
        : settings.surfaceTarget === 'sheet' ? 'sheet' : 'surface';

  const selectPlacement = (next: Placement) => {
    haptics.trigger('light');
    setTool?.('brush');
    if (next === 'guide') {
      if (!activeGuide) {
        openAddWithNotice('Guide Rail needs a guide first. Open More tools → Drawing guides to create one, then choose Guide Rail again.');
        return;
      }
      setBrushSettings?.((previous) => ({ ...previous, drawingMode: 'surface' }));
      onSelectTargetScope?.('guide');
      closeSheet();
      return;
    }
    setBrushSettings?.((previous) => ({
      ...previous,
      drawingMode: next === 'space' ? 'spatial_3d' : 'surface',
      surfaceTarget: next === 'sheet' ? 'sheet' : 'model',
      stickAndAirDraw: false,
    }));
    if (targetScope === 'guide') onSelectTargetScope?.('active_layer');
    closeSheet();
  };

  return { placement, selectPlacement };
}
