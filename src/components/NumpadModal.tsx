import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { NumpadTarget } from '../types';
import { Delete, Check, Minus, Equal } from 'lucide-react';
import { X, Plus } from '../icons/approvedIcons';
import { haptics } from '../utils/haptics';
import {evaluateSimpleMath} from '../utils/simpleMath';

interface NumpadModalProps {
  target: NumpadTarget | null;
  onClose: () => void;
}

const EDGE = 8;
/** Keeps clear of the project name and save status at the top. */
const TOP_CLEARANCE = 88;

function placeKeypad(anchor: NumpadTarget['anchor'], width: number, height: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let x: number | null = null;
  let y = Math.max(TOP_CLEARANCE, (vh - height) / 2);
  if (anchor) {
    // Beside the panel that holds the value, so the box stays visible.
    if (anchor.right + 12 + width <= vw - EDGE) x = anchor.right + 12;
    else if (anchor.left - 12 - width >= EDGE) x = anchor.left - 12 - width;
    if (x !== null) y = anchor.top;
    else y = TOP_CLEARANCE;
  }
  if (x === null) x = (vw - width) / 2;
  return {
    x: Math.max(EDGE, Math.min(vw - width - EDGE, x)),
    y: Math.max(EDGE, Math.min(vh - height - EDGE, y)),
  };
}

const roundTo = (value: number, step: number) =>
  Number(value.toFixed(step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0));

const formatRange = (min: number, max: number, unit: string) =>
  Number.isFinite(min) && Number.isFinite(max) ? `From ${min} to ${max}${unit ? ` ${unit}` : ''}` : null;

const NumpadModalContent: React.FC<{
  target: NumpadTarget;
  onClose: () => void;
}> = ({ target, onClose }) => {
  const [inputStr, setInputStr] = useState<string>(String(target.value));
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const dragOffset = useRef<{ x: number; y: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const titleId = `zd-keypad-title-${target.id}`;

  useEffect(() => {
    setInputStr(String(target.value));
  }, [target]);

  // Measure once, then place beside the panel (or centred below the header).
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    setPosition(placeKeypad(target.anchor, el.offsetWidth, el.offsetHeight));
  }, [target]);

  const handleDigit = (digit: string) => {
    haptics.trigger('light');
    setInputStr((prev) => {
      if (prev === '0' && digit !== '.') return digit;
      const lastNumber = prev.split(/[+\-*/]/).pop() ?? '';
      if (digit === '.' && lastNumber.includes('.')) return prev;
      return prev + digit;
    });
  };

  const handleOperator = (op: string) => {
    haptics.trigger('light');
    setInputStr((prev) => {
      const trimmed = prev.trim();
      if (['+', '-', '*', '/'].includes(trimmed.slice(-1))) {
        return trimmed.slice(0, -1) + op;
      }
      return trimmed + op;
    });
  };

  const handleBackspace = () => {
    haptics.trigger('light');
    setInputStr((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)));
  };

  const handleClear = () => {
    haptics.trigger('light');
    setInputStr('0');
  };

  const handleToggleSign = () => {
    haptics.trigger('light');
    setInputStr((prev) => {
      if (prev === '0' || prev === '') return '0';
      if (prev.startsWith('-')) return prev.slice(1);
      return '-' + prev;
    });
  };

  const handleCalculate = () => {
    const computed = evaluateSimpleMath(inputStr);
    if (computed !== null) {
      haptics.trigger('medium');
      setInputStr(String(roundTo(computed, target.step)));
    }
  };

  const handleStep = (multiplier: number) => {
    haptics.trigger('light');
    const computed = evaluateSimpleMath(inputStr);
    const current = computed !== null ? computed : (parseFloat(inputStr) || 0);
    const next = current + target.step * multiplier;
    const clamped = Math.max(target.min, Math.min(target.max, next));
    setInputStr(String(roundTo(clamped, target.step)));
  };

  const handleConfirm = () => {
    haptics.trigger('medium');
    const computed = evaluateSimpleMath(inputStr);
    let val = computed !== null ? computed : parseFloat(inputStr);
    if (isNaN(val)) val = Number.isFinite(target.min) ? target.min : 0;
    val = Math.max(target.min, Math.min(target.max, val));
    target.onConfirm(val);
    onClose();
  };

  // Keyboard: digits and + - * / type, Enter applies, Escape closes. Keys typed
  // into another text box are left alone.
  const keyActions = useRef({ handleDigit, handleOperator, handleBackspace, handleConfirm, onClose });
  keyActions.current = { handleDigit, handleOperator, handleBackspace, handleConfirm, onClose };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const typingElsewhere = (event.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]');
      const actions = keyActions.current;
      if (event.key === 'Escape') {
        event.preventDefault();
        actions.onClose();
        return;
      }
      if (typingElsewhere || event.ctrlKey || event.metaKey || event.altKey) return;
      if (/^[0-9.]$/.test(event.key)) actions.handleDigit(event.key);
      else if (['+', '-', '*', '/'].includes(event.key)) actions.handleOperator(event.key);
      else if (event.key === 'Backspace') actions.handleBackspace();
      else if (event.key === 'Enter') actions.handleConfirm();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handlePointerDownHeader = (e: React.PointerEvent) => {
    if (!position) return;
    dragOffset.current = { x: e.clientX - position.x, y: e.clientY - position.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const offset = dragOffset.current;
    const el = rootRef.current;
    if (!offset || !el) return;
    setPosition({
      x: Math.max(EDGE, Math.min(window.innerWidth - el.offsetWidth - EDGE, e.clientX - offset.x)),
      y: Math.max(EDGE, Math.min(window.innerHeight - el.offsetHeight - EDGE, e.clientY - offset.y)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragOffset.current) return;
    dragOffset.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch (_) {}
  };

  const key = (label: React.ReactNode, onClick: () => void, extra: { kind?: 'op' | 'small' | 'clear'; aria?: string } = {}) => (
    <button
      type="button"
      className="zd-btn zd-keypad-key"
      data-kind={extra.kind}
      aria-label={extra.aria}
      onClick={onClick}
    >
      {label}
    </button>
  );

  const rangeText = formatRange(target.min, target.max, target.unit);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      className="zd-keypad"
      data-testid="exact-keypad"
      data-keep-panels=""
      data-keypad-ignore=""
      style={{
        left: position?.x ?? 0,
        top: position?.y ?? 0,
        visibility: position ? 'visible' : 'hidden',
      }}
    >
      <header
        className="zd-keypad-head"
        onPointerDown={handlePointerDownHeader}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div style={{ minWidth: 0 }}>
          <span className="zd-keypad-kicker">Exact value</span>
          <h2 id={titleId} className="zd-keypad-title">{target.title}</h2>
        </div>
        <button
          type="button"
          className="zd-btn zd-panel-close"
          aria-label="Close keypad"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            haptics.trigger('light');
            onClose();
          }}
        >
          <X strokeWidth={1.8} />
        </button>
      </header>

      <div className="zd-keypad-display" aria-live="polite">
        <span className="zd-keypad-value" data-testid="exact-keypad-value">
          {inputStr || '0'}
          {target.unit && <span className="zd-keypad-unit">{target.unit}</span>}
        </span>
        {rangeText && <span className="zd-keypad-range">{rangeText}</span>}
      </div>

      <div className="zd-keypad-grid">
        {key(<><Minus />{target.step}</>, () => handleStep(-1), { kind: 'small', aria: `Minus ${target.step}` })}
        {key(<><Plus />{target.step}</>, () => handleStep(1), { kind: 'small', aria: `Plus ${target.step}` })}
        {key('±', handleToggleSign, { kind: 'small', aria: 'Switch plus or minus' })}
        {key('C', handleClear, { kind: 'clear', aria: 'Clear' })}

        {['7', '8', '9'].map((d) => <React.Fragment key={d}>{key(d, () => handleDigit(d))}</React.Fragment>)}
        {key('÷', () => handleOperator('/'), { kind: 'op', aria: 'Divide' })}
        {['4', '5', '6'].map((d) => <React.Fragment key={d}>{key(d, () => handleDigit(d))}</React.Fragment>)}
        {key('×', () => handleOperator('*'), { kind: 'op', aria: 'Multiply' })}
        {['1', '2', '3'].map((d) => <React.Fragment key={d}>{key(d, () => handleDigit(d))}</React.Fragment>)}
        {key('−', () => handleOperator('-'), { kind: 'op', aria: 'Subtract' })}
        {key('0', () => handleDigit('0'))}
        {key('.', () => handleDigit('.'), { aria: 'Decimal point' })}
        {key(<Delete />, handleBackspace, { aria: 'Delete last digit' })}
        {key('+', () => handleOperator('+'), { kind: 'op', aria: 'Add' })}
      </div>

      <div className="zd-keypad-actions">
        <button type="button" className="zd-btn zd-keypad-key" data-kind="small" onClick={handleCalculate}>
          <Equal />
          Calculate
        </button>
        <button type="button" className="zd-btn zd-keypad-apply" data-testid="exact-keypad-apply" onClick={handleConfirm}>
          <Check strokeWidth={2.4} />
          Apply
        </button>
      </div>
    </div>
  );
};

export const NumpadModal: React.FC<NumpadModalProps> = ({ target, onClose }) => {
  if (!target) return null;
  return <NumpadModalContent target={target} onClose={onClose} />;
};
