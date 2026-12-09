import { hashHex } from '../console/simConsole';
import { parseStatements } from '../console/words';
import type { GameMod } from '../sim/createGameSim';
import { encodeMapCode, NORMAL_MAP, parseMapCode, type GameRules } from '../sim/mapSettings';
import { startGame, type GameSetup } from '../sim/saveGame';

export interface HeadlessOptions {
  /** Seed with normal map settings, as `?seed=` and a plain number on the New Game screen give. */
  seed: number;
  /** A seed code (seed plus map settings), as the New Game screen shows. Wins over `seed`. */
  code?: string;
  /** Console script: the same commands the in-game console takes. */
  script: string;
  /** Mods besides the base game. */
  mods?: readonly GameMod[];
  /** Game rules, e.g. `{ hiddenDeposits: false }` for the reveal mode. Default: the normal rules. */
  rules?: Partial<GameRules>;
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
  /** The seed code (seed plus map settings): the same world in the browser with `?code=`. */
  code: string;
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
  let setup: GameSetup = { seed: options.seed >>> 0, map: { ...NORMAL_MAP } };
  if (options.code !== undefined) {
    const parsed = parseMapCode(options.code);
    if (!parsed) throw new Error(`Not a seed code: ${options.code}`);
    setup = parsed;
  }
  if (options.rules) setup = { ...setup, rules: { ...options.rules } };
  // The same start as a new game in the browser, so a run replays there too.
  const { game, console: sim } = startGame(
    setup,
    options.clock ? { clock: options.clock } : {},
    options.mods ?? [],
  );
  const report = (ok: boolean, error?: string): HeadlessReport => ({
    ok,
    ...(error === undefined ? {} : { error }),
    seed: setup.seed,
    code: encodeMapCode(setup.seed, setup.map),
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
