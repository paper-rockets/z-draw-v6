// src/utils/storagePermission.ts
import { ProjectSaveData, SavedProjectSession } from '../types';

export interface StorageEstimateInfo {
  usageBytes: number;
  quotaBytes: number;
  percentUsed: number;
  formattedUsage: string;
  formattedQuota: string;
}

export interface AutoSaveMetaInfo {
  exists: boolean;
  timestamp?: number;
  strokeCount?: number;
  layerCount?: number;
  modelName?: string;
  formattedDate?: string;
}

/**
 * Checks if the browser supports the Persistent Storage API
 */
export function isPersistenceSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'storage' in navigator &&
    typeof navigator.storage.persist === 'function' &&
    typeof navigator.storage.persisted === 'function'
  );
}

/**
 * Check if the current origin has already been granted persistent storage
 */
export async function checkStoragePersistence(): Promise<boolean> {
  if (!isPersistenceSupported()) return false;
  try {
    return await navigator.storage.persisted();
  } catch (err) {
    console.warn('[Storage] Query persistence status failed:', err);
    return false;
  }
}

/**
 * Request persistent storage permission from the browser.
 * When granted, browser eviction heuristics will never purge this origin's
 * IndexedDB and Cache storage during low-disk scenarios.
 */
export async function requestStoragePersistence(): Promise<boolean> {
  if (!isPersistenceSupported()) return false;
  try {
    const isGranted = await navigator.storage.persist();
    console.info(`[Storage] Storage persistence requested: ${isGranted ? 'GRANTED' : 'DENIED/UNSUPPORTED'}`);
    return isGranted;
  } catch (err) {
    console.warn('[Storage] Request persistence failed:', err);
    return false;
  }
}

/**
 * Format bytes into human-readable representation (KB, MB, GB)
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/**
 * Query origin storage quota and actual disk usage
 */
export async function getStorageEstimate(): Promise<StorageEstimateInfo> {
  let usageBytes = 0;
  let quotaBytes = 500 * 1024 * 1024; // 500MB default fallback

  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') usageBytes = est.usage;
      if (typeof est.quota === 'number') quotaBytes = est.quota;
    } catch (err) {
      console.warn('[Storage] Storage estimate error:', err);
    }
  }

  const percentUsed = quotaBytes > 0 ? Math.min(100, Math.round((usageBytes / quotaBytes) * 100)) : 0;

  return {
    usageBytes,
    quotaBytes,
    percentUsed,
    formattedUsage: formatBytes(usageBytes),
    formattedQuota: formatBytes(quotaBytes),
  };
}

/* ──────────────────────────────────────────────────────────────────────────
   INDEXED-DB AUTOSAVE REPOSITORY (BULLETPROOF RECOVERY)
   ────────────────────────────────────────────────────────────────────────── */

const DB_NAME = 'Remix3DAutosaveDB';
const DB_VERSION = 2;
const STORE_NAME = 'project_autosave';
const SESSIONS_STORE_NAME = 'saved_sessions';
const AUTOSAVE_RECORD_KEY = 'latest_session';

interface AutoSaveRecord {
  id: string;
  projectData: ProjectSaveData;
  timestamp: number;
  strokeCount: number;
  layerCount: number;
  modelName: string;
}

let dbInstancePromise: Promise<IDBDatabase> | null = null;

function getAutosaveDB(): Promise<IDBDatabase> {
  if (dbInstancePromise) return dbInstancePromise;

  const opening: Promise<IDBDatabase> = new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB is not supported in this environment.'));
    }

    const req = window.indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SESSIONS_STORE_NAME)) {
        db.createObjectStore(SESSIONS_STORE_NAME, { keyPath: 'id' });
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      // Android can close the connection while the app sits in the background; the next save
      // then opens a fresh one instead of failing forever on a dead handle.
      const forget = () => {
        if (dbInstancePromise === opening) dbInstancePromise = null;
      };
      db.onclose = forget;
      db.onversionchange = () => {
        forget();
        try { db.close(); } catch (_) {}
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('Failed to open Autosave IndexedDB'));
    req.onblocked = () => reject(new Error('Autosave IndexedDB is blocked by another tab'));
  });
  dbInstancePromise = opening;
  // A failed open is not cached, so a later save can try again.
  opening.catch(() => {
    if (dbInstancePromise === opening) dbInstancePromise = null;
  });
  return opening;
}

/** Runs one IndexedDB job; if the cached connection has died, reopens once and retries. */
async function withAutosaveDB<T>(job: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await getAutosaveDB();
  try {
    return await job(db);
  } catch (err: any) {
    if (err?.name !== 'InvalidStateError') throw err;
    dbInstancePromise = null;
    return job(await getAutosaveDB());
  }
}

/**
 * Safely sanitizes complex 3D project data to guarantee IndexedDB structuredClone compatibility.
 * Strips any runtime Three.js Object3D, Mesh, Material, Texture, or DOM instances that could
 * trigger a DataCloneError / Storage Serialization Exception.
 */
function sanitizeForStorage<T>(data: T): T {
  try {
    return JSON.parse(
      JSON.stringify(data, (_key, value) => {
        if (value && typeof value === 'object') {
          if (
            value.isObject3D ||
            value.isMesh ||
            value.isTexture ||
            value.isBufferGeometry ||
            value.isMaterial ||
            (typeof EventTarget !== 'undefined' && value instanceof EventTarget) ||
            (typeof HTMLElement !== 'undefined' && value instanceof HTMLElement)
          ) {
            return undefined;
          }
        }
        return value;
      })
    );
  } catch {
    return data;
  }
}

const PREVIOUS_RECORD_KEY = 'previous_session';
const RECOVERY_KEY_PREFIX = 'recovery_';
const MAX_RECOVERY_COPIES = 3;
// Stroke count of the last save this session. Lets a normal save be a single write; the old copy
// is only read back when the new save is much smaller (or nothing is known yet).
let lastSavedStrokeCount: number | null = null;

/**
 * Commits the entire 3D project state (strokes, layers, camera, scene) to IndexedDB.
 * Resolves only once the write is on disk (transaction complete), not when it is merely queued.
 * When a save would drop most of the drawing (e.g. after a bad restore), the old copy is kept
 * as 'previous_session' in the same transaction so it can still be recovered.
 */
export async function saveAutoSaveProject(projectData: ProjectSaveData): Promise<void> {
  try {
    const safeData = sanitizeForStorage(projectData);
    const record: AutoSaveRecord = {
      id: AUTOSAVE_RECORD_KEY,
      projectData: safeData,
      timestamp: Date.now(),
      strokeCount: Array.isArray(safeData.strokes) ? safeData.strokes.length : 0,
      layerCount: Array.isArray(safeData.layers) ? safeData.layers.length : 0,
      modelName: safeData.activeModelName || 'Canvas',
    };

    await withAutosaveDB((db) => new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_NAME], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction error'));
      const store = tx.objectStore(STORE_NAME);
      const mightShrink = lastSavedStrokeCount === null || record.strokeCount < lastSavedStrokeCount * 0.5;
      if (!mightShrink) {
        store.put(record);
        return;
      }
      const prevReq = store.get(AUTOSAVE_RECORD_KEY);
      prevReq.onsuccess = () => {
        const prev = prevReq.result as AutoSaveRecord | undefined;
        if (prev && prev.strokeCount >= 5 && record.strokeCount < prev.strokeCount * 0.5) {
          store.put({ ...prev, id: PREVIOUS_RECORD_KEY });
        }
        store.put(record);
      };
    }));
    lastSavedStrokeCount = record.strokeCount;
  } catch (err) {
    console.warn('[Storage] Failed to commit autosave to IndexedDB:', err);
    throw err;
  }
}

/**
 * Keeps a copy of the current autosave under a recovery key. Called when the saved drawing
 * could not be opened, so the next autosave cannot overwrite the only copy of the user's work.
 */
export async function quarantineAutoSaveProject(): Promise<string | null> {
  try {
    return await withAutosaveDB((db) => new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction([STORE_NAME], 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const key = RECOVERY_KEY_PREFIX + Date.now();
      let kept: string | null = null;
      tx.oncomplete = () => resolve(kept);
      tx.onabort = () => reject(tx.error);
      const req = store.get(AUTOSAVE_RECORD_KEY);
      req.onsuccess = () => {
        const rec = req.result as AutoSaveRecord | undefined;
        if (rec) {
          store.put({ ...rec, id: key });
          kept = key;
        }
        // Keep the newest few recovery copies only.
        const keysReq = store.getAllKeys();
        keysReq.onsuccess = () => {
          const old = (keysReq.result as string[])
            .filter((k) => typeof k === 'string' && k.startsWith(RECOVERY_KEY_PREFIX) && k !== key)
            .sort()
            .reverse()
            .slice(MAX_RECOVERY_COPIES - 1);
          old.forEach((k) => store.delete(k));
        };
      };
    }));
  } catch (err) {
    console.warn('[Storage] Could not keep a recovery copy of the autosave:', err);
    return null;
  }
}

export interface RecoveryCopyInfo {
  key: string;
  timestamp: number;
  strokeCount: number;
  label: string;
}

/**
 * Earlier copies kept by the safety net: the copy saved before a big drop in lines
 * ('previous_session') and copies kept when a saved drawing could not be opened.
 */
export async function listRecoveryCopies(): Promise<RecoveryCopyInfo[]> {
  try {
    return await withAutosaveDB((db) => new Promise<RecoveryCopyInfo[]>((resolve, reject) => {
      const tx = db.transaction([STORE_NAME], 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as AutoSaveRecord[]) || [];
        resolve(
          rows
            .filter((r) => r && (r.id === PREVIOUS_RECORD_KEY || r.id.startsWith(RECOVERY_KEY_PREFIX)))
            .map((r) => ({
              key: r.id,
              timestamp: r.timestamp,
              strokeCount: r.strokeCount,
              label: new Date(r.timestamp).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
            }))
            .sort((a, b) => b.timestamp - a.timestamp)
        );
      };
      req.onerror = () => reject(req.error);
    }));
  } catch (_) {
    return [];
  }
}

/**
 * Loads the latest autosaved project from IndexedDB
 */
export async function loadAutoSaveProject(key: string = AUTOSAVE_RECORD_KEY): Promise<ProjectSaveData | null> {
  try {
    return await withAutosaveDB((db) => new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_NAME], 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);

      req.onsuccess = () => {
        const record = req.result as AutoSaveRecord | undefined;
        resolve(record ? record.projectData : null);
      };
      req.onerror = () => reject(req.error);
    }));
  } catch (err) {
    console.warn('[Storage] Failed to read autosave from IndexedDB:', err);
    return null;
  }
}

/**
 * Checks if a valid autosave session exists in IndexedDB
 */
export async function hasAutoSaveProject(): Promise<AutoSaveMetaInfo> {
  try {
    const db = await getAutosaveDB();
    return new Promise((resolve) => {
      const tx = db.transaction([STORE_NAME], 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(AUTOSAVE_RECORD_KEY);

      req.onsuccess = () => {
        const record = req.result as AutoSaveRecord | undefined;
        if (record && record.projectData) {
          resolve({
            exists: true,
            timestamp: record.timestamp,
            strokeCount: record.strokeCount,
            layerCount: record.layerCount,
            modelName: record.modelName,
            formattedDate: new Date(record.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          });
        } else {
          resolve({ exists: false });
        }
      };
      req.onerror = () => resolve({ exists: false });
    });
  } catch {
    return { exists: false };
  }
}

/**
 * Clears the autosaved project from IndexedDB
 */
export async function clearAutoSaveProject(): Promise<void> {
  try {
    const db = await getAutosaveDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_NAME], 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(AUTOSAVE_RECORD_KEY);

      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('[Storage] Clear autosave failed:', err);
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   USER PROJECT SESSIONS REPOSITORY (NAMED SESSIONS)
   ────────────────────────────────────────────────────────────────────────── */

/**
 * Saves a named project session into IndexedDB
 */
export async function saveProjectSession(session: SavedProjectSession): Promise<void> {
  try {
    const db = await getAutosaveDB();
    const safeSession: SavedProjectSession = {
      ...session,
      projectData: sanitizeForStorage(session.projectData),
    };
    return new Promise((resolve, reject) => {
      const tx = db.transaction([SESSIONS_STORE_NAME], 'readwrite');
      // Save-then-replace must wait for the commit, not merely the queued write.
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction error'));
      const store = tx.objectStore(SESSIONS_STORE_NAME);
      const req = store.put(safeSession);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.error('[Storage] Failed to save project session:', err);
    throw err;
  }
}

/**
 * Loads all saved project sessions sorted by most recent
 */
export async function getAllProjectSessions(): Promise<SavedProjectSession[]> {
  try {
    const db = await getAutosaveDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([SESSIONS_STORE_NAME], 'readonly');
      const store = tx.objectStore(SESSIONS_STORE_NAME);
      const req = store.getAll();

      req.onsuccess = () => {
        const sessions = (req.result as SavedProjectSession[]) || [];
        sessions.sort((a, b) => b.timestamp - a.timestamp);
        resolve(sessions);
      };
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('[Storage] Failed to get project sessions:', err);
    return [];
  }
}

/**
 * Loads a single project session by ID
 */
export async function loadProjectSession(id: string): Promise<SavedProjectSession | null> {
  try {
    const db = await getAutosaveDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([SESSIONS_STORE_NAME], 'readonly');
      const store = tx.objectStore(SESSIONS_STORE_NAME);
      const req = store.get(id);

      req.onsuccess = () => {
        resolve((req.result as SavedProjectSession) || null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('[Storage] Failed to load project session:', err);
    return null;
  }
}

/**
 * Deletes a project session by ID
 */
export async function deleteProjectSession(id: string): Promise<void> {
  try {
    const db = await getAutosaveDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([SESSIONS_STORE_NAME], 'readwrite');
      const store = tx.objectStore(SESSIONS_STORE_NAME);
      const req = store.delete(id);

      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('[Storage] Failed to delete project session:', err);
  }
}

