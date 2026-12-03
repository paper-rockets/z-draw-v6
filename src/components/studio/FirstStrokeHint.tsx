import React, { useEffect, useState } from 'react';
import { useHasOnboarded, setHasOnboarded } from '../../core/onboardingStore';
import { BrushSettings } from '../../types';
import { MenuToast } from '../menuKit/MenuToast';
import { BookMenuItems } from '../menuKit/BookMenuItems';
import { MENU_BOOK } from '../menuKit/book';

interface FirstStrokeHintProps {
  brushSettings: BrushSettings;
  activeGuide?: any;
  theme?: 'light' | 'dark';
  hidden?: boolean;
}

export const FirstStrokeHint: React.FC<FirstStrokeHintProps> = ({
  brushSettings,
  activeGuide,
  theme = 'dark',
  hidden = false,
}) => {
  const hasOnboarded = useHasOnboarded();
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  useEffect(() => {
    try {
      setIsTouchDevice(
        navigator.maxTouchPoints > 0 ||
        window.matchMedia('(pointer: coarse)').matches
      );
    } catch (_) {}
  }, []);

  if (hasOnboarded || hidden) return null;

  // Determine drawing instruction based on placement mode
  let primaryHint = 'Drag to draw on a surface';
  if (brushSettings.stickAndAirDraw) {
    primaryHint = 'Drag to draw on a surface or into open air';
  } else if (activeGuide) {
    primaryHint = 'Drag to draw along the guide';
  } else if (brushSettings.drawingMode === 'spatial_3d') {
    primaryHint = 'Drag to draw in open air';
  } else {
    primaryHint = 'Drag to draw on a surface';
  }

  const navHint = isTouchDevice
    ? 'Two fingers move and zoom; use the navigator to turn'
    : 'Right-drag or use the navigator to turn the view';

  const bookValues = {
    feedbackKind: 'first-stroke',
    primaryHint,
    navigationHint: navHint,
  };

  const resolved = MENU_BOOK.getState('first-stroke-hint', bookValues);
  if (!resolved) return null;

  const onAction = (action: string) => {
    if (action !== 'onboarding.dismiss_first_stroke') throw new Error(`FirstStrokeHint: unhandled action "${action}".`);
    setHasOnboarded(true);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="first-stroke-hint"
      style={{ position: 'fixed', top: 'calc(var(--zd-safe-top, 0px) + 64px)', left: '50%', transform: 'translateX(-50%)', zIndex: 30, pointerEvents: 'none' }}
    >
      <MenuToast
        bookId={resolved.id}
        menuId={resolved.menuId}
        testId="first-stroke-toast"
        bookValues={resolved.values}
        style={{ position: 'relative', pointerEvents: 'auto', whiteSpace: 'pre-line' }}
      >
        <BookMenuItems
          items={resolved.items}
          resolved={resolved}
          onAction={onAction}
          onNavigate={(go) => { throw new Error(`FirstStrokeHint: unexpected navigation "${go}".`); }}
        />
      </MenuToast>
    </div>
  );
};
