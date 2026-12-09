import { Hasher } from '@game/sim';
import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, LayerRegistry } from '../layers';
import { generateChunk, type ChunkGenInput } from './chunk';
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
  });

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
