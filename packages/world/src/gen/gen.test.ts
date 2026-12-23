import { Hasher } from '@game/sim';
import { describe, expect, it } from 'vitest';
import { offsetSteps } from '../hex';
import { CHUNK_SIZE, LayerRegistry } from '../layers';
import { generateChunk, startHasRoom, type ChunkGenInput } from './chunk';
import { fbm, hash2, valueNoise } from './noise';
import { buildPlan, CELL_LAND, CELL_OCEAN, MOUNTAIN_LEVEL, type Plan } from './plan';
import { GENERATED_TERRAINS, type GeneratedTerrain, type GenerationSettings } from './settings';

const SETTINGS: GenerationSettings = {
  planCellTiles: 16,
  waterPercent: 40,
  mountainPercent: 14,
  northMountainBias: 120,
  climateStrength: 100,
  riverThreshold: 60,
  lakeMinDepth: 3,
  mineralScarcity: 100,
  starts: 4,
  ruggedness: 100,
};

/** 2048 × 2048 tiles: 32 × 32 chunks, 128 × 128 plan cells. Big enough for real rivers. */
const SIZE = 2048;

const TERRAIN = Object.fromEntries(GENERATED_TERRAINS.map((t, i) => [t, i])) as Record<
  GeneratedTerrain,
  number
>;

function inputFor(seed: number, plan: Plan): ChunkGenInput {
  return {
    seed,
    plan,
    widthChunks: SIZE / CHUNK_SIZE,
    heightTiles: SIZE,
    terrain: TERRAIN,
    deposits: [
      {
        name: 'iron',
        terrains: ['mountain'],
        weight: 1,
        northBias: 100,
        nearWater: false,
        minAmount: 100,
        maxAmount: 200,
        minRadius: 1,
        maxRadius: 3,
      },
      {
        name: 'clay',
        terrains: ['grass', 'sand'],
        weight: 1,
        northBias: 0,
        nearWater: true,
        minAmount: 50,
        maxAmount: 80,
        minRadius: 1,
        maxRadius: 2,
      },
    ],
    depositTerrains: [[TERRAIN.mountain], [TERRAIN.grass, TERRAIN.sand]],
    mineralScarcity: 100,
    trees: { stages: 4, ticksPerStage: 100, reseedPercent: 50 },
    cliffStep: 4,
    startStonePercent: 100,
    ruggedness: 100,
  };
}

const plan = buildPlan(42, SIZE, SIZE, SETTINGS);

describe('noise', () => {
  it('is a pure function of its inputs', () => {
    expect(hash2(1, 2, 3)).toBe(hash2(1, 2, 3));
    expect(hash2(1, 2, 3)).not.toBe(hash2(1, 3, 2));
    expect(valueNoise(9, -17, 40, 4)).toBe(valueNoise(9, -17, 40, 4));
  });

  it('stays in range and is continuous', () => {
    let prev = fbm(5, 0, 0, 5, 4);
    for (let x = 1; x < 2000; x++) {
      const v = fbm(5, x, 7, 5, 4);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(65535);
      expect(Math.abs(v - prev)).toBeLessThan(12000);
      prev = v;
    }
  });
});

describe('plan', () => {
  it('gives the same map for the same seed and settings, and another for another seed', () => {
    expect(buildPlan(42, SIZE, SIZE, SETTINGS).digest).toBe(plan.digest);
    expect(buildPlan(43, SIZE, SIZE, SETTINGS).digest).not.toBe(plan.digest);
    expect(buildPlan(42, SIZE, SIZE, { ...SETTINGS, waterPercent: 30 }).digest).not.toBe(plan.digest);
  });

  it('puts about the configured share of the map under the sea, with ocean all round the edge', () => {
    const n = plan.w * plan.h;
    let below = 0;
    for (let c = 0; c < n; c++) if (plan.elev[c]! < 0) below++;
    expect(below / n).toBeGreaterThan(0.38);
    expect(below / n).toBeLessThan(0.42);
    for (let x = 0; x < plan.w; x++) {
      expect(plan.kind[x]).toBe(CELL_OCEAN);
      expect(plan.kind[(plan.h - 1) * plan.w + x]).toBe(CELL_OCEAN);
    }
  });

  it('drains every land cell downhill to the sea, without loops', () => {
    const n = plan.w * plan.h;
    // Cells whose way to the sea is already checked: a walk can stop there.
    // Plain checks and one expect at the end keep this fast (an expect per step took seconds).
    const drains = new Uint8Array(n);
    const problems: string[] = [];
    let rivers = 0;
    for (let c = 0; c < n; c++) {
      if (plan.kind[c] === CELL_OCEAN) continue;
      if (plan.river[c]) rivers++;
      const path: number[] = [];
      let at = c;
      while (plan.kind[at] !== CELL_OCEAN && !drains[at]) {
        const next = plan.receiver[at]!;
        if (next < 0) problems.push(`cell ${at} has no receiver`);
        else if (plan.filled[next]! > plan.filled[at]!) problems.push(`cell ${at} drains uphill to ${next}`);
        else if (path.length >= n) problems.push(`cell ${c} loops`);
        else {
          path.push(at);
          at = next;
          continue;
        }
        break;
      }
      for (const p of path) drains[p] = 1;
      if (problems.length > 10) break;
    }
    expect(problems).toEqual([]);
    expect(rivers).toBeGreaterThan(20);
  });

  it('gives each river network one water body, shared with its tributaries', () => {
    for (let c = 0; c < plan.w * plan.h; c++) {
      if (plan.kind[c] !== CELL_LAND || !plan.river[c]) continue;
      const r = plan.receiver[c]!;
      expect(plan.body[c]).toBeGreaterThan(1);
      if (plan.kind[r] === CELL_LAND && plan.river[r]) expect(plan.body[r]).toBe(plan.body[c]);
    }
  });

  it('has more mountains and colder weather in the north', () => {
    let north = 0;
    let south = 0;
    let northTemp = 0;
    let southTemp = 0;
    const third = Math.floor(plan.h / 3);
    for (let y = 0; y < plan.h; y++) {
      for (let x = 0; x < plan.w; x++) {
        const c = y * plan.w + x;
        const mountain = plan.mount[c]! >= MOUNTAIN_LEVEL ? 1 : 0;
        if (y < third) {
          north += mountain;
          northTemp += plan.temp[c]!;
        } else if (y >= plan.h - third) {
          south += mountain;
          southTemp += plan.temp[c]!;
        }
      }
    }
    expect(north).toBeGreaterThan(south);
    expect(northTemp).toBeLessThan(southTemp);
  });

  it('places start positions on dry land, apart from each other', () => {
    expect(plan.starts).toHaveLength(4);
    for (const s of plan.starts) {
      const c = (s.row >> plan.cellShift) * plan.w + (s.col >> plan.cellShift);
      expect(plan.kind[c]).toBe(CELL_LAND);
    }
    expect(new Set(plan.starts.map((s) => `${s.col},${s.row}`)).size).toBe(4);
  });
});

describe('chunk detail', () => {
  const input = inputFor(42, plan);

  it('is a pure function of the plan and the chunk index', () => {
    const a = generateChunk(input, 300);
    generateChunk(input, 17);
    const b = generateChunk(input, 300);
    expect(b).toEqual(a);
  });

  it('matches across chunk borders: a river leaving one chunk enters the next', () => {
    // Count river tiles on both sides of every vertical chunk border in a band.
    let mismatches = 0;
    let riverEdges = 0;
    const water = new Set([TERRAIN['deep-water'], TERRAIN['shallow-water']]);
    let steepest = 0;
    for (let cy = 8; cy < 24; cy++) {
      // Each chunk once: it is the right side of one border and the left of the next.
      let right = generateChunk(input, cy * 32);
      for (let cx = 0; cx < 31; cx++) {
        const left = right;
        right = generateChunk(input, cy * 32 + cx + 1);
        for (let y = 0; y < CHUNK_SIZE; y++) {
          const l = left.terrain[y * CHUNK_SIZE + CHUNK_SIZE - 1]!;
          const r = right.terrain[y * CHUNK_SIZE]!;
          if (water.has(l) || water.has(r)) riverEdges++;
          if (water.has(l) !== water.has(r)) mismatches++;
          // Neighbouring tiles never jump in height like a seam would.
          const dh = Math.abs(left.height[y * CHUNK_SIZE + CHUNK_SIZE - 1]! - right.height[y * CHUNK_SIZE]!);
          if (dh > steepest) steepest = dh;
        }
      }
    }
    expect(steepest).toBeLessThan(40);
    expect(riverEdges).toBeGreaterThan(0);
    expect(mismatches / riverEdges).toBeLessThan(0.35);
  }, 20000);

  it('only puts deposits on the terrain their kind allows', () => {
    let found = 0;
    for (let i = 0; i < 1024; i += 7) {
      const chunk = generateChunk(input, i);
      for (const [tile, value] of chunk.deposits) {
        const kind = value >>> 16;
        expect(input.depositTerrains[kind]).toContain(chunk.terrain[tile]);
        expect(value & 0xffff).toBeGreaterThan(0);
        found++;
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('gives every start stone, mature trees and fertile grass a short walk away, and clay a depot away', () => {
    const base = inputFor(42, plan);
    const stone = {
      name: 'stone',
      terrains: ['mountain'] as GeneratedTerrain[],
      weight: 1,
      northBias: 0,
      nearWater: false,
      minAmount: 40,
      maxAmount: 80,
      minRadius: 1,
      maxRadius: 2,
    };
    const kit: ChunkGenInput = {
      ...base,
      deposits: [...base.deposits, stone],
      depositTerrains: [...base.depositTerrains, [TERRAIN.mountain]],
    };
    const chunks = new Map<number, ReturnType<typeof generateChunk>>();
    const at = (col: number, row: number) => {
      const index = Math.floor(row / CHUNK_SIZE) * (SIZE / CHUNK_SIZE) + Math.floor(col / CHUNK_SIZE);
      let chunk = chunks.get(index);
      if (!chunk) chunks.set(index, (chunk = generateChunk(kit, index)));
      const i = (row % CHUNK_SIZE) * CHUNK_SIZE + (col % CHUNK_SIZE);
      const deposit = chunk.deposits.find(([t]) => t === i)?.[1] ?? 0;
      return { terrain: chunk.terrain[i]!, trees: chunk.trees[i]!, fertility: chunk.fertility[i]!, deposit };
    };
    for (const start of plan.starts) {
      let stoneTiles = 0;
      let matureTrees = 0;
      let fields = 0;
      let clayTiles = 0;
      for (let row = start.row - 18; row <= start.row + 18; row++) {
        for (let col = start.col - 18; col <= start.col + 18; col++) {
          if (col < 0 || row < 0 || col >= SIZE || row >= SIZE) continue;
          const t = at(col, row);
          // Kind 1 is the test input's clay.
          if (t.deposit >>> 16 === 1 && (t.deposit & 0xffff) > 0) clayTiles++;
          if (Math.abs(col - start.col) > 12 || Math.abs(row - start.row) > 12) continue;
          if (t.deposit >>> 16 === 2 && (t.deposit & 0xffff) > 0) stoneTiles++;
          if (t.trees === kit.trees.stages) matureTrees++;
          if (t.terrain === TERRAIN.grass && t.fertility >= 200) fields++;
        }
      }
      expect(stoneTiles).toBeGreaterThanOrEqual(10);
      expect(matureTrees).toBeGreaterThanOrEqual(20);
      expect(fields).toBeGreaterThanOrEqual(20);
      expect(clayTiles).toBeGreaterThanOrEqual(5);
    }
  });

  it("thins a start's stone outcrop by startStonePercent, on the same tiles", () => {
    const stone = {
      name: 'stone',
      terrains: ['mountain'] as GeneratedTerrain[],
      weight: 1,
      northBias: 0,
      nearWater: false,
      minAmount: 40,
      maxAmount: 80,
      minRadius: 1,
      maxRadius: 2,
    };
    const base = inputFor(42, plan);
    const kit: ChunkGenInput = {
      ...base,
      deposits: [...base.deposits, stone],
      depositTerrains: [...base.depositTerrains, [TERRAIN.mountain]],
    };
    const start = plan.starts[0]!;
    const outcrop = (startStonePercent: number) => {
      const tiles: [number, number][] = [];
      for (let cy = (start.row - 12) >> 6; cy <= (start.row + 12) >> 6; cy++) {
        for (let cx = (start.col - 12) >> 6; cx <= (start.col + 12) >> 6; cx++) {
          const index = cy * (SIZE / CHUNK_SIZE) + cx;
          for (const [i, deposit] of generateChunk({ ...kit, startStonePercent }, index).deposits) {
            const row = cy * CHUNK_SIZE + Math.floor(i / CHUNK_SIZE);
            const col = cx * CHUNK_SIZE + (i % CHUNK_SIZE);
            if (deposit >>> 16 !== 2 || Math.abs(col - start.col) > 12 || Math.abs(row - start.row) > 12)
              continue;
            tiles.push([row * SIZE + col, deposit & 0xffff]);
          }
        }
      }
      return tiles;
    };
    const total = (tiles: [number, number][]) => tiles.reduce((sum, [, amount]) => sum + amount, 0);
    const full = outcrop(100);
    const thin = outcrop(40);
    expect(thin.map(([tile]) => tile)).toEqual(full.map(([tile]) => tile));
    expect(total(thin)).toBeGreaterThan(total(full) * 0.35);
    expect(total(thin)).toBeLessThan(total(full) * 0.45);
  });

  it('grows trees in groves: clearings in the forest, copses in the open', () => {
    let forest = 0;
    let forestBare = 0;
    let open = 0;
    let openTrees = 0;
    let pairs = 0;
    let treePairs = 0;
    for (let i = 0; i < 1024; i += 3) {
      const c = generateChunk(input, i);
      for (let k = 0; k < c.terrain.length; k++) {
        const t = c.terrain[k]!;
        const tree = c.trees[k]! > 0;
        if (t === TERRAIN.forest) {
          forest++;
          if (!tree) forestBare++;
        } else if (t === TERRAIN.grass) {
          open++;
          if (tree) openTrees++;
          // Is the east neighbour (same row) a tree too?
          if (tree && (k & (CHUNK_SIZE - 1)) < CHUNK_SIZE - 1 && c.terrain[k + 1] === TERRAIN.grass) {
            pairs++;
            if (c.trees[k + 1]! > 0) treePairs++;
          }
        }
      }
    }
    // Forest has room to breathe, but is still mostly trees.
    expect(forestBare / forest).toBeGreaterThan(0.12);
    expect(forestBare / forest).toBeLessThan(0.45);
    // Open-country trees stand next to other trees far more often than chance would.
    expect(treePairs / pairs).toBeGreaterThan((2 * openTrees) / open);
    expect(openTrees / open).toBeLessThan(0.12);
  });

  it('makes a varied landscape', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 1024; i += 5) for (const t of generateChunk(input, i).terrain) seen.add(t);
    expect(seen.size).toBe(GENERATED_TERRAINS.length);
  });
});

/** Tiles of a generated map, chunks made on first read. */
function tiles(input: ChunkGenInput) {
  const chunks = new Map<number, ReturnType<typeof generateChunk>>();
  const width = input.widthChunks * CHUNK_SIZE;
  return (col: number, row: number) => {
    const index = Math.floor(row / CHUNK_SIZE) * input.widthChunks + Math.floor(col / CHUNK_SIZE);
    let c = chunks.get(index);
    if (!c) chunks.set(index, (c = generateChunk(input, index)));
    const i = (row % CHUNK_SIZE) * CHUNK_SIZE + (col % CHUNK_SIZE);
    return { h: c.height[i]!, t: c.terrain[i]!, inMap: col >= 0 && row >= 0 && col < width && row < SIZE };
  };
}

/** Walk (no cliffs, no deep water) from a tile, inside a box; returns the tiles reached. */
function walk(
  at: ReturnType<typeof tiles>,
  from: { col: number; row: number },
  box: { minCol: number; maxCol: number; minRow: number; maxRow: number },
): Set<number> {
  const seen = new Set<number>([from.row * SIZE + from.col]);
  const queue = [from.row * SIZE + from.col];
  for (let k = 0; k < queue.length; k++) {
    const col = queue[k]! % SIZE;
    const row = (queue[k]! - col) / SIZE;
    const here = at(col, row);
    for (const [dc, dr] of offsetSteps(row)) {
      const nc = col + dc;
      const nr = row + dr;
      if (nc < box.minCol || nc > box.maxCol || nr < box.minRow || nr > box.maxRow) continue;
      const n = nr * SIZE + nc;
      if (seen.has(n)) continue;
      const there = at(nc, nr);
      if (there.t === TERRAIN['deep-water'] || Math.abs(there.h - here.h) > 4) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return seen;
}

describe('terrain that limits building', () => {
  const input = inputFor(42, plan);
  const at = tiles(input);

  it('cuts passes through the massifs that can be walked from end to end', () => {
    expect(plan.passes.length).toBeGreaterThan(0);
    for (let k = 0; k < plan.passes.length; k += 4) {
      const [ac, ar, bc, br] = [...plan.passes.subarray(k, k + 4)] as [number, number, number, number];
      // Only near the pass itself, so the way round the massif doesn't count.
      const box = {
        minCol: Math.min(ac, bc) - 6,
        maxCol: Math.max(ac, bc) + 6,
        minRow: Math.min(ar, br) - 6,
        maxRow: Math.max(ar, br) + 6,
      };
      expect(walk(at, { col: ac, row: ar }, box).has(br * SIZE + bc), `pass ${k / 4}`).toBe(true);
    }
  }, 20000);

  it('terraces massif cores into cliffs, and keeps cliffs rare on open land', () => {
    let coreEdges = 0;
    let coreCliffs = 0;
    let plainEdges = 0;
    let plainCliffs = 0;
    // Every other plan cell of the middle of the map.
    for (let c = 0; c < plan.w * plan.h; c++) {
      const x = c % plan.w;
      const y = (c - x) / plan.w;
      if (x < 32 || x >= 96 || y < 32 || y >= 96 || (x | y) & 1) continue;
      const col = x * plan.cellTiles + 8;
      const row = y * plan.cellTiles + 8;
      const here = at(col, row);
      if (
        plan.kind[c] !== CELL_LAND ||
        here.t === TERRAIN['deep-water'] ||
        here.t === TERRAIN['shallow-water']
      )
        continue;
      for (const [dc, dr] of offsetSteps(row)) {
        const cliff = Math.abs(at(col + dc, row + dr).h - here.h) > 4;
        if (plan.core[c]) {
          coreEdges++;
          if (cliff) coreCliffs++;
        } else if (plan.mount[c]! < MOUNTAIN_LEVEL / 2) {
          plainEdges++;
          if (cliff) plainCliffs++;
        }
      }
    }
    expect(coreEdges).toBeGreaterThan(0);
    expect(coreCliffs / coreEdges).toBeGreaterThan(0.15);
    expect(plainCliffs / plainEdges).toBeLessThan(0.03);
  }, 20000);

  it('makes more cliffs the more rugged the land is', () => {
    const cliffs = (ruggedness: number) => {
      const p = buildPlan(42, SIZE, SIZE, { ...SETTINGS, ruggedness });
      const get = tiles({ ...inputFor(42, p), ruggedness });
      let n = 0;
      for (let row = 600; row < 1400; row += 2) {
        for (let col = 600; col < 1400; col += 2)
          if (Math.abs(get(col + 1, row).h - get(col, row).h) > 4) n++;
      }
      return n;
    };
    const gentle = cliffs(50);
    const rugged = cliffs(160);
    expect(rugged).toBeGreaterThan(gentle * 1.3);
  }, 30000);

  it('keeps open ground around every start, walkable from it', () => {
    for (const start of plan.starts) {
      expect(startHasRoom(input, start, 3), `start ${start.col},${start.row}`).toBe(true);
    }
  }, 20000);

  it('moves a start that the ground check turns down', () => {
    const refused = new Set<string>();
    const moved = buildPlan(42, SIZE, SIZE, SETTINGS, (_draft, s) => {
      // Refuse the spot every start would get without the check.
      const first = plan.starts.some((o) => o.col === s.col && o.row === s.row);
      if (first) refused.add(`${s.col},${s.row}`);
      return !first;
    });
    expect(refused.size).toBeGreaterThan(0);
    expect(moved.starts).toHaveLength(plan.starts.length);
    for (const s of moved.starts) expect(refused.has(`${s.col},${s.row}`)).toBe(false);
  });

  it('gives every start iron and salt on a mountain it can walk to, about as far for all', () => {
    const mineral = (name: string) => ({ ...input.deposits[0]!, name, minAmount: 100, maxAmount: 200 });
    const withMinerals: ChunkGenInput = {
      ...input,
      deposits: [mineral('iron-ore'), mineral('salt')],
      depositTerrains: [[TERRAIN.mountain], [TERRAIN.mountain]],
    };
    const chunks = new Map<number, ReturnType<typeof generateChunk>>();
    const tile = (col: number, row: number) => {
      const index = Math.floor(row / CHUNK_SIZE) * input.widthChunks + Math.floor(col / CHUNK_SIZE);
      let c = chunks.get(index);
      if (!c) chunks.set(index, (c = generateChunk(withMinerals, index)));
      const i = (row % CHUNK_SIZE) * CHUNK_SIZE + (col % CHUNK_SIZE);
      const deposit = c.deposits.find(([t]) => t === i)?.[1];
      return { h: c.height[i]!, t: c.terrain[i]!, kind: deposit === undefined ? -1 : deposit >>> 16 };
    };
    expect(plan.minerals).toHaveLength(plan.starts.length * 4);
    const far: number[][] = [];
    for (const start of plan.starts) {
      // Breadth first from the start: the steps to the first tile of each kind.
      const steps = [-1, -1];
      const seen = new Map<number, number>([[start.row * SIZE + start.col, 0]]);
      const queue = [start.row * SIZE + start.col];
      for (let k = 0; k < queue.length && (steps[0]! < 0 || steps[1]! < 0); k++) {
        const col = queue[k]! % SIZE;
        const row = (queue[k]! - col) / SIZE;
        const d = seen.get(queue[k]!)!;
        const here = tile(col, row);
        if (here.kind >= 0 && steps[here.kind]! < 0) steps[here.kind] = d;
        if (d >= 160) continue;
        for (const [dc, dr] of offsetSteps(row)) {
          const nc = col + dc;
          const nr = row + dr;
          if (nc < 0 || nr < 0 || nc >= SIZE || nr >= SIZE || seen.has(nr * SIZE + nc)) continue;
          const there = tile(nc, nr);
          if (there.t === TERRAIN['deep-water'] || Math.abs(there.h - here.h) > 4) continue;
          seen.set(nr * SIZE + nc, d + 1);
          queue.push(nr * SIZE + nc);
        }
      }
      far.push(steps);
      expect(steps[0], `iron from ${start.col},${start.row}`).toBeGreaterThan(0);
      expect(steps[1], `salt from ${start.col},${start.row}`).toBeGreaterThan(0);
    }
    for (const k of [0, 1]) {
      const d = far.map((s) => s[k]!);
      expect(Math.max(...d) - Math.min(...d), `kind ${k}: ${d.join(' ')}`).toBeLessThanOrEqual(80);
    }
  }, 30000);
});

describe('generated layers', () => {
  function registryWithGenerator() {
    const layers = new LayerRegistry({ widthChunks: 4, heightChunks: 4 });
    const height = layers.registerDense({ id: 'height', owner: 'world', type: 'i16', generated: true });
    const ore = layers.registerSparse({ id: 'ore', owner: 'world', generated: true });
    let generatedCount = 0;
    layers.setGenerator((index) => {
      generatedCount++;
      const baseCol = (index % 4) * CHUNK_SIZE;
      const baseRow = Math.floor(index / 4) * CHUNK_SIZE;
      for (let row = baseRow; row < baseRow + CHUNK_SIZE; row++) {
        for (let col = baseCol; col < baseCol + CHUNK_SIZE; col++) height.set(col, row, (col + row) & 31);
      }
      ore.set(baseCol + 3, baseRow + 3, 99);
    });
    const hashOf = () => {
      const h = new Hasher();
      layers.hash(h);
      return h.digest();
    };
    return { layers, height, ore, hashOf, generated: () => generatedCount };
  }

  it('generates a chunk the first time it is read, and only then', () => {
    const { height, ore, generated } = registryWithGenerator();
    expect(generated()).toBe(0);
    expect(height.get(70, 5)).toBe((70 + 5) & 31);
    expect(ore.get(67, 3)).toBe(99);
    expect(generated()).toBe(1);
  });

  it('leaves unchanged generated chunks out of the hash', () => {
    const a = registryWithGenerator();
    const b = registryWithGenerator();
    for (let i = 0; i < 16; i++) a.height.chunk(i);
    expect(a.hashOf()).toBe(b.hashOf());
  });

  it('hashes a chunk once the game changes it, however it was generated', () => {
    const a = registryWithGenerator();
    const b = registryWithGenerator();
    a.height.chunk(5); // a generated chunk 5 for viewing; b never did
    a.height.set(80, 80, 7);
    b.height.set(80, 80, 7);
    expect(a.hashOf()).toBe(b.hashOf());
    const c = registryWithGenerator();
    expect(c.hashOf()).not.toBe(a.hashOf());
  });

  it('does not report generation as a change', () => {
    const { layers, height } = registryWithGenerator();
    height.get(1, 1);
    expect(layers.takeDirtyChunks()).toEqual([]);
    height.set(1, 1, 5);
    expect(layers.takeDirtyChunks()).toEqual([0]);
  });
});
