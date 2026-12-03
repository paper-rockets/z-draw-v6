/**
 * Tiny GIF maker: turns a list of same-sized RGBA frames into one looping GIF.
 * One shared 256-colour palette (median cut over a sample of every frame), LZW packing, no dithering.
 */

type Rgb = [number, number, number];

/** Median cut: splits the colour boxes along their widest channel until there are `size` of them. */
function buildPalette(frames: Uint8ClampedArray[], size: number): Rgb[] {
  const samples: Rgb[] = [];
  const perFrame = Math.max(1, Math.floor(20000 / frames.length));
  for (const data of frames) {
    const pixels = data.length / 4;
    const step = Math.max(1, Math.floor(pixels / perFrame));
    for (let p = 0; p < pixels; p += step) samples.push([data[p * 4], data[p * 4 + 1], data[p * 4 + 2]]);
  }
  const boxes: Rgb[][] = [samples];
  while (boxes.length < size) {
    let widest = -1;
    let widestRange = 0;
    let widestChannel = 0;
    boxes.forEach((box, i) => {
      if (box.length < 2) return;
      for (let c = 0; c < 3; c++) {
        let lo = 255;
        let hi = 0;
        for (const px of box) { if (px[c] < lo) lo = px[c]; if (px[c] > hi) hi = px[c]; }
        if (hi - lo > widestRange) { widestRange = hi - lo; widest = i; widestChannel = c; }
      }
    });
    if (widest < 0) break;
    const box = boxes[widest].sort((a, b) => a[widestChannel] - b[widestChannel]);
    const mid = box.length >> 1;
    boxes.splice(widest, 1, box.slice(0, mid), box.slice(mid));
  }
  return boxes.map((box) => {
    const sum = [0, 0, 0];
    for (const px of box) { sum[0] += px[0]; sum[1] += px[1]; sum[2] += px[2]; }
    const n = Math.max(1, box.length);
    return [Math.round(sum[0] / n), Math.round(sum[1] / n), Math.round(sum[2] / n)] as Rgb;
  });
}

/** Picks the closest palette colour for each pixel; colours are remembered by their top 5 bits per channel. */
function indexFrame(data: Uint8ClampedArray, palette: Rgb[], cache: Map<number, number>): Uint8Array {
  const out = new Uint8Array(data.length / 4);
  for (let p = 0; p < out.length; p++) {
    const r = data[p * 4];
    const g = data[p * 4 + 1];
    const b = data[p * 4 + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let best = cache.get(key);
    if (best === undefined) {
      let bestDist = Infinity;
      best = 0;
      for (let i = 0; i < palette.length; i++) {
        const dr = palette[i][0] - r;
        const dg = palette[i][1] - g;
        const db = palette[i][2] - b;
        const d = dr * dr + dg * dg + db * db;
        if (d < bestDist) { bestDist = d; best = i; }
      }
      cache.set(key, best);
    }
    out[p] = best;
  }
  return out;
}

/** GIF's variable-width LZW: the packed bytes for one frame's palette indices (minimum code size 8). */
function lzwPack(indices: Uint8Array): number[] {
  const MIN = 8;
  const clear = 1 << MIN;
  const eoi = clear + 1;
  const bytes: number[] = [];
  let acc = 0;
  let accBits = 0;
  let bits = MIN + 1;
  let maxCode = (1 << bits) - 1;
  let free = eoi + 1;
  let dict = new Map<number, number>();

  const emit = (code: number, isClear = false) => {
    acc |= code << accBits;
    accBits += bits;
    while (accBits >= 8) { bytes.push(acc & 255); acc >>>= 8; accBits -= 8; }
    if (isClear) {
      bits = MIN + 1;
      maxCode = (1 << bits) - 1;
    } else if (free > maxCode) {
      bits++;
      maxCode = bits === 12 ? 4095 : (1 << bits) - 1;
    }
  };

  emit(clear, true);
  free = eoi + 1;
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (free < 4096) {
      dict.set(key, free++);
    } else {
      emit(clear, true);
      dict = new Map();
      free = eoi + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (accBits > 0) bytes.push(acc & 255);
  return bytes;
}

/** Makes a looping GIF. `delayCs` is the time each frame shows, in hundredths of a second. */
export function encodeGif(frames: Uint8ClampedArray[], width: number, height: number, delayCs: number): Blob {
  if (frames.length === 0) throw new Error('No frames for the GIF.');
  const palette = buildPalette(frames, 256);
  while (palette.length < 256) palette.push([0, 0, 0]);
  const out: number[] = [];
  const word = (n: number) => out.push(n & 255, (n >> 8) & 255);
  for (const ch of 'GIF89a') out.push(ch.charCodeAt(0));
  word(width); word(height);
  out.push(0xf7, 0, 0); // global palette of 256 colours, background 0, square pixels
  for (const [r, g, b] of palette) out.push(r, g, b);
  out.push(0x21, 0xff, 11); // looping: forever
  for (const ch of 'NETSCAPE2.0') out.push(ch.charCodeAt(0));
  out.push(3, 1, 0, 0, 0);
  const cache = new Map<number, number>();
  for (const data of frames) {
    out.push(0x21, 0xf9, 4, 0, delayCs & 255, (delayCs >> 8) & 255, 0, 0); // frame time
    out.push(0x2c); word(0); word(0); word(width); word(height); out.push(0); // the whole picture
    out.push(8);
    const packed = lzwPack(indexFrame(data, palette, cache));
    for (let i = 0; i < packed.length; i += 255) {
      const chunk = packed.slice(i, i + 255);
      out.push(chunk.length, ...chunk);
    }
    out.push(0);
  }
  out.push(0x3b);
  return new Blob([new Uint8Array(out)], { type: 'image/gif' });
}
