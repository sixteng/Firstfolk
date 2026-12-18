import baseMod from '@game/mod-base/mod.json';
import { CHUNK_SHIFT, CHUNK_SIZE, chunkData, hexDistance, offsetToAxial, type WorldState } from '@game/world';
import { describe, expect, it } from 'vitest';
import { createGameSim } from './createGameSim';

const small = {
  id: 'small-map',
  version: '0.0.0',
  title: 'Smaller map',
  dependencies: ['base'],
  config: { world: { widthChunks: 32, heightChunks: 32 } },
};

/** The surface hints of iron within `reach` tiles of the first start, as the renderer gets them. */
function ironHints(seed: number, reach: number) {
  const { sim } = createGameSim(seed, [small]);
  const world = sim.stateOf<WorldState>('world');
  const [start] = world.starts;
  const { deposits, terrains } = baseMod.config.world;
  const iron = deposits.findIndex((d) => d.name === 'iron-ore');
  const here = offsetToAxial(start!.col, start!.row);
  const out: { col: number; row: number; d: number; terrain: number }[] = [];
  const at = (v: number) => v >> CHUNK_SHIFT;
  for (let cr = at(start!.row - reach); cr <= at(start!.row + reach); cr++)
    for (let cc = at(start!.col - reach); cc <= at(start!.col + reach); cc++) {
      const chunk = chunkData(world, cr * 32 + cc);
      for (let k = 0; k < chunk.hints.length; k += 2) {
        if (chunk.hints[k + 1] !== iron) continue;
        const local = chunk.hints[k]!;
        const col = cc * CHUNK_SIZE + (local & (CHUNK_SIZE - 1));
        const row = cr * CHUNK_SIZE + (local >> CHUNK_SHIFT);
        const d = hexDistance(here, offsetToAxial(col, row));
        if (d <= reach) out.push({ col, row, d, terrain: chunk.terrain![local]! });
      }
    }
  return { hints: out, mountain: terrains.indexOf('mountain') };
}

describe("a start's own iron", () => {
  it('always shows on the surface within 30 tiles, on rock a prospector searches', () => {
    for (const seed of [1, 2, 3, 5, 7, 11]) {
      const { hints, mountain } = ironHints(seed, 30);
      expect(hints.length, `seed ${seed}`).toBeGreaterThan(0);
      for (const h of hints) expect(h.terrain, `seed ${seed}`).toBe(mountain);
    }
  }, 60_000);
});
