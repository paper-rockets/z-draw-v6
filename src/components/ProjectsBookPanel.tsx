import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from './menuKit/BookMenuItems';
import { MENU_BOOK } from './menuKit/book';
import { MenuFrame } from './menuKit/MenuFrame';
import { MenuPagedBlocks } from './menuKit/MenuPager';
import { useMenuPlace } from '../shell/menuPlace';
import { useDismissibleSurface } from '../hooks/useDismissibleSurface';
import { getAllProjectSessions } from '../utils/storagePermission';
import { haptics } from '../utils/haptics';
import { ROCKET_SAMPLES, type RocketSampleItem } from '../samples/rocketCatalog';
import { rocketFromZip } from '../core/paperrockets/rocketFromZip';
import { Loader2 } from 'lucide-react';
import { ChevronRight } from '../icons/approvedIcons';
import {
  type ProjectSort,
  readFolderNames, writeFolderNames, sortSessions,
  moveToFolder, renameSession, duplicateSessions, deleteSessions,
  lightenSessions, exportSessions,
} from './projects/projectFolders';
import type { SaveFolderResult } from '../core/platformBridge';
import type { SavedProjectSession } from '../types';

export interface ProjectsBookPanelProps {
  isOpen: boolean;
  onClose: () => void;
  activeProjectName: string;
  onSaveSession: (name: string) => Promise<void>;
  onLoadSession: (session: SavedProjectSession) => Promise<void>;
  /**
   * onSaveToFolder is called for "Save a copy". The result determines which
   * feedback note the book shows. If it returns null the user cancelled.
   */
  onSaveToFolder?: (name?: string) => Promise<SaveFolderResult | null>;
  /**
   * onExportFile triggers "Save project file" (portable download).
   * Declared as returning void; feedback is set neutral because the native
   * bridge delivers the download asynchronously without a Promise result.
   * Codex parent change needed: make onExportFile return Promise<{mode:string}|null>
   * so feedback can be truthful.
   */
  onExportFile: () => void;
  onImportFile?: (file: File) => void;
  onOpenRocketFile?: (fileOrSource: File | { url: string; name: string }) => Promise<boolean> | void;
}

type ProjectsTab = 'my' | 'rockets';
type FeedbackKind = 'none' | 'saved' | 'error';
type FileResultKind = 'none' | 'download' | 'file_picker' | 'share' | 'directory_picker' | 'error';

const SORT_KEY = 'zd.projectSort';

function readSortPref(): ProjectSort {
  try {
    const v = localStorage.getItem(SORT_KEY);
    if (v === 'made' || v === 'name') return v;
  } catch (_) { /* no storage */ }
  return 'changed';
}

function writeSortPref(sort: ProjectSort): void {
  try { localStorage.setItem(SORT_KEY, sort); } catch (_) { /* no storage */ }
}

/**
 * Projects window built from the menu book and kit.
 * Uses MenuFrame + useMenuPlace + useDismissibleSurface (boolean isOpen lifecycle).
 * Single selection state; sort and folders are owned here, not in ProjectList.
 * ProjectList is no longer rendered as a nested sub-widget; its utilities are
 * called directly by the action handlers.
 */
export const ProjectsBookPanel: React.FC<ProjectsBookPanelProps> = ({
  isOpen,
  onClose,
  activeProjectName,
  onSaveSession,
  onLoadSession,
  onSaveToFolder,
  onExportFile,
  onImportFile,
  onOpenRocketFile,
}) => {
  const frameRef = useRef<HTMLElement>(null);
  useMenuPlace(frameRef, isOpen, 'top-project');
  useDismissibleSurface({
    isOpen,
    onClose,
    surfaceRef: frameRef,
    ignoreSelector: '[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels]',
  });

  // --- Persistent state ---
  const [tab, setTab] = useState<ProjectsTab>('my');
  const [saveName, setSaveName] = useState(activeProjectName || 'My Project');
  const [sessions, setSessions] = useState<SavedProjectSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingCopy, setSavingCopy] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackKind>('none');
  const [saveCopyResult, setSaveCopyResult] = useState<FileResultKind>('none');
  const [search, setSearch] = useState('');
  // Single canonical selection state
  const [selectionMode, setSelectionMode] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // Sort: read from localStorage, persist on change
  const [sort, setSort] = useState<ProjectSort>(readSortPref);
  // Folders: read from localStorage + sessions
  const [extraFolders, setExtraFolders] = useState<string[]>(() => readFolderNames([]));
  // Collapsed folders (expand/collapse state)
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  // Status message visible in the UI
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const rocketInputRef = useRef<HTMLInputElement>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showStatus = useCallback((text: string, ms = 3500) => {
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    setStatusMsg(text);
    statusTimerRef.current = setTimeout(() => { setStatusMsg(null); statusTimerRef.current = null; }, ms);
  }, []);
  useEffect(() => () => { if (statusTimerRef.current) clearTimeout(statusTimerRef.current); }, []);

  const refreshSessions = useCallback(async () => {
    setLoading(true);
    try {
      const list = await getAllProjectSessions();
      setSessions(list);
    } catch (err) {
      console.warn('Failed to load sessions:', err);
      showStatus('Could not load your saved projects. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [showStatus]);

  useEffect(() => {
    if (isOpen) {
      void refreshSessions();
      setSaveName(activeProjectName || 'My Project');
      setFeedback('none');
      setSaveCopyResult('none');
      setSearch('');
      setTab('my');
      setSelectionMode(false);
      setPicked(new Set());
      setMoveOpen(false);
      setCollapsedFolders(new Set());
      setStatusMsg(null);
      if (statusTimerRef.current) { clearTimeout(statusTimerRef.current); statusTimerRef.current = null; }
    }
  }, [isOpen, refreshSessions, activeProjectName]);

  // Derive live folders from both extraFolders and actual session folder tags
  const folders = useMemo(() => {
    const all = new Set<string>(extraFolders);
    readFolderNames(sessions).forEach(n => all.add(n));
    return Array.from(all).sort((a, b) => a.localeCompare(b));
  }, [extraFolders, sessions]);

  // Sorted sessions
  const sorted = useMemo(() => sortSessions(sessions, sort), [sessions, sort]);

  const pickedSessions = sessions.filter(s => picked.has(s.id));
  const selectionCount = picked.size === 0 ? 'none' : picked.size === 1 ? 'one' : 'many';

  const filteredSamples = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ROCKET_SAMPLES;
    return ROCKET_SAMPLES.filter(s => s.name.toLowerCase().includes(q));
  }, [search]);
  const savedProjectsBookRows=loading?[]:sessions.map(session=>({
    id:session.id,
    words:session.name,
    hint:new Date(session.timestamp).toLocaleDateString(),
    ariaLabel:selectionMode?`${picked.has(session.id)?'Deselect':'Select'} ${session.name}`:`Open ${session.name}`,
    action:'projects.open_saved',
  }));
  const rocketSamplesBookRows=filteredSamples.map(sample=>{
    const sizeText=sample.sizeKB>=1000?`${(sample.sizeKB/1024).toFixed(1)} MB`:`${sample.sizeKB} KB`;
    return {id:sample.id,words:sample.name,hint:`${sizeText} · PaperRockets 3D`,ariaLabel:`Open ${sample.name}, ${sizeText}`,action:'projects.rockets.open',disabled:!onOpenRocketFile||loadingSampleId===sample.id};
  });

  const endSelect = useCallback(() => {
    setSelectionMode(false);
    setPicked(new Set());
    setMoveOpen(false);
  }, []);

  const run = useCallback(async (job: () => Promise<void>, message?: string) => {
    try {
      await job();
      await refreshSessions();
      if (message) showStatus(message);
      haptics.trigger('light');
    } catch (err) {
      console.error(err);
      showStatus('That did not work. Please try again.');
    }
  }, [refreshSessions, showStatus]);

  // --- Book values ---
  const stateId = tab === 'rockets' ? 'projects-paperrockets'
    : selectionMode && selectionCount !== 'none' ? 'projects-selected-actions'
    : sessions.length > 0 ? 'projects-saved'
    : 'projects';

  const values: Record<string, unknown> = {
    projectsTab: tab,
    saveName,
    savedProjects: savedProjectsBookRows,
    folders: folders,
    selectionMode,
    selectionCount,
    selectedProjects: Array.from(picked),
    sort,
    feedback,
    saveFileResult: 'none',   // kept neutral; onExportFile is void (see comment in prop)
    saveCopyResult,
    search,
    rocketSamples: rocketSamplesBookRows,
    selectionStatus: statusMsg ?? '',
  };

  const resolved: ResolvedBookMenu | null = MENU_BOOK.getState(stateId, values);
  if (!resolved) throw new Error(`ProjectsBookPanel: book state "${stateId}" missing.`);
  const items = resolved.items.map(item => {
    if (item.id === 'saved-project-list') return { ...item, widget: item.widget || 'projects.saved' };
    if (item.id === 'rocket-list') return { ...item, widget: item.widget || 'projects.rockets' };
    if (item.id === 'save-named') return { ...item, disabled: saving };
    if (item.id === 'save-copy') return { ...item, disabled: savingCopy || !onSaveToFolder };
    if (item.id === 'open-project-file') return { ...item, disabled: !onImportFile };
    if (item.id === 'open-rockets-file' || item.id === 'open-custom-3d') return { ...item, disabled: !onOpenRocketFile };
    return item;
  });

  // --- Handlers ---
  const handleSaveNamed = async () => {
    const name = saveName.trim() || 'Untitled Project';
    setSaving(true);
    setFeedback('none');
    try {
      await onSaveSession(name);
      haptics.trigger('success');
      setFeedback('saved');
      await refreshSessions();
      setTimeout(() => setFeedback('none'), 3000);
    } catch (err) {
      console.error(err);
      setFeedback('error');
    } finally {
      setSaving(false);
    }
  };

  // onExportFile is void — no result to confirm. Feedback stays neutral.
  // Codex parent change needed: make onExportFile return Promise<{mode:string}|null>.
  const handleSaveFile = () => {
    try { onExportFile(); }
    catch (err) { console.error('Could not save project file:', err); showStatus('Could not save. Please try again.'); }
    // No feedback set — truthful because we have no outcome from the void callback.
  };

  const handleSaveCopy = async () => {
    if (!onSaveToFolder) return;
    setSavingCopy(true);
    setSaveCopyResult('none');
    try {
      const result = await onSaveToFolder(saveName.trim() || 'Untitled Project');
      if (result === null) {
        setSaveCopyResult('none');
      } else if (!result.success) {
        setSaveCopyResult('error');
      } else {
        setSaveCopyResult(result.mode as FileResultKind);
      }
      setTimeout(() => setSaveCopyResult('none'), 4000);
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        console.error('Save copy error:', err);
        setSaveCopyResult('error');
      }
    } finally {
      setSavingCopy(false);
    }
  };

  const handleLoadSample = async (sample: RocketSampleItem) => {
    if (loadingSampleId || !onOpenRocketFile) return;
    setLoadingSampleId(sample.id);
    try {
      const ok = await onOpenRocketFile({ url: sample.file, name: sample.name });
      if (ok === false) showStatus(`Could not open "${sample.name}". Please try again.`);
      else onClose();
    } catch (err) {
      console.error('Failed to load drawing sample:', err);
      showStatus(`Could not open "${sample.name}". Please try again.`);
    } finally {
      setLoadingSampleId(null);
    }
  };

  const togglePick = (id: string) => {
    setPicked(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleFolder = useCallback((folder: string) => {
    setCollapsedFolders(prev => {
      const next = new Set(prev);
      if (next.has(folder)) next.delete(folder); else next.add(folder);
      return next;
    });
  }, []);

  const openSavedSession = async (session: SavedProjectSession) => {
    try {
      await onLoadSession(session);
      haptics.trigger('success');
      onClose();
    } catch (err) {
      console.error('Could not open saved project:', err);
      showStatus(`Could not open "${session.name}". Please try again.`);
    }
  };

  // renderWidget: real kit rows for saved-project and rocket lists; no duplicate controls
  const renderWidget = (item: BookMenuItem): React.ReactNode => {
    if (item.id === 'saved-project-list') {
      if (loading) {
        return <section className="m-group" data-book-id={item.bookId} data-book-kind="list" data-action={item.action}>
          <h3 className="m-section">{item.words}</h3>
          <div className="m-content">
            {statusMsg && <div className="m-note" role="status">{statusMsg}</div>}
            <div className="m-note" role="status" aria-live="polite">Loading projects…</div>
          </div>
        </section>;
      }
      const loose = sorted.filter(s => !s.folder || !folders.includes(s.folder));
      const sessionRow = (s: SavedProjectSession) => (
        <button
          key={s.id}
          type="button"
          className="m-row"
          data-book-id={`${item.bookId}.${s.id}`}
          data-item={item.bookId}
          data-list-value={s.id}
          data-action="projects.open_saved"
          data-testid="project-row"
          aria-label={selectionMode ? `${picked.has(s.id) ? 'Deselect' : 'Select'} ${s.name}` : `Open ${s.name}`}
          aria-pressed={selectionMode ? picked.has(s.id) : undefined}
          style={{ cursor: 'pointer', userSelect: 'none', width: '100%', textAlign: 'start' }}
          onClick={() => {
            if (selectionMode) { togglePick(s.id); return; }
            void openSavedSession(s);
          }}
        >
          {selectionMode && (
            <span className="m-row-check" aria-hidden="true" data-testid="project-check" data-checked={picked.has(s.id)}>
              {picked.has(s.id) && <span />}
            </span>
          )}
          {s.thumbnail
            ? <img src={s.thumbnail} alt="" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
            : <span style={{ width: 44, height: 44, flexShrink: 0 }} aria-hidden="true" />}
          <span className="m-row-copy">
            <span>{s.name}</span>
            <small>{new Date(s.timestamp).toLocaleDateString()}</small>
          </span>
        </button>
      );

      // No saved drawings yet: show nothing (owner 2026-11-12: no leftover notes), only a status message if there is one.
      if (sessions.length === 0) return statusMsg ? <section className="m-group" data-book-id={item.bookId} data-book-kind="list" data-action={item.action}>
        <div className="m-content"><div className="m-note" role="status">{statusMsg}</div></div>
      </section> : null;

      return (
        <section className="m-group" data-book-id={item.bookId} data-book-kind="list" data-action={item.action}>
          <h3 className="m-section">{item.words}</h3>
          <div className="m-content">
          {statusMsg && <div className="m-note" role="status">{statusMsg}</div>}
          {/* Folders (with their rows) and loose rows, in pages with arrows (owner 2026-11-12: no scroll) */}
          <MenuPagedBlocks bookId={item.bookId} blocks={[...folders.map(f => {
            const inside = sorted.filter(s => s.folder === f);
            const collapsed = collapsedFolders.has(f);
            return (
              <div key={f} data-testid="project-folder">
                <button
                  type="button"
                  className="m-row"
                  data-book-id={`${item.bookId}.folder`}
                  data-action="projects.folder.toggle"
                  data-item={f}
                  data-testid="project-folder-header"
                  aria-expanded={!collapsed}
                  aria-label={`${f} folder, ${inside.length} project${inside.length === 1 ? '' : 's'}`}
                  style={{ fontWeight: 600, cursor: 'pointer', width: '100%', textAlign: 'start' }}
                  onClick={() => toggleFolder(f)}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      display: 'inline-block',
                      width: 16,
                      flexShrink: 0,
                      transition: 'transform 0.15s ease',
                      transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)',
                    }}
                  >▾</span>
                  <span className="m-row-copy"><span>{f}</span><small>{inside.length}</small></span>
                </button>
                {!collapsed && inside.map(sessionRow)}
              </div>
            );
          }),
          /* Loose (no folder) */
          ...(folders.length > 0 && loose.length > 0 ? [
            <div key="not-in-folder" className="m-note" style={{ padding: '4px 0' }}>Not in a folder</div>,
          ] : []),
          ...loose.map(sessionRow)]} />
          </div>
        </section>
      );
    }

    if (item.id === 'rocket-list') {
      if (filteredSamples.length === 0) return <section className="m-group" data-book-id={item.bookId} data-book-kind="list" data-action={item.action}>
        <h3 className="m-section">{item.words}</h3><p className="m-note">{item.emptyWords || 'No drawings match your search.'}</p>
      </section>;
      return (
        <section className="m-group" data-book-id={item.bookId} data-book-kind="list" data-action={item.action}>
          <h3 className="m-section">{item.words}</h3>
          <div className="m-content">
          <MenuPagedBlocks bookId={item.bookId} maxRows={typeof item.maxRows === 'number' ? item.maxRows : undefined} blocks={filteredSamples.map(sample => {
            const sizeText = sample.sizeKB >= 1000
              ? `${(sample.sizeKB / 1024).toFixed(1)} MB`
              : `${sample.sizeKB} KB`;
            const isLoading = loadingSampleId === sample.id;
            return (
              <button
                key={sample.id}
                type="button"
                className="m-row"
                data-book-id={`${item.bookId}.${sample.id}`}
                data-item={item.bookId}
                data-list-value={sample.id}
                data-action="projects.rockets.open"
                data-testid="rocket-row"
                aria-label={`Open ${sample.name}, ${sizeText}`}
                disabled={isLoading || !onOpenRocketFile}
                style={{ cursor: isLoading ? 'wait' : 'pointer', width: '100%', textAlign: 'start' }}
                onClick={() => void handleLoadSample(sample)}
              >
                <img
                  src={sample.thumbnail}
                  alt=""
                  loading="lazy"
                  style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }}
                />
                <span className="m-row-copy">
                  <span>{sample.name}</span>
                  <small>{sizeText} · PaperRockets 3D</small>
                </span>
                {isLoading
                  ? <Loader2 size={18} aria-hidden="true" style={{ animation: 'spin 1s linear infinite' }} />
                  : <ChevronRight size={16} aria-hidden="true" />}
              </button>
            );
          })} />
          </div>
        </section>
      );
    }

    return null;
  };

  // --- Action dispatcher ---
  const onAction = (action: string, value: unknown, item: BookMenuItem) => {
    switch (action) {

      // Save name field
      case 'projects.save_name.set':
        setSaveName(String(value));
        return;

      // Save named in-app
      case 'projects.save_named':
        if (!saving) void handleSaveNamed();
        return;

      // Sort — persist preference, re-sort via useMemo
      case 'projects.sort': {
        const s = value as ProjectSort;
        setSort(s);
        writeSortPref(s);
        return;
      }

      // New folder
      case 'projects.folder.create': {
        const name = (window.prompt('Folder name') || '').trim();
        if (!name) return;
        if (folders.includes(name)) { showStatus('A folder with that name is already there.'); return; }
        const next = [...extraFolders, name];
        setExtraFolders(next);
        writeFolderNames(next);
        return;
      }

      // Selection toggle
      case 'projects.selection.toggle':
        if (selectionMode) { endSelect(); } else { setSelectionMode(true); }
        return;
      case 'projects.selection.finish':
        endSelect();
        return;

      // Batch: rename (single only)
      case 'projects.selection.rename': {
        const s = pickedSessions[0];
        if (!s) return;
        const n = (window.prompt('New name', s.name) || '').trim();
        if (n) void run(() => renameSession(s, n)).then(endSelect);
        return;
      }

      // Batch: duplicate
      case 'projects.selection.duplicate':
        if (!picked.size) return;
        void run(
          () => duplicateSessions(pickedSessions),
          `Made ${picked.size} cop${picked.size === 1 ? 'y' : 'ies'}.`,
        ).then(endSelect);
        return;

      // Batch: export as .remix3d files
      case 'projects.selection.export':
        if (!picked.size) return;
        exportSessions(pickedSessions);
        showStatus(`Saving ${picked.size} file${picked.size === 1 ? '' : 's'}.`);
        return;

      // Batch: make smaller (drop undo history)
      case 'projects.selection.lighten': {
        if (!picked.size) return;
        if (!window.confirm('Make smaller: removes undo history of the picked projects. Drawings stay. Go on?')) return;
        let kb = 0;
        void run(async () => { kb = await lightenSessions(pickedSessions); })
          .then(() => { showStatus(`Smaller: removed undo history, ~${kb} KB saved.`); endSelect(); });
        return;
      }

      // Batch: move — toggle move target picker
      case 'projects.selection.move':
        setMoveOpen(v => !v);
        return;

      // Batch: delete with confirmation
      case 'projects.selection.delete': {
        if (!picked.size) return;
        if (!window.confirm(`Delete ${picked.size} saved project${picked.size === 1 ? '' : 's'}?`)) return;
        void run(() => deleteSessions(pickedSessions)).then(endSelect);
        return;
      }

      // Folder toggle (expand/collapse)
      case 'projects.folder.toggle': {
        const folder = String(value);
        if (folder) toggleFolder(folder);
        return;
      }

      // Save project file (portable)
      case 'projects.save_file':
        handleSaveFile();
        return;

      // Save a copy (file picker / share / download)
      case 'projects.save_copy':
        if (!savingCopy) void handleSaveCopy();
        return;

      // Open project file
      case 'projects.open_file':
        fileInputRef.current?.click();
        return;

      // Open PaperRockets file
      case 'projects.open_rockets_file':
        rocketInputRef.current?.click();
        return;

      // Open a saved project by ID
      case 'projects.open_saved': {
        const session = sessions.find(s => s.id === String(value));
        if (session) void openSavedSession(session);
        else showStatus('That project is no longer available. Refresh and try again.');
        return;
      }

      // Rockets search
      case 'projects.rockets.search':
        setSearch(String(value));
        return;

      // Open a PaperRockets sample by ID
      case 'projects.rockets.open': {
        const sample = ROCKET_SAMPLES.find(s => s.id === String(value));
        if (sample) void handleLoadSample(sample);
        return;
      }

      default:
        throw new Error(`ProjectsBookPanel: unexpected action "${action}" at ${item.bookId}.`);
    }
  };

  const onNavigate = (go: string, _item?: BookMenuItem) => {
    switch (go) {
      case 'my':
      case 'rockets':
        setTab(go);
        return;
      default:
        throw new Error(`ProjectsBookPanel: unexpected navigation "${go}".`);
    }
  };

  // Move-to picker — rendered outside BookMenuItems when moveOpen is true
  const movePicker = selectionMode && moveOpen ? (
    <div className="m-content" role="menu">
      {folders.map(f => (
        <button
          key={f}
          type="button"
          className="m-row"
          role="menuitem"
          data-testid="move-folder"
          onClick={() => void run(() => moveToFolder(pickedSessions, f)).then(endSelect)}
        >
          <span className="m-row-copy"><span>{f}</span></span>
        </button>
      ))}
      <button
        type="button"
        className="m-row"
        role="menuitem"
        data-testid="move-none"
        onClick={() => void run(() => moveToFolder(pickedSessions, null)).then(endSelect)}
      >
        <span className="m-row-copy"><span>No folder</span></span>
      </button>
    </div>
  ) : null;

  if (!isOpen) return null;

  return (
    <>
      <MenuFrame
        ref={frameRef}
        bookId={resolved.id}
        menuId={resolved.menuId}
        sheetId="projects"
        bookValues={resolved.values}
        title={resolved.title}
        icon={resolved.icon}
        surface={resolved.surface}
        testId="panel-projects"
        className={resolved.width === 'wide' ? 'm-wide' : undefined}
        onClose={onClose}
        onBack={resolved.back ? () => onNavigate(resolved.back) : undefined}
      >
        <BookMenuItems
          items={items}
          resolved={resolved}
          onAction={onAction}
          onNavigate={(go, item) => onNavigate(go, item)}
          renderWidget={renderWidget}
        />
        {movePicker}
      </MenuFrame>

      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".remix3d,.json"
        hidden
        data-testid="open-project-input"
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (!onImportFile) { showStatus('Opening project files is unavailable here.'); return; }
          try { onImportFile(file); onClose(); }
          catch (err) { console.error('Could not open project file:', err); showStatus('Could not open that project file. Please try again.'); }
        }}
      />
      <input
        ref={rocketInputRef}
        type="file"
        accept=".rockets,.fea,.zip,application/zip,application/x-zip-compressed,application/octet-stream"
        hidden
        data-testid="open-rocket-input"
        onChange={async e => {
          const pickedFile = e.target.files?.[0];
          e.target.value = '';
          if (!pickedFile) return;
          let file: File | null = null;
          try { file = await rocketFromZip(pickedFile); } catch (err) { console.warn('Could not read zip:', err); }
          if (!file) { showStatus(`No PaperRockets drawing found in ${pickedFile.name}.`); return; }
          if (!onOpenRocketFile) { showStatus('Opening PaperRockets files is unavailable here.'); return; }
          try {
            const opened = await onOpenRocketFile(file);
            if (opened === false) { showStatus(`Could not open "${pickedFile.name}". Please try again.`); return; }
            onClose();
          } catch (err) {
            console.error('Could not open PaperRockets file:', err);
            showStatus(`Could not open "${pickedFile.name}". Please try again.`);
          }
        }}
      />
    </>
  );
};
