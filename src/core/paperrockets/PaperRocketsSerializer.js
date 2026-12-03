/**
 * PaperRocketsSerializer.js
 * High-performance binary serializer & deserializer for .rockets / .rockets 3D vector containers.
 * Compatible with Node.js (18+) and modern browsers (ES2020+).
 */

const FTHR_MAGIC_BYTES = new Uint8Array([0x46, 0x54, 0x48, 0x52]); // "FTHR"
const FTHR_VERSION = 2;
const FTHR_FIXED_HEADER_SIZE = 32;

const DEFAULT_GROUP_MAGIC = 0x345a4c46; // "FLZ4" LE
const CURVE_HEADER_SIZE = 20;
const POINT_RECORD_SIZE = 20;

const COORD_SCALE = 1e6;
const INV_COORD_SCALE = 1e-6;
const PRESSURE_SCALE = 1e4;
const INV_PRESSURE_SCALE = 1e-4;
const NORMAL_SCALE = 32767.0;
const INV_NORMAL_SCALE = 1.0 / 32767.0;

/**
 * Brush enumeration mapping (Uint8 <-> String name)
 */
export const BrushType = Object.freeze({
  POINTY: 0,
  RECT: 1,
  CUBE: 2,
  MARKER: 3,
  RIBBON: 4,
  WIDEBRUSH: 5,
  CUTOUT: 6,
  GLOW: 7,
});

export const BrushNameById = Object.freeze([
  'POINTY',
  'RECT',
  'CUBE',
  'MARKER',
  'RIBBON',
  'WIDEBRUSH',
  'CUTOUT',
  'GLOW',
]);

/**
 * Bitmask constants for curve flags
 */
export const StrokeFlags = Object.freeze({
  NONE: 0x00,
  VISIBLE: 0x01,
  SMOOTHED: 0x02,
  SCREENTONE: 0x04,
});

/**
 * Structured binary protocol error with byte offset and error code diagnostics.
 */
export class PaperRocketsFormatError extends Error {
  /**
   * @param {string} message
   * @param {string} code
   * @param {number|null} [byteOffset=null]
   */
  constructor(message, code, byteOffset = null) {
    const loc = byteOffset !== null ? ` (at byte offset 0x${byteOffset.toString(16).toUpperCase()})` : '';
    super(`[${code}] ${message}${loc}`);
    this.name = 'PaperRocketsFormatError';
    this.code = code;
    this.byteOffset = byteOffset;
  }
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

/* ========================================================================== *
 * 1. LZ4 RAW BLOCK CODEC (Zero-Dependency TypedArray Implementation)         *
 * ========================================================================== */

/**
 * Decompresses a standard LZ4 raw block into a pre-allocated Uint8Array.
 *
 * @param {Uint8Array} src - Compressed LZ4 block bytes (after the 8-byte group header)
 * @param {number} uncompressedSize - Expected output byte length
 * @returns {Uint8Array}
 */
export function lz4DecompressBlock(src, uncompressedSize) {
  if (uncompressedSize === 0) {
    if (src.byteLength !== 0) {
      throw new PaperRocketsFormatError(
        'Non-empty LZ4 payload for zero uncompressedSize',
        'ERR_LZ4_CORRUPT',
        0
      );
    }
    return new Uint8Array(0);
  }

  const dst = new Uint8Array(uncompressedSize);
  let sIdx = 0;
  let dIdx = 0;
  const sLen = src.byteLength;

  while (sIdx < sLen) {
    const token = src[sIdx++];

    // 1. Decode literal length
    let literalLength = token >>> 4;
    if (literalLength === 15) {
      let sByte = 255;
      while (sByte === 255) {
        if (sIdx >= sLen) {
          throw new PaperRocketsFormatError(
            'Truncated LZ4 stream while reading literal length',
            'ERR_LZ4_TRUNCATED',
            sIdx
          );
        }
        sByte = src[sIdx++];
        literalLength += sByte;
      }
    }

    // 2. Copy literals
    if (sIdx + literalLength > sLen) {
      throw new PaperRocketsFormatError(
        `LZ4 literal length (${literalLength}) exceeds compressed source bounds`,
        'ERR_LZ4_TRUNCATED',
        sIdx
      );
    }
    if (dIdx + literalLength > uncompressedSize) {
      throw new PaperRocketsFormatError(
        'LZ4 literal copy overflows declared uncompressedSize',
        'ERR_LZ4_OVERFLOW',
        sIdx
      );
    }

    dst.set(src.subarray(sIdx, sIdx + literalLength), dIdx);
    sIdx += literalLength;
    dIdx += literalLength;

    // The last sequence in an LZ4 block ends right after literals
    if (sIdx >= sLen) {
      break;
    }

    // 3. Read 16-bit little-endian match offset
    if (sIdx + 2 > sLen) {
      throw new PaperRocketsFormatError(
        'Truncated LZ4 stream while reading 16-bit match offset',
        'ERR_LZ4_TRUNCATED',
        sIdx
      );
    }
    const offset = src[sIdx] | (src[sIdx + 1] << 8);
    sIdx += 2;

    if (offset === 0 || offset > dIdx) {
      throw new PaperRocketsFormatError(
        `Invalid LZ4 match offset (${offset}) at output position ${dIdx}`,
        'ERR_LZ4_CORRUPT_OFFSET',
        sIdx - 2
      );
    }

    // 4. Decode match length (min match = 4)
    let matchLength = (token & 0x0f) + 4;
    if (matchLength === 19) {
      let sByte = 255;
      while (sByte === 255) {
        if (sIdx >= sLen) {
          throw new PaperRocketsFormatError(
            'Truncated LZ4 stream while reading match length',
            'ERR_LZ4_TRUNCATED',
            sIdx
          );
        }
        sByte = src[sIdx++];
        matchLength += sByte;
      }
    }

    if (dIdx + matchLength > uncompressedSize) {
      throw new PaperRocketsFormatError(
        'LZ4 match copy overflows declared uncompressedSize',
        'ERR_LZ4_OVERFLOW',
        sIdx
      );
    }

    // 5. Copy match (byte-by-byte when overlapping for RLE sequences, else fast slice)
    let matchPos = dIdx - offset;
    if (offset < matchLength) {
      for (let i = 0; i < matchLength; i++) {
        dst[dIdx++] = dst[matchPos++];
      }
    } else {
      dst.copyWithin(dIdx, matchPos, matchPos + matchLength);
      dIdx += matchLength;
    }
  }

  if (dIdx !== uncompressedSize) {
    throw new PaperRocketsFormatError(
      `LZ4 decompressed size mismatch: expected ${uncompressedSize} bytes, got ${dIdx} bytes`,
      'ERR_LZ4_SIZE_MISMATCH'
    );
  }

  return dst;
}

/**
 * Compresses a Uint8Array using standard LZ4 raw block format.
 * Uses a 64K hash table on 32-bit 4-byte sequences.
 *
 * @param {Uint8Array} src - Uncompressed input buffer
 * @returns {Uint8Array} Compressed LZ4 raw block
 */
export function lz4CompressBlock(src) {
  const sLen = src.byteLength;
  if (sLen === 0) return new Uint8Array(0);

  // Worst-case LZ4 output bound: size + (size / 255) + 16
  const maxOut = sLen + ((sLen / 255) | 0) + 16;
  const dst = new Uint8Array(maxOut);
  const hashTable = new Int32Array(65536).fill(-1);

  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  let sIdx = 0;
  let anchor = 0;
  let dIdx = 0;

  const LAST_LITERALS = 5;
  const MF_LIMIT = 12;
  const matchLimit = sLen - LAST_LITERALS;
  const searchLimit = sLen - MF_LIMIT;

  while (sIdx <= searchLimit) {
    const seq = view.getUint32(sIdx, true);
    const hash = ((seq * 2654435761) >>> 16) & 0xffff;
    const ref = hashTable[hash];
    hashTable[hash] = sIdx;

    // Verify match within 64KB window (65535 max offset)
    if (ref < 0 || sIdx - ref > 0xffff || view.getUint32(ref, true) !== seq) {
      sIdx++;
      continue;
    }

    // Found 4-byte match at `ref`
    const literalLength = sIdx - anchor;
    const tokenPos = dIdx++;

    // Encode literal length
    let token = literalLength >= 15 ? 0xf0 : literalLength << 4;
    if (literalLength >= 15) {
      let rem = literalLength - 15;
      while (rem >= 255) {
        dst[dIdx++] = 255;
        rem -= 255;
      }
      dst[dIdx++] = rem;
    }

    // Write literals
    dst.set(src.subarray(anchor, anchor + literalLength), dIdx);
    dIdx += literalLength;

    // Write 16-bit LE offset
    const offset = sIdx - ref;
    dst[dIdx++] = offset & 0xff;
    dst[dIdx++] = (offset >>> 8) & 0xff;

    // Extend match forward
    sIdx += 4;
    let refIdx = ref + 4;
    while (sIdx < matchLimit && src[sIdx] === src[refIdx]) {
      sIdx++;
      refIdx++;
    }

    const matchLength = sIdx - anchor - literalLength - 4;
    if (matchLength >= 15) {
      token |= 0x0f;
      let rem = matchLength - 15;
      while (rem >= 255) {
        dst[dIdx++] = 255;
        rem -= 255;
      }
      dst[dIdx++] = rem;
    } else {
      token |= matchLength;
    }

    dst[tokenPos] = token;
    anchor = sIdx;
  }

  // Encode trailing literals (required by LZ4 specification)
  const lastLiterals = sLen - anchor;
  const tokenPos = dIdx++;
  if (lastLiterals >= 15) {
    dst[tokenPos] = 0xf0;
    let rem = lastLiterals - 15;
    while (rem >= 255) {
      dst[dIdx++] = 255;
      rem -= 255;
    }
    dst[dIdx++] = rem;
  } else {
    dst[tokenPos] = lastLiterals << 4;
  }

  dst.set(src.subarray(anchor, sLen), dIdx);
  dIdx += lastLiterals;

  return dst.subarray(0, dIdx);
}

/* ========================================================================== *
 * 2. PKZIP 2.0 CONTAINER ENGINE (Built-in + Optional fflate Integration)     *
 * ========================================================================== */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Raw Deflate decompression helper using standard DecompressionStream (Browser & Node 18+).
 *
 * @param {Uint8Array} compressed
 * @returns {Promise<Uint8Array>}
 */
async function inflateRawBytes(compressed) {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressed);
    writer.close();
    const response = new Response(ds.readable);
    const ab = await response.arrayBuffer();
    return new Uint8Array(ab);
  }
  // Fallback for older Node environments
  const zlib = await import('node:zlib');
  return new Uint8Array(zlib.inflateRawSync(compressed));
}

/**
 * Raw Deflate compression helper using standard CompressionStream (Browser & Node 18+).
 *
 * @param {Uint8Array} raw
 * @returns {Promise<Uint8Array>}
 */
async function deflateRawBytes(raw) {
  if (typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    writer.write(raw);
    writer.close();
    const response = new Response(cs.readable);
    const ab = await response.arrayBuffer();
    return new Uint8Array(ab);
  }
  const zlib = await import('node:zlib');
  return new Uint8Array(zlib.deflateRawSync(raw));
}

/**
 * Unzips a PKZIP 2.0 archive buffer into a dictionary of { [filename]: Uint8Array }.
 * Supports Store (0) and Deflate (8), or delegates to `fflate.unzipSync` if supplied.
 *
 * @param {Uint8Array} zipBytes
 * @param {object} [fflateProvider]
 * @returns {Promise<Map<string, Uint8Array>>}
 */
async function unpackZipContainer(zipBytes, fflateProvider = null) {
  if (fflateProvider && typeof fflateProvider.unzipSync === 'function') {
    try {
      const rawMap = fflateProvider.unzipSync(zipBytes);
      return new Map(Object.entries(rawMap));
    } catch (err) {
      throw new PaperRocketsFormatError(`fflate unzip failed: ${err.message}`, 'ERR_ZIP_CORRUPT');
    }
  }

  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const len = zipBytes.byteLength;

  if (len < 22) {
    throw new PaperRocketsFormatError('ZIP payload is smaller than minimum EOCD record (22 bytes)', 'ERR_ZIP_CORRUPT');
  }

  // Locate End of Central Directory (EOCD) signature 0x06054b50 scanning backward
  let eocdOffset = -1;
  const minEocdOffset = Math.max(0, len - 65557);
  for (let i = len - 22; i >= minEocdOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new PaperRocketsFormatError(
      'Missing PKZIP End of Central Directory signature (0x06054B50)',
      'ERR_ZIP_CORRUPT'
    );
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (cdOffset + cdSize > len) {
    throw new PaperRocketsFormatError('Central Directory bounds exceed ZIP payload size', 'ERR_ZIP_CORRUPT', cdOffset);
  }

  const files = new Map();
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > len || view.getUint32(ptr, true) !== 0x02014b50) {
      throw new PaperRocketsFormatError('Invalid Central Directory File Header signature', 'ERR_ZIP_CORRUPT', ptr);
    }

    const compressionMethod = view.getUint16(ptr + 10, true);
    const expectedCrc = view.getUint32(ptr + 16, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const uncompressedSize = view.getUint32(ptr + 24, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = textDecoder.decode(zipBytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    // Skip directory entries
    if (fileName.endsWith('/')) continue;

    if (localHeaderOffset + 30 > len || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new PaperRocketsFormatError(
        `Invalid Local File Header signature for "${fileName}"`,
        'ERR_ZIP_CORRUPT',
        localHeaderOffset
      );
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > len) {
      throw new PaperRocketsFormatError(
        `Truncated ZIP entry data for "${fileName}"`,
        'ERR_ZIP_CORRUPT',
        dataStart
      );
    }

    const rawSlice = zipBytes.subarray(dataStart, dataEnd);
    let fileBytes;

    if (compressionMethod === 0) {
      fileBytes = rawSlice.slice();
    } else if (compressionMethod === 8) {
      fileBytes = await inflateRawBytes(rawSlice);
    } else {
      throw new PaperRocketsFormatError(
        `Unsupported PKZIP compression method (${compressionMethod}) for "${fileName}"`,
        'ERR_ZIP_UNSUPPORTED_METHOD',
        localHeaderOffset
      );
    }

    if (fileBytes.byteLength !== uncompressedSize) {
      throw new PaperRocketsFormatError(
        `ZIP uncompressed size mismatch for "${fileName}": expected ${uncompressedSize}, got ${fileBytes.byteLength}`,
        'ERR_ZIP_SIZE_MISMATCH'
      );
    }

    const actualCrc = crc32(fileBytes);
    if (actualCrc !== expectedCrc) {
      throw new PaperRocketsFormatError(
        `CRC-32 mismatch for "${fileName}": expected 0x${expectedCrc.toString(16)}, got 0x${actualCrc.toString(16)}`,
        'ERR_ZIP_CRC_MISMATCH'
      );
    }

    files.set(fileName, fileBytes);
  }

  return files;
}

/**
 * Packages a Map of { [filename]: Uint8Array } into a standard PKZIP 2.0 container.
 * JSON metadata files are Deflated (method 8); already-LZ4-compressed group blobs are Stored (method 0)
 * to avoid redundant double-compression overhead.
 *
 * @param {Map<string, Uint8Array>} files
 * @param {object} [fflateProvider]
 * @returns {Promise<Uint8Array>}
 */
async function packZipContainer(files, fflateProvider = null) {
  if (fflateProvider && typeof fflateProvider.zipSync === 'function') {
    const obj = {};
    for (const [name, data] of files.entries()) {
      // Level 0 (Store) for pre-compressed LZ4 group binaries, Level 6 for JSON
      obj[name] = [data, { level: name.startsWith('group/') ? 0 : 6 }];
    }
    return fflateProvider.zipSync(obj);
  }

  const localChunks = [];
  const cdChunks = [];
  let localOffset = 0;

  for (const [name, uncompressedBytes] of files.entries()) {
    const nameBytes = textEncoder.encode(name);
    const fileCrc = crc32(uncompressedBytes);
    const isPrecompressedGroup = name.startsWith('group/');

    const method = isPrecompressedGroup ? 0 : 8;
    const payloadBytes = isPrecompressedGroup
      ? uncompressedBytes
      : await deflateRawBytes(uncompressedBytes);

    // Local File Header (30 + nameLen bytes)
    const lfh = new Uint8Array(30 + nameBytes.byteLength);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true); // Signature
    lfhView.setUint16(4, 20, true);         // Version needed (2.0)
    lfhView.setUint16(6, 0x0800, true);     // UTF-8 language encoding flag (EFS)
    lfhView.setUint16(8, method, true);     // Compression method (0 = Store, 8 = Deflate)
    lfhView.setUint16(10, 0, true);         // Mod time
    lfhView.setUint16(12, 0x21, true);      // Mod date
    lfhView.setUint32(14, fileCrc, true);
    lfhView.setUint32(18, payloadBytes.byteLength, true);
    lfhView.setUint32(22, uncompressedBytes.byteLength, true);
    lfhView.setUint16(26, nameBytes.byteLength, true);
    lfhView.setUint16(28, 0, true);         // Extra field length
    lfh.set(nameBytes, 30);

    // Central Directory Header (46 + nameLen bytes)
    const cdh = new Uint8Array(46 + nameBytes.byteLength);
    const cdhView = new DataView(cdh.buffer);
    cdhView.setUint32(0, 0x02014b50, true); // Signature
    cdhView.setUint16(4, 20, true);         // Version made by (2.0)
    cdhView.setUint16(6, 20, true);         // Version needed (2.0)
    cdhView.setUint16(8, 0x0800, true);     // UTF-8 flag
    cdhView.setUint16(10, method, true);
    cdhView.setUint16(12, 0, true);
    cdhView.setUint16(14, 0x21, true);
    cdhView.setUint32(16, fileCrc, true);
    cdhView.setUint32(20, payloadBytes.byteLength, true);
    cdhView.setUint32(24, uncompressedBytes.byteLength, true);
    cdhView.setUint16(28, nameBytes.byteLength, true);
    cdhView.setUint16(30, 0, true);         // Extra length
    cdhView.setUint16(32, 0, true);         // Comment length
    cdhView.setUint16(34, 0, true);         // Disk number
    cdhView.setUint16(36, 0, true);         // Internal attrs
    cdhView.setUint32(38, 0, true);         // External attrs
    cdhView.setUint32(42, localOffset, true);
    cdh.set(nameBytes, 46);

    localChunks.push(lfh, payloadBytes);
    cdChunks.push(cdh);
    localOffset += lfh.byteLength + payloadBytes.byteLength;
  }

  let cdSize = 0;
  for (const chunk of cdChunks) cdSize += chunk.byteLength;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, cdChunks.length, true);
  eocdView.setUint16(10, cdChunks.length, true);
  eocdView.setUint32(12, cdSize, true);
  eocdView.setUint32(16, localOffset, true);
  eocdView.setUint16(20, 0, true);

  const totalSize = localOffset + cdSize + 22;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const c of localChunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  for (const c of cdChunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  out.set(eocd, pos);

  return out;
}

/* ========================================================================== *
 * 3. GROUP VECTOR STROKE STREAM DECODER & ENCODER                            *
 * ========================================================================== */

/**
 * Decompresses and decodes a single `group/*` binary blob into an array of stroke objects.
 *
 * @param {Uint8Array} groupBlob - Raw bytes of a `group/*` entry from the ZIP container
 * @param {string} [groupName='group'] - Identifier for diagnostics
 * @returns {{ blockMagic: number, curves: Array< object > }}
 */
export function decodeGroupStream(groupBlob, groupName = 'group') {
  if (groupBlob.byteLength < 8) {
    throw new PaperRocketsFormatError(
      `Group file "${groupName}" is smaller than 8-byte LZ4 envelope header`,
      'ERR_GROUP_TRUNCATED',
      0
    );
  }

  const headerView = new DataView(groupBlob.buffer, groupBlob.byteOffset, 8);
  const blockMagic = headerView.getUint32(0, true);
  const uncompressedSize = headerView.getUint32(4, true);
  const compressedBlock = groupBlob.subarray(8);

  const curveStream = lz4DecompressBlock(compressedBlock, uncompressedSize);
  const view = new DataView(curveStream.buffer, curveStream.byteOffset, curveStream.byteLength);
  const totalLen = curveStream.byteLength;

  const curves = [];
  let offset = 0;

  while (offset < totalLen) {
    if (offset + CURVE_HEADER_SIZE > totalLen) {
      throw new PaperRocketsFormatError(
        `Truncated 20-byte curve record header in "${groupName}"`,
        'ERR_CURVE_HEADER_TRUNCATED',
        offset
      );
    }

    const pointCount = view.getUint32(offset, true);
    const brushType = view.getUint8(offset + 4);

    if (brushType > 7) {
      throw new PaperRocketsFormatError(
        `Invalid brushType (${brushType}) in "${groupName}"; expected 0..7`,
        'ERR_INVALID_BRUSH',
        offset + 4
      );
    }

    const colorRGBA = [
      view.getUint8(offset + 5),
      view.getUint8(offset + 6),
      view.getUint8(offset + 7),
      view.getUint8(offset + 8),
    ];

    const radius = view.getFloat32(offset + 9, true);
    const flags = view.getUint32(offset + 13, true);
    const reserved = [
      view.getUint8(offset + 17),
      view.getUint8(offset + 18),
      view.getUint8(offset + 19),
    ];

    offset += CURVE_HEADER_SIZE;

    const pointsByteLength = pointCount * POINT_RECORD_SIZE;
    if (offset + pointsByteLength > totalLen) {
      throw new PaperRocketsFormatError(
        `Curve in "${groupName}" declares ${pointCount} points (${pointsByteLength} bytes), exceeding stream bounds (${totalLen - offset} bytes left)`,
        'ERR_CURVE_POINTS_TRUNCATED',
        offset
      );
    }

    // Allocate TypedArrays for high-performance WebGL/WebGPU consumption alongside structured points
    const positions = new Float64Array(pointCount * 3);
    const pressures = new Float32Array(pointCount);
    const normals = new Float32Array(pointCount * 3);
    const points = new Array(pointCount);

    let accX = 0;
    let accY = 0;
    let accZ = 0;
    let accP = 0.0;

    for (let i = 0; i < pointCount; i++) {
      const dx = view.getInt32(offset, true);
      const dy = view.getInt32(offset + 4, true);
      const dz = view.getInt32(offset + 8, true);
      const dp = view.getInt16(offset + 12, true);
      const nxRaw = view.getInt16(offset + 14, true);
      const nyRaw = view.getInt16(offset + 16, true);
      const nzRaw = view.getInt16(offset + 18, true);
      offset += POINT_RECORD_SIZE;

      // Accumulate in exact integer space before scaling to prevent float drift
      accX += dx;
      accY += dy;
      accZ += dz;

      const x = accX * INV_COORD_SCALE;
      const y = accY * INV_COORD_SCALE;
      const z = accZ * INV_COORD_SCALE;

      // Pressure delta accumulation clamped to [0.0, 1.0]
      const rawP = accP + dp * INV_PRESSURE_SCALE;
      accP = rawP < 0.0 ? 0.0 : rawP > 1.0 ? 1.0 : rawP;

      // Normalized orientation components
      const nx = Math.max(-1.0, nxRaw * INV_NORMAL_SCALE);
      const ny = Math.max(-1.0, nyRaw * INV_NORMAL_SCALE);
      const nz = Math.max(-1.0, nzRaw * INV_NORMAL_SCALE);

      const i3 = i * 3;
      positions[i3] = x;
      positions[i3 + 1] = y;
      positions[i3 + 2] = z;
      pressures[i] = accP;
      normals[i3] = nx;
      normals[i3 + 1] = ny;
      normals[i3 + 2] = nz;

      points[i] = {
        position: [x, y, z],
        pressure: accP,
        normal: [nx, ny, nz],
      };
    }

    curves.push({
      pointCount,
      brushType,
      brushName: BrushNameById[brushType],
      colorRGBA,
      radius,
      flags,
      flagDetails: {
        visible: Boolean(flags & StrokeFlags.VISIBLE),
        smoothed: Boolean(flags & StrokeFlags.SMOOTHED),
        screentone: Boolean(flags & StrokeFlags.SCREENTONE),
      },
      reserved,
      points,
      typedArrays: {
        positions,
        pressures,
        normals,
      },
    });
  }

  return { blockMagic, curves };
}

/**
 * Encodes an array of curve objects into a fixed-point delta stream and compresses it with LZ4.
 *
 * @param {Array<object>} curves - List of stroke definitions
 * @param {number} [blockMagic=DEFAULT_GROUP_MAGIC] - 4-byte group header magic/flags
 * @returns {Uint8Array} 8-byte LZ4 header + LZ4-compressed curve stream
 */
export function encodeGroupStream(curves, blockMagic = DEFAULT_GROUP_MAGIC) {
  if (!Array.isArray(curves)) {
    throw new PaperRocketsFormatError('Group curves must be an array', 'ERR_INVALID_SCENE_DATA');
  }

  // Compute exact uncompressed byte size
  let uncompressedSize = 0;
  for (let c = 0; c < curves.length; c++) {
    const curve = curves[c];
    const ptCount = curve.points
      ? curve.points.length
      : curve.typedArrays?.positions
      ? curve.typedArrays.positions.length / 3
      : 0;
    uncompressedSize += CURVE_HEADER_SIZE + ptCount * POINT_RECORD_SIZE;
  }

  const rawBuffer = new Uint8Array(uncompressedSize);
  const view = new DataView(rawBuffer.buffer);
  let offset = 0;

  for (let c = 0; c < curves.length; c++) {
    const curve = curves[c];
    const hasPointsArray = Array.isArray(curve.points);
    const pointCount = hasPointsArray
      ? curve.points.length
      : curve.typedArrays?.positions
      ? (curve.typedArrays.positions.length / 3) | 0
      : 0;

    // Resolve brushType (accepts numeric ID 0..7 or string name e.g. 'RIBBON')
    let brushId =
      typeof curve.brushType === 'string' ? BrushType[curve.brushType] : curve.brushType ?? 0;
    if (typeof brushId !== 'number' || brushId < 0 || brushId > 7) {
      throw new PaperRocketsFormatError(
        `Invalid brushType "${curve.brushType}" on curve index ${c}`,
        'ERR_INVALID_BRUSH'
      );
    }

    const rgba = curve.colorRGBA ?? [0, 0, 0, 255];
    const radius = typeof curve.radius === 'number' ? curve.radius : 1.0;

    let flags = curve.flags ?? StrokeFlags.VISIBLE;
    if (curve.flags === undefined && curve.flagDetails) {
      flags =
        (curve.flagDetails.visible ? StrokeFlags.VISIBLE : 0) |
        (curve.flagDetails.smoothed ? StrokeFlags.SMOOTHED : 0) |
        (curve.flagDetails.screentone ? StrokeFlags.SCREENTONE : 0);
    }

    // Write 20-byte Curve Record Header
    view.setUint32(offset, pointCount, true);
    view.setUint8(offset + 4, brushId & 0xff);
    view.setUint8(offset + 5, rgba[0] & 0xff);
    view.setUint8(offset + 6, rgba[1] & 0xff);
    view.setUint8(offset + 7, rgba[2] & 0xff);
    view.setUint8(offset + 8, (rgba[3] ?? 255) & 0xff);
    view.setFloat32(offset + 9, radius, true);
    view.setUint32(offset + 13, flags >>> 0, true);
    view.setUint8(offset + 17, curve.reserved?.[0] ?? 0);
    view.setUint8(offset + 18, curve.reserved?.[1] ?? 0);
    view.setUint8(offset + 19, curve.reserved?.[2] ?? 0);
    offset += CURVE_HEADER_SIZE;

    // Drift-free integer accumulators
    let prevXInt = 0;
    let prevYInt = 0;
    let prevZInt = 0;
    let prevPInt = 0;

    for (let i = 0; i < pointCount; i++) {
      let x, y, z, p, nx, ny, nz;

      if (hasPointsArray) {
        const pt = curve.points[i];
        [x, y, z] = pt.position;
        p = pt.pressure ?? 1.0;
        [nx, ny, nz] = pt.normal ?? [0, 1, 0];
      } else {
        const i3 = i * 3;
        x = curve.typedArrays.positions[i3];
        y = curve.typedArrays.positions[i3 + 1];
        z = curve.typedArrays.positions[i3 + 2];
        p = curve.typedArrays.pressures ? curve.typedArrays.pressures[i] : 1.0;
        nx = curve.typedArrays.normals ? curve.typedArrays.normals[i3] : 0;
        ny = curve.typedArrays.normals ? curve.typedArrays.normals[i3 + 1] : 1;
        nz = curve.typedArrays.normals ? curve.typedArrays.normals[i3 + 2] : 0;
      }

      const targetXInt = Math.round(x * COORD_SCALE);
      const targetYInt = Math.round(y * COORD_SCALE);
      const targetZInt = Math.round(z * COORD_SCALE);

      const dx = targetXInt - prevXInt;
      const dy = targetYInt - prevYInt;
      const dz = targetZInt - prevZInt;

      if (
        dx < -2147483648 || dx > 2147483647 ||
        dy < -2147483648 || dy > 2147483647 ||
        dz < -2147483648 || dz > 2147483647
      ) {
        throw new PaperRocketsFormatError(
          `Coordinate delta overflow at curve ${c}, point ${i}: exceeds Int32 fixed-point range`,
          'ERR_DELTA_OVERFLOW'
        );
      }

      prevXInt = targetXInt;
      prevYInt = targetYInt;
      prevZInt = targetZInt;

      const clampedP = p < 0.0 ? 0.0 : p > 1.0 ? 1.0 : p;
      const targetPInt = Math.round(clampedP * PRESSURE_SCALE);
      const dp = targetPInt - prevPInt;
      prevPInt = targetPInt;

      const qNx = Math.max(-32767, Math.min(32767, Math.round(nx * NORMAL_SCALE)));
      const qNy = Math.max(-32767, Math.min(32767, Math.round(ny * NORMAL_SCALE)));
      const qNz = Math.max(-32767, Math.min(32767, Math.round(nz * NORMAL_SCALE)));

      view.setInt32(offset, dx, true);
      view.setInt32(offset + 4, dy, true);
      view.setInt32(offset + 8, dz, true);
      view.setInt16(offset + 12, dp, true);
      view.setInt16(offset + 14, qNx, true);
      view.setInt16(offset + 16, qNy, true);
      view.setInt16(offset + 18, qNz, true);
      offset += POINT_RECORD_SIZE;
    }
  }

  const compressedPayload = lz4CompressBlock(rawBuffer);
  const groupOut = new Uint8Array(8 + compressedPayload.byteLength);
  const groupHeaderView = new DataView(groupOut.buffer);
  groupHeaderView.setUint32(0, blockMagic >>> 0, true);
  groupHeaderView.setUint32(4, uncompressedSize >>> 0, true);
  groupOut.set(compressedPayload, 8);

  return groupOut;
}

/* ========================================================================== *
 * 4. PUBLIC API: parsePaperRocketsFile & exportPaperRocketsFile                        *
 * ========================================================================== */

/**
 * Parses a `.rockets` / `.rockets` binary container into structured JavaScript scene data.
 *
 * @param {ArrayBuffer|Uint8Array} inputBuffer - Raw `.rockets` file bytes
 * @param {object} [options]
 * @param {object} [options.fflate] - Optional `fflate` module instance for ZIP decompression
 * @returns {Promise<{
 *   header: {
 *     magic: string,
 *     version: number,
 *     dateCreated: number,
 *     dateModified: number,
 *     dateCreatedISO: string,
 *     dateModifiedISO: string,
 *     title: string,
 *     zipOffset: number
 *   },
 *   entry: object,
 *   stageProps: object,
 *   groups: Record<string, { blockMagic: number, curves: Array<object> }>
 * }>}
 */
export async function parsePaperRocketsFile(inputBuffer, options = {}) {
  let bytes;
  if (inputBuffer instanceof ArrayBuffer) {
    bytes = new Uint8Array(inputBuffer);
  } else if (ArrayBuffer.isView(inputBuffer)) {
    bytes = new Uint8Array(inputBuffer.buffer, inputBuffer.byteOffset, inputBuffer.byteLength);
  } else {
    throw new PaperRocketsFormatError(
      'Expected inputBuffer to be an ArrayBuffer or TypedArray view',
      'ERR_INVALID_ARGUMENT'
    );
  }

  if (bytes.byteLength < FTHR_FIXED_HEADER_SIZE) {
    throw new PaperRocketsFormatError(
      `File truncated: expected at least ${FTHR_FIXED_HEADER_SIZE} bytes, got ${bytes.byteLength}`,
      'ERR_TRUNCATED_HEADER',
      0
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // 1. Validate "FTHR" Magic (0x46544852 big-endian)
  if (
    bytes[0] !== FTHR_MAGIC_BYTES[0] ||
    bytes[1] !== FTHR_MAGIC_BYTES[1] ||
    bytes[2] !== FTHR_MAGIC_BYTES[2] ||
    bytes[3] !== FTHR_MAGIC_BYTES[3]
  ) {
    const actualHex = `0x${view.getUint32(0, false).toString(16).padStart(8, '0').toUpperCase()}`;
    throw new PaperRocketsFormatError(
      `Invalid magic identifier: expected "FTHR" (0x46544852), got ${actualHex}`,
      'ERR_MAGIC_MISMATCH',
      0
    );
  }

  // 2. Validate Version (Byte 4 == 2)
  const version = view.getUint8(4);
  if (version !== FTHR_VERSION) {
    throw new PaperRocketsFormatError(
      `Unsupported .rockets container version (${version}); expected version ${FTHR_VERSION}`,
      'ERR_UNSUPPORTED_VERSION',
      4
    );
  }

  // 3. Extract Timestamps (Bytes 12..15 & 16..19)
  const dateCreated = view.getUint32(12, true);
  const dateModified = view.getUint32(16, true);

  // 4. Extract Project Title (Bytes 28..31 length L, Bytes 32..32+L-1 UTF-8 string)
  const titleByteLength = view.getUint32(28, true);
  const zipOffset = FTHR_FIXED_HEADER_SIZE + titleByteLength;

  if (zipOffset > bytes.byteLength) {
    throw new PaperRocketsFormatError(
      `Project title length (${titleByteLength} bytes) exceeds total file size (${bytes.byteLength} bytes)`,
      'ERR_TRUNCATED_HEADER',
      28
    );
  }

  let title;
  try {
    title = textDecoder.decode(bytes.subarray(FTHR_FIXED_HEADER_SIZE, zipOffset));
  } catch (err) {
    throw new PaperRocketsFormatError(
      `Malformed UTF-8 sequence in project title: ${err.message}`,
      'ERR_INVALID_UTF8_TITLE',
      FTHR_FIXED_HEADER_SIZE
    );
  }

  // 5. Unpack PKZIP Payload from Offset (32 + L) to EOF
  const zipPayload = bytes.subarray(zipOffset);
  const zipEntries = await unpackZipContainer(zipPayload, options.fflate);

  // 6. Parse entry.json and stageProps.json
  const entryRaw = zipEntries.get('entry.json');
  if (!entryRaw) {
    throw new PaperRocketsFormatError(
      'Missing required "entry.json" descriptor inside ZIP payload',
      'ERR_MISSING_ENTRY_JSON',
      zipOffset
    );
  }

  const stagePropsRaw = zipEntries.get('stageProps.json');
  if (!stagePropsRaw) {
    throw new PaperRocketsFormatError(
      'Missing required "stageProps.json" descriptor inside ZIP payload',
      'ERR_MISSING_STAGE_PROPS_JSON',
      zipOffset
    );
  }

  let entry;
  let stageProps;
  try {
    entry = JSON.parse(textDecoder.decode(entryRaw));
  } catch (err) {
    throw new PaperRocketsFormatError(`Corrupt JSON in "entry.json": ${err.message}`, 'ERR_INVALID_JSON');
  }

  try {
    stageProps = JSON.parse(textDecoder.decode(stagePropsRaw));
  } catch (err) {
    throw new PaperRocketsFormatError(
      `Corrupt JSON in "stageProps.json": ${err.message}`,
      'ERR_INVALID_JSON'
    );
  }

  // 7. Decompress and decode all `group/*` binary curve streams
  const groups = {};
  for (const [entryPath, blob] of zipEntries.entries()) {
    if (entryPath.startsWith('group/') && entryPath.length > 6) {
      const groupId = entryPath.slice(6);
      groups[groupId] = decodeGroupStream(blob, entryPath);
    }
  }

  return {
    header: {
      magic: 'FTHR',
      version,
      dateCreated,
      dateModified,
      dateCreatedISO: new Date(dateCreated * 1000).toISOString(),
      dateModifiedISO: new Date(dateModified * 1000).toISOString(),
      title,
      zipOffset,
    },
    entry,
    stageProps,
    groups,
  };
}

/**
 * Serializes scene data into a downloadable `.rockets` / `.rockets` binary container (`Uint8Array`).
 *
 * @param {object} sceneData
 * @param {object} [sceneData.header] - Optional header metadata (`title`, `dateCreated`, `dateModified`)
 * @param {object} sceneData.entry - Serializable object for `entry.json`
 * @param {object} [sceneData.stageProps={}] - Serializable object for `stageProps.json`
 * @param {Record<string, { blockMagic?: number, curves: Array<object> } | Array<object>>} sceneData.groups
 * @param {object} [options]
 * @param {object} [options.fflate] - Optional `fflate` module instance for ZIP compression
 * @returns {Promise<Uint8Array>}
 */
export async function exportPaperRocketsFile(sceneData, options = {}) {
  if (!sceneData || typeof sceneData !== 'object') {
    throw new PaperRocketsFormatError('sceneData must be a valid object', 'ERR_INVALID_SCENE_DATA');
  }
  if (!sceneData.entry || typeof sceneData.entry !== 'object') {
    throw new PaperRocketsFormatError(
      'sceneData.entry is required to serialize "entry.json"',
      'ERR_MISSING_ENTRY_JSON'
    );
  }

  const nowUnixSeconds = Math.floor(Date.now() / 1000);
  const title = sceneData.header?.title ?? sceneData.entry?.title ?? 'Untitled PaperRockets Project';
  const dateCreated = (sceneData.header?.dateCreated ?? nowUnixSeconds) >>> 0;
  const dateModified = (sceneData.header?.dateModified ?? nowUnixSeconds) >>> 0;

  // 1. Build ZIP archive entries
  const zipFiles = new Map();
  zipFiles.set('entry.json', textEncoder.encode(JSON.stringify(sceneData.entry, null, 2)));
  zipFiles.set(
    'stageProps.json',
    textEncoder.encode(JSON.stringify(sceneData.stageProps ?? {}, null, 2))
  );

  const groupsInput = sceneData.groups ?? {};
  for (const [groupKey, groupData] of Object.entries(groupsInput)) {
    const cleanKey = groupKey.startsWith('group/') ? groupKey.slice(6) : groupKey;
    const curves = Array.isArray(groupData) ? groupData : groupData.curves;
    const blockMagic = Array.isArray(groupData)
      ? DEFAULT_GROUP_MAGIC
      : groupData.blockMagic ?? DEFAULT_GROUP_MAGIC;

    const encodedGroup = encodeGroupStream(curves, blockMagic);
    zipFiles.set(`group/${cleanKey}`, encodedGroup);
  }

  const zipContainerBytes = await packZipContainer(zipFiles, options.fflate);

  // 2. Construct 32 + L byte FTHR Binary Container Envelope
  const titleBytes = textEncoder.encode(title);
  const L = titleBytes.byteLength;
  const headerLength = FTHR_FIXED_HEADER_SIZE + L;

  const output = new Uint8Array(headerLength + zipContainerBytes.byteLength);
  const view = new DataView(output.buffer);

  // Bytes 0-3: Magic "FTHR"
  output.set(FTHR_MAGIC_BYTES, 0);
  // Byte 4: Version = 2
  view.setUint8(4, FTHR_VERSION);
  // Bytes 5-11: 7 bytes zero padding (TypedArray is zero-initialized)
  // Bytes 12-15: dateCreated (Uint32 LE)
  view.setUint32(12, dateCreated, true);
  // Bytes 16-19: dateModified (Uint32 LE)
  view.setUint32(16, dateModified, true);
  // Bytes 20-27: 8 bytes zero padding (TypedArray is zero-initialized)
  // Bytes 28-31: Project Title UTF-8 Byte Length L (Uint32 LE)
  view.setUint32(28, L, true);
  // Bytes 32..(32 + L - 1): UTF-8 Project Title
  output.set(titleBytes, FTHR_FIXED_HEADER_SIZE);
  // Offset (32 + L)..EOF: Standard PKZIP 2.0 Container
  output.set(zipContainerBytes, headerLength);

  return output;
}

export const PaperRocketsSerializer = {
  serialize: exportPaperRocketsFile,
  deserialize: parsePaperRocketsFile,
  exportFile: exportPaperRocketsFile,
  parseFile: parsePaperRocketsFile,
};
