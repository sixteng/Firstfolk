import type { DepotSnapshot, LogisticsSnapshot } from '@game/logistics';
import type { HouseSnapshot, PopulationSnapshot } from '@game/population';
import type { BuildingSnapshot, ProductionSnapshot } from '@game/production';
import type { TradeHouseSnapshot, TradeSnapshot } from '@game/trade';
import { hexDistance, offsetToAxial } from '@game/world';

/** Something on the map the player can select. */
export type Thing =
  | { kind: 'building'; id: number; col: number; row: number; info: BuildingSnapshot }
  | { kind: 'house'; id: number; col: number; row: number; info: HouseSnapshot }
  | {
      kind: 'depot';
      id: number;
      col: number;
      row: number;
      info: DepotSnapshot;
      /** The HQ's quarters, on the same tile. */
      quarters?: HouseSnapshot;
    }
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
  /** True once someone founded the settlement (the HQ stands). */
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
      // The HQ is one building: its depot, with the quarters on the same tile.
      const under = this.things.get(key(d.col, d.row));
      const quarters = under?.kind === 'house' && under.info.quarters ? under.info : undefined;
      this.things.set(key(d.col, d.row), {
        kind: 'depot',
        id: d.id,
        col: d.col,
        row: d.row,
        info: d,
        ...(quarters ? { quarters } : {}),
      });
      this.depots.push(d);
      if (d.hq) this.founded = true;
    }
    // The HQ's model covers the tiles around it (its walls): a click there opens it too.
    for (const d of this.depots) {
      if (!d.hq) continue;
      const hq = this.things.get(key(d.col, d.row))!;
      for (const t of tilesAround(d.col, d.row, 1)) {
        if (!this.things.has(key(t.col, t.row))) this.things.set(key(t.col, t.row), hq);
      }
    }
    for (const h of snapshot.trade?.houses ?? []) {
      this.things.set(key(h.col, h.row), { kind: 'tradeHouse', id: h.id, col: h.col, row: h.row, info: h });
    }
  }

  at(col: number, row: number): Thing | undefined {
    return this.things.get(key(col, row));
  }

  /** Find a selected thing again in a newer index. */
  same(thing: Thing): Thing | undefined {
    for (const t of this.things.values()) if (t.kind === thing.kind && t.id === thing.id) return t;
    return undefined;
  }
}

/** The simulation's name for what a blueprint puts down (see `can-build`). */
export function buildKind(blueprint: Blueprint): 'hq' | 'house' | 'depot' | 'building' {
  // A trade house follows the same rules as a production building.
  return blueprint.kind === 'found' ? 'hq' : blueprint.kind === 'tradeHouse' ? 'building' : blueprint.kind;
}

/** The query that asks the simulation's build rules about a tile. */
export function canBuildQuery(blueprint: Blueprint, col: number, row: number): string {
  return `can-build ${buildKind(blueprint)} ${col} ${row}`;
}

/** Words for the build rules' reason codes. A code a mod adds shows as itself. */
const REASONS: Record<string, string> = {
  'off-map': 'Off the map',
  water: "Can't build on water",
  'bad-ground': "Can't build on this ground",
  'too-steep': 'Too steep to build on',
  occupied: 'Something already stands here',
  'not-walkable': 'Porters could not reach a depot here',
  'no-depot': 'No depot reaches here: place a depot nearby first',
  'already-founded': 'The settlement is founded already',
  doorway: "Would block another building's door",
  'no-door': 'No room for a door here',
  'seals-in': 'Would wall a building in',
};
export const reasonText = (code: string): string => REASONS[code] ?? code;

/**
 * Whether a blueprint can go on a tile, from the simulation's answer: a reason
 * code, null if it can, or undefined while the answer is on its way.
 */
export function placementVerdict(reason: string | null | undefined): { ok: boolean; reason: string } {
  if (reason === undefined) return { ok: false, reason: 'Checking the ground�' };
  return reason === null ? { ok: true, reason: '' } : { ok: false, reason: reasonText(reason) };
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
