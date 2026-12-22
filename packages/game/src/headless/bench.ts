/**
 * Simulation benchmarks: a busy town at three sizes, played until it is going,
 * then timed tick by tick per module, with the worker's other per-tick work
 * (snapshot, copy to the main thread, state hash). `npm run bench`; see docs/perf.md.
 */
import type { TickProfile } from '@game/sim';
import type { GameMod } from '../sim/createGameSim';
import { buildStressTown, ScenarioBot, StopScenario, STRESS_RULES } from './scenario';

export interface BenchScale {
  name: string;
  /** Depot grid radius: (2r+1)² depot areas. */
  radius: number;
  /** Settlers (and HQ quarters) at the start. */
  settlers: number;
}

export const BENCH_SCALES: readonly BenchScale[] = [
  { name: 'small', radius: 1, settlers: 20 },
  { name: 'medium', radius: 3, settlers: 150 },
  { name: 'large', radius: 5, settlers: 600 },
];

export interface BenchOptions {
  seed?: number;
  /** Game days played before timing starts, so the town is built and busy. */
  warmupDays?: number;
  /** Ticks timed. */
  ticks?: number;
  /** Wall clock in ms. */
  clock: () => number;
  log?: (line: string) => void;
}

export interface BenchResult {
  scale: string;
  /** What the town holds when timing starts. */
  counts: Record<string, number>;
  /** Mean ms per tick: the whole step, and per module (tick and event handlers). */
  stepMs: number;
  maxStepMs: number;
  modules: Record<string, number>;
  /** Mean ms per tick for the worker's other work: building the snapshot, copying it, hashing. */
  snapshotMs: number;
  copyMs: number;
  hashMs: number;
  /** Snapshot size as structured-clone JSON characters, a rough measure of what crosses to the main thread. */
  snapshotKb: number;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

export function runBench(scale: BenchScale, options: BenchOptions): BenchResult {
  const { clock } = options;
  const log = options.log ?? (() => {});
  const mod: GameMod = {
    id: 'bench',
    version: '1',
    dependencies: ['base'],
    // Everything stands at once: the bench times a running town, not its construction.
    config: {
      population: {
        start: { settlers: scale.settlers, quarters: scale.settlers, clothed: true },
        constructHouses: false,
      },
      logistics: { constructDepots: false },
      trade: { constructHouses: false },
      production: { construction: false },
    },
  };
  const bot = new ScenarioBot({ seed: options.seed ?? 3, mods: [mod], log, rules: STRESS_RULES });
  bot.stopDay = options.warmupDays ?? 6;
  log(`${scale.name}: building ${(2 * scale.radius + 1) ** 2} depot areas`);
  try {
    buildStressTown(bot, scale.radius);
    for (;;) bot.advanceDays(1);
  } catch (error) {
    if (!(error instanceof StopScenario)) throw error;
  }
  const sim = bot.con.sim;
  const counts = {
    buildings: (bot.q('buildings') as unknown[]).length,
    depots: (bot.q('depots') as unknown[]).length,
    porters: porterCount(sim.snapshot().modules['logistics']),
  };
  log(`${scale.name}: timing ${options.ticks ?? 600} ticks (${JSON.stringify(counts)})`);

  const ticks = options.ticks ?? 600;
  let snapshotMs = 0;
  let copyMs = 0;
  let hashMs = 0;
  let maxStepMs = 0;
  let size = 0;
  let total: TickProfile | null = null;
  sim.profile(clock);
  for (let i = 0; i < ticks; i++) {
    sim.step();
    const p = sim.takeProfile();
    maxStepMs = Math.max(maxStepMs, p.totalMs);
    total = total ? addProfiles(total, p) : p;
    let t = clock();
    const snap = sim.snapshot();
    snapshotMs += clock() - t;
    t = clock();
    structuredClone(snap);
    copyMs += clock() - t;
    // The worker hashes every tenth tick.
    if (i % 10 === 0) {
      t = clock();
      sim.hash();
      hashMs += clock() - t;
    }
    if (i === 0)
      size = JSON.stringify(snap, (_k, v: unknown) =>
        ArrayBuffer.isView(v) ? Array.from(v as Int32Array) : v,
      ).length;
  }
  sim.profile(null);
  const modules: Record<string, number> = {};
  for (const m of total!.modules) modules[m.id] = round((m.tickMs + m.eventsMs) / ticks);
  modules['(commands)'] = round(total!.commandsMs / ticks);
  return {
    scale: scale.name,
    counts,
    stepMs: round(total!.totalMs / ticks),
    maxStepMs: round(maxStepMs),
    modules,
    snapshotMs: round(snapshotMs / ticks),
    copyMs: round(copyMs / ticks),
    hashMs: round(hashMs / ticks),
    snapshotKb: Math.round(size / 1024),
  };
}

function addProfiles(a: TickProfile, b: TickProfile): TickProfile {
  return {
    ticks: a.ticks + b.ticks,
    totalMs: a.totalMs + b.totalMs,
    commandsMs: a.commandsMs + b.commandsMs,
    modules: a.modules.map((m, i) => ({
      id: m.id,
      tickMs: m.tickMs + b.modules[i]!.tickMs,
      eventsMs: m.eventsMs + b.modules[i]!.eventsMs,
    })),
  };
}

function porterCount(logistics: unknown): number {
  const porters = (logistics as { porters?: Int32Array } | undefined)?.porters;
  return porters ? porters.length / 4 : 0;
}

/** The results as a Markdown table: one column per scale. */
export function benchTable(results: readonly BenchResult[]): string {
  const rows: [string, (r: BenchResult) => string][] = [
    [
      'buildings / depots / walking porters',
      (r) => `${r.counts['buildings']} / ${r.counts['depots']} / ${r.counts['porters']}`,
    ],
    ['**step (ms/tick)**', (r) => `**${r.stepMs}**`],
    ['slowest step (ms)', (r) => `${r.maxStepMs}`],
    ...Object.keys(results[0]?.modules ?? {}).map(
      (id) =>
        [`  ${id}`, (r: BenchResult) => `${r.modules[id] ?? 0}`] as [string, (r: BenchResult) => string],
    ),
    ['snapshot (ms/tick)', (r) => `${r.snapshotMs}`],
    ['copy to main thread (ms/tick)', (r) => `${r.copyMs}`],
    ['hash (ms/tick, every 10th)', (r) => `${r.hashMs}`],
    ['snapshot size (KB)', (r) => `${r.snapshotKb}`],
  ];
  const head = `| | ${results.map((r) => r.scale).join(' | ')} |\n|---|${results.map(() => '---:').join('|')}|`;
  return [head, ...rows.map(([label, f]) => `| ${label} | ${results.map(f).join(' | ')} |`)].join('\n');
}
