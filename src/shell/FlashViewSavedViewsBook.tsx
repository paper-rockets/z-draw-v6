import React from 'react';
import { MenuFrame } from '../components/menuKit/MenuFrame';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from '../components/menuKit/BookMenuItems';
import { MENU_BOOK } from '../components/menuKit/book';
import type { SavedView } from '../types';

export interface FlashViewSavedViewsBookProps {
  open: boolean;
  views: SavedView[];
  selectedId: string | null;
  onSelectView: (id: string) => void;
  onSaveView: () => void;
  onDeleteView: (id?: string) => void;
  onClose: () => void;
}

/**
 * MenuKit book adapter for the Saved Views panel.
 * Drives camera views from layout-studio/menu-book/view.json ("saved-views").
 */
export const FlashViewSavedViewsBook: React.FC<FlashViewSavedViewsBookProps> = ({
  open,
  views,
  selectedId,
  onSelectView,
  onSaveView,
  onDeleteView,
  onClose,
}) => {
  if (!open) return null;

  const hasViews = views.length > 0;
  const stateId = hasViews ? 'saved-views-with-view' : 'saved-views-bar';

  const values: Record<string, unknown> = {
    savedViews: views.map((v) => ({
      id: v.id,
      words: v.name,
      hint: v.flat ? 'flat' : undefined,
      value: v.id,
    })),
    'savedViews.hasViews': hasViews,
    'savedViews.selected': Boolean(selectedId),
    'savedViews.selectedId': selectedId ?? (views[0]?.id ?? ''),
  };

  const resolved = MENU_BOOK.getState(stateId, values) as ResolvedBookMenu | null;
  if (!resolved) {
    throw new Error(`FlashViewSavedViewsBook: menu book state "${stateId}" is missing.`);
  }

  const items: BookMenuItem[] = resolved.items.map((item) => {
    if (item.id === 'save-current-view') {
      return {
        ...item,
        testId: 'views-save',
      };
    }
    if (item.id === 'delete-saved-view') {
      return {
        ...item,
        testId: 'views-delete',
      };
    }
    return item;
  });

  const onAction = (action: string, value: unknown) => {
    switch (action) {
      case 'camera.savedView.go':
        if (typeof value === 'string') {
          onSelectView(value);
        }
        break;
      case 'camera.savedView.save':
        onSaveView();
        break;
      case 'camera.savedView.delete':
        onDeleteView(typeof value === 'string' ? value : undefined);
        break;
      default:
        throw new Error(`FlashViewSavedViewsBook: unhandled action "${action}".`);
    }
  };

  return (
    <MenuFrame
      testId="views-card"
      closeTestId="views-close"
      bookId={resolved.id}
      menuId={resolved.menuId}
      bookValues={resolved.values}
      surface="menu"
      title={resolved.title}
      icon={resolved.icon}
      onClose={onClose}
      role="region"
      aria-label="Saved views"
      style={{
        position: 'fixed',
        zIndex: 60,
        top: 'calc(var(--zd-safe-top, 0px) + 64px)',
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(var(--zd-menu-m, 320px), calc(100vw - 32px))',
        maxHeight: 'calc(100vh - 140px)',
      }}
    >
      <BookMenuItems
        items={items}
        resolved={resolved}
        onAction={onAction}
        onNavigate={(go) => { throw new Error(`FlashViewSavedViewsBook: unexpected navigation "${go}".`); }}
      />
    </MenuFrame>
  );
};
