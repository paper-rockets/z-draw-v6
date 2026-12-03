import React from 'react';
import { renderMenuIcon } from './MenuIcon';

export interface MenuRowProps {
  bookId?: string;
  testId?: string;
  action?: string;
  label?: React.ReactNode;
  hint?: React.ReactNode;
  icon?: string | React.ReactNode;
  go?: string | boolean;
  /** Draws the same forward arrow as `go` on an action row without setting `data-go`. */
  arrow?: boolean;
  primary?: boolean;
  /** Kept so old callers compile; the kit ignores it (every control shows its name). */
  iconOnly?: boolean;
  /** One short word (8 letters or fewer) drawn instead of the label when the control sits in a bar cell. */
  short?: string;
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
  'aria-label'?: string;
}

export const MenuRow = React.forwardRef<HTMLButtonElement, MenuRowProps>(function MenuRow(
  {
    bookId,
    testId,
    action,
    label,
    hint,
    icon,
    go,
    arrow = false,
    primary = false,
    short,
    disabled = false,
    onClick,
    className,
    style,
    children,
    'aria-label': ariaLabel,
  },
  ref
) {
  const baseClass = (primary ? 'm-row m-primary' : 'm-row');
  const spokenName = ariaLabel ?? (short && typeof label === 'string' ? label : undefined);
  const fullClass = className ? `${baseClass} ${className}` : baseClass;
  const goAttr = typeof go === 'string' ? go : go ? '' : undefined;

  return (
    <button
      ref={ref}
      type="button"
      className={fullClass}
      disabled={disabled}
      onClick={onClick}
      data-book-id={bookId}
      data-testid={testId}
      data-book-kind="row"
      data-action={action}
      data-go={goAttr}
      aria-label={spokenName}
      style={style}
    >
      {renderMenuIcon(icon)}
      {children ? (
        children
      ) : (
        <span>
          {short ? <span className="m-full">{label}</span> : label}
          {short && <span className="m-short" aria-hidden="true">{short}</span>}
          {hint && <small>{hint}</small>}
        </span>
      )}
      {(go || arrow) && <span aria-hidden="true">{renderMenuIcon('forward')}</span>}
    </button>
  );
});
