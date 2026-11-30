import { describe, expect, it } from 'vitest';
import { fitCellFor } from '../src/scripts/board/layout';

describe('fitCellFor: a shared board shrinks instead of being cropped', () => {
  it('fits a 640 × 360 drawing on a 390 px phone at dpr 2', () => {
    const cell = fitCellFor(8, 640, 360, 390, 844, 2);
    expect(cell).toBe(0.5);
    expect(640 * cell).toBeLessThanOrEqual(390);
    expect(360 * cell).toBeLessThanOrEqual(844);
  });

  it('keeps the board cell when the drawing already fits', () => {
    expect(fitCellFor(8, 82, 63, 390, 844, 2)).toBe(4.5);
    expect(fitCellFor(8, 82, 63, 1280, 800, 1)).toBe(8);
  });

  it('never goes below one device pixel', () => {
    expect(fitCellFor(8, 10_000, 10_000, 390, 844, 2)).toBe(0.5);
    expect(fitCellFor(8, 10_000, 10_000, 390, 844, 1)).toBe(1);
  });

  it('leaves the cell alone on an invalid size', () => {
    expect(fitCellFor(8, 0, 10, 390, 844, 2)).toBe(8);
    expect(fitCellFor(8, 10, 10, 390, 844, 0)).toBe(8);
  });
});
