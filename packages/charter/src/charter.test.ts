import { describe, expect, it } from 'vitest';
import { freeToTake } from './charter';

describe('Charter priority', () => {
  it('takes stock above the floor, after what other sites wait for at low priority', () => {
    // 12 above the floor, 8 units others wait for.
    expect(freeToTake('low', 12, 8)).toBe(4);
    expect(freeToTake('normal', 12, 8)).toBe(8);
    // Below the floor: nothing, except at high priority, which asks whatever the stock.
    expect(freeToTake('normal', -3, 0)).toBe(-3);
    expect(freeToTake('high', -3, 8)).toBeGreaterThan(0);
    // Others want more than there is: low takes nothing.
    expect(freeToTake('low', 5, 20)).toBeLessThan(0);
  });
});
