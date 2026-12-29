import type { KnowledgeService } from '@game/knowledge';
import type { ResourceService } from '@game/production';
import { defineModule, hashString, intArg, maxArgs, wordArg } from '@game/sim';
import type { TimeService } from '@game/time';
import { FOOTPRINT_LAYER, hexDistance, offsetToAxial, type WorldService } from '@game/world';

/**
 * How a resource named by the recipe data maps onto the World:
 *
 * - `deposit`: hidden deposits of the listed kinds. Each cycle mines `perCycle`
 *   units from the nearest deposit tile, so mines run dry.
 * - `trees`: mature trees. Each cycle fells the nearest one; World may reseed the tile.
 * - `fish`: water bodies with fish left. Each cycle catches `perCycle` fish from
 *   the nearest one; World restocks them daily. Water freezes in `freezeSeasons`
 *   where the climate is colder than `freezeBelowTemperature`.
 * - `terrain`: land of the listed terrains, at least `minFertility` fertile
 *   (fields, pasture). Never used up.
 * - `plant`: free land to plant trees on (a forester). Each cycle plants a
 *   sapling on the nearest free tile, which World then grows into a tree. A
 *   tile is free when it has no tree, nothing stands on it (World's build
 *   rules for a depot say yes), its terrain is listed,
 *   its path wear band is at most `maxPathBand`, and no building that works
 *   a source named in `avoid` (a farm's fields, a sheep farm's pasture) has it
 *   in reach. Production claims those buildings' spots ('claim').
 * - `prospect`: rock to search for hidden deposits (a prospector's hut). Each
 *   cycle searches tiles in reach, or works on a survey order there, through
 *   the Knowledge module; it runs out when the area is searched.
 *
 * Deposits of hidden kinds (World's `deposits[].hidden`) are gated: a building
 * that works them may only be placed with a known find of the kind in its reach.
 */
export const SOURCE_KINDS = ['deposit', 'trees', 'fish', 'terrain', 'plant', 'prospect'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export interface ResourceSourceConfig {
  /** The name recipes use, e.g. "ore-seam". */
  name: string;
  /** One of SOURCE_KINDS. */
  kind: string;
  /** How far from the building, in hex steps, it can work. */
  reach: number;
  /**
   * How many tiles from the building the player may move the middle of its
   * work area. The area keeps its reach. Default 0: it works around the building.
   */
  areaRange?: number;
  /** deposit: deposit kind names (World's `deposits[].name`). */
  deposits?: string[];
  /** deposit, fish: units taken per work cycle. Default 1. 0 means it never runs out. */
  perCycle?: number;
  /** terrain: terrain names that count. plant: terrains it plants on (land only: World never takes a tree on water or mountain). */
  terrains?: string[];
  /** plant: names of `terrain` sources whose tiles are left free, e.g. ["field"]. */
  avoid?: string[];
  /**
   * plant: highest value of logistics' "path-band" layer a tile may have
   * (0 = untrodden). Muddy paths have values above the bands, so they never
   * qualify. Default 0.
   */
  maxPathBand?: number;
  /** terrain: lowest fertility (0..255) that counts. Default 0. */
  minFertility?: number;
  /**
   * terrain: only tiles with no tree or stump count, so a field can go on
   * cleared forest but not under the trees. Default false.
   */
  clearGround?: boolean;
  /** fish: season names in which cold water freezes. */
  freezeSeasons?: string[];
  /** fish: water colder than this (World climate, 0 arctic .. 255 hot) freezes. Default 0 = never. */
  freezeBelowTemperature?: number;
}

export interface ResourcesConfig {
  /** Off for an endless-mines game setting: deposits are never mined down. */
  depositsRunOut: boolean;
  sources: ResourceSourceConfig[];
}

/** Largest reach: a building never works beyond its own neighbourhood. */
export const MAX_REACH = 16;

interface Source {
  name: string;
  kind: SourceKind;
  reach: number;
  areaRange: number;
  /** By deposit kind index. */
  depositKinds: boolean[];
  perCycle: number;
  /** By terrain id. */
  terrains: boolean[];
  minFertility: number;
  clearGround: boolean;
  freezeSeasons: string[];
  freezeBelow: number;
  /** plant: `terrain` sources whose tiles are left free. */
  avoid: Source[];
  maxPathBand: number;
}

function compile(config: ResourcesConfig, world: WorldService): Map<string, Source> {
  const sources = new Map<string, Source>();
  for (const c of config.sources) {
    const at = `Resource source "${c.name}"`;
    if (!c.name) throw new Error('Resource source needs a name');
    if (sources.has(c.name)) throw new Error(`${at} is listed twice`);
    if (!(SOURCE_KINDS as readonly string[]).includes(c.kind)) {
      throw new Error(`${at}: kind must be one of ${SOURCE_KINDS.join(', ')}`);
    }
    const kind = c.kind as SourceKind;
    if (!Number.isInteger(c.reach) || c.reach < 0 || c.reach > MAX_REACH) {
      throw new Error(`${at}: reach must be 0..${MAX_REACH}`);
    }
    const areaRange = c.areaRange ?? 0;
    if (!Number.isInteger(areaRange) || areaRange < 0 || areaRange > MAX_REACH) {
      throw new Error(`${at}: areaRange must be 0..${MAX_REACH}`);
    }
    // A farm's fields are kept free around the farm itself (see 'claim'), so its area stays put.
    if (areaRange > 0 && kind === 'terrain') throw new Error(`${at}: a terrain source has no areaRange`);
    const perCycle = c.perCycle ?? 1;
    if (!Number.isInteger(perCycle) || perCycle < 0) throw new Error(`${at}: perCycle must be 0 or more`);
    const depositKinds = world.depositKinds.map(() => false);
    for (const name of c.deposits ?? []) {
      const k = world.depositKinds.indexOf(name);
      if (k < 0) throw new Error(`${at}: unknown deposit kind "${name}"`);
      depositKinds[k] = true;
    }
    if (kind === 'deposit' && !depositKinds.includes(true)) throw new Error(`${at}: list its deposits`);
    const terrains: boolean[] = [];
    for (const name of c.terrains ?? []) terrains[world.terrainId(name)] = true;
    if ((kind === 'terrain' || kind === 'plant') && !terrains.includes(true))
      throw new Error(`${at}: list its terrains`);
    const maxPathBand = c.maxPathBand ?? 0;
    if (!Number.isInteger(maxPathBand) || maxPathBand < 0)
      throw new Error(`${at}: maxPathBand must be 0 or more`);
    const minFertility = c.minFertility ?? 0;
    const freezeBelow = c.freezeBelowTemperature ?? 0;
    if (!Number.isInteger(minFertility) || !Number.isInteger(freezeBelow)) {
      throw new Error(`${at}: minFertility and freezeBelowTemperature must be integers`);
    }
    sources.set(c.name, {
      name: c.name,
      kind,
      reach: c.reach,
      areaRange,
      depositKinds,
      perCycle,
      terrains,
      minFertility,
      clearGround: c.clearGround === true,
      freezeSeasons: [...(c.freezeSeasons ?? [])],
      freezeBelow,
      avoid: [],
      maxPathBand,
    });
  }
  // Sources to avoid are looked up once all are known, so the list order doesn't matter.
  for (const c of config.sources) {
    for (const name of c.avoid ?? []) {
      const other = sources.get(name);
      if (!other || other.kind !== 'terrain') {
        throw new Error(`Resource source "${c.name}": avoid names "${name}", which is not a terrain source`);
      }
      sources.get(c.name)!.avoid.push(other);
    }
  }
  return sources;
}

/** Finds and judges tiles for sources. Read-only: changes go through WorldService. */
/** Buildings that work a terrain source (farms, sheep farms), as Production placed them. */
export interface Claims {
  source: string[];
  col: number[];
  row: number[];
}

function makeFinder(world: WorldService, time: TimeService, claims: () => Claims) {
  const { layers } = world;
  const width = layers.widthTiles;
  const trees = layers.denseLayer('trees');
  const terrain = layers.denseLayer('terrain');
  const fertility = layers.denseLayer('fertility');
  const waterBody = layers.denseLayer('water-body');
  const stumps = layers.denseLayer('stumps');
  const footprint = layers.denseLayer(FOOTPRINT_LAYER);
  const treeGrowth = layers.sparseLayer('tree-growth');
  // Path wear belongs to logistics, which may not be loaded (tests). Looked up
  // on first use, when every module has registered its layers.
  const lateLayer = (id: string) => {
    let layer: { get(col: number, row: number): number } | null | undefined;
    return (col: number, row: number) => {
      if (layer === undefined) {
        try {
          layer = layers.denseLayer(id);
        } catch {
          layer = null;
        }
      }
      return layer ? layer.get(col, row) : 0;
    };
  };
  const pathBandAt = lateLayer('path-band');
  /** Above 0 on a paved road (the roads module): nothing is planted or grown there. */
  const roadAt = lateLayer('road');

  /** Whether a building claimed for a source has the tile in its reach. */
  function claimed(source: Source, col: number, row: number): boolean {
    const c = claims();
    const here = offsetToAxial(col, row);
    for (let i = 0; i < c.source.length; i++) {
      if (c.source[i] !== source.name) continue;
      if (hexDistance(here, offsetToAxial(c.col[i]!, c.row[i]!)) <= source.reach) return true;
    }
    return false;
  }

  /** Whether a forester could plant a sapling on a tile. */
  function plantable(source: Source, col: number, row: number): boolean {
    if (trees.get(col, row) !== 0 || treeGrowth.get(col, row) !== undefined) return false;
    if (source.terrains[terrain.get(col, row)] !== true) return false;
    if (pathBandAt(col, row) > source.maxPathBand || roadAt(col, row) > 0) return false;
    for (const other of source.avoid)
      if (claimed(other, col, row) && workable(other, col, row, '')) return false;
    return world.canBuild(col, row, 'depot') === null;
  }

  function frozen(source: Source, col: number, row: number, season: string): boolean {
    return source.freezeSeasons.includes(season) && world.climate(col, row).temperature < source.freezeBelow;
  }

  /** Whether a tile can be worked for a source right now. */
  function workable(source: Source, col: number, row: number, season: string): boolean {
    switch (source.kind) {
      case 'deposit': {
        const d = world.deposit(col, row);
        return d !== null && d.amount > 0 && source.depositKinds[d.kind] === true;
      }
      case 'trees':
        return trees.get(col, row) === world.matureTreeStage;
      case 'fish': {
        const body = waterBody.get(col, row);
        return body > 0 && world.fishStock(body) > 0 && !frozen(source, col, row, season);
      }
      case 'terrain':
        // Never under a building; with clearGround never under a tree or stump either.
        return (
          source.terrains[terrain.get(col, row)] === true &&
          fertility.get(col, row) >= source.minFertility &&
          footprint.get(col, row) === 0 &&
          roadAt(col, row) === 0 &&
          !(source.clearGround && (trees.get(col, row) !== 0 || stumps.get(col, row) !== 0))
        );
      case 'plant':
        return plantable(source, col, row);
      case 'prospect':
        // Not tile by tile: the Knowledge module picks the tiles.
        return false;
    }
  }

  /** Calls `visit` for each tile within `reach` of (col, row), row by row, with its distance. */
  function around(col: number, row: number, reach: number, visit: (x: number, y: number, d: number) => void) {
    const here = offsetToAxial(col, row);
    for (let y = row - reach; y <= row + reach; y++) {
      for (let x = col - reach - 1; x <= col + reach + 1; x++) {
        if (!layers.inBounds(x, y)) continue;
        const d = hexDistance(here, offsetToAxial(x, y));
        if (d <= reach) visit(x, y, d);
      }
    }
  }

  /** The nearest workable tile within `reach` as row * width + col, or -1. Ties: lower row, then column. */
  function nearest(source: Source, col: number, row: number, reach = source.reach): number {
    const season = time.date().seasonName;
    let best = -1;
    let bestDistance = reach + 1;
    around(col, row, reach, (x, y, d) => {
      if (d >= bestDistance || !workable(source, x, y, season)) return;
      best = y * width + x;
      bestDistance = d;
    });
    return best;
  }

  const tileOf = (index: number) => {
    const col = index % width;
    return { col, row: (index - col) / width };
  };

  return { world, width, waterBody, trees, frozen, workable, around, nearest, tileOf };
}
type Finder = ReturnType<typeof makeFinder>;

export interface ResourcesState {
  /** Compiled from config; not game state, so not hashed. */
  sources: Map<string, Source>;
  finder: Finder;
  /** Game state: buildings working terrain sources, in the order they were claimed. */
  claims: Claims;
}

function sourceOf(s: ResourcesState, name: string): Source {
  const source = s.sources.get(name);
  if (!source) throw new Error(`No resource "${name}". Known: ${[...s.sources.keys()].sort().join(', ')}`);
  return source;
}

/** What a building at a tile would find for a resource: the dev console's `resource` query. */
export interface ResourceSurvey {
  resource: string;
  kind: SourceKind;
  reach: number;
  canWork: boolean;
  /** Why not, when it can't: "none in reach", "frozen", "exhausted". */
  reason: string | null;
  /** The tile the next cycle works. */
  next: { col: number; row: number } | null;
  /** Workable tiles in reach. */
  workableTiles: number;
  /** deposit: units left in reach; trees: mature trees; fish: fish in the bodies in reach; plant: free tiles. */
  left: number;
  /** trees, plant: young trees still growing in reach. */
  growing?: number;
  /** fish: water bodies in reach. */
  bodies?: { body: number; stock: number; frozen: boolean }[];
}

function survey(
  s: ResourcesState,
  source: Source,
  col: number,
  row: number,
  season: string,
  knowledge: KnowledgeService,
): ResourceSurvey {
  const f = s.finder;
  if (source.kind === 'prospect') {
    const canWork = knowledge.canProspect(0, col, row, source.reach);
    return {
      resource: source.name,
      kind: source.kind,
      reach: source.reach,
      canWork,
      reason: canWork ? null : 'area searched',
      next: null,
      workableTiles: 0,
      left: 0,
    };
  }
  const { world } = f;
  let workableTiles = 0;
  let left = 0;
  let growing = 0;
  let frozenTiles = 0;
  const bodies = new Map<number, boolean>();
  f.around(col, row, source.reach, (x, y) => {
    if (f.workable(source, x, y, season)) workableTiles++;
    if (source.kind === 'deposit') {
      const d = world.deposit(x, y);
      if (d && source.depositKinds[d.kind]) left += d.amount;
    } else if (source.kind === 'trees' || source.kind === 'plant') {
      const t = f.trees.get(x, y);
      if (source.kind === 'plant') {
        if (t > 0 && t < world.matureTreeStage) growing++;
        return;
      }
      if (t === world.matureTreeStage) left++;
      else if (t > 0) growing++;
    } else if (source.kind === 'fish') {
      const body = f.waterBody.get(x, y);
      if (body > 0) {
        const ice = f.frozen(source, x, y, season);
        if (ice) frozenTiles++;
        bodies.set(body, (bodies.get(body) ?? true) && ice);
      }
    }
  });
  const next = f.nearest(source, col, row);
  const result: ResourceSurvey = {
    resource: source.name,
    kind: source.kind,
    reach: source.reach,
    canWork: next >= 0,
    reason: null,
    next: next >= 0 ? f.tileOf(next) : null,
    workableTiles,
    left,
  };
  if (source.kind === 'trees' || source.kind === 'plant') result.growing = growing;
  if (source.kind === 'plant') result.left = workableTiles;
  if (source.kind === 'fish') {
    result.bodies = [...bodies.keys()]
      .sort((a, b) => a - b)
      .map((body) => ({ body, stock: world.fishStock(body), frozen: bodies.get(body)! }));
    result.left = result.bodies.reduce((n, b) => n + b.stock, 0);
  }
  if (next < 0) {
    if (frozenTiles > 0 && result.left > 0) result.reason = 'frozen';
    else if (source.kind === 'fish' ? bodies.size > 0 : source.kind === 'trees' && growing > 0)
      result.reason = 'exhausted';
    else result.reason = 'none in reach';
  }
  return result;
}

/** Integer fields of untrusted command data, or null. */
function ints(data: unknown, ...keys: string[]): number[] | null {
  if (typeof data !== 'object' || data === null) return null;
  const values = keys.map((k) => (data as Record<string, unknown>)[k]);
  return values.every((v) => Number.isSafeInteger(v)) ? (values as number[]) : null;
}

const tileArgs = (args: readonly string[]) => (
  maxArgs(args, 2),
  { col: intArg(args, 0, 'col'), row: intArg(args, 1, 'row') }
);

/**
 * Provides production's ResourceService from the World: deposits, trees and
 * fish all live in World's state, so this module keeps none of its own. It
 * only decides which tile a building works: the nearest one that qualifies,
 * ties broken by row, then column.
 */
export const resourcesModule = defineModule<ResourcesState, ResourcesConfig>({
  id: 'resources',
  needs: ['world', 'time', 'knowledge'],
  provides: ['resources'],
  defaults: { depositsRunOut: true, sources: [] },

  init: (ctx) => {
    const world = ctx.service('world');
    const s: ResourcesState = {
      sources: compile(ctx.config, world),
      finder: null as unknown as Finder,
      claims: { source: [], col: [], row: [] },
    };
    s.finder = makeFinder(world, ctx.service('time'), () => s.claims);
    return s;
  },

  provide: (s, ctx) => {
    const f = s.finder;
    const { world } = f;
    const knowledge = ctx.service('knowledge');
    // Buildings have no owner yet: everything is player 0's.
    const PLAYER = 0;
    const resources: ResourceService = {
      canWork(resource, col, row) {
        const source = s.sources.get(resource);
        if (source?.kind === 'prospect') return knowledge.canProspect(PLAYER, col, row, source.reach);
        return source !== undefined && f.nearest(source, col, row) >= 0;
      },
      take(resource, col, row) {
        const source = s.sources.get(resource);
        if (!source || source.kind === 'terrain') return;
        if (source.kind === 'prospect') {
          knowledge.prospect(PLAYER, col, row, source.reach);
          return;
        }
        const tile = f.nearest(source, col, row);
        if (tile < 0) return;
        const { col: x, row: y } = f.tileOf(tile);
        if (source.kind === 'deposit') {
          if (ctx.config.depositsRunOut && source.perCycle > 0) world.mine(x, y, source.perCycle);
        } else if (source.kind === 'trees') {
          world.takeTree(x, y);
        } else if (source.kind === 'plant') {
          world.plantTree(x, y);
        } else if (source.perCycle > 0) {
          world.takeFish(f.waterBody.get(x, y), source.perCycle);
        }
      },
      areaRange: (resource) => s.sources.get(resource)?.areaRange ?? 0,
      left(resource, col, row) {
        const source = s.sources.get(resource);
        if (source?.kind !== 'deposit' || !ctx.config.depositsRunOut || source.perCycle === 0) return null;
        let cycles = 0;
        f.around(col, row, source.reach, (x, y) => {
          const d = world.deposit(x, y);
          // Each cycle works one tile, so a tile's last bit still takes a whole cycle.
          if (d && source.depositKinds[d.kind]) cycles += Math.ceil(d.amount / source.perCycle);
        });
        return cycles;
      },
      tiles(resource, col, row) {
        const source = s.sources.get(resource);
        if (!source) return 0;
        const season = ctx.service('time').date().seasonName;
        let n = 0;
        f.around(col, row, source.reach, (x, y) => {
          if (f.workable(source, x, y, season)) n++;
        });
        return n;
      },
      reaches(resource, col, row, test) {
        const source = s.sources.get(resource);
        if (!source) return false;
        const season = ctx.service('time').date().seasonName;
        let found = false;
        f.around(col, row, source.reach, (x, y) => {
          found ||= test(x, y) && f.workable(source, x, y, season);
        });
        return found;
      },
      facing(resource, col, row) {
        const source = s.sources.get(resource);
        if (source?.kind !== 'deposit' && source?.kind !== 'fish') return null;
        // Any season: a fisher faces its lake in winter too.
        const at = (x: number, y: number) =>
          source.kind === 'fish' ? f.waterBody.get(x, y) > 0 : f.workable(source, x, y, '');
        let best: { col: number; row: number } | null = null;
        let bestDistance = source.reach + 1;
        f.around(col, row, source.reach, (x, y, d) => {
          if (d === 0 || d >= bestDistance || !at(x, y)) return;
          best = { col: x, row: y };
          bestDistance = d;
        });
        return best;
      },
      claim(resource, col, row, held) {
        if (s.sources.get(resource)?.kind !== 'terrain') return;
        const c = s.claims;
        if (held) {
          c.source.push(resource);
          c.col.push(col);
          c.row.push(row);
          return;
        }
        for (let i = 0; i < c.source.length; i++) {
          if (c.source[i] === resource && c.col[i] === col && c.row[i] === row) {
            c.source.splice(i, 1);
            c.col.splice(i, 1);
            c.row.splice(i, 1);
            return;
          }
        }
      },
      placeCheck(resource, col, row) {
        const source = s.sources.get(resource);
        if (source?.kind !== 'deposit') return null;
        return knowledge.knowsFind(PLAYER, source.depositKinds, col, row, source.reach) ? null : 'no-find';
      },
    };
    return { resources };
  },

  /** Dev cheats on the World's resources. They go through the command stream, so replays keep them. */
  commands: {
    'resources/plantTree'(s, data) {
      const v = ints(data, 'col', 'row');
      if (v) s.finder.world.plantTree(v[0]!, v[1]!);
    },
    'resources/fellTree'(s, data) {
      const v = ints(data, 'col', 'row');
      if (v) s.finder.world.takeTree(v[0]!, v[1]!);
    },
    'resources/mine'(s, data) {
      const v = ints(data, 'col', 'row', 'amount');
      if (v && v[2]! > 0) s.finder.world.mine(v[0]!, v[1]!, v[2]!);
    },
    'resources/catchFish'(s, data) {
      const v = ints(data, 'body', 'amount');
      if (v && v[1]! > 0) s.finder.world.takeFish(v[0]!, v[1]!);
    },
  },

  console: {
    'plant-tree': {
      help: 'Plant a sapling on an empty land tile',
      usage: '<col> <row>',
      command: 'resources/plantTree',
      parse: tileArgs,
    },
    'fell-tree': {
      help: 'Fell the mature tree on a tile',
      usage: '<col> <row>',
      command: 'resources/fellTree',
      parse: tileArgs,
    },
    mine: {
      help: 'Take units from the deposit on a tile (all of it runs it dry)',
      usage: '<col> <row> <amount>',
      command: 'resources/mine',
      parse: (args) => (
        maxArgs(args, 3),
        { col: intArg(args, 0, 'col'), row: intArg(args, 1, 'row'), amount: intArg(args, 2, 'amount') }
      ),
    },
    'catch-fish': {
      help: "Take fish from a water body (the 'tile' query shows a tile's water body)",
      usage: '<body> <amount>',
      command: 'resources/catchFish',
      parse: (args) => (
        maxArgs(args, 2),
        { body: intArg(args, 0, 'body'), amount: intArg(args, 1, 'amount') }
      ),
    },
  },

  queries: {
    fish: {
      help: 'Fish left in a water body',
      usage: '<body>',
      run: (s, args) => (maxArgs(args, 1), s.finder.world.fishStock(intArg(args, 0, 'body'))),
    },
    resources: {
      help: 'Map resources the recipes can name: kind, reach, units per cycle, freezing',
      run: (s, args, ctx) => (
        maxArgs(args, 0),
        ctx.config.sources.map((c) => {
          const src = sourceOf(s, c.name);
          return {
            name: src.name,
            kind: src.kind,
            reach: src.reach,
            ...(src.areaRange > 0 ? { areaRange: src.areaRange } : {}),
            perCycle: src.kind === 'deposit' && !ctx.config.depositsRunOut ? 0 : src.perCycle,
            ...(src.kind === 'deposit' ? { deposits: [...(c.deposits ?? [])] } : {}),
            ...(src.kind === 'fish'
              ? { freezeSeasons: src.freezeSeasons, freezeBelow: src.freezeBelow }
              : {}),
          };
        })
      ),
    },
    resource: {
      help: 'What a building at a tile finds for a resource: can it work, next tile, amount left, ice',
      usage: '<resource> <col> <row>',
      run(s, args, ctx) {
        maxArgs(args, 3);
        const source = sourceOf(s, wordArg(args, 0, 'resource'));
        const col = intArg(args, 1, 'col');
        const row = intArg(args, 2, 'row');
        if (!s.finder.world.layers.inBounds(col, row)) throw new Error(`Tile ${col},${row} is off the map`);
        return survey(s, source, col, row, ctx.service('time').date().seasonName, ctx.service('knowledge'));
      },
    },
    'find-resource': {
      help: 'Nearest tile that can be worked for a resource right now, searching up to <radius> (default 32)',
      usage: '<resource> <col> <row> [radius]',
      run(s, args) {
        maxArgs(args, 4);
        const source = sourceOf(s, wordArg(args, 0, 'resource'));
        const col = intArg(args, 1, 'col');
        const row = intArg(args, 2, 'row');
        const radius = intArg(args, 3, 'radius', 32);
        if (radius < 0 || radius > 64) throw new Error('<radius> must be 0..64');
        const tile = s.finder.nearest(source, col, row, radius);
        if (tile < 0) return null;
        const at = s.finder.tileOf(tile);
        return { ...at, distance: hexDistance(offsetToAxial(col, row), offsetToAxial(at.col, at.row)) };
      },
    },
  },

  // What it changes in the world lives in World and is hashed there; only the claims are its own.
  hash(s, h) {
    const c = s.claims;
    // Nothing claimed hashes as nothing, so a fresh game's hash is what it was before claims existed.
    if (c.source.length === 0) return;
    h.u32(c.source.length);
    for (let i = 0; i < c.source.length; i++) h.u32(hashString(c.source[i]!)).i32(c.col[i]!).i32(c.row[i]!);
  },
});
