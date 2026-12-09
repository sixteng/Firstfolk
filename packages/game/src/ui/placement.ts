import type { DepotSnapshot, LogisticsSnapshot } from '@game/logistics';
import type { HouseSnapshot, PopulationSnapshot } from '@game/population';
import type { BuildingSnapshot, ProductionSnapshot } from '@game/production';
import type { TradeHouseSnapshot, TradeSnapshot } from '@game/trade';
import { hexDistance, offsetToAxial } from '@game/world';

/** Something on the map the player can select. */
export type Thing =
  | { kind: 'building'; id: number; col: number; row: number; info: BuildingSnapshot }
  | { kind: 'house'; id: number; col: number; row: number; info: HouseSnapshot }
  | { kind: 'depot'; id: number; col: number; row: number; info: DepotSnapshot }
  | { kind: 'tradeHouse'; id: number; col: number; row: number; info: TradeHouseSnapshot };

/** What the build menu can place. `building` is a production building type id. */
export type Blueprint =
  | { kind: 'found' }
  | { kind: 'house' }
  | { kind: 'depot' }
  | { kind: 'tradeHouse' }
  | { kind: 'building'; building: string };

/** The parts of a snapshot the UI reads, by module id. */
export interface UiSnapshot {
  production?: ProductionSnapshot;
  population?: PopulationSnapshot;
  logistics?: LogisticsSnapshot;
  trade?: TradeSnapshot;
}

const key = (col: number, row: number) => `${col},${row}`;

/** Where everything stands, rebuilt from each snapshot. */
export class MapIndex {
  readonly things = new Map<string, Thing>();
  readonly depots: DepotSnapshot[] = [];
  /** True once someone founded the settlement (there are quarters). */
  founded = false;

  constructor(snapshot: UiSnapshot) {
    for (const b of snapshot.production?.buildings ?? []) {
      this.things.set(key(b.col, b.row), { kind: 'building', id: b.id, col: b.col, row: b.row, info: b });
    }
    for (const h of snapshot.population?.houses ?? []) {
      this.things.set(key(h.col, h.row), { kind: 'house', id: h.id, col: h.col, row: h.row, info: h });
      if (h.quarters) this.founded = true;
    }
    for (const d of snapshot.logistics?.depots ?? []) {
      this.things.set(key(d.col, d.row), { kind: 'depot', id: d.id, col: d.col, row: d.row, info: d });
      this.depots.push(d);
    }
    for (const h of snapshot.trade?.houses ?? []) {
      this.things.set(key(h.col, h.row), { kind: 'tradeHouse', id: h.id, col: h.col, row: h.row, info: h });
    }
  }

  at(col: number, row: number): Thing | undefined {
    return this.things.get(key(col, row));
  }

  /** The depot whose area covers a tile, nearest first, or undefined. */
  coveringDepot(col: number, row: number): DepotSnapshot | undefined {
    const a = offsetToAxial(col, row);
    let best: DepotSnapshot | undefined;
    let bestDistance = Infinity;
    for (const d of this.depots) {
      const k = hexDistance(a, offsetToAxial(d.col, d.row));
      if (k <= d.radius && k < bestDistance) {
        best = d;
        bestDistance = k;
      }
    }
    return best;
  }

  /** Find a selected thing again in a newer index. */
  same(thing: Thing): Thing | undefined {
    for (const t of this.things.values()) if (t.kind === thing.kind && t.id === thing.id) return t;
    return undefined;
  }
}

const WATER = new Set(['deep-water', 'shallow-water']);

/**
 * Whether a blueprint can go on a tile, and why not. `terrain` is the tile's
 * terrain name, or undefined while the answer is on its way from the simulation.
 */
export function checkPlacement(
  blueprint: Blueprint,
  col: number,
  row: number,
  terrain: string | null | undefined,
  index: MapIndex,
): { ok: boolean; reason: string } {
  if (terrain === undefined) return { ok: false, reason: 'Checking the ground…' };
  if (terrain === null) return { ok: false, reason: 'Off the map' };
  if (WATER.has(terrain)) return { ok: false, reason: "Can't build on water" };
  if (index.at(col, row)) return { ok: false, reason: 'Something already stands here' };
  if (blueprint.kind === 'found' && index.founded) {
    return { ok: false, reason: 'The settlement is founded already' };
  }
  // The HQ may go anywhere: its settlers join a network once a depot reaches it.
  if (blueprint.kind === 'depot' || blueprint.kind === 'found') return { ok: true, reason: '' };
  if (!index.coveringDepot(col, row)) {
    return { ok: false, reason: 'No depot reaches here: place a depot nearby first' };
  }
  return { ok: true, reason: '' };
}

/** The console line that places a blueprint: the same sim command the dev console sends. */
export function placeCommand(blueprint: Blueprint, col: number, row: number): string {
  switch (blueprint.kind) {
    case 'found':
      return `found ${col} ${row}`;
    case 'house':
      return `house ${col} ${row}`;
    case 'depot':
      return `depot ${col} ${row}`;
    case 'tradeHouse':
      return `trade-house ${col} ${row}`;
    case 'building':
      return `place ${blueprint.building} ${col} ${row}`;
  }
}

/** Tiles within `radius` steps of a tile, for drawing a depot's area. */
export function tilesAround(col: number, row: number, radius: number): { col: number; row: number }[] {
  const centre = offsetToAxial(col, row);
  const out: { col: number; row: number }[] = [];
  for (let r = row - radius; r <= row + radius; r++) {
    for (let c = col - radius - 1; c <= col + radius + 1; c++) {
      if (hexDistance(centre, offsetToAxial(c, r)) <= radius) out.push({ col: c, row: r });
    }
  }
  return out;
}
