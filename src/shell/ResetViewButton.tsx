import React from 'react';
import { Focus } from '../icons/approvedIcons';
import { AppIcon } from '../components/common/AppIcon';
import { StudioEngine } from '../core/studioEngine';
import { haptics } from '../utils/haptics';


/** Always-visible one-tap way back to the default view, even after the camera gets lost. */
export const ResetViewButton: React.FC<{ engine: StudioEngine | null }> = ({ engine }) => {
  
  return (
  <button
    type="button"
    className="zd-btn zd-reset-view"
    data-testid="reset-view"
    aria-label="Reset view"
    title="Reset view: back to the default angle and zoom"
    disabled={!engine}
    onPointerDown={(event) => event.stopPropagation()}
    onClick={() => {
      haptics.trigger('medium');
      engine?.resetCamera(true);
    }}
  >
    {(<AppIcon name="reset-view" />)}
    <span className="zd-label">Reset view</span>
  </button>
  );
};
