import React, { useEffect, useMemo, useState } from 'react';
import { Folder, FolderOpen } from '@phosphor-icons/react';
import { Stack } from '../../icons/approvedIcons';
import { Layer, StrokeDescriptor } from '../../types';
import { StudioEngine } from '../../core/studioEngine';

export interface LayerThumbnailProps {
  layer: Layer;
  engine?: StudioEngine | null;
  isExpanded?: boolean;
}

export const LayerThumbnail: React.FC<LayerThumbnailProps> = ({ layer, engine, isExpanded }) => {
  const isGroup = layer.type === 'group';
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const handleUpdate = () => setRevision((r) => r + 1);
    window.addEventListener('zd:strokes-changed', handleUpdate);
    return () => window.removeEventListener('zd:strokes-changed', handleUpdate);
  }, []);

  // Extract stroke path data if layer has drawn strokes
  const strokePathData = useMemo(() => {
    if (isGroup || !engine) return null;
    try {
      const strokesMap = (engine as any).strokes as Map<string, { descriptor: StrokeDescriptor }> | undefined;
      if (!strokesMap || strokesMap.size === 0) return null;

      const layerStrokes: { points: { x: number; y: number }[]; color: string }[] = [];
      strokesMap.forEach(({ descriptor }) => {
        if (descriptor.layerId === layer.id && descriptor.points && descriptor.points.length > 1) {
          const pts: { x: number; y: number }[] = [];
          // Sample points (up to 30 points per stroke for efficiency)
          const step = Math.max(1, Math.floor(descriptor.points.length / 30));
          for (let i = 0; i < descriptor.points.length; i += step) {
            const pos = descriptor.points[i]?.position;
            if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
              pts.push({ x: pos.x, y: -pos.y }); // Invert y for screen SVG coords
            }
          }
          if (pts.length > 1) {
            layerStrokes.push({
              points: pts,
              color: descriptor.settings?.color || 'var(--zd-q-ink)',
            });
          }
        }
      });

      if (layerStrokes.length === 0) return null;

      // Calculate bounding box
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (const stroke of layerStrokes) {
        for (const pt of stroke.points) {
          if (pt.x < minX) minX = pt.x;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
        }
      }

      const width = Math.max(0.001, maxX - minX);
      const height = Math.max(0.001, maxY - minY);
      const span = Math.max(width, height);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;

      // Target bounds: 5px to 31px inside 36x36 viewBox (26px available)
      const targetSize = 24;
      const scale = targetSize / span;

      const paths = layerStrokes.slice(0, 8).map((stroke) => {
        const svgPts = stroke.points.map((pt) => {
          const sx = 18 + (pt.x - cx) * scale;
          const sy = 18 + (pt.y - cy) * scale;
          return `${sx.toFixed(1)},${sy.toFixed(1)}`;
        });
        return {
          d: `M ${svgPts.join(' L ')}`,
          color: stroke.color,
        };
      });

      return paths;
    } catch {
      return null;
    }
  }, [engine, layer.id, layer.strokeIds, isGroup, revision]);

  return (
    <div className="zd-layer-thumb" aria-hidden="true">
      {isGroup ? (
        isExpanded ? (
          <FolderOpen weight="light" size={20} />
        ) : (
          <Folder weight="light" size={20} />
        )
      ) : strokePathData && strokePathData.length > 0 ? (
        <svg viewBox="0 0 36 36" className="zd-layer-thumb-svg">
          {strokePathData.map((p, idx) => (
            <path
              key={idx}
              d={p.d}
              fill="none"
              stroke={p.color}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </svg>
      ) : (
        <Stack weight="light" size={18} />
      )}
      {layer.colorTag && (
        <span
          className="zd-layer-thumb-tag"
          style={{ backgroundColor: layer.colorTag }}
        />
      )}
    </div>
  );
};
