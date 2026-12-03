// PaperRockets file importer:
// Converts binary drawings and native .rockets files into Draw V4 layers + strokes.
import * as THREE from 'three';
import type { BrushSettings, Layer, ProjectSaveData, StrokeDescriptor, StrokePoint } from '../../types';
import { parseRocketArchive, countRocketElements, type RocketCurve, type RocketFile } from './paperrocketsParse';
import { parsePaperRocketsFile } from './PaperRocketsSerializer.js';

export interface PaperRocketsImportResult {
  layers: Layer[];
  strokes: StrokeDescriptor[];
  file: RocketFile;
  counts: { layers: number; strokes: number; points: number };
}

const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

function brushFor(c: RocketCurve): BrushSettings {
  const mat = c.material;
  const materialType =
    mat?.type === 'GLOW' ? 'glow' : mat?.type === 'CUTOUT' ? 'cutout' : mat?.type === 'FLAT' ? 'shadeless' : 'shaded';
  return {
    size: c.size,
    opacity: c.color[3],
    color: `#${hex(c.color[0])}${hex(c.color[1])}${hex(c.color[2])}`,
    roughness: 0.5, metalness: 0, emissiveIntensity: 0,
    pressureSensitivity: c.pressures.length > 0,
    archSegments: 5, domeFactor: 0.2, surfaceOffset: 0, taperLength: 0, stencilMasking: false,
    smoothingAlgorithm: 'none', smoothingStrength: 0,
    materialType,
    profile: 'conformal',
    patternType: 'none', patternScale: 1, patternIntensity: 0, patternAngle: 0, patternContrast: 1,
    chiselAngle: 0, aspectRatio: 1,
    rocketShape: c.shape,
    rocketMaterial: mat
      ? { type: mat.type, pattern: mat.pattern, density: mat.density, rotation: mat.rotation, contrast: mat.contrast, glow: (mat as any).glow }
      : { type: 'SHADED', pattern: 0 },
  };
}

function strokeFor(c: RocketCurve, layerId: string, order: number): StrokeDescriptor {
  const settings = brushFor(c);
  const points: StrokePoint[] = c.points.map((p, i) => {
    const n = c.normals[i] ?? [0, 1, 0];
    return {
      position: new THREE.Vector3(p[0], p[1], p[2]),
      normal: new THREE.Vector3(n[0], n[1], n[2]),
      surfaceOffset: 0,
      pressure: c.pressures[i] ?? 1,
      isSurfaceHit: false,
      time: i,
    };
  });
  return { id: `rocket_${layerId}_${c.id}_${order}`, layerId, tool: 'free_brush', points, settings, createdAt: order };
}

export function paperrocketsToProject(r: PaperRocketsImportResult): ProjectSaveData {
  const cam = r.file.camera;
  const pos = cam?.position ?? [0, 1, 5];
  const dir = cam?.direction ?? [0, 0, -1];
  const target = cam?.focus ?? [pos[0] + dir[0], pos[1] + dir[1], pos[2] + dir[2]];
  const sph = new THREE.Spherical().setFromVector3(
    new THREE.Vector3(pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]),
  );
  return {
    version: '3.0.0',
    name: r.file.title || 'PaperRockets Drawing',
    timestamp: Date.now(),
    camera: {
      position: [pos[0], pos[1], pos[2]],
      target: [target[0], target[1], target[2]],
      fov: cam?.fov || 50,
      spherical: {
        radius: sph.radius || 5,
        theta: sph.theta || 0,
        phi: sph.phi || Math.PI / 4,
      },
    },
    strokes: r.strokes,
    layers: r.layers,
  };
}

export async function importPaperRockets(bytes: Uint8Array): Promise<PaperRocketsImportResult> {
  // Check if buffer is native .rockets binary ("RKT1") or container
  if (bytes.length >= 4 && bytes[0] === 0x52 && bytes[1] === 0x4B && bytes[2] === 0x54 && bytes[3] === 0x31) {
    const file = await parsePaperRocketsFile(bytes);
    const layers: Layer[] = [];
    const strokes: StrokeDescriptor[] = [];
    let strokeCount = 0;
    let pointCount = 0;

    const fileLayers = (file as any).layers || [];
    for (let li = 0; li < fileLayers.length; li++) {
      const l = fileLayers[li];
      const layerId = l.id || `layer_${li}`;
      const strokeIds: string[] = [];

      for (let si = 0; si < (l.strokes || []).length; si++) {
        const s = l.strokes[si];
        const strokeId = `rkt_${li}_${si}`;
        strokeIds.push(strokeId);
        const pts: StrokePoint[] = (s.points || []).map((p: any, pi: number) => ({
          position: new THREE.Vector3(p.position[0], p.position[1], p.position[2]),
          normal: new THREE.Vector3(p.normal ? p.normal[0] : 0, p.normal ? p.normal[1] : 1, p.normal ? p.normal[2] : 0),
          surfaceOffset: 0,
          pressure: p.pressure ?? 1,
          isSurfaceHit: false,
          time: pi,
        }));
        strokeCount++;
        pointCount += pts.length;
        strokes.push({
          id: strokeId,
          layerId,
          tool: 'free_brush',
          points: pts,
          settings: {
            size: s.size || 0.035,
            opacity: s.opacity ?? 1,
            color: s.color || '#ffffff',
            roughness: 0.5, metalness: 0, emissiveIntensity: 0,
            pressureSensitivity: true,
            archSegments: 5, domeFactor: 0.2, surfaceOffset: 0, taperLength: 0, stencilMasking: false,
            smoothingAlgorithm: 'none', smoothingStrength: 0,
            materialType: 'shaded',
            profile: 'conformal',
            patternType: 'none', patternScale: 1, patternIntensity: 0, patternAngle: 0, patternContrast: 1,
            chiselAngle: 0, aspectRatio: 1,
            rocketShape: s.profile || 'POINTY',
            rocketMaterial: { type: 'SHADED', pattern: 0 },
          },
          createdAt: si,
        });
      }

      layers.push({
        id: layerId,
        name: l.name || `Layer ${li + 1}`,
        visible: l.visible !== false,
        locked: false,
        opacity: l.opacity ?? 1,
        blendMode: 'normal',
        strokeIds,
      });
    }

    return {
      layers,
      strokes,
      file: {
        title: (file as any).metadata?.title || 'PaperRockets Project',
        camera: { position: [0, 1, 5], direction: [0, 0, -1], up: [0, 1, 0], fov: 50 },
        shots: [],
        stage: {},
        rootChildren: layers.map(l => l.id),
        groups: {},
        groupOrder: layers.map(l => l.id),
        pictures: {},
        thumbnail: null,
      },
      counts: { layers: layers.length, strokes: strokeCount, points: pointCount },
    };
  }

  // Otherwise unpack drawing archive
  const file = await parseRocketArchive(bytes);
  const layers: Layer[] = [];
  const strokes: StrokeDescriptor[] = [];
  const counts = countRocketElements(file);

  const topGroupIds = file.rootChildren.filter((id) => id in file.groups);
  const orderedGroupIds = topGroupIds.length > 0 ? topGroupIds : file.groupOrder;

  orderedGroupIds.forEach((gid, layerOrder) => {
    const g = file.groups[gid];
    if (!g) return;
    const layerId = `layer_${gid}`;
    const strokeIds: string[] = [];
    g.curves.forEach((c, curveOrder) => {
      if (c.points.length < 2) return;
      const s = strokeFor(c, layerId, curveOrder);
      strokeIds.push(s.id);
      strokes.push(s);
    });
    layers.push({
      id: layerId,
      name: g.name || `Layer ${layerOrder + 1}`,
      visible: g.visible !== false,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      strokeIds,
    });
  });

  return { layers, strokes, file, counts };
}
