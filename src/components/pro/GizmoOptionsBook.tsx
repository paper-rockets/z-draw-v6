import React, { useMemo, useState } from 'react';
import type { StudioEngine } from '../../core/studioEngine';
import type { TransformTargetScope } from '../../types';
import { applyExactTransform, type ExactTransformAxis, type ExactTransformKind } from '../TransformGizmos/exactTransform';
import { getTransformHostCommandInfo, runTransformHostCommand } from '../TactileGizmo/tactileCommands';
import { haptics } from '../../utils/haptics';
import { MENU_BOOK } from '../menuKit/book';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from '../menuKit/BookMenuItems';
import { MenuFrame } from '../menuKit/MenuFrame';
import { useMenuPlace } from '../../shell/menuPlace';
import { useDismissibleSurface } from '../../hooks/useDismissibleSurface';

type Props = { open: boolean; onClose: () => void; engine: StudioEngine; scope: TransformTargetScope; stateId: string; triggerTestId?: string };

/** Book-driven shared transform controls, hosted beside Crown, Collar and Spatial. */
export function GizmoOptionsBook({ open, onClose, engine, scope, stateId, triggerTestId = 'gizmo-options-gear' }: Props) {
  const ref = React.useRef<HTMLElement>(null);
  const [kind, setKind] = useState<ExactTransformKind>('distance');
  const [axis, setAxis] = useState<ExactTransformAxis>('x');
  const [value, setValue] = useState('0.50 m');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const host = useMemo(() => ({ engine, getScope: () => scope, onUndo: () => undefined, onRedo: () => undefined }), [engine, scope]);
  const resolved = MENU_BOOK.getState(stateId, {
    'transform-kind': kind,
    'move-axis': axis,
    'rotate-axis': axis,
    'scale-axis': axis,
    'transform-value': value,
    navigator: stateId.startsWith('crown') ? 'crown' : stateId.startsWith('collar') ? 'collar' : stateId.startsWith('puck') ? 'puck' : 'spatial',
  }) as ResolvedBookMenu | null;
  if (!resolved) throw new Error(`GizmoOptionsBook: unknown state ${stateId}`);
  useMenuPlace(ref, open, triggerTestId);
  useDismissibleSurface({ isOpen: open, onClose, surfaceRef: ref });

  const items = resolved.items.map(item => {
    if (item.action === 'transform.centre' || item.action === 'transform.flip') {
      const command = item.id === 'transform-centre' ? 'centre' : item.id === 'transform-flip-x' ? 'flip-x' : 'flip-y';
      return { ...item, disabled: !getTransformHostCommandInfo(command, host).enabled };
    }
    if (item.action === 'transform.apply') return { ...item, disabled: !engine || scope === 'none' || scope === 'sheet' };
    return item;
  });
  const onAction = (action: string, next: unknown, item: BookMenuItem) => {
    switch (action) {
      case 'transform.centre': haptics.trigger('medium'); runTransformHostCommand('centre', host); setRevision(n => n + 1); return;
      case 'transform.flip': {
        const cmd = String(item.value) === 'x' ? 'flip-x' : 'flip-y';
        haptics.trigger('medium'); runTransformHostCommand(cmd, host); setRevision(n => n + 1); return;
      }
      case 'transform.kind': {
        const nextKind = String(next) as ExactTransformKind;
        setKind(nextKind); setAxis(nextKind === 'distance' ? 'x' : nextKind === 'angle' ? 'screen' : 'uniform');
        setValue(nextKind === 'distance' ? '0.50 m' : nextKind === 'angle' ? '45°' : '1.50×'); setError(''); return;
      }
      case 'transform.axis': setAxis(String(next) as ExactTransformAxis); return;
      case 'transform.value': setValue(String(next)); setError(''); return;
      case 'transform.apply':
        try {
          if (!applyExactTransform(engine, scope, { kind, axis, value })) { setError('Select something first'); return; }
          haptics.trigger('medium'); setError(''); setRevision(n => n + 1);
        } catch (cause) { setError(cause instanceof Error ? cause.message : 'Enter a valid value'); }
        return;
      default: throw new Error(`GizmoOptionsBook: no handler for ${action} (${item.bookId}).`);
    }
  };

  if (!open) return null;
  return <MenuFrame ref={ref} bookId={resolved.id} menuId={resolved.menuId} testId="gizmo-options" title={resolved.title}
    icon={resolved.icon} surface={resolved.surface} bookValues={{ ...resolved.values, revision }} onClose={onClose}>
    <div className="m-content" data-theme="dark">
      {scope === 'sheet' ? <p>Change sheet size in Sheet controls.</p> : <BookMenuItems items={items} resolved={resolved} onAction={onAction}
        onNavigate={go => { throw new Error(`GizmoOptionsBook: unexpected navigation to ${go}.`); }} />}
      {error && <p className="m-note" role="alert">{error}</p>}
    </div>
  </MenuFrame>;
}
