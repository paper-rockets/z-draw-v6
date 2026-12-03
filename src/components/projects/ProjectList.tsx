import React, { useMemo, useState } from 'react';
import { Folder, FolderArchive, ChevronDown, ChevronRight, Check } from 'lucide-react';
import { Trash2 } from '../../icons/approvedIcons';
import type { SavedProjectSession } from '../../types';
import { haptics } from '../../utils/haptics';
import {
  type ProjectSort, readFolderNames, writeFolderNames, sortSessions, moveToFolder, renameSession,
  duplicateSessions, deleteSessions, lightenSessions, exportSessions,
} from './projectFolders';
import './projectList.css';

interface Props {
  sessions: SavedProjectSession[];
  onOpen: (session: SavedProjectSession) => void;
  onChanged: () => Promise<void>;
  onMessage: (text: string) => void;
}

const SORT_KEY = 'zd.projectSort';

/** Home list: folders, sort, and select several projects. */
export const ProjectList: React.FC<Props> = ({ sessions, onOpen, onChanged, onMessage }) => {
  const [sort, setSort] = useState<ProjectSort>(() => {
    try { const v = localStorage.getItem(SORT_KEY); if (v === 'made' || v === 'name') return v; } catch (_) { /* no storage */ }
    return 'changed';
  });
  const [extraFolders, setExtraFolders] = useState<string[]>(() => readFolderNames([]));
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const [overFolder, setOverFolder] = useState<string | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);

  const folders = useMemo(() => {
    const all = new Set<string>(extraFolders);
    readFolderNames(sessions).forEach((n) => all.add(n));
    return Array.from(all).sort((a, b) => a.localeCompare(b));
  }, [extraFolders, sessions]);
  const sorted = useMemo(() => sortSessions(sessions, sort), [sessions, sort]);
  const pickedSessions = sessions.filter((s) => picked.has(s.id));

  const run = async (job: () => Promise<void>, message?: string) => {
    try { await job(); await onChanged(); if (message) onMessage(message); haptics.trigger('light'); }
    catch (err) { console.error(err); onMessage('That did not work. Please try again.'); }
  };

  const changeSort = (value: ProjectSort) => {
    setSort(value);
    try { localStorage.setItem(SORT_KEY, value); } catch (_) { /* no storage */ }
  };
  const toggle = (id: string) => setPicked((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const endSelect = () => { setSelecting(false); setPicked(new Set()); setMoveOpen(false); };

  const newFolder = () => {
    const name = (window.prompt('Folder name') || '').trim();
    if (!name) return;
    if (folders.includes(name)) { onMessage('A folder with that name is already there.'); return; }
    const next = [...extraFolders, name];
    setExtraFolders(next); writeFolderNames(next);
  };
  const renameFolder = (name: string) => {
    const next = (window.prompt('New folder name', name) || '').trim();
    if (!next || next === name) return;
    if (folders.includes(next)) { onMessage('A folder with that name is already there.'); return; }
    const names = [...extraFolders.filter((n) => n !== name), next];
    setExtraFolders(names); writeFolderNames(names);
    void run(() => moveToFolder(sessions.filter((s) => s.folder === name), next));
  };
  const deleteFolder = (name: string) => {
    if (!window.confirm(`Delete the folder "${name}"? The projects in it are kept.`)) return;
    const names = extraFolders.filter((n) => n !== name);
    setExtraFolders(names); writeFolderNames(names);
    void run(() => moveToFolder(sessions.filter((s) => s.folder === name), null));
  };

  const dropOn = (folder: string | null) => {
    const s = sessions.find((x) => x.id === dragId);
    setDragId(null); setOverFolder(null);
    if (s && (s.folder || null) !== folder) void run(() => moveToFolder([s], folder));
  };

  const row = (s: SavedProjectSession) => (
    <div
      className="zd-dialog-project zd-pl-row"
      key={s.id}
      data-testid="project-row"
      draggable={!selecting}
      onDragStart={() => setDragId(s.id)}
      onDragEnd={() => { setDragId(null); setOverFolder(null); }}
    >
      {selecting && (
        <button type="button" className="zd-pl-check" role="checkbox" aria-checked={picked.has(s.id)} aria-label={`Select ${s.name}`}
          data-testid="project-check" onClick={() => toggle(s.id)}>
          {picked.has(s.id) && <Check size={16} />}
        </button>
      )}
      <button className="zd-dialog-row" onClick={() => (selecting ? toggle(s.id) : onOpen(s))}>
        {s.thumbnail ? <img src={s.thumbnail} alt="" /> : <FolderArchive size={24} aria-hidden="true" />}
        <span className="zd-dialog-row-copy">
          <span>{s.name}</span>
          <small>{new Date(s.timestamp).toLocaleDateString()}</small>
        </span>
      </button>
      {!selecting && (
        <button className="zd-dialog-icon" aria-label={'Delete ' + s.name}
          onClick={() => { if (window.confirm('Delete this saved project?')) void run(() => deleteSessions([s])); }}>
          <Trash2 size={18} />
        </button>
      )}
    </div>
  );

  const loose = sorted.filter((s) => !s.folder || !folders.includes(s.folder));

  return (
    <div className="zd-pl" data-testid="project-list">
      <div className="zd-pl-bar">
        <label className="zd-pl-sort">
          <span>Sort</span>
          <select value={sort} onChange={(e) => changeSort(e.target.value as ProjectSort)} data-testid="project-sort" aria-label="Sort projects">
            <option value="changed">Last changed</option>
            <option value="made">Last made</option>
            <option value="name">Name</option>
          </select>
        </label>
        <button type="button" className="zd-pl-btn" onClick={newFolder} data-testid="project-new-folder">New folder</button>
        <button type="button" className="zd-pl-btn" aria-pressed={selecting} onClick={() => (selecting ? endSelect() : setSelecting(true))} data-testid="project-select">
          {selecting ? 'Done' : 'Select'}
        </button>
      </div>

      {selecting && (
        <div className="zd-pl-actions" data-testid="project-actions">
          <span className="zd-pl-count">{picked.size} picked</span>
          <button type="button" className="zd-pl-btn" disabled={picked.size !== 1} data-testid="act-rename"
            onClick={() => { const s = pickedSessions[0]; const n = (window.prompt('New name', s.name) || '').trim(); if (n) void run(() => renameSession(s, n)); }}>Rename</button>
          <button type="button" className="zd-pl-btn" disabled={!picked.size} data-testid="act-duplicate"
            onClick={() => void run(() => duplicateSessions(pickedSessions), `Made ${picked.size} cop${picked.size === 1 ? 'y' : 'ies'}.`).then(endSelect)}>Duplicate</button>
          <button type="button" className="zd-pl-btn" disabled={!picked.size} data-testid="act-export"
            onClick={() => { exportSessions(pickedSessions); onMessage(`Saving ${picked.size} file${picked.size === 1 ? '' : 's'}.`); }}>Export</button>
          <button type="button" className="zd-pl-btn" disabled={!picked.size} data-testid="act-lighten"
            onClick={() => { if (!window.confirm('Make smaller: this removes the undo history of the picked projects. The drawings stay. Go on?')) return; let kb = 0; void run(async () => { kb = await lightenSessions(pickedSessions); }).then(() => { onMessage(`Smaller: removed undo history, about ${kb} KB saved.`); endSelect(); }); }}>Make smaller</button>
          <button type="button" className="zd-pl-btn" disabled={!picked.size} aria-expanded={moveOpen} data-testid="act-move"
            onClick={() => setMoveOpen((v) => !v)}>Move to</button>
          <button type="button" className="zd-pl-btn zd-pl-danger" disabled={!picked.size} data-testid="act-delete"
            onClick={() => { if (window.confirm(`Delete ${picked.size} saved project${picked.size === 1 ? '' : 's'}?`)) void run(() => deleteSessions(pickedSessions)).then(endSelect); }}>Delete</button>
          {moveOpen && (
            <div className="zd-pl-move" role="menu">
              {folders.map((f) => (
                <button type="button" key={f} className="zd-pl-btn" role="menuitem" data-testid="move-folder"
                  onClick={() => void run(() => moveToFolder(pickedSessions, f)).then(endSelect)}>{f}</button>
              ))}
              <button type="button" className="zd-pl-btn" role="menuitem" data-testid="move-none"
                onClick={() => void run(() => moveToFolder(pickedSessions, null)).then(endSelect)}>No folder</button>
            </div>
          )}
        </div>
      )}

      {folders.map((f) => {
        const inside = sorted.filter((s) => s.folder === f);
        const isClosed = Boolean(closed[f]);
        return (
          <div key={f} className="zd-pl-folder" data-over={overFolder === f ? 'true' : undefined} data-testid="project-folder">
            <div className="zd-pl-folder-head"
              onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverFolder(f); } }}
              onDragLeave={() => setOverFolder(null)}
              onDrop={(e) => { e.preventDefault(); dropOn(f); }}>
              <button type="button" className="zd-pl-folder-name" aria-expanded={!isClosed}
                onClick={() => setClosed((c) => ({ ...c, [f]: !c[f] }))}>
                {isClosed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                <Folder size={18} aria-hidden="true" />
                <span>{f}</span><small>{inside.length}</small>
              </button>
              <button type="button" className="zd-pl-btn" data-testid="folder-rename" onClick={() => renameFolder(f)}>Rename</button>
              <button type="button" className="zd-pl-btn" data-testid="folder-delete" onClick={() => deleteFolder(f)}>Delete</button>
            </div>
            {!isClosed && (inside.length ? inside.map(row) : <p className="zd-dialog-note">Empty. Drag a project here, or use Select, then Move to.</p>)}
          </div>
        );
      })}

      {folders.length > 0 && (
        <div className="zd-pl-folder-head zd-pl-none" data-over={overFolder === '' ? 'true' : undefined}
          onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverFolder(''); } }}
          onDragLeave={() => setOverFolder(null)}
          onDrop={(e) => { e.preventDefault(); dropOn(null); }}>
          <span>Not in a folder</span><small>{loose.length}</small>
        </div>
      )}
      {loose.map(row)}
    </div>
  );
};
