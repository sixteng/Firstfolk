/**
 * Real games for the UI gallery to show. The UI's stories don't invent
 * snapshots by hand: they play the game headlessly (the same scenario bot the
 * balance runs use) to a moment, so every panel gets data of the shape the
 * game really sends. Stories then patch a copy for edge cases.
 */
import type { Snapshot } from '@game/sim';
import { SimConsole } from '../console/simConsole';
import { ScenarioBot, settle, StopScenario } from '../headless/scenario';
import type { ConsoleResult } from '../console/format';
import { NORMAL_MAP } from '../sim/mapSettings';

/**
 * - `new`: a fresh map, nothing founded: the headquarters tool is in hand.
 * - `settled`: about three weeks in (the headless settlement scenario): homes,
 *   producers in all sorts of states, a far depot that is its own network
 *   with sites waiting for builders, a trade house, stock lines and store rules.
 */
export type WorldName = 'new' | 'settled';

/** Seed 3 on a huge map has settlers to spare for a second network; on seeds 2, 5 and 6 the party never leaves. */
export const WORLD_SEED = 3;
const WORLD_MAP = { ...NORMAL_MAP, size: 3 };
const SETTLED_DAYS = 20;

export interface World {
  readonly name: WorldName;
  readonly console: SimConsole;
  /** Run a console line; throws if it fails. */
  q<T = unknown>(line: string): T;
  /** Whether a console line only reads (a query), rather than changing the game. */
  isQuery(line: string): boolean;
  exec(line: string): ConsoleResult;
  /** The modules the UI reads, copied, so a story can change them freely. */
  snapshot(): Snapshot;
}

/** Modules the player UI reads; the rest (map layers) are big and not needed. */
const UI_MODULES = [
  'time',
  'population',
  'logistics',
  'trade',
  'production',
  'knowledge',
  'unlocks',
  'outcome',
  'roads',
  'territory',
  'military',
];
/** Console names that only read, besides modules' queries. */
const READ_ONLY = new Set(['help', 'tick', 'hash', 'history', 'stats']);

function wrap(name: WorldName, con: SimConsole): World {
  const kinds = new Map(con.sim.consoleEntries().map((e) => [e.name, e.kind]));
  const world: World = {
    name,
    console: con,
    exec: (line) => con.exec(line),
    q<T>(line: string): T {
      const r = con.exec(line);
      if (!r.ok) throw new Error(`${line}: ${r.text}`);
      return r.value as T;
    },
    isQuery(line) {
      const word = line.trim().split(/\s+/)[0] ?? '';
      return READ_ONLY.has(word) || kinds.get(word) === 'query';
    },
    snapshot() {
      const full = con.sim.snapshot();
      const modules: Record<string, unknown> = {};
      for (const id of UI_MODULES) if (id in full.modules) modules[id] = structuredClone(full.modules[id]);
      const w = full.modules['world'] as { rejections?: unknown } | undefined;
      modules['world'] = { rejections: structuredClone(w?.rejections ?? []) };
      return { tick: full.tick, modules };
    },
  };
  return world;
}

/** A second network: a party from home founds a trading post far away, with goods handed to it. */
function foundPost(bot: ScenarioBot, home: { col: number; row: number; network: number }): void {
  type House = { id: number; network: number };
  const from = () => (bot.q('trade-houses') as House[]).find((h) => h.network === home.network);
  for (let day = 0; day < 10 && !from(); day++) bot.advanceDays(1);
  const house = from();
  const at = [30, -30, 40, -40]
    .map((d) => bot.spot('depot:trading-post', { col: home.col + d, row: home.row }, 8))
    .find((t) => t && (bot.q(`can-found ${house?.id ?? 0} ${t.col} ${t.row}`) as { ok: boolean }).ok);
  if (!house || !at) return;
  const goods = [
    ['planks', 14],
    ['stone', 6],
    ['bricks', 2],
    ['wooden-tools', 2],
    ['bread', 80],
    ['firewood', 4],
  ] as const;
  for (const [good, n] of goods) bot.q(`add-stock ${good} ${n} ${home.network}`);
  // The party needs settlers nobody else wants: the HQ lends some of its porters until it has left.
  const hq = (bot.q('depots') as { id: number; hq: boolean; wanted: number }[]).find((d) => d.hq);
  if (hq) bot.act(`porters ${hq.id} 2`);
  bot.act(`found-post ${house.id} ${at.col} ${at.row}`);
  bot.waitForDepot(at, 20);
  if (hq) bot.act(`porters ${hq.id} ${hq.wanted}`);
}

/** Play a world to its moment. Takes a second or two for `settled`. */
export function buildWorld(name: WorldName): World {
  const bot = new ScenarioBot({ seed: WORLD_SEED, map: WORLD_MAP });
  if (name === 'settled') {
    bot.stopDay = SETTLED_DAYS;
    try {
      settle(bot);
    } catch (error) {
      if (!(error instanceof StopScenario)) throw error;
    }
    bot.stopDay = Infinity;
    // What the scenario hasn't done by then: a second trade house, stock lines, store rules.
    // The `depots` query also says which is the HQ.
    const depots = bot.depots() as (ReturnType<ScenarioBot['depots']>[number] & { hq: boolean })[];
    const home = depots.find((d) => d.hq)!;
    // The scenario catches no fish and its first bread is late: a town at work, not a starving one.
    bot.q(`add-stock bread 60 ${home.network}`);
    const at = bot.spot('building', home, 8);
    if (at) {
      bot.q(`add-stock planks 12 ${home.network}`);
      bot.q(`add-stock stone 4 ${home.network}`);
      // Enough for the scenario's own trade house as well: sites share what there is.
      bot.q(`add-stock bricks 6 ${home.network}`);
      bot.act(`trade-house ${at.col} ${at.row}`);
    }
    // A warehouse and a porter lodge by the HQ: the depot add-ons.
    for (const type of ['warehouse', 'porter-lodge']) {
      const spot = bot.spot(`depot:${type}`, home, 14);
      if (!spot) continue;
      bot.q(`add-stock planks 4 ${home.network}`);
      bot.q(`add-stock stone 3 ${home.network}`);
      bot.act(`depot ${type} ${spot.col} ${spot.row}`);
    }
    bot.act(`line fish 16 16 ${home.network}`);
    bot.act(`line tools 0 6 ${home.network} to-make`);
    const depot = depots.find((d) => !d.hq && d.network === home.network);
    if (depot) {
      bot.act(`store ${depot.id} stone deny`);
      bot.act(`store ${depot.id} logs clear`);
    }
    bot.advanceDays(3);
    // Give the add-ons a few more days to be built, if they aren't yet.
    for (let day = 0; day < 4; day++) {
      const sites = (bot.con.sim.snapshot().modules['logistics'] as { building?: unknown[] }).building ?? [];
      if (sites.length === 0) break;
      bot.advanceDays(1);
    }
    foundPost(bot, home);
    // A building site to show, if the town has finished them all by now.
    const building = bot.q('buildings') as { construction?: number }[];
    if (!building.some((b) => b.construction !== undefined)) {
      for (const d of depots) if (bot.build('well', d, 8)) break;
    }
  }
  return wrap(name, bot.con);
}

declare global {
  interface Window {
    /** The gallery page's worlds, shared with its story frames so each world is played once. */
    uiDebugWorlds?: (name: WorldName) => Promise<World>;
  }
}

const cache = new Map<WorldName, Promise<World>>();

/** This page's copy of a world, played once. */
export function localWorld(name: WorldName): Promise<World> {
  let w = cache.get(name);
  if (!w) {
    // Let the page paint "loading" before the scenario blocks the thread.
    w = new Promise<void>((r) => setTimeout(r, 0)).then(() => buildWorld(name));
    cache.set(name, w);
  }
  return w;
}

/** A world, from the gallery page that holds this frame when there is one. */
export function getWorld(name: WorldName): Promise<World> {
  try {
    const shared = window.parent !== window ? window.parent.uiDebugWorlds : undefined;
    if (shared) return shared(name);
  } catch {
    // Another origin: play our own.
  }
  return localWorld(name);
}
