// Type-only: these interfaces are declared by their first consumers.
import type {} from '@game/pathfinding';
import type {} from '@game/production';
import type {} from '@game/seasons';
import { defineModule, intArg, isInt, isObj, maxArgs } from '@game/sim';
import type {} from '@game/territory';
import type {} from '@game/time';
import type { Offset } from '@game/world';
import { checkConfig, RIVALS_DEFAULTS, type Craft, type RivalsConfig } from './config';
import { decide } from './council';
import { choose, look, worthOf, type Search } from './search';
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
  kind: 'settled' | 'left';
  col: number;
  row: number;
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
}

export interface RivalsSnapshot {
  town?: {
    owner: number;
    col: number;
    row: number;
    buildings: RivalBuilding[];
    /** People on their way, for looks only: from a tile to the next, in percent. */
    walkers: { id: number; from: Offset; to: Offset; percent: number }[];
  };
  news: RivalsNews[];
}

const NEWS_KEPT = 4;
/** Ticks between two buildings' turns to do their day's work. */
const TURN = 8;

const today = (ctx: Ctx) => Math.floor(ctx.tick / ctx.service('time').ticksPerDay);

function tell(s: RivalsState, ctx: Ctx, kind: RivalsNews['kind'], at: Offset): void {
  s.news.push({ seq: ++s.seq, day: today(ctx), kind, col: at.col, row: at.row });
  if (s.news.length > NEWS_KEPT) s.news.shift();
}

/** The ground is theirs to build on: puts a building down. False if it got no door. */
function putUp(s: RivalsState, ctx: Ctx, town: Town, type: string, at: Offset, toBuild: number): boolean {
  if (ctx.service('world').occupy(at.col, at.row) < 0) return false;
  town.buildings.push({ type, col: at.col, row: at.row, toBuild, staff: 0, work: 0, part: 0, idle: 0 });
  ways.delete(s);
  return true;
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
  for (const b of [...town.buildings].reverse()) takeDown(s, ctx, town, b);
  s.town = null;
  // The land stays empty after them.
  s.day = -1;
}

/** Dawn in their town. */
function dawn(s: RivalsState, r: Rules, ctx: Ctx, town: Town): void {
  live(r, town, ctx);
  if (town.people < r.config.leastPeople) {
    leave(s, ctx, town);
    return;
  }
  for (const b of town.buildings.filter((x) => x.idle >= r.config.idleDays)) takeDown(s, ctx, town, b);
  // Too few to hold what they took: the farthest tower goes.
  if (count(town, TOWER) * 6 > town.people + 6)
    takeDown(
      s,
      ctx,
      town,
      town.buildings.findLast((b) => b.type === TOWER)!,
    );
  if (town.buildings.every(stands)) {
    const plan = decide(r, town, ctx);
    if (plan && putUp(s, ctx, town, plan.type, plan, plan.ticks))
      for (const c of plan.cost) town.goods[r.index.get(c.good)!]! -= c.amount;
  }
  assign(r, town, ctx);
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

function snapshotOf(s: RivalsState, ctx: Ctx): RivalsSnapshot {
  const news = s.news.map((n) => ({ ...n }));
  const { town } = s;
  if (!town) return { news };
  const home = town.buildings[0]!;
  const { walkTicks } = ctx.config;
  const walkers = waysOf(s, ctx, town).map((way, id) => {
    // There and back, each at another moment.
    const legs = 2 * (way.length - 1);
    const at = ctx.tick + id * 97;
    const leg = Math.floor(at / walkTicks) % legs;
    const tile = (n: number) => way[n < way.length ? n : legs - n]!;
    return {
      id,
      from: tile(leg),
      to: tile(leg + 1),
      percent: Math.floor(((at % walkTicks) * 100) / walkTicks),
    };
  });
  const r = rulesNow(ctx);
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
      })),
      walkers,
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
    needs: ['time', 'seasons', 'world', 'resources', 'pathfinding', 'land'],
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
      return s;
    },

    // A game without neighbours hashes as one from before there were any.
    untouched: (s) => s.day === 0 && !s.town,

    tick(s, ctx) {
      const r = rulesNow(ctx);
      if (s.search && look(r.config, s.search, ctx)) {
        const at = choose(r.config, s.search, ctx);
        s.search = null;
        if (at) settle(s, r, ctx, at);
        else s.day = today(ctx) + r.config.lookAgainDays;
      }
      if (s.town) tickTown(r, ctx, s.town);
    },

    commands: {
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
    },

    on: {
      'time/dayStarted'(s, { day }, ctx) {
        if (s.town) dawn(s, rulesNow(ctx), ctx, s.town);
        else if (s.day > 0 && day >= s.day && !s.search) s.search = { next: 0, found: [] };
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
      }
    },

    console: {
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
