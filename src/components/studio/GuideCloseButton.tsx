import React, { useRef, useState } from 'react';
import { X } from '../../icons/approvedIcons';
import { haptics } from '../../utils/haptics';

// Feather's close button for a 3D guide: tap = remove, slide sideways = see-through, slide up = save.
const MOVE_START_PX = 10;
const SIDE_RANGE_PX = 160; // a slide this wide takes the guide from solid to fully see-through
const SAVE_PX = 40;

interface Props {
  getOpacity: () => number;
  onOpacity: (value: number) => void;
  onRemove: () => void;
  onSave: () => void;
  isLight?: boolean;
}

export const GuideCloseButton: React.FC<Props> = ({ getOpacity, onOpacity, onRemove, onSave, isLight }) => {
  const drag = useRef<{ x: number; y: number; start: number; mode: 'none' | 'side' | 'up' } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [lift, setLift] = useState(0);

  const finish = (commit: boolean, dy: number) => {
    const d = drag.current;
    drag.current = null;
    setHint(null);
    setLift(0);
    if (!d || !commit) return;
    if (d.mode === 'none') { haptics.trigger('medium'); onRemove(); }
    else if (d.mode === 'up' && dy < -SAVE_PX) { haptics.trigger('success'); onSave(); }
  };

  return (
    <div className="zd-guide-close-wrap" style={{ position: 'relative' }}>
      {hint && (
        <div
          role="status"
          data-guide-close-hint="true"
          style={{
            position: 'absolute', bottom: '100%', left: '50%', transform: 'translateX(-50%)', marginBottom: 8,
            padding: '4px 10px', borderRadius: 10, whiteSpace: 'nowrap', fontSize: 12, fontWeight: 600, pointerEvents: 'none',
            background: isLight ? '#1f2937' : '#f3f4f6', color: isLight ? '#fff' : '#111827',
          }}
        >
          {hint}
        </div>
      )}
      <button
        type="button"
        data-guide-action="close-guide"
        aria-label="Close guide: tap to remove, slide sideways for see-through, slide up to save"
        title="Tap = remove. Slide sideways = see-through. Slide up = save."
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, start: getOpacity(), mode: 'none' };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (d.mode === 'none') {
            if (Math.abs(dx) > MOVE_START_PX && Math.abs(dx) >= Math.abs(dy)) d.mode = 'side';
            else if (dy < -MOVE_START_PX && Math.abs(dy) > Math.abs(dx)) d.mode = 'up';
          }
          if (d.mode === 'side') {
            const value = Math.max(0, Math.min(1, d.start - dx / SIDE_RANGE_PX));
            onOpacity(value);
            setHint(`Opacity ${Math.round(value * 100)}%`);
          } else if (d.mode === 'up') {
            setLift(Math.max(-60, dy));
            setHint(dy < -SAVE_PX ? 'Let go to save' : 'Slide up to save');
          }
        }}
        onPointerUp={(e) => finish(true, e.clientY - (drag.current?.y ?? e.clientY))}
        onPointerCancel={() => finish(false, 0)}
        style={{ touchAction: 'none', transform: lift ? `translateY(${lift}px)` : undefined }}
        className={`min-h-[44px] min-w-[44px] p-2 rounded-xl border flex items-center justify-center transition-colors ${
          isLight
            ? 'border-black/10 text-neutral-600 hover:text-red-600 hover:bg-red-50'
            : 'border-white/10 text-neutral-300 hover:text-red-400 hover:bg-red-950/30'
        }`}
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
