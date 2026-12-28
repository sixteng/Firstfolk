// Type-only: these services are declared by their provider or first consumer.
import type {} from '@game/eras';
import type { PathfindingService } from '@game/pathfinding';
import type {} from '@game/production';
import type { MilestoneService } from '@game/roads';
import { defineModule, isInt, maxArgs, type Hasher, type ModuleContext } from '@game/sim';
import type { LandService } from '@game/territory';
import type {} from '@game/time';
import {
  FOOTPRINT_LAYER,
  hexDistance,
  neighbor,
  offsetToAxial,
  type DenseLayerReader,
  type Offset,
} from '@game/world';
import { blows } from './blows';
import type { Batch, SoldiersService, Storeroom, StoreroomService, WorkplaceService } from './interfaces';

/** Every number is data (mods/base/mod.json `raiders`). */
export interface RaidersConfig {
  /** The year (from 1) the first camp settles, on its first day. 0 = no raiders in this game. */
  startYear: number;
  /** The season of the year before in which word of them comes. */
  warnSeason: string;
  /** How far from the nearest land the player holds a camp settles, in tiles. */
  campMin: number;
  campMax: number;
  /** Ground a camp settles on, by terrain name, and the most its height may differ from the tiles around. */
  ground: string[];
  campSlope: number;
  /** Tiles around a camp that nobody builds on. */
  campRadius: number;
  /** A camp needs a way to the player's first building of at most this many tiles. */
  maxWalk: number;
  /** A band starts to gather this many days after the one before it did (the first: after the camp settled). */
  intervalDays: number;
  /** A band leaves this many dawns after it started to gather. */
  gatherDays: number;
  /** Raiders in a first band and in the biggest, and how many more come for every raid in a row that paid. */
  firstBand: number;
  maxBand: number;
  growth: number;
  /** The most that raids in a row add, so a town that lost a few can still win one. */
  maxGrowth: number;
  /**
   * A bold band is never smaller than `firstBand` and this many more for every
   * year since the raiders came, however late or little the town grew.
   */
  yearlyGrowth: number;
  /**
   * And it grows with what the town is worth: one raider for every
   * `wealthPerRaider`, times the years and one. What one unit of a good in
   * store counts (goods left out count nothing), a workplace, and a home above
   * the first level. The mean of the last `wealthDays` dawns, so nobody hides
   * it for a day.
   */
  wealthPerRaider: number;
  wealthOfGoods: { good: string; value: number }[];
  wealthOfWorkplace: number;
  wealthOfBetterHome: number;
  wealthDays: number;
  /** Raiders who stay at the camp while a band is out, on top of the band. */
  guards: number;
  /** Those killed are missing from the next bands: one new raider joins the camp every this many days. */
  recruitDays: number;
  /** But never fewer than this many come, however many died. */
  leastBand: number;
  /**
   * Bands are bold once this milestone is reached ('' = always): only those
   * wreck buildings and grow with the years, the town's wealth and raids that paid.
   */
  boldAfter: string;
  /** Bands are bold without the milestone from this many years after `startYear` on. 0 = never. */
  boldYears: number;
  /** Units one raider of a bold band carries off, and one of a band before that. */
  carry: number;
  shyCarry: number;
  /** What they come for, first choice first. With too little of it in a store they fill their hands with anything. */
  loot: string[];
  /** The goods of those that are food, and the most of a store's food a band that is not bold takes, in percent. */
  food: string[];
  foodPercent: number;
  /** What soldiers pick up first of won goods, first choice first. Then food, then anything. */
  pickUp: string[];
  /** Days until what they dropped outside every depot's area is gone. */
  dropDays: number;
  /** Ticks they spend at a depot. */
  robTicks: number;
  /**
   * A bold band wrecks one guard tower or workplace for this many of them, the
   * nearest within `wreckRadius` tiles of the depot. Who works there dies.
   */
  wreckPer: number;
  wreckRadius: number;
  /** A raider's strength in percent, and the wounds that finish one. */
  strength: number;
  wounds: number;
  /** Ticks between blows in a fight. */
  blowTicks: number;
  /** They run once this many percent of them are down. */
  fleePercent: number;
  /** After a beating the next band gathers this many days later. */
  beatenDays: number;
  /** Ticks soldiers need at an undefended camp to burn it, and the days without raiders after that. */
  burnTicks: number;
  quietDays: number;
  /** How they walk: a travel profile, and the cost they cover per tick. */
  profile: string;
  speed: number;
}

export const RAIDERS_DEFAULTS: RaidersConfig = {
  startYear: 0,
  warnSeason: 'winter',
  campMin: 40,
  campMax: 70,
  ground: ['grass', 'tundra', 'sand', 'forest'],
  campSlope: 4,
  campRadius: 2,
  maxWalk: 160,
  intervalDays: 16,
  gatherDays: 3,
  firstBand: 2,
  maxBand: 12,
  guards: 2,
  recruitDays: 4,
  leastBand: 2,
  growth: 2,
  maxGrowth: 4,
  yearlyGrowth: 1,
  wealthPerRaider: 100,
  wealthOfGoods: [],
  wealthOfWorkplace: 3,
  wealthOfBetterHome: 10,
  wealthDays: 16,
  boldAfter: '',
  boldYears: 0,
  carry: 8,
  shyCarry: 4,
  loot: ['bread', 'fish', 'meat', 'preserved-food', 'tools', 'wooden-tools', 'weapons'],
  food: ['bread', 'fish', 'meat', 'preserved-food'],
  foodPercent: 25,
  pickUp: ['tools', 'wooden-tools', 'weapons'],
  dropDays: 8,
  robTicks: 150,
  wreckPer: 3,
  wreckRadius: 8,
  strength: 80,
  wounds: 3,
  blowTicks: 30,
  fleePercent: 50,
  beatenDays: 8,
  burnTicks: 300,
  quietDays: 32,
  profile: 'porter',
  speed: 10,
};

/** What a band is doing. */
export const enum BandState {
  /** At the camp, waiting for the rest. */
  Gathering = 0,
  Out = 1,
  /** At the depot, filling their hands. */
  Robbing = 2,
  Back = 3,
  /** Beaten: they run for the camp and fight nobody. */
  Fleeing = 4,
}
const STATE_NAMES = ['gathering', 'marching', 'robbing', 'returning', 'fleeing'] as const;

interface Goods {
  good: string;
  amount: number;
}

/** Raiders who fight as one. */
interface Party {
  /** Wounds of each one still standing. */
  hits: number[];
  /** Absent while they fight nobody. */
  fight?: {
    /** Ticks until the next blows. */
    left: number;
    /** How many of them there were at its start. */
    start: number;
    /** Soldiers who fell in it: their weapons are the winner's. */
    fallen: number;
    /** And what else they wore. Absent while nothing. */
    worn?: Goods[];
  };
}

interface Band extends Party {
  state: BandState;
  /** How many set out. */
  start: number;
  /** 1 = bold, settled as they start to gather (see RaidersConfig.boldAfter). */
  bold: number;
  /** The site and tile of the store they are after. */
  site: number;
  col: number;
  row: number;
  /** The day (counted from the game's start) at whose dawn they leave. */
  leaves: number;
  /** Ticks left at the depot. */
  left: number;
  /** What they carry, in the order taken. Food remembers how old it is. */
  loot: Batch[];
  /** Where they are (row * map width + col), the way ahead, the steps taken and progress to the next. */
  tile: number;
  path: Int32Array;
  step: number;
  progress: number;
}

/** Something that happened, for the player's message log. */
export interface RaidNews {
  /** Counts up over the game. */
  seq: number;
  day: number;
  kind: 'warned' | 'settled' | 'robbed' | 'nothing' | 'wrecked' | 'beaten' | 'won' | 'burned';
  /** Where: the camp, the depot, or where the wrecked building stood. */
  col: number;
  row: number;
  /** robbed: what they took. beaten, burned: what the soldiers took from them. */
  goods?: Goods[];
  /** beaten: what the soldiers had no hands for. It lies there: for the porters, or gone in `days` where no depot reaches. */
  dropped?: { goods: Goods[]; reached: boolean; days: number };
  /** burned: what burned with the camp. */
  lost?: Goods[];
  /** wrecked: what it was, and how many died in it. */
  building?: string;
  killed?: number;
  /** won: what the fallen wore besides their weapons, if anything. */
  worn?: Goods[];
  /** beaten, won: raiders and soldiers who fell. */
  raiders?: number;
  soldiers?: number;
}

export interface RaidersState {
  width: number;
  /** Dawns since the game began. */
  day: number;
  /** 1 once word of them has come. */
  warned: number;
  camp: {
    col: number;
    row: number;
    /** All they carried off and still hold, in the order it first came. */
    goods: Goods[];
    /** Those at home, once soldiers fight them there. Absent otherwise: then nobody there is hurt (see `defenders`). */
    home?: Party;
    /** 1 once those at home were beaten: nobody defends it until a band is back or gathers. */
    routed: number;
    /** Ticks soldiers have spent burning it down. */
    burning: number;
    /**
     * How many live there, those out with a band and the guards too, and the
     * day the next one joins. Absent while it is full: as many as the years,
     * the town's wealth and paid raids call for, however fast those rise.
     */
    short?: { people: number; joins: number };
  } | null;
  /** Where the last camp burned. Absent until then, and once there is a new one. */
  burnt?: Offset;
  /** Days spent looking for a place to camp. */
  searched: number;
  /** Raids in a row that paid, for bands that were bold. */
  paid: number;
  /** What the town was worth at each of the last `wealthDays` dawns, oldest first. */
  wealth: number[];
  /** Only in saves from when each raid changed the size of the next band (see `upgrade`). */
  size?: number;
  /** The day the next band starts to gather. */
  next: number;
  band: Band | null;
  /** The latest news, oldest first. */
  news: RaidNews[];
  seq: number;
}

export interface RaidersSnapshot {
  /** The year (from 1) they come; 0 = never. */
  startYear: number;
  /** Word has come that they will settle nearby. */
  warned: boolean;
  camp?: {
    col: number;
    row: number;
    goods: Goods[];
    /** Raiders there now, who would defend it. */
    raiders: number;
    /** The wounds of each. */
    hits: number[];
    fighting: boolean;
    /** Soldiers are burning it down: how far along, in percent. */
    burning?: number;
  };
  /** Where the last camp burned, until there is a new one. */
  burnt?: Offset;
  /** One raider's strength in percent, the wounds that finish them, and the share down at which they run. */
  strength: number;
  wounds: number;
  fleePercent: number;
  band?: {
    state: (typeof STATE_NAMES)[number];
    raiders: number;
    /** The wounds of each. */
    hits: number[];
    fighting: boolean;
    /** The store they are after. */
    site: number;
    col: number;
    row: number;
    /** Where they are now. */
    atCol: number;
    atRow: number;
    /** Ticks until they are at the depot, while they gather or march there. */
    ticksLeft: number;
    loot: Goods[];
  };
  /** Days until the next band starts to gather. Left out while one is about. */
  nextIn?: number;
  news: RaidNews[];
}

type Ctx = ModuleContext<RaidersConfig>;

const NEWS_KEPT = 8;
/** Places looked at, and ways searched (slow), on one day of looking for a camp. */
const PLACES_PER_DAY = 200;
const WAYS_PER_DAY = 3;
/** After this many days without a place, half the distance will do. */
const PATIENT_DAYS = 8;

const land = (ctx: Ctx): LandService => ctx.service('land');
const stores = (ctx: Ctx): StoreroomService => ctx.service('storerooms');
const workplaces = (ctx: Ctx): WorkplaceService => ctx.service('workplaces');
const soldiers = (ctx: Ctx): SoldiersService => ctx.service('soldiers');
const pf = (ctx: Ctx): PathfindingService => ctx.service('pathfinding');
const milestones = (ctx: Ctx): MilestoneService => ctx.service('milestones');
const apart = (a: Offset, b: Offset): number =>
  hexDistance(offsetToAxial(a.col, a.row), offsetToAxial(b.col, b.row));
const total = (goods: readonly Goods[]): number => goods.reduce((n, g) => n + g.amount, 0);

function tell(s: RaidersState, news: Omit<RaidNews, 'seq' | 'day'>): void {
  s.news.push({ seq: ++s.seq, day: s.day, ...news });
  if (s.news.length > NEWS_KEPT) s.news.shift();
}

function addGoods(to: Batch[], good: string, amount: number, day?: number): void {
  if (amount <= 0) return;
  const same = to.find((g) => g.good === good && g.day === day);
  if (same) same.amount += amount;
  else to.push({ good, amount, ...(day === undefined ? {} : { day }) });
}

/** Goods whatever their age, each good once. */
function plain(goods: readonly Batch[]): Goods[] {
  const out: Goods[] = [];
  for (const { good, amount } of goods) addGoods(out, good, amount);
  return out;
}

/** What is left of some goods once others were taken from them, the first ones of each good first. */
function without(goods: readonly Batch[], taken: readonly Goods[]): Batch[] {
  const gone = taken.map((g) => ({ ...g }));
  return goods
    .map((g) => {
      const t = gone.find((x) => x.good === g.good);
      const n = Math.min(g.amount, t?.amount ?? 0);
      if (t) t.amount -= n;
      return { ...g, amount: g.amount - n };
    })
    .filter((g) => g.amount > 0);
}

// --- The camp ----------------------------------------------------------------

/** The land to keep away from: the player's borders, or the depots' areas in a game without any. */
function held(ctx: Ctx): { col: number; row: number; radius: number }[] {
  const claims = land(ctx).claims();
  return claims.length > 0 ? claims : ctx.service('stores').areas();
}

function wayFrom(s: RaidersState, ctx: Ctx, tile: number, to: Offset): Int32Array | null {
  const profile = pf(ctx).profile(ctx.config.profile);
  return pf(ctx).route(profile, tile % s.width, Math.floor(tile / s.width), to.col, to.row);
}

/** Level open ground, on the map, where a camp could stand. */
function campGround(ctx: Ctx, at: Offset, ground: ReadonlySet<number>): boolean {
  const { layers } = ctx.service('world');
  const terrain: DenseLayerReader = layers.denseLayer('terrain');
  const height: DenseLayerReader = layers.denseLayer('height');
  const footprint: DenseLayerReader = layers.denseLayer(FOOTPRINT_LAYER);
  const fits = (t: Offset) =>
    layers.inBounds(t.col, t.row) &&
    ground.has(terrain.get(t.col, t.row)) &&
    footprint.get(t.col, t.row) === 0 &&
    ctx.service('land').ownerAt(t.col, t.row) === 0 &&
    Math.abs(height.get(t.col, t.row) - height.get(at.col, at.row)) <= ctx.config.campSlope;
  if (!fits(at)) return false;
  for (let dir = 0; dir < 6; dir++) if (!fits(neighbor(at.col, at.row, dir))) return false;
  return true;
}

/** Look for a place for a day, and settle there if one is found. */
function settle(s: RaidersState, ctx: Ctx): void {
  const areas = held(ctx);
  // Nobody to rob yet.
  if (areas.length === 0) return;
  const { campMax, maxWalk } = ctx.config;
  const world = ctx.service('world');
  const min = s.searched >= PATIENT_DAYS ? Math.floor(ctx.config.campMin / 2) : ctx.config.campMin;
  s.searched++;
  const ground = new Set(ctx.config.ground.map((name) => world.terrainId(name)));
  let ways = 0;
  for (let k = 0; k < PLACES_PER_DAY && ways < WAYS_PER_DAY; k++) {
    const from = areas[ctx.rng.nextInt(areas.length)]!;
    const reach = from.radius + campMax;
    const at = {
      col: from.col + ctx.rng.nextRange(-reach, reach),
      row: from.row + ctx.rng.nextRange(-reach, reach),
    };
    const far = areas.reduce((n, a) => Math.min(n, apart(at, a) - a.radius), Infinity);
    if (far < min || far > campMax || !campGround(ctx, at, ground)) continue;
    ways++;
    const way = wayFrom(s, ctx, at.row * s.width + at.col, doorOf(ctx, areas[0]!));
    if (!way || way.length > maxWalk) continue;
    s.camp = { ...at, goods: [], routed: 0, burning: 0 };
    delete s.burnt;
    s.searched = 0;
    s.paid = 0;
    s.next = s.day + ctx.config.intervalDays;
    world.clearTree(at.col, at.row);
    for (let dir = 0; dir < 6; dir++) {
      const t = neighbor(at.col, at.row, dir);
      world.clearTree(t.col, t.row);
    }
    tell(s, { kind: 'settled', ...at });
    return;
  }
}

// --- Raids ---------------------------------------------------------------------

/** Where to stand to get at a building: its door, or its tile if it has none. */
const doorOf = (ctx: Ctx, at: Offset): Offset => ctx.service('world').doorOf(at.col, at.row) ?? at;

const tileAt = (s: RaidersState, tile: number): Offset => ({
  col: tile % s.width,
  row: Math.floor(tile / s.width),
});

/** Units a band can carry in all. */
const roomOf = (ctx: Ctx, band: Band): number =>
  band.hits.length * (band.bold ? ctx.config.carry : ctx.config.shyCarry);

/** Units of a store's food a band takes at most: a town too small for soldiers keeps most of what it has. */
function foodToTake(ctx: Ctx, band: Band, held: readonly Goods[]): number {
  const { food, foodPercent } = ctx.config;
  return Math.floor(
    (total(held.filter((g) => food.includes(g.good))) * (band.bold ? 100 : foodPercent)) / 100,
  );
}

/**
 * The stores worth a visit, best first: as much of what they want as the band
 * can carry, for the fewest soldiers nearby; then the most of it. When no
 * store holds any of it, whatever there is to take.
 */
function targets(ctx: Ctx, band: Band): Storeroom[] {
  const room = roomOf(ctx, band);
  const all = stores(ctx).storerooms();
  const { loot, food } = ctx.config;
  const wanted = (r: Storeroom) =>
    foodToTake(ctx, band, r.held) +
    total(r.held.filter((g) => loot.includes(g.good) && !food.includes(g.good)));
  const anything = !all.some((r) => wanted(r) > 0);
  return all
    .map((r) => {
      const has = anything ? total(r.held) : wanted(r);
      return { r, has, takes: Math.min(room, has), risk: 1 + soldiers(ctx).guards(r.col, r.row) };
    })
    .filter((x) => x.has > 0)
    .sort((a, b) => b.takes * a.risk - a.takes * b.risk || b.has - a.has || a.r.site - b.r.site)
    .map((x) => x.r);
}

function aim(band: Band, at: Storeroom): void {
  band.site = at.site;
  band.col = at.col;
  band.row = at.row;
}

/** Send a band along a way. */
function follow(band: Band, path: Int32Array): void {
  band.path = path;
  band.step = 0;
  band.progress = 0;
}

/** Set the band on its way to the store it is after, or the next best it can get to. False if there is none. */
function setOut(s: RaidersState, ctx: Ctx, band: Band): boolean {
  const all = targets(ctx, band);
  const first = all.find((r) => r.site === band.site);
  const tries = first ? [first, ...all.filter((r) => r !== first)] : all;
  for (const at of tries.slice(0, WAYS_PER_DAY)) {
    const way = wayFrom(s, ctx, band.tile, doorOf(ctx, at));
    if (!way) continue;
    aim(band, at);
    follow(band, way);
    return true;
  }
  return false;
}

/** Years since the one the raiders came in. */
const yearsOfRaids = (ctx: Ctx): number =>
  Math.max(0, ctx.service('time').date().year + 1 - ctx.config.startYear);

/** Whether raiders no longer go easy on the town: it has grown, or they have been around long enough. */
function isBold(ctx: Ctx): boolean {
  const { boldAfter, boldYears } = ctx.config;
  if (boldAfter === '' || milestones(ctx).reached(boldAfter)) return true;
  return boldYears > 0 && yearsOfRaids(ctx) >= boldYears;
}

/** What the town is worth to raiders today. Soldiers and their buildings count nothing. */
function worth(ctx: Ctx): number {
  const { wealthOfGoods, wealthOfWorkplace, wealthOfBetterHome } = ctx.config;
  let sum = wealthOfWorkplace * workplaces(ctx).standing().length;
  for (const { held } of stores(ctx).storerooms())
    for (const { good, amount } of held)
      sum += (wealthOfGoods.find((g) => g.good === good)?.value ?? 0) * amount;
  const [, ...better] = ctx.service('homes').housesByLevel();
  for (const n of better) sum += wealthOfBetterHome * n;
  return sum;
}

/** Raiders in a band when nobody they lost is missing: the most that ever come. */
function strengthOf(s: RaidersState, ctx: Ctx): number {
  const { firstBand, maxBand, yearlyGrowth, growth, maxGrowth, wealthPerRaider } = ctx.config;
  let base = firstBand;
  if (isBold(ctx)) {
    const years = yearsOfRaids(ctx);
    const days = Math.max(1, s.wealth.length);
    const sum = s.wealth.reduce((n, w) => n + w, 0) * (years + 1);
    base = Math.max(firstBand + yearlyGrowth * years, Math.round(sum / (days * wealthPerRaider)));
  }
  return Math.min(maxBand, base + Math.min(maxGrowth, growth * s.paid));
}

/** Raiders at the camp now, or in the next band: those who died and were not replaced yet are missing. */
function readyFor(s: RaidersState, ctx: Ctx): number {
  const full = strengthOf(s, ctx);
  const short = s.camp?.short;
  return short ? Math.min(full, Math.max(ctx.config.leastBand, short.people - ctx.config.guards)) : full;
}

/** Some of a party are about to fall. Counted before they are gone from it. */
function mourn(s: RaidersState, ctx: Ctx, party: Party, dead: number): void {
  const { camp, band } = s;
  // The camp burned behind them: a new one has its own people.
  if (!camp || dead === 0) return;
  const { guards, recruitDays } = ctx.config;
  camp.short ??= { people: (band ?? party).hits.length + guards, joins: s.day + recruitDays };
  camp.short.people = Math.max(0, camp.short.people - dead);
}

/** Dawn: a new raider joins a camp that lost some, until it is full. */
function recruit(s: RaidersState, ctx: Ctx): void {
  const { camp } = s;
  if (!camp?.short) return;
  if (s.day >= camp.short.joins) {
    camp.short.people++;
    camp.short.joins = s.day + ctx.config.recruitDays;
  }
  if (camp.short.people >= strengthOf(s, ctx) + ctx.config.guards) delete camp.short;
}

/** Dawn: look at what the town is worth. */
function sizeUp(s: RaidersState, ctx: Ctx): void {
  s.wealth.push(worth(ctx));
  while (s.wealth.length > ctx.config.wealthDays) s.wealth.shift();
}

function gather(s: RaidersState, ctx: Ctx): void {
  const { camp } = s;
  if (!camp) return;
  const { intervalDays, gatherDays } = ctx.config;
  s.next = s.day + intervalDays;
  const size = readyFor(s, ctx);
  const band: Band = {
    state: BandState.Gathering,
    start: size,
    hits: new Array<number>(size).fill(0),
    bold: isBold(ctx) ? 1 : 0,
    site: -1,
    col: camp.col,
    row: camp.row,
    leaves: s.day + gatherDays,
    left: 0,
    loot: [],
    tile: camp.row * s.width + camp.col,
    path: new Int32Array(0),
    step: 0,
    progress: 0,
  };
  camp.routed = 0;
  // The way is found now, so the player hears of a store they can really get to.
  if (setOut(s, ctx, band)) s.band = band;
}

function goHome(s: RaidersState, ctx: Ctx, band: Band, state = BandState.Back): void {
  band.state = state;
  // Burned meanwhile: they go and look all the same.
  const camp = s.camp ?? s.burnt!;
  // Nothing lies between them and a camp they came from but what was built since: then straight in, slowly.
  follow(band, wayFrom(s, ctx, band.tile, camp) ?? Int32Array.of(camp.row * s.width + camp.col));
}

/** One tick's walking. True once they are at the end of their way. */
function march(s: RaidersState, ctx: Ctx, band: Band): boolean {
  const profile = pf(ctx).profile(ctx.config.profile);
  const costTo = (next: number) =>
    pf(ctx).stepCost(
      profile,
      band.tile % s.width,
      Math.floor(band.tile / s.width),
      next % s.width,
      Math.floor(next / s.width),
    );
  band.progress += ctx.config.speed;
  while (band.step < band.path.length) {
    let next = band.path[band.step]!;
    let cost = costTo(next);
    if (cost === 0) {
      // Something was built in their way: round it, or over it if there is no way round.
      const end = band.path[band.path.length - 1]!;
      const way = wayFrom(s, ctx, band.tile, { col: end % s.width, row: Math.floor(end / s.width) });
      if (way && way.length > 0) {
        band.path = way;
        band.step = 0;
        next = way[0]!;
        cost = costTo(next);
      }
      if (cost === 0) cost = 1000;
    }
    if (band.progress < cost) return false;
    band.progress -= cost;
    band.tile = next;
    band.step++;
  }
  band.progress = 0;
  return true;
}

/** Fill their hands: what they came for first, then the biggest heaps of anything. */
function rob(ctx: Ctx, band: Band): void {
  const store = stores(ctx)
    .storerooms()
    .find((r) => r.site === band.site);
  if (!store) return;
  const { loot, food } = ctx.config;
  const rank = (good: string) => (loot.includes(good) ? loot.indexOf(good) : loot.length);
  const heaps = [...store.held].sort((a, b) => {
    const by = rank(a.good) - rank(b.good);
    return by || (rank(a.good) === loot.length ? b.amount - a.amount : 0) || (a.good < b.good ? -1 : 1);
  });
  let room = roomOf(ctx, band) - total(band.loot);
  let meals = foodToTake(ctx, band, store.held);
  for (const { good, amount } of heaps) {
    if (room <= 0) break;
    const batches = stores(ctx).rob(
      store.site,
      good,
      Math.min(room, amount, food.includes(good) ? meals : amount),
    );
    for (const b of batches) addGoods(band.loot, good, b.amount, b.day);
    const took = total(batches);
    room -= took;
    if (food.includes(good)) meals -= took;
  }
}

/** The guard towers and workplaces nearest to the depot come down, on the people in them. */
function wreck(s: RaidersState, ctx: Ctx, band: Band): void {
  const { wreckPer, wreckRadius } = ctx.config;
  const count = band.bold ? Math.floor(band.hits.length / wreckPer) : 0;
  if (count === 0) return;
  const near = [
    ...land(ctx)
      .towers()
      .map((t) => ({ ...t, type: 'guard-tower' })),
    ...workplaces(ctx).standing(),
  ]
    .map((b) => ({ b, far: apart(b, band) }))
    .filter((x) => x.far <= wreckRadius)
    .sort((x, y) => x.far - y.far || x.b.row - y.b.row || x.b.col - y.b.col)
    .slice(0, count);
  for (const { b } of near) {
    const { col, row, type } = b;
    const killed = ctx.service('victims').kill(col, row);
    ctx.emit('raiders/wrecked', { col, row });
    tell(s, { kind: 'wrecked', col, row, building: type, ...(killed > 0 ? { killed } : {}) });
  }
}

function atDepot(s: RaidersState, ctx: Ctx, band: Band): void {
  rob(ctx, band);
  const at = { col: band.col, row: band.row };
  if (band.loot.length > 0) tell(s, { kind: 'robbed', ...at, goods: plain(band.loot) });
  else tell(s, { kind: 'nothing', ...at });
  wreck(s, ctx, band);
  goHome(s, ctx, band);
}

/** They are back: the goods go on the heap, and word gets round if it paid. */
function comeHome(s: RaidersState, ctx: Ctx, band: Band): void {
  s.band = null;
  // Nothing left to come home to: they scatter.
  if (!s.camp) return;
  s.camp.routed = 0;
  delete s.camp.home;
  for (const { good, amount } of band.loot) addGoods(s.camp.goods, good, amount);
  if (band.loot.length > 0 && band.bold) s.paid++;
}

// --- Fights --------------------------------------------------------------------

type Fight = NonNullable<Party['fight']>;

/** A soldier takes a blow. True if they fall: what they had counts for the fight. */
function strike(ctx: Ctx, f: Fight, id: number): boolean {
  const worn = soldiers(ctx).hit(id);
  if (!worn) return false;
  f.fallen++;
  for (const good of worn) addGoods((f.worn ??= []), good, 1);
  return true;
}

/** What those who fell in a fight leave to the winner. */
function leavings(to: Batch[], f: Fight | undefined): void {
  if (!f) return;
  addGoods(to, 'weapons', f.fallen);
  for (const { good, amount } of f.worn ?? []) addGoods(to, good, amount);
}

/**
 * A tick of whatever fight there is between a party on a tile and the soldiers
 * beside it. 'on' while it lasts, 'beaten' once they are.
 */
function fight(s: RaidersState, ctx: Ctx, party: Party, at: Offset): 'none' | 'on' | 'beaten' {
  const foes = soldiers(ctx).fighters(at.col, at.row);
  if (foes.length === 0) {
    // The last of the soldiers fell or ran.
    if (party.fight && party.fight.fallen > 0)
      tell(s, {
        kind: 'won',
        ...at,
        raiders: party.fight.start - party.hits.length,
        soldiers: party.fight.fallen,
        ...(party.fight.worn ? { worn: party.fight.worn } : {}),
      });
    delete party.fight;
    return 'none';
  }
  const { blowTicks, strength, wounds, fleePercent } = ctx.config;
  const f = (party.fight ??= { left: blowTicks, start: party.hits.length, fallen: 0 });
  if (--f.left > 0) return 'on';
  f.left = blowTicks;
  const hit = blows(
    foes.map((x) => x.strength),
    party.hits.length,
    strength,
    (n) => ctx.rng.nextInt(n),
  );
  const alive = party.hits.map((h, i) => h + hit.raiders[i]!).filter((h) => h < wounds);
  mourn(s, ctx, party, party.hits.length - alive.length);
  party.hits = alive;
  const standing: number[] = [];
  foes.forEach((x, i) => {
    let dead = false;
    for (let k = 0; k < hit.soldiers[i]! && !dead; k++) dead = strike(ctx, f, x.id);
    if (!dead) standing.push(x.id);
  });
  const down = f.start - party.hits.length;
  if (party.hits.length > 0 && (standing.length === 0 || down * 100 < f.start * fleePercent)) return 'on';
  return 'beaten';
}

/** Soldiers beside a tile fill their hands: with what they need most first, not in the order it was stolen. */
function pickUp(ctx: Ctx, at: Offset, goods: readonly Batch[]): { taken: Goods[]; left: Batch[] } {
  const order = [...ctx.config.pickUp, ...ctx.config.food];
  const rank = (g: Batch) => (order.includes(g.good) ? order.indexOf(g.good) : order.length);
  const sorted = [...goods].sort((a, b) => rank(a) - rank(b));
  const ids = soldiers(ctx)
    .fighters(at.col, at.row)
    .map((x) => x.id);
  const taken = soldiers(ctx).take(ids, plain(sorted));
  return { taken, left: without(sorted, taken) };
}

/**
 * They lost: what they carried and what the fallen had are the soldiers'.
 * On the road they drop what the soldiers have no hands for; at the camp it
 * goes on the heap there.
 */
function beaten(s: RaidersState, ctx: Ctx, party: Party, at: Offset, loot: Batch[], heap?: Goods[]): void {
  const f = party.fight!;
  const spoils = loot.map((g) => ({ ...g }));
  leavings(spoils, f);
  const { taken, left } = pickUp(ctx, at, spoils);
  const news: Omit<RaidNews, 'seq' | 'day'> = {
    kind: 'beaten',
    ...at,
    goods: taken,
    raiders: f.start - party.hits.length,
    soldiers: f.fallen,
  };
  if (heap) for (const { good, amount } of left) addGoods(heap, good, amount);
  else if (left.length > 0) {
    const days = ctx.config.dropDays;
    news.dropped = { goods: plain(left), reached: stores(ctx).leave(at.col, at.row, left, days), days };
  }
  tell(s, news);
  delete party.fight;
}

/** A band was beaten: the next is later, and what they gained by the raids before is gone. */
function setBack(s: RaidersState, ctx: Ctx): void {
  s.paid = 0;
  s.next += ctx.config.beatenDays;
}

/** Raiders out on the road: they stand and fight whoever stops them. True while they do. */
function fightOnRoad(s: RaidersState, ctx: Ctx, band: Band): boolean {
  const at = tileAt(s, band.tile);
  const before = band.fight;
  const how = fight(s, ctx, band, at);
  if (how === 'none') leavings(band.loot, before);
  if (how !== 'beaten') return how === 'on';
  beaten(s, ctx, band, at, band.loot);
  setBack(s, ctx);
  band.loot = [];
  if (band.hits.length === 0) s.band = null;
  else goHome(s, ctx, band, BandState.Fleeing);
  return true;
}

/** Whoever defends the camp: the band that gathers there, those who guard it while a band is out, or all of them. */
function defenders(s: RaidersState, ctx: Ctx): Party | null {
  const { band, camp } = s;
  if (band?.state === BandState.Gathering) return band;
  if (!camp || camp.routed) return null;
  return camp.home ?? { hits: new Array<number>(band ? ctx.config.guards : readyFor(s, ctx)).fill(0) };
}

/** Soldiers at the camp fight whoever is home, then burn it down. */
function siege(s: RaidersState, ctx: Ctx): void {
  const camp = s.camp!;
  const at = { col: camp.col, row: camp.row };
  const { band } = s;
  const gathering = band?.state === BandState.Gathering;
  // A band on the camp's doorstep does the fighting.
  if (band?.fight && !gathering && apart(at, tileAt(s, band.tile)) <= 1) return;
  const party = defenders(s, ctx);
  if (party && party.hits.length > 0) {
    const before = party.fight;
    const how = fight(s, ctx, party, at);
    if (how === 'on' && !gathering) camp.home = party;
    if (how === 'none') {
      leavings(camp.goods, before);
      delete camp.home;
    }
    if (how === 'beaten') {
      beaten(s, ctx, party, at, [], camp.goods);
      // Beating a few guards doesn't set the band back: burning the camp does.
      if (gathering || !band) setBack(s, ctx);
      delete camp.home;
      if (gathering) s.band = null;
      camp.routed = 1;
    }
    camp.burning = 0;
    return;
  }
  if (soldiers(ctx).fighters(at.col, at.row).length === 0) {
    camp.burning = 0;
    return;
  }
  if (++camp.burning < ctx.config.burnTicks) return;
  const { taken, left } = pickUp(ctx, at, camp.goods);
  tell(s, { kind: 'burned', ...at, goods: taken, ...(left.length > 0 ? { lost: left } : {}) });
  s.camp = null;
  s.burnt = at;
  s.paid = 0;
  s.next = s.day + ctx.config.quietDays;
}

/** Tell the soldiers where the raiders are. Those who run are let go. */
function show(s: RaidersState, ctx: Ctx): void {
  const { band, camp } = s;
  const home = camp && defenders(s, ctx)?.hits.length ? camp.row * s.width + camp.col : -1;
  if (band && band.state !== BandState.Gathering)
    soldiers(ctx).enemyAt(
      band.state === BandState.Fleeing ? -1 : band.tile,
      true,
      home,
      band.fight || band.step >= band.path.length
        ? undefined
        : { path: band.path, step: band.step, speed: ctx.config.speed },
    );
  else soldiers(ctx).enemyAt(home, false, home);
}

/** A soldier walks away from raiders beside them: one of those lands a last blow, at the usual odds, and takes none. */
function lastBlow(s: RaidersState, ctx: Ctx, left: { id: number; strength: number } & Offset): void {
  const { band, camp } = s;
  const onRoad = band && band.state !== BandState.Gathering && band.state !== BandState.Fleeing;
  let party: Party | null = null;
  if (onRoad && apart(tileAt(s, band.tile), left) <= 1) party = band;
  else if (camp && apart(camp, left) <= 1) party = defenders(s, ctx);
  if (!party || party.hits.length === 0) return;
  const { blowTicks, strength } = ctx.config;
  if (ctx.rng.nextInt(left.strength + strength) < left.strength) return;
  // If they fall it counts for the fight, so what they had is the winner's.
  const f = party.fight ?? { left: blowTicks, start: party.hits.length, fallen: 0 };
  if (!strike(ctx, f, left.id)) return;
  party.fight = f;
  if (camp && party !== band) camp.home = party;
}

function dawn(s: RaidersState, ctx: Ctx): void {
  const { startYear, warnSeason } = ctx.config;
  if (startYear < 1) return;
  sizeUp(s, ctx);
  recruit(s, ctx);
  if (!s.camp) {
    const { year, seasonName } = ctx.service('time').date();
    const now = year + 1;
    if (s.warned === 0 && (now >= startYear || (now === startYear - 1 && seasonName === warnSeason))) {
      const [home] = held(ctx);
      if (!home) return;
      s.warned = 1;
      tell(s, { kind: 'warned', col: home.col, row: home.row });
    }
    if (now >= startYear && s.day >= s.next) settle(s, ctx);
    return;
  }
  const { band } = s;
  if (!band) {
    if (s.day >= s.next) gather(s, ctx);
  } else if (band.state === BandState.Gathering && s.day >= band.leaves) {
    if (setOut(s, ctx, band)) band.state = BandState.Out;
    else s.band = null;
  }
}

/** Walking time along the way ahead, in ticks. */
function ticksAhead(s: RaidersState, ctx: Ctx, band: Band): number {
  const profile = pf(ctx).profile(ctx.config.profile);
  let cost = -band.progress;
  let at = band.tile;
  for (let k = band.step; k < band.path.length; k++) {
    const next = band.path[k]!;
    cost +=
      pf(ctx).stepCost(
        profile,
        at % s.width,
        Math.floor(at / s.width),
        next % s.width,
        Math.floor(next / s.width),
      ) || 1000;
    at = next;
  }
  return Math.max(0, Math.ceil(cost / ctx.config.speed));
}

function snapshotOf(s: RaidersState, ctx: Ctx): RaidersSnapshot {
  const { band, camp } = s;
  const out: RaidersSnapshot = {
    startYear: ctx.config.startYear,
    warned: s.warned === 1,
    news: s.news.map((n) => ({ ...n })),
    strength: ctx.config.strength,
    wounds: ctx.config.wounds,
    fleePercent: ctx.config.fleePercent,
    ...(s.burnt ? { burnt: { ...s.burnt } } : {}),
  };
  if (camp) {
    const party = defenders(s, ctx);
    out.camp = {
      col: camp.col,
      row: camp.row,
      goods: camp.goods.map((g) => ({ ...g })),
      raiders: party?.hits.length ?? 0,
      hits: party ? [...party.hits] : [],
      fighting: party?.fight !== undefined,
      ...(camp.burning > 0 ? { burning: Math.floor((camp.burning * 100) / ctx.config.burnTicks) } : {}),
    };
    if (!band) out.nextIn = Math.max(0, s.next - s.day);
  }
  if (band) {
    const { ticksPerDay, tickOfDay } = dayOf(ctx);
    const waits =
      band.state === BandState.Gathering ? Math.max(0, (band.leaves - s.day) * ticksPerDay - tickOfDay) : 0;
    const coming = band.state === BandState.Gathering || band.state === BandState.Out;
    out.band = {
      state: STATE_NAMES[band.state]!,
      raiders: band.hits.length,
      hits: [...band.hits],
      fighting: band.fight !== undefined,
      site: band.site,
      col: band.col,
      row: band.row,
      atCol: band.tile % s.width,
      atRow: Math.floor(band.tile / s.width),
      ticksLeft: coming ? waits + ticksAhead(s, ctx, band) : 0,
      loot: plain(band.loot),
    };
  }
  return out;
}

function dayOf(ctx: Ctx): { ticksPerDay: number; tickOfDay: number } {
  const time = ctx.service('time');
  return { ticksPerDay: time.ticksPerDay, tickOfDay: time.date().tickOfDay };
}

function validate(cfg: RaidersConfig): void {
  const numbers: Partial<Record<keyof RaidersConfig, number>> = {
    startYear: 0,
    campMin: 1,
    campMax: cfg.campMin,
    campRadius: 0,
    campSlope: 0,
    maxWalk: 1,
    intervalDays: 1,
    gatherDays: 1,
    firstBand: 1,
    maxBand: cfg.firstBand,
    guards: 0,
    recruitDays: 1,
    leastBand: 1,
    growth: 0,
    yearlyGrowth: 0,
    wealthPerRaider: 1,
    wealthOfWorkplace: 0,
    wealthOfBetterHome: 0,
    wealthDays: 1,
    boldYears: 0,
    carry: 1,
    shyCarry: 1,
    foodPercent: 0,
    dropDays: 1,
    robTicks: 1,
    strength: 1,
    wounds: 1,
    blowTicks: 1,
    fleePercent: 1,
    beatenDays: 0,
    burnTicks: 1,
    quietDays: 1,
    wreckPer: 1,
    wreckRadius: 0,
    speed: 1,
  };
  for (const [key, min] of Object.entries(numbers)) {
    const v = cfg[key as keyof RaidersConfig];
    if (!isInt(v) || v < min) throw new Error(`raiders: ${key} must be a whole number of ${min} or more`);
  }
  for (const { good, value } of cfg.wealthOfGoods)
    if (!isInt(value) || value < 0)
      throw new Error(`raiders: the value of ${good} must be a whole number of 0 or more`);
}

/**
 * Wild raiders. In the year the game is set to they camp on nobody's land some
 * way from the border. Every so often a band gathers there, in plain sight and
 * with its target known, walks to the depot with the most to carry off for the
 * fewest soldiers nearby, and brings what it takes back to the camp. A raid
 * that paid makes the next band bigger, and a big one also wrecks buildings.
 * Bands grow with the town's wealth and the years. Those killed are missing until new
 * ones have joined the camp, so a fight that was lost can still make the next band smaller.
 * Soldiers beside them make them stand and fight: beaten, they drop all they
 * carry and run, and the next band is later. Soldiers who beat those at the camp (a few
 * guards, while a band is out) burn it down, which buys a long quiet.
 */
export const raidersModule = defineModule<RaidersState, RaidersConfig>({
  id: 'raiders',
  needs: [
    'time',
    'world',
    'pathfinding',
    'stores',
    'storerooms',
    'land',
    'workplaces',
    'milestones',
    'soldiers',
    'homes',
    'victims',
  ],
  defaults: RAIDERS_DEFAULTS,

  init(ctx) {
    validate(ctx.config);
    const world = ctx.service('world');
    const s: RaidersState = {
      width: world.layers.widthTiles,
      day: 0,
      warned: 0,
      camp: null,
      searched: 0,
      paid: 0,
      wealth: [],
      next: 0,
      band: null,
      news: [],
      seq: 0,
    };
    world.addBuildVeto({
      id: 'raiders/camp',
      priority: 95,
      anyone: true,
      check: (col, row) =>
        s.camp && apart(s.camp, { col, row }) <= ctx.config.campRadius ? 'raider-camp' : null,
    });
    return s;
  },

  tick(s, ctx) {
    show(s, ctx);
    if (s.camp) siege(s, ctx);
    const { band } = s;
    if (!band || band.state === BandState.Gathering) return;
    if (band.state !== BandState.Fleeing && fightOnRoad(s, ctx, band)) return;
    if (band.state === BandState.Robbing) {
      if (--band.left <= 0) atDepot(s, ctx, band);
    } else if (march(s, ctx, band)) {
      if (band.state === BandState.Back || band.state === BandState.Fleeing) comeHome(s, ctx, band);
      else {
        band.state = BandState.Robbing;
        band.left = ctx.config.robTicks;
      }
    }
  },

  commands: {
    /** Dev only (the console's `raid`): settle now if there is no camp, else a band gathers now. */
    'raiders/come'(s, _data, ctx) {
      if (!s.camp) settle(s, ctx);
      else if (!s.band) gather(s, ctx);
    },
  },

  on: {
    'time/dayStarted'(s, { day }, ctx) {
      s.day = day;
      dawn(s, ctx);
    },
    'soldiers/left': (s, left, ctx) => lastBlow(s, ctx, left),
  },

  console: {
    raid: {
      help: 'Testing: raiders look for a place to camp now, or gather a band if they have one',
      command: 'raiders/come',
      parse: (args) => (maxArgs(args, 0), undefined),
    },
  },

  queries: {
    raiders: {
      help: 'The raiders: their camp and what lies there, the band on its way, the latest raids',
      stat: true,
      run: (s, args, ctx) => (maxArgs(args, 0), snapshotOf(s, ctx)),
    },
  },

  upgrade(s, ctx) {
    if (s.size === undefined) return;
    const { firstBand, growth } = ctx.config;
    s.paid = growth > 0 ? Math.floor(Math.max(0, s.size - firstBand) / growth) : 0;
    s.wealth = [];
    delete s.size;
  },

  // Games they never came to hash as they did before there were any.
  untouched: (s) => s.seq === 0 && s.searched === 0,

  hash(s: RaidersState, h: Hasher) {
    const goods = (list: readonly Batch[]) => {
      h.u32(list.length);
      for (const g of list) {
        h.string(g.good).i32(g.amount);
        if (g.day !== undefined) h.i32(g.day);
      }
    };
    for (const v of [s.day, s.warned, s.searched, s.size ?? s.paid, s.next, s.seq]) h.i32(v);
    if (s.size === undefined) {
      h.u32(s.wealth.length);
      for (const w of s.wealth) h.i32(w);
    }
    const party = (p: Party) => {
      h.u32(p.hits.length);
      for (const v of p.hits) h.i32(v);
      const f = p.fight;
      h.u32(f ? 1 : 0);
      if (f) h.i32(f.left).i32(f.start).i32(f.fallen);
      if (f?.worn) {
        h.string('worn');
        goods(f.worn);
      }
    };
    h.u32(s.camp ? 1 : 0);
    if (s.camp) {
      const { col, row, routed, burning, home, short } = s.camp;
      h.i32(col).i32(row).i32(routed).i32(burning);
      goods(s.camp.goods);
      h.u32(home ? 1 : 0);
      if (home) party(home);
      // Left out while full, so games without a dead raider hash as they did before.
      if (short) h.string('short').i32(short.people).i32(short.joins);
    }
    h.i32(s.burnt?.col ?? -1).i32(s.burnt?.row ?? -1);
    const { band } = s;
    h.u32(band ? 1 : 0);
    if (!band) return;
    for (const v of [
      band.state,
      band.start,
      band.bold,
      band.site,
      band.col,
      band.row,
      band.leaves,
      band.left,
      band.tile,
      band.step,
      band.progress,
    ])
      h.i32(v);
    h.bytes(band.path);
    goods(band.loot);
    party(band);
  },

  snapshot: snapshotOf,
});
