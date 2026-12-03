import * as THREE from 'three';
import { breathe, checkAbort } from './optimizerAsync';
import { packGeometry, unpackGeometry } from './optimizerGeometry';
import { makePlan } from './optimizerPlan';
import { measureModel, measureWith } from './optimizerStats';
import { discardTextures, emptyTextureStage, stageTextures } from './optimizerTextures';
import { commit, makeGuard } from './optimizerTransaction';
import { processGeometry } from './optimizerWorkerClient';
import type { OptimiseOptions, OptimiseReport } from './optimizerTypes';
export { measureModel } from './optimizerStats';
export { DEFAULT_BUDGETS } from './optimizerTypes';
export type { OptimiseOptions, OptimiseReport, ModelStats } from './optimizerTypes';
const busy = new WeakSet<THREE.Object3D>();

export async function optimiseModel(root: THREE.Object3D, options: OptimiseOptions): Promise<OptimiseReport> {
  const start = performance.now();
  if (!root?.isObject3D) throw new Error('Choose a loaded Three.js model first.');
  if (!Number.isSafeInteger(options.triangleBudget) || options.triangleBudget < 1 ||
    !Number.isSafeInteger(options.maxTextureSize) || options.maxTextureSize < 1 || options.maxTextureSize > 8192) {
    throw new Error('Choose a positive whole triangle budget and a texture size from 1 to 8192.');
  }
  const errorLimit = options.maxError ?? 0.01, memory = options.maxWorkingBytes ?? 256 * 1024 * 1024;
  if (!Number.isFinite(errorLimit) || errorLimit <= 0 || errorLimit > 0.1 ||
    !Number.isFinite(memory) || memory < 16 * 1024 * 1024) throw new Error('The quality or memory setting is outside its safe range.');
  checkAbort(options.signal);
  let fraction = 0;
  const progress = (value: number, text: string) => {
    fraction = Math.max(fraction, Math.min(value, 1));
    try { options.onProgress?.(fraction, text); } catch { /* UI errors cannot break the transaction. */ }
  };
  const nodes: THREE.Object3D[] = [], stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (busy.has(node)) throw new Error('This model is already being lightened.');
    nodes.push(node); for (const child of node.children) stack.push(child);
  }
  nodes.forEach(n => busy.add(n));
  const replacements = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const textureStage = emptyTextureStage();
  let committed = false;
  try {
    progress(0, 'Checking the model'); await breathe(options.signal);
    const before = measureModel(root);
    if (before.triangles <= options.triangleBudget && before.maxTextureSize <= options.maxTextureSize) {
      progress(1, 'Already within the limits'); checkAbort(options.signal);
      return { before, after: { ...before }, warnings: before.unknownTextureSizes ? ['Some texture sizes could not be measured.'] : [],
        changed: false, durationMs: performance.now() - start, budgetMet: before.unknownTextureSizes === 0 };
    }
    const plan = await makePlan(root, options.triangleBudget, memory, options.signal), guard = makeGuard(plan);
    const jobs = before.triangles > options.triangleBudget ? plan.geometries.filter(j => j.safe && j.target < j.triangles) : [];
    let stagedBytes = 0, completed = 0;
    for (const job of jobs) {
      guard(); checkAbort(options.signal);
      if (stagedBytes + job.bytes > memory) {
        plan.warnings.add('Some meshes were kept because the staged result needed too much temporary memory.');
        completed++; continue;
      }
      const base = 0.08 + 0.64 * completed / jobs.length; progress(base, 'Preparing a mesh');
      const packed = await packGeometry(job.source, job.target, errorLimit, options.signal); guard();
      const output = await processGeometry(packed, options.signal, text => progress(base + 0.01, text));
      checkAbort(options.signal); guard();
      if (output.saved) {
        replacements.set(job.source, unpackGeometry(output, job.source));
        stagedBytes += output.index.byteLength + output.attributes.reduce((sum, a) => sum + a.array.byteLength, 0);
      }
      if (output.index.length / 3 > job.target) plan.warnings.add('Some detail was kept to protect shape, seams or material edges, so the triangle target may be exceeded.');
      progress(0.08 + 0.64 * ++completed / jobs.length, 'A mesh is ready'); await breathe(options.signal);
    }
    progress(0.74, 'Preparing smaller textures');
    await stageTextures(plan, options.maxTextureSize, Math.max(0, memory - stagedBytes), textureStage,
      options.signal, value => progress(0.74 + value * 0.2, 'Preparing smaller textures'));
    await breathe(options.signal); guard();
    const after = measureWith(root, replacements, textureStage.materials);
    if (after.triangles > options.triangleBudget) plan.warnings.add('The model is still over the triangle limit. Protected detail was kept.');
    if (after.maxTextureSize > options.maxTextureSize) plan.warnings.add('Some textures are still larger than the chosen limit.');
    if (after.unknownTextureSizes) plan.warnings.add('Some texture sizes could not be measured.');
    const changed = replacements.size > 0 || textureStage.materials.size > 0;
    const report: OptimiseReport = { before, after, changed, warnings: [...plan.warnings], durationMs: performance.now() - start,
      budgetMet: after.triangles <= options.triangleBudget && after.maxTextureSize <= options.maxTextureSize && after.unknownTextureSizes === 0 };
    progress(0.98, 'Applying the lighter model'); checkAbort(options.signal); guard();
    commit(plan, replacements, textureStage.materials); committed = true;
    progress(1, changed ? 'Lighter model ready' : 'The original detail was kept'); return report;
  } finally {
    if (!committed) { replacements.forEach(g => g.dispose()); discardTextures(textureStage); }
    nodes.forEach(n => busy.delete(n));
  }
}
