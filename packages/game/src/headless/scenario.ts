import type { CharterSnapshot } from '@game/charter';
import { hexDistance, offsetToAxial } from '@game/world';
import { hashHex, SimConsole } from '../console/simConsole';
import type { GameMod } from '../sim/createGameSim';
import { encodeMapCode, NORMAL_MAP, type GameRules, type MapSettings } from '../sim/mapSettings';
import { startGame } from '../sim/saveGame';

/**
 * A scripted playtest: a reasonable build order played by a bot that reads the
 * map through console queries, so it works on any seed. While it runs, a
 * watcher samples the game once a day and flags stalls, porter deadlocks,
 * population collapse, trade ping-pong and slow ticks.
 *
 * Everything the bot does goes through the console's command stream, so the
 * run's `history` replays headlessly to the same state hash: that is the
 * determinism check.
 */

export interface Tile {
  col: number;
  row: number;
}

export interface ScenarioOptions {
  seed: number;
  /** Map settings. Default normal, as a new game in the browser. */
  map?: MapSettings;
  /** Game years to play (a year is four seasons). Default 2. */
  years?: number;
  /** Days to play instead of whole years, for looking at one moment. */
  days?: number;
  /** Console lines to run at the end, their output logged. */
  inspect?: readonly string[];
  mods?: readonly GameMod[];
  /**
   * Game rules. With `{ hiddenDeposits: false }` (the runner's --reveal) every
   * deposit is known and mines go straight in; otherwise the bot builds a
   * prospector's hut and waits for a find first.
   */
  rules?: Partial<GameRules>;
  /** Wall clock in ms, for tick timing. */
  clock?: () => number;
  /** What the bot does, as it does it. */
  log?: (line: string) => void;
}

export interface Finding {
  /** stall, deadlock, population, cold, trade, slow-tick, build, … */
  kind: string;
  /** Game day it was first seen. */
  day: number;
  text: string;
}

/** One day's sample. */
export interface DaySample {
  day: number;
  tick: number;
  season: string;
  pop: {
    network: number;
    pop: number;
    capacity: number;
    free: number;
    porters: number;
    coldHouses: number;
    penalty: number;
  }[];
  /** Building counts by status. */
  status: Record<string, number>;
  stock: Record<number, Record<string, number>>;
  openRequests: number;
  /** Open requests (site:good) whose good the network has in stock. */
  servable: string[];
  pileUnits: number;
  busyPorters: number;
  porters: number;
  caravans: number;
  unitsOnRoad: number;
  /** Slowest tick of the day, in ms. */
  maxMs: number;
  msPerTick: number;
}

export interface ScenarioReport {
  seed: number;
  /** Seed code (seed plus map settings): the same world in the browser with `?code=`. */
  code: string;
  ticks: number;
  hash: string;
  /** Console script that replays the run to the same hash. */
  replay: string;
  findings: Finding[];
  samples: DaySample[];
  /** Final stats, as the headless runner reports them. */
  stats: Record<string, unknown>;
}

interface DepotInfo {
  id: number;
  col: number;
  row: number;
  network: number;
  radius: number;
}
interface BuildingInfo {
  id: number;
  type: string;
  col: number;
  row: number;
  status: string;
}

/** Statuses that are fine to sit in: nothing is wrong. */
const RESTFUL = new Set(['Working', 'AtMax', 'OutOfSeason']);
/** Days a building may sit in a bad status before it counts as stalled. */
const STALL_DAYS = 4;
/** Days a request may stay open while its network has the goods before it counts as a deadlock. */
const DEADLOCK_DAYS = 3;

const dist = (a: Tile, b: Tile) => hexDistance(offsetToAxial(a.col, a.row), offsetToAxial(b.col, b.row));

export class ScenarioBot {
  readonly con: SimConsole;
  readonly findings: Finding[] = [];
  readonly samples: DaySample[] = [];
  readonly ticksPerDay: number;
  readonly daysPerSeason: number;
  readonly log: (line: string) => void;
  private readonly servableSince = new Map<string, number>();
  private readonly badSince = new Map<number, { status: string; day: number; reported: boolean }>();
  private dayPerf = { ms: 0, ticks: 0, maxMs: 0 };
  private readonly clock: (() => number) | undefined;
  /** The run ends when this day starts, wherever the build order is. */
  stopDay = Infinity;
  /** Runs at the start of every day, wherever the build order is (e.g. waiting for a depot). */
  daily: (() => void) | null = null;
  /** Builds asked for while their type was locked, tried again each day once it opens. */
  private waiting: { type: string; retry: () => void }[] = [];

  constructor(readonly options: ScenarioOptions) {
    this.clock = options.clock;
    this.con = startGame(
      {
        seed: options.seed,
        map: { ...(options.map ?? NORMAL_MAP) },
        ...(options.rules ? { rules: { ...options.rules } } : {}),
      },
      options.clock ? { clock: options.clock } : {},
      options.mods ?? [],
    ).console;
    this.log = options.log ?? (() => {});
    const time = this.con.sim.snapshot().modules['time'] as { ticksPerDay: number; daysPerSeason: number };
    this.ticksPerDay = time.ticksPerDay;
    this.daysPerSeason = time.daysPerSeason;
  }

  /** Run a query or command; throw if it fails. */
  q(line: string): unknown {
    const r = this.con.exec(line);
    if (!r.ok) throw new Error(`${line}: ${r.text}`);
    return r.value;
  }

  /** Send a command and step one tick so it takes effect. Returns false if the build rules refused it. */
  act(line: string): boolean {
    this.log(`[day ${this.day()}] ${line}`);
    const before = (this.q('rejections') as unknown[]).length;
    this.q(line);
    this.advance(1);
    const rejections = this.q('rejections') as { reason: string }[];
    if (rejections.length > before) {
      this.finding('build', `refused: ${line} (${rejections[rejections.length - 1]!.reason})`);
      return false;
    }
    return true;
  }

  day(): number {
    return Math.floor(this.con.sim.tick / this.ticksPerDay);
  }

  finding(kind: string, text: string): void {
    this.findings.push({ kind, day: this.day(), text });
    this.log(`  !! ${kind}: ${text}`);
  }

  // ---- map helpers ------------------------------------------------------------------

  depots(): DepotInfo[] {
    return this.q('depots') as DepotInfo[];
  }

  buildings(): BuildingInfo[] {
    return this.q('buildings') as BuildingInfo[];
  }

  spot(kind: string, near: Tile, radius = 8): Tile | null {
    return this.q(`build-spot ${kind} ${near.col} ${near.row} ${radius}`) as Tile | null;
  }

  findResource(resource: string, near: Tile, radius: number): Tile | null {
    return this.q(`find-resource ${resource} ${near.col} ${near.row} ${radius}`) as Tile | null;
  }

  /** The nearest deposit of a kind out to 128 tiles, as a tile a building can work for `resource`. */
  findDeposit(deposit: string, resource: string, near: Tile): Tile | null {
    const at = this.q(`find ${deposit} ${near.col} ${near.row} 128`) as Tile | null;
    return at && this.findResource(resource, at, 8);
  }

  /** Depots of a network, nearest to a tile first. */
  nearestDepot(network: number, to: Tile): DepotInfo | null {
    const list = this.depots()
      // Add-ons (warehouses, porter lodges) have no area to chain from.
      .filter((d) => d.network === network && d.radius > 0)
      .sort((a, b) => dist(a, to) - dist(b, to) || a.id - b.id);
    return list[0] ?? null;
  }

  /**
   * Make sure a network's area covers a tile: place depots in a chain from the
   * network's nearest depot toward it, each close enough that the areas touch,
   * with guard towers where the way leaves the player's land.
   */
  reach(network: number, target: Tile, step = 10, relayPorters = 2): boolean {
    for (let guard = 0; guard < 40; guard++) {
      const from = this.nearestDepot(network, target);
      if (!from) return false;
      if (dist(from, target) <= from.radius - 2) {
        if (this.owns(target)) return true;
        if (!this.guardTower(from, target)) return false;
        continue;
      }
      const d = dist(from, target);
      const t = Math.min(1, step / d);
      const aim = {
        col: Math.round(from.col + (target.col - from.col) * t),
        row: Math.round(from.row + (target.row - from.row) * t),
      };
      if (!this.owns(aim)) {
        if (!this.guardTower(from, target)) return false;
        continue;
      }
      const at = this.spot('depot', aim, 3);
      // Never join another network by accident: its area must stay clear.
      const others = this.depots().filter((o) => o.network !== network);
      if (at && others.some((o) => dist(o, at) <= o.radius + 6 + 1)) {
        this.finding('build', `reaching ${target.col},${target.row} would join another network`);
        return false;
      }
      if (!at || dist(at, from) > from.radius * 2) {
        this.finding(
          'build',
          `no depot spot between ${from.col},${from.row} and ${target.col},${target.row}`,
        );
        return false;
      }
      if (!this.act(`depot ${at.col} ${at.row}`)) return false;
      // A new depot is a construction site first: wait until it is built.
      const placed = this.waitForDepot(at);
      if (!placed) return false;
      this.act(`porters ${placed.id} ${relayPorters}`);
    }
    return false;
  }

  /** Whether the player may build on a tile as far as borders go (always, in a game without them). */
  owns(at: Tile): boolean {
    if (!(this.q('territory') as { enabled: boolean }).enabled) return true;
    return (this.q(`tile-owner ${at.col} ${at.row}`) as { owner: number }).owner === 1;
  }

  /**
   * Win land toward a tile: a guard tower at the edge of a depot's area on that
   * side. Waits until it is built and has its guard. False, with a finding,
   * if it can't be or the land it wins doesn't bring the tile nearer.
   */
  guardTower(from: DepotInfo, target: Tile): boolean {
    const t = Math.min(1, (from.radius - 1) / Math.max(1, dist(from, target)));
    const edge = {
      col: Math.round(from.col + (target.col - from.col) * t),
      row: Math.round(from.row + (target.row - from.row) * t),
    };
    const towers = (this.q('territory') as { towers: Tile[] }).towers;
    const at = this.spot('building:guard-tower', edge, from.radius);
    // Another tower is only worth it nearer the target than the ones that stand.
    if (!at || towers.some((p) => dist(p, target) <= dist(at, target))) {
      this.finding('build', `no spot for a guard tower near ${edge.col},${edge.row}`);
      return false;
    }
    if (!this.act(`guard-tower ${at.col} ${at.row}`)) return false;
    const holding = () =>
      (this.q('territory') as { towers: (Tile & { holding: boolean })[] }).towers.some(
        (p) => p.holding && dist(p, at) <= 1,
      );
    for (let day = 0; day < 20 && !holding(); day++) this.advanceDays(1);
    if (holding()) return true;
    this.finding('build', `the guard tower at ${at.col},${at.row} has no guard after 20 days`);
    return false;
  }

  /**
   * Wait, up to `days`, for a depot placed on a tile to be built: its goods
   * and builder come from the nearest depot. Null, with a finding, if it isn't.
   */
  waitForDepot(at: Tile, days = 20): DepotInfo | null {
    const built = () => this.depots().find((d) => d.col === at.col && d.row === at.row) ?? null;
    for (let day = 0; day < days && !built(); day++) this.advanceDays(1);
    if (!built()) this.finding('build', `the depot at ${at.col},${at.row} is not built after ${days} days`);
    return built();
  }

  /** Building types the player can't build yet. */
  locked(): Set<string> {
    return new Set((this.q('unlocks') as { locked: { building: string }[] }).locked.map((l) => l.building));
  }

  /** True (and queued to try again each day) while a type is locked. */
  private wait(type: string, retry: () => void): boolean {
    if (!this.locked().has(type)) return false;
    this.log(`[day ${this.day()}] ${type} is locked: waiting`);
    this.waiting.push({ type, retry });
    return true;
  }

  /** Place a building near a tile (inside the network's area). Returns its tile. */
  build(type: string, near: Tile, radius = 6): Tile | null {
    if (this.wait(type, () => this.build(type, near, radius))) return null;
    const at = this.spot(`building:${type}`, near, radius);
    if (!at) {
      this.finding('build', `no spot for ${type} near ${near.col},${near.row}`);
      return null;
    }
    return this.act(`place ${type} ${at.col} ${at.row}`) ? at : null;
  }

  /** Whether this game hides deposits until they are prospected. */
  hiddenDeposits(): boolean {
    return (this.q('knowledge') as { hiddenDeposits: boolean }).hiddenDeposits;
  }

  /**
   * Prospect a hidden deposit: reach it with depots and put a prospector's hut
   * beside it. Its finds then let a mine go in (see `buildFor`).
   */
  prospect(network: number, deposit: Tile, relayPorters = 2): Tile | null {
    if (!this.reach(network, deposit, 10, relayPorters)) return null;
    const at = this.build('prospector', deposit, 4);
    if (at) this.log(`prospector's hut at ${at.col},${at.row}`);
    return at;
  }

  house(near: Tile): void {
    const at = this.spot('house', near, 8);
    if (at) this.act(`house ${at.col} ${at.row}`);
    else this.finding('build', `no spot for a house near ${near.col},${near.row}`);
  }

  /** Build a resource building where it can work, reaching out with depots if needed. */
  buildFor(
    type: string,
    resource: string,
    network: number,
    near: Tile,
    radius = 40,
    relayPorters = 2,
  ): Tile | null {
    if (this.wait(type, () => this.buildFor(type, resource, network, near, radius, relayPorters)))
      return null;
    const res = this.findResource(resource, near, radius);
    if (!res) {
      this.finding('build', `no ${resource} within ${radius} of ${near.col},${near.row} for ${type}`);
      return null;
    }
    if (!this.reach(network, res, 10, relayPorters)) return null;
    // The nearest buildable tile from which the building can work the resource.
    const tiles: Tile[] = [];
    for (let dr = -5; dr <= 5; dr++)
      for (let dc = -5; dc <= 5; dc++) tiles.push({ col: res.col + dc, row: res.row + dr });
    tiles.sort((a, b) => dist(a, res) - dist(b, res) || a.row - b.row || a.col - b.col);
    for (const t of tiles) {
      // can-place: the build rules, and for a mine a known find in its reach.
      if (!(this.q(`can-place ${type} ${t.col} ${t.row}`) as { ok: boolean }).ok) continue;
      if (!(this.q(`resource ${resource} ${t.col} ${t.row}`) as { canWork: boolean }).canWork) continue;
      return this.act(`place ${type} ${t.col} ${t.row}`) ? t : null;
    }
    this.finding('build', `no tile near ${res.col},${res.row} where a ${type} can work ${resource}`);
    return null;
  }

  // ---- running and watching ---------------------------------------------------------

  /** Step the game, sampling once per day. */
  advance(ticks: number): void {
    for (let i = 0; i < ticks; i++) {
      const start = this.clock?.() ?? 0;
      this.con.step(1);
      if (this.clock) {
        const ms = this.clock() - start;
        this.dayPerf.ms += ms;
        this.dayPerf.ticks++;
        if (ms > this.dayPerf.maxMs) this.dayPerf.maxMs = ms;
      }
      if (this.con.sim.tick % this.ticksPerDay === 0) {
        this.sample();
        if (this.day() >= this.stopDay) throw new StopScenario();
        this.daily?.();
        this.retryWaiting();
      }
    }
  }

  /** Builds whose type has opened since they were asked for. */
  private retryWaiting(): void {
    if (this.waiting.length === 0) return;
    const locked = this.locked();
    const ready = this.waiting.filter((w) => !locked.has(w.type));
    this.waiting = this.waiting.filter((w) => locked.has(w.type));
    for (const w of ready) w.retry();
  }

  advanceDays(days: number): void {
    this.advance(days * this.ticksPerDay - (this.con.sim.tick % this.ticksPerDay));
  }

  private sample(): void {
    const day = this.day();
    const date = this.q('date') as { seasonName: string };
    const pop = (
      this.q('population') as {
        network: number;
        pop: number;
        capacity: number;
        free: number;
        porters: number;
        coldHouses: number;
        penaltyPercent: number;
      }[]
    ).map((p) => ({
      network: p.network,
      pop: p.pop,
      capacity: p.capacity,
      free: p.free,
      porters: p.porters,
      coldHouses: p.coldHouses,
      penalty: p.penaltyPercent,
    }));
    const net = this.q('network-stats') as {
      porters: number;
      busyPorters: number;
      pileUnits: number;
      openRequests: number;
    };
    const trade = this.q('trade-stats') as { caravans: number; unitsOnRoad: number };
    const networks = this.q('networks') as { network: number; stock: Record<string, number> }[];
    const stock: Record<number, Record<string, number>> = {};
    for (const n of networks) stock[n.network] = n.stock;
    const depotNet = new Map(this.depots().map((d) => [d.id, d.network]));
    const servable = (this.q('requests') as { site: number; depot: number; good: string; units: number }[])
      .filter((r) => (stock[depotNet.get(r.depot) ?? -1]?.[r.good] ?? 0) >= r.units)
      .map((r) => `${r.site}:${r.good}`)
      .sort();
    const buildings = this.buildings();
    const status: Record<string, number> = {};
    for (const b of buildings) status[b.status] = (status[b.status] ?? 0) + 1;
    const perf = this.dayPerf;
    const s: DaySample = {
      day,
      tick: this.con.sim.tick,
      season: date.seasonName,
      pop,
      status,
      stock,
      openRequests: net.openRequests,
      servable,
      pileUnits: net.pileUnits,
      busyPorters: net.busyPorters,
      porters: net.porters,
      caravans: trade.caravans,
      unitsOnRoad: trade.unitsOnRoad,
      maxMs: Math.round(perf.maxMs * 100) / 100,
      msPerTick: perf.ticks ? Math.round((perf.ms / perf.ticks) * 1000) / 1000 : 0,
    };
    this.dayPerf = { ms: 0, ticks: 0, maxMs: 0 };
    this.samples.push(s);
    this.watch(s, buildings);
  }

  private watch(s: DaySample, buildings: BuildingInfo[]): void {
    // Stalls: a building stuck in the same bad status for days.
    for (const b of buildings) {
      // A forester with nothing left to plant has done its job.
      if (RESTFUL.has(b.status) || (b.type === 'forester' && b.status === 'NoResource')) {
        this.badSince.delete(b.id);
        continue;
      }
      const prev = this.badSince.get(b.id);
      if (!prev || prev.status !== b.status) {
        this.badSince.set(b.id, { status: b.status, day: s.day, reported: false });
      } else if (!prev.reported && s.day - prev.day >= STALL_DAYS) {
        prev.reported = true;
        this.finding('stall', `${b.type} #${b.id} ${b.status} since day ${prev.day}`);
      }
    }
    // Porter deadlock: a request the network could serve from stock stays open for days.
    for (const k of [...this.servableSince.keys()]) if (!s.servable.includes(k)) this.servableSince.delete(k);
    const stuck: string[] = [];
    for (const k of s.servable) {
      const since = this.servableSince.get(k);
      if (since === undefined) this.servableSince.set(k, s.day);
      else if (s.day - since === DEADLOCK_DAYS) stuck.push(k);
    }
    if (stuck.length > 0) {
      this.finding(
        'deadlock',
        `requests open ${DEADLOCK_DAYS} days with the goods in stock: ${stuck.join(' ')} (porters busy ${s.busyPorters}/${s.porters})`,
      );
    }
    // Population collapse: a network lost a quarter of its people since the best day.
    const total = (x: DaySample) => x.pop.reduce((n, p) => n + p.pop, 0);
    const prev = this.samples[this.samples.length - 2];
    for (const p of s.pop) {
      // A network that merged into another has no homes of its own any more: not a collapse.
      if (p.capacity === 0 && prev && total(s) >= total(prev)) continue;
      const best = Math.max(...this.samples.map((x) => x.pop.find((y) => y.network === p.network)?.pop ?? 0));
      if (best >= 8 && p.pop * 4 < best * 3) {
        const key = `population-${p.network}-${Math.floor(p.pop / 4)}`;
        if (!this.findings.some((f) => f.text.startsWith(key))) {
          this.finding('population', `${key}: network ${p.network} fell to ${p.pop} from ${best}`);
        }
      }
    }
    if (this.clock && s.maxMs > 100) this.finding('slow-tick', `slowest tick of the day took ${s.maxMs} ms`);
  }

  /** Trade ping-pong: the same good on the road both ways between two houses. */
  checkTrade(): void {
    const caravans = this.q('trade-caravans') as {
      house: number;
      target: number;
      good: string | null;
      amount: number;
    }[];
    const legs = new Set<string>();
    for (const c of caravans) if (c.good && c.amount > 0) legs.add(`${c.house}>${c.target}:${c.good}`);
    for (const leg of legs) {
      const [pair, good] = leg.split(':') as [string, string];
      const [a, b] = pair.split('>');
      if (legs.has(`${b}>${a}:${good}`))
        this.finding('trade', `${good} travelling both ways between houses ${a} and ${b}`);
    }
  }

  /** Run a console line and log what it prints. */
  inspect(line: string): void {
    this.log(`> ${line}`);
    this.log(this.con.exec(line).text);
  }

  report(): ScenarioReport {
    return {
      seed: this.options.seed,
      code: encodeMapCode(this.options.seed, this.options.map ?? NORMAL_MAP),
      ticks: this.con.sim.tick,
      hash: hashHex(this.con.sim.hash()),
      replay: this.con.replayScript(),
      findings: this.findings,
      samples: this.samples,
      stats: this.con.stats(),
    };
  }
}

/**
 * The standard settlement: a home network that grows from wood to food and
 * clothing, a fishing outpost of its own, and a trade house link that sends
 * fish home and planks out. About two years of play by default.
 */
export function runSettlementScenario(options: ScenarioOptions): ScenarioReport {
  const bot = new ScenarioBot(options);
  bot.stopDay = options.days ?? (options.years ?? 2) * 4 * bot.daysPerSeason;
  try {
    settle(bot);
  } catch (error) {
    if (!(error instanceof StopScenario)) throw error;
  }
  for (const line of options.inspect ?? []) bot.inspect(line);
  return bot.report();
}

/** Where a trading post by the nearest water can stand, its area clear of every home depot's. */
function fishingSpot(bot: ScenarioBot, start: Tile, home: number): Tile | null {
  const water = bot.findResource('water-body', start, 64);
  if (!water) return null;
  const homeDepots = bot.depots().filter((d) => d.network === home);
  // Home's depots may grow to radius 10; the post's own area is 6.
  const clear = (t: Tile) => homeDepots.every((d) => dist(d, t) > Math.max(d.radius, 10) + 6 + 2);
  const spot = (near: Tile, radius: number) => {
    const at = bot.spot('depot:trading-post', near, radius);
    return at && clear(at) ? at : null;
  };
  for (let r = 2; r <= 22; r += 2) {
    const at = spot(water, r);
    if (at) return at;
  }
  // Water too close to home: past it, on the far side.
  for (const k of [1, 2, 3])
    for (const r of [6, 12]) {
      const at = spot(
        { col: water.col + k * (water.col - start.col), row: water.row + k * (water.row - start.row) },
        r,
      );
      if (at) return at;
    }
  return null;
}

/** Thrown when a scenario reaches its `stopDay`. */
export class StopScenario extends Error {}

export function settle(bot: ScenarioBot): void {
  const start = (bot.q('map') as { starts: Tile[] }).starts[0]!;
  // The player's first move: the headquarters on the start.
  bot.act(`found ${start.col} ${start.row}`);
  const home = bot.nearestDepot(0, start)!.network;

  // Day 0: homes, wood and water around the HQ, which becomes the hub.
  bot.house(start);
  bot.house(start);
  const cutter = bot.buildFor('woodcutter', 'forest', home, start, 12);
  const cutter2 = bot.buildFor('woodcutter', 'forest', home, start, 12);
  // A forester beside each woodcutter keeps their forest standing (1 : 1).
  if (cutter) bot.build('forester', cutter, 4);
  if (cutter2) bot.build('forester', cutter2, 4);
  bot.build('sawmill', start);
  // New buildings cost planks and stone: a quarry on the start's stone keeps them coming.
  bot.buildFor('quarry', 'stone-deposit', home, start, 16);
  bot.build('well', start);
  bot.advanceDays(2);

  // Food: grain, flour, bread. Farms need fertile grass, maybe a few depots away.
  const farm = bot.buildFor('farm', 'field', home, start);
  if (farm) {
    bot.buildFor('farm', 'field', home, farm, 8);
    bot.build('mill', farm, 8);
    bot.build('bakery', farm, 8);
    bot.build('well', farm, 8);
    bot.house(farm);
  }
  bot.advanceDays(2);

  // Clothing: sheep, wool, cloth.
  const sheep = bot.buildFor('sheep-farm', 'pasture', home, farm ?? start);
  if (sheep) bot.build('weaver', sheep, 8);
  bot.house(start);
  // The start's iron tools are all handed out by now: a woodworker makes
  // wooden ones for new workplaces until there is iron. A few in stock is enough.
  bot.build('woodworker', start);
  bot.act(`line wooden-tools 4 4 ${home}`);
  bot.advanceDays(4);

  // A fishing outpost: a trading post by the nearest water, clear of home. A
  // party from home's own trading post founds it, once there are bricks for both.
  // They wait for the Hamlet era; the bot tests trade before it, as with the military.
  bot.act('milestone rank-hamlet');
  const postAt = fishingSpot(bot, start, home);
  if (!postAt) bot.finding('build', 'no place for a fishing outpost apart from home');
  // By the HQ and its porters: a small depot takes weeks to bring a party's goods.
  const homeHouse = postAt && (bot.spot('building', start, 5) ?? bot.spot('building', start, 8));
  if (homeHouse) {
    // Bricks for the building and its party: this early there is no kiln yet.
    bot.q(`add-stock bricks 4 ${home}`);
    bot.act(`trade-house ${homeHouse.col} ${homeHouse.row}`);
  }
  let outpost: 'waiting' | 'sent' | 'done' = homeHouse ? 'waiting' : 'done';
  /** Send the party once the trade house stands, then settle the post. */
  const fishing = () => {
    if (outpost === 'waiting') {
      if ((bot.q('trade-houses') as unknown[]).length === 0) return;
      if (bot.act(`found-post 0 ${postAt!.col} ${postAt!.row}`)) outpost = 'sent';
      bot.log(`[day ${bot.day()}] party ordered`);
      return;
    }
    const post = bot.depots().find((d) => d.col === postAt!.col && d.row === postAt!.row);
    if (outpost !== 'sent' || !post) return;
    outpost = 'done';
    bot.log(`[day ${bot.day()}] trading post founded ${dist(start, post)} tiles from the start`);
    bot.house(post);
    bot.buildFor('fisher', 'water-body', post.network, post, 12);
    bot.buildFor('fisher', 'water-body', post.network, post, 12);
    const cutter = bot.buildFor('woodcutter', 'forest', post.network, post, 12);
    if (cutter) bot.build('forester', cutter, 4);
    bot.build('sawmill', post);
    // Home imports fish; the outpost keeps the lines it was founded with, and wooden tools.
    bot.act('trade-link 0 1');
    bot.act(`line fish 16 16 ${home}`);
    bot.act(`line fish 0 6 ${post.network} to-make`);
    bot.act(`line wooden-tools 2 2 ${post.network}`);
    // The outpost builds with planks it cannot make yet: home sends what it holds past 6.
    bot.act(`line planks 6 6 ${home}`);
    bot.act(`line tools 0 6 ${home} to-make`);
    bot.act(`line wooden-tools 0 4 ${home} to-make`);
  };
  bot.advanceDays(4);

  // The Charter, next to the HQ, at low priority. It gets only what is approved:
  // the bot lets it have everything, tier by tier.
  const charterAt = bot.spot('building', start, 8);
  if (charterAt) bot.act(`place-charter ${charterAt.col} ${charterAt.row}`);
  const approveCharter = () => {
    const c = bot.con.sim.snapshot().modules['charter'] as CharterSnapshot;
    if (!c.built) return;
    for (const g of c.goods) if (g.approved < g.need) bot.act(`charter-approve ${g.good} all`);
  };

  // Bricks, for trade houses and upgrades: clay shows on the surface, so
  // reaching it with a depot is enough to open the clay pit; clay opens the kiln.
  const clay = bot.findDeposit('clay', 'clay-deposit', start);
  if (clay && dist(clay, start) <= 40) {
    bot.reach(home, clay);
    bot.buildFor('clay-pit', 'clay-deposit', home, clay, 8);
    bot.build('kiln', start, 10);
  } else bot.finding('build', 'no clay within 40 tiles of the start');
  // Grow: more homes and a second sawmill before the first winter.
  bot.advanceDays(10);
  bot.house(start);
  bot.house(farm ?? start);
  bot.build('sawmill', start, 10);
  const third = bot.buildFor('woodcutter', 'forest', home, start, 16);
  if (third) bot.build('forester', third, 4);

  let lastDay = bot.day();
  /** Iron: not yet, prospecting (since that day), done. */
  let iron: 'no' | 'prospecting' | 'done' = 'no';
  let prospectSince = 0;
  let ore: Tile | null = null;
  const buildIron = () => {
    const mine = ore && bot.buildFor('iron-mine', 'ore-seam', home, ore, 6, 1);
    if (!mine) return false;
    bot.log(`iron mine ${dist(mine, start)} tiles from the start`);
    bot.house(mine);
    bot.build('smelter', start, 10);
    bot.build('toolsmith', start, 10);
    return true;
  };
  for (;;) {
    bot.advanceDays(1);
    fishing();
    approveCharter();
    // Tools wear out: once there are people to spare, reach the nearest iron
    // with a chain of one-porter depots, smelt with firewood, make tools at home.
    // With hidden deposits a prospector's hut finds the ore first.
    const now = bot.samples[bot.samples.length - 1]!.pop.find((x) => x.network === home);
    if (iron === 'no' && now && now.pop >= 45) {
      ore = bot.findDeposit('iron-ore', 'ore-seam', start);
      if (!ore) {
        bot.finding('build', 'no iron ore within 128 tiles of the start');
        iron = 'done';
      } else if (!bot.hiddenDeposits()) {
        buildIron();
        iron = 'done';
      } else {
        iron = bot.prospect(home, ore, 1) ? 'prospecting' : 'done';
        prospectSince = bot.day();
      }
    } else if (iron === 'prospecting') {
      // Try for the mine each day once the hut has had time to dig; give up after a season and a half.
      const found = ore && bot.q(`mine-spot iron-ore ${ore.col} ${ore.row} 8`);
      if (found && buildIron()) {
        bot.log(`iron found by prospecting after ${bot.day() - prospectSince} days`);
        iron = 'done';
      } else if (bot.day() - prospectSince > 12) {
        bot.finding('build', `prospecting found no iron near ${ore!.col},${ore!.row} in 12 days`);
        iron = 'done';
      }
    }
    if (bot.day() % 8 === 0) bot.checkTrade();
    // A woodcutter that has felled everything in reach moves to standing
    // forest, unless a forester nearby is growing it back.
    if (bot.day() % 4 === 0) {
      const all = bot.buildings();
      const foresters = all.filter((b) => b.type === 'forester');
      for (const b of all) {
        if (b.type !== 'woodcutter' || b.status !== 'NoResource') continue;
        if (foresters.some((f) => dist(f, b) <= 6)) continue;
        const near = bot
          .depots()
          .sort((x, y) => dist(x, b) - x.radius - (dist(y, b) - y.radius) || x.id - y.id)[0];
        if (!near) continue;
        bot.act(`remove ${b.id}`);
        bot.buildFor('woodcutter', 'forest', near.network, b, 30);
      }
    }
    // Keep building homes while people keep coming and there is room to grow.
    if (bot.day() - lastDay >= 8) {
      lastDay = bot.day();
      const p = bot.samples[bot.samples.length - 1]!.pop.find((x) => x.network === home);
      if (p && p.pop >= p.capacity - 2) bot.house(start);
    }
  }
}

/** One line per four days: date, people, key stock, building statuses, porters and tick time. */
export function summarizeDays(samples: readonly DaySample[], every = 4): string[] {
  const key = [
    'logs',
    'planks',
    'firewood',
    'fish',
    'bread',
    'wheat',
    'flour',
    'water',
    'wool',
    'cloth',
    'tools',
  ];
  return samples
    .filter((s) => s.day % every === 0)
    .map((s) => {
      const pop = s.pop
        .map((p) => `n${p.network} ${p.pop}/${p.capacity} free ${p.free} cold ${p.coldHouses} -${p.penalty}%`)
        .join(' | ');
      const stock = Object.entries(s.stock)
        .map(
          ([n, st]) =>
            `n${n}[${key
              .filter((g) => st[g])
              .map((g) => `${g} ${st[g]}`)
              .join(', ')}]`,
        )
        .join(' ');
      const status = Object.entries(s.status)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ');
      return `d${s.day} ${s.season}: ${pop} :: ${stock} :: ${status} :: req ${s.openRequests} piles ${s.pileUnits} porters ${s.busyPorters}/${s.porters} road ${s.unitsOnRoad} :: ${s.msPerTick}ms max ${s.maxMs}`;
    });
}

/** The timing town goes up all at once, wider than the HQ's land. */
export const STRESS_RULES: Partial<GameRules> = { borders: false };

/**
 * A busy town for timing: a grid of (2·radius+1)² depots around the start, each
 * area with homes, wood, water, food and a sawmill, and tools in the HQ.
 */
export function buildStressTown(bot: ScenarioBot, radius = 3): void {
  const start = (bot.q('map') as { starts: Tile[] }).starts[0]!;
  bot.act(`found ${start.col} ${start.row}`);
  const home = bot.nearestDepot(0, start)!.network;
  // A timing town, not a playthrough: everything is open from the start.
  for (const b of bot.locked()) bot.q(`unlock ${b}`);
  for (let gy = -radius; gy <= radius; gy++) {
    for (let gx = -radius; gx <= radius; gx++) {
      const aim = { col: start.col + gx * 10, row: start.row + gy * 10 };
      if (gx !== 0 || gy !== 0) {
        const at = bot.spot('depot', aim, 3);
        if (!at || !bot.act(`depot ${at.col} ${at.row}`)) continue;
      }
      bot.house(aim);
      bot.house(aim);
      for (const type of ['woodcutter', 'sawmill', 'well', 'farm', 'mill', 'bakery']) bot.build(type, aim, 5);
    }
  }
  bot.act(`add-stock tools 200 ${home}`);
}

/**
 * A large, busy settlement for timing: a 7×7 grid of depots around the start
 * (see `buildStressTown`) and a season of play.
 * Play it with a mod that starts with many settlers to see the cost at scale.
 */
export function runStressScenario(options: ScenarioOptions): ScenarioReport {
  const bot = new ScenarioBot({ ...options, rules: { ...STRESS_RULES, ...options.rules } });
  bot.stopDay = options.days ?? bot.daysPerSeason * 2;
  try {
    buildStressTown(bot);
    for (;;) bot.advanceDays(1);
  } catch (error) {
    if (!(error instanceof StopScenario)) throw error;
  }
  for (const line of options.inspect ?? []) bot.inspect(line);
  return bot.report();
}
