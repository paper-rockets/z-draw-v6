import React from 'react';
import { MENU_BOOK } from '../menuKit/book';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from '../menuKit/BookMenuItems';
import { MenuFrame } from '../menuKit/MenuFrame';
import type { Layer, TransformTargetScope } from '../../types';
import type { NavigatorLayout } from './JoystickNavigator';
import { haptics } from '../../utils/haptics';
import { useClearOfActions } from '../../shell/menuPlace';
import './navigatorControls.css';

export type NavigatorTransformMode = 'look' | 'move' | 'rotate' | 'scale';

export const MODE_LABELS: Record<NavigatorTransformMode, string> = { look: 'Orbit', move: 'Move', rotate: 'Rotate', scale: 'Scale' };

export interface NavigatorSettingsProps {
  theme?: 'light' | 'dark';
  targetScope?: TransformTargetScope;
  onSelectTargetScope?: (scope: TransformTargetScope) => void;
  layers?: Layer[];
  activeLayerId?: string | null;
  onSelectLayer?: (id: string) => void;
  layout: NavigatorLayout;
  onLayoutChange?: (layout: NavigatorLayout) => void;
  sensitivity?: number;
  onSensitivityChange?: (value: number) => void;
  projectionMode?: 'perspective' | 'orthographic';
  onToggleProjection?: () => void;
  transformMode: NavigatorTransformMode;
  onTransformModeChange: (mode: NavigatorTransformMode) => void;
  /** Modes this navigator supports; Resize is only offered where it is wired. */
  modes?: NavigatorTransformMode[];
  onSelectView?: (view: 'front' | 'side' | 'top' | 'angle') => void;
  onResetView?: () => void;
  onHide?: () => void;
  onDismiss: () => void;
}

/** One set of settings for every navigator concept. The artwork stays in its
 * own component; the controls come from the menu book (collar-view-controls). */
export function NavigatorSettings({
  targetScope: _targetScope, layout, onLayoutChange, sensitivity = 1, onSensitivityChange, projectionMode = 'perspective',
  onToggleProjection, transformMode, onTransformModeChange, onSelectView, onResetView, onHide, onDismiss, modes = ['look', 'move', 'rotate', 'scale'],
}: NavigatorSettingsProps) {
  const frameRef = React.useRef<HTMLElement>(null);
  const preset = [0.5, 1, 1.5, 2].find((value) => Math.abs(sensitivity - value) < 0.025) ?? '';
  const resolved = MENU_BOOK.getState('collar-view-controls', {
    'collar-mode': transformMode, 'collar-style': layout, 'collar-sensitivity': preset, 'collar-sensitivity-slider': sensitivity,
    'collar-projection': projectionMode, 'collar-camera-view': '',
    'has-style': Boolean(onLayoutChange), 'has-sensitivity': Boolean(onSensitivityChange), 'has-projection': Boolean(onToggleProjection),
    'has-view': Boolean(onSelectView), 'has-reset': Boolean(onResetView), 'has-hide': Boolean(onHide),
  }) as ResolvedBookMenu | null;
  if (!resolved) throw new Error('NavigatorSettings: unknown state collar-view-controls');
  const items = resolved.items.map((item) => item.id === 'collar-mode'
    ? { ...item, choices: (item.choices || []).filter((choice: { value: NavigatorTransformMode }) => modes.includes(choice.value)) } : item);
  const onAction = (action: string, value: unknown) => {
    haptics.trigger('light');
    switch (action) {
      case 'navigator.mode': onTransformModeChange(value as NavigatorTransformMode); return;
      case 'navigator.style': onLayoutChange?.(value as NavigatorLayout); return;
      case 'navigator.sensitivity': case 'navigator.sensitivitySlider': onSensitivityChange?.(Number(value)); return;
      case 'navigator.projection': if (projectionMode !== value) onToggleProjection?.(); return;
      case 'navigator.view': onSelectView?.(value as 'front' | 'side' | 'top' | 'angle'); return;
      case 'navigator.reset': onResetView?.(); return;
      case 'navigator.hide': onHide?.(); return;
      default: throw new Error(`NavigatorSettings: no handler for ${action}.`);
    }
  };
  useClearOfActions(() => frameRef.current, []);
  return (
    <MenuFrame ref={frameRef} bookId={resolved.id} menuId={resolved.menuId} title={resolved.title} icon={resolved.icon} surface={resolved.surface}
      bookValues={resolved.values} onClose={onDismiss}>
      <div className="m-content">
        <BookMenuItems items={items as BookMenuItem[]} resolved={resolved} onAction={onAction}
          onNavigate={(go) => { throw new Error(`NavigatorSettings: unexpected navigation to ${go}.`); }} />
      </div>
    </MenuFrame>
  );
}
