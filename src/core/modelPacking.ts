/**
 * Imported 3D models travel inside the drawing file.
 *
 * When a model is loaded from the person's own file, the file bytes are kept
 * next to the live 3D object (never on the object itself, so a model export
 * does not carry them). Every save writes them into the project as text, and
 * opening the project loads the model from there, so another device that never
 * saw the model still gets it.
 */

import * as THREE from 'three';
import type { PackedModel } from '../types';

interface ModelSource {
  /** 'buffer' = loaded with loadGLTF(bytes, name); 'files' = loaded with loadUniversalFiles(files, name). */
  via: 'buffer' | 'files';
  name: string;
  files: Array<{ fileName: string; bytes: ArrayBuffer; text?: string }>;
}

const sources = new WeakMap<THREE.Object3D, ModelSource>();

export function setModelSource(obj: THREE.Object3D, source: ModelSource): void {
  sources.set(obj, source);
}

export function hasModelSource(obj: THREE.Object3D): boolean {
  return sources.has(obj);
}

// Turned into text once per model and kept, so repeated autosaves do not redo it.
function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    out += String.fromCharCode.apply(null, view.subarray(i, i + chunk) as unknown as number[]);
  }
  return btoa(out);
}

export function fromBase64(text: string): ArrayBuffer {
  const raw = atob(text);
  const view = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i);
  return view.buffer;
}

/** Every model in the scene that came from a file, ready to save. */
export function packModels(objects: THREE.Object3D[]): PackedModel[] {
  const out: PackedModel[] = [];
  for (const obj of objects) {
    const source = sources.get(obj);
    if (!source) continue;
    out.push({
      via: source.via,
      name: source.name,
      files: source.files.map((f) => {
        if (f.text === undefined) f.text = toBase64(f.bytes);
        return { fileName: f.fileName, data: f.text };
      }),
      position: obj.position.toArray() as [number, number, number],
      quaternion: obj.quaternion.toArray() as [number, number, number, number],
      scale: obj.scale.toArray() as [number, number, number],
      visible: obj.visible,
    });
  }
  return out;
}

/** Turns a saved model back into what the loaders take. The text is kept, so saving again is free. */
export function unpackModelSource(packed: PackedModel): ModelSource {
  return {
    via: packed.via,
    name: packed.name,
    files: packed.files.map((f) => ({ fileName: f.fileName, bytes: fromBase64(f.data), text: f.data })),
  };
}
