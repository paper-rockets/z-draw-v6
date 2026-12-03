import React from 'react';

export interface MenuSwatchChoice {
  value: string;
  color?: string;
  label?: React.ReactNode;
  ariaLabel?: string;
  disabled?: boolean;
  action?: string;
  bookId?: string;
}

export interface MenuSwatchesProps {
  bookId?: string;
  action?: string;
  label?: React.ReactNode;
  value?: string;
  columns?: number;
  swatches: MenuSwatchChoice[];
  onChange?: (value: string) => void;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
}

export const MenuSwatches: React.FC<MenuSwatchesProps> = ({
  bookId,
  action,
  label,
  value,
  columns,
  swatches,
  onChange,
  disabled = false,
  className,
  style,
  'aria-label': ariaLabel,
}) => {
  const rootClass = className ? `m-choice-block ${className}` : 'm-choice-block';
  const groupAriaLabel =
    ariaLabel || (typeof label === 'string' ? label : 'Colour swatches');

  const swatchesStyle: React.CSSProperties | undefined = columns
    ? ({ '--columns': columns } as React.CSSProperties)
    : undefined;

  return (
    <div
      className={rootClass}
      style={style}
      data-book-id={bookId}
      data-book-kind="swatches"
      data-action={action}
    >
      {label && <span className="m-section">{label}</span>}
      <div className="m-tiles" role="group" aria-label={groupAriaLabel} style={swatchesStyle}>
        {swatches.map((swatch, index) => {
          const isSelected = swatch.value === value;
          const swatchAriaLabel =
            swatch.ariaLabel ||
            (typeof swatch.label === 'string' ? swatch.label : swatch.value);

          return (
            <button
              key={index}
              type="button"
              className="m-swatch-button"
              data-choice={index}
              data-choice-value={JSON.stringify(swatch.value)}
              data-item={swatch.bookId || bookId}
              data-action={swatch.action || action}
              aria-pressed={isSelected}
              aria-label={swatchAriaLabel}
              disabled={disabled || swatch.disabled}
              onClick={() => onChange?.(swatch.value)}
            >
              <i className="m-swatch" style={{ background: swatch.color || swatch.value }} />
              {swatch.label && <span>{swatch.label}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
};
