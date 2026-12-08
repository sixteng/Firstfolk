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
  /** Start positions as tiles. */
  starts: Offset[];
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
} as const;

/** Build the coarse plan for a map of the given size in tiles. */
export function buildPlan(
  seed: number,
  widthTiles: number,
  heightTiles: number,
  settings: GenerationSettings,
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
    starts: [],
    digest: 0,
  };
  plan.starts = placeStarts(plan, settings.starts);
  const hasher = new Hasher();
  for (const a of [elev, filled, mount, temp, moist, seaDist, kind, receiver, flow, river, body, bodyCells]) {
    hasher.bytes(a);
  }
  for (const s of plan.starts) hasher.u32(s.col).u32(s.row);
  plan.digest = hasher.digest();
  return plan;
}

/**
 * Start positions: dry, temperate land near both mountains and water, spread
 * as far apart as the map allows.
 */
function placeStarts(plan: Plan, count: number): Offset[] {
  const { w, h, kind, mount, temp, moist, river, seaDist, cellTiles } = plan;
  if (count <= 0) return [];
  const n = w * h;
  const mountainDist = distanceField(w, h, (c) => mount[c]! >= MOUNTAIN_LEVEL);
  const waterDist = distanceField(w, h, (c) => kind[c] !== CELL_LAND || river[c]! > 0);

  const candidates: number[] = [];
  const scores = new Float64Array(n);
  for (let c = 0; c < n; c++) {
    if (kind[c] !== CELL_LAND || mount[c]! >= MOUNTAIN_LEVEL / 2 || seaDist[c]! < 2) continue;
    const t = temp[c]!;
    let s = moist[c]! - Math.abs(t - 150);
    if (mountainDist[c]! <= 6) s += 120;
    if (waterDist[c]! <= 3) s += 120;
    if (river[c]) s -= 60; // next to a river, not in it
    scores[c] = s;
    candidates.push(c);
  }
  candidates.sort((a, b) => scores[b]! - scores[a]! || a - b);

  const starts: Offset[] = [];
  const chosen: number[] = [];
  let minDist = Math.floor(Math.min(w, h) / (1 + Math.sqrt(count)));
  while (starts.length < count && candidates.length > 0) {
    let picked = -1;
    for (const c of candidates) {
      const a = offsetToAxial(c % w, Math.floor(c / w));
      if (chosen.every((o) => hexDistance(a, offsetToAxial(o % w, Math.floor(o / w))) >= minDist)) {
        picked = c;
        break;
      }
    }
    if (picked < 0) {
      if (minDist === 0) break;
      minDist = Math.floor(minDist / 2);
      continue;
    }
    chosen.push(picked);
    const x = picked % w;
    starts.push({
      col: x * cellTiles + (cellTiles >> 1),
      row: ((picked - x) / w) * cellTiles + (cellTiles >> 1),
    });
  }
  return starts;
}
