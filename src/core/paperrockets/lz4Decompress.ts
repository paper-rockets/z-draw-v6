// LZ4 block decompressor for binary drawing files.
// Decodes raw LZ4 blocks without frame headers.
export function lz4Block(src: Uint8Array, outSize: number): Uint8Array {
  const out = new Uint8Array(outSize);
  let o = 0;
  let i = 0;
  const n = src.length;
  while (i < n) {
    const token = src[i++];
    let lit = token >> 4;
    if (lit === 15) {
      let b: number;
      do { b = src[i++]; lit += b; } while (b === 255);
    }
    for (let k = 0; k < lit && o < outSize; k++) out[o++] = src[i + k];
    i += lit;
    if (i >= n) break;
    const off = src[i] | (src[i + 1] << 8);
    i += 2;
    let ml = token & 15;
    if (ml === 15) {
      let b: number;
      do { b = src[i++]; ml += b; } while (b === 255);
    }
    ml += 4;
    // Copy byte by byte: the match may overlap the bytes it is writing.
    for (let k = 0; k < ml && o < outSize; k++, o++) out[o] = out[o - off];
  }
  return out;
}
