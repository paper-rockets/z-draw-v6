import { BRUSH_PRESETS_CHANGED_EVENT } from '../presets/brushPresetStore';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { StudioEngine } from '../core/studioEngine';
import { Layer, LightingPreset, BrushSettings, ToolType, ProjectSaveData, ReferenceImageItem } from '../types';
import { AutoSaveStatus } from '../components/AutoSaveToast';
import {
  checkStoragePersistence,
  requestStoragePersistence,
  getStorageEstimate,
  saveAutoSaveProject,
  loadAutoSaveProject,
  hasAutoSaveProject,
  clearAutoSaveProject,
  quarantineAutoSaveProject,
  listRecoveryCopies,
  RecoveryCopyInfo,
  StorageEstimateInfo,
  AutoSaveMetaInfo,
} from '../utils/storagePermission';
import { haptics } from '../utils/haptics';
import { isAutosaveHeld } from '../automation/tour/autosaveHold';

interface UseAppAutoSaveProps {
  engine: StudioEngine | null;
  layers: Layer[];
  activeModelName: string;
  lightingPreset: LightingPreset;
  brushSettings: BrushSettings;
  tool: ToolType;
  setActiveModelName: (name: string) => void;
  setActiveModelId: (id: string | null) => void;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: (id: string) => void;
  setLightingPreset: (preset: LightingPreset) => void;
  setShowGrid: (show: boolean) => void;
  setShowPlane: (show: boolean) => void;
  setShowWireframe: (show: boolean) => void;
  referenceImages?: ReferenceImageItem[];
  setReferenceImages?: React.Dispatch<React.SetStateAction<ReferenceImageItem[]>>;
}

export function useAppAutoSave({
  engine,
  layers,
  activeModelName,
  lightingPreset,
  brushSettings,
  tool,
  setActiveModelName,
  setActiveModelId,
  setLayers,
  setActiveLayerId,
  setLightingPreset,
  setShowGrid,
  setShowPlane,
  setShowWireframe,
  referenceImages = [],
  setReferenceImages,
}: UseAppAutoSaveProps) {
  const [autoSaveStatus, setAutoSaveStatus] = useState<AutoSaveStatus>('idle');
  const [lastSavedTime, setLastSavedTime] = useState<Date | null>(null);
  const [isStoragePersistent, setIsStoragePersistent] = useState<boolean>(false);
  const [storageEstimate, setStorageEstimate] = useState<StorageEstimateInfo | null>(null);
  const [autoSaveMeta, setAutoSaveMeta] = useState<AutoSaveMetaInfo>({ exists: false });
  const [recoveryCopies, setRecoveryCopies] = useState<RecoveryCopyInfo[]>([]);
  const refreshRecoveryCopies = useCallback(() => {
    listRecoveryCopies().then(setRecoveryCopies);
  }, []);
  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const flushAutoSaveRef = useRef<() => Promise<void>>(async () => {});

  // Initialize Storage Persistence check and query local autosave session
  useEffect(() => {
    checkStoragePersistence().then((persisted) => {
      setIsStoragePersistent(persisted);
      if (!persisted) {
        requestStoragePersistence().then((granted) => {
          setIsStoragePersistent(granted);
          // Owner 2026-11-15: protection should always be on. Some browsers only say yes after a touch, so try once more on the first touch.
          if (!granted && typeof window !== 'undefined') {
            const retry = () => { requestStoragePersistence().then(setIsStoragePersistent); };
            window.addEventListener('pointerdown', retry, { once: true });
          }
        });
      }
    });
    getStorageEstimate().then(setStorageEstimate);
    hasAutoSaveProject().then(setAutoSaveMeta);
    listRecoveryCopies().then(setRecoveryCopies);
  }, []);

  const handleRequestStoragePermission = useCallback(async () => {
    const granted = await requestStoragePersistence();
    setIsStoragePersistent(granted);
    const est = await getStorageEstimate();
    setStorageEstimate(est);
    return granted;
  }, []);

  const applySavedProject = useCallback(async (savedProject: ProjectSaveData) => {
    if (!engine) return;
    await engine.importProjectData(savedProject);
    if (savedProject.activeModelName) {
      setActiveModelName(savedProject.activeModelName);
    }
    if (savedProject.activeModelId) {
      setActiveModelId(savedProject.activeModelId);
    }
    if (savedProject.paperrocketsStage?.title) {
      setActiveModelName(savedProject.paperrocketsStage.title);
    }
    const savedLayers = Array.isArray(savedProject.layers)
      ? savedProject.layers.filter((l) => l && typeof l.id === 'string')
      : [];
    if (savedLayers.length > 0) {
      setLayers(savedLayers);
      // Groups are folders, not something to draw on.
      setActiveLayerId((savedLayers.find((l) => l.type !== 'group') || savedLayers[0]).id);
    }
    if (savedProject.lightingPreset) {
      setLightingPreset(savedProject.lightingPreset);
    }
    if (savedProject.showGrid !== undefined) {
      setShowGrid(savedProject.showGrid);
    }
    if (savedProject.showPlane !== undefined) {
      setShowPlane(savedProject.showPlane);
    }
    if (savedProject.showWireframe !== undefined) {
      setShowWireframe(savedProject.showWireframe);
    }
    if (setReferenceImages) {
      setReferenceImages(Array.isArray(savedProject.referenceImages)
        ? savedProject.referenceImages.filter((item) => item && typeof item.id === 'string' && (item.url || item.dataUrl))
        : []);
    }
  }, [engine, setActiveModelName, setActiveModelId, setLayers, setActiveLayerId, setLightingPreset, setShowGrid, setShowPlane, setShowWireframe, setReferenceImages]);

  const handleRestoreAutoSave = useCallback(async () => {
    if (!engine) return;
    try {
      const savedProject = await loadAutoSaveProject();
      if (savedProject) {
        await applySavedProject(savedProject);
        haptics.trigger('success');
      }
    } catch (err) {
      console.error('Failed to restore autosaved project:', err);
    }
  }, [engine, applySavedProject]);

  // Bring the last drawing back when the app opens. Until this has finished no
  // autosave may run, or the empty starting scene would overwrite the saved work.
  const startupRestoreStartedRef = useRef(false);
  const startupRestoreDoneRef = useRef(false);
  // A saved drawing was found: wait for the owner to say "continue" or "start new" (no autosave meanwhile).
  const [startupChoice, setStartupChoice] = useState<{ project: ProjectSaveData; strokes: number } | null>(null);
  useEffect(() => {
    if (!engine || startupRestoreStartedRef.current) return;
    startupRestoreStartedRef.current = true;
    (async () => {
      let waitingForChoice = false;
      try {
        const savedProject = await loadAutoSaveProject();
        const hasWork =
          !!savedProject &&
          ((savedProject.strokes?.length ?? 0) > 0 || (savedProject.primitives?.length ?? 0) > 0 ||
            (savedProject.sheets?.length ?? 0) > 1 || (savedProject.sheets ?? []).some((s) => s.picture) ||
            (savedProject.referenceImages?.length ?? 0) > 0 || (savedProject.board?.cards?.length ?? 0) > 1 ||
            (savedProject.addedLights?.length ?? 0) > 0);
        if (hasWork) {
          // Owner asked to drop the "Welcome back" box: open the last drawing straight away.
          // (Start a new drawing from the Project menu; StartupChoiceSheet is kept but no longer shown.)
          await applySavedProject(savedProject!);
        }
      } catch (err) {
        console.warn('Could not reopen the last autosave:', err);
        // Keep the saved drawing under a recovery key before any new autosave replaces it.
        await quarantineAutoSaveProject();
        refreshRecoveryCopies();
      } finally {
        if (!waitingForChoice) startupRestoreDoneRef.current = true;
      }
    })();
  }, [engine, applySavedProject]);

  const continueLastDrawing = useCallback(async () => {
    const choice = startupChoice;
    setStartupChoice(null);
    try {
      if (choice) await applySavedProject(choice.project);
    } catch (err) {
      console.warn('Could not reopen the last autosave:', err);
      await quarantineAutoSaveProject();
      refreshRecoveryCopies();
    } finally {
      startupRestoreDoneRef.current = true;
    }
  }, [startupChoice, applySavedProject, refreshRecoveryCopies]);

  // The old drawing is kept as a recovery copy (Project menu), then a blank sheet starts.
  const startNewDrawing = useCallback(async () => {
    setStartupChoice(null);
    try {
      await quarantineAutoSaveProject();
      await clearAutoSaveProject();
      setAutoSaveMeta({ exists: false });
      refreshRecoveryCopies();
    } finally {
      startupRestoreDoneRef.current = true;
    }
  }, [refreshRecoveryCopies]);

  // Opens an earlier copy. The drawing on screen is kept as a recovery copy first, so recovering
  // can itself be undone the same way.
  const handleRecoverCopy = useCallback(async (key: string) => {
    if (!engine) return;
    try {
      const copy = await loadAutoSaveProject(key);
      if (!copy) return;
      await flushAutoSaveRef.current();
      await quarantineAutoSaveProject();
      await applySavedProject(copy);
      haptics.trigger('success');
    } catch (err) {
      console.error('Failed to recover the earlier copy:', err);
    } finally {
      refreshRecoveryCopies();
    }
  }, [engine, applySavedProject, refreshRecoveryCopies]);

  const handleClearAutoSave = useCallback(async () => {
    await clearAutoSaveProject();
    setAutoSaveMeta({ exists: false });
    const est = await getStorageEstimate();
    setStorageEstimate(est);
    haptics.trigger('light');
  }, []);

  // Runs the actual save. Kept in a ref so the background flush below always
  // uses the latest layers/settings without re-binding listeners.
  const runSaveRef = useRef<() => Promise<void>>(async () => {});
  runSaveRef.current = async () => {
    if (!engine) return;
    if (!startupRestoreDoneRef.current) {
      triggerAutoSaveRef.current('after_restore');
      return;
    }
    // The tour's practice drawing is never saved; the real drawing is saved again once it is back.
    if (isAutosaveHeld()) {
      setAutoSaveStatus((current) => (current === 'error' ? 'error' : 'saved'));
      return;
    }
    // For massive drawings (> 20,000 strokes), avoid repetitive IndexedDB serialization to prevent transaction overflow
    if (engine.getStrokeCount() > 20000) {
      setAutoSaveStatus('saved');
      return;
    }
    try {
      setAutoSaveStatus('saving');

      const projectData = engine.exportProjectData('Autosaved Session', layers);
      // Only pictures that survive a reload (data URLs) are kept.
      const savedReferences = referenceImages.filter((item) => (item.url || item.dataUrl || '').startsWith('data:'));
      if (savedReferences.length > 0) projectData.referenceImages = savedReferences;
      await saveAutoSaveProject(projectData);

      const metaState = {
        timestamp: Date.now(),
        layerCount: layers.length,
        modelName: activeModelName,
        lightingPreset,
        brushSettingsSummary: {
          color: brushSettings.color,
          size: brushSettings.size,
          tool,
        },
      };
      try {
        localStorage.setItem('mody_autosave_meta', JSON.stringify(metaState));
      } catch (_) {}

      setAutoSaveStatus(autoSaveTimerRef.current ? 'saving' : 'saved');
      setLastSavedTime(new Date());
      setAutoSaveMeta({
        exists: true,
        timestamp: Date.now(),
        strokeCount: projectData.strokes?.length || 0,
        layerCount: layers.length,
        modelName: activeModelName,
        formattedDate: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });

      getStorageEstimate().then(setStorageEstimate);
      refreshRecoveryCopies();

      setTimeout(() => {
        setAutoSaveStatus((prev) => (prev === 'saved' ? 'idle' : prev));
      }, 2500);
    } catch (err) {
      console.warn('Auto-save storage failed:', err);
      // Stay in 'error' until a later save succeeds, so a failing save is never silently hidden.
      setAutoSaveStatus('error');
    }
  };

  const triggerAutoSaveRef = useRef<(reason?: string) => void>(() => {});
  // First unsaved change of the current burst. Nonstop drawing keeps pushing the debounce back,
  // so once a change has waited this long it is saved without waiting for a pause.
  const pendingSinceRef = useRef<number | null>(null);
  const AUTOSAVE_DEBOUNCE_MS = 650;
  const AUTOSAVE_MAX_WAIT_MS = 4000;
  const triggerAutoSave = useCallback((_reason?: string) => {
    setAutoSaveStatus((current) => current === 'error' ? 'error' : 'saving');
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    const now = Date.now();
    if (pendingSinceRef.current === null) pendingSinceRef.current = now;
    const waited = now - pendingSinceRef.current;
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      pendingSinceRef.current = null;
      void runSaveRef.current();
    }, waited >= AUTOSAVE_MAX_WAIT_MS ? 0 : AUTOSAVE_DEBOUNCE_MS);
  }, []);
  triggerAutoSaveRef.current = triggerAutoSave;

  // Android can kill a backgrounded app at any time: save a pending change immediately
  // when the app is hidden instead of waiting for the debounce timer.
  useEffect(() => {
    const flushPendingSave = (e: Event) => {
      if (e.type === 'visibilitychange' && document.visibilityState !== 'hidden') return;
      if (!autoSaveTimerRef.current) return;
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
      pendingSinceRef.current = null;
      void runSaveRef.current();
    };
    document.addEventListener('visibilitychange', flushPendingSave);
    window.addEventListener('pagehide', flushPendingSave);
    return () => {
      document.removeEventListener('visibilitychange', flushPendingSave);
      window.removeEventListener('pagehide', flushPendingSave);
    };
  }, []);

  // Changing the brush preset list (add / delete) is a change to the project: save it like any other.
  useEffect(() => {
    const onPresetsChanged = () => triggerAutoSaveRef.current('brush_presets');
    window.addEventListener(BRUSH_PRESETS_CHANGED_EVENT, onPresetsChanged);
    return () => window.removeEventListener(BRUSH_PRESETS_CHANGED_EVENT, onPresetsChanged);
  }, []);

  // Save now (skipping the debounce). Used by tests and anything that must not lose the last change.
  const flushAutoSave = useCallback(async () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    pendingSinceRef.current = null;
    await runSaveRef.current();
  }, []);

  flushAutoSaveRef.current = flushAutoSave;

  return {
    flushAutoSave,
    recoveryCopies,
    handleRecoverCopy,
    startupChoice,
    continueLastDrawing,
    startNewDrawing,
    autoSaveStatus,
    lastSavedTime,
    isStoragePersistent,
    storageEstimate,
    autoSaveMeta,
    handleRequestStoragePermission,
    handleRestoreAutoSave,
    handleClearAutoSave,
    triggerAutoSave,
  };
}
