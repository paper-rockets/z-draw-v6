import React, { useState } from 'react';
import { Check, Flame, Flashlight, Lightbulb, SunMedium, Zap } from 'lucide-react';
import type { StudioEngine } from '../../core/studioEngine';
import { ADDED_LIGHT_LABELS, type AddedLightType } from '../../core/addedLights';
import { haptics } from '../../utils/haptics';

const TYPES: AddedLightType[] = ['bulb', 'spot', 'sun', 'candle'];
// Owner 2026-10-30: one-word names (the full names stay for screen readers).
const SHORT: Record<AddedLightType, string> = { bulb: 'Bulb', spot: 'Spot', sun: 'Sun', neon: 'Neon', candle: 'Candle' };
const ICONS: Record<AddedLightType, React.FC<{ className?: string; strokeWidth?: number }>> = {
  bulb: Lightbulb, spot: Flashlight, sun: SunMedium, neon: Zap, candle: Flame,
};

/** Add menu: the five lights, tiles like the shapes. Owner 2026-11-01 moved them here from Scene > Look,
 *  where each added light's settings stay. */
export const AddLightTiles: React.FC<{ engine: StudioEngine | null }> = ({ engine }) => {
  const controller = engine?.lightingController?.addedLights;
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  if (!controller) return null;

  const add = (type: AddedLightType) => {
    haptics.trigger('medium');
    const result = controller.add(type);
    setNotice(result.ok
      ? { ok: true, text: `Added ${SHORT[type]} · change it in Scene > Look` }
      : { ok: false, text: result.reason ?? '' });
    setTimeout(() => setNotice(null), 2400);
  };

  return (
    <>
      <div className="zd-group-label">Lights</div>
      <div className="zd-shape-tiles" data-count={TYPES.length}>
        {TYPES.map((type) => {
          const Icon = ICONS[type];
          return (
            <button key={type} type="button" className="zd-btn zd-shape-tile" data-testid={`add-light-${type}`}
              aria-label={`Add ${ADDED_LIGHT_LABELS[type]}`} title={ADDED_LIGHT_LABELS[type]} onClick={() => add(type)}>
              <Icon className="zd-row-icon" strokeWidth={1.7} />
              <span>{SHORT[type]}</span>
            </button>
          );
        })}
      </div>
      {notice?.text && (
        <p className="zd-note" role="status" style={notice.ok ? { color: 'var(--zd-ok)' } : undefined}>
          {notice.ok && <Check strokeWidth={2.4} />}
          {notice.text}
        </p>
      )}
    </>
  );
};
