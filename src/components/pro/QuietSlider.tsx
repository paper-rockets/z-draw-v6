import { AppIcon } from '../common/AppIcon';
import React, { useRef, useState } from 'react';

export interface QuietSliderProps {
  label: string;
  testId: string;
  /** 'size' = thin wedge, 'opacity' = checker track filled with the brush colour. */
  kind: 'size' | 'opacity';
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
  /** A tap without dragging (keeps the old button behaviour, e.g. open the Size panel). */
  onTap?: () => void;
  color?: string;
  /** Picture of the chosen shader/matcap look; fills the opacity track instead of the flat colour. */
  lookUrl?: string;
  active?: boolean;
  /** Shown after the number in the button face, e.g. '%'. */
  suffix?: string;
}

/**
 * Quiet layout paint strip: the vertical slider from the mock (concept-refinement/claude-ui, .vs).
 * Drag up/down to change the value; the number shows beside it while dragging.
 */
export const QuietSlider: React.FC<QuietSliderProps> = ({
  label, testId, kind, min, max, value, onChange, onTap, color, lookUrl, active = false, suffix = '',
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; y: number; moved: boolean; start: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));

  const valueAt = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return value;
    const f = Math.max(0, Math.min(1, (rect.bottom - clientY) / rect.height));
    return Math.round(min + f * (max - min));
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      data-testid={testId}
      data-active={active ? 'true' : 'false'}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      title={label}
      className={`zd-qvs zd-qvs-${kind}${dragging ? ' zd-qvs-on' : ''}`}
      data-look={lookUrl ? 'true' : undefined}
      style={{ '--t': t, '--brush': color, '--brush-look': lookUrl ? `url(${lookUrl})` : undefined } as React.CSSProperties}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, y: event.clientY, moved: false, start: value };
      }}
      onPointerMove={(event) => {
        const d = drag.current;
        if (!d || d.id !== event.pointerId) return;
        if (!d.moved && Math.abs(event.clientY - d.y) < 4) return;
        d.moved = true;
        setDragging(true);
        // Dragging up or down from where the finger landed: about 150 px covers the whole range.
        const next = d.start + ((d.y - event.clientY) / 150) * (max - min);
        onChange(Math.max(min, Math.min(max, Math.round(next))));
      }}
      onPointerUp={(event) => {
        const d = drag.current;
        drag.current = null;
        setDragging(false);
        if (d && !d.moved) {
          if (onTap) onTap();
          else onChange(valueAt(event.clientY));
        }
      }}
      onPointerCancel={() => {
        drag.current = null;
        setDragging(false);
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 10 : 1;
        if (event.key === 'ArrowUp' || event.key === 'ArrowRight') onChange(Math.min(max, value + step));
        else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') onChange(Math.max(min, value - step));
        else if ((event.key === 'Enter' || event.key === ' ') && onTap) onTap();
        else return;
        event.preventDefault();
      }}
    >
      <div ref={trackRef} className="zd-qvs-track">
        <div className="zd-qvs-fill" />
        <div className="zd-qvs-thumb" />
      </div>
      <span className="zd-qvs-val" aria-hidden="true">{value}</span>
      {/* Button face used by the V17 look: a small picture and the current number. */}
      <span className="zd-qvs-face" aria-hidden="true">
        <AppIcon name={kind === 'size' ? 'size' : 'opacity'} />
        <span className="zd-qvs-name">{kind === 'size' ? 'Size' : 'Opacity'}</span>
        <span className="zd-qvs-num">{value}{suffix}</span>
      </span>
    </div>
  );
};
