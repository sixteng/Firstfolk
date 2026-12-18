import { describe, expect, it } from 'vitest';
import { extensionVariant } from './entities';

describe('extension variants', () => {
  it('gives a tile and slot the same variant every time, within range', () => {
    for (let k = 0; k < 4; k++) {
      const v = extensionVariant(120, 340, k, 4);
      expect(v).toBe(extensionVariant(120, 340, k, 4));
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(4);
    }
    expect(extensionVariant(120, 340, 2, 1)).toBe(0);
  });

  it('spreads the variants evenly, and differs between slots of one building', () => {
    const count = [0, 0, 0, 0];
    let alike = 0;
    for (let col = 0; col < 40; col++)
      for (let row = 0; row < 40; row++) {
        const a = extensionVariant(col, row, 0, 4);
        count[a]!++;
        if (a === extensionVariant(col, row, 1, 4)) alike++;
      }
    for (const n of count) expect(n).toBeGreaterThan(300);
    expect(alike).toBeLessThan(560);
  });
});
