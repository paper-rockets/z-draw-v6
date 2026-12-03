import React, { useEffect, useRef, useState } from 'react';
import { closeSheet, openSheetId, useOpenSheet } from '../components/studio/panelStore';
import { useMenuPlace } from './menuPlace';
import { useDismissibleSurface } from '../hooks/useDismissibleSurface';
import { MenuFrame } from '../components/menuKit/MenuFrame';
import { HelpBookContent, resolveHelpState } from '../components/menuKit/HelpBookContent';

/** Window event that opens the gesture guide (sent by View > Gesture guide). */
export const GUIDE_OPEN_EVENT = 'zd:gesture-guide-open';

type Tab = 'touch' | 'mouse';

/** Solid card with a Touch tab and a Mouse tab. Owns its own event-controlled open state. */
export const GestureGuideHost: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'mouse'
  );
  const frameRef = useRef<HTMLElement | null>(null);
  const activeSheet = useOpenSheet();

  useEffect(() => {
    const onOpen = () => {
      closeSheet();
      setOpen(true);
    };
    window.addEventListener(GUIDE_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(GUIDE_OPEN_EVENT, onOpen);
  }, []);

  // Keep one frame visible: close gesture guide if another sheet opens
  useEffect(() => {
    if (activeSheet && open) {
      setOpen(false);
    }
  }, [activeSheet, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useMenuPlace(frameRef, open, 'top-project');
  useDismissibleSurface({
    isOpen: open,
    onClose: () => setOpen(false),
    surfaceRef: frameRef,
    ignoreSelector: '[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels]',
  });

  if (!open) return null;

  const resolved = resolveHelpState(tab === 'touch' ? 'gestures-touch' : 'gestures-mouse');

  const onNavigate = (go: string) => {
    if (go === 'gestures-touch') setTab('touch');
    else if (go === 'gestures-mouse') setTab('mouse');
  };

  const onAction = (_action: string, value: unknown) => {
    if (value === 'touch' || value === 'mouse') setTab(value);
  };

  return (
    <MenuFrame
      ref={frameRef}
      bookId={resolved.id}
      menuId={resolved.menuId}
      testId="guide-card"
      closeTestId="guide-close"
      bookValues={resolved.values}
      title={resolved.title}
      icon={resolved.icon}
      surface={resolved.surface}
      onClose={() => setOpen(false)}
      onBack={() => {setOpen(false);openSheetId('help');}}
    >
      <HelpBookContent
        resolved={resolved}
        onAction={onAction}
        onNavigate={onNavigate}
      />
    </MenuFrame>
  );
};
