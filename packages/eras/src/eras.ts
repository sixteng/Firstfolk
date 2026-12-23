import { defineModule, isObj, maxArgs, wordArg, type Hasher, type ModuleContext } from '@game/sim';
import type {} from '@game/outcome';
import type {} from '@game/unlocks';
import type {} from '@game/time';
import type {} from '@game/charter';

/**
 * One goal of an era, as data. `kind` says what is counted:
 * - people: settlers in all (`min`)
 * - winters: winters lived through (`min`)
 * - made: cycles of a recipe finished anywhere (`recipe`, `min`)
 * - found: a hidden deposit kind found by prospecting (`deposit`)
 * - networks: depot networks standing (`min`)
 * - stock: units of `goods` in one network, the HQ's (`where` "hq") or any (`min`)
 * - homes: `percent` of finished houses at house level `level` (from 0) or above
 * - meals: one network where every staffed workplace that eats rations last ate
 *   `tier` or better, with at least `min` such workplaces
 * - charter: Charter tiers finished (`min`): one ladder, so an era's rank-up
 *   waits for its Charter tier as well as its other milestones
 */
export interface Milestone {
  id: string;
  /** For the player: "40 settlers". */
  name: string;
  kind: 'people' | 'winters' | 'made' | 'found' | 'networks' | 'stock' | 'homes' | 'meals' | 'charter';
  min?: number;
  recipe?: string;
  deposit?: string;
  goods?: string[];
  where?: 'hq' | 'any';
  level?: number;
  percent?: number;
  tier?: string;
}

/** An era the settlement can rank up to. Its milestones are what it takes to leave it for the next one. */
export interface Era {
  id: string;
  name: string;
  milestones: Milestone[];
}

/** Every number is data (mods/base/mod.json `eras`). */
export interface ErasConfig {
  /** In order; the settlement starts in the first. Reaching era `id` emits milestone "rank-<id>". */
  eras: Era[];
  /** Milestones are checked this often, in ticks. */
  checkTicks: number;
  /** The season a winter milestone counts. */
  winterSeason: string;
}

export const ERAS_DEFAULTS: ErasConfig = { eras: [], checkTicks: 50, winterSeason: 'winter' };

/** What eras reads about homes. Declared here by its consumer and provided by population. */
export interface HomesService {
  /** Finished houses per level (index = level), the HQ's quarters not counted. */
  housesByLevel(): number[];
  /** The network the HQ stands in, -1 while there is none. */
  hqNetwork(): number;
  /**
   * Units of a good that people who eat from a network's depots may take next
   * dawn. The whole need for each food they eat, not a share; 0 for the rest.
   */
  nextMeals(network: number, good: string): number;
}

/** What eras reads about rations. Declared here by its consumer and provided by production. */
export interface MealsService {
  /**
   * Per network with any: staffed workplaces that eat rations, and how many
   * of them last ate `tier` or a better one. Sorted by network.
   */
  fedAtLeast(tier: string): { network: number; workplaces: number; fed: number }[];
}

declare module '@game/sim' {
  interface Services {
    homes: HomesService;
    meals: MealsService;
  }
}

export interface ErasState {
  /** Index of the era the settlement is in; eras.length once the last era's milestones are met too. */
  era: number;
  /** Per milestone of every era, flattened in config order: 1 once met. Permanent. */
  done: Uint8Array;
  winters: number;
  /** 1 while the day just started was in winter. */
  inWinter: number;
  /** Recipes some milestone counts, sorted, and cycles made of each. */
  recipes: string[];
  made: number[];
  /** Hidden deposit kinds found, sorted. */
  found: string[];
  /** Tick of each rank-up, in order. */
  log: number[];
}

export interface MilestoneSnapshot {
  id: string;
  name: string;
  done: boolean;
  have: number;
  need: number;
}

export interface ErasSnapshot {
  eras: { id: string; name: string }[];
  /** Index of the current era; eras.length once every milestone is met. */
  era: number;
  /** The current era's milestones, with progress. Empty once every era is done. */
  milestones: MilestoneSnapshot[];
  /** Every rank-up: `seq` counts from 1, so the UI can tell new ones; `era` is the era reached. */
  ranks: { seq: number; tick: number; era: number }[];
}

type Ctx = ModuleContext<ErasConfig>;

const KINDS: readonly Milestone['kind'][] = [
  'people',
  'winters',
  'made',
  'found',
  'networks',
  'stock',
  'homes',
  'meals',
  'charter',
];

/** Index of an era's first milestone in the flattened list. */
function firstOf(cfg: ErasConfig, era: number): number {
  let n = 0;
  for (let e = 0; e < era; e++) n += cfg.eras[e]!.milestones.length;
  return n;
}

function insertSorted(list: string[], v: string): boolean {
  if (list.includes(v)) return false;
  list.push(v);
  list.sort();
  return true;
}

/** How far a milestone is: `have` of `need`. Met once have >= need. */
function progress(s: ErasState, m: Milestone, ctx: Ctx): { have: number; need: number } {
  const min = m.min ?? 1;
  switch (m.kind) {
    case 'people':
      return { have: ctx.service('people').total(), need: min };
    case 'winters':
      return { have: s.winters, need: min };
    case 'made':
      return { have: s.made[s.recipes.indexOf(m.recipe!)] ?? 0, need: min };
    case 'found':
      return { have: s.found.includes(m.deposit!) ? 1 : 0, need: 1 };
    case 'networks':
      return { have: ctx.service('stores').networkCount(), need: min };
    case 'stock': {
      const net = ctx.service('network');
      const hq = ctx.service('homes').hqNetwork();
      const nets = m.where === 'hq' ? (hq >= 0 ? [hq] : []) : ctx.service('people').networks();
      let best = 0;
      for (const n of nets) {
        let units = 0;
        for (const g of m.goods ?? []) units += net.stock(n, g);
        best = Math.max(best, units);
      }
      return { have: best, need: min };
    }
    case 'homes': {
      const byLevel = ctx.service('homes').housesByLevel();
      let all = 0;
      let up = 0;
      byLevel.forEach((count, level) => {
        all += count;
        if (level >= (m.level ?? 0)) up += count;
      });
      // At least one house, and the share rounded up: half of 5 homes is 3.
      return { have: up, need: Math.max(1, Math.ceil((all * (m.percent ?? 100)) / 100)) };
    }
    case 'meals': {
      let best = { fed: 0, workplaces: Math.max(1, min) };
      for (const n of ctx.service('meals').fedAtLeast(m.tier!)) {
        if (n.workplaces < min) continue;
        if (n.fed === n.workplaces) return { have: n.fed, need: n.workplaces };
        if (n.fed * best.workplaces > best.fed * n.workplaces) best = n;
      }
      // Not met yet: show the closest network, one short of done at best.
      return { have: Math.min(best.fed, best.workplaces - 1), need: best.workplaces };
    }
    case 'charter':
      return { have: ctx.service('charter').tiersDone(), need: min };
  }
}

function rankUp(s: ErasState, ctx: Ctx): void {
  s.era++;
  s.log.push(ctx.tick);
  const next = ctx.config.eras[s.era];
  if (next) ctx.emit('unlocks/milestone', { name: `rank-${next.id}` });
}

/** Latch the current era's milestones that are met; rank up once all are. */
function check(s: ErasState, ctx: Ctx): void {
  const cfg = ctx.config;
  while (s.era < cfg.eras.length) {
    const era = cfg.eras[s.era]!;
    const first = firstOf(cfg, s.era);
    let all = true;
    era.milestones.forEach((m, i) => {
      if (s.done[first + i]) return;
      const p = progress(s, m, ctx);
      if (p.have >= p.need) s.done[first + i] = 1;
      else all = false;
    });
    if (!all) return;
    rankUp(s, ctx);
  }
}

function hashState(s: ErasState, h: Hasher): void {
  h.u32(s.era).bytes(s.done).u32(s.winters).u32(s.inWinter);
  h.u32(s.recipes.length);
  s.recipes.forEach((r, i) => h.string(r).u32(s.made[i]!));
  h.u32(s.found.length);
  for (const f of s.found) h.string(f);
  h.u32(s.log.length);
  for (const t of s.log) h.u32(t);
}

function validate(cfg: ErasConfig): void {
  if (!(cfg.checkTicks >= 1)) throw new Error('eras.checkTicks must be 1 or more');
  const ids = new Set<string>();
  for (const era of cfg.eras) {
    if (!/^[a-z][a-z0-9-]*$/.test(era.id))
      throw new Error(`eras: era id "${era.id}" must be lowercase words`);
    for (const m of era.milestones) {
      const at = `eras: milestone "${m.id}"`;
      if (ids.has(m.id)) throw new Error(`${at} is listed twice`);
      ids.add(m.id);
      if (!KINDS.includes(m.kind)) throw new Error(`${at} has unknown kind "${String(m.kind)}"`);
      if (m.kind === 'made' && !m.recipe) throw new Error(`${at} needs a recipe`);
      if (m.kind === 'found' && !m.deposit) throw new Error(`${at} needs a deposit`);
      if (m.kind === 'stock' && !m.goods?.length) throw new Error(`${at} needs goods`);
      if (m.kind === 'meals' && !m.tier) throw new Error(`${at} needs a tier`);
    }
  }
}

/**
 * The eras module: a settlement rank (Camp, Hamlet, Village, …) that goes up
 * once every milestone of the current era is met, in any order, its Charter
 * tier among them. With no eras listed it does nothing. A rank-up
 * emits 'unlocks/milestone' "rank-<era id>", so unlock rules and house levels
 * can wait for it. One rank for the one player there is today.
 */
export const erasModule = defineModule<ErasState, ErasConfig>({
  id: 'eras',
  needs: ['time', 'network', 'people', 'homes', 'meals', 'stores', 'charter'],
  defaults: ERAS_DEFAULTS,

  init(ctx) {
    validate(ctx.config);
    const recipes = [
      ...new Set(ctx.config.eras.flatMap((e) => e.milestones.flatMap((m) => (m.recipe ? [m.recipe] : [])))),
    ].sort();
    return {
      era: 0,
      done: new Uint8Array(firstOf(ctx.config, ctx.config.eras.length)),
      winters: 0,
      inWinter: 0,
      recipes,
      made: recipes.map(() => 0),
      found: [],
      log: [],
    };
  },

  tick(s, ctx) {
    if (ctx.tick % ctx.config.checkTicks === 0) check(s, ctx);
  },

  on: {
    'time/dayStarted'(s, _e, ctx) {
      const winter = ctx.service('time').date().seasonName === ctx.config.winterSeason ? 1 : 0;
      // A winter is lived through when the first day after it starts with anyone left.
      if (s.inWinter && !winter && ctx.service('people').total() > 0) s.winters++;
      s.inWinter = winter;
    },
    'production/produced'(s, { recipe }) {
      const i = s.recipes.indexOf(recipe);
      if (i >= 0) s.made[i]!++;
    },
    'deposit/found'(s, { kind }) {
      if (typeof kind === 'string') insertSorted(s.found, kind);
    },
  },

  commands: {
    /** { id } — count a milestone of the current era as met (dev console, playtests). */
    'eras/meet'(s, d, ctx) {
      if (!isObj(d) || typeof d['id'] !== 'string' || s.era >= ctx.config.eras.length) return;
      const i = ctx.config.eras[s.era]!.milestones.findIndex((m) => m.id === d['id']);
      if (i < 0) return;
      s.done[firstOf(ctx.config, s.era) + i] = 1;
      check(s, ctx);
    },
  },

  console: {
    'era-meet': {
      help: 'Count a milestone of the current era as met (see `eras` for ids)',
      usage: '<milestone>',
      command: 'eras/meet',
      parse: (args) => (maxArgs(args, 1), { id: wordArg(args, 0, 'milestone') }),
    },
  },

  queries: {
    eras: {
      help: 'The current era and its milestones with progress; winters lived through; rank-up days',
      stat: true,
      run(s, args, ctx) {
        maxArgs(args, 0);
        const snap = snapshotOf(s, ctx);
        return {
          era: ctx.config.eras[s.era]?.name ?? 'all eras reached',
          milestones: snap.milestones.map((m) => `${m.id}: ${m.have}/${m.need}${m.done ? ' done' : ''}`),
          winters: s.winters,
          ranks: snap.ranks.map((r) => ({ era: ctx.config.eras[r.era]?.name ?? 'done', tick: r.tick })),
        };
      },
    },
  },

  hash: hashState,

  snapshot: (s, ctx) => snapshotOf(s, ctx),
});

function snapshotOf(s: ErasState, ctx: Ctx): ErasSnapshot {
  const cfg = ctx.config;
  const era = cfg.eras[s.era];
  const first = firstOf(cfg, s.era);
  return {
    eras: cfg.eras.map((e) => ({ id: e.id, name: e.name })),
    era: s.era,
    milestones: (era?.milestones ?? []).map((m, i) => {
      const done = s.done[first + i] === 1;
      const p = progress(s, m, ctx);
      return { id: m.id, name: m.name, done, have: done ? Math.max(p.have, p.need) : p.have, need: p.need };
    }),
    ranks: s.log.map((tick, i) => ({ seq: i + 1, tick, era: i + 1 })),
  };
}
