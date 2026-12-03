import type { ProjectSaveData } from '../types';

export class ProjectValidationError extends Error {
  constructor(detail: string) {
    super(`This file is not a valid Remix 3D project (${detail}). Your current drawing has not been changed.`);
    this.name = 'ProjectValidationError';
  }
}

const record = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const vector = (v: unknown, size: number) => Array.isArray(v) && v.length === size && v.every(finite);
const point = (v: unknown) => record(v) && finite(v.x) && finite(v.y) && finite(v.z);
const requireValid = (ok: unknown, detail: string) => { if (!ok) throw new ProjectValidationError(detail); };

/** Validate before any scene mutation. Older numeric project versions remain readable. */
export function validateProjectData(value: unknown): asserts value is ProjectSaveData {
  requireValid(record(value), 'missing project data');
  const p = value as Record<string, any>;
  requireValid(typeof p.version === 'string' && /^\d+(?:\.\d+){0,2}$/.test(p.version), 'missing project version');
  requireValid(typeof p.name === 'string' && Array.isArray(p.layers) && Array.isArray(p.strokes), 'missing drawing or layers');
  const validStroke = (stroke: any) => record(stroke) && typeof stroke.id === 'string' &&
    typeof stroke.layerId === 'string' && record(stroke.settings) && finite(stroke.settings.size) && stroke.settings.size > 0 &&
    Array.isArray(stroke.points) && stroke.points.length > 0 && stroke.points.every((pt: any) => record(pt) && point(pt.position));
  requireValid(p.layers.every((layer: any) => record(layer) && typeof layer.id === 'string' &&
    typeof layer.name === 'string' && Array.isArray(layer.strokeIds)), 'damaged layer data');
  requireValid(p.strokes.every(validStroke), 'damaged stroke data');
  for (const key of ['undoStack', 'historyUndoStack', 'historyRedoStack', 'assets', 'referenceImages']) {
    requireValid(p[key] === undefined || Array.isArray(p[key]), `damaged ${key}`);
  }
  if (p.assets) requireValid(p.assets.every((asset: any) => typeof asset === 'string'), 'damaged shared assets');
  if (p.undoStack) requireValid(p.undoStack.every((entry: any) => record(entry) && Array.isArray(entry.strokes) && entry.strokes.every(validStroke)), 'damaged undo history');
  for (const key of ['historyUndoStack', 'historyRedoStack']) {
    if (!p[key]) continue;
    for (const entry of p[key]) {
      requireValid(record(entry), 'damaged drawing history');
      if (entry.kind === 'stroke') requireValid(record(entry.action) && Array.isArray(entry.action.strokes) && entry.action.strokes.every(validStroke), 'damaged stroke history');
      if (entry.kind === 'stroke-edit') requireValid(Array.isArray(entry.before) && Array.isArray(entry.after) && entry.before.every(validStroke) && entry.after.every(validStroke), 'damaged edit history');
      if (entry.kind === 'transform') requireValid(vector(entry.inverseMatrix, 16) && vector(entry.forwardMatrix, 16), 'damaged transform history');
    }
  }
  for (const key of ['primitives', 'sheets']) {
    requireValid(p[key] === undefined || Array.isArray(p[key]), `damaged ${key}`);
    if (!p[key]) continue;
    for (const item of p[key]) {
      requireValid(record(item) && vector(item.position, 3) && vector(item.quaternion, 4) && vector(item.scale, 3), `damaged ${key} placement`);
      if (key === 'sheets') requireValid(finite(item.width) && item.width > 0 && finite(item.height) && item.height > 0, 'damaged sheet size');
      else requireValid(typeof item.kind === 'string', 'damaged shape');
    }
  }
  requireValid(p.models === undefined || Array.isArray(p.models), 'damaged models');
  for (const item of p.models || []) {
    requireValid(record(item) && (item.via === 'buffer' || item.via === 'files') && typeof item.name === 'string' &&
      Array.isArray(item.files) && item.files.length > 0 &&
      item.files.every((f: any) => record(f) && typeof f.fileName === 'string' && typeof f.data === 'string'), 'damaged model file');
    requireValid(vector(item.position, 3) && vector(item.quaternion, 4) && vector(item.scale, 3), 'damaged model placement');
  }
  if (p.drawingPlaneTransform !== undefined) {
    const transform = p.drawingPlaneTransform;
    requireValid(record(transform) && vector(transform.position, 3) && vector(transform.quaternion, 4) && vector(transform.scale, 3), 'damaged sheet placement');
  }
  if (p.board !== undefined) {
    const board = p.board;
    requireValid(record(board) && Array.isArray(board.cards) && record(board.viewport) &&
      finite(board.viewport.panX) && finite(board.viewport.panY) && finite(board.viewport.scale) && board.viewport.scale > 0, 'damaged board');
    requireValid(board.cards.every((card: any) => record(card) && typeof card.id === 'string' &&
      ['sketch', 'picture', 'note', 'colours'].includes(card.type) && finite(card.x) && finite(card.y) &&
      finite(card.width) && card.width > 0 && finite(card.height) && card.height > 0 &&
      (card.type !== 'note' || typeof card.text === 'string') &&
      (card.type !== 'picture' || typeof card.dataUrl === 'string') &&
      (card.type !== 'colours' || (Array.isArray(card.colors) && card.colors.every((c: any) => typeof c === 'string')))), 'damaged board cards');
  }
}