import { describe, expect, it } from 'vitest';
import { depotsWithPorters } from './kinds';

describe('porters by depot', () => {
  it('lists a network’s depots with their lodges, and leaves warehouses out', () => {
    const d = (id: number, network: number, type?: string, parent?: number) => ({
      id,
      network,
      staff: type ? 0 : 2,
      wanted: type ? 0 : 2,
      ...(type ? { type } : {}),
      ...(parent === undefined ? {} : { parent }),
    });
    const depots = [d(0, 0), d(1, 0), d(2, 0, 'warehouse', 0), d(3, 0, 'porter-lodge', 0), d(4, 1)];
    expect(depotsWithPorters(depots, 0).map((x) => x.id)).toEqual([0, 3, 1]);
  });
});
