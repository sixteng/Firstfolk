// Type-only: these interfaces are declared by their first consumers.
import type {} from '@game/pathfinding';
import type {} from '@game/production';
import type {} from '@game/raiders';
import type {} from '@game/seasons';
import { defineModule, intArg, isInt, isObj, maxArgs, wordArg } from '@game/sim';
import type {} from '@game/territory';
import type {} from '@game/time';
import type {} from '@game/trade';
import type { Offset } from '@game/world';
import { ArmyState, hashArms, inside, muster, heal, outlawsOf, unheld } from './arms';
import { marketOf, trade } from './barter';
import { checkConfig, RIVALS_DEFAULTS, type Craft, type RivalsConfig } from './config';
import { apart, decide, openGround } from './council';
import {
  answer,
  demandsAtDawn,
  demandSnapshot,
  hashDealings,
  isClosed,
  messengerAt,
  tickDemands,
  today,
  type Demand,
  type DemandNews,
  type DemandSnapshot,
} from './demands';
import { doorOf, placeOf, there } from './walk';
import { choose, look, worthOf, type Search } from './search';
import {
  attack,
  disperse,
  parting,
  tickWar,
  warAtDawn,
  type WarHost,
  type WarNews,
  type WarNewsKind,
} from './war';
import {
  assign,
  count,
  food,
  HOME,
  leaningOf,
  live,
  NEIGHBOUR,
  room,
  rulesOf,
  soldiersOf,
  stands,
  TOWER,
  wantOf,
  work,
  type Building,
  type Ctx,
  type Rules,
  type Town,
} from './town';

/** Something to tell the player. */
export interface RivalsNews {
  /** Counts up over the game. */
  seq: number;
  day: number;
  /**
   * demand: a messenger is at the headquarters. met, refused: what became of
   * it. trading: they trade with the player again. lost, robbed, held,
   * left-off: what became of a place of the player's they came for. won,
   * stood: of a tower or the home of theirs the player went for.
   */
  kind: 'settled' | 'left' | 'demand' | 'met' | 'refused' | 'trading' | WarNewsKind;
  col: number;
  row: number;
  /** demand, met, refused: what they asked for. */
  asked?: { kind: Demand['kind']; good: string; amount: number };
  /** refused: trade had ended before. */
  again?: true;
  /** refused: the player worked their land again after all, on the tile this happened at. */
  broken?: true;
  /** News of a war: the place, who fell and what was carried off. */
  war?: WarNews;
}

export interface RivalsState {
  width: number;
  /** The day (from 0) they start to look for a place. 0 = nobody ever comes. */
  day: number;
  search: Search | null;
  town: Town | null;
  news: RivalsNews[];
  seq: number;
}

/** What can be seen of a building of theirs. */
export interface RivalBuilding {
  type: string;
  col: number;
  row: number;
  /** Percent built, 100 = it stands. */
  built: number;
  /** Somebody is at work there. */
  working: boolean;
  /** The wounds of each soldier in it, for the renderer. Left out while there are none. */
  soldiers?: number[];
  /** The player's soldiers fight them there, on this tile by its door. */
  fighting?: Offset;
}

/** Soldiers of theirs under way. */
export interface RivalArmy {
  id: number;
  col: number;
  row: number;
  hits: number[];
  fighting: boolean;
  /** On or beside the player's land, where somebody sees them. */
  inSight: boolean;
  /** What they do to a place of the player's now. Left out on the road. */
  at?: { col: number; row: number; place: string };
  home: boolean;
}

export interface RivalsSnapshot {
  town?: {
    owner: number;
    col: number;
    row: number;
    buildings: RivalBuilding[];
    /** People out and about, for looks only. */
    walkers: { id: number; col: number; row: number }[];
    /** Where their messenger is. */
    messenger?: Offset;
    /** Their soldiers out of town. Left out while there are none. */
    armies?: RivalArmy[];
    /** What they wait for an answer to. */
    demand?: DemandSnapshot;
  };
  news: RivalsNews[];
}

const NEWS_KEPT = 8;
/** Ticks between two buildings' turns to do their day's work. */
const TURN = 8;

function tell(
  s: RivalsState,
  ctx: Ctx,
  kind: RivalsNews['kind'],
  at: Offset,
  more: Partial<RivalsNews> = {},
): void {
  s.news.push({ seq: ++s.seq, day: today(ctx), kind, col: at.col, row: at.row, ...more });
  if (s.news.length > NEWS_KEPT) s.news.shift();
}

/** News of a demand happens at their home, but for the messenger's arrival. */
const demandNews =
  (s: RivalsState, ctx: Ctx, town: Town): DemandNews =>
  (kind, about, how) =>
    tell(
      s,
      ctx,
      kind,
      how?.broken ?? ((kind === 'demand' && messengerAt(town, s.width)) || town.buildings[0]!),
      {
        ...(about ? { asked: { kind: about.kind, good: about.good, amount: about.amount } } : {}),
        ...(how?.again ? { again: true } : {}),
        ...(how?.broken ? { broken: true } : {}),
      },
    );

/** The ground is theirs to build on: puts a building down. False if it got no door. */
function putUp(s: RivalsState, ctx: Ctx, town: Town, type: string, at: Offset, toBuild: number): boolean {
  if (ctx.service('world').occupy(at.col, at.row) < 0) return false;
  town.buildings.push({ type, col: at.col, row: at.row, toBuild, staff: 0, work: 0, part: 0, idle: 0 });
  ways.delete(s);
  return true;
}

const warHost = (s: RivalsState, ctx: Ctx, town: Town): WarHost => ({
  width: s.width,
  tell: (kind, at, war) => tell(s, ctx, kind, at, { war }),
  dealt: demandNews(s, ctx, town),
  putUp(at) {
    if (!putUp(s, ctx, town, TOWER, at, 0)) return null;
    const { towerRadius } = ctx.config;
    ctx.service('land').stake(NEIGHBOUR, at.col, at.row, towerRadius);
    ctx.service('land').conquer(NEIGHBOUR, at.col, at.row, towerRadius);
    return town.buildings.at(-1)!;
  },
  takeDown: (b) => takeDown(s, ctx, town, b),
  fall: (ids, news) => fall(s, ctx, town, ids, news),
});

/** Dawn: what stands on land that is no longer theirs falls to ruin after some days. */
function ruin(s: RivalsState, ctx: Ctx, town: Town): void {
  const land = ctx.service('land');
  for (const b of town.buildings.slice(1)) {
    if (land.ownerAt(b.col, b.row) === NEIGHBOUR) delete b.lost;
    // A finished tower holds what land there is.
    else if (b.type !== TOWER || !stands(b)) {
      b.lost = (b.lost ?? 0) + 1;
      if (b.lost > ctx.config.war.ruinDays) takeDown(s, ctx, town, b);
    }
  }
}

function takeDown(s: RivalsState, ctx: Ctx, town: Town, b: Building): void {
  town.buildings = town.buildings.filter((x) => x !== b);
  ctx.service('world').vacate(b.col, b.row);
  if (stands(b) && (b.type === TOWER || b.type === HOME))
    ctx.service('land').unstake(NEIGHBOUR, b.col, b.row);
  ways.delete(s);
}

function settle(s: RivalsState, r: Rules, ctx: Ctx, at: Offset): void {
  const { config } = r;
  let draw = ctx.rng.nextInt(config.leanings.reduce((n, l) => n + l.chance, 0));
  const leaning = config.leanings.findIndex((l) => (draw -= l.chance) < 0);
  const town: Town = {
    since: today(ctx),
    leaning,
    people: config.people,
    buildings: [],
    goods: r.goods.map((g) => config.goods.find((x) => x.good === g)?.amount ?? 0),
    tools: config.tools.map(() => 0),
    meal: 0,
    heat: 0,
    coming: 0,
    hungry: 0,
    cold: 0,
    lacks: '',
  };
  if (!putUp(s, ctx, town, HOME, at, 0)) return;
  s.town = town;
  ctx.service('land').stake(NEIGHBOUR, at.col, at.row, config.homeRadius);
  tell(s, ctx, 'settled', at);
}

function leave(s: RivalsState, ctx: Ctx, town: Town): void {
  const home = town.buildings[0]!;
  tell(s, ctx, 'left', home);
  // Killed off or driven out by the player is no better than losing their home, whoever began the war, and
  // whether the player's soldiers are still there or not.
  const { war, slain } = town.arms ?? {};
  const attacked = slain !== undefined && today(ctx) - slain <= ctx.config.war.overDays;
  end(s, ctx, town, war?.byPlayer === 1 || attacked);
}

/** The town is no more. `driven`: by the player, and some of those left turn raider. */
function end(s: RivalsState, ctx: Ctx, town: Town, driven: boolean): void {
  const { col, row } = town.buildings[0]!;
  const people = driven ? outlawsOf(rulesNow(ctx), town) : 0;
  for (const b of [...town.buildings].reverse()) takeDown(s, ctx, town, b);
  s.town = null;
  disperse(ctx);
  // The land lies empty for some years.
  s.day = today(ctx) + ctx.config.othersAfterDays + ctx.rng.nextInt(ctx.service('time').daysPerYear);
  if (people > 0) ctx.emit('rivals/scattered', { col, row, people });
}

/** The player's soldiers took their home: they carry off what they can, the best first, and stay there. */
function fall(s: RivalsState, ctx: Ctx, town: Town, ids: readonly number[], news: WarNews): void {
  const r = rulesNow(ctx);
  const { col, row } = town.buildings[0]!;
  const value = (good: string) => r.wares.get(good)?.value ?? 0;
  const heap = r.goods
    .map((good, i) => ({ good, amount: town.goods[i]! }))
    .filter((g) => g.amount > 0)
    .sort((a, b) => value(b.good) - value(a.good) || b.amount - a.amount || (a.good < b.good ? -1 : 1));
  const goods = ctx.service('soldiers').take(ids, heap);
  end(s, ctx, town, true);
  ctx.service('soldiers').seize(ids, col, row);
  tell(s, ctx, 'won', { col, row }, { war: { ...news, ...(goods.length > 0 ? { goods } : {}) } });
}

/** Dawn in their town. */
function dawn(s: RivalsState, r: Rules, ctx: Ctx, town: Town): void {
  live(r, town, ctx);
  if (town.people < r.config.leastPeople) {
    leave(s, ctx, town);
    return;
  }
  for (const b of town.buildings.filter((x) => x.idle >= r.config.idleDays)) takeDown(s, ctx, town, b);
  ruin(s, ctx, town);
  // Too few to hold what they took: the farthest tower without a soldier goes.
  if (count(town, TOWER) * 6 > town.people + 6) {
    const far = town.buildings.findLast((b) => unheld(town, s.width, b));
    if (far) takeDown(s, ctx, town, far);
  }
  if (town.buildings.every(stands)) {
    // Levelling the ground can leave a building without a way in: then the next best spot, not that one for ever.
    const not: Offset[] = [];
    while (not.length < 4) {
      const plan = decide(r, town, ctx, not);
      if (!plan) break;
      const open = openGround(r, town, ctx);
      if (putUp(s, ctx, town, plan.type, plan, plan.ticks)) {
        // Nobody walls themselves in: the last way out of town stays free.
        if (openGround(r, { ...town, buildings: town.buildings.slice(0, -1) }, ctx) < open - 60) {
          takeDown(s, ctx, town, town.buildings.at(-1)!);
          not.push(plan);
          continue;
        }
        for (const c of plan.cost) town.goods[r.index.get(c.good)!]! -= c.amount;
        break;
      }
      not.push(plan);
    }
  }
  muster(r, town, s.width, today(ctx));
  warAtDawn(r, town, ctx, warHost(s, ctx, town));
  assign(r, town, ctx);
  demandsAtDawn(r, town, ctx, s.width, demandNews(s, ctx, town));
}

function tickTown(r: Rules, ctx: Ctx, town: Town): void {
  for (const b of town.buildings) {
    if (stands(b) || b.staff === 0) continue;
    b.toBuild = Math.max(0, b.toBuild - b.staff);
    if (b.toBuild > 0) continue;
    b.staff = 0;
    if (b.type === TOWER) ctx.service('land').stake(NEIGHBOUR, b.col, b.row, r.config.towerRadius);
  }
  const { tickOfDay } = ctx.service('time').date();
  if (tickOfDay === 0 || tickOfDay % TURN !== 0) return;
  const b = town.buildings[tickOfDay / TURN - 1];
  if (b) work(r, town, ctx, b);
}

/** The ways the people seen walking take. View only, so it is kept outside the state. */
const ways = new WeakMap<RivalsState, Offset[][]>();

function waysOf(s: RivalsState, ctx: Ctx, town: Town): Offset[][] {
  const known = ways.get(s);
  if (known) return known;
  const world = ctx.service('world');
  const pf = ctx.service('pathfinding');
  const door = (b: Building) => world.doorOf(b.col, b.row) ?? b;
  const from = door(town.buildings[0]!);
  const out: Offset[][] = [];
  const places = town.buildings.slice(1).filter((b) => b.type !== TOWER);
  const most = Math.min(ctx.config.walkers, places.length);
  for (let k = 0; k < most; k++) {
    const to = door(places[Math.floor((k * places.length) / most)]!);
    const way = pf.route(pf.profile(ctx.config.profile), from.col, from.row, to.col, to.row);
    if (!way || way.length === 0) continue;
    out.push([
      { col: from.col, row: from.row },
      ...Array.from(way, (t) => ({ col: t % s.width, row: Math.floor(t / s.width) })),
    ]);
  }
  ways.set(s, out);
  return out;
}

function garrisonOf(town: Town, width: number, b: Building, ctx: Ctx): Partial<RivalBuilding> {
  const g = inside(town, width, b);
  const folk = town.arms?.sieges.find(
    (x) => x.folk && placeOf(width, x.tile).col === b.col && placeOf(width, x.tile).row === b.row,
  )?.folk;
  const hits = [...(g?.hits ?? []), ...(folk?.hits ?? [])];
  if (hits.length === 0) return {};
  return { soldiers: hits, ...(g?.fight || folk?.fight ? { fighting: doorOf(ctx, b) } : {}) };
}

/** Tiles from the player's land at which somebody sees soldiers coming. */
const SIGHT = 6;

function armiesOf(s: RivalsState, ctx: Ctx, town: Town): RivalArmy[] {
  const armies = town.arms?.armies ?? [];
  if (armies.length === 0) return [];
  const claims = ctx.service('land').claims();
  return armies.map((x) => {
    const at = placeOf(s.width, x.tile);
    const busy = x.state === ArmyState.Out && there(x);
    return {
      id: x.id,
      ...at,
      hits: [...x.hits],
      fighting: x.fight !== undefined,
      inSight: claims.some((c) => apart(c, at) <= c.radius + SIGHT),
      ...(busy ? { at: { ...placeOf(s.width, x.goal), place: x.place } } : {}),
      home: x.state === ArmyState.Back || x.state === ArmyState.Fleeing,
    };
  });
}

function snapshotOf(s: RivalsState, ctx: Ctx): RivalsSnapshot {
  const news = s.news.map((n) => ({ ...n }));
  const { town } = s;
  if (!town) return { news };
  const home = town.buildings[0]!;
  const { walkTicks } = ctx.config;
  const walkers = waysOf(s, ctx, town).map((way, id) => {
    // There and back, each at another moment.
    const legs = 2 * (way.length - 1);
    const leg = Math.floor((ctx.tick + id * 97) / walkTicks) % legs;
    return { id, ...way[leg < way.length ? leg : legs - leg]! };
  });
  const r = rulesNow(ctx);
  const demand = demandSnapshot(r, town, ctx);
  const messenger = messengerAt(town, s.width);
  const armies = armiesOf(s, ctx, town);
  return {
    town: {
      owner: NEIGHBOUR,
      col: home.col,
      row: home.row,
      buildings: town.buildings.map((b) => ({
        type: b.type,
        col: b.col,
        row: b.row,
        built: stands(b) ? 100 : Math.floor(((ticksOf(r, b) - b.toBuild) * 100) / ticksOf(r, b)),
        working: b.staff > 0,
        ...garrisonOf(town, s.width, b, ctx),
      })),
      walkers,
      ...(messenger ? { messenger } : {}),
      ...(armies.length > 0 ? { armies } : {}),
      ...(demand ? { demand } : {}),
    },
    news,
  };
}

const ticksOf = (r: Rules, b: Building): number =>
  r.crafts.get(b.type)?.buildTicks ?? (b.type === TOWER ? r.config.towerTicks : r.config.houseTicks);

/** Worked out from the config: no state. */
const rulesOfGame = new WeakMap<RivalsConfig, Rules>();
const rulesNow = (ctx: Ctx): Rules => rulesOfGame.get(ctx.config)!;

/** `crafts`: every workplace there is, from the production data. */
export const createRivalsModule = (crafts: readonly Craft[]) =>
  defineModule<RivalsState, RivalsConfig>({
    id: 'rivals',
    needs: [
      'time',
      'seasons',
      'world',
      'resources',
      'pathfinding',
      'land',
      'partners',
      'network',
      'storerooms',
      'workplaces',
      'soldiers',
    ],
    provides: [],
    defaults: RIVALS_DEFAULTS,

    init(ctx) {
      const { config } = ctx;
      checkConfig(config, crafts);
      const time = ctx.service('time');
      const s: RivalsState = {
        width: ctx.service('world').layers.widthTiles,
        day: 0,
        search: null,
        town: null,
        news: [],
        seq: 0,
      };
      // Without borders there is no land to take.
      if (config.enabled && ctx.service('land').enabled) {
        const year = time.daysPerYear;
        s.day =
          (config.fromYear - 1) * year + ctx.rng.nextInt((config.toYear - config.fromYear + 1) * year) || 1;
      }
      rulesOfGame.set(config, rulesOf(config, crafts));
      ctx.service('partners').add({
        id: 'neighbours',
        door() {
          const home = s.town?.buildings[0];
          return home ? (ctx.service('world').doorOf(home.col, home.row) ?? home) : null;
        },
        market: () => (s.town ? marketOf(rulesNow(ctx), s.town) : { sells: [], wants: [] }),
        closed: () => s.town !== null && isClosed(s.town, ctx),
        trade: (load) => (s.town ? trade(rulesNow(ctx), s.town, ctx, load) : 0),
      });
      return s;
    },

    // A game without neighbours hashes as one from before there were any.
    untouched: (s) => s.day === 0 && !s.town,

    tick(s, ctx) {
      const r = rulesNow(ctx);
      if (s.search && look(r.config, s.search, ctx)) {
        const at = choose(r.config, s.search, ctx);
        const more = !at && s.search.found.length > 0;
        if (!more) s.search = null;
        if (at) settle(s, r, ctx, at);
        else if (!more) s.day = today(ctx) + r.config.lookAgainDays;
      }
      if (!s.town) return;
      tickTown(r, ctx, s.town);
      tickDemands(s.town, ctx, s.width, demandNews(s, ctx, s.town));
      heal(r, s.town, ctx);
      tickWar(r, s.town, ctx, warHost(s, ctx, s.town));
    },

    commands: {
      /** { pay }: the player's answer to what they ask. Paying takes the whole amount, below Keep too. */
      'rivals/answer'(s, d, ctx) {
        if (!s.town || !isObj(d) || typeof d['pay'] !== 'boolean') return;
        answer(rulesNow(ctx), s.town, ctx, s.width, d['pay'], demandNews(s, ctx, s.town));
      },
      /** { soldiers: id[], col, row }: go for the tower of theirs, or their home, on this tile. That is war. */
      'rivals/attack'(s, d, ctx) {
        if (!s.town || !isObj(d) || !isInt(d['col']) || !isInt(d['row']) || !Array.isArray(d['soldiers']))
          return;
        const at = { col: d['col'], row: d['row'] };
        attack(s.town, ctx, warHost(s, ctx, s.town), d['soldiers'].filter(isInt), at);
      },
      /** Dev only: they set out now. */
      'rivals/come'(s, _d, ctx) {
        if (!s.town && !s.search && ctx.service('land').enabled) s.search = { next: 0, found: [] };
      },
      /** Dev only { col, row }: a building of theirs is gone. */
      'rivals/remove'(s, d, ctx) {
        if (!s.town || !isObj(d) || !isInt(d['col']) || !isInt(d['row'])) return;
        const b = s.town.buildings.find((x) => x.col === d['col'] && x.row === d['row']);
        if (b && b !== s.town.buildings[0]) takeDown(s, ctx, s.town, b);
      },
      /** Dev only { good, amount }: they have so much of a good now. */
      'rivals/stock'(s, d, ctx) {
        if (!s.town || !isObj(d) || typeof d['good'] !== 'string' || !isInt(d['amount'])) return;
        const i = rulesNow(ctx).index.get(d['good']);
        if (i !== undefined) s.town.goods[i] = Math.max(0, d['amount']);
      },
    },

    on: {
      'time/dayStarted'(s, { day }, ctx) {
        if (s.town) dawn(s, rulesNow(ctx), ctx, s.town);
        else if (s.day > 0 && day >= s.day && !s.search) s.search = { next: 0, found: [] };
      },
      'soldiers/left'(s, left, ctx) {
        if (s.town) parting(rulesNow(ctx), s.town, ctx, s.width, left);
      },
      'world/footprint'(s) {
        // Something new may stand in the way of the people walking about.
        ways.delete(s);
      },
    },

    hash(s, h) {
      h.i32(s.day).u32(s.seq);
      h.u32(s.search ? 1 : 0);
      if (s.search) {
        h.u32(s.search.next).u32(s.search.found.length);
        for (const f of s.search.found) h.i32(f.col).i32(f.row).i32(f.score);
      }
      const t = s.town;
      h.u32(t ? 1 : 0);
      if (!t) return;
      for (const n of [t.since, t.leaning, t.people, t.meal, t.heat, t.coming, t.hungry, t.cold]) h.i32(n);
      h.string(t.lacks);
      for (const list of [t.goods, t.tools]) {
        h.u32(list.length);
        for (const n of list) h.i32(n);
      }
      h.u32(t.buildings.length);
      for (const b of t.buildings) {
        h.string(b.type);
        for (const n of [b.col, b.row, b.toBuild, b.staff, b.work, b.part, b.idle]) h.i32(n);
        if (b.lost !== undefined) h.string('lost').i32(b.lost);
        if (b.won) h.string('won');
      }
      // Towns from before they wore and traded anything hash as they did.
      if (t.worn !== undefined) h.string('worn').i32(t.worn);
      if (t.dealings) hashDealings(t.dealings, h);
      if (t.arms) hashArms(t.arms, h);
      if (t.traded) {
        h.string('traded').u32(t.traded.length);
        for (const x of t.traded) {
          h.string(x.good);
          for (const n of [x.year, x.season, x.got, x.gave, x.last]) h.i32(n);
        }
      }
    },

    console: {
      'answer-neighbours': {
        help: 'Answer what the neighbours ask for: pay it from the headquarters, or refuse',
        usage: '<pay|refuse>',
        command: 'rivals/answer',
        parse: (args) => {
          maxArgs(args, 1);
          const word = wordArg(args, 0, 'answer');
          if (word !== 'pay' && word !== 'refuse') throw new Error('<answer> must be pay or refuse');
          return { pay: word === 'pay' };
        },
      },
      'attack-neighbours': {
        help: 'Send soldiers to take a tower of the neighbours, or their home',
        usage: '<col> <row> <id> [id…]',
        command: 'rivals/attack',
        parse: (args) => ({
          col: intArg(args, 0, 'col'),
          row: intArg(args, 1, 'row'),
          soldiers: args.slice(2).map((_, i) => intArg(args, i + 2, 'soldier')),
        }),
      },
      'neighbours-come': {
        help: 'Other people set out to settle near you now (dev)',
        command: 'rivals/come',
        parse: (args) => (maxArgs(args, 0), {}),
      },
      'neighbours-remove': {
        help: 'Take away a building of the neighbours (dev)',
        usage: '<col> <row>',
        command: 'rivals/remove',
        parse: (args) => (maxArgs(args, 2), { col: intArg(args, 0, 'col'), row: intArg(args, 1, 'row') }),
      },
      'neighbours-stock': {
        help: 'Set what the neighbours have of a good (dev)',
        usage: '<good> <amount>',
        command: 'rivals/stock',
        parse: (args) => (
          maxArgs(args, 2),
          { good: wordArg(args, 0, 'good'), amount: intArg(args, 1, 'amount') }
        ),
      },
    },

    queries: {
      neighbours: {
        help: 'The neighbours: people, goods, buildings and what they are short of',
        stat: true,
        run(s, args, ctx) {
          maxArgs(args, 0);
          const r = rulesNow(ctx);
          const t = s.town;
          if (!t) return { comeFromDay: s.day, looking: s.search !== null };
          return {
            since: t.since,
            leaning: leaningOf(r, t).id,
            people: t.people,
            room: room(r, t),
            food: food(r, t),
            hungry: t.hungry,
            cold: t.cold,
            lacks: t.lacks,
            goods: Object.fromEntries(r.goods.flatMap((g, i) => (t.goods[i] ? [[g, t.goods[i]]] : []))),
            wants: Object.fromEntries(
              r.config.goals
                .filter((g) => wantOf(r, t, g.goods[0]!) > 0)
                .map((g) => [g.goods[0], wantOf(r, t, g.goods[0]!)]),
            ),
            buildings: t.buildings.map((b) => ({ ...b })),
            soldiers: soldiersOf(t),
            arms: t.arms ? structuredClone(t.arms) : null,
            dealings: t.dealings ? structuredClone(t.dealings) : null,
            traded: (t.traded ?? []).map((x) => ({ ...x })),
          };
        },
      },
      'neighbours-place': {
        help: 'What a tile would be worth as a home to the neighbours; null = they could not live there',
        usage: '<col> <row>',
        run: (_s, args, ctx) => (
          maxArgs(args, 2),
          worthOf(ctx.config, ctx, { col: intArg(args, 0, 'col'), row: intArg(args, 1, 'row') })
        ),
      },
    },

    snapshot: snapshotOf,
  });
