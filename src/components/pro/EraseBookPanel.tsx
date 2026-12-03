import React from 'react';
import type {BrushSettings, ToolType} from '../../types';
import {type EraserMode, writeEraserMode} from '../../core/eraserMode';
import {BookMenuItems, type BookMenuItem, type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MENU_BOOK} from '../menuKit/book';
import {MenuPanel} from '../menuKit/MenuPanel';

interface EraseBookPanelProps {
  eraserMode: EraserMode;
  isCutout: boolean;
  onEraserModeChange: (mode: EraserMode) => void;
  brushSettings?: BrushSettings;
  setBrushSettings?: React.Dispatch<React.SetStateAction<BrushSettings>>;
  setTool?: (tool: ToolType) => void;
}

const CUTOUT_SETTINGS: Partial<BrushSettings> = {
  materialType: 'cutout',
  activeLookName: 'Cutout',
  profile: 'ribbon',
  opacity: 1,
  shaderEffect: undefined,
  customShader: undefined,
  matcapUrl: undefined,
  matcapTexture: undefined,
  previewUrl: undefined,
  botanicalVariety: undefined,
  insectKind: undefined,
  brushPresetId: 'mask_cutout',
  rocketShape: undefined,
};

export const EraseBookPanel: React.FC<EraseBookPanelProps> = ({
  eraserMode,
  isCutout,
  onEraserModeChange,
  brushSettings,
  setBrushSettings,
  setTool,
}) => {
  const mode = isCutout ? 'cutout' : eraserMode;
  const base: ResolvedBookMenu|null = MENU_BOOK.getState('erase', {mode});
  if (!base) throw new Error('EraseBookPanel: menu book state "erase" is missing.');
  const resolved: ResolvedBookMenu = {
    ...base,
    items: base.items.map(item => item.id === 'mode'
      ? {...item, choices: item.choices.map((choice: Record<string, unknown>) => ({
          ...choice,
          disabled: Boolean(!setTool || (choice.value === 'cutout' && !setBrushSettings)),
        }))}
      : item),
  };

  const onAction = (action: string, value: unknown, item: BookMenuItem) => {
    if (action !== 'erase.mode.set') {
      throw new Error(`EraseBookPanel: unexpected Erase action "${action}" at ${item.bookId}.`);
    }
    if (value === 'cutout') {
      if (!setBrushSettings || !setTool) throw new Error('EraseBookPanel: Cutout callbacks are unavailable.');
      setBrushSettings(previous => ({...previous, ...CUTOUT_SETTINGS}));
      setTool('brush');
      return;
    }
    if (value !== 'whole' && value !== 'partial') {
      throw new Error(`EraseBookPanel: unexpected Erase mode "${String(value)}".`);
    }
    if (!setTool) throw new Error('EraseBookPanel: eraser tool callback is unavailable.');
    onEraserModeChange(value);
    writeEraserMode(value);
    setTool('eraser');
  };

  const onNavigate = (go: string) => {
    throw new Error(`EraseBookPanel: unexpected Erase navigation to "${go}".`);
  };

  return (
    <MenuPanel sheetId="erase" resolved={resolved} trigger="tool-erase">
      <BookMenuItems items={resolved.items} resolved={resolved} onAction={onAction}
        onNavigate={go => onNavigate(go)} />
    </MenuPanel>
  );
};
