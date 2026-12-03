import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Layer } from '../../types';

/**
 * Solo: show only one layer (and the groups it sits in). Pressing solo again puts every layer's
 * own show / hide setting back the way it was.
 */
export function useLayerSolo(setLayers: Dispatch<SetStateAction<Layer[]>>) {
  const [soloId, setSoloId] = useState<string | null>(null);
  const saved = useRef<Map<string, boolean> | null>(null);

  const toggleSolo = useCallback((id: string) => {
    if (soloId === id) {
      const before = saved.current;
      saved.current = null;
      setSoloId(null);
      setLayers((prev) => prev.map((l) => (before && before.has(l.id) ? { ...l, visible: before.get(l.id)! } : l)));
      return;
    }
    setLayers((prev) => {
      if (!saved.current) saved.current = new Map(prev.map((l) => [l.id, l.visible]));
      const keep = new Set<string>([id]);
      let cur = prev.find((l) => l.id === id);
      while (cur?.parentId) {
        keep.add(cur.parentId);
        cur = prev.find((l) => l.id === cur!.parentId);
      }
      return prev.map((l) => ({ ...l, visible: keep.has(l.id) }));
    });
    setSoloId(id);
  }, [soloId, setLayers]);

  return { soloId, toggleSolo };
}
