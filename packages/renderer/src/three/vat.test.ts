import { describe, expect, it } from 'vitest';
import { clipFrame, type VatClip } from './vat';

const clip = (loop: boolean): VatClip => ({ name: 'c', firstRow: 10, frames: 8, fps: 20, loop });
const at = (loop: boolean, phase: number) => clipFrame(clip(loop), phase, { row0: 0, row1: 0, frac: 0 });

describe('clipFrame', () => {
  it('goes round in a loop, the last row blending into the first', () => {
    expect(at(true, 0)).toEqual({ row0: 10, row1: 11, frac: 0 });
    expect(at(true, 3.9375)).toEqual({ row0: 17, row1: 10, frac: 0.5 });
  });

  it('plays a one-off clip once and holds its last row', () => {
    expect(at(false, 0)).toEqual({ row0: 10, row1: 11, frac: 0 });
    expect(at(false, 0.5)).toEqual({ row0: 13, row1: 14, frac: 0.5 });
    expect(at(false, 1)).toEqual({ row0: 17, row1: 17, frac: 0 });
    expect(at(false, 7.3)).toEqual({ row0: 17, row1: 17, frac: 0 });
  });
});
