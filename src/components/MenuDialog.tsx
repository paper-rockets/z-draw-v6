import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, type LucideIcon } from 'lucide-react';
import { ChevronRight, X } from '../icons/approvedIcons';
import '../shell/shell-dialogs.css';
import { sideOfLastTap } from '../shell/lastTap';
import { useMenuPlace } from '../shell/menuPlace';

/** A temporary menu over the canvas. Only the menu itself captures input. */
export function MenuDialog({ title, icon: Icon, onClose, onBack, children, size = 'compact', id, position, headerProps }: {
  title: string; icon: LucideIcon; onClose: () => void; onBack?: () => void;
  children: React.ReactNode; size?: 'compact' | 'wide' | 'library' | 'editor'; id?: string;
  position?: React.CSSProperties; headerProps?: React.HTMLAttributes<HTMLElement>;
}) {
  const labelId = useId();
  const placementRef = useRef<HTMLDivElement>(null);
  useMenuPlace(placementRef, size !== 'editor' && !position);
  // Chosen once, so Browse all (a bigger size of the same menu) stays on the side it opened on.
  const [side] = useState(sideOfLastTap);
  const frame = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    frame.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('.zd-keypad')) return;
      event.preventDefault();
      closeRef.current();
    };
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return <div ref={placementRef} className={`zd-dialog-position zd-dialog-position--${size}`} data-side={side} style={position}>
    <div ref={frame} id={id} className={`zd-dialog zd-dialog--${size}`} role="dialog" aria-modal="false" aria-labelledby={labelId} tabIndex={-1}>
      <header className="zd-dialog-header" {...headerProps}>
        {onBack ? <button type="button" className="zd-dialog-icon" aria-label="Back" onClick={onBack}><ArrowLeft size={19} /></button> : <Icon size={20} aria-hidden="true" />}
        <h2 id={labelId}>{title}</h2>
        <button type="button" className="zd-dialog-icon" aria-label={`Close ${title}`} onClick={onClose}><X size={19} /></button>
      </header>
      <div className="zd-dialog-body studio-scroll">{children}</div>
    </div>
  </div>;
}

export function MenuAction({ icon: Icon, label, hint, onClick, disabled, children }: {
  icon?: LucideIcon; label: string; hint?: string; onClick: () => void; disabled?: boolean; children?: React.ReactNode;
}) {
  return <button type="button" className="zd-dialog-row" onClick={onClick} disabled={disabled}>
    {Icon && <Icon size={19} aria-hidden="true" />}
    <span className="zd-dialog-row-copy"><span>{label}</span>{hint && <small>{hint}</small>}</span>
    {children || <ChevronRight size={16} aria-hidden="true" />}
  </button>;
}

export function MenuChoices<T extends string | number>({ label, value, options, onChange, showTitle = false }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; showTitle?: boolean;
}) {
  return <>
    {showTitle && <div className="zd-dialog-choices-title">{label}</div>}
    <div className="zd-dialog-choices" role="group" aria-label={label}>
      {options.map(option => <button type="button" key={option.value} aria-pressed={value === option.value}
        onClick={() => onChange(option.value)}>{option.label}</button>)}
    </div>
  </>;
}
