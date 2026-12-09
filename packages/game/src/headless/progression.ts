import { hexDistance, offsetToAxial } from '@game/world';
import { ScenarioBot, StopScenario, type ScenarioOptions, type ScenarioReport } from './scenario';

type Tile = { col: number; row: number };

/** What the `unlocks` query answers. */
export interface UnlocksReport {
  opened: { building: string; tick: number }[];
  atStart: string[];
  locked: { building: string; needs: Record<string, unknown> }[];
  deposits: string[];
  milestones: string[];
}

export interface ProgressionReport extends ScenarioReport {
  unlocks: UnlocksReport;
  /** The day each building type opened (0 for the start set). */
  unlockDays: Record<string, number>;
  /** Goods the bot added to keep building when the economy ran dry: the run tests reach, not balance. */
  toppedUp: Record<string, number>;
}

/** Deposits nobody can see: the bot finds them as a prospector would, by walking depots out to them. */
const HIDDEN = ['coal', 'iron-ore', 'salt'];
/** The deposit each deposit-bound building works. */
const DEPOSIT_OF: Record<string, string> = {
  'clay-pit': 'clay',
  'coal-mine': 'coal',
  'iron-mine': 'iron-ore',
  'salt-works': 'salt',
};

const dist = (a: Tile, b: Tile) => hexDistance(offsetToAxial(a.col, a.row), offsetToAxial(b.col, b.row));

/**
 * The unlock path: a bot that builds one of every building type as soon as
 * it opens, reaches visible clay with depots, and stands in for prospecting
 * by walking depots out to the nearest coal, iron and salt and reporting them
 * found. It tops up planks, stone and tools when they run out, so the run
 * shows whether every unlock can be reached and when, not whether the
 * economy holds (the settlement scenario does that).
 */
export function runProgressionScenario(options: ScenarioOptions): ProgressionReport {
  const bot = new ScenarioBot(options);
  bot.stopDay = options.days ?? (options.years ?? 2) * 4 * bot.daysPerSeason;
  const toppedUp: Record<string, number> = {};
  try {
    progress(bot, toppedUp);
  } catch (error) {
    if (!(error instanceof StopScenario)) throw error;
  }
  for (const line of options.inspect ?? []) bot.inspect(line);
  const unlocks = bot.q('unlocks') as UnlocksReport;
  const unlockDays: Record<string, number> = {};
  for (const b of unlocks.atStart) unlockDays[b] = 0;
  for (const o of unlocks.opened) unlockDays[o.building] = Math.floor(o.tick / bot.ticksPerDay);
  return { ...bot.report(), unlocks, unlockDays, toppedUp };
}

function progress(bot: ScenarioBot, toppedUp: Record<string, number>): void {
  const start = (bot.q('map') as { starts: Tile[] }).starts[0]!;
  bot.act(`found ${start.col} ${start.row}`);
  const home = bot.nearestDepot(0, start)!.network;
  // The resource each extraction building works, from the data.
  const resourceOf = new Map<string, string>();
  for (const r of bot.q('recipes') as { building: string; resource?: string }[])
    if (r.resource && !resourceOf.has(r.building)) resourceOf.set(r.building, r.resource);

  const built = new Set<string>();
  const place = (type: string, near: Tile): void => {
    const resource = resourceOf.get(type);
    const at = resource ? bot.buildFor(type, resource, home, near, 40) : bot.build(type, near, 10);
    if (at) built.add(type);
  };

  bot.house(start);
  bot.house(start);
  bot.house(start);
  for (const type of [
    'woodcutter',
    'woodcutter',
    'forester',
    'quarry',
    'well',
    'farm',
    'sheep-farm',
    'fisher',
  ])
    place(type, start);

  // Where each deposit was found. Clay shows on the surface: a depot beside it is enough to see it.
  const deposits = new Map<string, Tile>();
  const clay = bot.findDeposit('clay', 'clay-deposit', start);
  if (clay && bot.reach(home, clay)) deposits.set('clay', clay);
  else bot.finding('build', 'no clay the home network can reach');

  // Keep building, whatever the economy does: checked every day, also while the bot waits.
  let lastHouse = 0;
  bot.daily = () => {
    const stock = (bot.samples.at(-1)?.stock[home] ?? {}) as Record<string, number>;
    for (const [good, low, add] of [
      ['planks', 8, 12],
      ['stone', 4, 6],
      ['tools', 2, 4],
    ] as const) {
      if ((stock[good] ?? 0) >= low) continue;
      bot.q(`add-stock ${good} ${add} ${home}`);
      toppedUp[good] = (toppedUp[good] ?? 0) + add;
    }
  };
  for (;;) {
    bot.advanceDays(1);
    const day = bot.day();
    const pop = bot.samples.at(-1)?.pop.find((p) => p.network === home);
    if (pop && pop.pop >= pop.capacity - 2 && day - lastHouse >= 2) {
      lastHouse = day;
      bot.house(start);
    }
    // A second network, apart from home: opens the trade house.
    if (day === 4) {
      const homeDepots = bot.depots().filter((d) => d.network === home);
      for (let k = 0; k < 6; k++) {
        const aim = {
          col: start.col + [26, -26, 0, 0, 18, -18][k]!,
          row: start.row + [0, 0, 26, -26, 18, -18][k]!,
        };
        const at = bot.spot('depot', aim, 4);
        if (
          at &&
          homeDepots.every((d) => dist(d, at) > d.radius + 6 + 2) &&
          bot.act(`depot ${at.col} ${at.row}`)
        )
          break;
      }
    }
    // A prospector's stand-in: one hidden deposit every few days, nearest first.
    const found = (bot.q('unlocks') as UnlocksReport).deposits;
    const next = HIDDEN.find((k) => !found.includes(k));
    if (next && day >= 6 && day % 3 === 0) {
      const at = bot.q(`find ${next} ${start.col} ${start.row} 128`) as Tile | null;
      if (!at) {
        bot.finding('build', `no ${next} within 128 tiles of the start`);
        bot.act(`prospected ${next}`);
      } else if (bot.reach(home, at, 10, 1)) {
        bot.log(`[day ${day}] ${next} found ${dist(at, start)} tiles from the start`);
        deposits.set(next, at);
        bot.act(`prospected ${next}`);
      }
    }
    // One of every building type, as soon as it opens.
    const locked = bot.locked();
    const types = (bot.q('building-types') as { id: string }[]).map((t) => t.id);
    for (const type of types) {
      if (built.has(type) || locked.has(type)) continue;
      const deposit = DEPOSIT_OF[type];
      place(type, (deposit && deposits.get(deposit)) || start);
      // Only one try per type: a type with nowhere to go is a finding, not a loop.
      built.add(type);
    }
    if (locked.size === 0 || (locked.size === 1 && locked.has('weaponsmith'))) break;
  }
  // The military isn't in the game yet: its milestone stands in for it.
  bot.act('milestone military');
  bot.advance(bot.ticksPerDay);
}
