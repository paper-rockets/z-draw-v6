import React from 'react';
import {evaluateSimpleMath} from '../../utils/simpleMath';
import {renderMenuIcon} from './MenuIcon';

export interface MenuSliderProps {
  bookId?: string;
  action?: string;
  label: React.ReactNode;
  /** Kept so old callers compile; the kit ignores it (the word label is always shown). */
  icon?: string;
  value: number;
  onChange?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  hint?: React.ReactNode;
  allowExpressions?: boolean;
  valueAsText?: boolean;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
}

export const MenuSlider: React.FC<MenuSliderProps> = ({
  bookId,
  action,
  label,
  icon,
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  unit,
  hint,
  allowExpressions=false,
  valueAsText=false,
  disabled = false,
  className,
  style,
  'aria-label': ariaLabel,
}) => {
  const [textValue, setTextValue] = React.useState(String(value));
  const [error, setError] = React.useState<string | null>(null);
  const controlId = React.useId();
  const errorId = `${controlId}-error`;
  const accessibleLabel = ariaLabel || (typeof label === 'string' ? label : 'Slider value');

  React.useEffect(() => {
    setTextValue(String(value));
    setError(null);
  }, [value]);

  const validate = (raw: string): { value?: number; error?: string } => {
    if (!raw.trim()) return { error: 'Value required' };
    const parsed = allowExpressions?evaluateSimpleMath(raw):Number(raw);
    if (parsed===null||!Number.isFinite(parsed)) return { error: allowExpressions?'Enter a number or calculation':'Enter a valid number' };
    if (parsed < min) return { error: `Minimum is ${min}` };
    if (parsed > max) return { error: `Maximum is ${max}` };
    if (!Number.isFinite(step) || step <= 0) return { error: 'Slider step is invalid' };
    const quotient = (parsed - min) / step;
    const tolerance = 1e-9 * Math.max(1, Math.abs(quotient));
    if (Math.abs(quotient - Math.round(quotient)) > tolerance) {
      return { error: `Use increments of ${step} from ${min}` };
    }
    return { value: parsed };
  };

  const handleNumberChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    setTextValue(raw);
    const result = validate(raw);
    setError(result.error ?? null);
    if (!allowExpressions&&result.value !== undefined) onChange?.(result.value);
  };
  const commitExpression=()=>{
    if(!allowExpressions)return;
    const result=validate(textValue);setError(result.error??null);
    if(result.value!==undefined){setTextValue(String(result.value));onChange?.(result.value);}
  };

  const resetToCurrentValue = () => {
    setTextValue(String(value));
    setError(null);
  };

  const handleRangeChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextValue = Number(event.target.value);
    setTextValue(String(nextValue));
    setError(null);
    onChange?.(nextValue);
  };

  const rootClass = className ? `m-slider ${className}` : 'm-slider';

  if (valueAsText) {
    return (
      <div className={`${rootClass} m-slider-compact`} style={style} data-book-id={bookId} data-action={action} role="group" aria-label={accessibleLabel}>
        <span className="m-slider-name" aria-hidden="true">{label}</span>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={Number.isFinite(value) ? value : min}
          onChange={handleRangeChange}
          disabled={disabled}
          data-item={bookId}
          data-action={action}
          aria-label={`${accessibleLabel}${unit ? `, ${unit}` : ''}`}
        />
        <output className="m-slider-text">{value}</output>
      </div>
    );
  }

  return (
    <div className={rootClass} style={style} data-book-id={bookId} data-action={action} role="group" aria-label={accessibleLabel}>
      <span className="m-slider-label">
        <label htmlFor={`${controlId}-range`}>{label}</label>
        <span className="m-slider-value">
          <input
            id={`${controlId}-number`}
            type={allowExpressions?'text':'number'}
            data-kind="number"
            className="m-number"
            min={min}
            max={max}
            step={step}
            value={textValue}
            onChange={handleNumberChange}
            onBlur={commitExpression}
            onKeyDown={event=>{if(allowExpressions&&event.key==='Enter'){event.preventDefault();commitExpression();}}}
            disabled={disabled}
            aria-label={`${accessibleLabel} numeric value${unit ? `, ${unit}` : ''}`}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
          />
          {unit && <span className="m-unit" aria-label={`Unit: ${unit}`}>{unit}</span>}
          {error && (
            <button type="button" className="m-reset" onClick={resetToCurrentValue} disabled={disabled}>
              Reset to {value}{unit ? ` ${unit}` : ''}
            </button>
          )}
        </span>
      </span>
      <input
        id={`${controlId}-range`}
        type="range"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : min}
        onChange={handleRangeChange}
        disabled={disabled}
        data-item={bookId}
        data-action={action}
        aria-label={`${accessibleLabel}${unit ? `, ${unit}` : ''}`}
      />
      {error && <span id={errorId} className="m-error" role="alert">{error}</span>}
      {hint && <small>{hint}</small>}
    </div>
  );
};
