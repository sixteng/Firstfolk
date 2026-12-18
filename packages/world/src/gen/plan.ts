import { Hasher } from '@game/sim';
import { offsetToAxial, offsetSteps, hexDistance, type Offset } from '../hex';
import { clamp, fbm, hash2, log2Floor, NOISE_MAX, ridged, subSeed } from './noise';
import type { GenerationSettings } from './settings';

/** What a plan cell is. */
export const CELL_LAND = 0;
export const CELL_OCEAN = 1;
export const CELL_LAKE = 2;

/** Water body id of the ocean. Lakes and rivers come after it. 0 means land. */
export const OCEAN_BODY = 1;

/** Mountain strength from which a cell counts as mountain range (0..255). */
export const MOUNTAIN_LEVEL = 128;

/**
 * The coarse whole-map plan, made once at game start: one cell per
 * `cellTiles` × `cellTiles` tiles. Chunk detail is filled in from it later, so
 * rivers can run across the whole map even though chunks are made one at a time.
 *
 * A pure function of seed and settings. Never changed after it is built.
 */
export interface Plan {
  /** Size in cells. */
  w: number;
  h: number;
  cellShift: number;
  cellTiles: number;
  /** Ground height in height units; the sea is below 0. */
  elev: Int16Array;
  /** Height after the drainage fill: lake surfaces and river levels. */
  filled: Int16Array;
  /** Mountain strength 0..255; MOUNTAIN_LEVEL and up is mountain range. */
  mount: Uint8Array;
  /** Temperature 0 (arctic) .. 255 (hot). */
  temp: Uint8Array;
  /** Moisture 0 (dry) .. 255 (wet). */
  moist: Uint8Array;
  /** Steps to the nearest ocean cell, capped at 255. */
  seaDist: Uint8Array;
  /** CELL_LAND, CELL_OCEAN or CELL_LAKE. */
  kind: Uint8Array;
  /** Cell this one drains into, or -1 for the ocean. */
  receiver: Int32Array;
  /** Rain drained through this cell. */
  flow: Float64Array;
  /** River width in sixteenths of a tile, 0 if no river leaves this cell. */
  river: Uint8Array;
  /** Water body id per cell (ocean, lake or river), 0 for dry land. */
  body: Uint16Array;
  /** Number of water bodies, including the unused id 0. */
  bodyCount: number;
  /** Cells covered per body: lakes and the ocean count area, rivers count length. */
  bodyCells: Uint32Array;
  /**
   * Massif cores: mountain strength from which a range is impassable peak
   * (terraced into cliffs), and 1 for each plan cell at or above it.
   */
  coreLevel: number;
  core: Uint8Array;
  /**
   * Passes through the massifs, as tile coordinates: from (col, row) to
   * (col, row), four numbers per pass. A pass is a walkable saddle from the
   * flank on one side to the flank on the other.
   */
  passes: Int32Array;
  /** Start positions as tiles. */
  starts: Offset[];
  /**
   * Each start's own mineral sites, as tiles: the centre of its iron site and of
   * its salt site (col, row, col, row), four numbers per start. Both lie in the
   * nearest mountain a walk away, so iron and salt are within reach of every
   * start, about as far as for the others. (The deposits themselves stay hidden.)
   */
  minerals: Int32Array;
  /**
   * Iron each start can see from the first day (see `findStartIron`): the tile
   * that always shows its surface hint (col, row), and 1 if the ground there is
   * a rocky knoll made for it; three numbers per start that has one.
   */
  iron: Int32Array;
  /** Hash of everything above, so the state hash covers the plan without rehashing it. */
  digest: number;
}

/** A heap of float keys (exact integers). Pops the smallest. */
class KeyHeap {
  private keys = new Float64Array(1024);
  size = 0;

  push(key: number): void {
    if (this.size === this.keys.length) {
      const grown = new Float64Array(this.keys.length * 2);
      grown.set(this.keys);
      this.keys = grown;
    }
    const k = this.keys;
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (k[parent]! <= key) break;
      k[i] = k[parent]!;
      i = parent;
    }
    k[i] = key;
  }

  pop(): number {
    const k = this.keys;
    const top = k[0]!;
    const last = k[--this.size]!;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= this.size) break;
      if (child + 1 < this.size && k[child + 1]! < k[child]!) child++;
      if (k[child]! >= last) break;
      k[i] = k[child]!;
      i = child;
    }
    k[i] = last;
    return top;
  }
}

/** Value at the given percentile of an array, 0..100. */
function percentile(values: ArrayLike<number>, percent: number): number {
  if (values.length === 0) return 0;
  const sorted = Float64Array.from(values).sort();
  return sorted[clamp(Math.floor((sorted.length * percent) / 100), 0, sorted.length - 1)]!;
}

/** Breadth-first steps from every source cell, capped at 255. */
function distanceField(w: number, h: number, isSource: (cell: number) => boolean): Uint8Array {
  const n = w * h;
  const dist = new Uint8Array(n).fill(255);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (let c = 0; c < n; c++) {
    if (isSource(c)) {
      dist[c] = 0;
      queue[tail++] = c;
    }
  }
  while (head < tail) {
    const c = queue[head++]!;
    const d = dist[c]!;
    if (d === 254) continue;
    const x = c % w;
    const y = (c - x) / w;
    for (const [dx, dy] of offsetSteps(y)) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nc = ny * w + nx;
      if (dist[nc]! <= d + 1) continue;
      dist[nc] = d + 1;
      queue[tail++] = nc;
    }
  }
  return dist;
}

/** Salts so each field gets its own noise. */
const SALT = {
  continents: 1,
  ridges: 2,
  ranges: 3,
  temperature: 4,
  moisture: 5,
  roughness: 6,
  drainage: 7,
  passes: 8,
} as const;

/** Cells a pass reaches past the core on each side, so it ends on the open flank. */
const PASS_EXTEND = 1;
/** A massif core of at least this many cells gets a pass; this many and more get two. */
const PASS_MIN_CELLS = 3;
const TWO_PASS_CELLS = 12;

/**
 * Tells whether a start position works out on the ground: enough open land
 * its people can walk to. World generates the tiles around it to answer.
 */
export type StartCheck = (plan: Plan, start: Offset) => boolean;

/** Where a start of a nearly finished plan sees iron, and whether the land needs a knoll for it. */
export type IronFinder = (plan: Plan, start: Offset) => (Offset & { knoll: boolean }) | null;

/** Build the coarse plan for a map of the given size in tiles. */
export function buildPlan(
  seed: number,
  widthTiles: number,
  heightTiles: number,
  settings: GenerationSettings,
  checkStart?: StartCheck,
  findIron?: IronFinder,
): Plan {
  const cellTiles = settings.planCellTiles;
  const cellShift = log2Floor(cellTiles);
  if (1 << cellShift !== cellTiles || cellTiles > 64) {
    throw new Error('planCellTiles must be a power of two, at most 64');
  }
  const w = Math.max(1, widthTiles >> cellShift);
  const h = Math.max(1, heightTiles >> cellShift);
  const n = w * h;
  if (n > 1048576) throw new Error('Map too large for the plan: raise planCellTiles');

  // --- Continents: low-frequency noise, pushed under the sea near the map edge.
  const contShift = Math.max(1, log2Floor(Math.max(2, Math.floor(Math.min(w, h) / 3))));
  const edge = Math.max(1, Math.floor(Math.min(w, h) / 20));
  const base = new Uint16Array(n);
  const contSeed = subSeed(seed, SALT.continents);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let b = fbm(contSeed, x, y, contShift, 5);
      const d = Math.min(x, y, w - 1 - x, h - 1 - y);
      if (d < edge) b = Math.floor((b * d) / edge);
      base[y * w + x] = b;
    }
  }
  const seaLevel = settings.waterPercent <= 0 ? 0 : percentile(base, settings.waterPercent);

  // --- Mountain ranges: ridged noise inside a "ranges" mask, stronger in the north.
  const score = new Float64Array(n);
  const ridgeSeed = subSeed(seed, SALT.ridges);
  const rangeSeed = subSeed(seed, SALT.ranges);
  const ridgeShift = Math.max(1, contShift - 1);
  for (let y = 0; y < h; y++) {
    const northness = h > 1 ? (h - 1 - y) / (h - 1) : 0;
    for (let x = 0; x < w; x++) {
      const r = ridged(ridgeSeed, x, y, ridgeShift, 4);
      const mask = clamp(
        Math.floor(((fbm(rangeSeed, x, y, contShift, 2) - 24000) * NOISE_MAX) / 22000),
        0,
        NOISE_MAX,
      );
      score[y * w + x] = Math.floor(
        (((r * mask) / NOISE_MAX) * (100 + settings.northMountainBias * northness)) / 100,
      );
    }
  }
  const landScores: number[] = [];
  for (let c = 0; c < n; c++) if (base[c]! >= seaLevel) landScores.push(score[c]!);
  const mountainLine = percentile(landScores, 100 - settings.mountainPercent);
  const band = Math.max(1, Math.floor(mountainLine / 3));

  // Heights in 1/256 height units. Drainage needs this precision: with whole
  // units the lowlands are wide flat terraces and rivers cross them in straight lines.
  const roughSeed = subSeed(seed, SALT.roughness);
  const fine = new Int32Array(n);
  const elev = new Int16Array(n);
  const mount = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    const b = base[c]!;
    if (b < seaLevel) {
      // At least 4 deep, so tile detail does not scatter sandbanks along every coast.
      fine[c] = -1024 - Math.floor(((seaLevel - 1 - b) * 36 * 256) / Math.max(1, seaLevel));
    } else {
      const m = clamp(Math.floor(((score[c]! - (mountainLine - band)) * MOUNTAIN_LEVEL) / band), 0, 255);
      mount[c] = m;
      // Small-scale roughness, so rivers wander instead of running straight down long smooth slopes.
      const x = c % w;
      const rough = Math.floor(((fbm(roughSeed, x, (c - x) / w, 3, 2) - 32768) * 512) / 32768);
      fine[c] = Math.max(
        256,
        256 +
          Math.floor(((b - seaLevel) * 28 * 256) / (NOISE_MAX + 1 - seaLevel)) +
          Math.floor((m * m * 90 * 256) / 65025) +
          rough,
      );
    }
    elev[c] = fine[c]! >> 8;
  }

  // --- Ocean: sea cells connected to the map edge. Other low cells become lakes later.
  const kind = new Uint8Array(n);
  {
    const queue = new Int32Array(n);
    let head = 0;
    let tail = 0;
    for (let c = 0; c < n; c++) {
      const x = c % w;
      const y = (c - x) / w;
      if ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && elev[c]! < 0) {
        kind[c] = CELL_OCEAN;
        queue[tail++] = c;
      }
    }
    while (head < tail) {
      const c = queue[head++]!;
      const x = c % w;
      const y = (c - x) / w;
      for (const [dx, dy] of offsetSteps(y)) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nc = ny * w + nx;
        if (kind[nc] === CELL_OCEAN || elev[nc]! >= 0) continue;
        kind[nc] = CELL_OCEAN;
        queue[tail++] = nc;
      }
    }
  }
  const seaDist = distanceField(w, h, (c) => kind[c] === CELL_OCEAN);

  // --- Climate. Latitude sets temperature (north is cold), height cools it.
  const temp = new Uint8Array(n);
  const moist = new Uint8Array(n);
  const tempSeed = subSeed(seed, SALT.temperature);
  const moistSeed = subSeed(seed, SALT.moisture);
  for (let y = 0; y < h; y++) {
    const lat = h > 1 ? Math.floor((y * 256) / (h - 1)) : 128; // 0 north .. 256 south
    const band = 120 + Math.floor(((((lat - 128) * 180) / 256) * settings.climateStrength) / 100);
    for (let x = 0; x < w; x++) {
      const c = y * w + x;
      const wobble = Math.floor((fbm(tempSeed, x, y, contShift, 3) - 32768) / 1200);
      temp[c] = clamp(band + wobble - Math.max(0, elev[c]!), 0, 255);
      const wet = Math.floor((fbm(moistSeed, x, y, Math.max(1, contShift - 1), 3) * 180) / NOISE_MAX);
      moist[c] = clamp(wet + Math.max(0, 80 - seaDist[c]! * 3), 0, 255);
    }
  }

  // --- Drainage: priority flood from the ocean. Each cell drains into the cell
  // that reached it, which gives every land cell a downhill path to the sea and
  // fills basins up to their spill level (lakes).
  const fineFilled = new Int32Array(fine);
  const receiver = new Int32Array(n).fill(-1);
  const order = new Int32Array(n);
  let orderLength = 0;
  {
    const closed = new Uint8Array(n);
    const heap = new KeyHeap();
    // Key: filled height, then (inside a filled basin) the lowest real ground
    // first, so rivers crossing a basin follow its valley floor instead of
    // running in straight lines; then the cell index. Fits in 53 bits.
    const CELLS = 1048576; // 2^20
    const DEPTH = 65536; // 2^16
    const push = (c: number) => {
      const depth = Math.min(DEPTH - 1, fineFilled[c]! - fine[c]!);
      heap.push(((fineFilled[c]! + 65536) * DEPTH + (DEPTH - 1 - depth)) * CELLS + c);
    };
    let anyOcean = false;
    for (let c = 0; c < n; c++) {
      if (kind[c] === CELL_OCEAN) {
        closed[c] = 1;
        push(c);
        anyOcean = true;
      }
    }
    if (!anyOcean) {
      // No sea at all: the map edge is the outlet.
      for (let c = 0; c < n; c++) {
        const x = c % w;
        const y = (c - x) / w;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
          closed[c] = 1;
          push(c);
        }
      }
    }
    while (heap.size > 0) {
      const key = heap.pop();
      const c = key % CELLS;
      order[orderLength++] = c;
      const x = c % w;
      const y = (c - x) / w;
      for (const [dx, dy] of offsetSteps(y)) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nc = ny * w + nx;
        if (closed[nc]) continue;
        closed[nc] = 1;
        fineFilled[nc] = Math.max(fine[nc]!, fineFilled[c]!);
        receiver[nc] = c;
        push(nc);
      }
    }
  }
  // On open slopes, pick the downhill neighbour at random, weighted by the drop.
  // Always taking the steepest one makes rivers run in straight grid lines.
  // Flats inside filled basins keep the flood's choice. Strictly downhill
  // receivers keep the network free of loops and `order` upstream-last.
  const pickSeed = subSeed(seed, SALT.drainage);
  for (let c = 0; c < n; c++) {
    if (kind[c] === CELL_OCEAN) continue;
    const x = c % w;
    const y = (c - x) / w;
    const here = fineFilled[c]!;
    let total = 0;
    const drops: number[] = [];
    const cells: number[] = [];
    for (const [dx, dy] of offsetSteps(y)) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nc = ny * w + nx;
      const drop = here - fineFilled[nc]!;
      if (drop <= 0) continue;
      drops.push(drop);
      cells.push(nc);
      total += drop;
    }
    if (total === 0) continue;
    let pick = hash2(pickSeed, x, y) % total;
    let k = 0;
    while (pick >= drops[k]!) pick -= drops[k++]!;
    receiver[c] = cells[k]!;
  }

  const filled = new Int16Array(n);
  for (let c = 0; c < n; c++) {
    filled[c] = fineFilled[c]! >> 8;
    if (kind[c] === CELL_OCEAN) continue;
    if (elev[c]! < 0 || fineFilled[c]! - fine[c]! >= settings.lakeMinDepth * 256) kind[c] = CELL_LAKE;
  }

  // Rain runs downstream: visit cells from the most upstream to the outlets.
  const flow = new Float64Array(n);
  for (let c = 0; c < n; c++) if (kind[c] !== CELL_OCEAN) flow[c] = 1 + (moist[c]! >> 6);
  for (let i = orderLength - 1; i >= 0; i--) {
    const c = order[i]!;
    const r = receiver[c]!;
    if (r >= 0) flow[r] = flow[r]! + flow[c]!;
  }

  // A river leaves a cell when enough rain drains through it. Inside a lake
  // only the outlet carries one.
  const river = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    if (kind[c] === CELL_OCEAN || flow[c]! < settings.riverThreshold) continue;
    const r = receiver[c]!;
    if (kind[c] === CELL_LAKE && r >= 0 && kind[r] === CELL_LAKE) continue;
    river[c] = Math.min(80, Math.floor(10 + 11 * Math.sqrt(flow[c]! / settings.riverThreshold)));
  }

  // --- Water bodies: the ocean, each lake, each river network.
  const body = new Uint16Array(n);
  let nextBody = OCEAN_BODY + 1;
  const newBody = () => {
    if (nextBody > 0xffff) throw new Error('Too many water bodies for this map');
    return nextBody++;
  };
  for (let c = 0; c < n; c++) if (kind[c] === CELL_OCEAN) body[c] = OCEAN_BODY;
  {
    const queue = new Int32Array(n);
    for (let start = 0; start < n; start++) {
      if (kind[start] !== CELL_LAKE || body[start]) continue;
      const id = newBody();
      body[start] = id;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      while (head < tail) {
        const c = queue[head++]!;
        const x = c % w;
        const y = (c - x) / w;
        for (const [dx, dy] of offsetSteps(y)) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nc = ny * w + nx;
          if (kind[nc] !== CELL_LAKE || body[nc]) continue;
          body[nc] = id;
          queue[tail++] = nc;
        }
      }
    }
  }
  // Rivers: outlets first, so a tributary joins the network it flows into.
  for (let i = 0; i < orderLength; i++) {
    const c = order[i]!;
    if (kind[c] !== CELL_LAND || !river[c]) continue;
    const r = receiver[c]!;
    body[c] = r >= 0 && kind[r] === CELL_LAND && river[r] ? body[r]! : newBody();
  }
  const bodyCells = new Uint32Array(nextBody);
  for (let c = 0; c < n; c++) if (body[c]) bodyCells[body[c]!]++;

  const plan: Plan = {
    w,
    h,
    cellShift,
    cellTiles,
    elev,
    filled,
    mount,
    temp,
    moist,
    seaDist,
    kind,
    receiver,
    flow,
    river,
    body,
    bodyCount: nextBody,
    bodyCells,
    coreLevel: coreLevelFor(settings.ruggedness),
    core: new Uint8Array(n),
    passes: new Int32Array(0),
    starts: [],
    minerals: new Int32Array(0),
    iron: new Int32Array(0),
    digest: 0,
  };
  placePasses(plan, subSeed(seed, SALT.passes), settings.ruggedness);
  plan.starts = placeStarts(plan, settings.starts, checkStart);
  plan.minerals = placeMinerals(plan);
  if (findIron) {
    const iron: number[] = [];
    for (const start of plan.starts) {
      const at = findIron(plan, start);
      if (at) iron.push(at.col, at.row, at.knoll ? 1 : 0);
    }
    plan.iron = Int32Array.from(iron);
  }
  const hasher = new Hasher();
  for (const a of [elev, filled, mount, temp, moist, seaDist, kind, receiver, flow, river, body, bodyCells]) {
    hasher.bytes(a);
  }
  hasher.u32(plan.coreLevel).bytes(plan.core).bytes(plan.passes);
  for (const s of plan.starts) hasher.u32(s.col).u32(s.row);
  hasher.bytes(plan.minerals).bytes(plan.iron);
  plan.digest = hasher.digest();
  return plan;
}

/** Mountain strength from which a range is impassable peak: lower when rugged. */
export function coreLevelFor(ruggedness: number): number {
  return clamp(255 - Math.floor((ruggedness * 2) / 5), 170, 250);
}

/**
 * Massifs and their passes. Every connected group of core cells is one
 * massif; a big enough one gets one or two passes, each a straight cut
 * across it at right angles to its long side, from open flank to open flank.
 */
function placePasses(plan: Plan, seed: number, ruggedness: number): void {
  const { w, h, mount, kind, core, coreLevel, cellTiles } = plan;
  const n = w * h;
  for (let c = 0; c < n; c++) if (kind[c] === CELL_LAND && mount[c]! >= coreLevel) core[c] = 1;
  /** A straight cut across the massif through a cell: its two ends on open land as tiles, or null. */
  const cut = (at: number, alongX: boolean): number[] | null => {
    const ends: number[] = [];
    for (const dir of [-1, 1]) {
      let x = at % w;
      let y = (at - x) / w;
      let past = 0;
      for (;;) {
        if (alongX) y += dir;
        else x += dir;
        if (x < 0 || y < 0 || x >= w || y >= h) return null;
        const c = y * w + x;
        if (kind[c] !== CELL_LAND) return null;
        if (core[c]) {
          if (past > 0) return null; // out and back into the core: not a clean cut
          continue;
        }
        if (++past > PASS_EXTEND) break;
      }
      ends.push(x * cellTiles + (cellTiles >> 1), y * cellTiles + (cellTiles >> 1));
    }
    return ends;
  };
  const seen = new Uint8Array(n);
  const passes: number[] = [];
  const queue = new Int32Array(n);
  for (let start = 0; start < n; start++) {
    if (!core[start] || seen[start]) continue;
    // One massif: its cells, in the order found (row-major start, breadth first).
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    while (head < tail) {
      const c = queue[head++]!;
      const x = c % w;
      const y = (c - x) / w;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      for (const [dx, dy] of offsetSteps(y)) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nc = ny * w + nx;
        if (!core[nc] || seen[nc]) continue;
        seen[nc] = 1;
        queue[tail++] = nc;
      }
    }
    const size = tail;
    if (size < PASS_MIN_CELLS) continue;
    const cells = Array.from(queue.subarray(0, size));
    const count = size >= TWO_PASS_CELLS || ruggedness < 80 ? 2 : 1;
    // Long side first: passes cross it at right angles. If no cut that way
    // reaches open land on both sides (a lake, the sea), try the other way.
    const longX = maxX - minX >= maxY - minY;
    let made = 0;
    const madeAt: number[] = [];
    for (const alongX of [longX, !longX]) {
      const main = (c: number) => (alongX ? c % w : Math.floor(c / w));
      cells.sort((a, b) => main(a) - main(b) || a - b);
      // Spread along the massif first (thirds for two), then anywhere else, nudged by the seed.
      const tries: number[] = [];
      for (let k = 0; k < count; k++) tries.push(Math.floor(((k + 1) * size) / (count + 1)));
      for (let j = 0; j < 12; j++) tries.push(Math.floor(((((j * 5) % 12) + 0.5) * size) / 12));
      for (const t of tries) {
        if (made >= count) break;
        const nudge = (hash2(seed, start, t) % 5) - 2;
        const at = cells[clamp(t + nudge, 0, size - 1)]!;
        // Not right beside another pass of this massif.
        if (madeAt.some((o) => Math.abs(main(o) - main(at)) < 3)) continue;
        const ends = cut(at, alongX);
        if (!ends) continue;
        passes.push(...ends);
        madeAt.push(at);
        made++;
      }
    }
  }
  plan.passes = Int32Array.from(passes);
}

/** River width (sixteenths of a tile) from which a river has a deep channel nobody fords. */
const DEEP_RIVER = 32;

/** Breadth-first steps over the cells `open` allows, from every source; UNREACHED where none leads. */
const UNREACHED = 0xffff;
function walkDistance(plan: Plan, open: Uint8Array, sources: number[]): Uint16Array {
  const { w, h } = plan;
  const dist = new Uint16Array(w * h).fill(UNREACHED);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  for (const c of sources) {
    if (!open[c] || dist[c] === 0) continue;
    dist[c] = 0;
    queue[tail++] = c;
  }
  while (head < tail) {
    const c = queue[head++]!;
    const d = dist[c]!;
    const x = c % w;
    const y = (c - x) / w;
    for (const [dx, dy] of offsetSteps(y)) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nc = ny * w + nx;
      if (!open[nc] || dist[nc]! <= d + 1) continue;
      dist[nc] = d + 1;
      queue[tail++] = nc;
    }
  }
  return dist;
}

/** Coarse walkable land: no sea or lake, no massif core, no deep river. */
function openCells(plan: Plan): Uint8Array {
  const { kind, core, river } = plan;
  const open = new Uint8Array(kind.length);
  for (let c = 0; c < open.length; c++) {
    open[c] = kind[c] === CELL_LAND && !core[c] && river[c]! < DEEP_RIVER ? 1 : 0;
  }
  return open;
}

/**
 * A plan cell whose ground is mountain (where mines go), by the chunks' own
 * rule with a margin: mountain strength and height, or alpine height.
 */
function isMineCell(plan: Plan, c: number): boolean {
  const elev = plan.elev[c]!;
  return elev >= 45 || (plan.mount[c]! >= MOUNTAIN_LEVEL + 24 && elev >= 20);
}

/** Plan cells a start's mines may be from it at most, walking: 5 cells, 80 tiles (rules relax if no start fits). */
const MINERAL_WALK = 5;

/**
 * Every start's iron and salt site: side by side in the nearest mountain cell
 * by walk, iron to the west of its centre and salt to the east. Tiles from the
 * plan alone, so the chunks stamp the deposits without looking further.
 */
function placeMinerals(plan: Plan): Int32Array {
  const { w, cellTiles } = plan;
  const open = openCells(plan);
  const out: number[] = [];
  const half = cellTiles >> 1;
  for (const start of plan.starts) {
    const from =
      clamp(start.row >> plan.cellShift, 0, plan.h - 1) * w + clamp(start.col >> plan.cellShift, 0, w - 1);
    const dist = walkDistance(plan, open, [from]);
    let site = -1;
    for (let c = 0; c < dist.length; c++) {
      if (dist[c] === UNREACHED || dist[c] === 0 || !isMineCell(plan, c)) continue;
      if (site < 0 || dist[c]! < dist[site]!) site = c;
    }
    if (site < 0) {
      out.push(-1, -1, -1, -1);
      continue;
    }
    const x = site % w;
    const col = x * cellTiles + half;
    const row = ((site - x) / w) * cellTiles + half;
    out.push(col - (half >> 1), row, col + (half >> 1), row);
  }
  return Int32Array.from(out);
}

/**
 * Start positions: dry, temperate land near both mountains and water, spread
 * as far apart as the map allows, and fair to each other. Every start is
 * joined to the others over land (around massifs, not across deep rivers),
 * has a pass and minerals about as far away as the first start has, and
 * passes `checkStart` (enough open land on the ground). A start that fails
 * moves to the next best spot; the rules relax only if no spot fits.
 */
function placeStarts(plan: Plan, count: number, checkStart?: StartCheck): Offset[] {
  const { w, h, kind, mount, temp, moist, river, seaDist, cellTiles, passes } = plan;
  if (count <= 0) return [];
  const n = w * h;
  const waterDist = distanceField(w, h, (c) => kind[c] !== CELL_LAND || river[c]! > 0);
  const open = openCells(plan);
  // Minerals: the walk to the nearest mountain, where mines can go.
  const flanks: number[] = [];
  for (let c = 0; c < n; c++) if (open[c] && isMineCell(plan, c)) flanks.push(c);
  const mountainDist = walkDistance(plan, open, flanks);
  const cellOf = (col: number, row: number) =>
    clamp(row >> plan.cellShift, 0, h - 1) * w + clamp(col >> plan.cellShift, 0, w - 1);
  const passEnds: number[] = [];
  for (let p = 0; p < passes.length; p += 2) passEnds.push(cellOf(passes[p]!, passes[p + 1]!));
  const passDist = walkDistance(plan, open, passEnds);

  const candidates: number[] = [];
  const scores = new Float64Array(n);
  for (let c = 0; c < n; c++) {
    if (!open[c] || mount[c]! >= MOUNTAIN_LEVEL / 2 || seaDist[c]! < 2) continue;
    const t = temp[c]!;
    let s = moist[c]! - Math.abs(t - 150);
    if (mountainDist[c]! <= MINERAL_WALK) s += 120;
    if (waterDist[c]! <= 3) s += 120;
    if (passDist[c]! <= 12) s += 60;
    if (river[c]) s -= 60; // next to a river, not in it
    scores[c] = s;
    candidates.push(c);
  }
  candidates.sort((a, b) => scores[b]! - scores[a]! || a - b);

  const tileOf = (c: number): Offset => {
    const x = c % w;
    return { col: x * cellTiles + (cellTiles >> 1), row: ((c - x) / w) * cellTiles + (cellTiles >> 1) };
  };
  // Ground checks are slow (they generate chunks): each cell at most once, and a budget.
  const checked = new Map<number, boolean>();
  let budget = 40 * count;
  const groundOk = (c: number): boolean => {
    if (!checkStart) return true;
    let ok = checked.get(c);
    if (ok === undefined) {
      if (budget <= 0) return false;
      budget--;
      ok = checkStart(plan, tileOf(c));
      checked.set(c, ok);
    }
    return ok;
  };

  const starts: Offset[] = [];
  const chosen: number[] = [];
  let reach: Uint16Array | null = null; // walk distance from the first start: the land it joins
  let minDist = Math.floor(Math.min(w, h) / (1 + Math.sqrt(count)));
  let tolerance = 4;
  let ground = true;
  while (starts.length < count && candidates.length > 0) {
    let picked = -1;
    for (const c of candidates) {
      const a = offsetToAxial(c % w, Math.floor(c / w));
      if (!chosen.every((o) => hexDistance(a, offsetToAxial(o % w, Math.floor(o / w))) >= minDist)) continue;
      if (chosen.includes(c)) continue;
      const first = chosen[0];
      if (first !== undefined) {
        if (reach![c] === UNREACHED) continue;
        if (Math.abs(passDist[c]! - passDist[first]!) > tolerance) continue;
        if (Math.abs(mountainDist[c]! - mountainDist[first]!) > tolerance) continue;
      }
      if (mountainDist[c]! > MINERAL_WALK + tolerance) continue;
      if (ground && !groundOk(c)) continue;
      picked = c;
      break;
    }
    if (picked < 0) {
      // Relax: closer together first, then less alike, then without the ground check.
      if (minDist > 2) minDist = Math.floor(minDist / 2);
      else if (tolerance < 64) tolerance *= 2;
      else if (ground && checkStart) ground = false;
      else if (minDist > 0) minDist = 0;
      else break;
      continue;
    }
    if (chosen.length === 0) reach = walkDistance(plan, open, [picked]);
    chosen.push(picked);
    starts.push(tileOf(picked));
  }
  return starts;
}
