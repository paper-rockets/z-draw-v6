import React from 'react';
import {BrushSettings, SmoothingAlgorithm, SnapMagnetMode} from '../../types';
import {haptics} from '../../utils/haptics';
import {BookMenuItems, type BookMenuItem, type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MENU_BOOK} from '../menuKit/book';
import {MenuPanel} from '../menuKit/MenuPanel';

interface ShapesSheetProps {
  brushSettings: BrushSettings;
  setBrushSettings: React.Dispatch<React.SetStateAction<BrushSettings>>;
  theme?: 'light' | 'dark';
}

export const ShapesSheet: React.FC<ShapesSheetProps> = ({brushSettings, setBrushSettings}) => {
  const predictiveOn = brushSettings.shapeSnapping ?? false;
  const straightOnly = brushSettings.straightLineMode ?? false;
  const level = Math.round(brushSettings.predictiveLevel ?? 3);
  const cleanupLevel = !predictiveOn || straightOnly ? 0 : level <= 1 ? 1 : level <= 3 ? 3 : 5;
  const steadyLevel = Math.round(brushSettings.steadyStrokeLevel ?? 0);
  const magnetMode: SnapMagnetMode = brushSettings.magnetMode ?? 'none';
  const magnetRadius = brushSettings.magnetRadius ?? 0.05;
  const resolved: ResolvedBookMenu | null = MENU_BOOK.getState('line-help-basic', {
    drawingMode: brushSettings.drawingMode ?? 'surface',
    magnetMode,
    magnetRadiusCm: magnetRadius * 100,
    steadyLevel,
    cleanupLevel,
    'cleanup-active': cleanupLevel > 0,
    snapShapes: predictiveOn && !straightOnly && brushSettings.shapeRecognition === true,
    shapeRecognition: brushSettings.shapeRecognition === true,
    straightLine: straightOnly,
    angleSnapping: brushSettings.angleSnapping !== false,
    smoothingAlgorithm: brushSettings.smoothingAlgorithm ?? 'streamline',
    smoothingStrength: brushSettings.smoothingStrength ?? 0.55,
  });

  if (!resolved) throw new Error('ShapesSheet: menu book state "line-help-basic" is missing.');

  const update = (patch: Partial<BrushSettings>) => {
    haptics.trigger('light');
    setBrushSettings(previous => ({...previous, ...patch}));
  };

  const onAction = (action: string, value: unknown, _item: BookMenuItem) => {
    switch (action) {
      case 'brush.magnet_mode':
        update({magnetMode: value as SnapMagnetMode});
        return;
      case 'brush.magnet_radius':
        update({magnetRadius: Number(value) / 100});
        return;
      case 'brush.steady_level':
        update({steadyStrokeLevel: Number(value)});
        return;
      case 'brush.cleanup_level': {
        const nextLevel = Number(value);
        update(nextLevel === 0
          ? {shapeSnapping: false}
          : {shapeSnapping: true, straightLineMode: false, predictiveLevel: nextLevel, shapeSnapTolerance: undefined});
        return;
      }
      case 'brush.shape_recognition.toggle':
        // One switch (owner 2026-11-13): on = tidy-up at level 3 plus shape snapping, off = both off.
        update(Boolean(value)
          ? {shapeSnapping: true, straightLineMode: false, predictiveLevel: 3, shapeRecognition: true, shapeSnapTolerance: undefined}
          : {shapeSnapping: false, shapeRecognition: false});
        return;
      case 'brush.straight_line.toggle':
        update({
          straightLineMode: Boolean(value),
          shapeSnapping: Boolean(value) ? false : brushSettings.shapeSnapping,
        });
        return;
      case 'brush.angle_snapping.toggle':
        update({angleSnapping: Boolean(value)});
        return;
      case 'brush.smoothing_algorithm':
        update({smoothingAlgorithm: value as SmoothingAlgorithm});
        return;
      case 'brush.smoothing_strength':
        update({smoothingStrength: Number(value)});
        return;
      default:
        throw new Error(`ShapesSheet: unexpected Line help action "${action}".`);
    }
  };

  const onNavigate = (go: string) => {
    throw new Error(`ShapesSheet: unexpected Line help navigation to "${go}".`);
  };

  return (
    <MenuPanel sheetId="shapes" resolved={resolved} trigger="tool-draw" onNavigate={onNavigate}>
      <BookMenuItems
        items={resolved.items}
        resolved={resolved}
        onAction={onAction}
        onNavigate={(go) => onNavigate(go)}
      />
    </MenuPanel>
  );
};
