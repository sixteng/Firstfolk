import { defineModule, isObj, maxArgs, wordArg, type Hasher, type ModuleContext } from '@game/sim';
import type { NetworkService } from '@game/production';
import type {} from '@game/time';

/** A good (or a few) the settlement lives on, watched for how long it lasts. */
export interface Supply {
  id: string;
  /** For the player: "Tools", "Firewood", … */
  name: string;
  /** Goods that count, summed over every network's stock. */
  goods: string[];
  /**
   * "firewood": the stock is every fuel homes may burn, in depots and homes,
   * counted in firewood (`goods` is ignored), and days left are the winter
   * days it heats today's homes. "food": the food people eat, and the days it
   * lasts everyone (`goods` only where people don't eat from the depots).
   * Otherwise days left follow the stock's daily trend.
   */
  forecast?: 'firewood' | 'food';
  /** Warn below this many days instead of `warnDays`. */
  warnDays?: number;
  /** Warn only in these seasons (all seasons when empty). */
  seasons?: string[];
}

/** Every number here is a setting, for difficulty presets and the Advanced new-game screen. */
export interface OutcomeConfig {
  /** Off: a sandbox game; warnings still show, but the settlement never falls. */
  defeat: boolean;
  /** Defeat once fewer settlers than this are left (on the road included). */
  minPopulation: number;
  /** Defeat once nobody has lived in the HQ's network for this many days in a row. */
  hqEmptyDays: number;
  /**
   * Defeat once people have gone hungry, with nobody at work anywhere, for this
   * many days in a row: the town can't feed itself again. 0 = never.
   */
  stalledDays: number;
  /** Warn when a supply lasts fewer days than this. */
  warnDays: number;
  /** Days of stock history the trend looks back over. */
  trendDays: number;
  /**
   * Days after founding before a trend counts: until then new workplaces take
   * their first goods out of the stock, which says nothing about its use.
   */
  settleDays: number;
  supplies: Supply[];
}

export const OUTCOME_DEFAULTS: OutcomeConfig = {
  defeat: true,
  minPopulation: 5,
  hqEmptyDays: 8,
  stalledDays: 0,
  warnDays: 8,
  trendDays: 4,
  settleDays: 8,
  supplies: [
    { id: 'tools', name: 'Tools', goods: ['tools', 'wooden-tools'] },
    {
      id: 'firewood',
      name: 'Fuel',
      goods: ['firewood'],
      forecast: 'firewood',
      seasons: ['autumn', 'winter'],
    },
    { id: 'food', name: 'Food', goods: ['bread', 'fish', 'meat', 'preserved-food'] },
  ],
};

/**
 * What outcome reads about the player's settlers. Declared here by its
 * consumer and provided by population.
 */
export interface PeopleService {
  /** Every settler of the player, porters and those on the road included. */
  total(): number;
  /** The player's networks with homes, sorted. */
  networks(): number[];
  /** Settlers living in the HQ's network; -1 while there is no HQ. */
  hqPeople(): number;
  /** Firewood homes burn per winter day at today's size and clothing, in units (rounded up). */
  firewoodPerWinterDay(): number;
  /** Fuel homes may burn, in homes and in the networks' stock, counted in firewood (coal and charcoal last longer). */
  heatingFuel(): number;
  /**
   * Food in the networks' stock, the days it lasts everyone, and how many go
   * without today. Null in games where people don't eat from the depots.
   */
  food(): { stock: number; days: number; hungry: number } | null;
  /** Settlers with a job, porters left out. */
  working(): number;
}

export type DefeatReason = 'population' | 'hq-empty' | 'hq-lost' | 'console' | 'stalled';

export interface SupplySnapshot {
  id: string;
  /** Food everyone eats: `daysLeft` is how long it feeds the whole town. */
  feedsEveryone?: true;
  name: string;
  stock: number;
  /** Days the stock lasts; null while it isn't running down. */
  daysLeft: number | null;
  /** Below the warning line, in a season the supply is watched in. */
  alert: boolean;
  /** Day it first ran out, or null. */
  ranOutDay: number | null;
}

export interface OutcomeSnapshot {
  defeatEnabled: boolean;
  population: number;
  minPopulation: number;
  /** Days in a row nobody lived in the HQ's network, and the limit. */
  hqEmptyDays: number;
  hqEmptyLimit: number;
  /** Days in a row people went hungry with nobody at work, and the limit (0 = none). */
  stalledDays: number;
  stalledLimit: number;
  supplies: SupplySnapshot[];
  /** Settlers who gave up and left the settlement, and why. */
  left: { total: number; cold: number; hungry: number; homes?: number };
  /** Settlers raiders killed at work. Absent while there are none. */
  killed?: number;
  defeat: {
    day: number;
    reason: DefeatReason;
    /** Supplies that ran out, the first one first. */
    ranOut: { id: string; name: string; day: number }[];
  } | null;
}

declare module '@game/sim' {
  interface Services {
    people: PeopleService;
  }
  interface SimEvents {
    /**
     * Population: settlers of `network` gave up over shortages: `count` left
     * the settlement, `moved` walked to another network. `cold` and `hungry`:
     * how many of those affected had a cold home or a hungry workplace.
     * `homes`: all of `count` left because their home fell a level, not over those.
     */
    'population/left': {
      network: number;
      count: number;
      moved: number;
      cold: number;
      hungry: number;
      homes?: number;
    };
    /** Population: raiders killed settlers at their work. */
    'population/killed': { count: number };
    /** The settlement fell. Sent once. */
    'outcome/defeat': { reason: DefeatReason; day: number };
  }
}

const REASONS: readonly DefeatReason[] = ['population', 'hq-empty', 'hq-lost', 'console', 'stalled'];

export interface OutcomeState {
  /** 1 once an HQ has stood: no defeat before the player has placed it. */
  founded: number;
  /** The day the HQ was first seen. Only for what the snapshot shows, so not in the hash. Absent in older saves. */
  foundedDay?: number;
  day: number;
  /** Per supply: its stock at the start of each of the last trendDays + 1 days, oldest first. */
  samples: number[][];
  /** Per supply: days left, -1 while not running down. */
  daysLeft: number[];
  /** Per supply: 1 once it has had stock. */
  hadStock: number[];
  /** Per supply: the day it first ran out, -1 if never. */
  ranOut: number[];
  hqEmpty: number;
  /** Days in a row people went hungry with nobody at work. Absent until the first. */
  stalled?: number;
  leftTotal: number;
  leftCold: number;
  leftHungry: number;
  /** Left because their home fell a level. Absent until the first. */
  leftHomes?: number;
  /** Killed by raiders at work. Absent until the first. */
  killed?: number;
  defeatDay: number;
  /** Index into REASONS, -1 while standing. */
  defeatReason: number;
}

type Ctx = ModuleContext<OutcomeConfig>;

function supplyStock(supply: Supply, ctx: Ctx): number {
  const net: Pick<NetworkService, 'stock'> = ctx.service('network');
  const people = ctx.service('people');
  if (supply.forecast === 'firewood') return people.heatingFuel();
  const food = supply.forecast === 'food' ? people.food() : null;
  if (food) return food.stock;
  let total = 0;
  for (const n of people.networks()) for (const good of supply.goods) total += net.stock(n, good);
  return total;
}

function defeat(s: OutcomeState, reason: DefeatReason, ctx: Ctx): void {
  if (s.defeatReason >= 0) return;
  s.defeatReason = REASONS.indexOf(reason);
  s.defeatDay = s.day;
  ctx.emit('outcome/defeat', { reason, day: s.day });
}

function newDay(s: OutcomeState, day: number, ctx: Ctx): void {
  const cfg = ctx.config;
  const people = ctx.service('people');
  s.day = day;

  cfg.supplies.forEach((supply, i) => {
    const stock = supplyStock(supply, ctx);
    const samples = s.samples[i]!;
    samples.push(stock);
    while (samples.length > cfg.trendDays + 1) samples.shift();
    if (stock > 0) s.hadStock[i] = 1;
    else if (s.hadStock[i] === 1 && s.ranOut[i]! < 0) s.ranOut[i] = day;

    if (supply.forecast === 'firewood') {
      const burn = people.firewoodPerWinterDay();
      s.daysLeft[i] = burn > 0 ? Math.floor(stock / burn) : -1;
      return;
    }
    const food = supply.forecast === 'food' ? people.food() : null;
    if (food) {
      s.daysLeft[i] = food.days;
      return;
    }
    const drop = samples[0]! - stock;
    const days = samples.length - 1;
    if (stock === 0) s.daysLeft[i] = s.hadStock[i] === 1 ? 0 : -1;
    else s.daysLeft[i] = drop > 0 && days > 0 ? Math.floor((stock * days) / drop) : -1;
  });

  const hq = people.hqPeople();
  if (hq >= 0 && s.founded === 0) {
    s.founded = 1;
    s.foundedDay = day;
  }
  if (s.founded === 0 || s.defeatReason >= 0) return;
  s.hqEmpty = hq === 0 ? s.hqEmpty + 1 : 0;
  const stuck = people.working() === 0 && (people.food()?.hungry ?? 0) > 0;
  if (stuck) s.stalled = (s.stalled ?? 0) + 1;
  else delete s.stalled;
  if (!cfg.defeat) return;
  if (hq < 0) defeat(s, 'hq-lost', ctx);
  else if (people.total() < cfg.minPopulation) defeat(s, 'population', ctx);
  else if (s.hqEmpty >= cfg.hqEmptyDays) defeat(s, 'hq-empty', ctx);
  else if (cfg.stalledDays > 0 && (s.stalled ?? 0) >= cfg.stalledDays) defeat(s, 'stalled', ctx);
}

/**
 * How long a supply lasts from what is there now, by the rate the last dawn
 * found (the state keeps the dawn's own numbers); -1 while it isn't running down.
 */
function daysLeftNow(s: OutcomeState, i: number, supply: Supply, stock: number, ctx: Ctx): number {
  const people = ctx.service('people');
  if (supply.forecast === 'firewood') {
    const burn = people.firewoodPerWinterDay();
    return burn > 0 ? Math.floor(stock / burn) : -1;
  }
  const food = supply.forecast === 'food' ? people.food() : null;
  if (food) return food.days;
  if (stock === 0) return s.hadStock[i] === 1 ? 0 : -1;
  if (s.day - (s.foundedDay ?? 0) < ctx.config.settleDays) return -1;
  const samples = s.samples[i]!;
  const days = samples.length - 1;
  const drop = days > 0 ? samples[0]! - samples[days]! : 0;
  return drop > 0 ? Math.floor((stock * days) / drop) : -1;
}

function snapshot(s: OutcomeState, ctx: Ctx): OutcomeSnapshot {
  const food = ctx.service('people').food();
  const cfg = ctx.config;
  const season = ctx.service('time').date().seasonName;
  const people = ctx.service('people');
  const supplies = cfg.supplies.map((supply, i): SupplySnapshot => {
    const stock = supplyStock(supply, ctx);
    const left = daysLeftNow(s, i, supply, stock, ctx);
    const line = supply.warnDays ?? cfg.warnDays;
    const watched = !supply.seasons || supply.seasons.length === 0 || supply.seasons.includes(season);
    return {
      id: supply.id,
      name: supply.name,
      stock,
      daysLeft: left >= 0 ? left : null,
      ...(supply.forecast === 'food' && food ? { feedsEveryone: true as const } : {}),
      // The stock dips and recovers through the day: a warning starts only once a dawn found it low too.
      alert: s.founded === 1 && watched && left >= 0 && Math.max(left, s.daysLeft[i]!) < line,
      ranOutDay: s.ranOut[i]! >= 0 ? s.ranOut[i]! : null,
    };
  });
  const ranOut = supplies
    .filter((x) => x.ranOutDay !== null)
    .map((x) => ({ id: x.id, name: x.name, day: x.ranOutDay! }))
    .sort((a, b) => a.day - b.day);
  return {
    defeatEnabled: cfg.defeat,
    population: people.total(),
    minPopulation: cfg.minPopulation,
    hqEmptyDays: s.hqEmpty,
    hqEmptyLimit: cfg.hqEmptyDays,
    stalledDays: s.stalled ?? 0,
    stalledLimit: cfg.stalledDays,
    supplies,
    left: {
      total: s.leftTotal,
      cold: s.leftCold,
      hungry: s.leftHungry,
      ...(s.leftHomes ? { homes: s.leftHomes } : {}),
    },
    ...(s.killed ? { killed: s.killed } : {}),
    defeat: s.defeatReason >= 0 ? { day: s.defeatDay, reason: REASONS[s.defeatReason]!, ranOut } : null,
  };
}

export const outcomeModule = defineModule<OutcomeState, OutcomeConfig>({
  id: 'outcome',
  needs: ['time', 'network', 'people'],
  defaults: OUTCOME_DEFAULTS,

  init(ctx) {
    const cfg = ctx.config;
    for (const [key, v] of Object.entries({
      minPopulation: cfg.minPopulation,
      hqEmptyDays: cfg.hqEmptyDays,
      stalledDays: cfg.stalledDays,
      warnDays: cfg.warnDays,
      trendDays: cfg.trendDays,
      settleDays: cfg.settleDays,
    })) {
      const least = key === 'minPopulation' || key === 'stalledDays' || key === 'settleDays' ? 0 : 1;
      if (!Number.isInteger(v) || v < least)
        throw new Error(`outcome.${key} must be a whole number of at least ${least}`);
    }
    const n = cfg.supplies.length;
    return {
      founded: 0,
      day: 0,
      samples: cfg.supplies.map(() => []),
      daysLeft: new Array<number>(n).fill(-1),
      hadStock: new Array<number>(n).fill(0),
      ranOut: new Array<number>(n).fill(-1),
      hqEmpty: 0,
      leftTotal: 0,
      leftCold: 0,
      leftHungry: 0,
      defeatDay: -1,
      defeatReason: -1,
    };
  },

  on: {
    'time/dayStarted'(s, { day }, ctx) {
      newDay(s, day, ctx);
    },
    'population/left'(s, { count, cold, hungry, homes }) {
      if (count <= 0) return;
      s.leftTotal += count;
      if (homes) {
        s.leftHomes = (s.leftHomes ?? 0) + homes;
        return;
      }
      // Split those who left by why, in proportion to who was affected.
      const c = cold + hungry > 0 ? Math.floor((count * cold) / (cold + hungry)) : 0;
      s.leftCold += c;
      s.leftHungry += count - c;
    },
    'population/killed'(s, { count }) {
      s.killed = (s.killed ?? 0) + count;
    },
  },

  commands: {
    /** { reason? } — the settlement falls now (dev console; a later "resign" button). */
    'outcome/defeat'(s, d, ctx) {
      const reason = isObj(d) && typeof d['reason'] === 'string' ? d['reason'] : 'console';
      defeat(s, (REASONS as readonly string[]).includes(reason) ? (reason as DefeatReason) : 'console', ctx);
    },
  },

  console: {
    defeat: {
      help: 'Make the settlement fall now (to see the defeat screen)',
      usage: '[population|hq-empty|hq-lost]',
      command: 'outcome/defeat',
      parse: (args) => (maxArgs(args, 1), args.length > 0 ? { reason: wordArg(args, 0, 'reason') } : {}),
    },
  },

  queries: {
    outcome: {
      help: 'Days left of tools, firewood and food; settlers who left; defeat',
      stat: true,
      run: (s, args, ctx): OutcomeSnapshot => (maxArgs(args, 0), snapshot(s, ctx)),
    },
  },

  hash(s, h: Hasher) {
    h.i32(s.founded).i32(s.day).i32(s.hqEmpty).i32(s.leftTotal).i32(s.leftCold).i32(s.leftHungry);
    h.i32(s.defeatDay).i32(s.defeatReason);
    if (s.leftHomes) h.string('homes').i32(s.leftHomes);
    if (s.killed) h.string('killed').i32(s.killed);
    if (s.stalled) h.string('stalled').i32(s.stalled);
    h.u32(s.samples.length);
    s.samples.forEach((samples, i) => {
      h.u32(samples.length);
      for (const v of samples) h.i32(v);
      h.i32(s.daysLeft[i]!).i32(s.hadStock[i]!).i32(s.ranOut[i]!);
    });
  },

  snapshot,
});
