import { createWorld, type World } from './life';

/**
 * A drawing in a link: the board's size, the index of every live cell and a checksum.
 * The code only uses URL-safe characters and is meant to be short for a sparse board.
 */

/** Longest code accepted, in characters. A 50 % full 150 × 41 board stays well under it. */
export const MAX_DRAWING_CODE_LENGTH = 6000;

/** Guard against a header that would allocate an absurd board. */
const MAX_CELLS = 1_000_000;

const VERSION = 1;
const HEADER_LENGTH = 7;
const CHECKSUM_LENGTH = 4;
const MIN_BYTES = HEADER_LENGTH + CHECKSUM_LENGTH;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const CODE_PATTERN = /^[A-Za-z0-9_-]+$/;

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const toBase64Url = (bytes: Uint8Array): string => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const n = (a << 16) | (b << 8) | c;
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]!;
    if (i + 1 < bytes.length) out += ALPHABET[(n >> 6) & 63]!;
    if (i + 2 < bytes.length) out += ALPHABET[n & 63]!;
  }
  return out;
};

const fromBase64Url = (code: string): Uint8Array | null => {
  // a valid unpadded base64 length is never 1 more than a multiple of 4
  if (code.length % 4 === 1) return null;
  const bytes = new Uint8Array(Math.floor((code.length * 6) / 8));
  let at = 0;
  let bits = 0;
  let value = 0;
  for (const char of code) {
    const digit = ALPHABET.indexOf(char);
    if (digit < 0) return null;
    value = (value << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[at++] = (value >> bits) & 0xff;
    }
  }
  return bytes;
};

const writeVarint = (out: number[], value: number): void => {
  let rest = value;
  while (rest >= 0x80) {
    out.push((rest & 0x7f) | 0x80);
    rest = Math.floor(rest / 128);
  }
  out.push(rest);
};

/** `encodeDrawing` writes a URL-safe code for the world's size and live cells; the cells' age is ignored. */
export const encodeDrawing = (world: World): string => {
  const payload: number[] = [];
  let previous = -1;
  for (let i = 0; i < world.cells.length; i++) {
    if (!world.cells[i]) continue;
    writeVarint(payload, previous < 0 ? i : i - previous - 1);
    previous = i;
  }
  const total = HEADER_LENGTH + payload.length + CHECKSUM_LENGTH;
  const bytes = new Uint8Array(total);
  bytes[0] = VERSION;
  bytes[1] = (world.w >> 8) & 0xff;
  bytes[2] = world.w & 0xff;
  bytes[3] = (world.h >> 8) & 0xff;
  bytes[4] = world.h & 0xff;
  bytes[5] = (total >> 8) & 0xff;
  bytes[6] = total & 0xff;
  bytes.set(payload, HEADER_LENGTH);
  const checksum = crc32(bytes.subarray(0, total - CHECKSUM_LENGTH));
  bytes[total - 4] = (checksum >>> 24) & 0xff;
  bytes[total - 3] = (checksum >>> 16) & 0xff;
  bytes[total - 2] = (checksum >>> 8) & 0xff;
  bytes[total - 1] = checksum & 0xff;
  return toBase64Url(bytes);
};

/** `decodeDrawing` returns a fresh world, or null for anything truncated, altered or out of bounds. */
export const decodeDrawing = (code: string): World | null => {
  if (typeof code !== 'string' || code.length === 0 || code.length > MAX_DRAWING_CODE_LENGTH) return null;
  if (!CODE_PATTERN.test(code)) return null;
  const bytes = fromBase64Url(code);
  if (!bytes || bytes.length < MIN_BYTES) return null;
  if (bytes[0] !== VERSION) return null;
  const w = (bytes[1]! << 8) | bytes[2]!;
  const h = (bytes[3]! << 8) | bytes[4]!;
  const declared = (bytes[5]! << 8) | bytes[6]!;
  if (declared !== bytes.length) return null;
  const checksum = ((bytes[bytes.length - 4]! << 24) | (bytes[bytes.length - 3]! << 16) | (bytes[bytes.length - 2]! << 8) | bytes[bytes.length - 1]!) >>> 0;
  if (crc32(bytes.subarray(0, bytes.length - CHECKSUM_LENGTH)) !== checksum) return null;
  if (w === 0 || h === 0 || w * h > MAX_CELLS) return null;

  const world = createWorld(w, h);
  const end = bytes.length - CHECKSUM_LENGTH;
  let at = HEADER_LENGTH;
  let index = -1;
  while (at < end) {
    let shift = 0;
    let gap = 0;
    let byte: number;
    do {
      if (at >= end || shift > 28) return null;
      byte = bytes[at++]!;
      gap += (byte & 0x7f) * 2 ** shift;
      shift += 7;
    } while (byte & 0x80);
    index = index < 0 ? gap : index + gap + 1;
    if (index >= w * h) return null;
    world.cells[index] = 1;
  }
  return world;
};

/** Puts the drawing in the fragment, leaving the page's path and query alone. */
export const shareUrl = (pageUrl: string, world: World): string => {
  const url = new URL(pageUrl);
  url.hash = `d=${encodeDrawing(world)}`;
  return url.href;
};

/** The drawing of a shared link, or null when the board must start normally. */
export const initialWorldFromUrl = (url: string): World | null => {
  try {
    const parsed = new URL(url);
    if (!parsed.hash.startsWith('#d=')) return null;
    const code = decodeURIComponent(parsed.hash.slice(3));
    return decodeDrawing(code);
  } catch {
    return null;
  }
};
