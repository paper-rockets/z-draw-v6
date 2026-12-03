import React from 'react';
import { AppIcon } from '../common/AppIcon';
import { Placement } from './dockData';
import { SnapMagnetMode } from '../../core/snapping';

export interface PlacementChoiceProps {
  placement: Placement;
  hasGuide: boolean;
  onSelect: (next: Placement) => void;
  /** Quiet look: "Sheet" = draw on the shown sheet; "Surface" = sheet hidden, draw on models. */
  showPlane?: boolean;
  onTogglePlane?: (visible?: boolean) => void;
  /** Magnet snapping mode and controls when in Surface mode */
  magnetMode?: SnapMagnetMode;
  onSelectMagnetMode?: (mode: SnapMagnetMode) => void;
  magnetRadius?: number;
  onSelectMagnetRadius?: (radius: number) => void;
  showMagnetOptions?: boolean;
  /** Quiet bottom pill: icons only (In the air, Sheet, Surface), names kept for screen readers and tooltips. */
  iconOnly?: boolean;
  /** A tap on Sheet while it is already on (owner 2026-10-30: opens the sheet's look and size box). */
  onSheetAgain?: () => void;
}

const MAGNET_OPTIONS: Array<[SnapMagnetMode, string]> = [
  ['none', 'None'],
  ['vertex', 'Points'],
  ['edge', 'Edges'],
  ['vertex_and_edge', 'Points & edges'],
];

/** New layout: the "where to draw" choice sits right in the bottom strip (Surface / In the air / Guide rail). */
export const PlacementChoice: React.FC<PlacementChoiceProps> = ({
  placement,
  hasGuide,
  onSelect,
  showPlane,
  onTogglePlane,
  magnetMode = 'none',
  onSelectMagnetMode,
  magnetRadius = 0.05,
  onSelectMagnetRadius,
  showMagnetOptions = false,
  iconOnly = false,
  onSheetAgain,
}) => {
  const withSheet = Boolean(onTogglePlane);
  const pick = (id: Placement | 'sheet') => {
    if (id === 'sheet' && onSheetAgain && pressed('sheet')) {
      onSheetAgain();
      return;
    }
    if (id === 'sheet' || id === 'surface') {
      const wantSheet = id === 'sheet';
      if (withSheet) onTogglePlane?.(wantSheet);
      onSelect(wantSheet ? 'sheet' : 'surface');
      return;
    }
    onSelect(id);
  };
  const pressed = (id: Placement | 'sheet') =>
    id === 'sheet' ? placement === 'sheet' || (placement === 'surface' && Boolean(showPlane))
      : id === 'surface' ? placement === 'surface' && (!withSheet || !showPlane)
        : placement === id;
  const options: Array<[Placement | 'sheet', string]> = [
    ...(withSheet ? ([['sheet', 'Sheet']] as Array<[Placement | 'sheet', string]>) : []),
    ['surface', 'Surface'],
    ['space', 'In the air'],
    ...(hasGuide ? ([['guide', 'Guide rail']] as Array<[Placement | 'sheet', string]>) : []),
  ];

  const ICONS: Partial<Record<Placement | 'sheet', React.ReactNode>> = {
    space: <AppIcon name="air" />,
    sheet: <AppIcon name="sheet" />,
    surface: <AppIcon name="surface" />,
    guide: <AppIcon name="guide" />,
  };
  const HINTS: Partial<Record<Placement | 'sheet', string>> = {
    space: 'In the air: draw freely in space',
    sheet: onSheetAgain ? 'Sheet: draw on the drawing sheet. Tap again for its look and size' : 'Sheet: draw on the drawing sheet',
    surface: 'Surface: draw on models',
    guide: 'Guide rail: draw along the 3D guide',
  };
  if (iconOnly) {
    const order: Array<Placement | 'sheet'> = ['space', 'sheet', 'surface', 'guide'];
    const shown = order.filter((id) => options.some(([o]) => o === id));
    return (
      <div className="zd-qmodes" role="group" aria-label="Draw on">
        {shown.map((id) => {
          const label = options.find(([o]) => o === id)?.[1] ?? id;
          return (
            <button
              key={id}
              type="button"
              className="zd-btn zd-qmode"
              data-testid={`dock-where-${id}`}
              data-bottom-dock-button="true"
              aria-pressed={pressed(id)}
              aria-label={label}
              title={HINTS[id] ?? label}
              onClick={() => pick(id)}
            >
              {ICONS[id]}<span className="zd-qmode-text">{id === 'space' ? 'In air' : id === 'surface' ? 'On model' : label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const showMagnet = (showMagnetOptions || Boolean(onSelectMagnetMode)) && placement === 'surface';

  return (
    <div className="zd-placement-choice-wrap">
      <div className="zd-qseg" role="group" aria-label="Draw on">
        {options.map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`dock-where-${id}`}
            data-bottom-dock-button="true"
            aria-pressed={pressed(id)}
            onClick={() => pick(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {showMagnet && (
        <div className="zd-surface-magnet-row" role="group" aria-label="Magnet snapping">
          <div className="zd-qseg" role="group" aria-label="Magnet mode">
            {MAGNET_OPTIONS.map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                data-testid={`dock-magnet-${mode}`}
                aria-pressed={magnetMode === mode}
                onClick={() => onSelectMagnetMode?.(mode)}
              >
                {label}
              </button>
            ))}
          </div>
          {onSelectMagnetRadius && (
            <input
              type="range"
              min="0.01"
              max="0.20"
              step="0.005"
              value={magnetRadius}
              onChange={(e) => onSelectMagnetRadius(Number(e.target.value))}
              aria-label="Snapping radius"
            />
          )}
        </div>
      )}
    </div>
  );
};
