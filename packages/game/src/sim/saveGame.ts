import { hashHex, SimConsole, type SimConsoleOptions } from '../console/simConsole';
import { createGameSim, type GameSim } from './createGameSim';
import { isMapSettings, mapConfig, type MapSettings } from './mapSettings';

/** What a new game is made from: a seed and map settings. Same setup, same world. */
export interface GameSetup {
  seed: number;
  map: MapSettings;
}

/** One command from the command stream, at the tick it runs. */
export interface SavedCommand {
  tick: number;
  type: string;
  data?: unknown;
}

export const SAVE_FORMAT = 'firstfolk-save';
export const SAVE_VERSION = 1;

/**
 * A saved game. The simulation is deterministic, so the setup plus every
 * command the player sent, replayed to `tick`, rebuilds the game exactly;
 * `hash` checks that it did. Saves stay tiny however big the map is.
 */
export interface SaveGame extends GameSetup {
  format: typeof SAVE_FORMAT;
  version: typeof SAVE_VERSION;
  /** Mods the game ran with. A different mod list or version may not replay to the same state. */
  mods: { id: string; version: string }[];
  modHash: string;
  tick: number;
  /** State hash at `tick`, as 8 hex digits. */
  hash: string;
  /** Every command sent, in the order sent. Ones still waiting to run have tick >= `tick`. */
  commands: SavedCommand[];
}

/** Ticks replayed between progress reports while loading. */
const PROGRESS_EVERY = 500;

/** A new game, with a console that records commands so the game can be saved. */
export function startGame(
  setup: GameSetup,
  options: Omit<SimConsoleOptions, 'seed'> = {},
): { game: GameSim; console: SimConsole } {
  const game = createGameSim(setup.seed, [], [mapConfig(setup.map)]);
  return { game, console: new SimConsole(game.sim, { ...options, seed: setup.seed }) };
}

/** The save for a running game. */
export function saveGame(setup: GameSetup, game: GameSim, console: SimConsole): SaveGame {
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    seed: setup.seed,
    map: { ...setup.map },
    mods: game.mods.map((m) => ({ id: m.id, version: m.version })),
    modHash: hashHex(game.modHash),
    tick: game.sim.tick,
    hash: hashHex(game.sim.hash()),
    commands: console.history.map((h) =>
      h.data === undefined ? { tick: h.tick, type: h.type } : { tick: h.tick, type: h.type, data: h.data },
    ),
  };
}

export interface RestoredGame {
  game: GameSim;
  console: SimConsole;
  /** The state hash after replaying, which should equal the save's. */
  hash: string;
  /** Why the replay may differ from the saved game, if it might. */
  warnings: string[];
}

/**
 * Rebuild a saved game by replaying its commands from the start. Calls
 * `progress` now and then with ticks done and ticks in all.
 */
export function restoreGame(
  save: SaveGame,
  progress?: (done: number, total: number) => void,
  options: Omit<SimConsoleOptions, 'seed'> = {},
): RestoredGame {
  const { game, console } = startGame(save, options);
  const warnings: string[] = [];
  const modHash = hashHex(game.modHash);
  if (modHash !== save.modHash) {
    const now = game.mods.map((m) => `${m.id} ${m.version}`).join(', ');
    const then = save.mods.map((m) => `${m.id} ${m.version}`).join(', ');
    warnings.push(`The save was made with mods ${then}; this game has ${now}.`);
  }
  for (const c of save.commands) {
    game.sim.enqueue({ tick: c.tick, player: 0, type: c.type, data: c.data });
    console.history.push({ tick: c.tick, type: c.type, data: c.data, text: null });
  }
  while (game.sim.tick < save.tick) {
    // Step the simulation itself, not the console, so hooks like afterStep stay quiet.
    const end = Math.min(save.tick, game.sim.tick + PROGRESS_EVERY);
    while (game.sim.tick < end) game.sim.step();
    progress?.(game.sim.tick, save.tick);
  }
  const hash = hashHex(game.sim.hash());
  if (hash !== save.hash) {
    warnings.push(
      `The replayed game differs from the saved one (state hash ${hash}, saved ${save.hash}). ` +
        'The game rules changed since it was saved.',
    );
  }
  return { game, console, hash, warnings };
}

/** Check a save read from a file or storage. Returns what is wrong, if anything. */
export function checkSave(value: unknown): { save: SaveGame | null; problem: string | null } {
  const bad = (problem: string) => ({ save: null, problem });
  if (typeof value !== 'object' || value === null) return bad('Not a save file.');
  const v = value as Record<string, unknown>;
  if (v['format'] !== SAVE_FORMAT) return bad('Not a Firstfolk save file.');
  if (v['version'] !== SAVE_VERSION)
    return bad(`Save format version ${String(v['version'])} is not supported.`);
  const int = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0;
  if (!int(v['seed']) || (v['seed'] as number) > 0xffffffff) return bad('The save has no valid seed.');
  if (!isMapSettings(v['map'])) return bad('The save has invalid map settings.');
  if (!int(v['tick'])) return bad('The save has no valid tick.');
  if (typeof v['hash'] !== 'string' || typeof v['modHash'] !== 'string')
    return bad('The save has no state hash.');
  if (!Array.isArray(v['mods'])) return bad('The save has no mod list.');
  const commands = v['commands'];
  if (!Array.isArray(commands)) return bad('The save has no command list.');
  for (const c of commands as unknown[]) {
    const command = c as Record<string, unknown> | null;
    if (
      typeof command !== 'object' ||
      command === null ||
      !int(command['tick']) ||
      typeof command['type'] !== 'string'
    ) {
      return bad('The save has a broken command.');
    }
  }
  return { save: value as SaveGame, problem: null };
}
