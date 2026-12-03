import React, { useLayoutEffect, useRef, useCallback } from 'react';
import { MenuAlert, MenuButton, MenuNote } from './menuKit';
import { MENU_BOOK, words } from './menuKit/book';

interface WorkLossDecisionSheetProps {
  isOpen: boolean;
  title: string;
  description: string;
  actionLabel: string;
  theme?: 'light' | 'dark'; // kept so callers need no change; the box takes the app's own menu colours
  busy?: boolean;
  onSave: () => void;
  onReplace: () => void;
  onCancel: () => void;
  hideSaveOption?: boolean;
}

export const WorkLossDecisionSheet: React.FC<WorkLossDecisionSheetProps> = ({
  isOpen,
  title,
  description,
  actionLabel,
  busy = false,
  onSave,
  onReplace,
  onCancel,
  hideSaveOption = false,
}) => {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const stateRef = useRef({ busy, onCancel });
  stateRef.current = { busy, onCancel };

  useLayoutEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const enabledButtons = (): HTMLButtonElement[] =>
      Array.from<HTMLButtonElement>(
        dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []
      ).filter((button) => button.getClientRects().length > 0);

    const focusDefault = () => {
      const cancel = cancelRef.current;
      const target = cancel && !cancel.disabled ? cancel : enabledButtons()[0] ?? dialogRef.current;
      target?.focus({ preventScroll: true });
    };

    if (dialogRef.current) {
      dialogRef.current.tabIndex = -1;
      dialogRef.current.setAttribute('aria-modal', 'true');
    }

    focusDefault();

    const containFocus = (event: FocusEvent) => {
      const dialog = dialogRef.current;
      if (dialog && event.target instanceof Node && !dialog.contains(event.target)) {
        focusDefault();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!stateRef.current.busy) stateRef.current.onCancel();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const buttons = enabledButtons();
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      const activeIndex = buttons.findIndex((button) => button === document.activeElement);
      if (!first) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
      } else if (event.shiftKey && activeIndex <= 0) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && (activeIndex === buttons.length - 1 || activeIndex < 0)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    document.addEventListener('focusin', containFocus, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('focusin', containFocus, true);
      document.removeEventListener('keydown', onKeyDown, true);
      const originalIsFocusable = Boolean(
        previousFocus &&
        previousFocus !== document.body &&
        previousFocus !== document.documentElement &&
        previousFocus.isConnected &&
        previousFocus.getClientRects().length > 0 &&
        previousFocus.tabIndex >= 0 &&
        !(previousFocus instanceof HTMLButtonElement && previousFocus.disabled)
      );
      const fallback = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="top-project"], [data-testid="layout-project"]'))
        .find((button) => button.isConnected && !button.disabled && button.getClientRects().length > 0);
      if (originalIsFocusable) previousFocus?.focus({ preventScroll: true });
      if (document.activeElement !== previousFocus) fallback?.focus({ preventScroll: true });
    };
  }, [isOpen]);

  // While saving/replacing, every action is disabled; the dialog remains the keyboard focus target.
  useLayoutEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
    if (busy) {
      dialog?.focus({ preventScroll: true });
    } else if (dialog && document.activeElement === dialog) {
      cancelRef.current?.focus({ preventScroll: true });
    }
  }, [busy, isOpen]);

  const handleCancel = useCallback(() => {
    if (!busy) onCancel();
  }, [busy, onCancel]);

  const handleSave = useCallback(() => {
    if (!busy) onSave();
  }, [busy, onSave]);

  const handleReplace = useCallback(() => {
    if (!busy) onReplace();
  }, [busy, onReplace]);

  if (!isOpen) return null;

  const resolved = MENU_BOOK.getState('clear-drawing-alert', {
    title,
    description,
    actionLabel,
    busy,
    hideSaveOption,
    saveLabel: `Save project and ${actionLabel.toLowerCase()}`,
    replaceLabel: hideSaveOption ? actionLabel : `${actionLabel} without saving`,
  });
  const itemWords = (id: string) => {
    const item = resolved?.items.find((candidate) => candidate.id === id);
    if (!item) throw new Error(`WorkLossDecisionSheet: book item "${id}" is missing.`);
    return words(item.words, resolved?.values);
  };

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'rgb(0 0 0 / 55%)' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) handleCancel();
      }}
    >
      <MenuAlert
        ref={dialogRef}
        bookId={resolved?.id ?? 'clear-drawing-alert'}
        menuId={resolved?.menuId ?? 'clear-drawing-alert'}
        testId="clear-drawing-alert"
        bookValues={resolved?.values}
        title={words(resolved?.title, resolved?.values) || title}
        icon={resolved?.icon ?? 'warning'}
        role="alertdialog"
        onClose={busy ? undefined : handleCancel}
        style={{ position: 'relative' }}
      >
        <MenuNote
          bookId="clear-drawing-alert.warning"
          action="project.clear.warning"
        >
          {itemWords('warning')}
        </MenuNote>

        {hideSaveOption ? (
          <>
            <MenuButton
              ref={cancelRef}
              bookId="clear-drawing-alert.cancel-clear"
              action="project.clear.cancel"
              label={itemWords('cancel-clear')}
              disabled={busy}
              onClick={handleCancel}
            />
            <MenuButton
              bookId="clear-drawing-alert.clear-without-saving"
              action="project.clear.confirm"
              label={itemWords('clear-without-saving')}
              primary
              disabled={busy}
              onClick={handleReplace}
            />
          </>
        ) : (
          <>
            <MenuButton
              ref={cancelRef}
              bookId="clear-drawing-alert.cancel-clear"
              action="project.clear.cancel"
              label={itemWords('cancel-clear')}
              primary
              disabled={busy}
              onClick={handleCancel}
            />
            <MenuButton
              bookId="clear-drawing-alert.save-and-clear"
              action="project.clear.save_then_clear"
              label={itemWords('save-and-clear')}
              disabled={busy}
              onClick={handleSave}
            />
            <MenuButton
              bookId="clear-drawing-alert.clear-without-saving"
              action="project.clear.confirm"
              label={itemWords('clear-without-saving')}
              disabled={busy}
              onClick={handleReplace}
            />
          </>
        )}
      </MenuAlert>
    </div>
  );
};
