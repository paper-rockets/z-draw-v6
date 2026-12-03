import * as THREE from 'three';
import { abortable, breathe, checkAbort } from './optimizerAsync';
import { packGeometry } from './optimizerGeometry';
import { geometryBytes, materialsOf, textureSize, textureSlots } from './optimizerStats';
import type { EncodeInput, PropertyValue, ResourceDescription } from './optimizerEncodeTypes';
declare const __OPTIMIZER_EXPORT_SOURCE__: string | undefined;

const supported = new Set(['MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshBasicMaterial']);
function describe(m: THREE.Material, textures: Map<THREE.Texture, number>): ResourceDescription {
  if (!supported.has(m.type) || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) {
    throw new Error('GLB saving supports standard, physical and basic materials. Keep the original file for other material types.');
  }
  if (m.clippingPlanes?.length) throw new Error('GLB saving cannot preserve clipped materials. Keep the original file.');
  const data: ResourceDescription = { type: m.type, values: {}, colors: {}, vectors: {}, maps: {} };
  for (const [key, value] of Object.entries(m)) {
    if (['uuid', 'id', 'version', 'type'].includes(key)) continue;
    if (typeof value === 'boolean' || typeof value === 'string' || typeof value === 'number') data.values[key] = value;
    else if ((value as THREE.Color | undefined)?.isColor) data.colors[key] = (value as THREE.Color).toArray();
    else if ((value as THREE.Vector2 | undefined)?.isVector2) data.vectors[key] = (value as THREE.Vector2).toArray();
    else if (Array.isArray(value) && value.every(v => typeof v === 'number')) data.values[key] = value.slice();
  }
  for (const [key, texture] of textureSlots(m)) {
    if (!textures.has(texture)) textures.set(texture, textures.size);
    data.maps[key] = textures.get(texture)!;
  }
  return data;
}
/** Off-thread GLB writing for STATIC, ordinary PBR models. Refuses lossy unsupported cases. */
export async function encodeOptimisedGLB(root: THREE.Object3D, options: {
  signal?: AbortSignal; maxWorkingBytes?: number;
} = {}): Promise<ArrayBuffer> {
  checkAbort(options.signal);
  if (typeof createImageBitmap !== 'function') throw new Error('Background GLB saving needs ImageBitmap support.');
  const data: EncodeInput = { nodes: [], geometries: [], materials: [], textures: [] };
  const geoIds = new Map<THREE.BufferGeometry, number>(), matIds = new Map<THREE.Material, number>();
  const texIds = new Map<THREE.Texture, number>();
  const stack: Array<[THREE.Object3D, number]> = [[root, -1]];
  const geometries: THREE.BufferGeometry[] = [];
  let estimate = 16 * 1024 * 1024;
  const memory = options.maxWorkingBytes ?? 256 * 1024 * 1024;
  try {
    while (stack.length) {
      const [node, parent] = stack.pop()!, mesh = node as THREE.Mesh;
      if (!node.visible) throw new Error('GLB saving cannot preserve hidden parts. Keep the original file for this model.');
      if (node.animations.length || (mesh.geometry && (mesh.type !== 'Mesh' ||
        Object.keys(mesh.geometry.morphAttributes).length))) {
        throw new Error('Background GLB saving keeps no animation, skinning, instances, lines or changing shapes. Keep the original file for this model.');
      }
      if (!mesh.isMesh && !['Group', 'Object3D', 'Scene'].includes(node.type)) {
        throw new Error('This model contains a special object that the GLB saving helper cannot preserve.');
      }
      if (mesh.geometry && !geoIds.has(mesh.geometry)) {
        geoIds.set(mesh.geometry, geoIds.size); geometries.push(mesh.geometry);
        estimate += geometryBytes(mesh.geometry) * 5;
      }
      const mids: number[] = [];
      for (const m of materialsOf(node)) {
        if (!matIds.has(m)) { matIds.set(m, matIds.size); data.materials.push(describe(m, texIds)); }
        mids.push(matIds.get(m)!);
      }
      const matrix = node.matrixAutoUpdate ? new THREE.Matrix4().compose(node.position, node.quaternion, node.scale) : node.matrix;
      const id = data.nodes.length;
      data.nodes.push({ parent, mesh: !!mesh.isMesh, name: node.name, matrix: matrix.toArray(),
        visible: node.visible, geometry: geoIds.get(mesh.geometry) ?? -1, materials: mids,
        arrayMaterial: Array.isArray(mesh.material) });
      for (let i = node.children.length - 1; i >= 0; i--) stack.push([node.children[i], id]);
      if (id % 128 === 0) await breathe(options.signal);
    }
    for (const t of texIds.keys()) { const [w, h] = textureSize(t); estimate += w * h * 16; }
    if (estimate > memory) throw new Error('Saving this GLB needs too much temporary memory. Keep the original file or save it on a computer.');
    for (const g of geometries) {
      const count = g.index?.count ?? g.getAttribute('position')?.count ?? 0;
      if (g.drawRange.start !== 0 || (Number.isFinite(g.drawRange.count) && g.drawRange.count !== count)) {
        throw new Error('The GLB saving helper cannot preserve a partial draw range.');
      }
      data.geometries.push(await packGeometry(g, Math.floor(count / 3), 0.01, options.signal));
    }
    for (const t of texIds.keys()) {
      if ((t.constructor !== THREE.Texture && t.constructor !== THREE.CanvasTexture) ||
        t.type !== THREE.UnsignedByteType || t.format !== THREE.RGBAFormat ||
        t.isRenderTargetTexture || t.mipmaps.length || t.mapping !== THREE.UVMapping) {
        throw new Error('The GLB saving helper cannot preserve a compressed or special texture. Keep the original file.');
      }
      const image = await abortable(createImageBitmap(t.image as ImageBitmapSource,
        { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), options.signal, b => b.close());
      const values: Record<string, PropertyValue> = {};
      for (const key of ['name', 'mapping', 'channel', 'wrapS', 'wrapT', 'magFilter', 'minFilter',
        'anisotropy', 'format', 'type', 'colorSpace', 'rotation', 'matrixAutoUpdate', 'generateMipmaps',
        'premultiplyAlpha', 'flipY', 'unpackAlignment']) {
        values[key] = (t as unknown as Record<string, PropertyValue>)[key];
      }
      if (typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap) values.flipY = false;
      data.textures.push({ image, values, offset: t.offset.toArray(), repeat: t.repeat.toArray(),
        center: t.center.toArray(), matrix: t.matrix.toArray() });
    }
    checkAbort(options.signal);
    return await runExport(data, options.signal);
  } finally { data.textures.forEach(t => t.image.close()); }
}
function runExport(data: EncodeInput, signal?: AbortSignal): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    let worker: Worker, url: string | undefined;
    try {
      if (typeof __OPTIMIZER_EXPORT_SOURCE__ === 'string') {
        url = URL.createObjectURL(new Blob([__OPTIMIZER_EXPORT_SOURCE__], { type: 'text/javascript' }));
        worker = new Worker(url, { type: 'module' });
      } else worker = new Worker(new URL('./optimizerExport.worker.ts', import.meta.url), { type: 'module' });
    } catch { if (url) URL.revokeObjectURL(url); reject(new Error('The GLB saving worker could not start.')); return; }
    const cleanup = () => { clearTimeout(timeout); worker.terminate(); signal?.removeEventListener('abort', abort); if (url) URL.revokeObjectURL(url); };
    const fail = (e: Error) => { cleanup(); reject(e); };
    const abort = () => fail(new DOMException('GLB saving was cancelled.', 'AbortError'));
    const timeout = setTimeout(() => fail(new Error('GLB saving took too long.')), 180_000);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onerror = e => { e.preventDefault(); fail(new Error('The GLB saving worker stopped.')); };
    worker.onmessageerror = () => fail(new Error('The GLB saving worker returned unreadable data.'));
    worker.onmessage = (e: MessageEvent<{ glb?: ArrayBuffer; error?: string }>) => {
      if (!e.data.glb) fail(new Error(e.data.error || 'GLB saving failed.'));
      else { cleanup(); resolve(e.data.glb); }
    };
    const transfer: Transferable[] = data.textures.map(t => t.image);
    for (const g of data.geometries) {
      for (const a of g.attributes) transfer.push(a.array.buffer as ArrayBuffer);
      if (g.index) transfer.push(g.index.buffer as ArrayBuffer);
    }
    try { worker.postMessage(data, [...new Set(transfer)]); } catch (e) { fail(e as Error); }
  });
}
