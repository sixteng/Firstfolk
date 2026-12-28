import {
  defineModule,
  intArg,
  isInt,
  isObj,
  maxArgs,
  placeArgs,
  rotationOf,
  wordArg,
  type ModuleContext,
} from '@game/sim';
import type { HomesService } from '@game/eras';
import type { PeopleService } from '@game/outcome';
import type { VictimsService } from '@game/raiders';
import type { NetworkService, WorkforceService } from '@game/production';
import type {} from '@game/seasons';
import type {} from '@game/time';
import { hexDistance, offsetToAxial } from '@game/world';
import {
  checkHomeNeeds,
  fallForecast,
  fallOrder,
  needsOn,
  NO_HOME_NEEDS,
  limitsNow,
  townBeds,
  useOf,
  type HomeNeedsConfig,
  type HomeNeedsState,
  type TownBeds,
} from './homeNeeds';

/** One level of the single house type. Houses start at level 0 and upgrade in place. */
export interface HouseLevel {
  /** Settlers the house holds. */
  capacity: number;
  /**
   * Heat the house burns per winter day while anyone lives in it, in hundredths
   * of a firewood (see `fuels`: other fuels last longer per unit).
   */
  firewoodPerDay: number;
  /** Goods needed to reach this level from the one below. Ignored for level 0. */
  upgradeCost: { good: string; amount: number }[];
}

/** Something homes burn in winter. */
export interface Fuel {
  good: string;
  /** Heat in one unit, in hundredths of a firewood: 100 = burns as long as one firewood. */
  heat: number;
}

/** After `days` cold days in a row, work slows by up to `percent`. */
export interface PenaltyStep {
  days: number;
  percent: number;
}

/** Meals in the depots, and what hunger does. */
export interface FoodConfig {
  /**
   * Feature switch: porters, people without a job and everyone else whose
   * workplace doesn't feed them eat from their network's depots, at dawn. The
   * HQ's own builders eat there too.
   */
  depotMeals: boolean;
  /** What they eat, first choice first. Counted together as the town's food. */
  goods: string[];
  /** Days one unit of food feeds one settler. Keep it at `production.mealTicks`. */
  mealDays: number;
  /** Newcomers come only while the town's depots hold this many days of food for everyone. 0 = always. */
  reserveDays: number;
  /**
   * After `days` hungry days in a row, work slows by `percent`; 100 = it
   * stops. Sorted by days. For workplaces by their own hunger, for building
   * sites and caravans by that of their network's depots.
   */
  hungerSteps: PenaltyStep[];
}

/** What people elsewhere think of the town: it scales how many newcomers come. */
export interface ReputationConfig {
  /**
   * Reputation points (of 100) lost when the whole town leaves hungry or
   * cold: each settler who does costs this over the number living there. 0 = off.
   */
  lossPoints: number;
  /** Towns smaller than this count as this big. */
  minTown: number;
  /** Days until a loss is forgotten. It fades evenly; losses add up. */
  healDays: number;
}

/** Tuning numbers. Layered like every module config: defaults, base game, difficulty, settings, mods. */
export interface PopulationConfig {
  levels: HouseLevel[];
  /**
   * What founding sets up: the HQ's quarters and the first settlers. The
   * network founds the HQ and says so ('settlement/founded'); without one,
   * 'population/found' puts down quarters of their own.
   */
  start: { settlers: number; quarters: number; clothed: boolean };
  /** New arrivals bring basic clothes. */
  arrivalsClothed: boolean;
  /**
   * Growth per player per day, in thousandths of a settler: a flat part plus a
   * part per settler the player has, times the growth weight (see
   * `growthFedFullPercent`). Newcomers go to the network with the most free
   * homes and no shortage (no cold home, no hungry workplace); failing that,
   * to the roomiest one without a cold home; with none, nobody comes. They
   * arrive at the HQ and walk on from there.
   */
  growthFlatPermille: number;
  growthPerSettlerPermille: number;
  /**
   * Growth weight from food. The share of the player's settlers who are fed
   * (everyone except the workers of workplaces waiting for food) maps linearly
   * onto the weight: at `growthFedFullPercent` or more fed, full growth; at
   * `growthFedZeroPercent` or less, none.
   */
  growthFedFullPercent: number;
  growthFedZeroPercent: number;
  /**
   * Settlers leave over cold homes in winter and workplaces without food.
   * After `leaveGraceDays` shortage days in a row, `leavePercent` of those
   * affected leave each day (at least `leaveMinPerDay`). Those with a cold home
   * go at `coldLeavePercent` instead, unless it is negative. They move to another
   * of the player's networks with room and no shortage first; porters go last.
   */
  leaving: boolean;
  leaveGraceDays: number;
  leavePercent: number;
  coldLeavePercent: number;
  leaveMinPerDay: number;
  food: FoodConfig;
  reputation: ReputationConfig;
  /** Commutes up to this many tiles cost nothing. */
  commuteFreeTiles: number;
  /** Efficiency lost per tile beyond that, in percent. */
  commuteLossPerTile: number;
  /** Most a commute can cost, in percent. Also the cost when no house is in the network. */
  commuteMaxLoss: number;
  /** The season in which homes burn fuel and the cold slows work. */
  winterSeason: string;
  /**
   * What homes burn, best liked first. A house asks for the first one its
   * network has in stock (and has not blocked for homes), else the first one
   * not blocked; it burns what it holds in this order.
   */
  fuels: Fuel[];
  /** Fuel a house keeps in stock, counted in firewood. */
  firewoodBuffer: number;
  clothingGood: string;
  /** Clothing a house asks for at a time while its network has unclothed settlers. */
  clothingBuffer: number;
  /** Average days a set of clothes lasts. */
  clothingWearDays: number;
  /** Firewood saved by a fully clothed network, in percent. */
  clothingFirewoodSaving: number;
  /** Winter slowdown for a fully unclothed network, in percent. */
  coldSlowdownPercent: number;
  /** Firewood shortage penalty, step by step. Sorted by days. */
  penaltySteps: PenaltyStep[];
  /** Cold slowdown and shortage together never cost more than this, in percent. */
  maxPenaltyPercent: number;
  /** Extra penalty on top of the cap once the last step is reached, when sickness is on. */
  sicknessPercent: number;
  /** Feature switches. */
  winterNeeds: boolean;
  coldSlowdown: boolean;
  sickness: boolean;
  /** Ticks migrants need per tile between networks. */
  migrationTicksPerTile: number;
  /** How often requests and porters are refreshed, in ticks. */
  refreshTicks: number;
  /**
   * Porters a network keeps however many workplaces want hands: up to this
   * many per depot (never more than its bunks). Without them goods stop moving.
   */
  portersPerDepotMin: number;
  /**
   * The porter share of a network's settlers. Up to `porterMinPercent` of them
   * fill depot bunks before workplaces hire; past that, workplaces that want
   * hands come first; settlers nobody employs fill bunks up to `porterMaxPercent`.
   */
  porterMinPercent: number;
  porterMaxPercent: number;
  /**
   * A placed house is a construction site first ('construction/start', kind
   * "house"): it houses nobody until it is finished. The HQ is always finished.
   */
  constructHouses: boolean;
  /**
   * Builders who live at the HQ on top of its settlers: they never take
   * another job and never leave, and build on any of the player's sites. So
   * construction goes on even when every settler has work.
   */
  hqBuilders: number;
  /**
   * Per house level (index = level): a milestone ('unlocks/milestone', e.g.
   * "rank-hamlet") the upgrade to it waits for; "" or missing = none. The
   * eras mod sets these.
   */
  levelMilestones: string[];
  /** Rising needs: what better homes use up, and how far plain ones take a town. */
  homeNeeds: HomeNeedsConfig;
}

export const POPULATION_DEFAULTS: PopulationConfig = {
  levels: [
    { capacity: 6, firewoodPerDay: 150, upgradeCost: [] },
    {
      capacity: 10,
      firewoodPerDay: 170,
      upgradeCost: [
        { good: 'planks', amount: 2 },
        { good: 'stone', amount: 2 },
      ],
    },
    {
      capacity: 16,
      firewoodPerDay: 200,
      upgradeCost: [
        { good: 'planks', amount: 3 },
        { good: 'bricks', amount: 3 },
      ],
    },
  ],
  start: { settlers: 20, quarters: 20, clothed: true },
  arrivalsClothed: false,
  growthFlatPermille: 500,
  growthPerSettlerPermille: 10,
  growthFedFullPercent: 100,
  growthFedZeroPercent: 50,
  leaving: true,
  leaveGraceDays: 3,
  leavePercent: 5,
  coldLeavePercent: -1,
  leaveMinPerDay: 1,
  food: {
    depotMeals: false,
    goods: ['fish', 'bread', 'meat', 'preserved-food'],
    mealDays: 5,
    reserveDays: 0,
    hungerSteps: [],
  },
  reputation: { lossPoints: 0, minTown: 20, healDays: 32 },
  commuteFreeTiles: 6,
  commuteLossPerTile: 3,
  commuteMaxLoss: 30,
  winterSeason: 'winter',
  // Firewood first: coal and charcoal step in when it runs short. Charcoal
  // last, since it costs the most wood (3 logs make 2; 1 log makes 2 firewood).
  fuels: [
    { good: 'firewood', heat: 100 },
    { good: 'coal', heat: 300 },
    { good: 'charcoal', heat: 250 },
  ],
  firewoodBuffer: 4,
  clothingGood: 'cloth',
  clothingBuffer: 2,
  clothingWearDays: 48,
  clothingFirewoodSaving: 40,
  coldSlowdownPercent: 15,
  penaltySteps: [
    { days: 2, percent: 10 },
    { days: 4, percent: 25 },
    { days: 6, percent: 40 },
    { days: 8, percent: 50 },
  ],
  maxPenaltyPercent: 50,
  sicknessPercent: 20,
  winterNeeds: true,
  coldSlowdown: true,
  sickness: false,
  migrationTicksPerTile: 20,
  refreshTicks: 10,
  portersPerDepotMin: 2,
  porterMinPercent: 40,
  porterMaxPercent: 60,
  constructHouses: false,
  hqBuilders: 0,
  levelMilestones: [],
  homeNeeds: NO_HOME_NEEDS,
};

/** The pooled population of one depot network. Every field is game state. */
export interface NetworkPool {
  /** Settlers living in the network, working or not. Porters included, migrants on the road not. */
  pop: number;
  clothed: number;
  /** Claimed by workplaces. */
  employed: number;
  /** Living at depots. */
  porters: number;
  /** Migrants on their way here. They have a home reserved. */
  incoming: number;
  /** Clothed-settler-days towards the next set of worn-out clothes. */
  wearAcc: number;
  /** Winter days in a row with a cold home. */
  coldDays: number;
  /** Set each day. */
  capacity: number;
  occupiedHouses: number;
  shortHouses: number;
  /** Work slowdown from cold and shortages, in percent. */
  penalty: number;
  /** Depot meals: settler-days eaten towards the next unit of food. Absent until the first dawn with any. */
  mealAcc?: number;
  /** Of those who eat from the depots, how many went without at the last meal, and for how many dawns in a row. */
  unfed?: number;
  unfedDays?: number;
}

/** Settlers who left hungry or cold on one day, and the reputation they cost. */
export interface ReputationLoss {
  /** Days until it is forgotten; `reputation.healDays` on the day itself. */
  left: number;
  cold: number;
  hungry: number;
  /** Left because their home fell a level. Absent when none. */
  homes?: number;
  /** Killed at work by raiders. Absent when none. */
  killed?: number;
  /** Hundredths of a point, before any of it healed. */
  cost: number;
}

export interface SiteRecord {
  network: number;
  workers: number;
  /** Workers the site asked for at its last claim and did not get. */
  unmet: number;
  /** Of those, how many the next free settlers are kept for (see `claim`). Absent when none. */
  first?: number;
  /** The tick it began to wait for those. Absent when it doesn't, and in older saves until it asks again. */
  firstSince?: number;
  /** It feeds its workers itself (see WorkforceService.feedsWorkers). Absent when not. */
  feeds?: boolean;
  /** Where the workplace is, -1 until efficiency is first asked. */
  col: number;
  row: number;
  /** Builders lent to the site by its network's huts. Absent when none. */
  hutBuilders?: number;
  /** Builders lent to the site by the HQ. Absent when none. */
  hqBuilders?: number;
}

export interface DepotRecord {
  network: number;
  bunks: number;
  porters: number;
  /** Its tile, where settlers moving in walk to when the network has no house. Old saves lack it. */
  col?: number;
  row?: number;
  /** Staffed before the network's other depots when settlers are short (the HQ and its add-ons). */
  first?: boolean;
  /** The player marked something in its area First: with no porters, it is lent one. */
  urgent?: boolean;
}

const REMOVED = -1;

/** One array per field, indexed by house id. Ids are never reused: a removed house keeps its slot with level -1. */
export interface PopulationState {
  /** Houses being built: their site and tile; -1 once finished. Not houses yet. */
  bSite: number[];
  bCol: number[];
  bRow: number[];
  houseCol: number[];
  houseRow: number[];
  houseSite: number[];
  /** Level index, or -1 once removed. */
  houseLevel: number[];
  /** > 0: quarters in the HQ or a trading post, with a fixed capacity that never upgrade. The HQ's come first. */
  houseQuarters: number[];
  houseNetwork: number[];
  /** Settlers living there, set each day. */
  houseResidents: number[];
  /** Fuel in each house: [fuel index][house id], in units. */
  fuel: number[][];
  /** Fuel asked for and not yet delivered: [fuel index][house id]. */
  fuelOut: number[][];
  /** "network:good" pairs homes may not burn there, sorted. */
  blockedFuel: string[];
  cloth: number[];
  clothOut: number[];
  /** Heat burned but not yet paid for with fuel, in hundredths of a firewood. Below 0: heat left from the last unit. */
  burnAcc: number[];
  /** 1 if the house went cold today. */
  houseShort: number[];
  /** While upgrading: units still to arrive, per entry of the next level's upgradeCost. Empty otherwise. */
  upgradeNeed: number[][];
  nets: Map<number, NetworkPool>;
  sites: Map<number, SiteRecord>;
  depots: Map<number, DepotRecord>;
  /** Porters lent to urgent depots, as last told ('workforce/lent'). Absent until one is needed. */
  lent?: { to: number; from: number }[];
  migrantTo: number[];
  migrantCount: number[];
  migrantClothed: number[];
  migrantArrive: number[];
  /** Thousandths of a settler towards the player's next arrival. */
  growthAcc: number;
  /** Workplaces whose workers have no food: site → whole days hungry so far. */
  hungry: Map<number, number>;
  /** Settlers who left the settlement for good, and who arrived, since the start. */
  leftTotal: number;
  arrivedTotal: number;
  /** Reached milestones that `levelMilestones` or `homeNeeds.limitsAfter` name, sorted. */
  milestones: string[];
  /** Builders' huts: site → builders kept ready there (they are employed at the hut). Absent until the first. */
  crews?: Map<number, number>;
  /** Houses on lost land, by id, sorted: nobody can live there. Absent until land is first lost. */
  lost?: number[];
  /**
   * After land was lost: where from and for how many more dawns people without
   * a home set off to other networks (see `rehouse`). Absent when nobody has to.
   */
  homeless?: { col: number; row: number; dawns: number };
  /** Settlers out with founding parties: in no network until they move in or come home. Absent when none are. */
  away?: number;
  /** Settlers serving as soldiers: in no network until dismissed. Absent when none do. */
  soldiers?: number;
  /** Losses not yet forgotten, oldest first. Absent until the first. */
  losses?: ReputationLoss[];
  /** Rising needs, per house. Absent in games without them. */
  needs?: HomeNeedsState;
  /** site → house id. Derived, not hashed. */
  bySite: Map<number, number>;
  /** site → commute efficiency in percent. Derived from houses, cleared when they change. Not hashed. */
  commute: Map<number, number>;
}

export interface HouseSnapshot {
  id: number;
  col: number;
  row: number;
  level: number;
  quarters: boolean;
  network: number;
  residents: number;
  capacity: number;
  /** All the fuel in the house, counted in firewood. */
  firewood: number;
  /** The fuel in the house by good, in units; only goods it has. */
  fuel: { good: string; amount: number }[];
  cold: boolean;
  /** Its land was lost: nobody lives there until it is won back or falls to ruin. */
  lost?: boolean;
  upgrading: boolean;
  /** While upgrading: the next level's goods, delivered and needed. */
  upgradeGoods?: Record<string, { have: number; need: number }>;
  /** The milestone the next level waits for, if it has not been reached. */
  nextNeeds?: string;
  /** With rising needs: what the home needs at its level. Left out when nothing. */
  needs?: HomeNeedSnapshot[];
  /** Days until it falls a level, if it keeps going without. */
  fallsIn?: number;
  /** It fell from the next level: what restoring it costs. */
  restoreCost?: { good: string; amount: number }[];
}

/** One thing a home needs all the time. */
export interface HomeNeedSnapshot {
  good: string;
  /** Clothing: the share of its network's settlers who are clothed, and must be. */
  clothed?: { percent: number; need: number };
  /** Other goods: `amount` used up every `days` days by today's residents, and units in the home. */
  uses?: { amount: number; days: number; stock: number };
  /** The home goes without it. */
  missing: boolean;
}

/** With rising needs: how far the player's homes take the town. */
export interface TownHomesInfo extends TownBeds {
  /** Settlers counted against `usable`. */
  settlers: number;
  /** The limit that leaves beds empty, when `limitedBy` is 0 or more. */
  limit: number;
  /** Settlers homes of each level and below can hold together today (index = level); 0 or missing = no limit. */
  limits: number[];
  /** Homes that go without something, the goods they miss, and days until the first falls. */
  wanting: number;
  missing: string[];
  fallsIn?: number;
  /** There are free homes, but nobody comes until more people are clothed. Absent when not so. */
  clothesWait?: true;
}

/** A house still being built, as the `houses` query lists it after the finished ones. */
export interface HouseSite {
  site: number;
  col: number;
  row: number;
  built: false;
}

export interface NetworkSnapshot {
  network: number;
  pop: number;
  capacity: number;
  /** Settlers free to work. */
  free: number;
  employed: number;
  porters: number;
  clothed: number;
  incoming: number;
  coldDays: number;
  penaltyPercent: number;
  coldHouses: number;
  /** Winter forecast: firewood the network's homes burn per winter day at today's size and clothing. */
  firewoodPerWinterDay: number;
  /** Fuel homes may burn, in homes and in the network's stock, counted in firewood. */
  firewoodHave: number;
  /** With depot meals: food in its depots, the days that lasts everyone there, and how many went without today. */
  food?: { stock: number; days: number; unfed: number; unfedDays: number };
  /** Its free homes wait for clothes: newcomers bring none, and `need` percent must be clothed. Absent when not. */
  clothesWait?: { percent: number; need: number };
  /** Builders kept ready in the network's huts, and how many of them are out building. Left out without a hut. */
  builders?: { total: number; busy: number };
}

export interface PopulationSnapshot {
  networks: NetworkSnapshot[];
  houses: HouseSnapshot[];
  /** Houses being built: col, row. */
  building?: { col: number; row: number }[];
  /** The HQ's own builders, and how many are out building. Left out without an HQ or with none. */
  hqBuilders?: { total: number; busy: number };
  /** How well fed the settlers are and how fast that lets them grow. Old snapshots lack it. */
  growth?: GrowthInfo;
  /** With depot meals: the town's food. */
  food?: FoodInfo;
  /** With reputation on. */
  reputation?: ReputationInfo;
  /** With rising needs on. */
  homes?: TownHomesInfo;
}

declare module '@game/sim' {
  interface SimEvents {
    /**
     * Logistics: a depot at `site` has this many bunks (0 when it is removed).
     * Porters live there and are recruited from the network's pool. `col`, `row`: its tile.
     * `urgent`: the player marked something there First, so it needs at least one porter.
     */
    'workforce/depotBunks': {
      site: number;
      bunks: number;
      col?: number;
      row?: number;
      first?: boolean;
      urgent?: boolean;
    };
    /** The network founded the HQ: a finished depot at `site`. Its quarters and the first settlers move in. */
    'settlement/founded': { site: number; col: number; row: number };
    /** Units of food people ate outside production's buildings: in the depots, at a guard tower. */
    'workforce/ate': { network: number; good: string; amount: number };
    /** Population: newcomers came to the player's settlement, bound for `network`. */
    'population/arrived': { network: number; count: number };
    /** Population: how many porters now live at a depot. Sent whenever the number changes. */
    'workforce/porters': { site: number; porters: number };
    /**
     * Population: the urgent depots that were short of a porter, each with the
     * depot that lent one, -1 when none had two. Sent whenever the list changes.
     */
    'workforce/lent': { lent: { to: number; from: number }[] };
    /** Population: a home that went without fell to `level`, and `left` settlers left the settlement over it. */
    'population/homeFell': { house: number; level: number; left: number };
    /**
     * Population: settlers walked between two places, as a flow. Daily commutes
     * and migrations. For worn paths.
     */
    'population/traffic': { fromCol: number; fromRow: number; toCol: number; toRow: number; amount: number };
  }
}

type Ctx = ModuleContext<PopulationConfig>;

const sortedKeys = <V>(map: Map<number, V>) => [...map.keys()].sort((a, b) => a - b);

function newPool(): NetworkPool {
  return {
    pop: 0,
    clothed: 0,
    employed: 0,
    porters: 0,
    incoming: 0,
    wearAcc: 0,
    coldDays: 0,
    capacity: 0,
    occupiedHouses: 0,
    shortHouses: 0,
    penalty: 0,
  };
}

function pool(s: PopulationState, network: number): NetworkPool {
  let p = s.nets.get(network);
  if (!p) {
    p = newPool();
    s.nets.set(network, p);
  }
  return p;
}

const free = (p: NetworkPool) => Math.max(0, p.pop - p.employed - p.porters);
const alive = (s: PopulationState, id: unknown): id is number =>
  isInt(id) && id >= 0 && id < s.houseLevel.length && s.houseLevel[id] !== REMOVED;

function capacityOf(s: PopulationState, h: number, ctx: Ctx): number {
  if (s.lost?.includes(h)) return 0;
  return s.houseQuarters[h]! > 0 ? s.houseQuarters[h]! : ctx.config.levels[s.houseLevel[h]!]!.capacity;
}

function distance(col: number, row: number, col2: number, row2: number): number {
  return hexDistance(offsetToAxial(col, row), offsetToAxial(col2, row2));
}

/** The house in `network` nearest to a tile, or -1. Ties go to the lower id. */
function nearestHouse(s: PopulationState, network: number, col: number, row: number): number {
  let best = -1;
  let bestD = 0;
  for (let h = 0; h < s.houseLevel.length; h++) {
    if (s.houseLevel[h] === REMOVED || s.houseNetwork[h] !== network) continue;
    const d = distance(col, row, s.houseCol[h]!, s.houseRow[h]!);
    if (best < 0 || d < bestD) {
      best = h;
      bestD = d;
    }
  }
  return best;
}

function commuteOf(s: PopulationState, site: SiteRecord, ctx: Ctx): number {
  const { commuteFreeTiles, commuteLossPerTile, commuteMaxLoss } = ctx.config;
  const h = nearestHouse(s, site.network, site.col, site.row);
  if (h < 0) return 100 - commuteMaxLoss;
  const d = distance(site.col, site.row, s.houseCol[h]!, s.houseRow[h]!);
  return 100 - Math.min(commuteMaxLoss, Math.max(0, d - commuteFreeTiles) * commuteLossPerTile);
}

/** Workers are counted in the network the site is in now; move them if the network changed. */
function syncSite(s: PopulationState, site: number, rec: SiteRecord, net: NetworkService): void {
  const network = net.networkOf(site);
  if (network === rec.network) return;
  if (rec.workers > 0) {
    pool(s, rec.network).employed -= rec.workers;
    pool(s, network).employed += rec.workers;
  }
  rec.network = network;
  s.commute.delete(site);
}

function siteRecord(s: PopulationState, site: number, net: NetworkService): SiteRecord {
  let rec = s.sites.get(site);
  if (!rec) {
    rec = { network: net.networkOf(site), workers: 0, unmet: 0, col: -1, row: -1 };
    s.sites.set(site, rec);
  }
  return rec;
}

/** Beds the player's networks have at each house level; the HQ, trading posts and bunks count as level 0. */
function bedsByLevel(s: PopulationState, ctx: Ctx): number[] {
  const out = ctx.config.levels.map(() => 0);
  for (const d of s.depots.values()) if (d.network >= 0) out[0]! += d.bunks;
  for (let h = 0; h < s.houseLevel.length; h++)
    if (s.houseLevel[h] !== REMOVED && s.houseNetwork[h]! >= 0)
      out[s.houseLevel[h]!]! += capacityOf(s, h, ctx);
  return out;
}

/** The player's settlers: in networks, walking to one, out with a founding party, or soldiers. */
function townSize(s: PopulationState): number {
  let settlers = outside(s);
  for (const [n, p] of s.nets) if (n >= 0) settlers += p.pop + p.incoming;
  return settlers;
}

/** Settlers more than the limits on plain homes allow, though they have a bed. */
function overLimit(s: PopulationState, ctx: Ctx): number {
  const { beds, usable } = townBeds(bedsByLevel(s, ctx), limitsNow(ctx.config.homeNeeds, s.milestones));
  return Math.max(0, Math.min(townSize(s), beds) - usable);
}

/** The state of rising needs, with a slot for every good and house; null in games without them. */
function needsOf(s: PopulationState, ctx: Ctx): HomeNeedsState | null {
  const cfg = ctx.config.homeNeeds;
  if (!needsOn(cfg)) return null;
  const r = (s.needs ??= { stock: [], out: [], credit: [], lacks: [], days: [], best: [], wait: 0 });
  for (const lists of [r.stock, r.out, r.credit]) while (lists.length < cfg.goods.length) lists.push([]);
  for (const list of [...r.stock, ...r.out, ...r.credit, r.lacks, r.days, r.best])
    while (list.length < s.houseLevel.length) list.push(0);
  return r;
}

/** Some home in the network goes without what its level needs. */
const homesWanting = (s: PopulationState, network: number): boolean =>
  s.needs?.days.some((d, h) => d > 0 && s.houseNetwork[h] === network) ?? false;

/** What a house's next level costs: less when it had that level and fell from it. */
function nextCost(s: PopulationState, h: number, ctx: Ctx): { good: string; amount: number }[] {
  const next = s.houseLevel[h]! + 1;
  const cost = ctx.config.levels[next]!.upgradeCost;
  if ((s.needs?.best[h] ?? 0) < next) return cost;
  const percent = ctx.config.homeNeeds.restorePercent;
  return cost.map((c) => ({ good: c.good, amount: Math.ceil((c.amount * percent) / 100) }));
}

/** The upgrade is done. A home fresh from the builders needs no repairs yet. */
function raiseHouse(s: PopulationState, h: number, ctx: Ctx): void {
  const level = ++s.houseLevel[h]!;
  s.upgradeNeed[h] = [];
  const r = needsOf(s, ctx);
  if (!r) return;
  r.days[h] = 0;
  r.lacks[h] = 0;
  ctx.config.homeNeeds.goods.forEach((g, k) => {
    if ((g.amount[level] ?? 0) > 0) r.credit[k]![h] = Math.max(r.credit[k]![h]!, g.days);
  });
}

/**
 * Stop a house upgrade that waits for goods: what has come goes back out as a
 * pile, what nobody is bringing yet is no longer asked for.
 */
function stopUpgrade(s: PopulationState, h: number, ctx: Ctx): void {
  const need = s.upgradeNeed[h]!;
  if (need.length === 0) return;
  const cfg = ctx.config;
  const net = ctx.service('network');
  const site = s.houseSite[h]!;
  nextCost(s, h, ctx).forEach((c, i) => {
    if (c.amount - need[i]! > 0) net.offer(site, c.good, c.amount - need[i]!);
    if (!cfg.fuels.some((f) => f.good === c.good) && c.good !== cfg.clothingGood)
      net.withdraw?.(site, c.good, need[i]!);
  });
  s.upgradeNeed[h] = [];
}

/**
 * Heat a house burns per winter day, in hundredths of a firewood, given its
 * network's clothing. `fuelPercent`: of what it burns in a usual winter.
 */
function burnPerDay(
  s: PopulationState,
  h: number,
  p: NetworkPool,
  ctx: Ctx,
  fuelPercent = ctx.service('seasons').fuelPercent(),
): number {
  const base = ctx.config.levels[s.houseQuarters[h]! > 0 ? 0 : s.houseLevel[h]!]!.firewoodPerDay;
  const clothedPercent = p.pop > 0 ? Math.floor((p.clothed * 100) / p.pop) : 0;
  const usual = Math.floor(
    (base * (100 - Math.floor((ctx.config.clothingFirewoodSaving * clothedPercent) / 100))) / 100,
  );
  return Math.floor((usual * fuelPercent) / 100);
}

function addHouse(
  s: PopulationState,
  col: number,
  row: number,
  quarters: number,
  ctx: Ctx,
  built = -1,
  rotation?: number,
): number {
  const net = ctx.service('network');
  const site = built >= 0 ? built : net.addSite(col, row, rotation);
  const h = s.houseLevel.length;
  s.houseCol.push(col);
  s.houseRow.push(row);
  s.houseSite.push(site);
  s.houseLevel.push(0);
  s.houseQuarters.push(quarters);
  s.houseNetwork.push(net.networkOf(site));
  s.houseResidents.push(0);
  for (const list of s.fuel) list.push(0);
  for (const list of s.fuelOut) list.push(0);
  s.cloth.push(0);
  s.clothOut.push(0);
  s.burnAcc.push(0);
  s.houseShort.push(0);
  s.upgradeNeed.push([]);
  s.bySite.set(site, h);
  s.commute.clear();
  pool(s, s.houseNetwork[h]!);
  return h;
}

/** Homes per network: house capacity plus depot bunks. */
function recountCapacity(s: PopulationState, ctx: Ctx): void {
  for (const n of sortedKeys(s.nets)) s.nets.get(n)!.capacity = 0;
  for (const site of sortedKeys(s.depots)) {
    const d = s.depots.get(site)!;
    pool(s, d.network).capacity += d.bunks;
  }
  for (let h = 0; h < s.houseLevel.length; h++) {
    if (s.houseLevel[h] !== REMOVED) pool(s, s.houseNetwork[h]!).capacity += capacityOf(s, h, ctx);
  }
}

/**
 * A house changed network: a depot now covers it, or networks merged or split.
 * Its residents go with it. When it was the last home in the old network,
 * everyone still free there follows, so nobody is left in a network without homes.
 */
function moveResidents(s: PopulationState, h: number, from: number, to: number): void {
  const a = pool(s, from);
  let lastHome = true;
  for (let i = 0; i < s.houseLevel.length && lastHome; i++) {
    if (s.houseLevel[i] !== REMOVED && s.houseNetwork[i] === from) lastHome = false;
  }
  const count = Math.min(free(a), lastHome ? a.pop : s.houseResidents[h]!);
  if (count <= 0) return;
  const clothed = Math.floor((count * a.clothed) / a.pop);
  const b = pool(s, to);
  a.pop -= count;
  a.clothed -= clothed;
  b.pop += count;
  b.clothed += clothed;
}

/**
 * Porters each network should have now: the floor (a couple per depot and
 * porterMinPercent of the settlers, within the bunks) always; above it, only
 * settlers no workplace is asking for, up to porterMaxPercent.
 */
function porterTargets(s: PopulationState, ctx: Ctx): Map<number, number> {
  const cfg = ctx.config;
  const bunks = new Map<number, number>();
  const floor = new Map<number, number>();
  for (const site of sortedKeys(s.depots)) {
    const d = s.depots.get(site)!;
    bunks.set(d.network, (bunks.get(d.network) ?? 0) + d.bunks);
    floor.set(d.network, (floor.get(d.network) ?? 0) + Math.min(d.bunks, cfg.portersPerDepotMin));
  }
  const unmet = new Map<number, number>();
  for (const site of sortedKeys(s.sites)) {
    const r = s.sites.get(site)!;
    if (r.unmet > 0) unmet.set(r.network, (unmet.get(r.network) ?? 0) + r.unmet);
  }
  const targets = new Map<number, number>();
  for (const n of sortedKeys(bunks)) {
    const p = pool(s, n);
    const total = bunks.get(n)!;
    const least = Math.min(total, Math.max(floor.get(n)!, Math.floor((p.pop * cfg.porterMinPercent) / 100)));
    const most = Math.min(total, Math.max(least, Math.floor((p.pop * cfg.porterMaxPercent) / 100)));
    const spare = p.pop - p.employed - (unmet.get(n) ?? 0);
    // Never more than the settlers not at work: those already hired keep their jobs.
    targets.set(n, Math.min(p.pop - p.employed, Math.max(least, Math.min(most, spare))));
  }
  return targets;
}

/** The porter floor of a network: what claims may not dig into. */
function porterFloor(s: PopulationState, network: number, ctx: Ctx): number {
  const cfg = ctx.config;
  let bunks = 0;
  let floor = 0;
  for (const d of s.depots.values()) {
    if (d.network !== network) continue;
    bunks += d.bunks;
    floor += Math.min(d.bunks, cfg.portersPerDepotMin);
  }
  const p = pool(s, network);
  return Math.min(bunks, Math.max(floor, Math.floor((p.pop * cfg.porterMinPercent) / 100)));
}

/**
 * A depot the player needs goods at (`urgent`) that would get no porter is lent
 * one by the last depot in line with two or more. The HQ never lends.
 */
function lendPorters(s: PopulationState, order: number[], plan: Map<number, number>, ctx: Ctx): void {
  const urgent = order.filter((site) => s.depots.get(site)!.urgent && s.depots.get(site)!.network >= 0);
  if (urgent.length === 0 && !s.lent) return;
  const lent: { to: number; from: number }[] = [];
  for (const to of urgent) {
    if (plan.get(to)! > 0) continue;
    const { network } = s.depots.get(to)!;
    const from =
      [...order].reverse().find((site) => {
        const d = s.depots.get(site)!;
        return d.network === network && !d.first && plan.get(site)! >= 2;
      }) ?? -1;
    if (from >= 0) {
      plan.set(from, plan.get(from)! - 1);
      plan.set(to, 1);
    }
    lent.push({ to, from });
  }
  const old = s.lent ?? [];
  if (lent.length === old.length && lent.every((l, i) => l.to === old[i]!.to && l.from === old[i]!.from))
    return;
  s.lent = lent;
  ctx.emit('workforce/lent', { lent });
}

/** Houses ask for firewood and clothing; depots fill their bunks. */
function refresh(s: PopulationState, ctx: Ctx): void {
  const net = ctx.service('network');
  const cfg = ctx.config;
  fitFuel(s, cfg);

  for (let h = 0; h < s.houseLevel.length; h++) {
    if (s.houseLevel[h] === REMOVED) continue;
    const network = net.networkOf(s.houseSite[h]!);
    if (network !== s.houseNetwork[h]) {
      const from = s.houseNetwork[h]!;
      s.houseNetwork[h] = network;
      moveResidents(s, h, from, network);
      s.commute.clear();
    }
  }
  for (const site of sortedKeys(s.sites)) syncSite(s, site, s.sites.get(site)!, net);
  recountCapacity(s, ctx);
  if (s.homeless) rehouse(s, ctx);

  for (const site of sortedKeys(s.depots)) {
    const d = s.depots.get(site)!;
    const network = net.networkOf(site);
    if (network !== d.network) {
      pool(s, d.network).porters -= d.porters;
      pool(s, network).porters += d.porters;
      d.network = network;
    }
  }
  // Each network's porters, shared out over its depots: the HQ (and its
  // add-ons) fills all its bunks first, then every other depot gets its floor,
  // then the rest fill bunks in site order. When settlers are short it is far
  // relays that wait; the player frees hands with the HQ's porter stepper, or
  // marks what must not wait First.
  const targets = porterTargets(s, ctx);
  const plan = new Map<number, number>();
  const order = sortedKeys(s.depots);
  order.sort((a, b) => (s.depots.get(b)!.first ? 1 : 0) - (s.depots.get(a)!.first ? 1 : 0));
  for (const pass of [0, 1]) {
    for (const site of order) {
      const d = s.depots.get(site)!;
      if (d.network < 0) continue;
      const left = targets.get(d.network) ?? 0;
      const have = plan.get(site) ?? 0;
      const cap = pass === 0 && !d.first ? Math.min(d.bunks, cfg.portersPerDepotMin) : d.bunks;
      const give = Math.max(0, Math.min(cap - have, left));
      plan.set(site, have + give);
      targets.set(d.network, left - give);
    }
  }
  lendPorters(s, order, plan, ctx);
  for (const site of sortedKeys(s.depots)) {
    const d = s.depots.get(site)!;
    const porters = d.network < 0 ? Math.min(d.porters, d.bunks) : (plan.get(site) ?? 0);
    if (porters !== d.porters) {
      pool(s, d.network).porters += porters - d.porters;
      d.porters = porters;
      ctx.emit('workforce/porters', { site, porters });
    }
  }

  // Unclothed settlers per network, minus clothing already on its way or in homes.
  const clothingWanted = new Map<number, number>();
  for (const n of sortedKeys(s.nets)) {
    const p = s.nets.get(n)!;
    clothingWanted.set(n, p.pop - p.clothed);
  }
  for (let h = 0; h < s.houseLevel.length; h++) {
    if (s.houseLevel[h] === REMOVED) continue;
    const n = s.houseNetwork[h]!;
    if (clothingWanted.has(n)) clothingWanted.set(n, clothingWanted.get(n)! - s.cloth[h]! - s.clothOut[h]!);
  }

  const needs = needsOf(s, ctx);
  const fuelPercent = ctx.service('seasons').fuelPercent();
  const tomorrow = cfg.winterNeeds ? lodgers(s, ctx, (p) => p.pop + p.incoming) : [];
  for (let h = 0; h < s.houseLevel.length; h++) {
    if (s.houseLevel[h] === REMOVED || s.houseNetwork[h]! < 0) continue;
    const site = s.houseSite[h]!;
    if (cfg.winterNeeds) {
      // Homes nobody lives in, now or from the next dawn, want none.
      if (s.houseResidents[h]! > 0 || tomorrow[h]! > 0) askFuel(s, h, site, net, cfg, fuelPercent);
      else takeBackFuel(s, h, site, net, cfg, 0);
    }
    const n = s.houseNetwork[h]!;
    const wanted = clothingWanted.get(n) ?? 0;
    const ask = Math.min(wanted, cfg.clothingBuffer - s.cloth[h]! - s.clothOut[h]!);
    if (ask > 0) {
      net.request(site, cfg.clothingGood, ask);
      s.clothOut[h]! += ask;
      clothingWanted.set(n, wanted - ask);
    }
    if (!needs) continue;
    cfg.homeNeeds.goods.forEach((g, k) => {
      const ask = cfg.homeNeeds.ahead - needs.stock[k]![h]! - needs.out[k]![h]!;
      if (ask <= 0 || s.houseQuarters[h]! > 0) return;
      if (useOf(g, s.houseLevel[h]!, s.houseResidents[h]!) === 0 || s.houseResidents[h] === 0) return;
      net.request(site, g.good, ask);
      needs.out[k]![h]! += ask;
    });
  }
}

/** Fuel homes may burn in a network's stock, in hundredths of a firewood. */
function stockHeat(s: PopulationState, network: number, net: NetworkService, cfg: PopulationConfig): number {
  let heat = 0;
  for (const f of cfg.fuels)
    if (!fuelBlocked(s, network, f.good)) heat += net.stock(network, f.good) * f.heat;
  return heat;
}

const blockKey = (network: number, good: string) => `${network}:${good}`;

function fuelBlocked(s: PopulationState, network: number, good: string): boolean {
  return s.blockedFuel.includes(blockKey(network, good));
}

/** Fuel lists for every fuel and house: a save from before home fuels has none. */
function fitFuel(s: PopulationState, cfg: PopulationConfig): void {
  for (const lists of [s.fuel, s.fuelOut]) {
    while (lists.length < cfg.fuels.length) lists.push([]);
    for (const list of lists) while (list.length < s.houseLevel.length) list.push(0);
  }
  s.blockedFuel ??= [];
}

/** Fuel in a house, in hundredths of a firewood. */
function heatIn(s: PopulationState, h: number, cfg: PopulationConfig): number {
  let heat = 0;
  cfg.fuels.forEach((f, k) => (heat += s.fuel[k]![h]! * f.heat));
  return heat;
}

/**
 * Top a house's fuel up to `firewoodBuffer`: ask for the best fuel the network
 * has in stock, or for the best allowed one when it has none. Fuel already asked
 * for counts while the network holds some of it: an order the network can't
 * fill must not keep the house from asking for a fallback. In a hard winter it
 * keeps as much more as it burns: else no store could keep it warm for a day.
 */
function askFuel(
  s: PopulationState,
  h: number,
  site: number,
  net: NetworkService,
  cfg: PopulationConfig,
  fuelPercent: number,
): void {
  const n = s.houseNetwork[h]!;
  let chosen = -1;
  let first = -1;
  const inStock = cfg.fuels.map((f) => net.stock(n, f.good) > 0);
  for (let k = 0; k < cfg.fuels.length; k++) {
    if (fuelBlocked(s, n, cfg.fuels[k]!.good)) continue;
    if (first < 0) first = k;
    if (inStock[k]) {
      chosen = k;
      break;
    }
  }
  if (chosen < 0) chosen = first;
  if (chosen < 0) return;
  let heat = heatIn(s, h, cfg);
  cfg.fuels.forEach((f, k) => {
    if (k === chosen || inStock[k]) heat += s.fuelOut[k]![h]! * f.heat;
  });
  const missing = cfg.firewoodBuffer * fuelPercent - heat;
  if (missing <= 0) return;
  const fuel = cfg.fuels[chosen]!;
  const ask = Math.floor((missing + fuel.heat - 1) / fuel.heat);
  net.request(site, fuel.good, ask);
  s.fuelOut[chosen]![h]! += ask;
}

/** Settlers of a network who eat from its depots: all but those whose workplace feeds them. */
function dinersOf(s: PopulationState, network: number, ctx: Ctx): number {
  let diners = s.nets.get(network)?.pop ?? 0;
  for (const r of s.sites.values()) if (r.feeds && r.network === network) diners -= r.workers;
  const hq = hqHouse(s);
  if (hq >= 0 && s.houseNetwork[hq] === network) diners += ctx.config.hqBuilders;
  return Math.max(0, diners);
}

/** Units of food a network's depot eaters take next dawn, and the settler-days they are owed for. */
function mealsDue(
  s: PopulationState,
  network: number,
  ctx: Ctx,
): { diners: number; owed: number; meals: number } {
  const diners = dinersOf(s, network, ctx);
  const owed = (s.nets.get(network)?.mealAcc ?? 0) + diners;
  return { diners, owed, meals: Math.floor(owed / ctx.config.food.mealDays) };
}

/** Dawn: people without a workplace that feeds them eat from their network's depots, as far as the food goes. */
function depotMeals(s: PopulationState, ctx: Ctx): void {
  const { goods, mealDays } = ctx.config.food;
  const net = ctx.service('network');
  for (const n of sortedKeys(s.nets)) {
    if (n < 0) continue;
    const p = s.nets.get(n)!;
    const { diners, owed, meals } = mealsDue(s, n, ctx);
    p.mealAcc = owed - meals * mealDays;
    // A few people don't need a whole unit every day: they are as well fed as at the last meal.
    if (meals > 0) {
      let left = meals;
      for (const good of goods) {
        const amount = left > 0 ? (net.take?.(n, good, left) ?? 0) : 0;
        if (amount === 0) continue;
        left -= amount;
        ctx.emit('workforce/ate', { network: n, good, amount });
      }
      p.unfed = Math.ceil((diners * left) / meals);
    }
    p.unfed = Math.min(p.unfed ?? 0, p.pop, diners);
    p.unfedDays = p.unfed > 0 ? (p.unfedDays ?? 0) + 1 : 0;
  }
}

/** The town's food in depots, how long it lasts and who goes without. */
export interface FoodInfo {
  stock: number;
  /** Mouths to feed, wherever they eat, and the units they eat per 10 days. */
  eaters: number;
  perTenDays: number;
  /** Days the stock lasts everyone. */
  days: number;
  /** Newcomers need this many. */
  reserveDays: number;
  /** Settlers without food today: at hungry workplaces, and of those who eat from the depots. */
  hungryWorkers: number;
  unfed: number;
  /** Of those, the ones who have gone a whole day without. */
  longHungryWorkers: number;
  longUnfed: number;
  /** Where the workplace that has been hungry longest stands, once it has been for a whole day. */
  hungriest?: { col: number; row: number };
}

/** Dawns a workplace has seen hungry before a whole day has surely passed: the first may come at once. */
const WHOLE_DAY_DAWNS = 2;

function foodIn(network: number, ctx: Ctx): number {
  const net = ctx.service('network');
  let stock = 0;
  for (const good of ctx.config.food.goods) stock += net.stock(network, good);
  return stock;
}

const foodDays = (stock: number, eaters: number, cfg: PopulationConfig): number =>
  eaters > 0 ? Math.floor((stock * cfg.food.mealDays) / eaters) : 0;

function foodInfo(s: PopulationState, ctx: Ctx): FoodInfo {
  const cfg = ctx.config;
  let stock = 0;
  // Soldiers eat out of the same depots, though not in them.
  let eaters = (hqHouse(s) < 0 ? 0 : cfg.hqBuilders) + (s.soldiers ?? 0);
  let unfed = 0;
  let longUnfed = 0;
  for (const n of sortedKeys(s.nets)) {
    if (n < 0) continue;
    const p = s.nets.get(n)!;
    eaters += p.pop;
    unfed += p.unfed ?? 0;
    if ((p.unfedDays ?? 0) >= WHOLE_DAY_DAWNS) longUnfed += p.unfed ?? 0;
    stock += foodIn(n, ctx);
  }
  return {
    stock,
    eaters,
    perTenDays: Math.ceil((eaters * 10) / cfg.food.mealDays),
    days: foodDays(stock, eaters, cfg),
    reserveDays: cfg.food.reserveDays,
    hungryWorkers: hungryWorkers(s),
    unfed,
    longHungryWorkers: hungryWorkers(s, WHOLE_DAY_DAWNS),
    longUnfed,
    ...hungriest(s),
  };
}

/** Workers of workplaces that have had no food for them for at least `dawns` dawns. */
function hungryWorkers(s: PopulationState, dawns = 0): number {
  let hungry = 0;
  for (const [site, days] of s.hungry) {
    const rec = s.sites.get(site);
    if (rec && rec.network >= 0 && days >= dawns) hungry += rec.workers;
  }
  return hungry;
}

function hungriest(s: PopulationState): Pick<FoodInfo, 'hungriest'> {
  let most = WHOLE_DAY_DAWNS - 1;
  let at: FoodInfo['hungriest'];
  for (const site of sortedKeys(s.hungry)) {
    const rec = s.sites.get(site);
    if (!rec || rec.network < 0 || rec.workers === 0 || rec.col < 0 || s.hungry.get(site)! <= most) continue;
    most = s.hungry.get(site)!;
    at = { col: rec.col, row: rec.row };
  }
  return at ? { hungriest: at } : {};
}

/** The highest step reached after `days` hungry days, in percent. */
function hungerSlowdown(days: number, cfg: PopulationConfig): number {
  let percent = 0;
  for (const st of cfg.food.hungerSteps) if (days >= st.days) percent = st.percent;
  return percent;
}

/** Why newcomers stay away, and until when. */
export interface ReputationInfo {
  /** 0..100: the share of newcomers who still come. */
  percent: number;
  /** Settlers not yet forgotten who left cold and hungry. */
  cold: number;
  hungry: number;
  /** And because their home fell a level. Absent when none. */
  homes?: number;
  /** Killed at work by raiders. Absent when none. */
  killed?: number;
  /** Days until the last loss is forgotten, if nobody else leaves. */
  healsInDays: number;
}

function reputation(s: PopulationState, cfg: PopulationConfig): ReputationInfo {
  const { healDays } = cfg.reputation;
  const out: ReputationInfo = { percent: 100, cold: 0, hungry: 0, healsInDays: 0 };
  let lost = 0;
  for (const l of s.losses ?? []) {
    lost += Math.floor((l.cost * l.left) / healDays);
    out.cold += l.cold;
    out.hungry += l.hungry;
    if (l.homes) out.homes = (out.homes ?? 0) + l.homes;
    if (l.killed) out.killed = (out.killed ?? 0) + l.killed;
    out.healsInDays = Math.max(out.healsInDays, l.left);
  }
  out.percent = Math.max(0, 100 - Math.ceil(lost / 100));
  return out;
}

/** Settlers are gone for good, by why, out of a town of `town`. */
function loseReputation(
  s: PopulationState,
  {
    cold = 0,
    hungry = 0,
    homes = 0,
    killed = 0,
  }: { cold?: number; hungry?: number; homes?: number; killed?: number },
  town: number,
  ctx: Ctx,
): void {
  const count = cold + hungry + homes + killed;
  const { lossPoints, minTown, healDays } = ctx.config.reputation;
  if (lossPoints === 0 || count <= 0) return;
  const losses = (s.losses ??= []);
  let today = losses.find((l) => l.left === healDays);
  if (!today) losses.push((today = { left: healDays, cold: 0, hungry: 0, cost: 0 }));
  today.cold += cold;
  today.hungry += hungry;
  if (homes > 0) today.homes = (today.homes ?? 0) + homes;
  if (killed > 0) today.killed = (today.killed ?? 0) + killed;
  today.cost += Math.floor((count * lossPoints * 100) / Math.max(1, minTown, town));
}

/**
 * Take back a house's orders for fuel nobody is bringing yet, the worst fuel
 * first, until what it holds and has on order is `heat` hundredths of a firewood.
 */
function takeBackFuel(
  s: PopulationState,
  h: number,
  site: number,
  net: NetworkService,
  cfg: PopulationConfig,
  heat: number,
): void {
  let over = heatIn(s, h, cfg) - heat;
  cfg.fuels.forEach((f, k) => (over += s.fuelOut[k]![h]! * f.heat));
  for (let k = cfg.fuels.length - 1; k >= 0; k--) {
    const fuel = cfg.fuels[k]!;
    const units = Math.min(s.fuelOut[k]![h]!, Math.floor(over / fuel.heat));
    if (units <= 0) continue;
    const back = net.withdraw?.(site, fuel.good, units) ?? 0;
    s.fuelOut[k]![h]! -= back;
    over -= back * fuel.heat;
  }
}

/**
 * Of two sites that each want the next free settlers kept for them: does `a` go
 * before `b`? The one marked First does, else the one that began to wait
 * earlier. One of them always does, or each would keep the settlers from the other.
 */
function goesBefore(s: PopulationState, net: NetworkService, a: number, b: number): boolean {
  const marked = (site: number) => net.isFirst?.(site) ?? false;
  if (marked(a) !== marked(b)) return marked(a);
  const since = (site: number) => s.sites.get(site)!.firstSince ?? Infinity;
  return since(a) === since(b) ? a < b : since(a) < since(b);
}

/**
 * Who sleeps where, per house, given the people each network has to house.
 * Houses fill in id order. With rising needs the better homes fill first
 * (after the HQ and trading posts), so nobody lives in plain ones on the
 * strength of better ones that stand empty.
 */
function lodgers(s: PopulationState, ctx: Ctx, people: (p: NetworkPool) => number): number[] {
  const cfg = ctx.config;
  const left = new Map<number, number>();
  for (const n of sortedKeys(s.nets)) {
    const p = s.nets.get(n)!;
    left.set(n, people(p) - p.porters);
  }
  const out = s.houseLevel.map(() => 0);
  const order = s.houseLevel.map((_, h) => h);
  if (needsOn(cfg.homeNeeds)) {
    const rank = (h: number) => (s.houseQuarters[h]! > 0 ? cfg.levels.length : s.houseLevel[h]!);
    order.sort((a, b) => rank(b) - rank(a) || a - b);
  }
  for (const h of order) {
    if (s.houseLevel[h] === REMOVED) continue;
    const n = s.houseNetwork[h]!;
    out[h] = Math.max(0, Math.min(capacityOf(s, h, ctx), left.get(n) ?? 0));
    left.set(n, (left.get(n) ?? 0) - out[h]);
  }
  return out;
}

/** Once a day: homes burn fuel, clothes wear, settlers arrive or leave, penalties update. */
function newDay(s: PopulationState, ctx: Ctx): void {
  const cfg = ctx.config;
  const date = ctx.service('time').date();
  const winter = date.seasonName === cfg.winterSeason;
  // On its first dawn a hard winter burns as usual: homes learn of it then, and stock up (see askFuel).
  const fuelPercent = date.day === 0 ? 100 : ctx.service('seasons').fuelPercent();
  fitFuel(s, cfg);

  recountCapacity(s, ctx);
  for (const n of sortedKeys(s.nets)) {
    const p = s.nets.get(n)!;
    p.occupiedHouses = 0;
    p.shortHouses = 0;
  }

  // Fill the houses, then heat the occupied ones.
  const residents = lodgers(s, ctx, (p) => p.pop);
  for (let h = 0; h < s.houseLevel.length; h++) {
    s.houseShort[h] = 0;
    if (s.houseLevel[h] === REMOVED) continue;
    const p = pool(s, s.houseNetwork[h]!);
    s.houseResidents[h] = residents[h]!;
    if (residents[h] === 0) continue;
    p.occupiedHouses++;
    if (!winter || !cfg.winterNeeds) continue;
    s.burnAcc[h]! += burnPerDay(s, h, p, ctx, fuelPercent);
    while (s.burnAcc[h]! >= 100) {
      // Light the best fuel the house holds (blocked or not: it is already here).
      const k = s.fuel.findIndex((list) => list[h]! > 0);
      if (k < 0) {
        // A cold house carries no debt into the next day.
        s.burnAcc[h] = 0;
        s.houseShort[h] = 1;
        p.shortHouses++;
        break;
      }
      s.fuel[k]![h]!--;
      s.burnAcc[h]! -= cfg.fuels[k]!.heat;
    }
  }

  // A winter is over: what homes still have on order beyond the usual store goes back.
  if (date.day === 0 && !winter && cfg.winterNeeds)
    for (let h = 0; h < s.houseLevel.length; h++)
      if (s.houseLevel[h] !== REMOVED)
        takeBackFuel(s, h, s.houseSite[h]!, ctx.service('network'), cfg, cfg.firewoodBuffer * 100);

  // Hand stored clothing out to unclothed settlers.
  for (let h = 0; h < s.houseLevel.length; h++) {
    if (s.houseLevel[h] === REMOVED || s.cloth[h] === 0) continue;
    const p = pool(s, s.houseNetwork[h]!);
    const give = Math.min(s.cloth[h]!, p.pop - p.clothed);
    if (give > 0) {
      p.clothed += give;
      s.cloth[h]! -= give;
    }
  }

  for (const n of sortedKeys(s.nets)) {
    const p = s.nets.get(n)!;

    // Clothes wear out: on average one set per clothingWearDays clothed-settler-days.
    p.wearAcc += p.clothed;
    const worn = Math.floor(p.wearAcc / cfg.clothingWearDays);
    p.wearAcc -= worn * cfg.clothingWearDays;
    p.clothed = Math.max(0, p.clothed - worn);

    // Shortage penalty, step by step, scaled by the share of cold homes; cold slowdown for the unclothed.
    p.coldDays = winter && p.shortHouses > 0 ? p.coldDays + 1 : 0;
    let step = 0;
    for (const st of cfg.penaltySteps) if (p.coldDays >= st.days) step = st.percent;
    const shortage = p.occupiedHouses > 0 ? Math.floor((step * p.shortHouses) / p.occupiedHouses) : 0;
    const cold =
      winter && cfg.coldSlowdown && p.pop > 0
        ? Math.floor((cfg.coldSlowdownPercent * (p.pop - p.clothed)) / p.pop)
        : 0;
    p.penalty = Math.min(cfg.maxPenaltyPercent, shortage + cold);
    const last = cfg.penaltySteps[cfg.penaltySteps.length - 1];
    if (cfg.sickness && last && p.coldDays >= last.days) p.penalty += cfg.sicknessPercent;
    p.penalty = Math.min(100, p.penalty);

    // More settlers than homes: the jobless ones leave.
    if (p.pop > p.capacity) {
      const leave = Math.min(p.pop - p.capacity, free(p));
      p.pop -= leave;
      p.clothed = Math.min(p.clothed, p.pop);
    }
  }

  for (const site of sortedKeys(s.hungry)) s.hungry.set(site, s.hungry.get(site)! + 1);
  if (s.homeless && --s.homeless.dawns === 0) delete s.homeless;
  if (cfg.food.depotMeals) depotMeals(s, ctx);
  if (s.losses) {
    for (const l of s.losses) l.left--;
    s.losses = s.losses.filter((l) => l.left > 0);
  }
  homeNeeds(s, ctx);
  if (cfg.leaving) leave(s, ctx);
  grow(s, ctx);

  // Commutes as a daily flow from the nearest home, for worn paths.
  for (const site of sortedKeys(s.sites)) {
    const rec = s.sites.get(site)!;
    if (rec.workers === 0 || rec.col < 0) continue;
    const h = nearestHouse(s, rec.network, rec.col, rec.row);
    if (h < 0) continue;
    ctx.emit('population/traffic', {
      fromCol: s.houseCol[h]!,
      fromRow: s.houseRow[h]!,
      toCol: rec.col,
      toRow: rec.row,
      amount: rec.workers,
    });
  }
}

/** Settlers in a network short of something: a cold home, a workplace with hungry workers, or empty stores. */
function shortOf(s: PopulationState, network: number): boolean {
  if (pool(s, network).shortHouses > 0 || (pool(s, network).unfed ?? 0) > 0) return true;
  if (homesWanting(s, network)) return true;
  for (const site of s.hungry.keys()) if (s.sites.get(site)?.network === network) return true;
  return false;
}

/** Homes in a network went cold today, or without what their level needs: no newcomer moves there. */
const homesShort = (s: PopulationState, network: number): boolean =>
  pool(s, network).shortHouses > 0 || homesWanting(s, network);

/**
 * The player's network with the most free homes and no shortage, or -1. Ties
 * go to the lower network id. `except`: a network to leave out. `short`: what
 * counts as a shortage. `most`: how many a network takes, whatever its free homes.
 */
function roomiest(
  s: PopulationState,
  except = -1,
  short = shortOf,
  most: (network: number) => number = () => Infinity,
): number {
  let best = -1;
  let bestRoom = 0;
  for (const n of sortedKeys(s.nets)) {
    if (n < 0 || n === except || firstHouse(s, n) < 0) continue;
    const p = s.nets.get(n)!;
    const room = Math.min(p.capacity - p.pop - p.incoming, most(n));
    if (room > bestRoom && !short(s, n)) {
      best = n;
      bestRoom = room;
    }
  }
  return best;
}

/** Builders kept ready in a network's huts, and how many of them are lent to sites. */
function hutCrew(s: PopulationState, network: number, net: NetworkService): { total: number; busy: number } {
  let total = 0;
  let busy = 0;
  for (const [site, n] of s.crews ?? []) if (net.networkOf(site) === network) total += n;
  for (const r of s.sites.values()) if (r.network === network) busy += r.hutBuilders ?? 0;
  return { total, busy };
}

/** The HQ's own builders, and how many are lent to sites. None without an HQ. */
function hqCrew(s: PopulationState, ctx: Ctx): { total: number; busy: number } {
  let busy = 0;
  for (const r of s.sites.values()) busy += r.hqBuilders ?? 0;
  return { total: hqHouse(s) < 0 ? 0 : ctx.config.hqBuilders, busy };
}

const roomIn = (p: NetworkPool) => Math.max(0, p.capacity - p.pop - p.incoming);

/** The HQ's quarters, or -1. */
function hqHouse(s: PopulationState): number {
  for (let h = 0; h < s.houseLevel.length; h++)
    if (s.houseQuarters[h]! > 0 && s.houseLevel[h] !== REMOVED) return h;
  return -1;
}

/**
 * `count` settlers (`clothed` of them clothed) set off from house `from` to
 * network `to`, where a home is kept for them. They are no longer counted
 * where they came from: the caller has taken them out.
 */
function walk(s: PopulationState, from: number, to: number, count: number, clothed: number, ctx: Ctx): void {
  walkFrom(s, s.houseCol[from]!, s.houseRow[from]!, to, count, clothed, ctx);
}

/** As `walk`, from any tile. */
function walkFrom(
  s: PopulationState,
  col: number,
  row: number,
  to: number,
  count: number,
  clothed: number,
  ctx: Ctx,
): void {
  const [toCol, toRow] = homeTile(s, to)!;
  pool(s, to).incoming += count;
  const tiles = distance(col, row, toCol, toRow);
  s.migrantTo.push(to);
  s.migrantCount.push(count);
  s.migrantClothed.push(clothed);
  s.migrantArrive.push(ctx.tick + Math.max(1, tiles * ctx.config.migrationTicksPerTile));
  ctx.emit('population/traffic', { fromCol: col, fromRow: row, toCol, toRow, amount: count });
}

/** `count` of a site's workers quit: settlers on their way out of its network. */
function quit(s: PopulationState, site: number, count: number, ctx: Ctx): number {
  const rec = s.sites.get(site)!;
  const k = Math.min(count, rec.workers);
  if (k <= 0) return 0;
  rec.workers -= k;
  pool(s, rec.network).employed -= k;
  ctx.emit('workforce/leave', { site, count: k });
  return k;
}

/**
 * Land was lost, and homes with it. Settlers a network has no home for any
 * more walk to the nearest network with room, the jobless first. Those no
 * network has room for stay, and leave as in any overcrowded network. Goes on
 * for a day or so: people take a while to quit the lost land.
 */
function rehouse(s: PopulationState, ctx: Ctx): void {
  const from = s.homeless!;
  for (const n of sortedKeys(s.nets)) {
    const p = s.nets.get(n)!;
    let over = p.pop - p.capacity;
    while (over > 0) {
      let to = -1;
      let best = Infinity;
      for (const m of sortedKeys(s.nets)) {
        if (m < 0 || m === n || roomIn(s.nets.get(m)!) === 0) continue;
        const home = homeTile(s, m);
        if (!home) continue;
        const d = distance(from.col, from.row, home[0], home[1]);
        if (d < best) {
          best = d;
          to = m;
        }
      }
      if (to < 0) return;
      const count = Math.min(over, roomIn(pool(s, to)));
      let working = count - free(p);
      for (const site of sortedKeys(s.sites).reverse()) {
        if (working <= 0) break;
        if (s.sites.get(site)!.network === n) working -= quit(s, site, working, ctx);
      }
      // Whoever is still working is a porter: they go once their depot lets them.
      const going = Math.min(count, free(p));
      if (going <= 0) break;
      const clothed = Math.floor((going * p.clothed) / p.pop);
      p.pop -= going;
      p.clothed -= clothed;
      walkFrom(s, from.col, from.row, to, going, clothed, ctx);
      over -= going;
    }
  }
}

/** How well fed the player's settlers are, and the growth weight that gives. */
export interface GrowthInfo {
  /** Settlers counted (living in a network or on their way to one). */
  settlers: number;
  /** Workers of workplaces waiting for food, and people the depots had nothing for. */
  hungry: number;
  fedPercent: number;
  /** Growth weight in percent: 100 = full growth, 0 = none. */
  weightPercent: number;
  /** Settlers a day at today's size, weight and reputation, in thousandths. 0 while the food reserve is too small. */
  perDayPermille: number;
  /** Nobody comes: the depots hold fewer days of food than newcomers ask for. */
  lowReserve?: true;
}

/** The player's fed share and growth weight, all in integers. */
function growthInfo(s: PopulationState, ctx: Ctx): GrowthInfo {
  const cfg = ctx.config;
  const settlers = townSize(s);
  const food = foodInfo(s, ctx);
  const hungry = Math.min(food.hungryWorkers + food.unfed, settlers);
  // Permille, so the weight steps smoothly with one settler in a big town.
  const fed = settlers > 0 ? Math.floor(((settlers - hungry) * 1000) / settlers) : 1000;
  const full = cfg.growthFedFullPercent * 10;
  const zero = cfg.growthFedZeroPercent * 10;
  const weight =
    fed >= full ? 1000 : fed <= zero || full <= zero ? 0 : Math.floor(((fed - zero) * 1000) / (full - zero));
  const base = cfg.growthFlatPermille + settlers * cfg.growthPerSettlerPermille;
  const lowReserve = food.reserveDays > 0 && food.days < food.reserveDays;
  const renown = reputation(s, cfg).percent;
  return {
    settlers,
    hungry,
    fedPercent: Math.floor(fed / 10),
    weightPercent: Math.floor(weight / 10),
    perDayPermille: lowReserve ? 0 : Math.floor((base * weight * renown) / 100_000),
    ...(lowReserve ? { lowReserve } : {}),
  };
}

/** The share of a network's settlers its best lived-in home wants clothed, in percent; 0 = none does. */
function clothedNeed(s: PopulationState, network: number, ctx: Ctx): number {
  const { clothedPercent } = ctx.config.homeNeeds;
  let need = 0;
  for (let h = 0; h < s.houseLevel.length; h++)
    if (s.houseLevel[h]! > 0 && s.houseNetwork[h] === network && s.houseResidents[h]! > 0)
      need = Math.max(need, clothedPercent[s.houseLevel[h]!] ?? 0);
  return need;
}

/**
 * Newcomers a network can take before too few of its settlers are clothed for
 * its homes: they bring no clothes, and the player can't choose who comes.
 */
function clothesRoom(s: PopulationState, network: number, ctx: Ctx): number {
  const need = ctx.config.arrivalsClothed ? 0 : clothedNeed(s, network, ctx);
  if (need === 0) return Infinity;
  const p = pool(s, network);
  let clothed = p.clothed;
  s.migrantTo.forEach((to, i) => {
    if (to === network) clothed += s.migrantClothed[i]!;
  });
  return Math.max(0, Math.floor((clothed * 100) / need) - p.pop - p.incoming);
}

/**
 * The network newcomers go to, or -1: the roomiest without a shortage, else
 * the roomiest whose homes have what they need. `most`: as for `roomiest`.
 */
function newcomersTo(s: PopulationState, most?: (network: number) => number): number {
  const to = roomiest(s, -1, shortOf, most);
  return to >= 0 ? to : roomiest(s, -1, homesShort, most);
}

/**
 * Growth, per player: the flat part plus a part per settler, times the growth
 * weight from how many settlers are fed, times the town's reputation; nobody
 * comes while the food reserve is too small. Newcomers go to the network with the
 * most free homes and no shortage, else to the roomiest one without a cold
 * home. Nobody comes while no network qualifies. They arrive at the HQ and
 * walk on. With rising needs the town never grows past what its homes allow,
 * nor faster than its better homes can clothe people.
 */
function grow(s: PopulationState, ctx: Ctx): void {
  const cfg = ctx.config;
  const most = (n: number) => clothesRoom(s, n, ctx);
  const to = newcomersTo(s, most);
  // Beds past the limit on plain homes stay empty.
  const { usable } = townBeds(bedsByLevel(s, ctx), limitsNow(cfg.homeNeeds, s.milestones));
  const townRoom = usable - townSize(s);
  if (to < 0 || townRoom <= 0) {
    s.growthAcc = 0;
    return;
  }
  s.growthAcc += growthInfo(s, ctx).perDayPermille;
  const whole = Math.floor(s.growthAcc / 1000);
  s.growthAcc -= whole * 1000;
  const p = pool(s, to);
  const arrivals = Math.min(roomIn(p), townRoom, most(to), whole);
  if (arrivals <= 0) return;
  s.arrivedTotal += arrivals;
  const clothed = cfg.arrivalsClothed ? arrivals : 0;
  const hq = hqHouse(s);
  if (hq < 0 || s.houseNetwork[hq] === to) {
    p.pop += arrivals;
    p.clothed += clothed;
  } else {
    walk(s, hq, to, arrivals, clothed, ctx);
  }
  ctx.emit('population/arrived', { network: to, count: arrivals });
}

/**
 * `total` settlers give up their home in network `n`, `clothed` of them
 * clothed: the workers of `sites` first, then free settlers, other workers,
 * and porters last. Up to `movable` walk to another network with room and no
 * shortage; the rest leave the settlement. Returns how many moved.
 */
function moveOut(
  s: PopulationState,
  n: number,
  total: number,
  clothed: number,
  movable: number,
  sites: number[],
  ctx: Ctx,
): number {
  const p = s.nets.get(n)!;
  const idle = free(p);
  let count = total;
  for (const site of sites) if (count > 0) count -= quit(s, site, count, ctx);
  count -= Math.min(count, idle);
  for (const site of sortedKeys(s.sites).reverse()) {
    if (count === 0) break;
    if (s.sites.get(site)!.network === n) count -= quit(s, site, count, ctx);
  }
  // Whoever is still to go is a porter: refresh sends them out of the depots.
  p.pop -= total;
  p.clothed = Math.max(0, Math.min(p.pop, p.clothed - clothed));

  let moved = 0;
  const home = firstHouse(s, n);
  while (moved < movable && home >= 0) {
    const to = roomiest(s, n);
    if (to < 0) break;
    const k = Math.min(movable - moved, roomIn(pool(s, to)));
    walk(s, home, to, k, Math.floor((k * clothed) / total), ctx);
    moved += k;
  }
  s.leftTotal += total - moved;
  return moved;
}

/**
 * Beds are gone, or no longer count: up to `most` settlers of network `n` who
 * have none move out, those without clothes first. Moving to another network
 * helps only those the town still has a place for. Returns how many left the
 * settlement, which costs it reputation.
 */
function loseBeds(s: PopulationState, n: number, most: number, ctx: Ctx): number {
  const p = pool(s, n);
  const over = overLimit(s, ctx);
  const total = Math.min(most, p.pop, Math.max(over, p.pop - p.capacity));
  if (total <= 0) return 0;
  let town = 0;
  for (const m of sortedKeys(s.nets)) if (m >= 0) town += s.nets.get(m)!.pop;
  const clothed = Math.max(0, total - (p.pop - p.clothed));
  const moved = moveOut(s, n, total, clothed, Math.max(0, total - over), [], ctx);
  const left = total - moved;
  loseReputation(s, { homes: left }, town, ctx);
  ctx.emit('population/left', { network: n, count: left, moved, cold: 0, hungry: 0, homes: left });
  return left;
}

/**
 * Dawn, with rising needs: homes people live in use up what their level needs.
 * One that has gone without for longer than the grace days falls a level, one
 * home at a time, and people without a bed leave.
 */
function homeNeeds(s: PopulationState, ctx: Ctx): void {
  const cfg = ctx.config.homeNeeds;
  const r = needsOf(s, ctx);
  if (!r) return;
  for (let h = 0; h < s.houseLevel.length; h++) {
    r.lacks[h] = 0;
    const level = s.houseLevel[h]!;
    const residents = s.houseResidents[h]!;
    if (level > 0 && residents > 0) {
      const p = pool(s, s.houseNetwork[h]!);
      if (p.clothed * 100 < (cfg.clothedPercent[level] ?? 0) * p.pop) r.lacks[h] = 1;
      cfg.goods.forEach((g, k) => {
        r.credit[k]![h]! -= useOf(g, level, residents);
        while (r.credit[k]![h]! < 0) {
          if (r.stock[k]![h] === 0) {
            // Going without leaves no debt.
            r.credit[k]![h] = 0;
            r.lacks[h]! |= 2 << k;
            break;
          }
          r.stock[k]![h]!--;
          r.credit[k]![h]! += g.days;
        }
      });
    }
    r.days[h] = r.lacks[h] === 0 ? 0 : r.days[h]! + 1;
  }

  if (r.wait > 0) r.wait--;
  const [first] = fallOrder(r);
  if (cfg.falls && r.wait === 0 && first !== undefined && r.days[first]! > cfg.graceDays) {
    dropHouse(s, r, first, ctx);
    r.wait = cfg.fallEveryDays;
  }
  // Better homes torn down or lost: those only they had made room for go too.
  for (;;) {
    const over = overLimit(s, ctx);
    const [n] = sortedKeys(s.nets)
      .filter((m) => m >= 0)
      .sort((a, b) => s.nets.get(b)!.pop - s.nets.get(a)!.pop || a - b);
    if (over === 0 || n === undefined || s.nets.get(n)!.pop === 0) return;
    loseBeds(s, n, over, ctx);
  }
}

/** A home falls one level. */
function dropHouse(s: PopulationState, r: HomeNeedsState, h: number, ctx: Ctx): void {
  const net = ctx.service('network');
  const site = s.houseSite[h]!;
  const beds = capacityOf(s, h, ctx);
  stopUpgrade(s, h, ctx);
  const level = s.houseLevel[h]! - 1;
  r.best[h] = Math.max(r.best[h]!, level + 1);
  s.houseLevel[h] = level;
  r.days[h] = 0;
  r.lacks[h] = 0;
  ctx.config.homeNeeds.goods.forEach((g, k) => {
    if ((g.amount[level] ?? 0) > 0) return;
    net.offer(site, g.good, r.stock[k]![h]!);
    net.withdraw?.(site, g.good, r.out[k]![h]!);
    r.stock[k]![h] = 0;
    r.out[k]![h] = 0;
    r.credit[k]![h] = 0;
  });
  recountCapacity(s, ctx);
  s.houseResidents[h] = Math.min(s.houseResidents[h]!, capacityOf(s, h, ctx));
  const left = loseBeds(s, s.houseNetwork[h]!, beds, ctx);
  ctx.emit('population/homeFell', { house: h, level, left });
}

/**
 * Settlers leave over shortages. Per network, those affected are the
 * residents of cold homes once the network has been cold for the grace days,
 * the workers of workplaces hungry that long, and those the depots have had
 * nothing for that long. A share of them goes each day, the cold at their own
 * pace: hungry workers first, then free settlers, then other workers; porters
 * last. They move to another network with room and no shortage if there is
 * one; the rest leave the settlement, which costs it reputation.
 */
function leave(s: PopulationState, ctx: Ctx): void {
  const cfg = ctx.config;
  const grace = cfg.leaveGraceDays;
  const coldPercent = cfg.coldLeavePercent < 0 ? cfg.leavePercent : cfg.coldLeavePercent;
  let town = 0;
  for (const n of sortedKeys(s.nets)) if (n >= 0) town += s.nets.get(n)!.pop;
  for (const n of sortedKeys(s.nets)) {
    if (n < 0) continue;
    const p = s.nets.get(n)!;
    let cold = 0;
    if (p.coldDays >= grace) {
      for (let h = 0; h < s.houseLevel.length; h++)
        if (s.houseLevel[h] !== REMOVED && s.houseNetwork[h] === n && s.houseShort[h] === 1)
          cold += s.houseResidents[h]!;
    }
    const hungrySites: number[] = [];
    let hungry = 0;
    for (const site of sortedKeys(s.hungry)) {
      const rec = s.sites.get(site);
      if (!rec || rec.network !== n || rec.workers === 0 || s.hungry.get(site)! < grace) continue;
      hungrySites.push(site);
      hungry += rec.workers;
    }
    if ((p.unfedDays ?? 0) >= grace) hungry += p.unfed ?? 0;
    const affected = Math.min(p.pop, cold + hungry);
    if (affected === 0) continue;
    // Someone both cold and hungry counts once, as cold. The two parts add up before rounding.
    const coldOnes = Math.min(cold, affected);
    const share = coldOnes * coldPercent + (affected - coldOnes) * cfg.leavePercent;
    const total = Math.min(affected, Math.max(cfg.leaveMinPerDay, Math.floor(share / 100)));
    const clothed = Math.floor((total * p.clothed) / Math.max(1, p.pop));
    const moved = moveOut(s, n, total, clothed, total, hungrySites, ctx);
    // What they left over, by how much each shortage drove out.
    const byCold = cold * coldPercent;
    const byBoth = byCold + hungry * cfg.leavePercent;
    const overCold = Math.floor(
      byBoth > 0 ? ((total - moved) * byCold) / byBoth : ((total - moved) * cold) / (cold + hungry),
    );
    loseReputation(s, { cold: overCold, hungry: total - moved - overCold }, town, ctx);
    ctx.emit('population/left', {
      network: n,
      count: total - moved,
      moved,
      cold: Math.min(cold, total),
      hungry: Math.min(hungry, total),
    });
  }
}

/** The house with the lowest id in a network, or -1. Migrants walk between these. */
/**
 * Where settlers moving into a network go: its first house, or else its first
 * depot's bunks (an outpost with no house yet). Null if it has neither.
 */
function homeTile(s: PopulationState, network: number): [number, number] | null {
  const h = firstHouse(s, network);
  if (h >= 0) return [s.houseCol[h]!, s.houseRow[h]!];
  for (const site of sortedKeys(s.depots)) {
    const d = s.depots.get(site)!;
    if (d.network === network && d.bunks > 0 && isInt(d.col) && isInt(d.row)) return [d.col, d.row];
  }
  return null;
}

function firstHouse(s: PopulationState, network: number): number {
  for (let h = 0; h < s.houseLevel.length; h++) {
    if (s.houseLevel[h] !== REMOVED && s.houseNetwork[h] === network) return h;
  }
  return -1;
}

/** Settlers of the player's who belong to no network: founding parties and soldiers. */
const outside = (s: PopulationState): number => (s.away ?? 0) + (s.soldiers ?? 0);

/** Soldiers no longer serve. */
function stopServing(s: PopulationState, count: number): void {
  s.soldiers = Math.max(0, (s.soldiers ?? 0) - count);
  if (s.soldiers === 0) delete s.soldiers;
}

/** A founding party's settlers belong to a network again. */
function backFromAway(s: PopulationState, network: number, count: number, clothed: number): void {
  const p = pool(s, network);
  p.pop += count;
  p.clothed += clothed;
  s.away = Math.max(0, (s.away ?? 0) - count);
  if (s.away === 0) delete s.away;
}

/** The HQ: quarters for the first settlers, who arrive with it. `site`: the HQ's own, if it has one. */
function found(s: PopulationState, col: number, row: number, ctx: Ctx, site = -1, rotation?: number): void {
  const { settlers, quarters, clothed } = ctx.config.start;
  const h = addHouse(s, col, row, Math.max(1, quarters), ctx, site, rotation);
  const p = pool(s, s.houseNetwork[h]!);
  p.pop += settlers;
  if (clothed) p.clothed += settlers;
  // They move in at once rather than at the next dawn.
  s.houseResidents[h] = Math.max(0, Math.min(Math.max(1, quarters), p.pop - p.porters));
  recountCapacity(s, ctx);
}

/** The house on a tile, or -1. The HQ's quarters count: they stand on the HQ's tile. */
function houseAt(s: PopulationState, col: number, row: number): number {
  return s.houseLevel.findIndex((l, h) => l !== REMOVED && s.houseCol[h] === col && s.houseRow[h] === row);
}

/** A house is gone, its site already taken care of. */
function forgetHouse(s: PopulationState, h: number, ctx: Ctx): void {
  s.bySite.delete(s.houseSite[h]!);
  s.lost = s.lost?.filter((x) => x !== h);
  s.houseLevel[h] = REMOVED;
  s.houseResidents[h] = 0;
  for (const list of s.fuel) list[h] = 0;
  for (const list of s.fuelOut) list[h] = 0;
  s.cloth[h] = 0;
  s.clothOut[h] = 0;
  s.burnAcc[h] = 0;
  s.upgradeNeed[h] = [];
  if (s.needs) {
    const { stock, out, credit, lacks, days, best } = s.needs;
    for (const list of [...stock, ...out, ...credit, lacks, days, best]) list[h] = 0;
  }
  s.commute.clear();
  recountCapacity(s, ctx);
}

/** A house upgrade's goods, delivered and needed. */
function upgradeGoods(
  s: PopulationState,
  h: number,
  ctx: Ctx,
): Record<string, { have: number; need: number }> {
  const out: Record<string, { have: number; need: number }> = {};
  nextCost(s, h, ctx).forEach((c, i) => {
    if (c.amount <= 0) return;
    const m = (out[c.good] ??= { have: 0, need: 0 });
    m.need += c.amount;
    m.have += c.amount - s.upgradeNeed[h]![i]!;
  });
  return out;
}

/** The milestone an upgrade to `level` still waits for, or undefined. */
function levelWaits(s: PopulationState, level: number, ctx: Ctx): string | undefined {
  const name = ctx.config.levelMilestones[level];
  return name && !s.milestones.includes(name) ? name : undefined;
}

/**
 * What homes of a level need all the time, and the settlers they take the town
 * to from the start and from each milestone that changes it, for the panels.
 */
function levelNeeds(cfg: PopulationConfig, level: number) {
  const { limits, limitsAfter, clothedPercent, goods } = cfg.homeNeeds;
  const later = limits[level]
    ? limitsAfter.flatMap((a) =>
        a.limits[level] ? [{ milestone: a.milestone, limit: a.limits[level] }] : [],
      )
    : [];
  const clothed = clothedPercent[level] ?? 0;
  const uses = goods
    .filter((g) => (g.amount[level] ?? 0) > 0)
    .map((g) => ({ good: g.good, per: g.per, amount: g.amount[level]!, days: g.days }));
  return {
    ...(limits[level] ? { townLimit: limits[level] } : {}),
    ...(later.length > 0 ? { townLimitAfter: later } : {}),
    ...(clothed > 0 ? { clothedPercent: clothed } : {}),
    ...(uses.length > 0 ? { uses } : {}),
  };
}

/** Settlers of a network who are clothed, in percent. */
const clothedShare = (p: NetworkPool): number => (p.pop > 0 ? Math.floor((p.clothed * 100) / p.pop) : 100);

/** What a home needs now, and what of it is missing. */
function needsNow(s: PopulationState, h: number, ctx: Ctx): { needs?: HomeNeedSnapshot[] } {
  const cfg = ctx.config.homeNeeds;
  const level = s.houseLevel[h]!;
  if (level === 0) return {};
  const lacks = s.needs?.lacks[h] ?? 0;
  const needs: HomeNeedSnapshot[] = [];
  const share = cfg.clothedPercent[level] ?? 0;
  if (share > 0) {
    const p = s.nets.get(s.houseNetwork[h]!) ?? newPool();
    const percent = clothedShare(p);
    needs.push({
      good: ctx.config.clothingGood,
      clothed: { percent, need: share },
      missing: (lacks & 1) > 0,
    });
  }
  cfg.goods.forEach((g, k) => {
    if ((g.amount[level] ?? 0) === 0) return;
    const amount = useOf(g, level, s.houseResidents[h]!);
    const stock = s.needs?.stock[k]?.[h] ?? 0;
    needs.push({ good: g.good, uses: { amount, days: g.days, stock }, missing: (lacks & (2 << k)) > 0 });
  });
  return needs.length > 0 ? { needs } : {};
}

function townHomes(s: PopulationState, falls: number[], ctx: Ctx): TownHomesInfo {
  const cfg = ctx.config.homeNeeds;
  const limits = limitsNow(cfg, s.milestones);
  const beds = townBeds(bedsByLevel(s, ctx), limits);
  const lacks = (s.needs?.lacks ?? []).filter((v) => v > 0);
  const all = lacks.reduce((a, v) => a | v, 0);
  const settlers = townSize(s);
  const clothesWait =
    settlers < beds.usable && newcomersTo(s) >= 0 && newcomersTo(s, (n) => clothesRoom(s, n, ctx)) < 0;
  return {
    ...beds,
    settlers,
    limit: limits[beds.limitedBy] ?? 0,
    limits,
    wanting: lacks.length,
    missing: [ctx.config.clothingGood, ...cfg.goods.map((g) => g.good)].filter(
      (_, i) => (all & (1 << i)) > 0,
    ),
    ...(falls.length > 0 ? { fallsIn: Math.min(...falls) } : {}),
    ...(clothesWait ? { clothesWait } : {}),
  };
}

/** True while an HQ stands. */
const founded = (s: PopulationState): boolean =>
  s.houseQuarters.some((q, h) => q > 0 && s.houseLevel[h] !== REMOVED);

export const populationModule = defineModule<PopulationState, PopulationConfig>({
  id: 'population',
  needs: ['time', 'seasons', 'world', 'network'],
  provides: ['workforce', 'people', 'homes', 'victims'],
  defaults: POPULATION_DEFAULTS,

  init(ctx) {
    const cfg = ctx.config;
    if (cfg.levels.length === 0) throw new Error('population.levels needs at least one house level');
    for (const level of cfg.levels) {
      if (!isInt(level.capacity) || level.capacity < 1)
        throw new Error('House capacity must be a positive integer');
    }
    const fuelGoods = cfg.fuels.map((f) => f.good);
    if (cfg.winterNeeds && cfg.fuels.length === 0) throw new Error('fuels must list at least one good');
    for (const f of cfg.fuels) {
      if (typeof f.good !== 'string' || !isInt(f.heat) || f.heat < 1)
        throw new Error('Each fuel needs a good and a whole heat of at least 1');
    }
    if (new Set(fuelGoods).size !== fuelGoods.length) throw new Error('fuels lists a good twice');
    if (cfg.clothingWearDays < 1) throw new Error('clothingWearDays must be at least 1');
    if (cfg.refreshTicks < 1) throw new Error('refreshTicks must be at least 1');
    for (let i = 1; i < cfg.penaltySteps.length; i++) {
      if (cfg.penaltySteps[i]!.days < cfg.penaltySteps[i - 1]!.days)
        throw new Error('penaltySteps must be sorted by days');
    }
    const { mealDays, reserveDays, hungerSteps } = cfg.food;
    if (!isInt(mealDays) || mealDays < 1) throw new Error('food.mealDays must be at least 1');
    if (!isInt(reserveDays) || reserveDays < 0) throw new Error('food.reserveDays must be 0 or more');
    for (let i = 1; i < hungerSteps.length; i++)
      if (hungerSteps[i]!.days < hungerSteps[i - 1]!.days)
        throw new Error('food.hungerSteps must be sorted by days');
    for (const [key, v] of Object.entries(cfg.reputation))
      if (!isInt(v) || v < (key === 'lossPoints' ? 0 : 1)) throw new Error(`reputation.${key} is too small`);
    checkHomeNeeds(cfg.homeNeeds);
    if (!isInt(cfg.hqBuilders) || cfg.hqBuilders < 0)
      throw new Error('hqBuilders must be a whole number, 0 or more');
    const s: PopulationState = {
      bSite: [],
      bCol: [],
      bRow: [],
      houseCol: [],
      houseRow: [],
      houseSite: [],
      houseLevel: [],
      houseQuarters: [],
      houseNetwork: [],
      houseResidents: [],
      fuel: cfg.fuels.map(() => []),
      fuelOut: cfg.fuels.map(() => []),
      blockedFuel: [],
      cloth: [],
      clothOut: [],
      burnAcc: [],
      houseShort: [],
      upgradeNeed: [],
      nets: new Map(),
      sites: new Map(),
      depots: new Map(),
      migrantTo: [],
      migrantCount: [],
      migrantClothed: [],
      migrantArrive: [],
      growthAcc: 0,
      hungry: new Map(),
      leftTotal: 0,
      arrivedTotal: 0,
      milestones: [],
      bySite: new Map(),
      commute: new Map(),
    };
    ctx.service('world').addBuildVeto({
      id: 'population/hq',
      priority: 200,
      check: (_col, _row, kind) => (kind === 'hq' && founded(s) ? 'already-founded' : null),
    });
    return s;
  },

  provide: (s, ctx) => ({
    workforce: {
      claim(site, count, first) {
        const net = ctx.service('network');
        const rec = siteRecord(s, site, net);
        syncSite(s, site, rec, net);
        if (rec.network < 0 || count <= 0) return 0;
        const p = pool(s, rec.network);
        // The porter floor first: a depot without porters cuts its whole area
        // off. Above it, workplaces come before more porters, and porters
        // above the floor step down for them (see refresh).
        const reserved = Math.max(0, porterFloor(s, rec.network, ctx) - p.porters);
        // Settlers another site was promised first.
        let kept = 0;
        for (const [other, r] of s.sites)
          if (
            r !== rec &&
            r.network === rec.network &&
            r.first &&
            !(first && goesBefore(s, net, site, other))
          )
            kept += r.first;
        const given = Math.max(0, Math.min(count, free(p) - reserved - kept));
        if (first && given < count) {
          rec.first = count - given;
          rec.firstSince ??= ctx.tick;
        } else if (first) {
          delete rec.first;
          delete rec.firstSince;
        }
        rec.workers += given;
        rec.unmet = count - given;
        p.employed += given;
        return given;
      },
      feedsWorkers(site) {
        const rec = s.sites.get(site);
        if (rec) rec.feeds = true;
      },
      release(site, count) {
        const rec = s.sites.get(site);
        if (!rec) return;
        rec.unmet = 0;
        delete rec.first;
        delete rec.firstSince;
        const n = Math.max(0, Math.min(count, rec.workers));
        rec.workers -= n;
        pool(s, rec.network).employed -= n;
        // Nobody works there any more: forget the site (a removed one would stay forever).
        // A later claim or efficiency call makes a fresh record.
        if (rec.workers === 0 && !rec.hutBuilders && !rec.hqBuilders) s.sites.delete(site);
      },
      claimBuilders(site, count) {
        const net = ctx.service('network');
        const rec = siteRecord(s, site, net);
        syncSite(s, site, rec, net);
        if (rec.network < 0 || count <= 0) return 0;
        const hut = hutCrew(s, rec.network, net);
        const fromHut = Math.max(0, Math.min(count, hut.total - hut.busy));
        if (fromHut > 0) rec.hutBuilders = (rec.hutBuilders ?? 0) + fromHut;
        const hq = hqCrew(s, ctx);
        const fromHq = Math.max(0, Math.min(count - fromHut, hq.total - hq.busy));
        if (fromHq > 0) rec.hqBuilders = (rec.hqBuilders ?? 0) + fromHq;
        const lent = fromHut + fromHq;
        // The site no longer waits for a settler: porters need not keep one free for it.
        if (lent === count) rec.unmet = 0;
        return lent === count ? lent : lent + this.claim(site, count - lent);
      },
      releaseBuilders(site, count) {
        const rec = s.sites.get(site);
        if (!rec) return;
        // Settlers back to the pool first, then the HQ's builders, then the huts'.
        const lent = (rec.hutBuilders ?? 0) + (rec.hqBuilders ?? 0);
        const settlers = Math.max(0, count - lent);
        const hq = Math.min(count - settlers, rec.hqBuilders ?? 0);
        const hut = Math.min(count - settlers - hq, rec.hutBuilders ?? 0);
        if (hq > 0) rec.hqBuilders = rec.hqBuilders! - hq;
        if (hut > 0) rec.hutBuilders = rec.hutBuilders! - hut;
        this.release(site, settlers);
      },
      keepBuilders(site, count) {
        if (count > 0) (s.crews ??= new Map()).set(site, count);
        else s.crews?.delete(site);
      },
      setOut(site, count) {
        const rec = s.sites.get(site);
        const going = Math.max(0, Math.min(count, rec?.workers ?? 0));
        if (!rec || going === 0) return 0;
        const p = pool(s, rec.network);
        const clothed = Math.floor((going * p.clothed) / p.pop);
        this.release(site, going);
        p.pop -= going;
        p.clothed -= clothed;
        s.away = (s.away ?? 0) + going;
        return clothed;
      },
      enlist(site) {
        const rec = s.sites.get(site);
        if (!rec || rec.workers === 0) return null;
        const p = pool(s, rec.network);
        const clothed = p.pop > 0 && p.clothed * 2 >= p.pop ? 1 : 0;
        this.release(site, 1);
        p.pop--;
        p.clothed = Math.min(p.pop, p.clothed - clothed);
        s.soldiers = (s.soldiers ?? 0) + 1;
        return clothed;
      },
      dismiss(site, clothed) {
        stopServing(s, 1);
        const own = ctx.service('network').networkOf(site);
        const hq = hqHouse(s);
        const p = pool(s, own >= 0 || hq < 0 ? own : s.houseNetwork[hq]!);
        p.pop++;
        p.clothed += clothed;
      },
      desert(site) {
        let town = outside(s);
        for (const n of sortedKeys(s.nets)) if (n >= 0) town += s.nets.get(n)!.pop;
        stopServing(s, 1);
        s.leftTotal++;
        loseReputation(s, { hungry: 1 }, town, ctx);
        const network = ctx.service('network').networkOf(site);
        ctx.emit('population/left', { network, count: 1, moved: 0, cold: 0, hungry: 1 });
      },
      die() {
        stopServing(s, 1);
      },
      settle({ site, col, row, beds, count, clothed }) {
        const h = addHouse(s, col, row, Math.max(1, beds), ctx, site);
        backFromAway(s, s.houseNetwork[h]!, count, clothed);
        s.houseResidents[h] = Math.min(Math.max(1, beds), count);
        recountCapacity(s, ctx);
      },
      comeHome(site, count, clothed) {
        const own = ctx.service('network').networkOf(site);
        const hq = hqHouse(s);
        backFromAway(s, own >= 0 || hq < 0 ? own : s.houseNetwork[hq]!, count, clothed);
      },
      efficiency(site, col, row) {
        const rec = siteRecord(s, site, ctx.service('network'));
        if (rec.col !== col || rec.row !== row) {
          rec.col = col;
          rec.row = row;
          s.commute.delete(site);
        }
        let commute = s.commute.get(site);
        if (commute === undefined) {
          commute = commuteOf(s, rec, ctx);
          s.commute.set(site, commute);
        }
        const p = s.nets.get(rec.network);
        const speed = Math.floor(((100 - (p?.penalty ?? 0)) * commute) / 100);
        if (ctx.config.food.hungerSteps.length === 0) return speed;
        const days = rec.feeds ? (s.hungry.get(site) ?? 0) : (p?.unfedDays ?? 0);
        return Math.floor((speed * (100 - hungerSlowdown(days, ctx.config))) / 100);
      },
    } satisfies WorkforceService,
    people: {
      total() {
        let total = 0;
        for (const p of s.nets.values()) total += p.pop;
        for (const c of s.migrantCount) total += c;
        return total + outside(s);
      },
      networks: () => sortedKeys(s.nets).filter((n) => n >= 0 && firstHouse(s, n) >= 0),
      hqPeople() {
        const hq = hqHouse(s);
        return hq < 0 ? -1 : (s.nets.get(s.houseNetwork[hq]!)?.pop ?? 0);
      },
      firewoodPerWinterDay() {
        let burn = 0;
        for (let h = 0; h < s.houseLevel.length; h++) {
          if (s.houseLevel[h] === REMOVED || s.houseResidents[h] === 0) continue;
          burn += burnPerDay(s, h, s.nets.get(s.houseNetwork[h]!) ?? newPool(), ctx);
        }
        return ctx.config.winterNeeds ? Math.ceil(burn / 100) : 0;
      },
      food() {
        if (!ctx.config.food.depotMeals) return null;
        const { stock, days, hungryWorkers, unfed } = foodInfo(s, ctx);
        return { stock, days, hungry: hungryWorkers + unfed };
      },
      working() {
        let working = 0;
        for (const p of s.nets.values()) working += p.employed;
        return working + (s.away ?? 0);
      },
      heatingFuel() {
        const net = ctx.service('network');
        let heat = 0;
        for (let h = 0; h < s.houseLevel.length; h++)
          if (s.houseLevel[h] !== REMOVED) heat += heatIn(s, h, ctx.config);
        const networks = sortedKeys(s.nets).filter((n) => n >= 0 && firstHouse(s, n) >= 0);
        for (const n of networks) heat += stockHeat(s, n, net, ctx.config);
        return Math.floor(heat / 100);
      },
    } satisfies PeopleService,
    homes: {
      housesByLevel() {
        const out = ctx.config.levels.map(() => 0);
        for (let h = 0; h < s.houseLevel.length; h++)
          if (s.houseLevel[h] !== REMOVED && s.houseQuarters[h] === 0) out[s.houseLevel[h]!]!++;
        return out;
      },
      hqNetwork() {
        const hq = hqHouse(s);
        return hq < 0 ? -1 : s.houseNetwork[hq]!;
      },
      nextMeals(network, good) {
        const { depotMeals, goods } = ctx.config.food;
        return depotMeals && goods.includes(good) ? mealsDue(s, network, ctx).meals : 0;
      },
    } satisfies HomesService,
    victims: {
      kill(col, row) {
        let killed = 0;
        let town = 0;
        for (const n of sortedKeys(s.nets)) if (n >= 0) town += s.nets.get(n)!.pop;
        for (const site of sortedKeys(s.sites)) {
          const rec = s.sites.get(site)!;
          if (rec.col !== col || rec.row !== row || rec.network < 0) continue;
          const p = pool(s, rec.network);
          const k = quit(s, site, rec.workers, ctx);
          p.clothed -= Math.floor((k * p.clothed) / Math.max(1, p.pop));
          p.pop -= k;
          killed += k;
        }
        loseReputation(s, { killed }, town, ctx);
        if (killed > 0) ctx.emit('population/killed', { count: killed });
        return killed;
      },
    } satisfies VictimsService,
  }),

  tick(s, ctx) {
    if (s.migrantTo.length > 0) {
      for (let i = s.migrantTo.length - 1; i >= 0; i--) {
        if (s.migrantArrive[i]! > ctx.tick) continue;
        const p = pool(s, s.migrantTo[i]!);
        p.pop += s.migrantCount[i]!;
        p.clothed += s.migrantClothed[i]!;
        p.incoming -= s.migrantCount[i]!;
        s.migrantTo.splice(i, 1);
        s.migrantCount.splice(i, 1);
        s.migrantClothed.splice(i, 1);
        s.migrantArrive.splice(i, 1);
      }
    }
    if (ctx.tick % ctx.config.refreshTicks === 0) refresh(s, ctx);
  },

  commands: {
    /** { col, row } — the HQ: quarters for the first settlers, who arrive with it. */
    'population/found'(s, d, ctx) {
      if (!isObj(d) || !isInt(d['col']) || !isInt(d['row'])) return;
      const rotation = rotationOf(d);
      if (rotation === null) return;
      if (!ctx.service('world').permitBuild(d['col'], d['row'], 'hq', undefined, rotation)) return;
      found(s, d['col'], d['row'], ctx, -1, rotation);
    },

    /** { col, row } — a finished level-0 house. */
    'population/placeHouse'(s, d, ctx) {
      if (!isObj(d) || !isInt(d['col']) || !isInt(d['row'])) return;
      const rotation = rotationOf(d);
      if (rotation === null) return;
      if (!ctx.service('world').permitBuild(d['col'], d['row'], 'house', undefined, rotation)) return;
      if (ctx.config.constructHouses) {
        // A construction site first: it becomes a house once 'construction/finished' says so.
        const site = ctx.service('network').addSite(d['col'], d['row'], rotation);
        s.bSite.push(site);
        s.bCol.push(d['col']);
        s.bRow.push(d['row']);
        ctx.emit('construction/start', { site, kind: 'house', col: d['col'], row: d['row'] });
        return;
      }
      addHouse(s, d['col'], d['row'], 0, ctx, -1, rotation);
      recountCapacity(s, ctx);
    },

    /** { id } — start upgrading a house to the next level. Its goods are requested from the network. */
    'population/upgradeHouse'(s, d, ctx) {
      if (!isObj(d) || !alive(s, d['id'])) return;
      const h = d['id'];
      const next = s.houseLevel[h]! + 1;
      if (s.houseQuarters[h]! > 0 || next >= ctx.config.levels.length || s.upgradeNeed[h]!.length > 0) return;
      if (levelWaits(s, next, ctx) !== undefined) return;
      const cost = nextCost(s, h, ctx);
      if (!cost.some((c) => c.amount > 0)) return raiseHouse(s, h, ctx);
      s.upgradeNeed[h] = cost.map((c) => Math.max(0, c.amount));
      const net = ctx.service('network');
      for (const c of cost) if (c.amount > 0) net.request(s.houseSite[h]!, c.good, c.amount);
    },

    /**
     * { id } — stop a house upgrade that waits for goods. What has come goes
     * back out as a pile for porters; what nobody is bringing yet is no longer
     * asked for. Fuel and cloth still come, for the home.
     */
    'population/cancelHouseUpgrade'(s, d, ctx) {
      if (!isObj(d) || !alive(s, d['id'])) return;
      stopUpgrade(s, d['id'], ctx);
    },

    /**
     * { id } — residents without another home leave at the next day; goods in
     * the house are lost. The HQ's quarters stay. Tearing down a home that goes
     * without is no way around its fall: its people leave as they would have.
     */
    'population/removeHouse'(s, d, ctx) {
      if (!isObj(d) || !alive(s, d['id']) || s.houseQuarters[d['id']]! > 0) return;
      const h = d['id'];
      const beds = capacityOf(s, h, ctx);
      const wanting = (s.needs?.days[h] ?? 0) > 0;
      ctx.service('network').removeSite(s.houseSite[h]!);
      forgetHouse(s, h, ctx);
      if (wanting) loseBeds(s, s.houseNetwork[h]!, beds, ctx);
    },

    /** { network, good, blocked } — e.g. "homes here burn no charcoal". Fuel already in a house still burns. */
    'population/blockFuel'(s, d, ctx) {
      if (!isObj(d) || !isInt(d['network']) || d['network'] < 0 || typeof d['good'] !== 'string') return;
      if (!ctx.config.fuels.some((f) => f.good === d['good'])) return;
      const key = blockKey(d['network'], d['good']);
      const at = s.blockedFuel.indexOf(key);
      if (d['blocked'] === true && at < 0) {
        s.blockedFuel.push(key);
        s.blockedFuel.sort();
      } else if (d['blocked'] === false && at >= 0) s.blockedFuel.splice(at, 1);
    },

    /** { from, to, count } — free settlers walk to another network that has free homes or depot bunks. */
    'population/migrate'(s, d, ctx) {
      if (!isObj(d) || !isInt(d['from']) || !isInt(d['to']) || !isInt(d['count'])) return;
      const from = s.nets.get(d['from']);
      const to = s.nets.get(d['to']);
      if (!from || !to || d['from'] === d['to'] || d['to'] < 0) return;
      const a = firstHouse(s, d['from']);
      if (a < 0 || !homeTile(s, d['to'])) return;
      const count = Math.min(d['count'], free(from), roomIn(to));
      if (count <= 0) return;
      const clothed = Math.floor((count * from.clothed) / from.pop);
      from.pop -= count;
      from.clothed -= clothed;
      walk(s, a, d['to'], count, clothed, ctx);
    },
  },

  console: {
    house: {
      help: 'Place a finished level-0 house',
      usage: '<col> <row> [rotation 0..5]',
      command: 'population/placeHouse',
      parse: placeArgs,
    },
    'upgrade-house': {
      help: 'Start upgrading a house to the next level',
      usage: '<id>',
      command: 'population/upgradeHouse',
      parse: (args) => (maxArgs(args, 1), { id: intArg(args, 0, 'id') }),
    },
    'cancel-upgrade-house': {
      help: 'Stop a house upgrade that waits for goods; what has come goes back out as a pile',
      usage: '<id>',
      command: 'population/cancelHouseUpgrade',
      parse: (args) => (maxArgs(args, 1), { id: intArg(args, 0, 'id') }),
    },
    'remove-house': {
      help: 'Remove a house (residents without another home leave)',
      usage: '<id>',
      command: 'population/removeHouse',
      parse: (args) => (maxArgs(args, 1), { id: intArg(args, 0, 'id') }),
    },
    'block-fuel': {
      help: 'Block or unblock a fuel for homes in a network',
      usage: '<good> <on|off> [network=0]',
      command: 'population/blockFuel',
      parse(args) {
        maxArgs(args, 3);
        const flag = wordArg(args, 1, 'on|off');
        if (flag !== 'on' && flag !== 'off') throw new Error('Second argument must be on or off');
        return {
          good: wordArg(args, 0, 'good'),
          blocked: flag === 'on',
          network: intArg(args, 2, 'network', 0),
        };
      },
    },
    migrate: {
      help: 'Walk free settlers to another network that has free homes',
      usage: '<from network> <to network> <count>',
      command: 'population/migrate',
      parse: (args) => (
        maxArgs(args, 3),
        { from: intArg(args, 0, 'from'), to: intArg(args, 1, 'to'), count: intArg(args, 2, 'count') }
      ),
    },
  },

  queries: {
    houses: {
      help: 'List houses: level, residents, fuel, cold; then houses still being built',
      run: (s, args, ctx): (HouseSnapshot | HouseSite)[] => {
        maxArgs(args, 0);
        const sites: HouseSite[] = [];
        for (let b = 0; b < s.bSite.length; b++)
          if (s.bSite[b]! >= 0)
            sites.push({ site: s.bSite[b]!, col: s.bCol[b]!, row: s.bRow[b]!, built: false });
        return [...(populationModule.snapshot!(s, ctx) as PopulationSnapshot).houses, ...sites];
      },
    },
    'house-levels': {
      help: 'House levels: capacity, firewood per day, what reaching each costs, uses up and waits for',
      run: (_s, args, ctx) => (
        maxArgs(args, 0),
        ctx.config.levels.map((l, i) => ({
          capacity: l.capacity,
          firewoodPerDay: l.firewoodPerDay,
          upgradeCost: l.upgradeCost.filter((c) => c.amount > 0).map((c) => ({ ...c })),
          ...levelNeeds(ctx.config, i),
          ...(ctx.config.levelMilestones[i] ? { needs: ctx.config.levelMilestones[i] } : {}),
        }))
      ),
    },
    population: {
      help: 'Per network: population, capacity, free and employed settlers, porters, cold',
      stat: true,
      run: (s, args, ctx): NetworkSnapshot[] => (
        maxArgs(args, 0),
        (populationModule.snapshot!(s, ctx) as PopulationSnapshot).networks
      ),
    },
  },

  on: {
    'unlocks/milestone'(s, { name }, ctx) {
      // Only milestones a house level or a limit waits for: without any, nothing is kept or hashed.
      const { levelMilestones, homeNeeds } = ctx.config;
      const waited =
        levelMilestones.includes(name) || homeNeeds.limitsAfter.some((a) => a.milestone === name);
      if (waited && !s.milestones.includes(name)) {
        s.milestones.push(name);
        s.milestones.sort();
      }
    },
    'settlement/founded'(s, { site, col, row }, ctx) {
      if (!founded(s)) found(s, col, row, ctx, site);
    },
    'construction/cancel'(s, { site }) {
      const b = s.bSite.indexOf(site);
      if (b >= 0) s.bSite[b] = -1;
    },
    'construction/finished'(s, { site }, ctx) {
      const b = s.bSite.indexOf(site);
      if (b < 0) return;
      s.bSite[b] = -1;
      addHouse(s, s.bCol[b]!, s.bRow[b]!, 0, ctx, site);
      recountCapacity(s, ctx);
    },
    'territory/lost'(s, { col, row }, ctx) {
      const h = houseAt(s, col, row);
      const home = h >= 0 || [...s.depots.values()].some((d) => d.col === col && d.row === row);
      if (!home) return;
      if (h >= 0) {
        s.lost = [...(s.lost ?? []).filter((x) => x !== h), h].sort((a, b) => a - b);
        s.houseResidents[h] = 0;
        recountCapacity(s, ctx);
      }
      s.homeless = { col, row, dawns: 2 };
    },
    'territory/regained'(s, { col, row }, ctx) {
      const h = houseAt(s, col, row);
      if (h < 0) return;
      s.lost = s.lost?.filter((x) => x !== h);
      recountCapacity(s, ctx);
    },
    'territory/ruined'(s, { col, row }, ctx) {
      const h = houseAt(s, col, row);
      if (h < 0) return;
      const net = ctx.service('network');
      const site = s.houseSite[h]!;
      ctx.config.fuels.forEach((f, k) => net.offer(site, f.good, s.fuel[k]?.[h] ?? 0));
      net.offer(site, ctx.config.clothingGood, s.cloth[h]!);
      ctx.config.homeNeeds.goods.forEach((g, k) => net.offer(site, g.good, s.needs?.stock[k]?.[h] ?? 0));
      if (s.upgradeNeed[h]!.length > 0)
        nextCost(s, h, ctx).forEach((c, i) =>
          net.offer(site, c.good, Math.max(0, c.amount) - s.upgradeNeed[h]![i]!),
        );
      ctx.emit('construction/demolished', { site, kind: 'house' });
      forgetHouse(s, h, ctx);
    },
    /** A trading post was torn down: its quarters go with it, and the people move on. */
    'network/depotRemoved'(s, { site }, ctx) {
      const h = s.bySite.get(site);
      if (h === undefined) return;
      s.homeless = { col: s.houseCol[h]!, row: s.houseRow[h]!, dawns: 2 };
      forgetHouse(s, h, ctx);
    },
    'network/delivered'(s, { site, good, amount }, ctx) {
      const h = s.bySite.get(site);
      if (h === undefined) return;
      const cfg = ctx.config;
      let left = amount;
      // Upgrade goods first. A home need in the cost (cloth) was asked for
      // twice, once for each, so the rest still arrive for the home.
      if (s.upgradeNeed[h]!.length > 0) {
        const cost = nextCost(s, h, ctx);
        const need = s.upgradeNeed[h]!;
        for (let i = 0; i < cost.length && left > 0; i++) {
          if (cost[i]!.good !== good) continue;
          const n = Math.min(left, need[i]!);
          need[i]! -= n;
          left -= n;
        }
        if (need.every((n) => n === 0)) raiseHouse(s, h, ctx);
      }
      if (left === 0) return;
      const k = cfg.fuels.findIndex((f) => f.good === good);
      if (k >= 0) {
        s.fuel[k]![h]! += left;
        s.fuelOut[k]![h] = Math.max(0, s.fuelOut[k]![h]! - left);
      } else if (good === cfg.clothingGood) {
        s.cloth[h]! += left;
        s.clothOut[h] = Math.max(0, s.clothOut[h]! - left);
      } else {
        const needs = needsOf(s, ctx);
        const i = cfg.homeNeeds.goods.findIndex(
          (g) => g.good === good && s.houseQuarters[h] === 0 && (g.amount[s.houseLevel[h]!] ?? 0) > 0,
        );
        if (needs && i >= 0) {
          needs.stock[i]![h]! += left;
          needs.out[i]![h] = Math.max(0, needs.out[i]![h]! - left);
          return;
        }
        // Late goods for a cancelled upgrade: back out as a pile, not lost.
        ctx.service('network').offer(site, good, left);
      }
    },

    'workforce/depotBunks'(s, { site, bunks, col, row, first, urgent }, ctx) {
      const d = s.depots.get(site) ?? {
        network: ctx.service('network').networkOf(site),
        bunks: 0,
        porters: 0,
      };
      d.bunks = Math.max(0, bunks);
      if (isInt(col) && isInt(row)) {
        d.col = col;
        d.row = row;
      }
      if (first) d.first = true;
      else delete d.first;
      if (urgent) d.urgent = true;
      else delete d.urgent;
      s.depots.set(site, d);
      if (d.bunks === 0 && d.porters > 0) {
        pool(s, d.network).porters -= d.porters;
        d.porters = 0;
        ctx.emit('workforce/porters', { site, porters: 0 });
      }
      if (d.bunks === 0) s.depots.delete(site);
    },

    'workforce/hungry'(s, { site, hungry }) {
      if (!hungry) s.hungry.delete(site);
      else if (!s.hungry.has(site)) s.hungry.set(site, 0);
    },

    'time/dayStarted'(s, _day, ctx) {
      newDay(s, ctx);
    },
  },

  hash(s, h) {
    h.u32(s.houseLevel.length);
    for (const list of [s.bSite, s.bCol, s.bRow]) {
      h.u32(list.length);
      for (const v of list) h.i32(v);
    }
    for (const list of [
      s.houseCol,
      s.houseRow,
      s.houseSite,
      s.houseLevel,
      s.houseQuarters,
      s.houseNetwork,
      s.houseResidents,
      s.fuel[0] ?? [],
      s.fuelOut[0] ?? [],
      s.cloth,
      s.clothOut,
      s.burnAcc,
      s.houseShort,
    ]) {
      for (const v of list) h.i32(v);
    }
    for (const need of s.upgradeNeed) {
      h.u32(need.length);
      for (const v of need) h.i32(v);
    }
    const nets = sortedKeys(s.nets);
    h.u32(nets.length);
    for (const n of nets) {
      const p = s.nets.get(n)!;
      h.i32(n)
        .i32(p.pop)
        .i32(p.clothed)
        .i32(p.employed)
        .i32(p.porters)
        .i32(p.incoming)
        .i32(p.wearAcc)
        .i32(p.coldDays)
        .i32(p.capacity)
        .i32(p.occupiedHouses)
        .i32(p.shortHouses)
        .i32(p.penalty);
    }
    const sites = sortedKeys(s.sites);
    h.u32(sites.length);
    for (const site of sites) {
      const r = s.sites.get(site)!;
      h.i32(site).i32(r.network).i32(r.workers).i32(r.unmet).i32(r.col).i32(r.row);
    }
    const depots = sortedKeys(s.depots);
    h.u32(depots.length);
    for (const site of depots) {
      const r = s.depots.get(site)!;
      h.i32(site).i32(r.network).i32(r.bunks).i32(r.porters);
    }
    // Only games with an HQ, so the rest keep their hashes.
    const first = depots.filter((site) => s.depots.get(site)!.first);
    if (first.length > 0) {
      h.string('first').u32(first.length);
      for (const site of first) h.i32(site);
    }
    // Only games where the player marked something First.
    const urgent = depots.filter((site) => s.depots.get(site)!.urgent);
    if (urgent.length > 0 || s.lent) {
      h.string('urgent').u32(urgent.length);
      for (const site of urgent) h.i32(site);
      h.u32(s.lent?.length ?? 0);
      for (const l of s.lent ?? []) h.i32(l.to).i32(l.from);
    }
    h.i32(s.growthAcc).i32(s.leftTotal).i32(s.arrivedTotal);
    const hungry = sortedKeys(s.hungry);
    h.u32(hungry.length);
    for (const site of hungry) h.i32(site).i32(s.hungry.get(site)!);
    h.u32(s.migrantTo.length);
    for (let i = 0; i < s.migrantTo.length; i++) {
      h.i32(s.migrantTo[i]!).i32(s.migrantCount[i]!).i32(s.migrantClothed[i]!).i32(s.migrantArrive[i]!);
    }
    // Fuels past the first, and blocks, only once there are any: firewood-only games hash as before.
    for (let k = 1; k < s.fuel.length; k++) {
      if (!s.fuel[k]!.some((v) => v !== 0) && !s.fuelOut[k]!.some((v) => v !== 0)) continue;
      h.u32(k);
      for (const v of s.fuel[k]!) h.i32(v);
      for (const v of s.fuelOut[k]!) h.i32(v);
    }
    if (s.blockedFuel.length > 0) {
      h.u32(s.blockedFuel.length);
      for (const key of s.blockedFuel) h.string(key);
    }
    // Only games with level milestones (the eras mod) have any: others hash as before.
    if (s.milestones.length > 0) {
      h.u32(s.milestones.length);
      for (const m of s.milestones) h.string(m);
    }
    // Only while a founding party is out.
    if (s.away) h.string('away').i32(s.away);
    if (s.soldiers) h.string('soldiers').i32(s.soldiers);
    // Only games where people eat from the depots, or have left over hunger or cold.
    const fed = sites.filter((site) => s.sites.get(site)!.feeds);
    if (fed.length > 0) h.string('feeds').u32(fed.length);
    for (const site of fed) h.i32(site);
    for (const n of nets) {
      const p = s.nets.get(n)!;
      if (p.mealAcc === undefined) continue;
      h.string('meals')
        .i32(n)
        .i32(p.mealAcc)
        .i32(p.unfed ?? 0)
        .i32(p.unfedDays ?? 0);
    }
    if (s.losses) {
      h.string('losses').u32(s.losses.length);
      for (const l of s.losses) h.i32(l.left).i32(l.cold).i32(l.hungry).i32(l.cost);
      if (s.losses.some((l) => l.homes)) for (const l of s.losses) h.i32(l.homes ?? 0);
      if (s.losses.some((l) => l.killed)) {
        h.string('killed');
        for (const l of s.losses) h.i32(l.killed ?? 0);
      }
    }
    if (s.needs) {
      const { stock, out, credit, lacks, days, best, wait } = s.needs;
      h.string('needs').i32(wait);
      for (const list of [...stock, ...out, ...credit, lacks, days, best]) {
        h.u32(list.length);
        for (const v of list) h.i32(v);
      }
    }
    // Settlers kept for a founding party.
    const promised = sites.filter((site) => s.sites.get(site)!.first);
    if (promised.length > 0) h.string('promised').u32(promised.length);
    for (const site of promised) h.i32(site).i32(s.sites.get(site)!.first!);
    const since = promised.filter((site) => s.sites.get(site)!.firstSince !== undefined);
    if (since.length > 0) {
      h.string('since');
      for (const site of since) h.i32(site).i32(s.sites.get(site)!.firstSince!);
    }
    // Only games that lost land.
    if (s.lost && s.lost.length > 0) {
      h.string('lost').u32(s.lost.length);
      for (const id of s.lost) h.i32(id);
    }
    if (s.homeless) h.string('homeless').i32(s.homeless.col).i32(s.homeless.row).i32(s.homeless.dawns);
    // Builders lent by the HQ and huts, and the huts, only once there are any.
    const lent = sites.filter((site) => s.sites.get(site)!.hutBuilders || s.sites.get(site)!.hqBuilders);
    const crews = sortedKeys(s.crews ?? new Map<number, number>());
    if (lent.length > 0 || crews.length > 0) {
      h.string('builders').u32(lent.length);
      for (const site of lent) {
        const r = s.sites.get(site)!;
        h.i32(site)
          .i32(r.hutBuilders ?? 0)
          .i32(r.hqBuilders ?? 0);
      }
      h.u32(crews.length);
      for (const site of crews) h.i32(site).i32(s.crews!.get(site)!);
    }
  },

  snapshot(s, ctx): PopulationSnapshot {
    const net = ctx.service('network');
    const falls = s.needs ? fallForecast(s.needs, ctx.config.homeNeeds) : new Map<number, number>();
    const houses: HouseSnapshot[] = [];
    const burn = new Map<number, number>();
    const have = new Map<number, number>();
    for (let h = 0; h < s.houseLevel.length; h++) {
      if (s.houseLevel[h] === REMOVED) continue;
      const n = s.houseNetwork[h]!;
      const p = s.nets.get(n) ?? newPool();
      if (s.houseResidents[h]! > 0) burn.set(n, (burn.get(n) ?? 0) + burnPerDay(s, h, p, ctx));
      const heat = heatIn(s, h, ctx.config);
      have.set(n, (have.get(n) ?? 0) + heat);
      const fuel: { good: string; amount: number }[] = [];
      ctx.config.fuels.forEach((f, k) => {
        if (s.fuel[k]![h]! > 0) fuel.push({ good: f.good, amount: s.fuel[k]![h]! });
      });
      houses.push({
        id: h,
        col: s.houseCol[h]!,
        row: s.houseRow[h]!,
        level: s.houseLevel[h]!,
        quarters: s.houseQuarters[h]! > 0,
        network: n,
        residents: s.houseResidents[h]!,
        capacity: capacityOf(s, h, ctx),
        firewood: Math.floor(heat / 100),
        fuel,
        cold: s.houseShort[h] === 1,
        ...(s.lost?.includes(h) ? { lost: true } : {}),
        upgrading: s.upgradeNeed[h]!.length > 0,
        ...(s.upgradeNeed[h]!.length > 0 ? { upgradeGoods: upgradeGoods(s, h, ctx) } : {}),
        ...(s.houseQuarters[h] === 0 && levelWaits(s, s.houseLevel[h]! + 1, ctx)
          ? { nextNeeds: levelWaits(s, s.houseLevel[h]! + 1, ctx)! }
          : {}),
        ...needsNow(s, h, ctx),
        ...(falls.has(h) ? { fallsIn: falls.get(h)! } : {}),
        ...((s.needs?.best[h] ?? 0) > s.houseLevel[h]!
          ? { restoreCost: nextCost(s, h, ctx).map((c) => ({ ...c })) }
          : {}),
      });
    }
    const networks = sortedKeys(s.nets).map((n): NetworkSnapshot => {
      const p = s.nets.get(n)!;
      const crew = hutCrew(s, n, net);
      return {
        network: n,
        pop: p.pop,
        capacity: p.capacity,
        free: free(p),
        employed: p.employed,
        porters: p.porters,
        clothed: p.clothed,
        incoming: p.incoming,
        coldDays: p.coldDays,
        penaltyPercent: p.penalty,
        coldHouses: p.shortHouses,
        firewoodPerWinterDay: Math.ceil((burn.get(n) ?? 0) / 100),
        firewoodHave: Math.floor(
          ((have.get(n) ?? 0) + (n >= 0 ? stockHeat(s, n, net, ctx.config) : 0)) / 100,
        ),
        ...(ctx.config.food.depotMeals && n >= 0
          ? {
              food: {
                stock: foodIn(n, ctx),
                days: foodDays(foodIn(n, ctx), p.pop, ctx.config),
                unfed: p.unfed ?? 0,
                unfedDays: p.unfedDays ?? 0,
              },
            }
          : {}),
        ...(n >= 0 && roomIn(p) > 0 && !homesShort(s, n) && clothesRoom(s, n, ctx) === 0
          ? { clothesWait: { percent: clothedShare(p), need: clothedNeed(s, n, ctx) } }
          : {}),
        ...(crew.total > 0 ? { builders: crew } : {}),
      };
    });
    const building: { col: number; row: number }[] = [];
    for (let b = 0; b < s.bSite.length; b++)
      if (s.bSite[b]! >= 0) building.push({ col: s.bCol[b]!, row: s.bRow[b]! });
    const hq = hqCrew(s, ctx);
    return {
      networks,
      houses,
      building,
      ...(hq.total > 0 ? { hqBuilders: hq } : {}),
      growth: growthInfo(s, ctx),
      ...(ctx.config.food.depotMeals ? { food: foodInfo(s, ctx) } : {}),
      ...(needsOn(ctx.config.homeNeeds) ? { homes: townHomes(s, [...falls.values()], ctx) } : {}),
      ...(ctx.config.reputation.lossPoints > 0 ? { reputation: reputation(s, ctx.config) } : {}),
    };
  },
});
