import type { ResourceService } from '@game/production';
import { defineModule } from '@game/sim';
import type {} from '@game/time';
import { hexDistance, offsetToAxial, type WorldService } from '@game/world';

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
 */
export const SOURCE_KINDS = ['deposit', 'trees', 'fish', 'terrain'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export interface ResourceSourceConfig {
  /** The name recipes use, e.g. "ore-seam". */
  name: string;
  /** One of SOURCE_KINDS. */
  kind: string;
  /** How far from the building, in hex steps, it can work. */
  reach: number;
  /** deposit: deposit kind names (World's `deposits[].name`). */
  deposits?: string[];
  /** deposit, fish: units taken per work cycle. Default 1. 0 means it never runs out. */
  perCycle?: number;
  /** terrain: terrain names that count. */
  terrains?: string[];
  /** terrain: lowest fertility (0..255) that counts. Default 0. */
  minFertility?: number;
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
  /** By deposit kind index. */
  depositKinds: boolean[];
  perCycle: number;
  /** By terrain id. */
  terrains: boolean[];
  minFertility: number;
  freezeSeasons: string[];
  freezeBelow: number;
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
    if (kind === 'terrain' && !terrains.includes(true)) throw new Error(`${at}: list its terrains`);
    const minFertility = c.minFertility ?? 0;
    const freezeBelow = c.freezeBelowTemperature ?? 0;
    if (!Number.isInteger(minFertility) || !Number.isInteger(freezeBelow)) {
      throw new Error(`${at}: minFertility and freezeBelowTemperature must be integers`);
    }
    sources.set(c.name, {
      name: c.name,
      kind,
      reach: c.reach,
      depositKinds,
      perCycle,
      terrains,
      minFertility,
      freezeSeasons: [...(c.freezeSeasons ?? [])],
      freezeBelow,
    });
  }
  return sources;
}

/**
 * Provides production's ResourceService from the World: deposits, trees and
 * fish all live in World's state, so this module keeps none of its own. It
 * only decides which tile a building works: the nearest one that qualifies,
 * ties broken by row, then column.
 */
export const resourcesModule = defineModule<null, ResourcesConfig>({
  id: 'resources',
  needs: ['world', 'time'],
  provides: ['resources'],
  defaults: { depositsRunOut: true, sources: [] },

  init: () => null,

  provide: (_s, ctx) => {
    const world = ctx.service('world');
    const sources = compile(ctx.config, world);
    const { layers } = world;
    const width = layers.widthTiles;
    const trees = layers.denseLayer('trees');
    const terrain = layers.denseLayer('terrain');
    const fertility = layers.denseLayer('fertility');
    const waterBody = layers.denseLayer('water-body');

    function frozen(source: Source, col: number, row: number, season: string): boolean {
      return (
        source.freezeSeasons.includes(season) && world.climate(col, row).temperature < source.freezeBelow
      );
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
          return (
            source.terrains[terrain.get(col, row)] === true && fertility.get(col, row) >= source.minFertility
          );
      }
    }

    /** The nearest workable tile in reach as row * width + col, or -1. */
    function nearest(source: Source, col: number, row: number): number {
      const season = ctx.service('time').date().seasonName;
      const here = offsetToAxial(col, row);
      const r = source.reach;
      let best = -1;
      let bestDistance = r + 1;
      for (let y = row - r; y <= row + r; y++) {
        for (let x = col - r - 1; x <= col + r + 1; x++) {
          if (!layers.inBounds(x, y)) continue;
          const d = hexDistance(here, offsetToAxial(x, y));
          if (d >= bestDistance) continue;
          if (!workable(source, x, y, season)) continue;
          best = y * width + x;
          bestDistance = d;
        }
      }
      return best;
    }

    const resources: ResourceService = {
      canWork(resource, col, row) {
        const source = sources.get(resource);
        return source !== undefined && nearest(source, col, row) >= 0;
      },
      take(resource, col, row) {
        const source = sources.get(resource);
        if (!source || source.kind === 'terrain') return;
        const tile = nearest(source, col, row);
        if (tile < 0) return;
        const x = tile % width;
        const y = (tile - x) / width;
        if (source.kind === 'deposit') {
          if (ctx.config.depositsRunOut && source.perCycle > 0) world.mine(x, y, source.perCycle);
        } else if (source.kind === 'trees') {
          world.takeTree(x, y);
        } else if (source.perCycle > 0) {
          world.takeFish(waterBody.get(x, y), source.perCycle);
        }
      },
    };
    return { resources };
  },

  // No state of its own: what it changes lives in World and is hashed there.
  hash() {},
});
