import React, { useState, useEffect, useRef } from 'react';
import type { HolisticStrokeDNA } from '../types';
import { MenuFrame } from './menuKit/MenuFrame';
import { BookMenuItems, type BookMenuItem } from './menuKit/BookMenuItems';
import { MENU_BOOK, isShown } from './menuKit/book';

interface HolisticDNAInspectorProps {
  dna: HolisticStrokeDNA | null;
  onClose: () => void;
  onInjectDNA: (dna: HolisticStrokeDNA) => void;
  theme?: 'light' | 'dark';
}

export const HolisticDNAInspector: React.FC<HolisticDNAInspectorProps> = ({
  dna,
  onClose,
  onInjectDNA,
  theme = 'dark',
}) => {
  const [injected, setInjected] = useState<boolean>(false);
  const frameRef = useRef<HTMLElement>(null);
  const closeTimer = useRef<number | null>(null);
  const payloadRef = useRef(dna);
  payloadRef.current = dna;

  useEffect(() => {
    setInjected(false);
    if (closeTimer.current != null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    return () => {
      if (closeTimer.current != null) window.clearTimeout(closeTimer.current);
    };
  }, [dna]);

  useEffect(() => {
    if (!dna) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dna, onClose]);

  if (!dna) return null;

  const handleInject = () => {
    if (injected) return;
    const appliedDNA = payloadRef.current;
    if (!appliedDNA) return;
    onInjectDNA(appliedDNA);
    setInjected(true);
    if (closeTimer.current != null) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      if (payloadRef.current !== appliedDNA) return;
      setInjected(false);
      onClose();
    }, 800);
  };

  const getSourceLabel = (src: HolisticStrokeDNA['sourceType']) => {
    switch (src) {
      case 'stroke':
        return 'From a 3D line';
      case 'model_mesh':
        return 'From a model surface';
      case 'pixel_framebuffer':
      default:
        return 'From the screen';
    }
  };

  const bookValues: Record<string, any> = {
    sourceType: getSourceLabel(dna.sourceType),
    colour: dna.colorHex.toUpperCase(),
    size: `${(dna.size * 100).toFixed(1)}%`,
    opacity: `${Math.round(dna.opacity * 100)}%`,
    materialType: dna.materialType,
    shine: `${Math.round((1 - dna.roughness) * 100)}%`,
    metal: `${Math.round(dna.metalness * 100)}%`,
    profile: dna.profile,
    shaderEffect: dna.shaderEffect ? dna.shaderEffect : 'none',
    shaderEffectPresent: Boolean(dna.shaderEffect && dna.shaderEffect !== 'none'),
  };

  const resolved = MENU_BOOK.getState('copy-brush-look', bookValues);
  if (!resolved) {
    throw new Error('HolisticDNAInspector: menu book state "copy-brush-look" is missing.');
  }

  const onAction = (action: string) => {
    switch (action) {
      case 'brush.look.apply':
        handleInject();
        return;
      default:
        throw new Error(`HolisticDNAInspector: unhandled action "${action}".`);
    }
  };

  // Map book items:
  // 1. If effect exists in DNA, ensure it is displayed with the actual effect name.
  // 2. Reflect the 'injected' success state on the apply button ("Look applied" + disabled).
  const items: BookMenuItem[] = resolved.items
    .filter((item) => {
      return isShown(item, resolved.values);
    })
    .map((item) => {
      if (item.id === 'effect') {
        return {
          ...item,
          words: item.words,
        };
      }
      if (item.id === 'apply') {
        return {
          ...item,
          words: injected ? 'Look applied' : 'Apply to brush',
          disabled: injected,
          primary: true,
        };
      }
      return item;
    });

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 1000,
      }}
    >
      <MenuFrame
        ref={frameRef}
        bookId={resolved.id}
        menuId={resolved.menuId}
        testId="panel-copy-brush-look"
        bookValues={resolved.values}
        title={resolved.title}
        icon={resolved.icon}
        surface={resolved.surface}
        style={{ position: 'relative', pointerEvents: 'auto' }}
        onClose={onClose}
      >
        <BookMenuItems
          items={items}
          resolved={resolved}
          onAction={onAction}
          onNavigate={(go) => { throw new Error(`HolisticDNAInspector: unexpected navigation "${go}".`); }}
        />
      </MenuFrame>
    </div>
  );
};
