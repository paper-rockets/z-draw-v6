// Reads binary drawing files into structured scene data.
// Handles container unpack, curve deserialization, transforms, and metadata.
import { lz4Block } from './lz4Decompress';
import { FastZipReader } from './FastZipReader';

export type RocketShape = 'POINTY' | 'RECT' | 'CUBE' | 'MARKER' | 'WIDEBRUSH' | 'RIBBON';
export type RocketMaterialType = 'FLAT' | 'SHADED' | 'GLOW' | 'CUTOUT';

export interface RocketMaterial {
  type: RocketMaterialType;
  pattern: number;                 // 0 none, 1 dot, 2 line, 3 cross, 4 terrazzo, 5 stippled dot
  rotation?: number; density?: number; contrast?: number; intensity?: number;
}

export interface RocketCurve {
  id: string;
  shape: RocketShape;
  size: number;                    // brush width, world units
  color: [number, number, number, number]; // r,g,b 0-255, alpha 0-1
  points: [number, number, number][];
  normals: [number, number, number][];   // one per point, unit length
  pressures: number[];             // one per point
  material: RocketMaterial | null;
}

export interface RocketGroup {
  id: string;
  name: string;
  visible: boolean;
  parent: string;                  // '' or 'root' for top level
  children: string[];
  curves: RocketCurve[];
}

export interface RocketCamera {
  position: number[]; direction: number[]; up: number[]; fov: number; focus?: number[];
}

export interface RocketFile {
  title: string;
  camera: RocketCamera;
  shots: { title: string; camera: RocketCamera }[];
  stage: any;
  rootChildren: string[];
  groups: Record<string, RocketGroup>;
  groupOrder: string[];
  pictures: Record<string, Uint8Array>;
  thumbnail: Uint8Array | null;
}

const SHAPES: (RocketShape | '')[] = ['', 'POINTY', 'RECT', 'CUBE', 'MARKER', 'WIDEBRUSH', 'RIBBON'];

export function parseGroupFile(data: Uint8Array): RocketCurve[] {
  if (data.length <= 8) return [];
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const total = dv.getUint32(4, true);
  const y = lz4Block(data.subarray(8), total);
  const yv = new DataView(y.buffer, y.byteOffset, y.byteLength);
  const curves: RocketCurve[] = [];
  let u = 0;
  while (u < total) {
    const kind = y[u];
    let id = '';
    for (let k = u + 4; k < u + 16; k++) if (y[k]) id += String.fromCharCode(y[k]);
    const blen = yv.getUint32(u + 16, true);
    let a = u + 20;
    u = a + blen;
    if (kind !== 1) continue;
    const c: RocketCurve = {
      id, shape: 'RECT', size: 0.035, color: [0, 0, 0, 1],
      points: [], normals: [], pressures: [], material: null,
    };
    while (a < u) {
      const e = y[a];
      const b = yv.getUint32(a + 1, true);
      a += 5;
      if (e === 1) {
        const s = y[a];
        c.shape = (s < SHAPES.length && SHAPES[s] ? SHAPES[s] : 'RECT') as RocketShape;
        c.size = yv.getUint16(a + 2, true) / 1000;
        c.color = [y[a + 5], y[a + 6], y[a + 7], y[a + 4] / 100];
      } else if (e === 2) {
        const ptCount = Math.floor(b / 12);
        const points: [number, number, number][] = new Array(ptCount);
        let curX = 0, curY = 0, curZ = 0;
        for (let i = 0; i < ptCount; i++) {
          curX += yv.getFloat32(a + i * 12, true);
          curY += yv.getFloat32(a + i * 12 + 4, true);
          curZ += yv.getFloat32(a + i * 12 + 8, true);
          points[i] = [curX / 1e6, curY / 1e6, curZ / 1e6];
        }
        c.points = points;
      } else if (e === 4) {
        const normCount = Math.floor(b / 8);
        const normals: [number, number, number][] = new Array(normCount);
        let curPhi = 0, curTheta = 0;
        for (let i = 0; i < normCount; i++) {
          curPhi += yv.getFloat32(a + i * 8, true);
          curTheta += yv.getFloat32(a + i * 8 + 4, true);
          const phi = curPhi / 1e6;
          const theta = curTheta / 1e6;
          const s = Math.sin(phi);
          normals[i] = [s * Math.sin(theta), Math.cos(phi), s * Math.cos(theta)];
        }
        c.normals = normals;
      } else if (e === 5) {
        const presCount = Math.floor(b / 2);
        const pressures: number[] = new Array(presCount);
        let curP = 0;
        for (let i = 0; i < presCount; i++) {
          curP += yv.getInt16(a + i * 2, true);
          pressures[i] = curP / 1e4;
        }
        c.pressures = pressures;
      } else if (e === 33 || e === 34) {
        c.material = {
          type: e === 33 ? 'FLAT' : 'SHADED', pattern: y[a] <= 5 ? y[a] : 0,
        };
        if (b >= 13) {
          c.material.rotation = yv.getFloat32(a + 1, true);
          c.material.density = yv.getFloat32(a + 5, true);
          c.material.contrast = yv.getFloat32(a + 9, true);
        }
      } else if (e === 35) {
        c.material = { type: 'GLOW', pattern: 0, intensity: b >= 4 ? yv.getFloat32(a, true) : 0 };
      } else if (e === 36) {
        c.material = { type: 'CUTOUT', pattern: 0 };
      }
      a += b;
    }
    curves.push(c);
  }
  return curves;
}

export function findZipStart(b: Uint8Array): number {
  return FastZipReader.findZipOffset(b);
}

export async function parseRocketArchive(bytes: Uint8Array): Promise<RocketFile> {
  const zipStart = findZipStart(bytes);
  const reader = new FastZipReader(bytes, zipStart);
  await reader.readEntries();

  const entryJsonStr = reader.getString('entry.json');
  if (!entryJsonStr) throw new Error('Drawing archive has no entry.json manifest');
  const entry = JSON.parse(entryJsonStr);

  const groups: Record<string, RocketGroup> = {};
  const groupOrder: string[] = [];
  for (const [gid, g] of Object.entries<any>(entry.groups ?? {})) {
    if (gid === 'root') continue;
    const gBytes = reader.get('group/' + gid);
    const curves = gBytes ? parseGroupFile(gBytes) : [];
    groups[gid] = {
      id: gid, name: g.name ?? gid, visible: g.visibility !== false,
      parent: g.parent ?? '', children: g.children ?? [], curves,
    };
    groupOrder.push(gid);
  }

  const pictures: Record<string, Uint8Array> = {};
  for (const [name, entryItem] of reader.entries) {
    if (name.startsWith('res/')) pictures[name] = entryItem.data;
  }
  const thumb = reader.get('thumbnail.png') || null;

  return {
    title: entry.title ?? '',
    camera: entry.cameras?.[0],
    shots: (entry.shots ?? []).map((s: any) => ({ title: s.title ?? '', camera: s.camera })),
    stage: entry.stage ?? {},
    rootChildren: entry.groups?.root?.children ?? [],
    groups, groupOrder, pictures,
    thumbnail: thumb,
  };
}

export function countRocketElements(f: RocketFile) {
  let strokes = 0, points = 0;
  for (const g of Object.values(f.groups)) {
    strokes += g.curves.length;
    for (const c of g.curves) points += c.points.length;
  }
  return { layers: Object.keys(f.groups).length, strokes, points };
}
