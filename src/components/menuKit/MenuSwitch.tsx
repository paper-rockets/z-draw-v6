import React from 'react';
import {renderMenuIcon} from './MenuIcon';

export interface MenuSwitchProps {
  bookId?: string;
  action?: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  icon?: string;
  iconOnly?: boolean;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
}

export const MenuSwitch: React.FC<MenuSwitchProps> = ({
  bookId,
  action,
  label,
  hint,
  icon,
  checked,
  onChange,
  disabled = false,
  className,
  style,
  'aria-label': ariaLabel,
}) => {
  const labelId = React.useId();
  const showIcon = Boolean(icon);
  const rootClass = ['m-row m-switchrow', showIcon ? 'm-switchicon' : '', className || ''].filter(Boolean).join(' ');

  return (
    <div
      className={rootClass}
      style={style}
      data-book-id={bookId}
      data-action={action}
    >
      {showIcon && renderMenuIcon(icon)}
      <span id={labelId}>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <button
        type="button"
        className="m-switch"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : labelId}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        data-item={bookId}
        data-action={action}
      />
    </div>
  );
};
