import React from 'react';
import { Eye, EyeSlash, Lock, LockOpen, DotsThree, ArrowUp, ArrowDown, Sliders, Tag, FolderMinus, FolderPlus, Target } from '@phosphor-icons/react';
import { CaretRight, CaretDown, PencilSimple, Stack, Eraser, Copy, Trash, Plus } from '../../icons/approvedIcons';
import { Layer, LayerBlendMode } from '../../types';
import { StudioEngine } from '../../core/studioEngine';
import { LayerThumbnail } from './LayerThumbnail';
import { BLEND_MODES, COLOR_TAGS } from './layerTypes';

export interface QuietLayerRowProps {
  item: Layer;
  isActive: boolean;
  depth: number;
  effVisible: boolean;
  effLocked: boolean;
  rawIdx: number;
  totalLayers: number;
  engine?: StudioEngine | null;
  editingNameId: string | null;
  nameInputValue: string;
  actionsOpenId: string | null;
  chooser: 'blend' | 'tag' | null;
  canIndent: boolean;
  canMergeDown: boolean;
  onSelect: () => void;
  onToggleCollapse: (e: React.MouseEvent) => void;
  onToggleVisibility: (e: React.MouseEvent) => void;
  onToggleLock: (e: React.MouseEvent) => void;
  solo?: boolean;
  onToggleSolo?: (e: React.MouseEvent) => void;
  onStartRename: (e: React.MouseEvent) => void;
  onNameChange: (val: string) => void;
  onSaveRename: () => void;
  onCancelRename: () => void;
  onToggleActions: (e: React.MouseEvent) => void;
  onSetChooser: (ch: 'blend' | 'tag' | null) => void;
  onMoveUp: (e: React.MouseEvent) => void;
  onMoveDown: (e: React.MouseEvent) => void;
  onMergeDown: (e: React.MouseEvent) => void;
  onClearStrokes: (e: React.MouseEvent) => void;
  onDuplicate: (e: React.MouseEvent) => void;
  onIndent: (e: React.MouseEvent) => void;
  onOutdent: (e: React.MouseEvent) => void;
  onDelete: (e: React.MouseEvent) => void;
  onSetBlendMode: (mode: LayerBlendMode) => void;
  onSetColorTag: (color: string) => void;
  onSetOpacity: (opacity: number) => void;
  onAddChildLayer?: () => void;
  hideActionToggle?:boolean;
  bookId?:string;
  canClearStrokes?:boolean;
}

export const QuietLayerRow: React.FC<QuietLayerRowProps> = ({
  item,
  isActive,
  depth,
  effVisible,
  effLocked,
  rawIdx,
  totalLayers,
  engine,
  editingNameId,
  nameInputValue,
  actionsOpenId,
  chooser,
  canIndent,
  canMergeDown,
  onSelect,
  onToggleCollapse,
  onToggleVisibility,
  onToggleLock,
  solo,
  onToggleSolo,
  onStartRename,
  onNameChange,
  onSaveRename,
  onCancelRename,
  onToggleActions,
  onSetChooser,
  onMoveUp,
  onMoveDown,
  onMergeDown,
  onClearStrokes,
  onDuplicate,
  onIndent,
  onOutdent,
  onDelete,
  onSetBlendMode,
  onSetColorTag,
  onSetOpacity,
  onAddChildLayer,
  hideActionToggle=false,
  bookId,
  canClearStrokes=true,
}) => {
  const isGroup = item.type === 'group';
  const [revision, setRevision] = React.useState(0);

  React.useEffect(() => {
    const handleUpdate = () => setRevision((r) => r + 1);
    window.addEventListener('zd:strokes-changed', handleUpdate);
    return () => window.removeEventListener('zd:strokes-changed', handleUpdate);
  }, []);

  const strokeCount = React.useMemo(() => {
    if (isGroup) return 0;
    if (item.strokeIds && item.strokeIds.length > 0) return item.strokeIds.length;
    if (!engine) return 0;
    try {
      const strokesMap = (engine as any).strokes as Map<string, { descriptor: any }> | undefined;
      if (!strokesMap) return 0;
      let count = 0;
      strokesMap.forEach(({ descriptor }) => {
        if (descriptor && descriptor.layerId === item.id) count++;
      });
      return count;
    } catch {
      return 0;
    }
  }, [isGroup, item.strokeIds, item.id, engine, revision]);

  const countText = isGroup ? '' : `${strokeCount} line${strokeCount === 1 ? '' : 's'}`;

  return (
    <div
      onClick={onSelect}
      role="group"
      tabIndex={0}
      aria-label={`${isGroup ? 'Group' : 'Layer'} ${item.name}${isActive ? ', selected' : ''}`}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        onSelect();
      }}
      className="zd-layer-row"
      data-book-id={bookId}
      data-item={item.id}
      data-action={bookId?'scene.layer.select':undefined}
      data-active={isActive ? 'true' : 'false'}
      style={{ paddingLeft: `${8 + depth * 12}px` }}
    >
      <div className="zd-layer-main">
        {/* Expand / Collapse Chevron for Groups */}
        {isGroup ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={item.collapsed ? 'Expand group' : 'Collapse group'}
            className="zd-layer-btn"
          >
            {item.collapsed ? <CaretRight weight="light" size={14} /> : <CaretDown weight="light" size={14} />}
          </button>
        ) : depth > 0 ? (
          <div style={{ width: 14 }} />
        ) : null}

        {/* Layer Thumbnail */}
        <LayerThumbnail layer={item} engine={engine} isExpanded={!item.collapsed} />

        {/* Title / Inline Rename */}
        {editingNameId === item.id ? (
          <input
            type="text"
            value={nameInputValue}
            autoFocus
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onNameChange(e.target.value)}
            onBlur={onSaveRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onSaveRename();
              if (e.key === 'Escape') onCancelRename();
            }}
            className="zd-layer-rename-input"
          />
        ) : (
          <span
            onDoubleClick={onStartRename}
            className="zd-layer-name"
            title="Double-click to rename"
          >
            {item.name}
          </span>
        )}

        {/* Line Count Badge */}
        {countText && <span className="zd-layer-count">{countText}</span>}

        {/* Visibility Toggle */}
        <button
          type="button"
          onClick={onToggleVisibility}
          className="zd-layer-btn"
          title="Show or hide"
          aria-label={item.visible ? `Hide ${item.name}` : `Show ${item.name}`}
          data-on={item.visible && effVisible ? 'true' : 'false'}
        >
          {item.visible && effVisible ? <Eye weight="light" size={18} /> : <EyeSlash weight="light" size={18} />}
        </button>

        {/* Solo: show only this layer */}
        {onToggleSolo && (
          <button
            type="button"
            onClick={onToggleSolo}
            className="zd-layer-btn"
            title="Show only this layer"
            aria-label={solo ? `Stop showing only ${item.name}` : `Show only ${item.name}`}
            data-testid="layer-solo"
            data-on={solo ? 'true' : 'false'}
          >
            <Target weight={solo ? 'fill' : 'light'} size={18} />
          </button>
        )}

        {/* Lock Toggle */}
        <button
          type="button"
          onClick={onToggleLock}
          className="zd-layer-btn"
          title="Lock or unlock"
          aria-label={item.locked ? `Unlock ${item.name}` : `Lock ${item.name}`}
          data-on={item.locked || effLocked ? 'true' : 'false'}
        >
          {item.locked || effLocked ? <Lock weight="light" size={18} /> : <LockOpen weight="light" size={18} />}
        </button>
      </div>

      {/* Expanded Actions & Opacity Slider for Selected Layer */}
      {isActive && (
        <div className="zd-layer-detail" onClick={(e) => e.stopPropagation()}>
          {!hideActionToggle&&<div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              data-testid="layer-actions"
              aria-expanded={actionsOpenId === item.id}
              onClick={onToggleActions}
              className="zd-btn flex-1 flex items-center justify-center gap-2"
              style={{
                minHeight: 40,
                borderRadius: 10,
                background: 'var(--zd-q-surface)',
                border: '1px solid var(--zd-q-line)',
                fontSize: 13,
                fontWeight: 500,
                color: 'var(--zd-q-ink)',
              }}
            >
              <DotsThree weight="light" size={18} />
              {actionsOpenId === item.id ? 'Hide actions' : 'Layer actions'}
            </button>
          </div>}

          {actionsOpenId === item.id && (
            <div className="grid grid-cols-2 gap-1.5" style={{ marginTop: 6 }} role="group" aria-label={`Actions for ${item.name}`}>
              {[
                { key: 'rename', label: 'Rename', icon: PencilSimple, run: onStartRename },
                { key: 'up', label: 'Move up', icon: ArrowUp, run: onMoveUp, disabled: rawIdx === 0 },
                { key: 'down', label: 'Move down', icon: ArrowDown, run: onMoveDown, disabled: rawIdx === totalLayers - 1 },
                {
                  key: 'merge',
                  label: 'Merge down',
                  icon: Stack,
                  disabled: isGroup || !canMergeDown,
                  run: onMergeDown,
                },
                {
                  key: 'clear',
                  label: 'Clear layer',
                  icon: Eraser,
                  disabled: isGroup||!canClearStrokes,
                  run: onClearStrokes,
                },
                {
                  key: 'blend',
                  label: `Blend: ${BLEND_MODES.find((m) => m.id === (item.blendMode || 'normal'))?.label ?? 'Normal'}`,
                  icon: Sliders,
                  disabled: isGroup,
                  run: (e: React.MouseEvent) => {
                    e.stopPropagation();
                    onSetChooser(chooser === 'blend' ? null : 'blend');
                  },
                },
                {
                  key: 'tag',
                  label: 'Colour tag',
                  icon: Tag,
                  run: (e: React.MouseEvent) => {
                    e.stopPropagation();
                    onSetChooser(chooser === 'tag' ? null : 'tag');
                  },
                },
                { key: 'dup', label: 'Duplicate', icon: Copy, run: onDuplicate },
                ...(depth > 0
                  ? [{ key: 'out', label: 'Move out of group', icon: FolderMinus, run: onOutdent }]
                  : []),
                ...(canIndent
                  ? [{ key: 'in', label: 'Move into group', icon: FolderPlus, run: onIndent }]
                  : []),
                ...(totalLayers > 1
                  ? [{ key: 'delete', label: 'Delete', icon: Trash, danger: true, disabled:!canClearStrokes, run: onDelete }]
                  : []),
              ].map((action: any) => {
                const Icon = action.icon;
                return (
                  <button
                    key={action.key}
                    type="button"
                    data-testid={`layer-action-${action.key}`}
                    disabled={action.disabled}
                    onClick={action.run}
                    className="zd-btn flex items-center gap-2 text-left"
                    style={{
                      minHeight: 40,
                      padding: '0 8px',
                      borderRadius: 10,
                      background: 'var(--zd-q-surface)',
                      border: '1px solid var(--zd-q-line)',
                      fontSize: 12.5,
                      fontWeight: 500,
                      color: action.danger ? '#ef4444' : 'var(--zd-q-ink)',
                      opacity: action.disabled ? 0.45 : 1,
                    }}
                  >
                    <Icon weight="light" size={16} className="shrink-0" />
                    <span className="truncate">{action.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {actionsOpenId === item.id && chooser === 'blend' && (
            <div className="grid grid-cols-3 gap-1.5" style={{ marginTop: 6 }} role="radiogroup" aria-label="Blend mode">
              {BLEND_MODES.map((mode) => {
                const selected = (item.blendMode || 'normal') === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    title={mode.desc}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSetBlendMode(mode.id);
                      onSetChooser(null);
                    }}
                    className="zd-btn"
                    style={{
                      minHeight: 38,
                      borderRadius: 8,
                      fontSize: 12.5,
                      fontWeight: 500,
                      background: selected ? 'var(--zd-q-accent-soft)' : 'var(--zd-q-surface)',
                      color: selected ? 'var(--zd-q-accent)' : 'var(--zd-q-ink)',
                      border: `1px solid ${selected ? 'var(--zd-q-accent)' : 'var(--zd-q-line)'}`,
                    }}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          )}

          {actionsOpenId === item.id && chooser === 'tag' && (
            <div className="flex flex-wrap gap-1" style={{ marginTop: 6 }} role="radiogroup" aria-label="Colour tag">
              {COLOR_TAGS.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  role="radio"
                  aria-checked={(item.colorTag || 'transparent') === t.color}
                  aria-label={t.name === 'none' ? 'No colour tag' : `${t.name} tag`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSetColorTag(t.color === 'transparent' ? 'none' : t.color);
                    onSetChooser(null);
                  }}
                  className="zd-btn grid place-items-center"
                  style={{ width: 38, height: 38, borderRadius: 19 }}
                >
                  <span
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      border: '1px solid var(--zd-q-line)',
                      background: t.color === 'transparent' ? 'var(--zd-q-surface-2)' : t.color,
                      boxShadow: (item.colorTag || 'transparent') === t.color ? '0 0 0 2px var(--zd-q-accent)' : undefined,
                    }}
                  />
                </button>
              ))}
            </div>
          )}

          {/* Opacity Slider */}
          <div className="space-y-1" style={{ marginTop: 8 }}>
            <div className="flex items-center justify-between" style={{ fontSize: 12, color: 'var(--zd-q-muted)' }}>
              <span>Opacity</span>
              <span style={{ fontWeight: 600, color: 'var(--zd-q-ink)', fontVariantNumeric: 'tabular-nums' }}>
                {Math.round(item.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min="0.0"
              max="1.0"
              step="0.01"
              value={item.opacity}
              onChange={(e) => onSetOpacity(parseFloat(e.target.value))}
              className="w-full h-1.5 rounded-lg appearance-none cursor-pointer"
              style={{ accentColor: 'var(--zd-q-accent)', background: 'var(--zd-q-surface-2)' }}
            />
          </div>

          {/* Add child layer button inside group */}
          {isGroup && onAddChildLayer && (
            <div style={{ paddingTop: 6 }}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddChildLayer();
                }}
                className="w-full py-1.5 px-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{
                  background: 'var(--zd-q-surface-2)',
                  borderColor: 'var(--zd-q-line)',
                  color: 'var(--zd-q-accent)',
                }}
                title="Add child layer inside this group"
              >
                <Plus weight="light" size={14} />
                <span>Add layer inside group</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
