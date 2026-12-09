import { defineModule, Simulation } from '@game/sim';
import { timeModule } from '@game/time';
import { describe, expect, it } from 'vitest';
import { offsetSteps } from './hex';
import { levelPad, type PadGround } from './pad';
import { worldModule, type WorldService } from './world';

/** A small map in a plain array, with chosen tiles fixed. */
function ground(size: number, heightAt: (col: number, row: number) => number, fixed = new Set<string>()) {
  const h = new Int16Array(size * size);
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++) h[row * size + col] = heightAt(col, row);
  const writes: string[] = [];
  const g: PadGround = {
    height: (c, r) => h[r * size + c]!,
    setHeight: (c, r, v) => {
      writes.push(`${c},${r}=${v}`);
      h[r * size + c] = v;
    },
    fixed: (c, r) => c < 0 || r < 0 || c >= size || r >= size || fixed.has(`${c},${r}`),
  };
  return { g, h, writes, at: (c: number, r: number) => h[r * size + c]! };
}

const ring1 = (col: number, row: number) => offsetSteps(row).map(([dc, dr]) => [col + dc, row + dr] as const);

describe('levelPad', () => {
  it('levels the tile and its six neighbours to their rounded average', () => {
    // A slope rising one step per column.
    const { g, at } = ground(16, (col) => col);
    const level = levelPad(g, 8, 8);
    // Centre 8, neighbours 9, 8, 7, 7, 7, 8 (even row): 54 / 7 = 7.71 -> 8.
    expect(level).toBe(8);
    expect(at(8, 8)).toBe(8);
    for (const [c, r] of ring1(8, 8)) expect(at(c, r)).toBe(8);
  });

  it('eases the next ring halfway to the pad, rounding towards it', () => {
    const { g, at } = ground(16, (col) => col * 3);
    const level = levelPad(g, 8, 8);
    expect(at(10, 8)).toBe(level + Math.trunc((30 - level) / 2));
    expect(at(6, 8)).toBe(level + Math.trunc((18 - level) / 2));
    // Three steps out nothing moves.
    expect(at(11, 8)).toBe(33);
    expect(at(5, 8)).toBe(15);
  });

  it('leaves fixed tiles alone and keeps them out of the average', () => {
    const fixed = new Set(['9,8']);
    const { g, at } = ground(16, (col, row) => (col === 9 && row === 8 ? 40 : 4), fixed);
    expect(levelPad(g, 8, 8)).toBe(4);
    expect(at(9, 8)).toBe(40);
    for (const [c, r] of ring1(8, 8)) if (!(c === 9 && r === 8)) expect(at(c, r)).toBe(4);
  });

  it('works at the map edge', () => {
    const { g, at } = ground(8, (col, row) => col + row);
    const level = levelPad(g, 0, 0);
    expect(at(0, 0)).toBe(level);
    expect(at(1, 0)).toBe(level);
    expect(at(0, 1)).toBe(level);
  });

  it('rounds halves up, negative heights too', () => {
    // Centre 0 and six neighbours: 3 at -1 and 3 at 0 on an even row → -3/7 → 0; all -1 → -1.
    const { g } = ground(8, () => -1);
    expect(levelPad(g, 4, 4)).toBe(-1);
    const two = ground(8, (col) => (col >= 4 ? 1 : 0));
    // 4,4 even row neighbours: (5,4)=1 (4,3)=1 (3,3)=0 (3,4)=0 (3,5)=0 (4,5)=1, centre 1: 4/7 -> 1.
    expect(levelPad(two.g, 4, 4)).toBe(1);
  });

  it('gives the same writes for the same ground', () => {
    const a = ground(16, (col, row) => (col * 7 + row * 3) % 11);
    const b = ground(16, (col, row) => (col * 7 + row * 3) % 11);
    levelPad(a.g, 7, 9);
    levelPad(b.g, 7, 9);
    expect(a.writes).toEqual(b.writes);
    expect([...a.h]).toEqual([...b.h]);
  });
});

/** A real generated world, its service, and a sloped tile that takes a building. */
function slopedWorld() {
  const service: { world?: WorldService } = {};
  const grab = defineModule({
    id: 'grab',
    needs: ['world'],
    defaults: {},
    init: (ctx) => void (service.world = ctx.service('world')),
    hash: () => {},
  });
  const sim = new Simulation({
    seed: 3,
    modules: [timeModule, worldModule, grab],
    config: [{ world: { widthChunks: 2, heightChunks: 2 } }],
  });
  const world = service.world!;
  const height = world.layers.denseLayer('height');
  for (let row = 4; row < 120; row++) {
    for (let col = 4; col < 120; col++) {
      if (world.canBuild(col, row, 'building') !== null) continue;
      const h = height.get(col, row);
      if (ring1(col, row).some(([c, r]) => height.get(c, r) !== h)) return { sim, world, height, col, row };
    }
  }
  throw new Error('No sloped building spot on the test map');
}

describe('World.occupy levels the ground', () => {
  it('turns the footprint into one flat pad', () => {
    const { world, height, col, row } = slopedWorld();
    expect(world.occupy(col, row)).toBeGreaterThanOrEqual(0);
    const pad = height.get(col, row);
    for (const [c, r] of ring1(col, row)) expect(height.get(c, r)).toBe(pad);
  });

  it('changes the state hash, the same way every time', () => {
    const a = slopedWorld();
    const b = slopedWorld();
    const before = a.sim.hash();
    a.world.occupy(a.col, a.row);
    b.world.occupy(b.col, b.row);
    expect(a.sim.hash()).not.toBe(before);
    expect(a.sim.hash()).toBe(b.sim.hash());
  });

  it("keeps a neighbouring building's pad", () => {
    const { world, height, col, row } = slopedWorld();
    world.occupy(col, row);
    const first = [[col, row], ...ring1(col, row)].map(([c, r]) => height.get(c!, r!));
    // Three columns east: its walls touch the first building's walls.
    for (let dc = 3; dc < 8; dc++) {
      if (world.canBuild(col + dc, row, 'building') !== null) continue;
      world.occupy(col + dc, row);
      break;
    }
    expect([[col, row], ...ring1(col, row)].map(([c, r]) => height.get(c!, r!))).toEqual(first);
  });
});

describe('levelPad with cliffs', () => {
  it('leaves a cliff in the ring beyond the pad alone', () => {
    const heights = new Map<string, number>();
    const k = (c: number, r: number) => `${c},${r}`;
    // Flat at 0 up to column 12, a plateau 9 high from column 13.
    const ground = {
      height: (c: number, r: number) => heights.get(k(c, r)) ?? (c >= 13 ? 9 : 0),
      setHeight: (c: number, r: number, h: number) => void heights.set(k(c, r), h),
      fixed: () => false,
    };
    for (let c = 8; c <= 12; c++) heights.set(k(c, 10), c === 12 ? 2 : 1);
    levelPad(ground, 10, 10, 4);
    // Column 12 is two steps from the pad and stands at the cliff: it keeps its height.
    expect(ground.height(12, 10)).toBe(2);
    expect(ground.height(13, 10)).toBe(9);
  });
});
