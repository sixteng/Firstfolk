import { Rng } from '@game/sim';
import { AXIAL_DIRECTIONS, axialToOffset, hexDistance, offsetSteps, offsetToAxial } from '../hex';
import { CHUNK_SHIFT, CHUNK_SIZE, CHUNK_TILES } from '../layers';
import { clamp, fbm, hash2, NOISE_MAX, ridged, subSeed, valueNoise } from './noise';
import { CELL_LAKE, CELL_LAND, CELL_OCEAN, MOUNTAIN_LEVEL, OCEAN_BODY, type Plan } from './plan';
import type { DepositConfig, GeneratedTerrain, TreeConfig } from './settings';

/** Everything the chunk generator needs besides the plan. */
export interface ChunkGenInput {
  seed: number;
  plan: Plan;
  /** Map width in chunks, to turn a chunk index into a position. */
  widthChunks: number;
  heightTiles: number;
  /** Terrain index for each generated terrain name. */
  terrain: Readonly<Record<GeneratedTerrain, number>>;
  /** For each deposit kind, the terrain indices it may sit on. */
  deposits: readonly DepositConfig[];
  depositTerrains: readonly (readonly number[])[];
  mineralScarcity: number;
  /** What a start's stone outcrop holds, in percent of a full one. */
  startStonePercent: number;
  trees: TreeConfig;
  /** Height step above which nobody can walk (World's cliffStep). Cliffs and ramps are made to fit it. */
  cliffStep: number;
  /** Generation setting: how much the land limits building (see GenerationSettings.ruggedness). */
  ruggedness: number;
}

/** One generated chunk, in local tile order (row-major, 64 × 64). */
export interface ChunkArrays {
  height: Int16Array;
  terrain: Uint8Array;
  fertility: Uint8Array;
  trees: Uint8Array;
  body: Uint16Array;
  /** Local tile index → (deposit kind << 16) | amount. Sorted by tile. */
  deposits: [number, number][];
}

/** Height above which ground is always mountain. */
const ALPINE_HEIGHT = 45;
/** Mountain-range ground starts at this height. */
const MOUNTAIN_HEIGHT = 16;
/** Sea deeper than this is deep water. */
const DEEP_SEA = -5;
/** Hex rows are this far apart, in units of hex width. */
const ROW_SPACING = 0.8660254037844386;

const SALT = {
  detail: 11,
  rugged: 12,
  forest: 13,
  swamp: 14,
  trees: 15,
  jitter: 16,
  deposits: 17,
  grove: 18,
  startKit: 19,
  plateau: 20,
  ramps: 21,
  gorges: 22,
  startIron: 23,
} as const;

// ---- Terrain that limits building -------------------------------------------
//
// Cliffs come from height: a step of more than cliffStep between neighbours
// can't be walked (pathfinding's rule). The generator makes them on purpose:
//  - massif cores (mountain strength at or above the plan's coreLevel) are
//    terraced into ledges one TIER apart, so peaks can't be crossed, except
//    along the plan's passes, which are smooth saddles from flank to flank;
//  - plateaus: where the plateau noise passes a threshold the land stands one
//    TIER higher (two past a second threshold), so their edges are cliff lines
//    (escarpments), except in ramp patches, where the edge eases up gently;
//  - gorges: where a river runs through a plateau or deep between mountains,
//    in gorge stretches its banks stay high and its water is deep: no ford.
// Start positions keep a ring of open ground: plateaus fade out around them.

/** Height of one terrace or plateau step, above cliffStep by enough that slopes under it never hide it. */
const tierOf = (cliffStep: number) => cliffStep + 4;
/** Mountain strength over which a core's terraces fade in. */
const CORE_BLEND = 16;
/** Half width of a pass's floor, and the band over which its walls rise to the mountain, in tiles. */
const PASS_HALF = 2.5;
const PASS_BLEND = 4;
/** Steepest a pass climbs, in height units per tile: under cliffStep, with room for rounding. */
const PASS_GRADE = 2;
/** Plateau noise around the threshold over which a ramp eases up, each way. */
const RAMP_SPREAD = 3200;
/** Second plateau tier this far above the first threshold. */
const SECOND_TIER = 7000;
/** Plateaus fade out from this many tiles around a start to none within START_OPEN. */
const START_OPEN = 16;
const START_FADE = 8;
/** Water below the banks at least this deep between mountains makes a gorge. */
const GORGE_DEPTH = 10;

/** First plateau threshold: lower when rugged, so more land stands on plateaus. */
const plateauLevel = (ruggedness: number) => 40000 - (ruggedness - 100) * 60;
/** Ramp patches where the ramp noise is above this: fewer when rugged. */
const rampLevel = (ruggedness: number) => 40000 + ruggedness * 60;
/** Gorge stretches where the gorge noise is below this: more when rugged. */
const gorgeLevel = (ruggedness: number) => ruggedness * 250;

interface Pass {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Floor height at each end, and how high the saddle rises over the straight line. */
  ha: number;
  hb: number;
  hump: number;
}

/** Bilinear interpolation of a plan field between cell centres, ×16 for precision. */
function sampler(plan: Plan) {
  const { w, h, cellShift, cellTiles } = plan;
  const half = cellTiles >> 1;
  const area = cellTiles * cellTiles;
  return (field: ArrayLike<number>, col: number, row: number): number => {
    const gx = col - half;
    const gy = row - half;
    const cx = gx >> cellShift;
    const cy = gy >> cellShift;
    const fx = gx - (cx << cellShift);
    const fy = gy - (cy << cellShift);
    const x0 = clamp(cx, 0, w - 1);
    const x1 = clamp(cx + 1, 0, w - 1);
    const y0 = clamp(cy, 0, h - 1) * w;
    const y1 = clamp(cy + 1, 0, h - 1) * w;
    const top = field[y0 + x0]! * (cellTiles - fx) + field[y0 + x1]! * fx;
    const bottom = field[y1 + x0]! * (cellTiles - fx) + field[y1 + x1]! * fx;
    return Math.floor(((top * (cellTiles - fy) + bottom * fy) * 16) / area);
  };
}

/** Where a river passes a plan cell: the centre, nudged per cell so rivers don't run on a grid. */
function riverPoint(plan: Plan, jitterSeed: number, cell: number): [number, number] {
  const x = cell % plan.w;
  const y = (cell - x) / plan.w;
  const r = hash2(jitterSeed, x, y);
  const spread = plan.cellTiles * 0.6;
  const col = x * plan.cellTiles + plan.cellTiles / 2 + ((r & 0xffff) / NOISE_MAX - 0.5) * spread;
  const row = y * plan.cellTiles + plan.cellTiles / 2 + ((r >>> 16) / NOISE_MAX - 0.5) * spread;
  return [col, row * ROW_SPACING];
}

/** Water level where a river leaves a cell. Falls steadily towards the sea. */
function riverLevel(plan: Plan, cell: number): number {
  const k = plan.kind[cell]!;
  if (k === CELL_OCEAN) return 0;
  if (k === CELL_LAKE) return plan.filled[cell]!;
  return Math.max(0, plan.filled[cell]! - 1);
}

interface RiverTiles {
  /** Distance from the nearest river centreline minus its half-width; < 0 is in the river. */
  edge: Float64Array;
  level: Int16Array;
  body: Uint16Array;
  halfWidth: Float64Array;
}

/** Draw every river segment that touches this chunk. */
function traceRivers(input: ChunkGenInput, baseCol: number, baseRow: number): RiverTiles {
  const { plan } = input;
  const edge = new Float64Array(CHUNK_TILES).fill(Infinity);
  const level = new Int16Array(CHUNK_TILES);
  const body = new Uint16Array(CHUNK_TILES);
  const halfWidth = new Float64Array(CHUNK_TILES);
  const jitterSeed = subSeed(input.seed, SALT.jitter);
  const BANK = 4;

  // Cells whose segments could reach this chunk: the chunk's cells plus a margin.
  const margin = 2;
  const cx0 = Math.max(0, (baseCol >> plan.cellShift) - margin);
  const cy0 = Math.max(0, (baseRow >> plan.cellShift) - margin);
  const cx1 = Math.min(plan.w - 1, ((baseCol + CHUNK_SIZE) >> plan.cellShift) + margin);
  const cy1 = Math.min(plan.h - 1, ((baseRow + CHUNK_SIZE) >> plan.cellShift) + margin);

  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const c = cy * plan.w + cx;
      const width = plan.river[c]!;
      const r = plan.receiver[c]!;
      if (!width || r < 0) continue;
      const half = width / 16;
      const [ax, ay] = riverPoint(plan, jitterSeed, c);
      const [bx, by] = riverPoint(plan, jitterSeed, r);
      // A bend halfway, to one side, so rivers meander.
      const bend = ((hash2(jitterSeed, cx, cy + 0x10000) & 0xffff) / NOISE_MAX - 0.5) * 0.5;
      const mx = (ax + bx) / 2 - (by - ay) * bend;
      const my = (ay + by) / 2 + (bx - ax) * bend;
      const la = riverLevel(plan, c);
      const lb = riverLevel(plan, r);
      const lm = (la + lb) / 2;
      const id = plan.body[c]!;
      const segment = (x0: number, y0: number, l0: number, x1: number, y1: number, l1: number) => {
        const reach = half + BANK + 1;
        const rowMin = Math.max(baseRow, Math.floor(Math.min(y0, y1) / ROW_SPACING - reach));
        const rowMax = Math.min(baseRow + CHUNK_SIZE - 1, Math.ceil(Math.max(y0, y1) / ROW_SPACING + reach));
        const colMin = Math.max(baseCol, Math.floor(Math.min(x0, x1) - reach));
        const colMax = Math.min(baseCol + CHUNK_SIZE - 1, Math.ceil(Math.max(x0, x1) + reach));
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len2 = dx * dx + dy * dy;
        for (let row = rowMin; row <= rowMax; row++) {
          const py = row * ROW_SPACING;
          const shift = (row & 1) * 0.5;
          for (let col = colMin; col <= colMax; col++) {
            const px = col + shift;
            let t = len2 > 0 ? ((px - x0) * dx + (py - y0) * dy) / len2 : 0;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const qx = x0 + dx * t - px;
            const qy = y0 + dy * t - py;
            const e = Math.sqrt(qx * qx + qy * qy) - half;
            const i = ((row - baseRow) << CHUNK_SHIFT) | (col - baseCol);
            if (e < edge[i]!) {
              edge[i] = e;
              level[i] = Math.floor(l0 + (l1 - l0) * t);
              body[i] = id;
              halfWidth[i] = half;
            }
          }
        }
      };
      segment(ax, ay, la, mx, my, lm);
      segment(mx, my, lm, bx, by, lb);
    }
  }
  return { edge, level, body, halfWidth };
}

/** The ground's height from the plan alone: the plan's height, small bumps, crags in the mountains. */
function baseHeight(
  input: ChunkGenInput,
  sample: ReturnType<typeof sampler>,
  col: number,
  row: number,
  detailSeed = subSeed(input.seed, SALT.detail),
  ruggedSeed = subSeed(input.seed, SALT.rugged),
): number {
  const { plan } = input;
  const m = sample(plan.mount, col, row) >> 4;
  let h = sample(plan.elev, col, row) >> 4;
  h += Math.floor((valueNoise(detailSeed, col, row, 3) - 32768) / 10923);
  h += Math.floor((m * m * ridged(ruggedSeed, col, row, 4, 3)) / (65025 * 1365));
  return h;
}

/** A tile's place in the hex layout, in units of hex width (as rivers use). */
const layoutX = (col: number, row: number) => col + (row & 1) * 0.5;
const layoutY = (row: number) => row * ROW_SPACING;

/** The plan's passes that can reach this chunk, with their floor heights. */
function passesNear(
  input: ChunkGenInput,
  sample: ReturnType<typeof sampler>,
  baseCol: number,
  baseRow: number,
): Pass[] {
  const { passes } = input.plan;
  const reach = PASS_HALF + PASS_BLEND + 1;
  const out: Pass[] = [];
  for (let k = 0; k + 3 < passes.length; k += 4) {
    const [c0, r0, c1, r1] = [passes[k]!, passes[k + 1]!, passes[k + 2]!, passes[k + 3]!];
    if (
      Math.max(c0, c1) + reach < baseCol ||
      Math.min(c0, c1) - reach >= baseCol + CHUNK_SIZE ||
      Math.max(r0, r1) + reach < baseRow ||
      Math.min(r0, r1) - reach >= baseRow + CHUNK_SIZE
    ) {
      continue;
    }
    const ax = layoutX(c0, r0);
    const ay = layoutY(r0);
    const bx = layoutX(c1, r1);
    const by = layoutY(r1);
    const ha = baseHeight(input, sample, c0, r0);
    const hb = baseHeight(input, sample, c1, r1);
    const len = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    // A saddle a little above the straight line, as long as the climb stays gentle.
    const hump = clamp(Math.floor((PASS_GRADE * len - Math.abs(hb - ha)) / 4), 0, 12);
    out.push({ ax, ay, bx, by, ha, hb, hump });
  }
  return out;
}

/** Where a tile lies against a pass: its floor height there and how far off the centre line. Null if beyond the walls. */
function passFloor(ps: Pass, col: number, row: number): { floor: number; dist: number } | null {
  const px = layoutX(col, row);
  const py = layoutY(row);
  const dx = ps.bx - ps.ax;
  const dy = ps.by - ps.ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ps.ax) * dx + (py - ps.ay) * dy) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ps.ax + dx * t - px;
  const qy = ps.ay + dy * t - py;
  const dist = Math.sqrt(qx * qx + qy * qy);
  if (dist >= PASS_HALF + PASS_BLEND) return null;
  return { floor: Math.floor(ps.ha + (ps.hb - ps.ha) * t + ps.hump * 4 * t * (1 - t)), dist };
}

/** Fill one chunk from the plan. A pure function of the input and the chunk index. */
export function generateChunk(input: ChunkGenInput, index: number): ChunkArrays {
  const { plan, terrain: T, seed } = input;
  const baseCol = (index % input.widthChunks) << CHUNK_SHIFT;
  const baseRow = Math.floor(index / input.widthChunks) << CHUNK_SHIFT;
  const sample = sampler(plan);
  const rivers = traceRivers(input, baseCol, baseRow);

  const out: ChunkArrays = {
    height: new Int16Array(CHUNK_TILES),
    terrain: new Uint8Array(CHUNK_TILES),
    fertility: new Uint8Array(CHUNK_TILES),
    trees: new Uint8Array(CHUNK_TILES),
    body: new Uint16Array(CHUNK_TILES),
    deposits: [],
  };
  const detailSeed = subSeed(seed, SALT.detail);
  const ruggedSeed = subSeed(seed, SALT.rugged);
  const forestSeed = subSeed(seed, SALT.forest);
  const swampSeed = subSeed(seed, SALT.swamp);
  const treeSeed = subSeed(seed, SALT.trees);
  const groveSeed = subSeed(seed, SALT.grove);
  const plateauSeed = subSeed(seed, SALT.plateau);
  const rampSeed = subSeed(seed, SALT.ramps);
  const gorgeSeed = subSeed(seed, SALT.gorges);
  const tier = tierOf(input.cliffStep);
  const level1 = plateauLevel(input.ruggedness);
  const rampAt = rampLevel(input.ruggedness);
  const gorgeAt = gorgeLevel(input.ruggedness);
  const coreFrom = plan.coreLevel - CORE_BLEND;
  const passes = passesNear(input, sample, baseCol, baseRow);
  const starts = plan.starts
    .filter(
      (st) =>
        Math.abs(st.col - (baseCol + CHUNK_SIZE / 2)) <= CHUNK_SIZE / 2 + START_OPEN + START_FADE + 1 &&
        Math.abs(st.row - (baseRow + CHUNK_SIZE / 2)) <= CHUNK_SIZE / 2 + START_OPEN + START_FADE + 1,
    )
    .map((st) => offsetToAxial(st.col, st.row));

  for (let ly = 0; ly < CHUNK_SIZE; ly++) {
    const row = baseRow + ly;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const col = baseCol + lx;
      const i = (ly << CHUNK_SHIFT) | lx;

      // Height: the plan, plus small bumps, plus crags in the mountains.
      const m = sample(plan.mount, col, row) >> 4;
      const base = baseHeight(input, sample, col, row, detailSeed, ruggedSeed);
      let h = base;

      // Plateaus: one or two tiers up, behind cliffs, with ramps here and there.
      let raise: number;
      {
        const p = fbm(plateauSeed, col, row, 7, 2);
        // Plateaus thin out towards the sea, so coasts stay low.
        const coast = Math.max(0, 48 - sample(plan.seaDist, col, row)) * 150;
        const ramp = valueNoise(rampSeed, col, row, 4) > rampAt;
        const step = (threshold: number) =>
          ramp ? clamp((p - threshold + RAMP_SPREAD) / (2 * RAMP_SPREAD), 0, 1) : p >= threshold ? 1 : 0;
        let r = step(level1 + coast) + step(level1 + coast + SECOND_TIER);
        if (r > 0 && starts.length > 0) {
          const here = offsetToAxial(col, row);
          let near = Infinity;
          for (const st of starts) near = Math.min(near, hexDistance(here, st));
          r *= clamp((near - START_OPEN) / START_FADE, 0, 1);
        }
        raise = Math.floor(r * tier);
        h += raise;
      }

      // Massif cores: terraces one tier apart, faded in over the core's rim.
      if (m > coreFrom) {
        const terrace = Math.floor(h / tier) * tier;
        h += Math.floor(((terrace - h) * Math.min(CORE_BLEND, m - coreFrom)) / CORE_BLEND);
      }

      // Passes: a smooth floor from flank to flank, walls rising to the mountain beside it.
      for (const ps of passes) {
        const at = passFloor(ps, col, row);
        if (at === null) continue;
        h =
          at.dist <= PASS_HALF
            ? at.floor
            : Math.floor(at.floor + ((h - at.floor) * (at.dist - PASS_HALF)) / PASS_BLEND);
      }

      // River valleys: banks slope down to the water, except in gorges.
      const e = rivers.edge[i]!;
      const lvl = rivers.level[i]!;
      const gorge =
        e <= 4 &&
        (raise >= tier || (m >= MOUNTAIN_LEVEL && h - lvl >= GORGE_DEPTH)) &&
        valueNoise(gorgeSeed, col, row, 6) < gorgeAt;
      if (e <= 4 && !gorge) h = Math.min(h, lvl + 1 + Math.max(0, Math.floor(e * 2)));

      const temp = sample(plan.temp, col, row) >> 4;
      const moist = sample(plan.moist, col, row) >> 4;

      // Water: rivers, then lakes and sea by height against the nearby surfaces.
      let body = 0;
      let surface = 0;
      let deep = false;
      if (e < 0) {
        body = rivers.body[i]!;
        surface = Math.min(lvl, h);
        deep = gorge || (rivers.halfWidth[i]! >= 2 && e < -1.5);
      } else {
        // Lakes and sea by the ground before plateaus: a plateau never drains a lake.
        const low = Math.min(h, base);
        const lake = lakeAt(plan, col, row);
        if (lake >= 0 && low < plan.filled[lake]!) {
          body = plan.body[lake]!;
          surface = plan.filled[lake]!;
          deep = surface - low > 4;
        } else if (low < 0) {
          if (nearOcean(plan, col, row)) {
            body = OCEAN_BODY;
            surface = 0;
            deep = low < DEEP_SEA;
          } else {
            h = Math.max(h, 1);
          }
        }
      }

      let fertility = 0;
      let tree = 0;
      const roll = hash2(treeSeed, col, row);
      if (body) {
        out.height[i] = surface;
        out.terrain[i] = deep ? T['deep-water'] : T['shallow-water'];
        out.body[i] = body;
      } else {
        const seaDist = sample(plan.seaDist, col, row);
        const forest = fbm(forestSeed, col, row, 5, 3) + (moist - 128) * 120;
        // A ragged foot for mountain ranges instead of a contour line.
        const foot = m + ((valueNoise(swampSeed, col, row, 3) - 32768) >> 10);
        // Terrain by the ground without the plateau: a plateau of meadow stays meadow.
        const hc = h - raise;
        let t: GeneratedTerrain;
        if (hc >= ALPINE_HEIGHT || (foot >= MOUNTAIN_LEVEL && hc >= MOUNTAIN_HEIGHT)) t = 'mountain';
        else if (hc <= 2 && seaDist < 24) t = 'sand';
        else if (temp > 215 && moist < 60) t = 'sand';
        else if (moist >= 170 && hc <= 5 && temp >= 90 && valueNoise(swampSeed, col, row, 4) > 38000)
          t = 'swamp';
        else if (forest > FOREST_LEVEL) t = 'forest';
        else if (temp < 55) t = 'tundra';
        else t = 'grass';
        out.height[i] = h;
        out.terrain[i] = T[t];

        const tf =
          temp < 40
            ? 0
            : temp < 140
              ? Math.floor(((temp - 40) * 255) / 100)
              : temp <= 200
                ? 255
                : Math.max(80, 255 - (temp - 200) * 3);
        const mf = Math.min(255, moist + (e <= 8 ? 60 : 0));
        fertility = Math.floor((((tf * mf) >> 8) * TERRAIN_FERTILITY[t]) / 100);

        const odds = t === 'mountain' && hc > 30 ? 0 : treeOdds(t, forest, fbm(groveSeed, col, row, 4, 3));
        if ((roll & 0xffff) < odds) {
          const stages = input.trees.stages;
          tree = ((roll >>> 16) & 7) === 0 ? 1 + ((roll >>> 19) % stages) : stages;
        }
      }
      out.fertility[i] = fertility;
      out.trees[i] = tree;
    }
  }

  placeDeposits(input, index, baseRow, out);
  placeStartKit(input, baseCol, baseRow, out);
  placeStartMinerals(input, baseCol, baseRow, out);
  placeStartIron(input, baseCol, baseRow, out);
  return out;
}

/** One patch of the start kit: what it holds, how far from the start and how big. */
interface KitPatch {
  kind: 'stone' | 'clay' | 'grove' | 'field';
  distance: number;
  radius: number;
}

/**
 * A fair start: every start position gets, a short walk from the HQ, a stone
 * outcrop with a quarry's worth of stone, a stand of mature trees and a patch
 * of fertile grass, whatever the land around it is like; and a little further
 * out, one depot away, a clay bank (clay shows on the surface and opens the
 * clay pit, the way to bricks). Each patch sits in
 * its own direction, turned per start by the seed, on dry land of the plan.
 * Only the plan decides where, so every chunk stamps its share of a patch
 * without looking at its neighbours, and the map stays the same chunk by chunk.
 */
const START_KIT: readonly KitPatch[] = [
  { kind: 'stone', distance: 9, radius: 2 },
  { kind: 'grove', distance: 9, radius: 3 },
  { kind: 'field', distance: 9, radius: 3 },
  { kind: 'clay', distance: 16, radius: 1 },
];
/** Fertility a start field has at least (of 255). */
const KIT_FERTILITY = 200;

function placeStartKit(input: ChunkGenInput, baseCol: number, baseRow: number, out: ChunkArrays): void {
  const { plan, terrain: T } = input;
  const stone = input.deposits.findIndex((d) => d.name === 'stone');
  const clay = input.deposits.findIndex((d) => d.name === 'clay');
  const kitSeed = subSeed(input.seed, SALT.startKit);
  plan.starts.forEach((start, n) => {
    const origin = offsetToAxial(start.col, start.row);
    // Quick reject: nothing of this start's kit can reach this chunk.
    const reach = Math.max(...START_KIT.map((k) => k.distance + k.radius)) + 1;
    if (
      start.col + reach < baseCol ||
      start.col - reach >= baseCol + CHUNK_SIZE ||
      start.row + reach < baseRow ||
      start.row - reach >= baseRow + CHUNK_SIZE
    ) {
      return;
    }
    const used = new Set<number>();
    let dir = hash2(kitSeed, n, 0) % 6;
    for (const patch of START_KIT) {
      // The first free direction, from this start's turn, whose patch centre is on dry land.
      let centre: { col: number; row: number } | null = null;
      for (let k = 0; k < 6 && !centre; k++) {
        const d = (dir + k * 2 + (k >= 3 ? 1 : 0)) % 6;
        if (used.has(d)) continue;
        const a = AXIAL_DIRECTIONS[d]!;
        const at = axialToOffset(origin.q + a.q * patch.distance, origin.r + a.r * patch.distance);
        const cx = clamp(at.col >> plan.cellShift, 0, plan.w - 1);
        const cy = clamp(at.row >> plan.cellShift, 0, plan.h - 1);
        if (plan.kind[cy * plan.w + cx] !== CELL_LAND) continue;
        used.add(d);
        centre = at;
      }
      dir = (dir + 2) % 6;
      if (!centre) continue;
      stampPatch(input, patch, centre, patch.kind === 'clay' ? clay : stone, baseCol, baseRow, out, T);
    }
  });
}

function stampPatch(
  input: ChunkGenInput,
  patch: KitPatch,
  centre: { col: number; row: number },
  /** The deposit kind a stone or clay patch holds. */
  deposit: number,
  baseCol: number,
  baseRow: number,
  out: ChunkArrays,
  T: Readonly<Record<GeneratedTerrain, number>>,
): void {
  const c = offsetToAxial(centre.col, centre.row);
  const added: [number, number][] = [];
  for (let row = centre.row - patch.radius; row <= centre.row + patch.radius; row++) {
    if (row < baseRow || row >= baseRow + CHUNK_SIZE) continue;
    for (let col = centre.col - patch.radius - 1; col <= centre.col + patch.radius + 1; col++) {
      if (col < baseCol || col >= baseCol + CHUNK_SIZE) continue;
      const dist = hexDistance(c, offsetToAxial(col, row));
      if (dist > patch.radius) continue;
      const i = ((row - baseRow) << CHUNK_SHIFT) | (col - baseCol);
      if (out.body[i]) continue; // rivers and lakes stay
      if (patch.kind === 'stone' || patch.kind === 'clay') {
        // The ground keeps its terrain: a lone patch of mountain tiles drew as a
        // raised, hard-edged grey hexagon under the outcrop. The outcrop shows the stone.
        out.fertility[i] = 0;
        out.trees[i] = 0;
        // Clay may only lie on its own ground (grass by a river, say): the bank brings it.
        const ground = input.depositTerrains[deposit]?.[0];
        if (
          patch.kind === 'clay' &&
          ground !== undefined &&
          !input.depositTerrains[deposit]!.includes(out.terrain[i]!)
        )
          out.terrain[i] = ground;
        if (deposit >= 0) {
          const d = input.deposits[deposit]!;
          const full = Math.floor((d.maxAmount * (patch.radius + 1 - dist)) / (patch.radius + 1));
          const percent = patch.kind === 'stone' ? input.startStonePercent : 100;
          const amount = Math.max(1, Math.floor((full * percent) / 100));
          added.push([i, (deposit << 16) | Math.min(0xffff, amount)]);
        }
      } else if (patch.kind === 'grove') {
        out.terrain[i] = T.forest;
        out.trees[i] = input.trees.stages;
      } else {
        out.terrain[i] = T.grass;
        out.fertility[i] = Math.max(out.fertility[i]!, KIT_FERTILITY);
        out.trees[i] = 0;
      }
    }
  }
  if (added.length === 0) return;
  const replaced = new Set(added.map(([t]) => t));
  out.deposits = [...out.deposits.filter(([t]) => !replaced.has(t)), ...added].sort((a, b) => a[0] - b[0]);
}

/** Each start's own iron and salt, on the mountain flank the plan picked: the kind and its radius. */
const START_MINERALS: readonly { name: string; radius: number }[] = [
  { name: 'iron-ore', radius: 4 },
  { name: 'salt', radius: 3 },
];

/**
 * Stamps every start's iron and salt site (`plan.minerals`) as hidden
 * deposits on the mountain tiles around it. Other tiles of the site stay as
 * they are: no mountain, no deposit.
 */
function placeStartMinerals(input: ChunkGenInput, baseCol: number, baseRow: number, out: ChunkArrays): void {
  const { minerals } = input.plan;
  const added: [number, number][] = [];
  for (let s = 0; s + 3 < minerals.length; s += 4) {
    START_MINERALS.forEach((m, k) => {
      const kind = input.deposits.findIndex((d) => d.name === m.name);
      if (kind < 0 || minerals[s + 2 * k]! < 0) return;
      const col = minerals[s + 2 * k]!;
      const row = minerals[s + 2 * k + 1]!;
      const r = m.radius;
      if (col + r + 1 < baseCol || col - r - 1 >= baseCol + CHUNK_SIZE) return;
      if (row + r < baseRow || row - r >= baseRow + CHUNK_SIZE) return;
      const d = input.deposits[kind]!;
      const c = offsetToAxial(col, row);
      for (let y = Math.max(row - r, baseRow); y <= Math.min(row + r, baseRow + CHUNK_SIZE - 1); y++) {
        for (
          let x = Math.max(col - r - 1, baseCol);
          x <= Math.min(col + r + 1, baseCol + CHUNK_SIZE - 1);
          x++
        ) {
          const dist = hexDistance(c, offsetToAxial(x, y));
          if (dist > r) continue;
          const i = ((y - baseRow) << CHUNK_SHIFT) | (x - baseCol);
          if (out.body[i] || !input.depositTerrains[kind]!.includes(out.terrain[i]!)) continue;
          const amount = Math.max(d.minAmount, Math.floor((d.maxAmount * (r + 1 - dist)) / (r + 1)));
          added.push([i, (kind << 16) | Math.min(0xffff, amount)]);
        }
      }
    });
  }
  if (added.length === 0) return;
  const replaced = new Set(added.map(([t]) => t));
  const kept = new Map<number, number>();
  for (const [t, v] of added) kept.set(t, v); // salt wins where the two meet
  out.deposits = [...out.deposits.filter(([t]) => !replaced.has(t)), ...kept].sort((a, b) => a[0] - b[0]);
}

/** The knolls of starts that had no iron near them (`plan.iron`): bare rock, frayed at the rim, iron inside. */
function placeStartIron(input: ChunkGenInput, baseCol: number, baseRow: number, out: ChunkArrays): void {
  const { iron } = input.plan;
  const kind = input.deposits.findIndex((d) => d.name === START_IRON);
  if (kind < 0) return;
  const rimSeed = subSeed(input.seed, SALT.startIron);
  const { minAmount, maxAmount } = input.deposits[kind]!;
  const deposits = new Map(out.deposits);
  let stamped = false;
  for (let s = 0; s + 2 < iron.length; s += 3) {
    if (iron[s + 2] !== 1) continue;
    const col = iron[s]!;
    const row = iron[s + 1]!;
    const c = offsetToAxial(col, row);
    const r = KNOLL_RADIUS + 1;
    for (let y = Math.max(row - r, baseRow); y <= Math.min(row + r, baseRow + CHUNK_SIZE - 1); y++) {
      for (
        let x = Math.max(col - r - 1, baseCol);
        x <= Math.min(col + r + 1, baseCol + CHUNK_SIZE - 1);
        x++
      ) {
        const dist = hexDistance(c, offsetToAxial(x, y));
        if (dist > r || (dist === r && hash2(rimSeed, x, y) % 5 >= 2)) continue;
        const i = ((y - baseRow) << CHUNK_SHIFT) | (x - baseCol);
        if (out.body[i]) continue;
        out.terrain[i] = input.terrain.mountain;
        out.fertility[i] = 0;
        out.trees[i] = 0;
        stamped = true;
        if (dist > KNOLL_IRON) continue;
        const amount = Math.max(
          minAmount,
          Math.floor((maxAmount * (KNOLL_IRON + 1 - dist)) / (KNOLL_IRON + 1)),
        );
        deposits.set(i, (kind << 16) | Math.min(0xffff, amount));
      }
    }
  }
  if (stamped) out.deposits = [...deposits].sort((a, b) => a[0] - b[0]);
}

/** Fertility multiplier per terrain, percent. */
const TERRAIN_FERTILITY: Record<GeneratedTerrain, number> = {
  'deep-water': 0,
  'shallow-water': 0,
  sand: 15,
  grass: 100,
  forest: 90,
  swamp: 40,
  tundra: 35,
  mountain: 0,
};

/**
 * Odds of a tree at generation, out of 65536. Trees grow in groves, not as an
 * even carpet: the forest is densest deep inside and thins at its edge, the
 * grove noise opens clearings in it, and out in the open the same noise
 * bunches the scattered trees into copses, with the forest edge fraying out
 * into the meadow.
 */
function treeOdds(t: GeneratedTerrain, forest: number, grove: number): number {
  let odds = TREE_ODDS[t];
  if (t === 'forest') {
    // 0 at the forest edge, 1024 well inside it.
    const inner = Math.min(1024, (forest - FOREST_LEVEL) >> 3);
    odds = FOREST_EDGE_ODDS + (((FOREST_ODDS - FOREST_EDGE_ODDS) * inner) >> 10);
    if (grove < CLEARING_EDGE)
      odds = Math.floor((odds * Math.max(0, grove - CLEARING_CORE)) / (CLEARING_EDGE - CLEARING_CORE));
    return odds;
  }
  if (odds === 0) return 0;
  if (grove > COPSE_LEVEL) odds += (grove - COPSE_LEVEL) * 3;
  if (forest > FOREST_FRINGE && t !== 'sand' && t !== 'mountain') odds += (forest - FOREST_FRINGE) * 5;
  return Math.min(odds, FOREST_ODDS);
}

/** Forest terrain above this forest-noise value. */
const FOREST_LEVEL = 36000;
/** Out in the open, the forest frays out from this forest-noise value up to FOREST_LEVEL. */
const FOREST_FRINGE = 32000;
/** Tree odds at a forest's edge and deep inside it. */
const FOREST_EDGE_ODDS = 38000;
const FOREST_ODDS = 53000;
/** Grove noise below CLEARING_EDGE thins a forest, down to bare ground at CLEARING_CORE. */
const CLEARING_EDGE = 26500;
const CLEARING_CORE = 21000;
/** Grove noise above this bunches open-country trees into copses. */
const COPSE_LEVEL = 44000;

/** Base odds of a tree per terrain, out of 65536 (forest: see treeOdds). */
const TREE_ODDS: Record<GeneratedTerrain, number> = {
  'deep-water': 0,
  'shallow-water': 0,
  sand: 600,
  grass: 1200,
  forest: 46000,
  swamp: 15000,
  tundra: 6000,
  mountain: 3000,
};

/** The lake cell among the four around a tile with the highest surface, or -1. */
function lakeAt(plan: Plan, col: number, row: number): number {
  let best = -1;
  forCorners(plan, col, row, (c) => {
    if (plan.kind[c] === CELL_LAKE && (best < 0 || plan.filled[c]! > plan.filled[best]!)) best = c;
  });
  return best;
}

function nearOcean(plan: Plan, col: number, row: number): boolean {
  let found = false;
  forCorners(plan, col, row, (c) => {
    if (plan.kind[c] === CELL_OCEAN) found = true;
  });
  return found;
}

/** The four plan cells whose centres surround a tile. */
function forCorners(plan: Plan, col: number, row: number, fn: (cell: number) => void): void {
  const half = plan.cellTiles >> 1;
  const cx = (col - half) >> plan.cellShift;
  const cy = (row - half) >> plan.cellShift;
  for (let y = cy; y <= cy + 1; y++) {
    for (let x = cx; x <= cx + 1; x++) {
      fn(clamp(y, 0, plan.h - 1) * plan.w + clamp(x, 0, plan.w - 1));
    }
  }
}

/**
 * Hidden mineral deposits: blobs dropped on random tiles of the chunk, kept on
 * the terrains each kind allows. Mountain kinds come out more often in the
 * north because there are more mountains there, plus each kind's own bias.
 */
function placeDeposits(input: ChunkGenInput, index: number, baseRow: number, out: ChunkArrays): void {
  const { deposits, depositTerrains } = input;
  if (deposits.length === 0) return;
  const rng = new Rng(hash2(subSeed(input.seed, SALT.deposits), index, 0));
  const attempts = Math.floor((8 * 100) / Math.max(1, input.mineralScarcity));
  const amounts = new Map<number, number>();
  const kinds = new Map<number, number>();
  const hMax = Math.max(1, input.heightTiles - 1);
  const water = new Set([input.terrain['deep-water'], input.terrain['shallow-water']]);

  const nearWater = (lx: number, ly: number) => {
    for (let y = Math.max(0, ly - 3); y <= Math.min(CHUNK_SIZE - 1, ly + 3); y++) {
      for (let x = Math.max(0, lx - 3); x <= Math.min(CHUNK_SIZE - 1, lx + 3); x++) {
        if (water.has(out.terrain[(y << CHUNK_SHIFT) | x]!)) return true;
      }
    }
    return false;
  };

  for (let a = 0; a < attempts; a++) {
    const tile = rng.nextInt(CHUNK_TILES);
    const lx = tile & (CHUNK_SIZE - 1);
    const ly = tile >> CHUNK_SHIFT;
    const ter = out.terrain[tile]!;
    const northness = hMax - (baseRow + ly); // hMax at the north edge, 0 at the south
    const weights: number[] = [];
    let total = 0;
    for (let k = 0; k < deposits.length; k++) {
      const d = deposits[k]!;
      let wgt = 0;
      if (depositTerrains[k]!.includes(ter) && (!d.nearWater || nearWater(lx, ly))) {
        wgt = Math.floor((d.weight * (100 * hMax + d.northBias * northness)) / hMax);
      }
      weights.push(wgt);
      total += wgt;
    }
    if (total === 0) continue;
    let pick = rng.nextInt(total);
    let kind = 0;
    while (pick >= weights[kind]!) pick -= weights[kind++]!;
    const d = deposits[kind]!;
    const radius = rng.nextRange(d.minRadius, d.maxRadius);
    const centre = rng.nextRange(d.minAmount, d.maxAmount);
    const here = offsetToAxial(lx, ly);
    for (let y = Math.max(0, ly - radius); y <= Math.min(CHUNK_SIZE - 1, ly + radius); y++) {
      for (let x = Math.max(0, lx - radius - 1); x <= Math.min(CHUNK_SIZE - 1, lx + radius + 1); x++) {
        const t = (y << CHUNK_SHIFT) | x;
        const dist = hexDistance(here, offsetToAxial(x, y));
        if (dist > radius || kinds.has(t) || !depositTerrains[kind]!.includes(out.terrain[t]!)) continue;
        if (dist > 0 && rng.chance(1, 4)) continue; // ragged edges
        kinds.set(t, kind);
        amounts.set(t, Math.max(1, Math.floor((centre * (radius + 1 - dist)) / (radius + 1))));
      }
    }
  }
  for (const t of [...kinds.keys()].sort((a, b) => a - b)) {
    out.deposits.push([t, (kinds.get(t)! << 16) | Math.min(0xffff, amounts.get(t)!)]);
  }
}

/** Reads tiles of the map before it exists, generating the chunks they are in. Slow: for a start's surroundings only. */
function groundReader(input: ChunkGenInput) {
  const chunks = new Map<number, { data: ChunkArrays; deposits: Map<number, number> }>();
  const heightChunks = Math.ceil(input.heightTiles / CHUNK_SIZE);
  const at = (col: number, row: number) => {
    if (col < 0 || row < 0 || col >= input.widthChunks * CHUNK_SIZE || row >= input.heightTiles) return null;
    const index = (row >> CHUNK_SHIFT) * input.widthChunks + (col >> CHUNK_SHIFT);
    if (index >= input.widthChunks * heightChunks) return null;
    let chunk = chunks.get(index);
    if (!chunk) {
      const data = generateChunk(input, index);
      chunks.set(index, (chunk = { data, deposits: new Map(data.deposits) }));
    }
    return { chunk, i: ((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1)) };
  };
  return {
    tile(col: number, row: number): { h: number; t: number } | null {
      const a = at(col, row);
      return a && { h: a.chunk.data.height[a.i]!, t: a.chunk.data.terrain[a.i]! };
    },
    /** (kind << 16) | amount, 0 for none. */
    deposit(col: number, row: number): number {
      const a = at(col, row);
      return (a && a.chunk.deposits.get(a.i)) ?? 0;
    },
  };
}

/** The kind a start's iron hint promises. */
const START_IRON = 'iron-ore';
/** A rocky knoll made for a start without iron nearby: solid within this radius, frayed one tile on. */
const KNOLL_RADIUS = 3;
/** The knoll's iron lies within this many tiles of its middle. */
const KNOLL_IRON = 2;
/** A knoll stands at least this far from its start, past the start kit and the first buildings. */
const KNOLL_FROM = 21;

/**
 * The iron a start can see: the nearest richest tile of an iron deposit within
 * `distance` tiles that its people can walk to, or, where the land has none,
 * the spot for a rocky knoll with iron of its own (`knoll`), on dry ground even
 * enough to mine. Null only when neither is to be had (a start on a tiny
 * island). World shows a surface hint on the tile (`Plan.iron`).
 */
export function findStartIron(
  input: ChunkGenInput,
  start: { col: number; row: number },
  distance: number,
  maxSlope: number,
): { col: number; row: number; knoll: boolean } | null {
  const T = input.terrain;
  const water = (t: number) => t === T['deep-water'] || t === T['shallow-water'];
  const iron = input.deposits.findIndex((d) => d.name === START_IRON);
  const { tile, deposit } = groundReader(input);
  const here = tile(start.col, start.row);
  if (iron < 0 || !here || water(here.t)) return null;
  const origin = offsetToAxial(start.col, start.row);
  const far = (col: number, row: number) => hexDistance(origin, offsetToAxial(col, row));
  const key = (col: number, row: number) => row * 65536 + col;

  // Every tile within the distance its people can walk to.
  const seen = new Set<number>([key(start.col, start.row)]);
  const tiles: { col: number; row: number; d: number }[] = [{ ...start, d: 0 }];
  for (let k = 0; k < tiles.length; k++) {
    const { col, row } = tiles[k]!;
    const h = tile(col, row)!.h;
    for (const [dc, dr] of offsetSteps(row)) {
      const nc = col + dc;
      const nr = row + dr;
      if (seen.has(key(nc, nr)) || far(nc, nr) > distance) continue;
      const n = tile(nc, nr);
      if (!n || water(n.t) || Math.abs(n.h - h) > input.cliffStep) continue;
      seen.add(key(nc, nr));
      tiles.push({ col: nc, row: nr, d: far(nc, nr) });
    }
  }
  tiles.sort((a, b) => a.d - b.d || a.row - b.row || a.col - b.col);

  const ironAt = (col: number, row: number) => {
    const v = deposit(col, row);
    return v > 0 && v >>> 16 === iron ? v & 0xffff : 0;
  };
  for (const { col, row } of tiles) {
    const amount = ironAt(col, row);
    if (amount > 0 && offsetSteps(row).every(([dc, dr]) => ironAt(col + dc, row + dr) <= amount))
      return { col, row, knoll: false };
  }

  /** Dry, walkable and even enough to build on, all over the knoll. */
  const even = (col: number, row: number): boolean => {
    const c = offsetToAxial(col, row);
    for (let y = row - KNOLL_RADIUS; y <= row + KNOLL_RADIUS; y++)
      for (let x = col - KNOLL_RADIUS - 1; x <= col + KNOLL_RADIUS + 1; x++) {
        if (hexDistance(c, offsetToAxial(x, y)) > KNOLL_RADIUS) continue;
        if (!seen.has(key(x, y))) return false;
        const h = tile(x, y)!.h;
        for (const [dc, dr] of offsetSteps(y)) {
          const n = tile(x + dc, y + dr);
          if (!n || Math.abs(n.h - h) > maxSlope) return false;
        }
      }
    return true;
  };
  for (const { col, row, d } of tiles)
    if (d >= KNOLL_FROM && d <= distance - KNOLL_RADIUS && even(col, row)) return { col, row, knoll: true };
  // No even spot: any dry one its people can reach.
  for (const { col, row, d } of tiles) if (d >= KNOLL_FROM) return { col, row, knoll: true };
  return null;
}

/** Tiles around a start the open-land check looks at, and the share of them that must be open. */
const START_ROOM_RADIUS = 14;
const START_ROOM_PERCENT = 60;

/**
 * Whether a start position has room to grow: of the tiles within
 * START_ROOM_RADIUS, enough are open land (not water or mountain, gentle
 * enough to build on) that its people can walk to without crossing a cliff.
 * Generates the chunks around it to see; `input.plan.starts` should hold it,
 * so the start's own open ring and kit are there.
 */
export function startHasRoom(
  input: ChunkGenInput,
  start: { col: number; row: number },
  maxSlope: number,
): boolean {
  const T = input.terrain;
  const water = (t: number) => t === T['deep-water'] || t === T['shallow-water'];
  const { tile } = groundReader(input);
  const origin = offsetToAxial(start.col, start.row);
  const here = tile(start.col, start.row);
  if (!here || water(here.t)) return false;
  const key = (col: number, row: number) => row * 65536 + col;
  const seen = new Set<number>([key(start.col, start.row)]);
  const queue: [number, number][] = [[start.col, start.row]];
  let open = 0;
  let total = 0;
  for (let r = -START_ROOM_RADIUS; r <= START_ROOM_RADIUS; r++)
    total += 2 * START_ROOM_RADIUS + 1 - Math.abs(r);
  for (let k = 0; k < queue.length; k++) {
    const [col, row] = queue[k]!;
    const at = tile(col, row)!;
    let gentle = at.t !== T.mountain;
    for (const [dc, dr] of offsetSteps(row)) {
      const nc = col + dc;
      const nr = row + dr;
      const n = tile(nc, nr);
      if (!n) continue;
      const step = Math.abs(n.h - at.h);
      if (step > maxSlope) gentle = false;
      if (water(n.t) || step > input.cliffStep || seen.has(key(nc, nr))) continue;
      if (hexDistance(origin, offsetToAxial(nc, nr)) > START_ROOM_RADIUS) continue;
      seen.add(key(nc, nr));
      queue.push([nc, nr]);
    }
    if (gentle) open++;
  }
  return open * 100 >= total * START_ROOM_PERCENT;
}
