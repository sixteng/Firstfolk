// Type-only: declared by roads, its first consumer.
import type { MilestoneService } from '@game/roads';
import { defineModule, isObj, maxArgs, wordArg, type Hasher, type ModuleContext } from '@game/sim';
import { hexDistance, offsetToAxial } from '@game/world';

/**
 * When one building type opens up. A rule with no condition is open from the
 * start; a building with no rule at all is always open (the HQ, houses, depots).
 */
export interface UnlockRule {
  building: string;
  /**
   * Any one of these input lists: the building opens once the player holds one
   * alternative of every slot of a list in a depot, e.g. [[["flour"], ["water"], ["coal", "firewood"]]].
   */
  inputs?: string[][][];
  /** A deposit kind (world config name): opens once one is seen near a depot (visible kinds) or found by prospecting. */
  deposit?: string;
  /**
   * A milestone: "second-network" (built in), or any name a 'unlocks/milestone'
   * event or the console gives. A list needs every one of them.
   */
  event?: string | string[];
}

export interface UnlocksConfig {
  /** Off: everything is open from the start (sandbox play, tests of other systems). */
  enabled: boolean;
  /** Rules from config. They replace a data rule for the same building. */
  rules: UnlockRule[];
  /** How often held goods and milestones are checked, in ticks. */
  checkTicks: number;
  /** Visible deposits count as seen this many tiles beyond a depot's area. */
  sightTiles: number;
}

export const UNLOCKS_DEFAULTS: UnlocksConfig = {
  enabled: true,
  rules: [],
  checkTicks: 10,
  sightTiles: 4,
};

/** A depot area, for spotting visible deposits. */
export interface StoreArea {
  col: number;
  row: number;
  radius: number;
}

/**
 * What unlocks reads from the player's depots. Declared here by its consumer
 * and provided by logistics.
 */
export interface StoresService {
  /** Goods with at least one unit in a depot or on its way into one, sorted by id. */
  goodsHeld(): string[];
  /** How many depot networks stand. */
  networkCount(): number;
  /** Every standing depot's area (the HQ's too), in depot order. */
  areas(): StoreArea[];
  /** The network whose depot area takes a building on this tile, -1 if none. */
  networkAt(col: number, row: number): number;
}

/** What a locked building still lacks, for the build menu's "Needs …" line. */
export interface UnlockNeed {
  /** Missing input slots of its closest input list; each slot lists its alternatives. */
  goods?: string[][];
  deposit?: string;
  /** True for a deposit nobody can see: it must be prospected. */
  hidden?: boolean;
  event?: string;
}

export interface UnlocksSnapshot {
  enabled: boolean;
  /** Locked buildings and what they lack, sorted by building id. */
  locked: { building: string; needs: UnlockNeed }[];
  /** The latest unlocks, oldest first. `seq` counts up over the game, so the UI can tell new ones. */
  recent: { seq: number; tick: number; building: string }[];
}

declare module '@game/sim' {
  interface Services {
    stores: StoresService;
  }
  interface SimEvents {
    /** A deposit was found where nobody could see it, e.g. by a prospector. `kind` is the deposit's config name. */
    'deposit/found': { kind: string; col: number; row: number };
    /** A milestone some module reached (the military unlock, …). */
    'unlocks/milestone': { name: string };
    /** A building type opened up for the player. */
    'unlocks/unlocked': { building: string };
  }
}

export interface UnlocksState {
  /** Rules by building id, sorted; config rules replace data rules. */
  rules: UnlockRule[];
  /** Per rule: 1 once open. Permanent. */
  open: Uint8Array;
  /** Deposit kinds seen or found, sorted. */
  deposits: string[];
  /** Milestones reached, sorted. */
  events: string[];
  /** Depot areas already looked over for visible deposits, as "col,row,radius", sorted. */
  scanned: string[];
  /** Every unlock in order: tick and rule index pairs. */
  log: number[];
  /** Goods held at the last check. Derived from logistics each check, so not hashed. */
  held: Set<string>;
}

type Ctx = ModuleContext<UnlocksConfig>;

const RECENT = 8;

function insertSorted(list: string[], v: string): boolean {
  if (list.includes(v)) return false;
  list.push(v);
  list.sort();
  return true;
}

/** Missing slots of one input list, given the goods held. */
const missingSlots = (list: string[][], held: Set<string>) =>
  list.filter((slot) => !slot.some((g) => held.has(g)));

/** The first milestone a rule still waits for, or undefined. */
function missingEvent(s: UnlocksState, rule: UnlockRule): string | undefined {
  const events = rule.event === undefined ? [] : typeof rule.event === 'string' ? [rule.event] : rule.event;
  return events.find((e) => !s.events.includes(e));
}

function satisfied(s: UnlocksState, rule: UnlockRule): boolean {
  if (rule.inputs && rule.inputs.length > 0 && !rule.inputs.some((l) => missingSlots(l, s.held).length === 0))
    return false;
  if (rule.deposit && !s.deposits.includes(rule.deposit)) return false;
  if (missingEvent(s, rule) !== undefined) return false;
  return true;
}

function unlock(s: UnlocksState, r: number, ctx: Ctx): void {
  if (s.open[r]) return;
  s.open[r] = 1;
  s.log.push(ctx.tick, r);
  ctx.emit('unlocks/unlocked', { building: s.rules[r]!.building });
}

function check(s: UnlocksState, ctx: Ctx): void {
  for (let r = 0; r < s.rules.length; r++) if (!s.open[r] && satisfied(s, s.rules[r]!)) unlock(s, r, ctx);
}

/** Look over new depot areas for deposits that show above ground. */
function scan(s: UnlocksState, ctx: Ctx): void {
  const world = ctx.service('world');
  const wanted = new Map<number, string>();
  world.depositKinds.forEach((name, kind) => {
    if (world.depositVisible(kind) && !s.deposits.includes(name)) wanted.set(kind, name);
  });
  if (wanted.size === 0) return;
  for (const a of ctx.service('stores').areas()) {
    const key = `${a.col},${a.row},${a.radius}`;
    if (s.scanned.includes(key)) continue;
    insertSorted(s.scanned, key);
    const reach = a.radius + ctx.config.sightTiles;
    const centre = offsetToAxial(a.col, a.row);
    for (let row = a.row - reach; row <= a.row + reach; row++) {
      for (let col = a.col - reach; col <= a.col + reach; col++) {
        if (!world.layers.inBounds(col, row)) continue;
        const d = world.deposit(col, row);
        const name = d ? wanted.get(d.kind) : undefined;
        if (name === undefined || hexDistance(centre, offsetToAxial(col, row)) > reach) continue;
        insertSorted(s.deposits, name);
        wanted.delete(d!.kind);
      }
    }
  }
}

function needsOf(s: UnlocksState, rule: UnlockRule, visible: (deposit: string) => boolean): UnlockNeed {
  const need: UnlockNeed = {};
  if (rule.inputs && rule.inputs.length > 0) {
    const options = rule.inputs.map((l) => missingSlots(l, s.held));
    const best = options.reduce((a, b) => (b.length < a.length ? b : a));
    if (best.length > 0) need.goods = best;
  }
  if (rule.deposit && !s.deposits.includes(rule.deposit)) {
    need.deposit = rule.deposit;
    if (!visible(rule.deposit)) need.hidden = true;
  }
  const event = missingEvent(s, rule);
  if (event !== undefined) need.event = event;
  return need;
}

function hashState(s: UnlocksState, h: Hasher): void {
  h.u32(s.rules.length).bytes(s.open);
  h.u32(s.deposits.length);
  for (const d of s.deposits) h.string(d);
  h.u32(s.events.length);
  for (const e of s.events) h.string(e);
  h.u32(s.scanned.length);
  for (const k of s.scanned) h.string(k);
  h.u32(s.log.length);
  for (const v of s.log) h.u32(v);
}

/**
 * The unlocks module, given the rules the production data implies (see
 * `unlockRules` in the game). Rules in `config.rules` replace those by building.
 * One set of unlocks for the one player there is today; it becomes one set
 * per player once there are several.
 */
export function createUnlocksModule(dataRules: readonly UnlockRule[]) {
  /** The rules of a game, one per building. Copies: loading a save writes over a game's rules in place. */
  const rulesFor = (config: UnlocksConfig): UnlockRule[] => {
    const byBuilding = new Map<string, UnlockRule>();
    for (const r of dataRules) byBuilding.set(r.building, r);
    for (const r of config.rules) byBuilding.set(r.building, r);
    return structuredClone([...byBuilding.values()]).sort((a, b) =>
      a.building < b.building ? -1 : a.building > b.building ? 1 : 0,
    );
  };
  /** Open from the start: rules without a condition, or every rule when unlocks are off. */
  const openAtStart = (config: UnlocksConfig, r: UnlockRule): boolean =>
    !config.enabled || (!r.inputs?.length && !r.deposit && !r.event?.length);

  return defineModule<UnlocksState, UnlocksConfig>({
    id: 'unlocks',
    needs: ['world', 'stores'],
    provides: ['milestones'],
    defaults: UNLOCKS_DEFAULTS,

    init(ctx) {
      if (!(ctx.config.checkTicks >= 1)) throw new Error('unlocks.checkTicks must be 1 or more');
      const rules = rulesFor(ctx.config);
      const s: UnlocksState = {
        rules,
        open: new Uint8Array(rules.length),
        deposits: [],
        events: [],
        scanned: [],
        log: [],
        held: new Set(),
      };
      rules.forEach((r, i) => {
        if (openAtStart(ctx.config, r)) s.open[i] = 1;
      });
      ctx.service('world').addBuildVeto({
        id: 'unlocks/locked',
        priority: -100,
        check(_col, _row, _kind, type) {
          if (type === undefined) return null;
          const r = s.rules.findIndex((x) => x.building === type);
          return r >= 0 && !s.open[r] ? 'locked' : null;
        },
      });
      return s;
    },

    provide: (s, ctx) => ({
      milestones: {
        reached: (name) => !ctx.config.enabled || s.events.includes(name),
      } satisfies MilestoneService,
    }),

    tick(s, ctx) {
      if (ctx.tick % ctx.config.checkTicks !== 0 || s.open.every((o) => o === 1)) return;
      const stores = ctx.service('stores');
      s.held = new Set(stores.goodsHeld());
      if (stores.networkCount() >= 2) insertSorted(s.events, 'second-network');
      scan(s, ctx);
      check(s, ctx);
    },

    commands: {
      /** { building } — open a building now (dev console; a scenario's script). */
      'unlocks/grant'(s, d, ctx) {
        if (!isObj(d) || typeof d['building'] !== 'string') return;
        const r = s.rules.findIndex((x) => x.building === d['building']);
        if (r >= 0) unlock(s, r, ctx);
      },
      /** { kind } — a deposit kind found, as a prospector would report it ('deposit/found'). */
      'unlocks/depositFound'(s, d, ctx) {
        if (!isObj(d) || typeof d['kind'] !== 'string') return;
        insertSorted(s.deposits, d['kind']);
        check(s, ctx);
      },
      /** { name } — reach a milestone, as a module would with 'unlocks/milestone'. */
      'unlocks/milestone'(s, d, ctx) {
        if (!isObj(d) || typeof d['name'] !== 'string') return;
        insertSorted(s.events, d['name']);
        check(s, ctx);
      },
    },

    on: {
      'deposit/found'(s, { kind }, ctx) {
        if (typeof kind !== 'string' || !insertSorted(s.deposits, kind)) return;
        check(s, ctx);
      },
      'unlocks/milestone'(s, { name }, ctx) {
        if (typeof name !== 'string' || !insertSorted(s.events, name)) return;
        check(s, ctx);
      },
    },

    console: {
      unlock: {
        help: 'Unlock a building type now',
        usage: '<building>',
        command: 'unlocks/grant',
        parse: (args) => (maxArgs(args, 1), { building: wordArg(args, 0, 'building') }),
      },
      prospected: {
        help: 'Count a deposit kind as found, as prospecting would (stand-in until prospectors exist)',
        usage: '<deposit>',
        command: 'unlocks/depositFound',
        parse: (args) => (maxArgs(args, 1), { kind: wordArg(args, 0, 'deposit') }),
      },
      milestone: {
        help: 'Reach a milestone (e.g. military), which may unlock buildings',
        usage: '<name>',
        command: 'unlocks/milestone',
        parse: (args) => (maxArgs(args, 1), { name: wordArg(args, 0, 'name') }),
      },
    },

    queries: {
      unlocks: {
        help: 'Unlocked buildings in order (with the day they opened), and what each locked one still needs',
        run(s, args, ctx) {
          maxArgs(args, 0);
          const world = ctx.service('world');
          const visible = (name: string) => world.depositVisible(world.depositKinds.indexOf(name));
          const opened: { building: string; tick: number }[] = [];
          for (let i = 0; i < s.log.length; i += 2)
            opened.push({ building: s.rules[s.log[i + 1]!]!.building, tick: s.log[i]! });
          return {
            opened,
            atStart: s.rules
              .filter((r, i) => s.open[i] && !opened.some((o) => o.building === r.building))
              .map((r) => r.building),
            locked: s.rules
              .filter((_, i) => !s.open[i])
              .map((r) => ({ building: r.building, needs: needsOf(s, r, visible) })),
            deposits: [...s.deposits],
            milestones: [...s.events],
          };
        },
      },
    },

    /** A save from before some buildings were added gets their rules. The others keep the ones it has. */
    upgrade(s, ctx) {
      const old = s.rules;
      const added = rulesFor(ctx.config).filter((r) => !old.some((o) => o.building === r.building));
      if (added.length === 0) return;
      const wasOpen = new Set(old.filter((_, i) => s.open[i]));
      s.rules = [...old, ...added].sort((a, b) => (a.building < b.building ? -1 : 1));
      s.open = Uint8Array.from(s.rules, (r) =>
        Number(wasOpen.has(r) || (added.includes(r) && openAtStart(ctx.config, r))),
      );
      s.log = s.log.map((v, i) => (i % 2 === 0 ? v : s.rules.indexOf(old[v]!)));
    },

    hash: hashState,

    snapshot(s, ctx): UnlocksSnapshot {
      const world = ctx.service('world');
      const visible = (name: string) => world.depositVisible(world.depositKinds.indexOf(name));
      const recent: UnlocksSnapshot['recent'] = [];
      const n = s.log.length / 2;
      for (let k = Math.max(0, n - RECENT); k < n; k++)
        recent.push({ seq: k + 1, tick: s.log[2 * k]!, building: s.rules[s.log[2 * k + 1]!]!.building });
      return {
        enabled: ctx.config.enabled,
        locked: s.rules
          .filter((_, i) => !s.open[i])
          .map((r) => ({ building: r.building, needs: needsOf(s, r, visible) })),
        recent,
      };
    },
  });
}
