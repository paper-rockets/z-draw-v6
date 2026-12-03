import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import './menuSelect.css';

/**
 * A dropdown drawn in the app's own menu style (owner 2026-10-25: no phone pop-up picker).
 * Replaces <select>: a row button showing the choice; tapping it opens a short list just under it
 * (or above it when there is no room), which scrolls when long. Menus treat taps in the list as
 * taps inside themselves ([data-menu-select-list], see useDismissibleSurface).
 */
export interface MenuSelectOption<T extends string> { value: T; label: string }

export function MenuSelect<T extends string>({ value, options, onChange, ariaLabel, className, style }: {
  value: T;
  options: MenuSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<React.CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);

  useLayoutEffect(() => {
    if (!open) return;
    const b = buttonRef.current?.getBoundingClientRect();
    if (!b) return;
    const gap = 4;
    const width = Math.max(b.width, 180);
    const left = Math.max(8, Math.min(b.left, window.innerWidth - width - 8));
    const below = window.innerHeight - b.bottom - gap - 8;
    const above = b.top - gap - 8;
    const want = Math.min(options.length * 44 + 10, 360);
    const down = below >= want || below >= above;
    setPlace({
      left,
      width,
      maxHeight: Math.max(120, Math.min(want, down ? below : above)),
      ...(down ? { top: b.bottom + gap } : { bottom: window.innerHeight - b.top + gap }),
    });
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (listRef.current?.contains(t) || buttonRef.current?.contains(t)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`zd-mselect${className ? ` ${className}` : ''}`}
        style={style}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="zd-mselect-value">{current?.label ?? ''}</span>
        <ChevronDown aria-hidden="true" />
      </button>
      {open && createPortal(
        <div ref={listRef} className="zd-mselect-list" data-menu-select-list="" data-keep-panels="" role="listbox" aria-label={ariaLabel} style={place}>
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={o.value === value}
              className="zd-mselect-option"
              onClick={() => { onChange(o.value); setOpen(false); buttonRef.current?.focus(); }}
            >
              <span>{o.label}</span>
              {o.value === value && <Check aria-hidden="true" />}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
