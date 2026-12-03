/** Ids of every pickable line that is not in `selected` (hidden and locked layers stay out). */
export function invertedStrokeIds(
  all: Iterable<[string, { descriptor: { layerId?: string } }]>,
  selected: string[],
  canPick: (layerId: string) => boolean
): string[] {
  const chosen = new Set(selected);
  const out: string[] = [];
  for (const [id, entry] of all) {
    const layerId = entry.descriptor.layerId;
    if (!chosen.has(id) && layerId !== undefined && canPick(layerId)) out.push(id);
  }
  return out;
}
