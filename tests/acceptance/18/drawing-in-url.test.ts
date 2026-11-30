// Acceptance tests for issue #18: a drawing travels in the URL and is recreated on opening.
//
// Public contract the implementation must provide, in src/scripts/board/share.ts:
//   MAX_DRAWING_CODE_LENGTH            longest accepted code, in characters (between 1100 and 8000)
//   encodeDrawing(world)               → URL-safe code ([A-Za-z0-9_-] only) of the world's size and live cells
//   decodeDrawing(code)                → World, or null for anything corrupted or too long; never throws
//   shareUrl(pageUrl, world)           → pageUrl with the drawing in the hash (#d=<code>); path and query kept
//   initialWorldFromUrl(url)           → World recreated from such a link, or null when the board must start
//                                        normally (no drawing, corrupted, too long, malformed URL); never throws
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorld, type World } from '../../../src/scripts/board/life';

// Loaded lazily so that, before the feature exists, every test fails on its own with a clear reason
// instead of the whole file failing to import.
const SHARE_MODULE = '../../../src/scripts/board/share';
const share: Partial<{
  MAX_DRAWING_CODE_LENGTH: number;
  decodeDrawing: (code: string) => World | null;
  encodeDrawing: (world: World) => string;
  initialWorldFromUrl: (url: string) => World | null;
  shareUrl: (pageUrl: string, world: World) => string;
}> = await import(/* @vite-ignore */ SHARE_MODULE).catch(() => ({}));
const need = <K extends keyof typeof share>(name: K): NonNullable<(typeof share)[K]> => {
  const value = share[name];
  if (value === undefined) throw new Error(`src/scripts/board/share.ts does not export ${String(name)}`);
  return value as NonNullable<(typeof share)[K]>;
};
const encodeDrawing = (world: World) => need('encodeDrawing')(world);
const decodeDrawing = (code: string) => need('decodeDrawing')(code);
const shareUrl = (pageUrl: string, world: World) => need('shareUrl')(pageUrl, world);
const initialWorldFromUrl = (url: string) => need('initialWorldFromUrl')(url);
const MAX_DRAWING_CODE_LENGTH = share.MAX_DRAWING_CODE_LENGTH ?? Number.NaN;

/** Seeded generator: the tests depend on neither Math.random nor the clock. */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const worldWith = (w: number, h: number, density: number, seed: number): World => {
  const world = createWorld(w, h);
  const rnd = rng(seed);
  for (let i = 0; i < w * h; i++) world.cells[i] = rnd() < density ? 1 : 0;
  return world;
};

const PAGE = 'https://sliiz.com/en/';
const sameBoard = (a: World | null, b: World) => {
  expect(a).not.toBeNull();
  expect(a!.w).toBe(b.w);
  expect(a!.h).toBe(b.h);
  expect(Array.from(a!.cells)).toEqual(Array.from(b.cells));
};

afterEach(() => vi.restoreAllMocks());

describe('#18 a shared link starts the board with exactly the shared drawing', () => {
  it('recreates the same live cells on the same grid, on a landscape board (150 × 41)', () => {
    const world = worldWith(150, 41, 0.3, 1);
    sameBoard(decodeDrawing(encodeDrawing(world)), world);
  });

  it('recreates the same live cells on a phone-sized board (82 × 63)', () => {
    const world = worldWith(82, 63, 0.3, 2);
    sameBoard(decodeDrawing(encodeDrawing(world)), world);
  });

  it('keeps a grid whose size is not a multiple of 8, and a 1 × 1 board', () => {
    for (const [w, h, seed] of [[13, 7, 3], [1, 1, 4], [9, 1, 5], [1, 9, 6], [101, 37, 7]] as const) {
      const world = worldWith(w, h, 0.5, seed);
      sameBoard(decodeDrawing(encodeDrawing(world)), world);
    }
  });

  it('keeps an empty board, a full board and a single cell in the last corner', () => {
    const empty = createWorld(40, 20);
    const full = worldWith(40, 20, 1, 8);
    const corner = createWorld(40, 20);
    corner.cells[40 * 20 - 1] = 1;
    for (const world of [empty, full, corner]) sameBoard(decodeDrawing(encodeDrawing(world)), world);
  });

  it('is the same code for the same drawing, whatever the age of the cells', () => {
    const a = worldWith(60, 30, 0.2, 9);
    const b = worldWith(60, 30, 0.2, 9);
    b.age.fill(7);
    expect(encodeDrawing(a)).toBe(encodeDrawing(b));
    expect(encodeDrawing(a)).not.toBe(encodeDrawing(worldWith(60, 30, 0.2, 10)));
  });

  it('writes a code that survives a URL untouched: only letters, digits, "-" and "_"', () => {
    for (const seed of [11, 12, 13]) expect(encodeDrawing(worldWith(150, 41, 0.4, seed))).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('stays compact for a sparse drawing and always fits in a link, even for a full-size dense board', () => {
    expect(need('MAX_DRAWING_CODE_LENGTH')).toBeGreaterThanOrEqual(1100);
    expect(MAX_DRAWING_CODE_LENGTH).toBeLessThanOrEqual(8000);
    const sparse = worldWith(150, 41, 0.02, 14);
    expect(encodeDrawing(sparse).length).toBeLessThan((150 * 41) / 8);
    const dense = worldWith(150, 41, 0.5, 15);
    expect(encodeDrawing(dense).length).toBeLessThanOrEqual(MAX_DRAWING_CODE_LENGTH);
  });

  it('puts the drawing in the hash of the page address and leaves path and query alone', () => {
    const world = worldWith(82, 63, 0.25, 16);
    const url = new URL(shareUrl('https://sliiz.com/en/?utm=x', world));
    expect(url.origin + url.pathname).toBe('https://sliiz.com/en/');
    expect(url.searchParams.get('utm')).toBe('x');
    expect(url.hash.length).toBeGreaterThan(1);
  });

  it('opening the shared link on another device or browser rebuilds the same board', () => {
    const world = worldWith(150, 41, 0.35, 17);
    const link = shareUrl(PAGE, world);
    // "another device": only the link string crosses over, nothing else is shared
    sameBoard(initialWorldFromUrl(String(link)), world);
    // and the board is its own copy, ready to run: painting it does not touch the original
    const opened = initialWorldFromUrl(String(link))!;
    opened.cells[0] = opened.cells[0] ? 0 : 1;
    expect(opened.cells[0]).not.toBe(world.cells[0]);
  });

  it('opens the same board whether the link is French or English', () => {
    const world = worldWith(82, 63, 0.3, 18);
    for (const page of ['https://sliiz.com/', 'https://sliiz.com/en/']) sameBoard(initialWorldFromUrl(shareUrl(page, world)), world);
  });

  it('starts the usual way when the page is opened without a drawing', () => {
    expect(initialWorldFromUrl(PAGE)).toBeNull();
    expect(initialWorldFromUrl(PAGE + '#')).toBeNull();
    expect(initialWorldFromUrl(PAGE + '#contact')).toBeNull();
    expect(initialWorldFromUrl(PAGE + '?d=1')).toBeNull();
  });

  it('is wired to the board: the board script asks for the drawing of the page address on load', () => {
    const source = readFileSync('src/scripts/board/index.ts', 'utf8');
    expect(source).toMatch(/from\s+['"]\.\/share['"]/);
    expect(source).toMatch(/initialWorldFromUrl\s*\(\s*(window\.)?location\.href\s*\)/);
  });
});

describe('#18 a corrupted or too long link starts the site normally, with no visible error', () => {
  const valid = () => encodeDrawing(worldWith(150, 41, 0.3, 21));

  it('rejects a code cut short, whatever the length that is left', () => {
    const code = valid();
    for (const keep of [0, 1, 2, 5, Math.floor(code.length / 2), code.length - 3, code.length - 1]) {
      expect(decodeDrawing(code.slice(0, keep)), `kept ${keep} of ${code.length}`).toBeNull();
    }
  });

  it('never shows a different board for a code with one altered character', () => {
    const world = worldWith(82, 63, 0.3, 22);
    const code = encodeDrawing(world);
    const rnd = rng(23);
    for (let n = 0; n < 40; n++) {
      const at = Math.floor(rnd() * code.length);
      const swap = code[at] === 'A' ? 'B' : 'A';
      const altered = code.slice(0, at) + swap + code.slice(at + 1);
      const decoded = decodeDrawing(altered);
      if (decoded !== null) sameBoard(decoded, world);
    }
  });

  it('rejects characters that cannot belong to a code', () => {
    const code = valid();
    for (const bad of ['%', '+', '/', '=', ' ', '!', 'é', '\u0000', '<script>']) {
      expect(decodeDrawing(code.slice(0, 10) + bad + code.slice(10)), JSON.stringify(bad)).toBeNull();
    }
    expect(decodeDrawing('')).toBeNull();
    expect(decodeDrawing('???')).toBeNull();
    expect(decodeDrawing('not a drawing at all')).toBeNull();
  });

  it('rejects a code longer than the limit without trying to read it', () => {
    expect(decodeDrawing('A'.repeat(MAX_DRAWING_CODE_LENGTH + 1))).toBeNull();
    expect(decodeDrawing('A'.repeat(1_000_000))).toBeNull();
    const padded = valid() + 'A'.repeat(MAX_DRAWING_CODE_LENGTH);
    expect(decodeDrawing(padded)).toBeNull();
  });

  it('rejects random noise of any length and never throws', () => {
    const rnd = rng(24);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    for (let n = 0; n < 200; n++) {
      const length = 1 + Math.floor(rnd() * 600);
      let noise = '';
      for (let i = 0; i < length; i++) noise += alphabet[Math.floor(rnd() * alphabet.length)];
      expect(() => decodeDrawing(noise)).not.toThrow();
      expect(decodeDrawing(noise), noise.slice(0, 20)).toBeNull();
    }
  });

  it('falls back to the normal start for a corrupted, truncated, oversized or malformed link', () => {
    const code = valid();
    const links = [
      `${PAGE}#d=${code.slice(0, 40)}`,
      `${PAGE}#d=${code}%ZZ`,
      `${PAGE}#d=`,
      `${PAGE}#d=${'A'.repeat(MAX_DRAWING_CODE_LENGTH + 1)}`,
      `${PAGE}#d=${'A'.repeat(500_000)}`,
      `${PAGE}#d=${encodeURIComponent('<img src=x onerror=alert(1)>')}`,
      '',
      'not a url',
      'https://',
      '//sliiz.com/#d=abc',
    ];
    for (const link of links) {
      expect(() => initialWorldFromUrl(link), link.slice(0, 60)).not.toThrow();
      expect(initialWorldFromUrl(link), link.slice(0, 60)).toBeNull();
    }
  });

  it('makes no noise: no exception, no console error or warning, on any bad link', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const code = valid();
    for (const link of [`${PAGE}#d=${code.slice(0, 40)}`, `${PAGE}#d=${'Z'.repeat(20_000)}`, `${PAGE}#d=%%%`, 'not a url']) {
      expect(initialWorldFromUrl(link)).toBeNull();
    }
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('still opens a good link after a bad one: nothing is left in a broken state', () => {
    const world = worldWith(82, 63, 0.3, 25);
    expect(initialWorldFromUrl(`${PAGE}#d=garbage`)).toBeNull();
    sameBoard(initialWorldFromUrl(shareUrl(PAGE, world)), world);
  });
});
