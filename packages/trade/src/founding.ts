import type { Hasher } from '@game/sim';
import {
  advance,
  crosses,
  houseTile,
  goodId,
  liveHouses,
  net,
  networkOf,
  pf,
  profileOf,
  route,
  tileCol,
  tileRow,
  unload,
  workforce,
  type Ctx,
  type TradeState,
  type Walk,
} from './state';

/**
 * Founding parties. A trade house gathers goods and settlers, sends them off
 * as one caravan to a tile far from every network, and there they build a
 * trading post: a small depot, a trade house and homes in one, with a network
 * of its own. The party brings all it needs, so nothing is ever supplied
 * across networks except by trade.
 */

/** What a party is doing. */
export const enum PartyState {
  /** At its trade house: waiting for goods and settlers. */
  Gathering = 0,
  Out = 1,
  Building = 2,
  /** Coming home with all it took. */
  Back = 3,
}
const STATE_NAMES = ['gathering', 'travelling', 'building', 'returning'] as const;

export interface Party extends Walk {
  /** The trade house it leaves from and comes back to. */
  house: number;
  /** Where the post goes. rotation -1 = World picks the door. */
  col: number;
  row: number;
  rotation: number;
  state: PartyState;
  /** Settlers with it, and how many of those are clothed (known once they leave). */
  hands: number;
  clothed: number;
  /** Units it has, per entry of `foundingNeeds`. */
  got: number[];
  /** Ticks of building left. */
  left: number;
}

export interface PartySnapshot {
  house: number;
  /** The tile it founds a post on. */
  col: number;
  row: number;
  /** Where it is now. */
  atCol: number;
  atRow: number;
  state: (typeof STATE_NAMES)[number];
  settlers: { have: number; need: number };
  goods: Record<string, { have: number; need: number }>;
  /** Ticks until it is there, has built, or is home. 0 while it gets ready. */
  ticksLeft: number;
}

/** What a party takes and founds, for the UI. */
export interface FoundingInfo {
  /** The depot type it builds. */
  type: string;
  settlers: number;
  /** Ticks it takes to build. */
  buildTicks: number;
  goods: { good: string; amount: number }[];
}

/** All a party takes along: what the post costs and what goes into its store. */
export function foundingNeeds(ctx: Ctx): { good: string; amount: number }[] {
  const { cost, supplies } = ctx.config.founding;
  const needs = cost.map((c) => ({ ...c }));
  for (const { good, amount } of supplies) {
    const same = needs.find((n) => n.good === good);
    if (same) same.amount += amount;
    else needs.push({ good, amount });
  }
  return needs;
}

const partyOf = (s: TradeState, house: number) => s.parties?.find((p) => p.house === house);

/** Why no post can go on a tile (a build rule's reason), or null. */
function tileProblem(ctx: Ctx, col: number, row: number, rotation: number): string | null {
  const { type } = ctx.config.founding;
  if (!type) return 'no-parties';
  return ctx.service('world').canBuild(col, row, 'depot', type, rotation < 0 ? undefined : rotation);
}

/** Walking time along a path from a tile, in ticks. */
function ticksAlong(s: TradeState, ctx: Ctx, w: Walk): number {
  const profile = profileOf(ctx);
  let cost = -w.progress;
  let at = w.tile;
  for (let k = w.step; k < w.path.length; k++) {
    const next = w.path[k]!;
    const step = pf(ctx).stepCost(
      profile,
      tileCol(s, at),
      tileRow(s, at),
      tileCol(s, next),
      tileRow(s, next),
    );
    cost += step || 1000;
    at = next;
  }
  return Math.max(0, Math.ceil(cost / ctx.config.caravan.speed));
}

/** Whether a house could send a party to a tile, and how far it is. */
export function surveyPost(
  s: TradeState,
  ctx: Ctx,
  house: number,
  col: number,
  row: number,
  rotation = -1,
): { reason: string | null; tiles: number; ticks: number } {
  const refuse = (reason: string) => ({ reason, tiles: 0, ticks: 0 });
  const problem = tileProblem(ctx, col, row, rotation);
  if (problem !== null) return refuse(problem);
  if (partyOf(s, house)) return refuse('party-out');
  if (networkOf(s, ctx, house) < 0) return refuse('no-depot');
  const tile = houseTile(s, house);
  const path = route(s, ctx, tile, row * s.width + col);
  if (!path) return refuse('no-way');
  return {
    reason: null,
    tiles: path.length,
    ticks: ticksAlong(s, ctx, { tile, path, step: 0, progress: 0 }),
  };
}

/** The player sends a party: its house starts gathering. A refusal shows with the build rules' own. */
export function sendParty(
  s: TradeState,
  ctx: Ctx,
  house: number,
  col: number,
  row: number,
  rotation = -1,
): void {
  const { reason } = surveyPost(s, ctx, house, col, row, rotation);
  if (reason !== null) {
    ctx.service('world').rejectBuild(col, row, 'depot', reason);
    return;
  }
  const needs = foundingNeeds(ctx);
  (s.parties ??= []).push({
    house,
    col,
    row,
    rotation,
    state: PartyState.Gathering,
    hands: 0,
    clothed: 0,
    got: needs.map(() => 0),
    left: 0,
    tile: houseTile(s, house),
    path: new Int32Array(0),
    step: 0,
    progress: 0,
  });
  for (const { good, amount } of needs) net(ctx).request(s.hSite[house]!, good, amount);
}

/** One unit came to a house's doorstep that no order wants: its party takes it if it still needs it. */
export function takeForParty(s: TradeState, ctx: Ctx, house: number, good: string): boolean {
  const p = partyOf(s, house);
  if (p?.state !== PartyState.Gathering) return false;
  const i = foundingNeeds(ctx).findIndex((n, k) => n.good === good && p.got[k]! < n.amount);
  if (i < 0) return false;
  p.got[i]!++;
  return true;
}

/** Workers of a house quit: those waiting to leave with its party go first. */
export function handsLeft(s: TradeState, house: number, count: number): void {
  const p = house < 0 ? undefined : partyOf(s, house);
  if (p?.state === PartyState.Gathering) p.hands = Math.max(0, p.hands - count);
}

function forget(s: TradeState, p: Party): void {
  s.parties = s.parties!.filter((x) => x !== p);
  if (s.parties.length === 0) delete s.parties;
}

/** Everything a party has goes to a house's network. */
function unpack(s: TradeState, ctx: Ctx, p: Party): void {
  foundingNeeds(ctx).forEach((n, i) => unload(s, ctx, p.house, goodId(s, n.good), p.got[i]!));
}

/** A party that hasn't left yet is called off. */
function callOff(s: TradeState, ctx: Ctx, p: Party): void {
  const site = s.hSite[p.house]!;
  foundingNeeds(ctx).forEach((n, i) => net(ctx).withdraw?.(site, n.good, n.amount - p.got[i]!));
  unpack(s, ctx, p);
  workforce(ctx).release(site, p.hands);
  forget(s, p);
}

/** Home it goes, or to the nearest other trade house if its own is gone. */
function turnBack(s: TradeState, ctx: Ctx, p: Party): void {
  p.state = PartyState.Back;
  p.progress = 0;
  p.step = 0;
  if (!s.hAlive[p.house]) {
    const far = (h: number) =>
      Math.abs(s.hCol[h]! - tileCol(s, p.tile)) + Math.abs(s.hRow[h]! - tileRow(s, p.tile));
    const others = liveHouses(s).sort((a, b) => far(a) - far(b) || a - b);
    p.house = others[0] ?? p.house;
  }
  const home = houseTile(s, p.house);
  // No way home: straight in, slowly, as caravans do.
  p.path = p.tile === home ? new Int32Array(0) : (route(s, ctx, p.tile, home) ?? Int32Array.of(home));
}

/** The player calls a house's party back. */
export function recall(s: TradeState, ctx: Ctx, house: number): void {
  const p = partyOf(s, house);
  if (!p || p.state === PartyState.Back) return;
  if (p.state === PartyState.Gathering) callOff(s, ctx, p);
  else turnBack(s, ctx, p);
}

/** A trade house comes down: a party still getting ready there breaks up. */
export function dropParty(s: TradeState, ctx: Ctx, house: number): void {
  const p = partyOf(s, house);
  if (p?.state === PartyState.Gathering) callOff(s, ctx, p);
}

/** Tiles were built on: parties whose way led across them find another. */
export function reroute(s: TradeState, ctx: Ctx, blocked: ReadonlySet<number>): void {
  for (const p of s.parties ?? []) {
    if ((p.state !== PartyState.Out && p.state !== PartyState.Back) || !crosses(p, blocked)) continue;
    const way = route(s, ctx, p.tile, p.path[p.path.length - 1]!);
    if (way) {
      p.path = way;
      p.step = 0;
    }
  }
}

function gather(s: TradeState, ctx: Ctx, p: Party): void {
  const { settlers } = ctx.config.founding;
  const site = s.hSite[p.house]!;
  // Goods first: until they are all here the settlers do other work. Then the
  // next free ones come here before they take any job.
  if (foundingNeeds(ctx).some((n, i) => p.got[i]! < n.amount)) return;
  if (p.hands < settlers && ctx.tick % ctx.config.planEvery === 0)
    p.hands += workforce(ctx).claim(site, settlers - p.hands, true);
  if (p.hands < settlers) return;
  const problem = tileProblem(ctx, p.col, p.row, p.rotation);
  const path = problem === null ? route(s, ctx, p.tile, p.row * s.width + p.col) : null;
  if (!path) {
    ctx.service('world').rejectBuild(p.col, p.row, 'depot', problem ?? 'no-way');
    callOff(s, ctx, p);
    return;
  }
  p.clothed = workforce(ctx).setOut?.(site, p.hands) ?? 0;
  p.state = PartyState.Out;
  p.path = path;
}

/** Called with a party whose post now stands: opens the trade house in it. */
export type Opened = (p: Party, site: number, doorstep: number) => void;

/** The party is on its tile: false if it can't build (any more) and turns back. */
function mayBuild(s: TradeState, ctx: Ctx, p: Party): boolean {
  const reason = tileProblem(ctx, p.col, p.row, p.rotation);
  if (reason === null) return true;
  ctx.service('world').rejectBuild(p.col, p.row, 'depot', reason);
  turnBack(s, ctx, p);
  return false;
}

function build(s: TradeState, ctx: Ctx, p: Party, opened: Opened): void {
  if (--p.left > 0 || !mayBuild(s, ctx, p)) return;
  const { type, supplies, lines, beds } = ctx.config.founding;
  const { col, row } = p;
  const post = ctx.service('outposts').found({
    type,
    col,
    row,
    ...(p.rotation < 0 ? {} : { rotation: p.rotation }),
    goods: supplies,
    lines,
  });
  if (!post) {
    turnBack(s, ctx, p);
    return;
  }
  workforce(ctx).settle?.({ site: post.site, col, row, beds, count: p.hands, clothed: p.clothed });
  opened(p, post.site, post.doorstep);
  ctx.emit('trade/founded', { site: post.site, col, row });
  forget(s, p);
}

export function tickParties(s: TradeState, ctx: Ctx, opened: Opened): void {
  for (const p of [...(s.parties ?? [])]) {
    if (p.state === PartyState.Gathering) gather(s, ctx, p);
    else if (p.state === PartyState.Building) build(s, ctx, p, opened);
    else if (advance(s, ctx, p)) {
      if (p.state === PartyState.Out) {
        if (!mayBuild(s, ctx, p)) continue;
        p.state = PartyState.Building;
        p.left = ctx.config.founding.buildTicks;
      } else {
        unpack(s, ctx, p);
        workforce(ctx).comeHome?.(s.hAlive[p.house] ? s.hSite[p.house]! : -1, p.hands, p.clothed);
        forget(s, p);
      }
    }
  }
}

export function partySnapshots(s: TradeState, ctx: Ctx): PartySnapshot[] {
  const needs = foundingNeeds(ctx);
  return (s.parties ?? []).map((p) => {
    const goods: PartySnapshot['goods'] = {};
    needs.forEach((n, i) => (goods[n.good] = { have: p.got[i]!, need: n.amount }));
    return {
      house: p.house,
      col: p.col,
      row: p.row,
      atCol: tileCol(s, p.tile),
      atRow: tileRow(s, p.tile),
      state: STATE_NAMES[p.state]!,
      settlers: { have: p.hands, need: ctx.config.founding.settlers },
      goods,
      ticksLeft:
        p.state === PartyState.Gathering
          ? 0
          : p.state === PartyState.Building
            ? p.left
            : ticksAlong(s, ctx, p),
    };
  });
}

export function foundingInfo(ctx: Ctx): FoundingInfo | undefined {
  const { type, settlers, buildTicks } = ctx.config.founding;
  return type ? { type, settlers, buildTicks, goods: foundingNeeds(ctx) } : undefined;
}

export function hashParties(s: TradeState, h: Hasher): void {
  // Only games that sent a party: the others hash as before there were any.
  if (s.posts) {
    h.string('posts').u32(s.posts.length);
    for (const p of s.posts) h.i32(p.house).i32(p.site);
  }
  if (!s.parties) return;
  h.string('parties').u32(s.parties.length);
  for (const p of s.parties) {
    for (const v of [p.house, p.col, p.row, p.rotation, p.state, p.hands, p.clothed, p.left]) h.i32(v);
    for (const v of p.got) h.i32(v);
    h.i32(p.tile).i32(p.step).i32(p.progress).bytes(p.path);
  }
}
