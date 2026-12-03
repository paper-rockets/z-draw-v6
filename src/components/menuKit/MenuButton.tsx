import React from 'react';
import { renderMenuIcon } from './MenuIcon';

export interface MenuButtonProps {
  bookId?: string;
  testId?: string;
  action?: string;
  label?: React.ReactNode;
  hint?: React.ReactNode;
  icon?: string | React.ReactNode;
  go?: string | boolean;
  primary?: boolean;
  /** Kept so old callers compile; the kit ignores it (every control shows its name). */
  iconOnly?: boolean;
  /** One short word (8 letters or fewer) drawn instead of the label when the control sits in a bar cell. */
  short?: string;
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  /** Press-and-hold buttons: true while the finger is down, false when it lifts or leaves. */
  onHold?: (down: boolean) => void;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
  'aria-label'?: string;
}

export const MenuButton = React.forwardRef<HTMLButtonElement, MenuButtonProps>(function MenuButton(
  {
    bookId,
    testId,
    action,
    label,
    hint,
    icon,
    go,
    primary = false,
    short,
    disabled = false,
    onClick,
    onHold,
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
      onClick={onHold ? undefined : onClick}
      onPointerDown={onHold ? () => onHold(true) : undefined}
      onPointerUp={onHold ? () => onHold(false) : undefined}
      onPointerLeave={onHold ? () => onHold(false) : undefined}
      onPointerCancel={onHold ? () => onHold(false) : undefined}
      onContextMenu={onHold ? e => e.preventDefault() : undefined}
      data-book-id={bookId}
      data-testid={testId}
      data-book-kind="button"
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
      {go && <span aria-hidden="true">{renderMenuIcon('forward')}</span>}
    </button>
  );
});
