import React, { useCallback, useEffect, useState } from 'react';
import type { StudioEngine } from '../core/studioEngine';
import type { SavedView } from '../types';
import { closeSheet } from '../components/studio/panelStore';
import { FlashViewSavedViewsBook } from './FlashViewSavedViewsBook';
import './savedViews.css';

/** Window event that opens the saved views card (sent by View > Saved views). */
export const VIEWS_OPEN_EVENT = 'zd:views-open';

/**
 * Saved views: a small solid card listing named camera positions. Tap a name to glide there,
 * "Save this view" stores where the camera is now. Owns its card; App only places it.
 * Migrated to shared menu kit (view.json "saved-views").
 */
export const SavedViewsHost: React.FC<{ engine: StudioEngine | null }> = ({ engine }) => {
  const [open, setOpen] = useState(false);
  const [views, setViews] = useState<SavedView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const refresh = useCallback(() => {
    const current = engine ? [...engine.getSavedViews()] : [];
    setViews(current);
    setSelectedId((prev) => (current.some((v) => v.id === prev) ? prev : current[0]?.id ?? null));
  }, [engine]);

  useEffect(() => {
    const onOpen = () => {
      closeSheet();
      refresh();
      setOpen(true);
    };
    window.addEventListener(VIEWS_OPEN_EVENT, onOpen);
    window.addEventListener('zd:views-changed', refresh);
    return () => {
      window.removeEventListener(VIEWS_OPEN_EVENT, onOpen);
      window.removeEventListener('zd:views-changed', refresh);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const handleSelectView = useCallback(
    (id: string) => {
      setSelectedId(id);
      engine?.goToSavedView(id);
    },
    [engine]
  );

  const handleSaveView = useCallback(() => {
    if (!engine) return;
    engine.saveCurrentView();
    refresh();
  }, [engine, refresh]);

  const handleDeleteView = useCallback(
    (id?: string) => {
      if (!engine) return;
      const targetId = id ?? selectedId;
      if (!targetId) return;
      engine.deleteSavedView(targetId);
      refresh();
    },
    [engine, selectedId, refresh]
  );

  if (!open || !engine) return null;
  return <FlashViewSavedViewsBook
    open={open}
    views={views}
    selectedId={selectedId}
    onSelectView={handleSelectView}
    onSaveView={handleSaveView}
    onDeleteView={handleDeleteView}
    onClose={() => setOpen(false)}
  />;
};
