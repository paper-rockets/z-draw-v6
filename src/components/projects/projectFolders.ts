import type { SavedProjectSession } from '../../types';
import { saveProjectSession, deleteProjectSession } from '../../utils/storagePermission';

export type ProjectSort = 'changed' | 'made' | 'name';

const FOLDERS_KEY = 'zd.projectFolders';

/** Folder names the owner made (so an empty folder stays). Folders named on projects are added too. */
export function readFolderNames(sessions: SavedProjectSession[]): string[] {
  let saved: string[] = [];
  try {
    const raw = JSON.parse(localStorage.getItem(FOLDERS_KEY) || '[]');
    if (Array.isArray(raw)) saved = raw.filter((n) => typeof n === 'string' && n.trim());
  } catch (_) { /* no storage */ }
  const all = new Set(saved);
  sessions.forEach((s) => { if (s.folder) all.add(s.folder); });
  return Array.from(all).sort((a, b) => a.localeCompare(b));
}

export function writeFolderNames(names: string[]): void {
  try { localStorage.setItem(FOLDERS_KEY, JSON.stringify(names)); } catch (_) { /* no storage */ }
}

export function sortSessions(list: SavedProjectSession[], by: ProjectSort): SavedProjectSession[] {
  const out = [...list];
  if (by === 'name') out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  else if (by === 'made') out.sort((a, b) => (b.created ?? b.timestamp) - (a.created ?? a.timestamp));
  else out.sort((a, b) => b.timestamp - a.timestamp);
  return out;
}

export async function moveToFolder(sessions: SavedProjectSession[], folder: string | null): Promise<void> {
  for (const s of sessions) {
    const next: SavedProjectSession = { ...s };
    if (folder) next.folder = folder; else delete next.folder;
    await saveProjectSession(next);
  }
}

export async function renameSession(session: SavedProjectSession, name: string): Promise<void> {
  await saveProjectSession({ ...session, name, timestamp: Date.now(), projectData: { ...session.projectData, name } as typeof session.projectData });
}

export async function duplicateSessions(sessions: SavedProjectSession[]): Promise<void> {
  let n = 0;
  for (const s of sessions) {
    const now = Date.now() + n++;
    await saveProjectSession({
      ...s,
      id: `session_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: `${s.name} copy`,
      timestamp: now,
      created: now,
    });
  }
}

export async function deleteSessions(sessions: SavedProjectSession[]): Promise<void> {
  for (const s of sessions) await deleteProjectSession(s.id);
}

/** Lighten: drop the undo / redo history (the drawing stays). Returns roughly how many KB were saved. */
export async function lightenSessions(sessions: SavedProjectSession[]): Promise<number> {
  let saved = 0;
  for (const s of sessions) {
    const data: Record<string, unknown> = { ...(s.projectData as unknown as Record<string, unknown>) };
    const before = JSON.stringify(data).length;
    delete data.undoStack;
    delete data.historyUndoStack;
    delete data.historyRedoStack;
    saved += Math.max(0, before - JSON.stringify(data).length);
    await saveProjectSession({ ...s, timestamp: Date.now(), projectData: data as unknown as typeof s.projectData });
  }
  return Math.round(saved / 1024);
}

/** Saves each project as its own .remix3d file (same format as "Save project file"). */
export function exportSessions(sessions: SavedProjectSession[]): void {
  sessions.forEach((s, i) => {
    window.setTimeout(() => {
      const blob = new Blob([JSON.stringify(s.projectData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${s.name.replace(/[\/:*?"<>|]+/g, '_') || 'project'}.remix3d`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, i * 400);
  });
}
