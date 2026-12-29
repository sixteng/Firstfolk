import {
  doorOfRotation,
  hexDistance,
  offsetSteps,
  offsetToAxial,
  CHUNK_SIZE,
  type Offset,
} from '@game/world';
import type { Craft, Goal } from './config';
import {
  armsWant,
  count,
  held,
  HOME,
  HOUSE,
  isAngry,
  leaningOf,
  NEIGHBOUR,
  room,
  stands,
  stock,
  targetOf,
  TOWER,
  want,
  type Building,
  type Ctx,
  type Rules,
  type Town,
} from './town';

export const apart = (a: Offset, b: Offset): number =>
  hexDistance(offsetToAxial(a.col, a.row), offsetToAxial(b.col, b.row));

/** Tiles within `radius` of one, by row, then column. */
export function eachWithin(
  ctx: Ctx,
  at: Offset,
  radius: number,
  step: number,
  each: (t: Offset) => void,
): void {
  const { layers } = ctx.service('world');
  for (let row = at.row - radius; row <= at.row + radius; row += step)
    for (let col = at.col - radius; col <= at.col + radius; col += step)
      if (layers.inBounds(col, row) && apart(at, { col, row }) <= radius) each({ col, row });
}

/** Tiles with something in the ground within `radius` of one, whoever owns them. */
export function depositsNear(
  ctx: Ctx,
  at: Offset,
  radius: number,
): { col: number; row: number; kind: string; amount: number }[] {
  const world = ctx.service('world');
  const { size, layers } = world;
  const layer = layers.sparseLayer('deposits');
  const out = [];
  const chunk = (n: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor(n / CHUNK_SIZE)));
  for (let y = chunk(at.row - radius, size.heightChunks); y <= chunk(at.row + radius, size.heightChunks); y++)
    for (let x = chunk(at.col - radius, size.widthChunks); x <= chunk(at.col + radius, size.widthChunks); x++)
      for (const k of layer.tilesInChunk(y * size.widthChunks + x)) {
        const t = { col: k % layers.widthTiles, row: Math.floor(k / layers.widthTiles) };
        if (apart(at, t) > radius) continue;
        const d = world.deposit(t.col, t.row);
        if (d && d.amount > 0) out.push({ ...t, kind: world.depositKinds[d.kind]!, amount: d.amount });
      }
  return out;
}

/** What they decide to put up, and where. */
export interface Plan {
  type: string;
  col: number;
  row: number;
  cost: { good: string; amount: number }[];
  ticks: number;
}

/** One sitting of the council: what it looked up is only good for that. */
interface Sitting {
  r: Rules;
  t: Town;
  ctx: Ctx;
  /** Tiles they hold with a way home, once anybody asks. */
  own: Offset[] | null;
  asked: Set<string>;
  missing: string;
  /** Spots that turned out not to take a building today. */
  not: readonly Offset[];
}

const radiusOf = (r: Rules, b: Building): number =>
  b.type === HOME ? r.config.homeRadius : b.type === TOWER ? r.config.towerRadius : 0;

/** What their door has a way to, some tiles past what they hold. */
function wayOut(r: Rules, t: Town, ctx: Ctx) {
  const home = t.buildings[0]!;
  const door = ctx.service('world').doorOf(home.col, home.row) ?? home;
  const reach = 8 + Math.max(...t.buildings.map((b) => apart(b, home) + radiusOf(r, b)));
  const pf = ctx.service('pathfinding');
  return { home, reach, field: pf.field(pf.profile(r.config.profile), door.col, door.row, reach) };
}

/** How much ground their door has a way to: a building that costs them much of it closes them in. */
export function openGround(r: Rules, t: Town, ctx: Ctx): number {
  const { home, reach, field } = wayOut(r, t, ctx);
  let n = 0;
  eachWithin(ctx, home, reach, 1, (at) => {
    if (field.costAt(at.col, at.row) >= 0) n++;
  });
  return n;
}

function ownLand(s: Sitting): Offset[] {
  if (s.own) return s.own;
  const { r, t, ctx } = s;
  const land = ctx.service('land');
  const world = ctx.service('world');
  const field = wayOut(r, t, ctx).field;
  const seen = new Set<number>();
  s.own = [];
  for (const b of t.buildings) {
    if (!stands(b) || radiusOf(r, b) === 0) continue;
    eachWithin(ctx, b, radiusOf(r, b), 1, (at) => {
      const k = at.row * world.layers.widthTiles + at.col;
      if (seen.has(k) || land.ownerAt(at.col, at.row) !== NEIGHBOUR) return;
      seen.add(k);
      if (field.costAt(at.col, at.row) >= 0) s.own!.push(at);
    });
  }
  return s.own;
}

/** Whether a thing fits there, its door on their own land too. */
function fits(s: Sitting, at: Offset, kind: 'house' | 'building', type: string): boolean {
  const world = s.ctx.service('world');
  if (world.othersCanBuild(at.col, at.row, kind, type) !== null) return false;
  const facing = world.facingFor(at.col, at.row);
  if (facing < 0) return false;
  const [dc, dr] = offsetSteps(at.row)[doorOfRotation(facing)]!;
  return s.ctx.service('land').ownerAt(at.col + dc, at.row + dr) === NEIGHBOUR;
}

/** The best free spot by `score` (highest first; ties: the first one looked at), or null. */
function spot(
  s: Sitting,
  kind: 'house' | 'building',
  type: string,
  score: (at: Offset) => number,
): Offset | null {
  const ranked = ownLand(s)
    .map((at, i) => ({ at, i, n: score(at) }))
    .filter((x) => x.n > -Infinity && !s.not.some((o) => o.col === x.at.col && o.row === x.at.row))
    .sort((a, b) => b.n - a.n || a.i - b.i);
  return ranked.find((x) => fits(s, x.at, kind, type))?.at ?? null;
}

const nearHome = (s: Sitting) => (at: Offset) => -apart(at, s.t.buildings[0]!);

/** A tower on their edge that brings them nearer to a tile, or null if none would. */
function towerTowards(s: Sitting, goal: Offset): Plan | null {
  const { r, t } = s;
  const towers = count(t, TOWER);
  const most = leaningOf(r, t).towers + (isAngry(t) ? r.config.soldiers.moreTowers : 0);
  if (towers >= most || (towers + 1) * 6 > t.people) return null;
  const at = spot(s, 'building', TOWER, (x) => -apart(x, goal));
  if (!at) return null;
  // It must win real ground towards it, or they would never get there.
  const before = Math.min(
    ...t.buildings.filter((b) => radiusOf(r, b) > 0).map((b) => apart(b, goal) - radiusOf(r, b)),
  );
  if (apart(at, goal) - r.config.towerRadius > before - 3) return null;
  return { type: TOWER, ...at, cost: r.config.towerCost, ticks: r.config.towerTicks };
}

/** Where a new workplace of this kind would go, or the tower that opens the way to it. */
function place(s: Sitting, craft: Craft): Plan | null {
  const { r, t, ctx } = s;
  const plan = (at: Offset): Plan => ({
    type: craft.building,
    ...at,
    cost: craft.cost,
    ticks: craft.buildTicks,
  });
  const resource = craft.recipes.find((x) => x.resource !== '')?.resource;
  if (!resource) {
    const at = spot(s, 'building', craft.building, nearHome(s));
    return at && plan(at);
  }
  const resources = ctx.service('resources');
  const land = ctx.service('land');
  const others = t.buildings.filter((b) => b.type === craft.building);
  const seek = r.config.seeks.find((x) => x.resource === resource);
  if (!seek) {
    // Trees, fields, water: a look at every ninth tile is enough.
    const near = nearHome(s);
    const at = spot(s, 'building', craft.building, (x) => {
      if (x.col % 3 !== 0 || x.row % 3 !== 0) return -Infinity;
      const n = resources.tiles?.(resource, x.col, x.row) ?? 0;
      if (n < 6) return -Infinity;
      const crowd = others.reduce((sum, b) => sum + Math.max(0, 12 - apart(b, x)), 0);
      return Math.min(n, 60) - crowd * 4 + near(x);
    });
    if (at) return plan(at);
    // Nothing good on their land: a tower towards the best nobody owns.
    let best: Offset | null = null;
    let most = 20;
    eachWithin(ctx, t.buildings[0]!, r.config.homeRadius * 2, 5, (x) => {
      if (land.ownerAt(x.col, x.row) !== 0) return;
      const n = resources.tiles?.(resource, x.col, x.row) ?? 0;
      if (n > most) [best, most] = [x, n];
    });
    return best && towerTowards(s, best);
  }
  const at = spot(s, 'building', craft.building, (x) => {
    const n = resources.left?.(resource, x.col, x.row) ?? 0;
    return n < Math.min(20, r.config.seekLeast) ? -Infinity : n;
  });
  if (at) return plan(at);
  // None on their land: the nearest that is nobody's. What the player holds is out of the question.
  const home = t.buildings[0]!;
  const far = isAngry(t) ? Math.max(r.config.seekRadius, r.config.soldiers.seekRadius) : r.config.seekRadius;
  const free = depositsNear(ctx, home, far).filter(
    (d) => d.kind === seek.deposit && land.ownerAt(d.col, d.row) === 0,
  );
  const holds = t.buildings.filter((b) => radiusOf(r, b) > 0);
  const near = (d: Offset) => Math.min(...holds.map((b) => apart(b, d)));
  const seen: Offset[] = [];
  for (const d of [...free].sort((a, b) => near(a) - near(b) || a.row - b.row || a.col - b.col)) {
    if (seen.some((x) => apart(x, d) <= 6)) continue;
    seen.push(d);
    if (seen.length > 4) break;
    const amount = free.reduce((n, x) => n + (apart(x, d) <= 6 ? x.amount : 0), 0);
    if (amount < r.config.seekLeast) continue;
    const tower = towerTowards(s, d);
    if (tower) return tower;
  }
  return null;
}

/** Whether they have a workplace for it. */
const made = (s: Sitting, good: string): boolean =>
  (s.r.makers.get(good) ?? []).some((m) => count(s.t, m.building) > 0);

/** What would get them more of a good: a workplace, what it runs on first, or land to put it on. */
function getMore(s: Sitting, good: string): Plan | null {
  const { r, t } = s;
  if (s.asked.has(good)) return null;
  s.asked.add(good);
  for (const craft of r.makers.get(good) ?? []) {
    const have = count(t, craft.building);
    const recipe = craft.recipes.find((x) => x.outputs.some((o) => o.good === good))!;
    let fed = true;
    for (const slot of recipe.inputs) {
      if (slot.some((a) => stock(r, t, a.good) >= a.amount * 2)) continue;
      fed = false;
      for (const a of slot) {
        const plan = getMore(s, a.good);
        if (plan) return plan;
      }
      // Somebody makes it already, or nobody can.
      if (slot.some((a) => made(s, a.good))) fed = have === 0;
    }
    const most = 1 + Math.floor(t.people / r.peoplePer.get(craft.building)!);
    if (!fed || have >= most) continue;
    const plan = place(s, craft);
    if (plan) return plan;
    if (have === 0) s.missing ||= good;
  }
  return null;
}

/** A plan they have the goods for: if not, whatever gets them those. Null: wait. */
function afford(s: Sitting, plan: Plan): Plan | null {
  const short = plan.cost.find((c) => stock(s.r, s.t, c.good) < c.amount);
  if (!short) return plan;
  const first = getMore(s, short.good);
  return first && first.cost.every((c) => stock(s.r, s.t, c.good) >= c.amount) ? first : null;
}

/** The goals they fall short of, worst first. */
const shortOf = (s: Sitting) =>
  s.r.config.goals
    .filter((g) => !g.between)
    // What they can't make at all comes first, however much they brought.
    .map((g, i) => ({
      g,
      i,
      want: g.goods.some((good) => made(s, good)) ? want(s.r, s.t, g) : armsWant(s.r, s.t, g) || g.weight,
    }))
    .filter((x) => x.want > 0)
    .sort((a, b) => b.want - a.want || a.i - b.i);

/** Goals they have less than half of what they want for, by their first good. */
export const wanting = (r: Rules, t: Town): string[] =>
  r.config.goals.filter((g) => !g.between && held(r, t, g) * 2 < targetOf(r, t, g)).map((g) => g.goods[0]!);

/**
 * What they miss most and can neither make nor claim land for, worst first.
 * What they do make, but not nearly enough of for a season (`long`), counts too.
 * `missing`: what is lacking on the way there, the good itself for one they would dig.
 */
export function unmet(
  r: Rules,
  t: Town,
  ctx: Ctx,
  long: readonly string[],
): { goal: Goal; missing: string }[] {
  const s: Sitting = { r, t, ctx, own: null, asked: new Set(), missing: '', not: [] };
  const out: { goal: Goal; missing: string }[] = [];
  for (const { g } of shortOf(s)) {
    s.missing = '';
    s.asked = new Set();
    if (want(r, t, g) === 0) continue;
    if (!long.includes(g.goods[0]!) && g.goods.some((good) => made(s, good) || getMore(s, good))) continue;
    out.push({ goal: g, missing: s.missing || g.goods[0]! });
  }
  return out;
}

/** What they put up next, if anything; `not`: spots that were tried and won't do. */
export function decide(r: Rules, t: Town, ctx: Ctx, not: readonly Offset[] = []): Plan | null {
  const s: Sitting = { r, t, ctx, own: null, asked: new Set(), missing: '', not };
  const goals = shortOf(s);
  t.lacks = '';
  if (t.people >= room(r, t) && t.hungry === 0 && t.people < r.config.mostPeople) {
    const at = spot(s, 'house', HOUSE, nearHome(s));
    const plan =
      at && afford(s, { type: HOUSE, ...at, cost: r.config.houseCost, ticks: r.config.houseTicks });
    if (plan) return plan;
  }
  for (const { g } of goals) {
    s.missing = '';
    for (const good of g.goods) {
      const plan = getMore(s, good);
      if (plan) return afford(s, plan);
    }
    if (s.missing && !g.goods.some((good) => made(s, good))) t.lacks ||= s.missing;
  }
  // Nothing pressing: some people like land for its own sake.
  if (count(t, TOWER) < leaningOf(r, t).landTowers) {
    const home = t.buildings[0]!;
    const land = ctx.service('land');
    const free = depositsNear(ctx, home, r.config.seekRadius)
      .filter((d) => land.ownerAt(d.col, d.row) === 0)
      .sort((a, b) => apart(a, home) - apart(b, home) || a.row - b.row || a.col - b.col)[0];
    const plan = free && towerTowards(s, free);
    if (plan) return afford(s, plan);
  }
  return null;
}
