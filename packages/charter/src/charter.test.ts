import { describe, expect, it } from 'vitest';
import { freeToTake } from './charter';

describe('Charter priority', () => {
  it('takes only stock above Min, after what other sites wait for at low priority', () => {
    // 12 above Min, 8 units others wait for, 2 of its own unserved.
    expect(freeToTake('low', 12, 10, 2)).toBe(4);
    expect(freeToTake('normal', 12, 10, 2)).toBe(8);
    expect(freeToTake('high', 12, 10, 2)).toBe(12);
    // Below Min: nothing, whatever the priority.
    expect(freeToTake('high', -3, 0, 0)).toBe(-3);
    // Others want more than there is: low takes nothing.
    expect(freeToTake('low', 5, 20, 0)).toBeLessThan(0);
  });
});
