import React from 'react';
import { renderMenuIcon } from './MenuIcon';

export interface MenuPillChoice<T = any> {
  testId?: string;
  value: T;
  label: React.ReactNode;
  icon?: string | React.ReactNode;
  iconOnly?: boolean;
  short?: string;
  ariaLabel?: string;
  disabled?: boolean;
  action?: string;
  bookId?: string;
  go?: string;
}

export interface MenuPillsProps<T = any> {
  bookId?: string;
  action?: string;
  label?: React.ReactNode;
  value?: T;
  choices: MenuPillChoice<T>[];
  onChange?: (value: T) => void;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
}

export function MenuPills<T = any>({
  bookId,
  action,
  label,
  value,
  choices,
  onChange,
  disabled = false,
  className,
  style,
  'aria-label': ariaLabel,
}: MenuPillsProps<T>): React.ReactElement {
  const rootClass = className ? `m-choice-block ${className}` : 'm-choice-block';
  const groupAriaLabel =
    ariaLabel || (typeof label === 'string' ? label : 'Choice tabs');

  return (
    <div
      className={rootClass}
      style={style}
      data-book-id={bookId}
      data-book-kind="pills"
      data-action={action}
    >
      {label && <span className="m-section">{label}</span>}
      <div className="m-tabs" role="group" aria-label={groupAriaLabel}>
        {choices.map((choice, index) => {
          const isSelected = choice.value === value;
          const choiceLabel =
            choice.ariaLabel ||
            (typeof choice.label === 'string' ? choice.label : undefined);
          const cellText = choice.short || choice.label;

          return (
            <button
              key={index}
              type="button"
              data-testid={choice.testId}
              data-choice={index}
              data-choice-value={JSON.stringify(choice.value)}
              data-item={choice.bookId || bookId}
              data-action={choice.action || action}
              data-go={choice.go}
              aria-pressed={isSelected}
              aria-label={choiceLabel}
              disabled={disabled || choice.disabled}
              onClick={() => onChange?.(choice.value)}
            >
              {renderMenuIcon(choice.icon)}
              <span>{cellText}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
