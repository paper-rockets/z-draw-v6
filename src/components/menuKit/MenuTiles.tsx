import React from 'react';
import { renderMenuIcon } from './MenuIcon';

export interface MenuTileChoice<T = any> {
  testId?: string;
  value: T;
  label?: React.ReactNode;
  icon?: string | React.ReactNode;
  ariaLabel?: string;
  disabled?: boolean;
  action?: string;
  bookId?: string;
  iconOnly?: boolean;
  short?: string;
  /** Owner 2026-11-21: the tile shows only its icon (name kept as aria-label). */
  wordsHidden?: boolean;
  /** Owner 2026-11-21 (View menu picture): a small two-way toggle drawn inside the tile (e.g. normal / flat view on Angled). */
  toggle?: { label: string; value: boolean; action?: string; off: { icon?: string; label: string }; on: { icon?: string; label: string } };
}

export interface MenuTilesProps<T = any> {
  bookId?: string;
  action?: string;
  label?: React.ReactNode;
  value?: T;
  columns?: number;
  choices: MenuTileChoice<T>[];
  onChange?: (value: T) => void;
  onToggle?: (choice: MenuTileChoice<T>, next: boolean) => void;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
}

export function MenuTiles<T = any>({
  bookId,
  action,
  label,
  value,
  columns,
  choices,
  onChange,
  onToggle,
  disabled = false,
  className,
  style,
  'aria-label': ariaLabel,
}: MenuTilesProps<T>): React.ReactElement {
  const rootClass = className ? `m-choice-block ${className}` : 'm-choice-block';
  const groupAriaLabel =
    ariaLabel || (typeof label === 'string' ? label : 'Choice tiles');

  const tilesStyle: React.CSSProperties | undefined = columns
    ? ({ '--columns': columns } as React.CSSProperties)
    : undefined;

  return (
    <div
      className={rootClass}
      style={style}
      data-book-id={bookId}
      data-book-kind="tiles"
      data-action={action}
    >
      {label && <span className="m-section">{label}</span>}
      <div className="m-tiles" role="group" aria-label={groupAriaLabel} style={tilesStyle} data-columns={columns || undefined}>
        {choices.map((choice, index) => {
          const isSelected = Array.isArray(value) ? value.includes(choice.value) : choice.value === value;
          const choiceAriaLabel =
            choice.ariaLabel ||
            (typeof choice.label === 'string' ? choice.label : undefined);

          const tile = (
            <button
              key={index}
              type="button"
              data-testid={choice.testId}
              className="m-tile"
              data-choice={index}
              data-choice-value={JSON.stringify(choice.value)}
              data-item={choice.bookId || bookId}
              data-action={choice.action || action}
              aria-pressed={isSelected}
              aria-label={choiceAriaLabel}
              disabled={disabled || choice.disabled}
              onClick={() => onChange?.(choice.value)}
            >
              {renderMenuIcon(choice.icon)}
              {!choice.wordsHidden && (choice.short || choice.label) && <span>{choice.short || choice.label}</span>}
            </button>
          );
          const tg = choice.toggle;
          if (!tg) return tile;
          return (
            <div key={index} className="m-tile-host">
              {tile}
              <div className="m-tile-toggle" role="group" aria-label={tg.label} data-item={choice.bookId || bookId} data-action={tg.action}>
                {([false, true] as const).map((side) => {
                  const part = side ? tg.on : tg.off;
                  return (
                    <button key={String(side)} type="button" data-choice-value={String(side)} aria-pressed={tg.value === side} aria-label={part.label}
                      title={part.label} disabled={disabled || choice.disabled} onClick={() => onToggle?.(choice, side)}>
                      {renderMenuIcon(part.icon)}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
