import { describe, expect, it } from 'vitest';
import { createWorld } from '../src/scripts/board/life';
import { MAX_DRAWING_CODE_LENGTH, decodeDrawing, encodeDrawing } from '../src/scripts/board/share';

const dense = (w: number, h: number, step: number): ReturnType<typeof createWorld> => {
  const world = createWorld(w, h);
  for (let i = 0; i < world.cells.length; i++) world.cells[i] = i % step === 0 ? 1 : 0;
  return world;
};

describe('the drawing code stays readable for dense boards', () => {
  it('round-trips a full 150 × 41 board under the length limit', () => {
    const world = createWorld(150, 41);
    world.cells.fill(1);
    const code = encodeDrawing(world);
    expect(code.length).toBeLessThanOrEqual(MAX_DRAWING_CODE_LENGTH);
    const back = decodeDrawing(code);
    expect(back).not.toBeNull();
    expect(Array.from(back!.cells)).toEqual(Array.from(world.cells));
  });

  it('round-trips a 50 %-full 150 × 41 board under the length limit', () => {
    const world = dense(150, 41, 2);
    const code = encodeDrawing(world);
    expect(code.length).toBeLessThanOrEqual(MAX_DRAWING_CODE_LENGTH);
    expect(Array.from(decodeDrawing(code)!.cells)).toEqual(Array.from(world.cells));
  });

  it('keeps the shorter encoding for a sparse board', () => {
    const world = dense(150, 41, 50);
    const code = encodeDrawing(world);
    expect(code.length).toBeLessThan((150 * 41) / 8);
    expect(Array.from(decodeDrawing(code)!.cells)).toEqual(Array.from(world.cells));
  });
});
