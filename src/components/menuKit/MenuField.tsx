import React from 'react';

export interface MenuFieldProps {
  bookId?: string;
  action?: string;
  label?: React.ReactNode;
  value: string | number;
  onChange?: (value: string) => void;
  type?: string;
  options?:Array<{value:string;label:string;disabled?:boolean}>;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  hint?: React.ReactNode;
  disabled?: boolean;
  /** 'blur': keep typing in a draft and send it only on Enter or when leaving the box. */
  commit?: 'blur';
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
}

export const MenuField: React.FC<MenuFieldProps> = ({
  bookId,
  action,
  label,
  value,
  onChange,
  type = 'text',
  options=[],
  min,
  max,
  step,
  placeholder,
  hint,
  disabled = false,
  commit,
  className,
  style,
  'aria-label': ariaLabel,
}) => {
  const [draft, setDraft] = React.useState<string | null>(null);
  const drafting = commit === 'blur' && type === 'text';
  const finish = () => { if (draft !== null) { onChange?.(draft); setDraft(null); } };
  const rootClass = className ? `m-field-row ${className}` : 'm-field-row';
  const inputAriaLabel = ariaLabel || (typeof label === 'string' ? label : 'Value');

  return (
    <label
      className={rootClass}
      style={style}
      data-book-id={bookId}
      data-action={action}
    >
      {label && <span>{label}</span>}
      {type==='textarea'?<textarea
        className="m-field"
        value={value ?? ''}
        onChange={event => onChange?.(event.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={inputAriaLabel}
        data-item={bookId}
        data-action={action}
        rows={3}
      />:type==='select'?<select className="m-field" value={value??''} disabled={disabled}
        aria-label={inputAriaLabel} data-item={bookId} data-action={action}
        onChange={event=>onChange?.(event.target.value)}>
        {options.map(option=><option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
      </select>:<input
        className="m-field"
        type={type}
        value={drafting && draft !== null ? draft : (value ?? '')}
        onChange={e => drafting ? setDraft(e.target.value) : onChange?.(e.target.value)}
        onBlur={drafting ? finish : undefined}
        onKeyDown={drafting ? (e => { if (e.key === 'Enter') { e.preventDefault(); finish(); (e.target as HTMLInputElement).blur(); } }) : undefined}
        min={min}
        max={max}
        step={step}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={inputAriaLabel}
        data-item={bookId}
        data-action={action}
      />}
      {hint && <small>{hint}</small>}
    </label>
  );
};
