/**
 * ModelLibraryModal — Book/kit presentation for the 3D Model Library.
 *
 * Implements the model-library specification from layout-studio/menu-book/assets.json.
 * Replaces the legacy MenuDialog presentation with the shared MenuFrame and BookMenuItems kit.
 *
 * Preserves:
 *  - Real catalogue preset browsing, thumbnail rendering, and search filtering
 *  - Saved models loading, format/size details, and deletion
 *  - File import (.glb, .gltf, .obj) and drag-and-drop ingestion with auto-previews
 *  - Remote model import from URL
 *  - When loading behavior: Add to scene vs Replace scene (with onBeforeReplace confirmation)
 *  - Appearance mode: Original colours vs White clay
 *  - Hiding preset models and restoring removed models
 *  - Loading and error status feedback via kit notes
 *  - Full public props compatibility for existing callers
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SampleModelFactory, type PresetModelDefinition } from '../core/sampleModels';
import type { StudioEngine } from '../core/studioEngine';
import type { ModelDisplayMode, Saved3DModel } from '../types';
import { ModelStorage } from '../core/modelStorage';
import { AutoPreviewGenerator } from '../utils/autoPreviewGenerator';
import { haptics } from '../utils/haptics';
import { MenuFrame } from './menuKit/MenuFrame';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from './menuKit/BookMenuItems';
import { MENU_BOOK } from './menuKit/book';
import { useMenuPlace } from '../shell/menuPlace';
import { useDismissibleSurface } from '../hooks/useDismissibleSurface';

export interface ModelLibraryModalProps {
  engine: StudioEngine | null;
  onClose: () => void;
  activeModelName?: string;
  theme?: 'light' | 'dark';
  onBeforeReplace?: (modelName: string, action: () => Promise<void>) => void;
  isOpen?: boolean;
}

type ModelLibraryStateId = 'model-library' | 'model-library-saved-tab' | 'model-library-import-link';

export const ModelLibraryModal: React.FC<ModelLibraryModalProps> = ({
  engine,
  onClose,
  activeModelName = '',
  theme = 'dark',
  onBeforeReplace,
  isOpen = true,
}) => {
  const frameRef = useRef<HTMLElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Position adjacent to the Add button / trigger
  useMenuPlace(frameRef, isOpen, 'dock-add');
  useDismissibleSurface({
    isOpen,
    onClose,
    surfaceRef: frameRef,
    ignoreSelector:
      '[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels]',
  });

  const [stateId, setStateId] = useState<ModelLibraryStateId>('model-library');
  const [moreOpen, setMoreOpen] = useState(false);
  const [savedModels, setSavedModels] = useState<Saved3DModel[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('Preparing model…');
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadDisplayMode, setLoadDisplayMode] = useState<ModelDisplayMode>('texture');
  const [urlInput, setUrlInput] = useState('');

  const [hiddenIds, setHiddenIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('remix3d.hiddenModels') || '[]');
    } catch {
      return [];
    }
  });

  const saveHiddenIds = (ids: string[]) => {
    setHiddenIds(ids);
    try {
      localStorage.setItem('remix3d.hiddenModels', JSON.stringify(ids));
    } catch {}
  };

  const [loadChoice, setLoadChoice] = useState<'add' | 'clear'>(() => {
    try {
      return localStorage.getItem('remix3d.modelLoadChoice') === 'clear' ? 'clear' : 'add';
    } catch {
      return 'add';
    }
  });

  const handleSetLoadChoice = (choice: 'add' | 'clear') => {
    setLoadChoice(choice);
    try {
      localStorage.setItem('remix3d.modelLoadChoice', choice);
    } catch {}
  };

  const presets = useMemo(() => SampleModelFactory.getPresets(), []);

  const refreshSavedModels = useCallback(async () => {
    try {
      const list = await ModelStorage.getAllModels();
      setSavedModels(list);
      setError((current) => current?.startsWith('Saved models could not be loaded') ? null : current);
    } catch (e) {
      console.error('Failed to load saved models from storage:', e);
      setError(e instanceof Error ? `Saved models could not be loaded: ${e.message}` : 'Saved models could not be loaded from storage.');
    }
  }, []);

  useEffect(() => {
    void refreshSavedModels();
  }, [refreshSavedModels]);

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return presets.filter((p) => {
      if (hiddenIds.includes(p.id)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.category && p.category.toLowerCase().includes(q))
      );
    });
  }, [presets, searchQuery, hiddenIds]);

  const filteredSavedModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedModels;
    return savedModels.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.originalName.toLowerCase().includes(q) ||
        m.originalFormat.toLowerCase().includes(q)
    );
  }, [savedModels, searchQuery]);

  const executeOrPrompt = (
    modelName: string,
    doLoad: (loadMode: 'add' | 'clear') => Promise<void>
  ) => {
    if (loadChoice === 'add') {
      void doLoad('add');
      return;
    }
    if (loadChoice === 'clear') {
      if (onBeforeReplace) onBeforeReplace(modelName, () => doLoad('clear'));
      else void doLoad('clear');
      return;
    }
  };

  const handleSelectPreset = (preset: PresetModelDefinition) => {
    if (!engine) {
      setError('3D engine is not available.');
      return;
    }
    executeOrPrompt(preset.name, async (loadMode) => {
      setLoading(true);
      setLoadingMessage(`Loading ${preset.name}…`);
      setError(null);
      try {
        await engine.loadPresetModel(preset.id, loadDisplayMode, loadMode);
        if (loadMode === 'clear') engine.frameModels();
        haptics.trigger('success');
        onClose();
      } catch (err: any) {
        console.error('Preset model load error:', err);
        setError(err?.message || `Failed to load ${preset.name}.`);
      } finally {
        setLoading(false);
      }
    });
  };

  const handleSelectSavedModel = (model: Saved3DModel) => {
    if (!engine) {
      setError('3D engine is not available.');
      return;
    }
    executeOrPrompt(model.name, async (loadMode) => {
      setLoading(true);
      setLoadingMessage(`Loading ${model.name}…`);
      setError(null);
      try {
        await engine.loadGLTF(model.blob, model.name, undefined, loadMode);
        engine.setModelDisplayMode(loadDisplayMode);
        if (loadMode === 'clear') engine.frameModels();
        haptics.trigger('success');
        onClose();
      } catch (err: any) {
        console.error('Saved model load error:', err);
        setError(err?.message || `Failed to load ${model.name}.`);
      } finally {
        setLoading(false);
      }
    });
  };

  const handleDeleteSavedModel = async (id: string) => {
    try {
      await ModelStorage.deleteModel(id);
      haptics.trigger('light');
      await refreshSavedModels();
    } catch (err: any) {
      console.error('Delete model error:', err);
      setError(err?.message || 'Failed to delete saved model.');
    }
  };

  const handleUrlLoad = async () => {
    if (!engine) {
      setError('3D engine is not available.');
      return;
    }
    const url = urlInput.trim();
    if (!url) return;
    const modelName = url.split('/').pop()?.split('?')[0] || 'Remote Model';

    executeOrPrompt(modelName, async (loadMode) => {
      setLoading(true);
      setLoadingMessage('Fetching & generating Auto Preview…');
      setError(null);
      try {
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`Download failed with status ${response.status}`);
        }
        const blob = await response.blob();
        const arrayBuffer = await blob.arrayBuffer();

        await engine.loadGLTF(arrayBuffer, modelName, undefined, loadMode);
        engine.setModelDisplayMode(loadDisplayMode);

        let snapshot: string | null = null;
        try {
          snapshot = engine.captureSnapshot();
        } catch (e) {
          console.warn('captureSnapshot failed:', e);
        }

        await AutoPreviewGenerator.autoPreviewAndSaveBuffer(arrayBuffer, modelName, 'glb', snapshot);
        await refreshSavedModels();
        haptics.trigger('success');
        onClose();
      } catch (err: any) {
        console.error('Remote model load error:', err);
        setError(err?.message || 'Failed to download or parse remote 3D model.');
      } finally {
        setLoading(false);
      }
    });
  };

  const handleFileUpload = (file: File) => {
    if (!engine) {
      setError('3D engine is not available.');
      return;
    }
    executeOrPrompt(file.name, async (loadMode) => {
      setLoading(true);
      setLoadingMessage('Generating Auto Preview & saving model…');
      setError(null);

      try {
        const loadRes = await engine.loadUniversalFiles([file], file.name, loadMode);
        engine.setModelDisplayMode(loadDisplayMode);

        let snapshot: string | null = null;
        try {
          snapshot = engine.captureSnapshot();
        } catch (e) {
          console.warn('captureSnapshot failed:', e);
        }

        setLoadingMessage('Generating preview & saving…');
        await AutoPreviewGenerator.autoPreviewAndSaveFile(file, snapshot, {
          scene: loadRes?.scene,
          triangleCount: loadRes?.metadata?.triangles,
          vertexCount: loadRes?.metadata?.vertices,
          dimensions: loadRes?.metadata?.dimensions,
        });
        await refreshSavedModels();
        haptics.trigger('success');
        onClose();
      } catch (err: any) {
        console.error('File import error:', err);
        setError(err?.message || 'Failed to parse 3D model file.');
      } finally {
        setLoading(false);
      }
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  // Prepare dynamic values for the book state
  const stateValues: Record<string, unknown> = {
    libraryTab: stateId === 'model-library-saved-tab' ? 'saved' : 'models',
    loadChoice,
    appearance: loadDisplayMode,
    search: searchQuery,
    modelUrl: urlInput,
    presets: filteredPresets.map((p) => {
      const isActive = Boolean(
        activeModelName && activeModelName.toLowerCase() === p.name.toLowerCase()
      );
      return {
        id: p.id,
        words: p.name,
        hint: isActive ? `In scene · ${p.description}` : p.description,
        picture: p.previewImage,
      };
    }),
    savedModels: filteredSavedModels.map((m) => {
      const isActive = Boolean(
        activeModelName && activeModelName.toLowerCase() === m.name.toLowerCase()
      );
      const formatAndSize = `${m.originalFormat.toUpperCase()} · ${Math.round(m.compressedSize / 1024)} KB`;
      return {
        id: m.id,
        words: m.name,
        hint: isActive ? `In scene · ${formatAndSize}` : formatAndSize,
        picture: m.thumbnail,
      };
    }),
    hasHiddenModels: hiddenIds.length > 0,
  };

  const resolvedBase = MENU_BOOK.getState(stateId, stateValues) as ResolvedBookMenu | null;
  // The closed "More" section opens and closes here.
  const resolved = resolvedBase ? ({ ...resolvedBase, expanded: moreOpen ? ['more'] : [] } as ResolvedBookMenu) : null;
  if (!resolved) {
    throw new Error(`ModelLibraryModal: missing menu book state "${stateId}".`);
  }

  const onAction = (action: string, value: unknown, item: BookMenuItem) => {
    switch (action) {
      case 'models.search':
        setSearchQuery(String(value ?? ''));
        return;

      case 'models.load_mode':
        handleSetLoadChoice(value === 'clear' ? 'clear' : 'add');
        return;

      case 'models.appearance':
        setLoadDisplayMode(value === 'clay' ? 'clay' : 'texture');
        return;

      case 'models.import.file':
        if (!engine) {
          setError('3D engine is not available.');
          return;
        }
        fileInputRef.current?.click();
        return;

      case 'models.select_preset': {
        const presetId = String(value);
        const preset = presets.find((p) => p.id === presetId);
        if (!preset) {
          setError(`Preset "${presetId}" not found.`);
          return;
        }
        handleSelectPreset(preset);
        return;
      }

      case 'models.hide_preset': {
        const presetId = String(value);
        if (!hiddenIds.includes(presetId)) {
          saveHiddenIds([...hiddenIds, presetId]);
          haptics.trigger('light');
        }
        return;
      }

      case 'models.restore_hidden':
        saveHiddenIds([]);
        haptics.trigger('light');
        return;

      case 'models.select_saved': {
        const modelId = String(value);
        const model = savedModels.find((m) => m.id === modelId);
        if (!model) {
          setError('Saved model not found.');
          return;
        }
        handleSelectSavedModel(model);
        return;
      }

      case 'models.delete_saved': {
        const modelId = String(value);
        void handleDeleteSavedModel(modelId);
        return;
      }

      case 'models.url.set':
        setUrlInput(String(value ?? ''));
        return;

      case 'models.import.url':
        void handleUrlLoad();
        return;

      default:
        throw new Error(`ModelLibraryModal: unexpected action "${action}" at ${item.bookId}.`);
    }
  };

  const onNavigate = (go: string, _item?: BookMenuItem) => {
    const nextDestination = MENU_BOOK.destination(go, resolved);
    if (nextDestination) {
      setStateId(nextDestination as ModelLibraryStateId);
      return;
    }
    switch (go) {
      case 'models':
        setStateId('model-library');
        return;
      case 'saved':
        setStateId('model-library-saved-tab');
        return;
      case 'link':
        setStateId('model-library-import-link');
        return;
      default:
        throw new Error(`ModelLibraryModal: unexpected navigation "${go}".`);
    }
  };

  // Adjust disabled and hint states on book items
  const adjustItem = (item: BookMenuItem): BookMenuItem => {
    if (item.items) return { ...item, items: item.items.map(adjustItem) };
    if (item.id === 'search-models') {
      return {
        ...item,
        placeholder: 'Search models…',
      };
    }
    if (item.id === 'import-file') {
      return {
        ...item,
        words: isDragging ? 'Drop your model here' : item.words,
        hint: isDragging ? 'Release to import file' : item.hint,
        disabled: loading || !engine,
      };
    }
    if (item.id === 'import-link') {
      return {
        ...item,
        disabled: loading,
      };
    }
    if (item.id === 'load-choice' || item.id === 'appearance') {
      return {
        ...item,
        disabled: loading,
      };
    }
    if (item.id === 'preset-list') {
      return {
        ...item,
        disabled: loading || !engine,
      };
    }
    if (item.id === 'saved-models') {
      return {
        ...item,
        emptyWords:
          searchQuery.trim() && savedModels.length > 0
            ? 'No saved models match your search.'
            : item.emptyWords,
        disabled: loading || !engine,
      };
    }
    if (item.id === 'restore-hidden') {
      return {
        ...item,
        disabled: loading,
      };
    }
    if (item.id === 'model-url') {
      return {
        ...item,
        placeholder: 'https://…',
        disabled: loading,
      };
    }
    if (item.id === 'load-url') {
      return {
        ...item,
        disabled: loading || !engine,
      };
    }
    return item;
  };
  const items = resolved.items.map(adjustItem);

  if (!isOpen) return null;

  return (
    <>
      <MenuFrame
        ref={frameRef}
        bookId={resolved.id}
        menuId={resolved.menuId}
        testId="panel-model-library"
        title={resolved.title}
        icon={resolved.icon}
        surface={resolved.surface}
        className={resolved.width === 'wide' ? 'm-wide' : undefined}
        onClose={onClose}
        onBack={resolved.back ? () => onNavigate(resolved.back) : undefined}
        bookValues={resolved.values}
      >
        <div
          className="m-content"
          data-theme={theme}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={loading ? undefined : handleDrop}
        >
          {error && (
            <p className="m-note" role="alert">
              {error}
            </p>
          )}
          {loading && (
            <p className="m-note" role="status">
              {loadingMessage}
            </p>
          )}
          <BookMenuItems
            items={items}
            resolved={resolved}
            onAction={onAction}
            onNavigate={onNavigate}
            onExpandedChange={(id, next) => { if (id === 'more') setMoreOpen(next); }}
          />
        </div>
      </MenuFrame>

      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,.gltf,.obj"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) handleFileUpload(file);
        }}
      />
    </>
  );
};
