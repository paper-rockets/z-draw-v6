import React from 'react';
import { haptics } from '../utils/haptics';

/**
 * Plain text choices for menus (see-through look): the chosen one is blue and
 * underlined, no boxes. With a label it sits on one row ("Theme  Light Grey Dark");
 * without one the choices fill the row. Each choice is at least 44px tall.
 */
export function ShellTabs<T extends string | number>({
  label,
  options,
  value,
  onChange,
  ariaLabel,
  testIdPrefix,
}: {
  label?: string;
  options: ReadonlyArray<{ value: T; label: React.ReactNode; title?: string; icon?: React.ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  testIdPrefix?: string;
}) {
  return (
    <div className={label ? 'zd-tabs-row' : undefined}>
      {label && <span className="zd-tabs-label">{label}</span>}
      <div className="zd-tabs" role="group" aria-label={ariaLabel ?? label}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            className="zd-btn zd-tab"
            data-active={value === option.value ? 'true' : 'false'}
            data-testid={testIdPrefix ? `${testIdPrefix}-${option.value}` : undefined}
            aria-pressed={value === option.value}
            title={option.title}
            onClick={() => {
              haptics.trigger('light');
              onChange(option.value);
            }}
          >
            {option.icon}
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
