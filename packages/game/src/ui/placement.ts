import type { KnowledgeSnapshot } from '@game/knowledge';
import type { DepotSnapshot, LogisticsSnapshot } from '@game/logistics';
import type { HouseSnapshot, PopulationSnapshot } from '@game/population';
import type { BuildingSnapshot, ProductionSnapshot, SiteSnapshot } from '@game/production';
import type { Highlight } from '@game/renderer';
import type { MerchantSnapshot } from '@game/merchant';
import type { RaidersSnapshot } from '@game/raiders';
import type { RivalsSnapshot } from '@game/rivals';
import type { RoadsSnapshot } from '@game/roads';
import type { Snapshot } from '@game/sim';
import type { SeasonsSnapshot } from '@game/seasons';
import type { TimeSnapshot } from '@game/time';
import type { CharterSnapshot } from '@game/charter';
import type { MilitarySnapshot, PostSnapshot } from '@game/military';
import type { TerritorySnapshot, GuardTowerSnapshot } from '@game/territory';
import type { TradeHouseSnapshot, TradeSnapshot } from '@game/trade';
import type { OutcomeSnapshot } from '@game/outcome';
import type { UnlocksSnapshot } from '@game/unlocks';
import { hexDistance, offsetToAxial } from '@game/world';
import { depotKind, kindOf, NEW_DEPOT_RADIUS, SPECIAL_KINDS, type BuildKind } from './kinds';

export { HQ_RADIUS, NEW_DEPOT_RADIUS } from './kinds';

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
      /** The trade house in it, for a trading post founded far away. */
      trade?: TradeHouseSnapshot;
    }
  | { kind: 'tradeHouse'; id: number; col: number; row: number; info: TradeHouseSnapshot }
  | { kind: 'charter'; id: number; col: number; row: number; info: CharterSnapshot }
  | { kind: 'guardTower'; id: number; col: number; row: number; info: GuardTowerSnapshot }
  /** A barracks or watchtower. */
  | { kind: 'post'; id: number; col: number; row: number; info: PostSnapshot }
  /** A house, depot or trade house still being built (production buildings are sites of their own). */
  | { kind: 'site'; id: number; col: number; row: number; info: SiteSnapshot };

/**
 * What the build menu can place: a kind id (headquarters, house, depot,
 * trade-house) or a production building type id. See `kindOf`.
 */
export interface Blueprint {
  id: string;
  /** The trade house whose party builds it, for a trading post far away. */
  house?: number;
}

/** The parts of a snapshot the UI reads, by module id. */
export interface UiSnapshot {
  unlocks?: UnlocksSnapshot;
  outcome?: OutcomeSnapshot;
  time?: TimeSnapshot;
  seasons?: SeasonsSnapshot;
  production?: ProductionSnapshot;
  population?: PopulationSnapshot;
  logistics?: LogisticsSnapshot;
  trade?: TradeSnapshot;
  charter?: CharterSnapshot;
  knowledge?: KnowledgeSnapshot;
  roads?: RoadsSnapshot;
  territory?: TerritorySnapshot;
  raiders?: RaidersSnapshot;
  rivals?: RivalsSnapshot;
  merchant?: MerchantSnapshot;
  military?: MilitarySnapshot;
}

/** The modules' snapshots the UI reads, typed. */
export function uiSnapshot(snapshot: Snapshot): UiSnapshot {
  const m = snapshot.modules;
  return {
    unlocks: m['unlocks'] as UnlocksSnapshot | undefined,
    outcome: m['outcome'] as OutcomeSnapshot | undefined,
    time: m['time'] as TimeSnapshot | undefined,
    seasons: m['seasons'] as SeasonsSnapshot | undefined,
    production: m['production'] as ProductionSnapshot | undefined,
    population: m['population'] as PopulationSnapshot | undefined,
    logistics: m['logistics'] as LogisticsSnapshot | undefined,
    trade: m['trade'] as TradeSnapshot | undefined,
    charter: m['charter'] as CharterSnapshot | undefined,
    knowledge: m['knowledge'] as KnowledgeSnapshot | undefined,
    roads: m['roads'] as RoadsSnapshot | undefined,
    territory: m['territory'] as TerritorySnapshot | undefined,
    raiders: m['raiders'] as RaidersSnapshot | undefined,
    rivals: m['rivals'] as RivalsSnapshot | undefined,
    merchant: m['merchant'] as MerchantSnapshot | undefined,
    military: m['military'] as MilitarySnapshot | undefined,
  };
}

const key = (col: number, row: number) => `${col},${row}`;

/** The kind id a thing goes by for its name, picture and build rules (see `kindOf`). */
export function thingKind(t: Thing): string {
  switch (t.kind) {
    case 'building':
      return t.info.type;
    case 'house':
      return 'house';
    case 'depot':
      return depotKind(t.info);
    case 'tradeHouse':
      return 'trade-house';
    case 'charter':
      return 'charter';
    case 'guardTower':
      return 'guard-tower';
    case 'post':
      return t.info.type;
    case 'site':
      return t.info.kind;
  }
}

/** The trade house a thing is or holds (a trading post founded far away), if any. */
export function tradeHouseOf(t: Thing | null | undefined): TradeHouseSnapshot | undefined {
  return t?.kind === 'tradeHouse' ? t.info : t?.kind === 'depot' ? t.trade : undefined;
}

/** Whether a thing is still being built: a house/depot/trade-house site, or a production building under construction. */
export function isUnderConstruction(t: Thing): boolean {
  return t.kind === 'site' || (t.kind === 'building' && t.info.construction !== undefined);
}

/**
 * Where everything stands, rebuilt from each snapshot: every building of every
 * kind once in `things`, and the tiles a click selects it on. A thing owns its
 * own tile; the tiles its model covers around it (its kind's `reach`, the HQ's
 * walls) go to it unless something stands there.
 */
export class MapIndex {
  readonly things: Thing[] = [];
  private readonly tiles = new Map<string, Thing>();
  readonly depots: DepotSnapshot[] = [];
  /** True once someone founded the settlement (the HQ stands). */
  founded = false;

  constructor(snapshot: UiSnapshot) {
    const quarters = new Map<string, HouseSnapshot>();
    for (const b of snapshot.production?.buildings ?? [])
      this.add({ kind: 'building', id: b.id, col: b.col, row: b.row, info: b });
    for (const h of snapshot.population?.houses ?? []) {
      // The HQ is one building: its depot, with the quarters on the same tile.
      if (h.quarters) {
        quarters.set(key(h.col, h.row), h);
        this.founded = true;
      } else this.add({ kind: 'house', id: h.id, col: h.col, row: h.row, info: h });
    }
    // A trading post founded far away is one building too: a depot, a trade house and quarters.
    const posts = new Map<string, TradeHouseSnapshot>();
    for (const h of snapshot.trade?.houses ?? []) if (h.post) posts.set(key(h.col, h.row), h);
    for (const d of snapshot.logistics?.depots ?? []) {
      const q = quarters.get(key(d.col, d.row));
      const trade = posts.get(key(d.col, d.row));
      this.add({
        kind: 'depot',
        id: d.id,
        col: d.col,
        row: d.row,
        info: d,
        ...(q ? { quarters: q } : {}),
        ...(trade ? { trade } : {}),
      });
      this.depots.push(d);
      if (d.hq) this.founded = true;
    }
    for (const h of snapshot.trade?.houses ?? [])
      if (!h.post) this.add({ kind: 'tradeHouse', id: h.id, col: h.col, row: h.row, info: h });
    const charter = snapshot.charter;
    if (charter?.built)
      this.add({ kind: 'charter', id: 0, col: charter.col, row: charter.row, info: charter });
    // A tower still being built is one of production's sites.
    for (const p of snapshot.territory?.towers ?? [])
      if (p.built) this.add({ kind: 'guardTower', id: p.id, col: p.col, row: p.row, info: p });
    for (const p of snapshot.military?.posts ?? [])
      if (p.built) this.add({ kind: 'post', id: p.id, col: p.col, row: p.row, info: p });
    // Sites of houses, depots and trade houses: clickable like a production building's site.
    for (const c of snapshot.production?.sites ?? [])
      this.add({ kind: 'site', id: c.site, col: c.col, row: c.row, info: c });
    // Then the tiles models cover around their own.
    for (const t of this.things) {
      const reach = SPECIAL_KINDS[thingKind(t)]?.reach ?? 0;
      if (reach === 0) continue;
      for (const tile of tilesAround(t.col, t.row, reach)) {
        const k = key(tile.col, tile.row);
        if (!this.tiles.has(k)) this.tiles.set(k, t);
      }
    }
  }

  private add(t: Thing): void {
    const k = key(t.col, t.row);
    // Two things never share a tile in the game; if they do, the first stays clickable.
    if (this.tiles.has(k)) return;
    this.tiles.set(k, t);
    this.things.push(t);
  }

  at(col: number, row: number): Thing | undefined {
    return this.tiles.get(key(col, row));
  }

  /** Find a selected thing again in a newer index: a finished site is the building now standing there. */
  same(thing: Thing): Thing | undefined {
    for (const t of this.things) if (t.kind === thing.kind && t.id === thing.id) return t;
    if (thing.kind === 'site') {
      const now = this.at(thing.col, thing.row);
      if (now && now.kind !== 'site') return now;
    }
    return undefined;
  }
}

/** The simulation's name for what a blueprint puts down (see `can-build`). */
export function buildKind(blueprint: Blueprint): BuildKind['rule'] {
  return kindOf(blueprint.id).rule;
}

/** A rotation as a place command's or query's last word: none when World picks the door. */
const rotationWord = (rotation: number | null): string => (rotation === null ? '' : ` ${rotation}`);

/**
 * The query that asks the simulation's build rules about a tile, turned by
 * `rotation` (0..5 steps of 60°) or, with null, with the door World picks.
 * The answer says the rotation it would stand in.
 */
export function canBuildQuery(
  blueprint: Blueprint,
  col: number,
  row: number,
  rotation: number | null = null,
): string {
  // A production building also asks its resources (a mine needs a known find).
  if (!SPECIAL_KINDS[blueprint.id]) return `can-place ${blueprint.id} ${col} ${row}${rotationWord(rotation)}`;
  const kind = buildKind(blueprint);
  // Buildings name their type too, for rules about what rather than where (unlocks), and so do typed depots.
  const type = kind === 'building' ? blueprint.id : kindOf(blueprint.id).depotType;
  return `can-build ${kind} ${col} ${row}${type ? ` ${type}` : ''}${rotationWord(rotation)}`;
}

/** Words for the build rules' reason codes. A code a mod adds shows as itself. */
const REASONS: Record<string, string> = {
  'off-map': 'Off the map',
  water: "Can't build on water",
  'bad-ground': "Can't build on this ground",
  'too-steep': 'Too steep to build on',
  cliff: 'Too close to a cliff edge',
  mountain: 'Only mines, quarries, prospectors and mountain depots build on mountains',
  'not-mountain': 'A mountain depot stands only on mountain ground',
  occupied: 'Something already stands here',
  'raider-camp': 'Raiders camp here',
  merchant: 'A travelling merchant needs this place',
  'not-walkable': 'Porters could not reach a depot here',
  'no-depot': 'No depot reaches here',
  'already-founded': 'The settlement is founded already',
  'charter-exists': 'You have a Charter already: one per settlement',
  'charter-hq-only': "The Charter stands only in the HQ's network",
  'outside-start-zone': 'Outside your start area',
  doorway: "Would block another building's door",
  'no-door': 'No room for a door here',
  'seals-in': 'Would wall a building in',
  'goods-here': 'Goods lie here',
  road: 'On a paved road',
  'no-find': 'No known find of this mineral in reach',
  'not-your-land': 'Not your land',
  'their-land': 'Other people hold this land',
  'no-borders': 'This game has no borders: every place is yours to build on',
  'not-connected': 'Too far from your depots: only a party from a trading post can start a new network',
  'too-close': 'Too close: a new trading post stands clear of every network',
  'party-out': 'This trading post already has a party out',
  'no-way': 'No way to walk there',
  'no-parties': 'No parties are sent in this game',
  locked: 'Not unlocked yet',
};
export const reasonText = (code: string): string => REASONS[code] ?? code;

/**
 * Whether a blueprint can go on a tile, from the simulation's answer: a reason
 * code, null if it can, or undefined while the answer is on its way.
 */
export function placementVerdict(reason: string | null | undefined): { ok: boolean; reason: string } {
  if (reason === undefined) return { ok: false, reason: 'Checking the ground…' };
  return reason === null ? { ok: true, reason: '' } : { ok: false, reason: reasonText(reason) };
}

/** The console line that places a blueprint, turned or not: the same sim command the dev console sends. */
export function placeCommand(
  blueprint: Blueprint,
  col: number,
  row: number,
  rotation: number | null = null,
): string {
  const line =
    blueprint.house === undefined
      ? kindOf(blueprint.id).place(col, row)
      : `found-post ${blueprint.house} ${col} ${row}`;
  return line + rotationWord(rotation);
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

/**
 * The start zone as highlights: every tile within `radius` of a start, once
 * (zones of several starts may overlap). Shown while placing the headquarters.
 */
export function startZoneHighlights(zone: {
  radius: number;
  starts: readonly { col: number; row: number }[];
}): Highlight[] {
  const seen = new Set<string>();
  const list: Highlight[] = [];
  for (const s of zone.starts) {
    for (const t of tilesAround(s.col, s.row, zone.radius)) {
      const k = key(t.col, t.row);
      if (seen.has(k)) continue;
      seen.add(k);
      list.push({ ...t, style: 'zone' });
    }
  }
  return list;
}

/**
 * Area radius of what a blueprint puts down, if it is a depot (or the HQ).
 * `depotRadius`: a new depot's radius per depot type ("depot" for the plain
 * one), as the game's `depot-types` query says; the base numbers until then.
 */
export function blueprintRadius(
  blueprint: Blueprint,
  depotRadius: Readonly<Record<string, number>> = {},
): number | null {
  const kind = kindOf(blueprint.id);
  // An add-on has no area: placing it shows the areas it may go in.
  if (kind.addOn) return null;
  if (kind.rule === 'depot') return depotRadius[kind.depotType ?? 'depot'] ?? kind.radius ?? null;
  return kind.radius ?? null;
}

/**
 * One depot's area as highlights: the tiles it serves in `style`, and the
 * tiles inside its radius its porters can't reach (`unserved`: col, row
 * pairs) marked as not served.
 */
export function areaHighlights(
  col: number,
  row: number,
  radius: number,
  style: 'area' | 'planned' | 'ghost',
  unserved: readonly number[] = [],
  network?: number,
): Highlight[] {
  const out = new Set<string>();
  for (let i = 0; i + 1 < unserved.length; i += 2) out.add(key(unserved[i]!, unserved[i + 1]!));
  const list: Highlight[] = [];
  for (const t of tilesAround(col, row, radius)) {
    if (out.has(key(t.col, t.row))) list.push({ ...t, style: 'unserved' });
    else list.push(network === undefined ? { ...t, style } : { ...t, style, network });
  }
  return list;
}

/**
 * Depot areas for the map while the player places something: every depot's
 * area in its network's colour (overlaps show darker), depots still being
 * built as planned areas, and the area of the depot under the cursor. Tiles
 * an area can't serve (below a cliff) show as not served.
 */
export function depotAreaHighlights(
  depots: readonly (Pick<DepotSnapshot, 'col' | 'row' | 'radius' | 'network'> & { unserved?: number[] })[],
  planned: readonly { col: number; row: number; radius?: number }[],
  ghost: { col: number; row: number; radius: number; unserved?: readonly number[] } | null,
): Highlight[] {
  const list: Highlight[] = [];
  for (const d of depots) {
    // Add-ons (warehouses, porter lodges) have no area.
    if (d.radius <= 0) continue;
    list.push(...areaHighlights(d.col, d.row, d.radius, 'area', d.unserved, d.network));
  }
  for (const p of planned)
    list.push(...areaHighlights(p.col, p.row, p.radius ?? NEW_DEPOT_RADIUS, 'planned'));
  if (ghost) list.push(...areaHighlights(ghost.col, ghost.row, ghost.radius, 'ghost', ghost.unserved));
  return list;
}

/** The query for the tiles a new depot's area would not serve (see `depotAreaHighlights`). */
export const depotReachQuery = (col: number, row: number, radius: number): string =>
  `depot-reach ${col} ${row} ${radius}`;

/**
 * The networks a new depot's area would touch, lowest first: depots whose
 * areas overlap or touch form one network (the logistics module's rule).
 */
export function networksTouched(
  depots: readonly Pick<DepotSnapshot, 'col' | 'row' | 'radius' | 'network'>[],
  col: number,
  row: number,
  radius: number,
): number[] {
  const at = offsetToAxial(col, row);
  const out = new Set<number>();
  for (const d of depots) {
    if (d.radius <= 0) continue;
    if (hexDistance(at, offsetToAxial(d.col, d.row)) <= radius + d.radius + 1) out.add(d.network);
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * The depot an add-on placed on a tile would join: the nearest whose area
 * holds the tile (ties: lowest id), as the logistics module picks it. Null =
 * none: an add-on can't go there.
 */
export function depotJoined<D extends Pick<DepotSnapshot, 'id' | 'col' | 'row' | 'radius' | 'unserved'>>(
  depots: readonly D[],
  col: number,
  row: number,
): D | null {
  const at = offsetToAxial(col, row);
  let best: D | null = null;
  let bestDist = Infinity;
  for (const d of depots) {
    if (d.radius <= 0) continue;
    const k = hexDistance(at, offsetToAxial(d.col, d.row));
    if (k > d.radius || k >= bestDist) continue;
    let unserved = false;
    for (let i = 0; i + 1 < d.unserved.length; i += 2) {
      if (d.unserved[i] === col && d.unserved[i + 1] === row) unserved = true;
    }
    if (unserved) continue;
    best = d;
    bestDist = k;
  }
  return best;
}

/** Does a new depot's area touch a depot still being built (which has no network yet)? */
export function touchesPlanned(
  planned: readonly { col: number; row: number; radius?: number }[],
  col: number,
  row: number,
  radius: number,
): boolean {
  const at = offsetToAxial(col, row);
  return planned.some(
    (p) => hexDistance(at, offsetToAxial(p.col, p.row)) <= radius + (p.radius ?? NEW_DEPOT_RADIUS) + 1,
  );
}

/**
 * Words for what a new depot does to the networks, for the placement tip.
 * `planned`: it touches a depot still being built, whose network it will share.
 */
export function networkNote(
  touched: readonly number[],
  planned = false,
  name: (network: number) => string = (n) => `network ${n}`,
): string {
  if (touched.length === 0) return planned ? 'joins the depot being built nearby' : 'starts a new network';
  if (touched.length === 1) return `joins ${name(touched[0]!)}`;
  const names = touched.map(name);
  return `links ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} into one`;
}
