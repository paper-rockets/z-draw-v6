import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { EncodeInput } from './optimizerEncodeTypes';
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<EncodeInput>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};
scope.onmessage = event => {
  const data = event.data;
  void (async () => {
    if (typeof OffscreenCanvas === 'undefined') throw new Error('Background GLB saving needs OffscreenCanvas support.');
    const textures = data.textures.map(t => {
      const texture = new THREE.Texture(t.image);
      Object.assign(texture, t.values);
      texture.offset.fromArray(t.offset); texture.repeat.fromArray(t.repeat);
      texture.center.fromArray(t.center); texture.matrix.fromArray(t.matrix);
      return texture;
    });
    const materials = data.materials.map(m => {
      const mat = m.type === 'MeshPhysicalMaterial' ? new THREE.MeshPhysicalMaterial() :
        m.type === 'MeshBasicMaterial' ? new THREE.MeshBasicMaterial() : new THREE.MeshStandardMaterial();
      Object.assign(mat, m.values);
      const record = mat as unknown as Record<string, unknown>;
      for (const [key, value] of Object.entries(m.colors)) (record[key] as THREE.Color).fromArray(value);
      for (const [key, value] of Object.entries(m.vectors)) (record[key] as THREE.Vector2).fromArray(value);
      for (const [key, index] of Object.entries(m.maps)) record[key] = textures[index];
      return mat;
    });
    const geometries = data.geometries.map(g => {
      const geometry = new THREE.BufferGeometry();
      for (const a of g.attributes) geometry.setAttribute(a.name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
      if (g.index) geometry.setIndex(new THREE.BufferAttribute(g.index, 1));
      g.groups.forEach(v => geometry.addGroup(v.start, v.count, v.materialIndex));
      return geometry;
    });
    const nodes = data.nodes.map(n => {
      const mats = n.materials.map(id => materials[id]);
      const obj = n.mesh ? new THREE.Mesh(geometries[n.geometry], n.arrayMaterial ? mats : mats[0]) : new THREE.Group();
      obj.name = n.name; obj.visible = n.visible;
      obj.matrixAutoUpdate = false; obj.matrix.fromArray(n.matrix);
      return obj;
    });
    data.nodes.forEach((n, i) => { if (n.parent >= 0) nodes[n.parent].add(nodes[i]); });
    // Local matrices are intentionally kept; the app's saved placement stays outside the GLB.
    const glb = await new GLTFExporter().parseAsync(nodes[0], { binary: true, onlyVisible: false });
    if (!(glb instanceof ArrayBuffer)) throw new Error('The GLB writer returned no binary model.');
    scope.postMessage({ glb }, [glb]);
  })().catch((error: unknown) => scope.postMessage({ error: error instanceof Error ? error.message : 'GLB saving failed.' }));
};
