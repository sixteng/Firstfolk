import type { ModuleContext } from '@game/sim';
import type { Craft, CraftRecipe, Goal, Leaning, RivalsConfig, Ware } from './config';
import type { Dealings } from './demands';

/** The land layer's value for the neighbours' land. */
export const NEIGHBOUR = 2;
export const HOME = 'hq';
export const HOUSE = 'house';
export const TOWER = 'guard-tower';

export interface Building {
  type: string;
  col: number;
  row: number;
  /** Builder-ticks still to do; 0 = it stands. */
  toBuild: number;
  /** People working (or on guard) there today. */
  staff: number;
  /** Worker-ticks done towards the next piece. */
  work: number;
  /** What a bad harvest left over, in hundredths. */
  part: number;
  /** Days in a row there was nothing left to work. */
  idle: number;
}

/** Everything the neighbours are. Goods are one pile: nobody carries them about. */
export interface Town {
  /** The day they came. */
  since: number;
  leaning: number;
  people: number;
  /** The first one is their home. */
  buildings: Building[];
  /** By the module's list of goods. */
  goods: number[];
  /** Worker-ticks left in the tools in hand, per kind of tool. */
  tools: number[];
  /** Person-days since the last unit eaten, heat still in the hearth, and hundredths of a newcomer. */
  meal: number;
  heat: number;
  coming: number;
  /** Days in a row they went hungry and cold. */
  hungry: number;
  cold: number;
  /** The good they want and have no way to get now; '' = none. */
  lacks: string;
  /** Person-days since the last piece of clothing wore out. Absent until they first wear any. */
  worn?: number;
  /** What they ask of the player, and how that went. Absent until their first dawn with demands. */
  dealings?: Dealings;
  /** What changed hands, by season and good, oldest first. Absent until the first trade. */
  traded?: Traded[];
}

export interface Traded {
  /** From 0, as the calendar counts them. */
  year: number;
  season: number;
  good: string;
  /** Units they got and gave. */
  got: number;
  gave: number;
  /** The day of the last of it. */
  last: number;
}

export type Ctx = ModuleContext<RivalsConfig>;

/** What never changes in a game, worked out once. */
export interface Rules {
  config: RivalsConfig;
  goods: string[];
  index: Map<string, number>;
  /** The workplaces they know, by building id, and which of them make a good. */
  crafts: Map<string, Craft>;
  makers: Map<string, Craft[]>;
  peoplePer: Map<string, number>;
  /** The goal each good serves. */
  goalOf: Map<string, Goal>;
  wares: Map<string, Ware>;
}

export function rulesOf(config: RivalsConfig, all: readonly Craft[]): Rules {
  const goods = new Set<string>();
  const crafts = new Map<string, Craft>();
  const makers = new Map<string, Craft[]>();
  const goalOf = new Map<string, Goal>();
  for (const { building } of config.workplaces) {
    const craft = all.find((c) => c.building === building)!;
    crafts.set(building, craft);
    for (const r of craft.recipes) {
      for (const slot of r.inputs) for (const a of slot) goods.add(a.good);
      for (const o of r.outputs) {
        goods.add(o.good);
        const list = makers.get(o.good);
        if (!list) makers.set(o.good, [craft]);
        else if (!list.includes(craft)) list.push(craft);
      }
    }
  }
  for (const good of config.food) goods.add(good);
  for (const goal of config.goals)
    for (const good of goal.goods) {
      goods.add(good);
      goalOf.set(good, goal);
    }
  for (const g of [
    ...config.goods,
    ...config.fuels,
    ...config.tools,
    ...config.houseCost,
    ...config.towerCost,
  ])
    goods.add(g.good);
  const list = [...goods].sort();
  for (const w of config.wares)
    // They would lose it without a word.
    if (!goalOf.has(w.good)) throw new Error(`rivals.wares: they have no use for "${w.good}"`);
  return {
    config,
    goods: list,
    index: new Map(list.map((g, i) => [g, i])),
    crafts,
    makers,
    peoplePer: new Map(config.workplaces.map((w) => [w.building, w.peoplePer])),
    goalOf,
    wares: new Map(config.wares.map((w) => [w.good, w])),
  };
}

export const stock = (r: Rules, t: Town, good: string): number => t.goods[r.index.get(good) ?? -1] ?? 0;
export const add = (r: Rules, t: Town, good: string, n: number): void => {
  const i = r.index.get(good);
  if (i !== undefined) t.goods[i]! += n;
};
export const leaningOf = (r: Rules, t: Town): Leaning => r.config.leanings[t.leaning]!;
export const stands = (b: Building): boolean => b.toBuild === 0;
export const count = (t: Town, type: string): number =>
  t.buildings.reduce((n, b) => n + (b.type === type ? 1 : 0), 0);

/** How far these people put a goal above (or below) the usual, in percent. */
const taste = (r: Rules, t: Town, goal: Goal): number =>
  leaningOf(r, t).goals.find((g) => goal.goods.includes(g.good))?.percent ?? 100;

/** Units they want in store for a goal, and units they have. */
export const targetOf = (r: Rules, t: Town, goal: Goal): number =>
  Math.floor(((goal.least * 10 + goal.perTen * t.people) * taste(r, t, goal)) / 1000);
export const held = (r: Rules, t: Town, goal: Goal): number =>
  goal.goods.reduce((n, g) => n + stock(r, t, g), 0);

/** How much they miss what a goal is for: 0 with enough in store, its whole weight with nothing. */
export function want(r: Rules, t: Town, goal: Goal): number {
  const percent = taste(r, t, goal);
  const target = targetOf(r, t, goal);
  if (target <= 0) return 0;
  const have = held(r, t, goal);
  return Math.max(0, Math.floor(((target - have) * goal.weight * percent) / (target * 100)));
}

export const wantOf = (r: Rules, t: Town, good: string): number => {
  const goal = r.goalOf.get(good);
  return goal ? want(r, t, goal) : 0;
};

/** Units of a good they can do without. */
export function spare(r: Rules, t: Town, good: string): number {
  const goal = r.goalOf.get(good);
  return goal ? Math.max(0, Math.min(stock(r, t, good), held(r, t, goal) - targetOf(r, t, goal))) : 0;
}

/** What was traded in the last `customerDays` days. */
export const lately = (r: Rules, t: Town, ctx: Ctx): Traded[] => {
  const { ticksPerDay } = ctx.service('time');
  const since = Math.floor(ctx.tick / ticksPerDay) - r.config.customerDays;
  return (t.traded ?? []).filter((x) => x.last > since);
};

/**
 * How much they want to make a good: what they miss first, then some to sell.
 * With a customer, selling is as urgent as what the customer brings is missed,
 * and they make as much again as they sold.
 */
function urge(r: Rules, t: Town, good: string, trade: readonly Traded[]): number {
  const missed = wantOf(r, t, good);
  const ware = r.wares.get(good);
  if (missed > 0 || !ware?.sells) return missed;
  let extra = Math.floor((ware.extra * leaningOf(r, t).selling) / 100);
  let weight = r.config.sellWeight;
  for (const x of trade) {
    if (x.good === good) extra += x.gave;
    if (x.got > 0) weight = Math.max(weight, wantOf(r, t, x.good));
  }
  return spare(r, t, good) < extra ? weight : 0;
}

/**
 * The good of each slot they would use now, or null while something is not
 * there, or is missed more than what it would make: nobody smokes their last fish.
 */
function inputsOf(r: Rules, t: Town, recipe: CraftRecipe, worth: number): Job['inputs'] | null {
  const free = (good: string) => r.goalOf.get(good)?.between || wantOf(r, t, good) < worth;
  const out = [];
  for (const slot of recipe.inputs) {
    const pick = slot.find((a) => stock(r, t, a.good) >= a.amount && free(a.good));
    if (!pick) return null;
    out.push(pick);
  }
  return out;
}

interface Job {
  recipe: CraftRecipe;
  want: number;
  inputs: { good: string; amount: number }[];
}

/** The recipe a workplace works at now: the one whose good they miss most, of those it can. */
function recipeOf(r: Rules, t: Town, craft: Craft, season: string, trade: readonly Traded[]): Job | null {
  let best: Job | null = null;
  for (const recipe of craft.recipes) {
    if (recipe.season !== '' && recipe.season !== season) continue;
    const w = recipe.outputs.reduce((n, o) => Math.max(n, urge(r, t, o.good, trade)), 0);
    if (w === 0 || (best && w <= best.want)) continue;
    const inputs = inputsOf(r, t, recipe, w);
    if (inputs) best = { recipe, want: w, inputs };
  }
  return best;
}

const canWork = (ctx: Ctx, recipe: CraftRecipe, b: Building): boolean =>
  recipe.resource === '' || ctx.service('resources').canWork(recipe.resource, b.col, b.row);

/** Dawn: hands go where they are missed most. */
export function assign(r: Rules, t: Town, ctx: Ctx): void {
  const { config } = r;
  const season = ctx.service('time').date().seasonName;
  const trade = lately(r, t, ctx);
  let hands = Math.floor((t.people * config.handsPercent) / 100);
  const jobs: { b: Building; want: number; workers: number }[] = [];
  for (const b of t.buildings) {
    b.staff = 0;
    if (!stands(b)) {
      b.staff = Math.min(hands, config.builders);
      hands -= b.staff;
    } else if (b.type === TOWER) {
      b.staff = Math.min(hands, 1);
      hands -= b.staff;
    } else {
      const craft = r.crafts.get(b.type);
      if (!craft) continue;
      const works = craft.recipes.filter((x) => x.season === '' || x.season === season);
      if (works.length === 0) continue;
      if (works.every((x) => !canWork(ctx, x, b))) {
        b.idle++;
        continue;
      }
      b.idle = 0;
      const now = recipeOf(r, t, craft, season, trade);
      if (now) jobs.push({ b, want: now.want, workers: craft.workers });
    }
  }
  // One pair of hands to each first, so a chain has all its links manned.
  jobs.sort((x, y) => y.want - x.want || x.b.row - y.b.row || x.b.col - y.b.col);
  for (let round = 0; hands > 0 && round < 8; round++)
    for (const j of jobs) {
      if (hands === 0) break;
      if (j.b.staff >= j.workers) continue;
      j.b.staff++;
      hands--;
    }
}

/** Worker-ticks out of `ticks` at work, with the tools there are. Tools wear as they are used. */
function withTools(r: Rules, t: Town, craft: Craft, ticks: number): number {
  if (!craft.needsTools) return ticks;
  const { tools, bareHandsPercent } = r.config;
  for (let k = 0; k < tools.length; k++) {
    while (t.tools[k]! < ticks && stock(r, t, tools[k]!.good) > 0) {
      add(r, t, tools[k]!.good, -1);
      t.tools[k]! += tools[k]!.ticks;
    }
    if (t.tools[k]! < ticks) continue;
    t.tools[k]! -= ticks;
    return ticks;
  }
  return Math.floor((ticks * bareHandsPercent) / 100);
}

/** A day's work of one building, done in one go. */
export function work(r: Rules, t: Town, ctx: Ctx, b: Building): void {
  const craft = r.crafts.get(b.type);
  if (!craft || !stands(b) || b.staff === 0) return;
  const time = ctx.service('time');
  const season = time.date().seasonName;
  const day = Math.floor((time.ticksPerDay * r.config.workPercent) / 100);
  const trade = lately(r, t, ctx);
  b.work += withTools(r, t, craft, b.staff * day);
  for (;;) {
    const now = recipeOf(r, t, craft, season, trade);
    if (!now || !canWork(ctx, now.recipe, b)) {
      // Nothing (more) to do: the rest of the day is lost.
      b.work = 0;
      return;
    }
    const { recipe } = now;
    if (b.work < recipe.workTicks) return;
    b.work -= recipe.workTicks;
    for (const i of now.inputs) add(r, t, i.good, -i.amount);
    if (recipe.resource !== '') ctx.service('resources').take(recipe.resource, b.col, b.row);
    const share = recipe.season === '' ? 100 : ctx.service('seasons').harvestPercent(recipe.season);
    for (const o of recipe.outputs) {
      if (share === 100) add(r, t, o.good, o.amount);
      else {
        b.part += o.amount * share;
        add(r, t, o.good, Math.floor(b.part / 100));
        b.part %= 100;
      }
    }
  }
}

/** Units of food in store. */
export const food = (r: Rules, t: Town): number => r.config.food.reduce((n, g) => n + stock(r, t, g), 0);

export const room = (r: Rules, t: Town): number =>
  r.config.people +
  t.buildings.reduce((n, b) => n + (b.type === HOUSE && stands(b) ? r.config.houseRoom : 0), 0);

/** Dawn: they eat and heat, and some leave or come. */
export function live(r: Rules, t: Town, ctx: Ctx): void {
  const { config } = r;
  t.meal += t.people;
  let short = false;
  while (t.meal >= config.mealDays) {
    t.meal -= config.mealDays;
    // What there is most of goes first.
    const dish = [...config.food].sort((a, b) => stock(r, t, b) - stock(r, t, a))[0];
    if (dish && stock(r, t, dish) > 0) add(r, t, dish, -1);
    else short = true;
  }
  t.hungry = short ? t.hungry + 1 : 0;

  let freezing = false;
  if (ctx.service('time').date().seasonName === config.coldSeason) {
    t.heat -= Math.floor((t.people * config.heatPerHead * ctx.service('seasons').fuelPercent()) / 100);
    while (t.heat < 0) {
      const fuel = config.fuels.find((f) => stock(r, t, f.good) > 0);
      if (!fuel) {
        t.heat = 0;
        freezing = true;
        break;
      }
      add(r, t, fuel.good, -1);
      t.heat += fuel.heat;
    }
  }
  t.cold = freezing ? t.cold + 1 : 0;

  const { clothing } = config;
  if (stock(r, t, clothing.good) > 0) {
    t.worn = (t.worn ?? 0) + t.people;
    const out = Math.min(Math.floor(t.worn / clothing.days), stock(r, t, clothing.good));
    add(r, t, clothing.good, -out);
    t.worn %= clothing.days;
  }

  const percent =
    (t.hungry > config.graceDays ? config.hungryLeavePercent : 0) +
    (t.cold > config.graceDays ? config.coldLeavePercent : 0);
  if (percent > 0) t.people -= Math.min(t.people, Math.ceil((t.people * percent) / 100));
  if (t.hungry > 0 || t.cold > 0) return;
  if (food(r, t) * config.mealDays < t.people * config.growFoodDays) return;
  if (t.people >= Math.min(room(r, t), config.mostPeople)) return;
  t.coming += config.growFlat + t.people * config.growPerHead;
  while (t.coming >= 100) {
    t.coming -= 100;
    t.people++;
  }
}
