import { hashHex, SimConsole } from '../console/simConsole';
import { parseStatements } from '../console/words';
import { createGameSim, type GameMod } from '../sim/createGameSim';

export interface HeadlessOptions {
  seed: number;
  /** Console script: the same commands the in-game console takes. */
  script: string;
  /** Mods besides the base game. */
  mods?: readonly GameMod[];
  /** Ticks to run after the script. */
  ticks?: number;
  /** Wall clock in ms, for timing. */
  clock?: () => number;
  /** Each statement and its output, as it runs. */
  log?: (line: string) => void;
}

export interface HeadlessReport {
  ok: boolean;
  /** The failing statement and its message, if one failed. The run stops there. */
  error?: string;
  seed: number;
  mods: { id: string; version: string }[];
  modHash: string;
  /** Tick, state hash, timing and every module stat. */
  stats: Record<string, unknown>;
}

/**
 * Run the game without a browser: load mods, seed, run a console script and
 * some ticks, report the state hash and stats. Pure: no Node APIs, so tests can
 * call it too. `headless.mjs` is the command line around it.
 */
export function runHeadless(options: HeadlessOptions): HeadlessReport {
  const log = options.log ?? (() => {});
  const game = createGameSim(options.seed, options.mods ?? []);
  const sim = new SimConsole(game.sim, {
    seed: options.seed,
    ...(options.clock ? { clock: options.clock } : {}),
  });
  const report = (ok: boolean, error?: string): HeadlessReport => ({
    ok,
    ...(error === undefined ? {} : { error }),
    seed: options.seed,
    mods: game.mods.map((m) => ({ id: m.id, version: m.version })),
    modHash: hashHex(game.modHash),
    stats: sim.stats(),
  });

  let statements;
  try {
    statements = parseStatements(options.script);
  } catch (error) {
    return report(false, `script: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (options.ticks) statements.push(...parseStatements(`step ${options.ticks}`));
  for (const statement of statements) {
    log(`> ${statement.text}`);
    const result = sim.run(statement);
    if (result.text) log(result.text);
    if (!result.ok) return report(false, `${statement.text}: ${result.text.replace(/^error: /, '')}`);
  }
  return report(true);
}
