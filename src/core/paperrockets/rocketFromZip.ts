import { FastZipReader } from './FastZipReader';

/**
 * Owner 2026-10-26: a drawing shared as a .zip (for example biplane.rockets + biplane.strokes.json) opens straight away.
 * A .rockets / .fea file comes back unchanged; a .zip gives back the first .rockets (or .fea) inside it, or null if it has none.
 */
export async function rocketFromZip(file: File): Promise<File | null> {
  if (!/\.zip$/i.test(file.name)) return file;
  const entries = await new FastZipReader(await file.arrayBuffer()).readEntries();
  const names = [...entries.keys()].filter((name) => !name.startsWith('__MACOSX/'));
  const pick = names.find((name) => /\.rockets$/i.test(name)) ?? names.find((name) => /\.fea$/i.test(name));
  if (!pick) return null;
  const data = entries.get(pick)!.data;
  return new File([data.slice()], pick.split('/').pop() || pick);
}
