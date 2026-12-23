import './events';
import { defineModule, intArg, maxArgs, wordArg, type ModuleContext } from '@game/sim';
import {
  ANY_MOUNTAIN_BUILDING,
  CHUNK_SHIFT,
  CHUNK_SIZE,
  hexDistance,
  offsetSteps,
  offsetToAxial,
  type DenseLayerWriter,
  type WorldService,
} from '@game/world';

/**
 * What each player knows of the map: which tiles a prospector has searched,
 * and the mineral finds there. Kept in one dense layer per player (player 0's
 * is `knowledge`, the others `knowledge-1`…), so it is saved and hashed with
 * the map. Only player 0's layer is sent to the renderer: finds are private.
 *
 * Layer values: 0 = never searched, EMPTY = searched and nothing hidden there,
 * otherwise a find (see `decodeFind`): the deposit kind, the size band of the
 * whole deposit as it was when found, and whether a deeper survey has measured it.
 *
 * Which deposit kinds are hidden is World's data (`deposits[].hidden`). With
 * `hiddenDeposits` off (a sandbox setting), every deposit counts as known.
 */
export const KNOWLEDGE_LAYER = 'knowledge';
export const knowledgeLayerId = (player: number): string =>
  player === 0 ? KNOWLEDGE_LAYER : `${KNOWLEDGE_LAYER}-${player}`;

/** Layer value of a searched tile with nothing hidden in it. */
export const EMPTY = 1;
const FOUND = 2;
const SURVEYED = 16;
const KIND_SHIFT = 5;

/** Size bands of a whole deposit, smallest first. */
export const SIZE_BANDS = ['small', 'medium', 'large'] as const;
export const bandName = (band: number): string => SIZE_BANDS[band] ?? 'small';

export interface FindInfo {
  /** Deposit kind index (World's `depositKinds`). */
  kind: number;
  /** 0 small, 1 medium, 2 large: the whole deposit's size when it was found. */
  band: number;
  /** A deeper survey has measured it. */
  surveyed: boolean;
}

/** A layer value as a find, or null if the tile holds none. */
export function decodeFind(value: number): FindInfo | null {
  if ((value & FOUND) === 0) return null;
  return { kind: value >>> KIND_SHIFT, band: (value >>> 2) & 3, surveyed: (value & SURVEYED) !== 0 };
}

const encodeFind = (kind: number, band: number, surveyed: boolean): number =>
  FOUND | (band << 2) | (surveyed ? SURVEYED : 0) | (kind << KIND_SHIFT);

export interface KnowledgeConfig {
  /** Off for sandbox play and tests: every deposit counts as known and mines go anywhere. */
  hiddenDeposits: boolean;
  /** Players with a knowledge layer of their own. */
  players: number;
  /** Terrains a prospector searches: where hidden deposits lie. */
  terrains: string[];
  /** Total amount from which a whole deposit counts as medium, then large, where deposits hold their listed amounts (World's depositPercent 100). */
  bands: number[];
  /** Prospecting cycles a deeper survey takes. */
  surveyDigs: number;
  /** How far a mine reaches: a survey's best mine tile covers the most ore within this. */
  mineReach: number;
}

/** A deeper survey's result: the exact amounts, and where a mine reaches the most. */
export interface DepositSurvey {
  player: number;
  kind: number;
  /** The marker the order was given on. */
  col: number;
  row: number;
  /** Deposit tiles and units in them when measured. */
  tiles: number;
  total: number;
  /** The tile a mine placed on would reach the most ore from, or null if the deposit was gone. */
  best: { col: number; row: number } | null;
  /** Units a mine on the best tile reaches. */
  bestReach: number;
}

export interface SurveyOrder {
  player: number;
  col: number;
  row: number;
  /** Prospecting cycles spent on it so far. */
  digs: number;
}

export interface KnowledgeState {
  /** Knowledge layer per player. */
  layers: DenseLayerWriter[];
  /** By terrain id: searched by prospectors. */
  terrains: boolean[];
  /** Deeper surveys asked for, in the order given. */
  orders: SurveyOrder[];
  /** Deeper surveys done, in the order finished. */
  surveys: DepositSurvey[];
  /** Counts every change, so views know when to ask again. */
  version: number;
}

/** What a prospector's hut has done around it, for its panel. */
export interface ProspectArea {
  col: number;
  row: number;
  reach: number;
  /** Tiles in reach a prospector searches, and how many of them are searched. */
  tiles: number;
  searched: number;
  /** Found tiles in reach, by deposit kind name. */
  finds: Record<string, number>;
  /** True when nothing in reach is left to search and no survey is waiting. */
  done: boolean;
  /** A deeper survey under way in reach: its marker and cycles done of needed. */
  survey: { col: number; row: number; digs: number; need: number } | null;
}

/** What the main thread needs: views ask the queries again when `version` changes. */
export interface KnowledgeSnapshot {
  version: number;
  /** False in a game where every deposit counts as known. */
  hiddenDeposits: boolean;
  /** Deposit kind names, and which of them are hidden. Sent every time: they are tiny. */
  kinds: string[];
  hidden: boolean[];
  /** Player 0's survey orders and results. */
  orders: { col: number; row: number; digs: number; need: number }[];
  surveys: (Omit<DepositSurvey, 'player' | 'kind'> & { kind: string })[];
  /** Where each prospector's hut (by its tile) dug last, for drawing the prospector there. */
  digs: { col: number; row: number; at: { col: number; row: number }; survey: boolean }[];
}

export interface KnowledgeService {
  /** Whether a prospector at (col, row) has work: unsearched tiles in reach, or a survey order. */
  canProspect(player: number, col: number, row: number, reach: number): boolean;
  /**
   * One prospecting cycle for the hut on (col, row): a share of a survey order
   * in reach if there is one, else a dig at the best unsearched tile, which
   * searches it and its six neighbours. Veins come first: tiles next to a find.
   */
  prospect(player: number, col: number, row: number, reach: number): void;
  /**
   * Does the player know a find of one of these deposit kinds (by kind index)
   * within `reach` of a tile? Kinds that are not hidden, and every kind in a
   * game without hidden deposits, always count as known.
   */
  knowsFind(player: number, kinds: readonly boolean[], col: number, row: number, reach: number): boolean;
}

declare module '@game/sim' {
  interface Services {
    knowledge: KnowledgeService;
  }
}

type Ctx = ModuleContext<KnowledgeConfig>;

/** Largest deposit measured tile by tile: a cap on cost, far above any generated deposit. */
const MAX_DEPOSIT_TILES = 512;
const MAX_REVEAL_RADIUS = 64;

/** View-only memory, kept out of the state (never saved or hashed): where each hut dug last. */
const lastDigs = new WeakMap<KnowledgeState, Map<number, { col: number; row: number; survey: boolean }>>();
const digsOf = (s: KnowledgeState) => {
  let m = lastDigs.get(s);
  if (!m) lastDigs.set(s, (m = new Map()));
  return m;
};

/** Calls `visit` for each tile within `reach` of (col, row), row by row, with its distance. */
function around(
  world: WorldService,
  col: number,
  row: number,
  reach: number,
  visit: (x: number, y: number, d: number) => void,
): void {
  const here = offsetToAxial(col, row);
  for (let y = row - reach; y <= row + reach; y++) {
    for (let x = col - reach - 1; x <= col + reach + 1; x++) {
      if (!world.layers.inBounds(x, y)) continue;
      const d = hexDistance(here, offsetToAxial(x, y));
      if (d <= reach) visit(x, y, d);
    }
  }
}

function layerOf(s: KnowledgeState, player: number): DenseLayerWriter {
  const layer = s.layers[player];
  if (!layer) throw new Error(`No player ${player}`);
  return layer;
}

/** A tile prospectors search: on the map and of a searched terrain. */
function searchable(
  s: KnowledgeState,
  world: WorldService,
  terrain: { get(c: number, r: number): number },
  col: number,
  row: number,
): boolean {
  return world.layers.inBounds(col, row) && s.terrains[terrain.get(col, row)] === true;
}

/** The tiles of the deposit on a tile: connected tiles of the same kind, sorted by tile index. */
function depositTiles(
  world: WorldService,
  col: number,
  row: number,
): { col: number; row: number; amount: number }[] {
  const first = world.deposit(col, row);
  if (!first || first.amount <= 0) return [];
  const width = world.layers.widthTiles;
  const seen = new Set<number>([row * width + col]);
  const queue = [row * width + col];
  const out: { col: number; row: number; amount: number }[] = [];
  for (let i = 0; i < queue.length && out.length < MAX_DEPOSIT_TILES; i++) {
    const t = queue[i]!;
    const c = t % width;
    const r = (t - c) / width;
    const d = world.deposit(c, r)!;
    out.push({ col: c, row: r, amount: d.amount });
    const steps = offsetSteps(r);
    for (let dir = 0; dir < 6; dir++) {
      const nc = c + steps[dir]![0];
      const nr = r + steps[dir]![1];
      if (!world.layers.inBounds(nc, nr)) continue;
      const n = nr * width + nc;
      if (seen.has(n)) continue;
      seen.add(n);
      const nd = world.deposit(nc, nr);
      if (nd && nd.kind === first.kind && nd.amount > 0) queue.push(n);
    }
  }
  return out.sort((a, b) => a.row * width + a.col - (b.row * width + b.col));
}

/** A whole deposit's size band. The bands are for full-size deposits: in a game with smaller ones they shrink along. */
function bandOf(ctx: Ctx, total: number): number {
  const { bands } = ctx.config;
  const percent = ctx.service('world').depositPercent;
  let band = 0;
  for (const limit of bands) if (total * 100 >= limit * percent) band++;
  return Math.min(band, SIZE_BANDS.length - 1);
}

/** Mark one tile as searched for a player: a find, or empty. */
function reveal(s: KnowledgeState, ctx: Ctx, player: number, col: number, row: number): void {
  const world = ctx.service('world');
  const layer = layerOf(s, player);
  if (layer.get(col, row) !== 0) return;
  const d = world.deposit(col, row);
  if (!d || d.amount <= 0 || !world.hiddenDeposits[d.kind]) {
    layer.set(col, row, EMPTY);
    return;
  }
  // A deposit shows one band on all its markers: a neighbour found earlier gives it.
  const steps = offsetSteps(row);
  for (let dir = 0; dir < 6; dir++) {
    const nc = col + steps[dir]![0];
    const nr = row + steps[dir]![1];
    if (!world.layers.inBounds(nc, nr)) continue;
    const near = decodeFind(layer.get(nc, nr));
    if (near && near.kind === d.kind) {
      layer.set(col, row, encodeFind(d.kind, near.band, false));
      ctx.emit('deposit/found', { kind: world.depositKinds[d.kind]!, col, row });
      return;
    }
  }
  const total = depositTiles(world, col, row).reduce((n, t) => n + t.amount, 0);
  layer.set(col, row, encodeFind(d.kind, bandOf(ctx, total), false));
  ctx.emit('deposit/found', { kind: world.depositKinds[d.kind]!, col, row });
}

/**
 * The tile a prospector at (col, row) digs next, as row * width + col, or -1.
 * Unsearched tiles next to a find come first (following the vein), then the
 * nearest; ties go to the lower row, then column.
 */
function nextDig(
  s: KnowledgeState,
  ctx: Ctx,
  player: number,
  col: number,
  row: number,
  reach: number,
): number {
  const world = ctx.service('world');
  const terrain = world.layers.denseLayer('terrain');
  const layer = layerOf(s, player);
  const width = world.layers.widthTiles;
  let best = -1;
  let bestScore = Infinity;
  around(world, col, row, reach, (x, y, d) => {
    if (layer.get(x, y) !== 0 || !searchable(s, world, terrain, x, y)) return;
    let vein = false;
    const steps = offsetSteps(y);
    for (let dir = 0; dir < 6 && !vein; dir++) {
      const nc = x + steps[dir]![0];
      const nr = y + steps[dir]![1];
      vein = world.layers.inBounds(nc, nr) && decodeFind(layer.get(nc, nr)) !== null;
    }
    const score = d + (vein ? 0 : 1000);
    if (score < bestScore) {
      bestScore = score;
      best = y * width + x;
    }
  });
  return best;
}

/** The first survey order of a player within reach of a hut. */
function orderInReach(
  s: KnowledgeState,
  player: number,
  col: number,
  row: number,
  reach: number,
): SurveyOrder | null {
  const here = offsetToAxial(col, row);
  return (
    s.orders.find((o) => o.player === player && hexDistance(here, offsetToAxial(o.col, o.row)) <= reach) ??
    null
  );
}

/** Finish a survey order: measure the deposit under its marker and find the best mine tile. */
function finishSurvey(s: KnowledgeState, ctx: Ctx, order: SurveyOrder): void {
  const world = ctx.service('world');
  const layer = layerOf(s, order.player);
  const marker = decodeFind(layer.get(order.col, order.row));
  const tiles = depositTiles(world, order.col, order.row);
  const kind = tiles.length > 0 ? world.deposit(order.col, order.row)!.kind : (marker?.kind ?? 0);
  const total = tiles.reduce((n, t) => n + t.amount, 0);
  const band = marker?.band ?? bandOf(ctx, total);
  // The whole deposit is known now, measured.
  for (const t of tiles) layer.set(t.col, t.row, encodeFind(kind, band, true));
  if (marker && tiles.length === 0)
    layer.set(order.col, order.row, encodeFind(marker.kind, marker.band, true));

  // Best mine tile: the most ore within mine reach; a tile that takes a building beats one that doesn't.
  const reach = ctx.config.mineReach;
  const width = world.layers.widthTiles;
  const amountAt = new Map<number, number>();
  for (const t of tiles) amountAt.set(t.row * width + t.col, t.amount);
  const candidates = new Set<number>();
  for (const t of tiles) around(world, t.col, t.row, reach, (x, y) => candidates.add(y * width + x));
  let best: { col: number; row: number } | null = null;
  let bestReach = 0;
  let bestBuildable = false;
  for (const c of [...candidates].sort((a, b) => a - b)) {
    const col = c % width;
    const row = (c - col) / width;
    let covered = 0;
    around(world, col, row, reach, (x, y) => (covered += amountAt.get(y * width + x) ?? 0));
    const buildable = world.canBuild(col, row, 'building', ANY_MOUNTAIN_BUILDING) === null;
    if ((buildable && !bestBuildable) || (buildable === bestBuildable && covered > bestReach)) {
      best = { col, row };
      bestReach = covered;
      bestBuildable = buildable;
    }
  }
  s.surveys.push({
    player: order.player,
    kind,
    col: order.col,
    row: order.row,
    tiles: tiles.length,
    total,
    best,
    bestReach,
  });
  s.orders.splice(s.orders.indexOf(order), 1);
}

function knowsFind(
  s: KnowledgeState,
  ctx: Ctx,
  player: number,
  kinds: readonly boolean[],
  col: number,
  row: number,
  reach: number,
): boolean {
  const world = ctx.service('world');
  if (!ctx.config.hiddenDeposits) return true;
  if (!kinds.some((on, k) => on && world.hiddenDeposits[k])) return true;
  const layer = s.layers[player];
  if (!layer) return false;
  let known = false;
  around(world, col, row, reach, (x, y) => {
    if (known) return;
    const find = decodeFind(layer.get(x, y));
    known = find !== null && kinds[find.kind] === true;
  });
  return known;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);

function prospectArea(
  s: KnowledgeState,
  ctx: Ctx,
  player: number,
  col: number,
  row: number,
  reach: number,
): ProspectArea {
  const world = ctx.service('world');
  const terrain = world.layers.denseLayer('terrain');
  const layer = layerOf(s, player);
  let tiles = 0;
  let searched = 0;
  const finds: Record<string, number> = {};
  around(world, col, row, reach, (x, y) => {
    const v = layer.get(x, y);
    const find = decodeFind(v);
    if (find) {
      const name = world.depositKinds[find.kind] ?? String(find.kind);
      finds[name] = (finds[name] ?? 0) + 1;
    }
    if (!searchable(s, world, terrain, x, y)) return;
    tiles++;
    if (v !== 0) searched++;
  });
  const order = orderInReach(s, player, col, row, reach);
  return {
    col,
    row,
    reach,
    tiles,
    searched,
    finds,
    done: searched === tiles && order === null,
    survey: order ? { col: order.col, row: order.row, digs: order.digs, need: ctx.config.surveyDigs } : null,
  };
}

/** Every found tile of a player, by chunk then tile. At most `limit`. */
function allFinds(s: KnowledgeState, ctx: Ctx, player: number, limit: number) {
  const world = ctx.service('world');
  const layer = layerOf(s, player);
  const { widthChunks, heightChunks } = world.layers.size;
  const out: { col: number; row: number; kind: string; band: string; surveyed: boolean; amount?: number }[] =
    [];
  for (let c = 0; c < widthChunks * heightChunks && out.length < limit; c++) {
    const data = layer.chunk(c);
    if (!data) continue;
    const baseCol = (c % widthChunks) << CHUNK_SHIFT;
    const baseRow = Math.floor(c / widthChunks) << CHUNK_SHIFT;
    for (let i = 0; i < data.length && out.length < limit; i++) {
      const find = decodeFind(data[i]!);
      if (!find) continue;
      const col = baseCol + (i & (CHUNK_SIZE - 1));
      const row = baseRow + (i >> CHUNK_SHIFT);
      const entry: (typeof out)[number] = {
        col,
        row,
        kind: world.depositKinds[find.kind] ?? String(find.kind),
        band: bandName(find.band),
        surveyed: find.surveyed,
      };
      // Measured finds show what is left now, as a working mine's marker does.
      if (find.surveyed) entry.amount = world.deposit(col, row)?.amount ?? 0;
      out.push(entry);
    }
  }
  return out;
}

const tileArgs = (args: readonly string[], from = 0) => ({
  col: intArg(args, from, 'col'),
  row: intArg(args, from + 1, 'row'),
});

export const knowledgeModule = defineModule<KnowledgeState, KnowledgeConfig>({
  id: 'knowledge',
  needs: ['world'],
  provides: ['knowledge'],
  defaults: {
    hiddenDeposits: true,
    players: 1,
    terrains: ['mountain'],
    bands: [1500, 4000],
    surveyDigs: 4,
    mineReach: 2,
  },

  init(ctx) {
    const c = ctx.config;
    if (!Number.isInteger(c.players) || c.players < 1 || c.players > 16)
      throw new Error('knowledge.players must be 1..16');
    if (!Number.isInteger(c.surveyDigs) || c.surveyDigs < 1)
      throw new Error('knowledge.surveyDigs must be 1 or more');
    if (!Number.isInteger(c.mineReach) || c.mineReach < 0 || c.mineReach > 16)
      throw new Error('knowledge.mineReach must be 0..16');
    if (c.bands.some((b, i) => !Number.isInteger(b) || b < 1 || (i > 0 && b <= c.bands[i - 1]!)))
      throw new Error('knowledge.bands must be rising whole numbers');
    const world = ctx.service('world');
    const terrains: boolean[] = [];
    for (const name of c.terrains) terrains[world.terrainId(name)] = true;
    const layers: DenseLayerWriter[] = [];
    for (let p = 0; p < c.players; p++) {
      // Only the local player's layer goes to the renderer: other players' finds are theirs.
      layers.push(
        world.layers.registerDense({
          id: knowledgeLayerId(p),
          type: 'u16',
          owner: 'knowledge',
          shown: p === 0,
        }),
      );
    }
    return { layers, terrains, orders: [], surveys: [], version: 0 };
  },

  provide: (s, ctx) => {
    const knowledge: KnowledgeService = {
      canProspect(player, col, row, reach) {
        if (!s.layers[player]) return false;
        return (
          orderInReach(s, player, col, row, reach) !== null || nextDig(s, ctx, player, col, row, reach) >= 0
        );
      },
      prospect(player, col, row, reach) {
        if (!s.layers[player]) return;
        const world = ctx.service('world');
        const width = world.layers.widthTiles;
        const hut = row * width + col;
        const order = orderInReach(s, player, col, row, reach);
        if (order) {
          order.digs++;
          digsOf(s).set(hut, { col: order.col, row: order.row, survey: true });
          if (order.digs >= ctx.config.surveyDigs) finishSurvey(s, ctx, order);
          s.version++;
          return;
        }
        const t = nextDig(s, ctx, player, col, row, reach);
        if (t < 0) return;
        const x = t % width;
        const y = (t - x) / width;
        const terrain = world.layers.denseLayer('terrain');
        if (searchable(s, world, terrain, x, y)) reveal(s, ctx, player, x, y);
        const steps = offsetSteps(y);
        for (let dir = 0; dir < 6; dir++) {
          const nc = x + steps[dir]![0];
          const nr = y + steps[dir]![1];
          if (searchable(s, world, terrain, nc, nr)) reveal(s, ctx, player, nc, nr);
        }
        digsOf(s).set(hut, { col: x, row: y, survey: false });
        s.version++;
      },
      knowsFind: (player, kinds, col, row, reach) => knowsFind(s, ctx, player, kinds, col, row, reach),
    };
    return { knowledge };
  },

  commands: {
    /**
     * { col, row } — a deeper survey of the find on that tile. The nearest
     * prospector's hut in reach spends `surveyDigs` cycles on it, then the
     * deposit's exact amounts and best mine tile are known. Player 0 for now:
     * buildings have no owner yet.
     */
    'knowledge/survey'(s, d) {
      if (!isObj(d) || !isInt(d['col']) || !isInt(d['row'])) return;
      const col = d['col'];
      const row = d['row'];
      const layer = s.layers[0]!;
      if (col < 0 || row < 0) return;
      const find = decodeFind(layer.get(col, row));
      if (!find || find.surveyed) return;
      if (s.orders.some((o) => o.player === 0 && o.col === col && o.row === row)) return;
      s.orders.push({ player: 0, col, row, digs: 0 });
      s.version++;
    },
    /** { col, row } — call off a survey order on that tile. */
    'knowledge/cancelSurvey'(s, d) {
      if (!isObj(d) || !isInt(d['col']) || !isInt(d['row'])) return;
      const i = s.orders.findIndex((o) => o.player === 0 && o.col === d['col'] && o.row === d['row']);
      if (i < 0) return;
      s.orders.splice(i, 1);
      s.version++;
    },
    /** { col, row, radius } — dev cheat: player 0 knows every searchable tile in a radius. */
    'knowledge/reveal'(s, d, ctx) {
      if (!isObj(d) || !isInt(d['col']) || !isInt(d['row']) || !isInt(d['radius'])) return;
      const radius = Math.min(MAX_REVEAL_RADIUS, Math.max(0, d['radius']));
      const world = ctx.service('world');
      const terrain = world.layers.denseLayer('terrain');
      around(world, d['col'], d['row'], radius, (x, y) => {
        if (searchable(s, world, terrain, x, y)) reveal(s, ctx, 0, x, y);
      });
      s.version++;
    },
  },

  console: {
    survey: {
      help: 'Order a deeper survey of the find on a tile (a prospector in reach does it)',
      usage: '<col> <row>',
      command: 'knowledge/survey',
      parse: (args) => (maxArgs(args, 2), tileArgs(args)),
    },
    'cancel-survey': {
      help: 'Call off a survey order',
      usage: '<col> <row>',
      command: 'knowledge/cancelSurvey',
      parse: (args) => (maxArgs(args, 2), tileArgs(args)),
    },
    reveal: {
      help: 'Cheat: know every searchable tile within a radius, as if prospected',
      usage: '<col> <row> [radius=16]',
      command: 'knowledge/reveal',
      parse: (args) => (maxArgs(args, 3), { ...tileArgs(args), radius: intArg(args, 2, 'radius', 16) }),
    },
  },

  queries: {
    finds: {
      help: 'Found mineral tiles: kind, size band, measured amount. Optionally one kind',
      usage: '[kind]',
      run(s, args, ctx) {
        maxArgs(args, 1);
        const kind = args[0];
        const all = allFinds(s, ctx, 0, 5000);
        return kind === undefined ? all : all.filter((f) => f.kind === kind);
      },
    },
    'prospect-area': {
      help: "A prospector's hut's area: tiles to search, searched, finds, survey under way",
      usage: '<col> <row> [reach=6]',
      run(s, args, ctx) {
        maxArgs(args, 3);
        const { col, row } = tileArgs(args);
        const reach = intArg(args, 2, 'reach', 6);
        if (reach < 0 || reach > 16) throw new Error('<reach> must be 0..16');
        return prospectArea(s, ctx, 0, col, row, reach);
      },
    },
    'find-at': {
      help: 'What the player knows of one tile: unsearched, empty, or a find (with its survey)',
      usage: '<col> <row>',
      run(s, args, ctx) {
        maxArgs(args, 2);
        const { col, row } = tileArgs(args);
        const world = ctx.service('world');
        if (!world.layers.inBounds(col, row)) throw new Error(`Tile ${col},${row} is off the map`);
        const v = s.layers[0]!.get(col, row);
        const find = decodeFind(v);
        if (!find) return { col, row, state: v === 0 ? 'unsearched' : 'empty' };
        const order = s.orders.find((o) => o.player === 0 && o.col === col && o.row === row);
        // The survey that measured this deposit, if any: its marker may be another tile of it.
        let survey: DepositSurvey | null = null;
        if (find.surveyed) {
          const tiles = depositTiles(world, col, row);
          const keys = new Set(tiles.map((t) => `${t.col},${t.row}`));
          for (let i = s.surveys.length - 1; i >= 0 && !survey; i--) {
            const sv = s.surveys[i]!;
            if (sv.player === 0 && (keys.has(`${sv.col},${sv.row}`) || (sv.col === col && sv.row === row)))
              survey = sv;
          }
        }
        return {
          col,
          row,
          state: 'find',
          kind: world.depositKinds[find.kind] ?? String(find.kind),
          band: bandName(find.band),
          surveyed: find.surveyed,
          amount: find.surveyed ? (world.deposit(col, row)?.amount ?? 0) : null,
          order: order ? { digs: order.digs, need: ctx.config.surveyDigs } : null,
          survey: survey
            ? { tiles: survey.tiles, total: survey.total, best: survey.best, bestReach: survey.bestReach }
            : null,
        };
      },
    },
    knowledge: {
      help: 'Prospecting so far: tiles searched, finds by kind, surveys',
      stat: true,
      run(s, args, ctx) {
        maxArgs(args, 0);
        const world = ctx.service('world');
        const layer = s.layers[0]!;
        let searched = 0;
        const finds: Record<string, number> = {};
        const chunks = world.layers.size.widthChunks * world.layers.size.heightChunks;
        for (let c = 0; c < chunks; c++) {
          const data = layer.chunk(c);
          if (!data) continue;
          for (let i = 0; i < data.length; i++) {
            const v = data[i]!;
            if (v === 0) continue;
            searched++;
            const find = decodeFind(v);
            if (find) {
              const name = world.depositKinds[find.kind] ?? String(find.kind);
              finds[name] = (finds[name] ?? 0) + 1;
            }
          }
        }
        return {
          hiddenDeposits: ctx.config.hiddenDeposits,
          searched,
          finds,
          orders: s.orders.length,
          surveys: s.surveys.length,
        };
      },
    },
    'mine-spot': {
      help: 'Nearest tile within <radius> where a mine for a deposit kind may be placed (known find in mine reach, ground takes a building)',
      usage: '<kind> <col> <row> [radius=24]',
      run(s, args, ctx) {
        maxArgs(args, 4);
        const world = ctx.service('world');
        const name = wordArg(args, 0, 'kind');
        const k = world.depositKinds.indexOf(name);
        if (k < 0) throw new Error(`Unknown deposit kind "${name}"`);
        const { col, row } = tileArgs(args, 1);
        const radius = intArg(args, 3, 'radius', 24);
        if (radius < 0 || radius > 64) throw new Error('<radius> must be 0..64');
        const kinds = world.depositKinds.map((_, i) => i === k);
        const reach = ctx.config.mineReach;
        let best: { col: number; row: number; distance: number } | null = null;
        around(world, col, row, radius, (x, y, d) => {
          if (best && d >= best.distance) return;
          if (world.canBuild(x, y, 'building', ANY_MOUNTAIN_BUILDING) !== null) return;
          let has = false;
          around(world, x, y, reach, (a, b) => {
            const dep = world.deposit(a, b);
            if (dep && dep.kind === k && dep.amount > 0) has = true;
          });
          if (!has) return;
          if (!knowsFind(s, ctx, 0, kinds, x, y, reach)) return;
          best = { col: x, row: y, distance: d };
        });
        return best;
      },
    },
  },

  hash(s, h) {
    h.u32(s.version).u32(s.orders.length);
    for (const o of s.orders) h.u32(o.player).i32(o.col).i32(o.row).u32(o.digs);
    h.u32(s.surveys.length);
    for (const v of s.surveys) {
      h.u32(v.player).u32(v.kind).i32(v.col).i32(v.row).u32(v.tiles).u32(v.total).u32(v.bestReach);
      h.i32(v.best?.col ?? -1).i32(v.best?.row ?? -1);
    }
  },

  snapshot(s, ctx): KnowledgeSnapshot {
    const world = ctx.service('world');
    const kind = (k: number) => world.depositKinds[k] ?? String(k);
    return {
      version: s.version,
      hiddenDeposits: ctx.config.hiddenDeposits,
      kinds: [...world.depositKinds],
      hidden: [...world.hiddenDeposits],
      orders: s.orders
        .filter((o) => o.player === 0)
        .map((o) => ({ col: o.col, row: o.row, digs: o.digs, need: ctx.config.surveyDigs })),
      surveys: s.surveys
        .filter((v) => v.player === 0)
        .map(({ player: _player, kind: k, ...rest }) => ({
          ...rest,
          kind: kind(k),
          best: rest.best ? { ...rest.best } : null,
        })),
      digs: [...digsOf(s).entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([hut, at]) => {
          const width = world.layers.widthTiles;
          const col = hut % width;
          return { col, row: (hut - col) / width, at: { col: at.col, row: at.row }, survey: at.survey };
        }),
    };
  },
});
