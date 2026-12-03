import React from 'react';
import { renderMenuIcon } from './MenuIcon';
import { getMenuOverride } from '../pro/appLayout';

export interface MenuFrameProps {
  bookId?: string;
  menuId?: string;
  testId?: string;
  closeTestId?: string;
  sheetId?: string;
  bookValues?: Record<string,unknown>;
  surface?: 'dialog' | 'strip' | 'alert' | 'toast' | string;
  title?: string;
  icon?: string | React.ReactNode;
  back?: boolean;
  onBack?: () => void;
  onClose?: () => void;
  role?: React.AriaRole;
  'aria-label'?: string;
  header?: React.ReactNode;
  /** Extra icon buttons drawn in the title bar, just before Close. */
  headerActions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  bodyRef?: React.Ref<HTMLDivElement>;
}

export const MenuFrame = React.forwardRef<HTMLElement, MenuFrameProps>(function MenuFrame(
  {
    bookId,
    menuId,
    testId,
    closeTestId,
    sheetId,
    bookValues,
    surface = 'dialog',
    title,
    icon,
    back,
    onBack,
    onClose,
    role,
    'aria-label': ariaLabel,
    header,
    headerActions,
    children,
    className,
    style,
    bodyRef,
  },
  forwardedRef
) {
  const bodyInternalRef = React.useRef<HTMLDivElement | null>(null);
  const [scrollable, setScrollable] = React.useState(false);
  const [atEnd, setAtEnd] = React.useState(true);
  const updateScrollState = React.useCallback(() => {
    const el = bodyInternalRef.current;
    if (!el) return;
    const isScrollable = el.scrollHeight > el.clientHeight + 1;
    const isAtEnd = isScrollable ? el.scrollTop + el.clientHeight >= el.scrollHeight - 1 : true;
    setScrollable(isScrollable);
    setAtEnd(isAtEnd);
  }, []);

  const setBodyRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      bodyInternalRef.current = node;
      if (typeof bodyRef === 'function') {
        bodyRef(node);
      } else if (bodyRef && typeof bodyRef === 'object') {
        (bodyRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
      }
    },
    [bodyRef]
  );

  React.useEffect(() => {
    const el = bodyInternalRef.current;
    if (!el) return;
    updateScrollState();
    let resizeObserver: ResizeObserver | undefined;
    const observeContent = () => {
      if (!resizeObserver) return;
      resizeObserver.disconnect();
      resizeObserver.observe(el);
      el.querySelectorAll('*').forEach(node => resizeObserver?.observe(node));
    };
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateScrollState);
      observeContent();
    }
    const mutationObserver = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          observeContent();
          updateScrollState();
        })
      : undefined;
    mutationObserver?.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-checked'] });
    window.addEventListener('resize', updateScrollState);
    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [updateScrollState]);

  const defaultRole: React.AriaRole =
    surface === 'alert'
      ? 'alertdialog'
      : surface === 'toast'
      ? 'status'
      : surface === 'strip'
      ? 'toolbar'
      : 'dialog';

  const resolvedRole = role ?? defaultRole;
  const resolvedAriaLabel = ariaLabel ?? title;
  const menuKey = menuId || bookId;
  const [dragOffset, setDragOffset] = React.useState<{ x: number; y: number }>(() => {
    if (!menuKey || typeof window === 'undefined') return { x: 0, y: 0 };
    try {
      const saved = localStorage.getItem(`zd.menu.drag.${menuKey}`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return { x: 0, y: 0 };
  });

  const dragRef = React.useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const handlePointerDownHeader = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, input, a, select')) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: dragOffset.x,
      origY: dragOffset.y,
    };
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
  };

  const handlePointerMoveHeader = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    const dx = dragRef.current.origX + (e.clientX - dragRef.current.startX);
    const dy = dragRef.current.origY + (e.clientY - dragRef.current.startY);
    setDragOffset({ x: dx, y: dy });
  };

  const handlePointerUpHeader = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
    if (menuKey) {
      try { localStorage.setItem(`zd.menu.drag.${menuKey}`, JSON.stringify(dragOffset)); } catch {}
    }
  };

  const handleDoubleClickHeader = () => {
    setDragOffset({ x: 0, y: 0 });
    if (menuKey) {
      try { localStorage.removeItem(`zd.menu.drag.${menuKey}`); } catch {}
    }
  };

  const override = (menuId ? getMenuOverride(menuId) : undefined) || (bookId ? getMenuOverride(bookId) : undefined);
  const frameStyle: React.CSSProperties = {
    ...style,
    ...(override?.width && !style?.width ? { width: `${override.width}px` } : {}),
    ...(dragOffset.x !== 0 || dragOffset.y !== 0
      ? {
          transform: `${style?.transform || ''} translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0px)`.trim(),
        }
      : {}),
  };

  const frameEl = React.useRef<HTMLElement | null>(null);
  const setFrameRef = React.useCallback((node: HTMLElement | null) => {
    frameEl.current = node;
    if (typeof forwardedRef === 'function') forwardedRef(node);
    else if (forwardedRef) (forwardedRef as React.MutableRefObject<HTMLElement | null>).current = node;
  }, [forwardedRef]);

  const showDefaultHeader =
    !['strip', 'toast'].includes(surface) &&
    (Boolean(title) || Boolean(icon) || Boolean(onClose) || Boolean(onBack) || Boolean(back));

  const rootClasses = [
    'app-menu',
    'mk-frame',
    surface ? `m-surface-${surface}` : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section
      ref={setFrameRef}
      className={rootClasses}
      role={resolvedRole}
      aria-label={resolvedAriaLabel}
      data-book-id={bookId}
      data-book-menu={menuId}
      data-testid={testId}
      data-sheet-id={sheetId}
      data-book-values={bookValues?JSON.stringify(bookValues):undefined}
      data-scrollable={scrollable ? 'true' : 'false'}
      data-at-end={atEnd ? 'true' : 'false'}
      style={frameStyle}
    >
      {header ? (
        header
      ) : showDefaultHeader ? (
        <header
          className="m-head"
          onPointerDown={handlePointerDownHeader}
          onPointerMove={handlePointerMoveHeader}
          onPointerUp={handlePointerUpHeader}
          onPointerCancel={handlePointerUpHeader}
          onDoubleClick={handleDoubleClickHeader}
        >
          {(onBack || back) && (
            <button type="button" data-back aria-label="Back" onClick={onBack}>
              {renderMenuIcon('back')}
            </button>
          )}
          {/* Owner 2026-11-20: no icon left of the menu name (it repeats the button that opened the menu). */}
          {title && <strong>{title}</strong>}
          {headerActions}
          {onClose && (
            <button
              type="button"
              data-close
              data-testid={closeTestId}
              aria-label={title ? `Close ${title}` : 'Close'}
              onClick={onClose}
            >
              {renderMenuIcon('close')}
            </button>
          )}
        </header>
      ) : null}
      <div className="m-body" ref={setBodyRef} onScroll={updateScrollState}>
        {children}
      </div>
</section>
  );
});
