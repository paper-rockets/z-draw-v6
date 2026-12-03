import { useEffect, useRef, RefObject } from 'react';

export interface UseDismissibleSurfaceOptions {
  isOpen: boolean;
  onClose: () => void;
  surfaceRef: RefObject<HTMLElement | null>;
  triggerRef?: RefObject<HTMLElement | null>;
  /**
   * Optional CSS selector for elements (e.g. toolbar buttons) that should not trigger
   * outside dismissal on pointerdown so their own click handlers can toggle cleanly.
   */
  ignoreSelector?: string;
  /**
   * When true (default), clicking on a canvas element outside the surface closes the surface
   * and prevents the event from starting a drawing stroke.
   */
  suppressCanvasClick?: boolean;
  /**
   * If true (default), pressing the Escape key will close the surface.
   */
  closeOnEscape?: boolean;
  /**
   * Forgiving touch margin in pixels around the surface bounding rect (default 0).
   * Prevents accidental touches or drag overshoot near edges from immediately dismissing the surface.
   */
  touchTolerance?: number;
}

/**
 * Reusable hook for floating panels, popovers, sheets, and dialogs.
 * 
 * Provides:
 * - Outside pointer dismissal
 * - Escape key dismissal with focus restoration to opener
 * - Protection against dismissal when pointer is inside surface
 * - Suppression of the initial canvas pointerdown that closes the surface (prevents drawing a dot)
 * - Safe listener cleanup on unmount
 */
export function useDismissibleSurface({
  isOpen,
  onClose,
  surfaceRef,
  triggerRef,
  ignoreSelector,
  suppressCanvasClick = true,
  closeOnEscape = true,
  touchTolerance = 0,
}: UseDismissibleSurfaceOptions): void {
  const openerRef = useRef<HTMLElement | null>(null);

  // Store active element when opening to restore focus on close
  useEffect(() => {
    if (isOpen) {
      openerRef.current = (triggerRef?.current || document.activeElement) as HTMLElement | null;
    }
  }, [isOpen, triggerRef]);

  useEffect(() => {
    if (!isOpen) return;

    // Use capture phase to intercept outside clicks before they reach canvas stroke handlers
    const handlePointerDownCapture = (event: PointerEvent) => {
      const surface = surfaceRef.current;
      if (!surface) return;

      const target = event.target as HTMLElement | null;
      if (!target) return;

      // Click inside surface -> do not dismiss
      if (surface === target || surface.contains(target)) {
        return;
      }

      // A dropdown list opened from inside a menu (MenuSelect) sits outside it in the page: still "inside".
      if (target.closest('[data-menu-select-list]')) {
        return;
      }

      // Forgiving touch margin around surface bounding box
      if (touchTolerance > 0) {
        const rect = surface.getBoundingClientRect();
        if (
          event.clientX >= rect.left - touchTolerance &&
          event.clientX <= rect.right + touchTolerance &&
          event.clientY >= rect.top - touchTolerance &&
          event.clientY <= rect.bottom + touchTolerance
        ) {
          return;
        }
      }

      // Click on opener trigger button -> let the button toggle naturally
      if (triggerRef?.current && (triggerRef.current === target || triggerRef.current.contains(target))) {
        return;
      }

      // Click on an element matching ignoreSelector (e.g. rail button) -> let the button's own click handler toggle
      if (ignoreSelector && target.closest(ignoreSelector)) {
        return;
      }

      // Check if target is a canvas or viewport surface
      const isCanvas = target.tagName === 'CANVAS' || !!target.closest('canvas');

      if (suppressCanvasClick && isCanvas) {
        // Stop canvas from processing pointerdown so it doesn't paint a dot or start an accidental stroke
        event.stopPropagation();
        event.preventDefault();
      }

      onClose();

      // Restore focus if appropriate
      if (openerRef.current && typeof openerRef.current.focus === 'function') {
        openerRef.current.focus();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!closeOnEscape) return;

      if (event.key === 'Escape') {
        event.stopPropagation();
        event.preventDefault();
        onClose();

        if (openerRef.current && typeof openerRef.current.focus === 'function') {
          openerRef.current.focus();
        }
      }
    };

    window.addEventListener('pointerdown', handlePointerDownCapture, true);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('pointerdown', handlePointerDownCapture, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, onClose, surfaceRef, triggerRef, ignoreSelector, suppressCanvasClick, closeOnEscape]);
}
