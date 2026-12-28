import { CostField } from '@game/pathfinding';
import type { ConfigLayer, EncodedState, SnapshotClasses } from '@game/sim';
import { hashHex, SimConsole, type SimConsoleOptions } from '../console/simConsole';
import { createGameSim, type GameMod, type GameSim } from './createGameSim';
import { difficultyConfig, isDifficulty, startRules, type Difficulty } from './difficulty';
import { optionalGameMods, optionalModsById, RETIRED_MODS } from './gameMods';
import {
  encodeMapCode,
  isRaidersRule,
  mapConfig,
  readMapSettings,
  rulesConfig,
  rulesOf,
  type GameRules,
  type MapSettings,
} from './mapSettings';

/** What a new game is made from: a seed and map settings, and its rules. Same setup, same world. */
export interface GameSetup {
  seed: number;
  map: MapSettings;
  /** On/off rules such as hidden deposits. Missing ones are the normal rules (older saves have none). */
  rules?: Partial<GameRules>;
  /** Normal when left out (saves from before difficulty). */
  difficulty?: Difficulty;
  /** Ids of optional mods ticked for this game (see `optionalGameMods`). None when left out. */
  optionalMods?: string[];
  /** Only for a game loaded from a save: the land it was made with (see `StartedWith`). */
  startedWith?: StartedWith;
}

/**
 * The numbers a game's land was made with. Untouched land comes again from the
 * seed on load, so a game keeps these even when the base game's change:
 * otherwise its deposits would shrink where nobody had been yet, and its
 * borders would move under standing buildings.
 */
export interface StartedWith {
  /** World's generation.depositPercent. */
  depositPercent: number;
  /** World's generation.startStonePercent. */
  startStonePercent: number;
  /** Territory's hqRadius. */
  hqRadius: number;
}

/** Saves from before `startedWith`: full-size deposits and the first headquarters land. */
const STARTED_BEFORE: StartedWith = { depositPercent: 100, startStonePercent: 100, hqRadius: 30 };

const startedWithConfig = (s: StartedWith | undefined): ConfigLayer =>
  s
    ? {
        world: {
          generation: { depositPercent: s.depositPercent, startStonePercent: s.startStonePercent },
        },
        territory: { hqRadius: s.hqRadius },
      }
    : {};

/** What a running game was made with, read from the config it runs on. */
function startedWithOf(game: GameSim): StartedWith {
  const out = { ...STARTED_BEFORE };
  for (const layer of game.sim.options.config ?? []) {
    const { generation } = (layer['world'] ?? {}) as { generation?: Partial<StartedWith> };
    const { hqRadius } = (layer['territory'] ?? {}) as { hqRadius?: number };
    out.depositPercent = generation?.depositPercent ?? out.depositPercent;
    out.startStonePercent = generation?.startStonePercent ?? out.startStonePercent;
    out.hqRadius = hqRadius ?? out.hqRadius;
  }
  return out;
}

/**
 * Just the setup of a game or a save: seed, map, rules, difficulty,
 * optional mods and the land it was made with. What a running game keeps so its saves carry all of it.
 */
export function setupOf(s: GameSetup): GameSetup {
  return {
    seed: s.seed,
    map: { ...s.map },
    ...(s.rules ? { rules: { ...s.rules } } : {}),
    ...(s.difficulty ? { difficulty: s.difficulty } : {}),
    ...(s.optionalMods?.length ? { optionalMods: [...s.optionalMods] } : {}),
    ...(s.startedWith ? { startedWith: { ...s.startedWith } } : {}),
  };
}

/** One command from the command stream, at the tick it runs. */
export interface SavedCommand {
  tick: number;
  type: string;
  data?: unknown;
}

export const SAVE_FORMAT = 'firstfolk-save';
export const SAVE_VERSION = 2;
/** Versions this game still loads. Version 1 saves have no state and load by replay. */
const LOADS_VERSIONS: readonly number[] = [1, 2];

/**
 * Classes modules make instances of during play, so a saved state can rebuild
 * them. A module that keeps a new class in its state adds it here; saving
 * fails loudly until it does.
 */
export const SNAPSHOT_CLASSES: SnapshotClasses = { CostField };

/**
 * A saved game: the setup, the game's state at `tick` and every command the
 * player sent. Loading puts the state straight back, so it takes the same time
 * however long the game ran; `hash` checks it. The map's state holds only the
 * chunks the game changed: the rest comes again from the seed. The simulation
 * is deterministic, so the setup plus the commands, replayed to `tick`, rebuild
 * the same game too: that is the verify mode, and how version 1 saves load.
 */
export interface SaveGame extends GameSetup {
  format: typeof SAVE_FORMAT;
  version: 1 | 2;
  /** Mods the game ran with. A different mod list or version may not replay to the same state. */
  mods: { id: string; version: string }[];
  modHash: string;
  tick: number;
  /** State hash at `tick`, as 8 hex digits. */
  hash: string;
  /** Every command sent, in the order sent. Ones still waiting to run have tick >= `tick`. */
  commands: SavedCommand[];
  /** The simulation's state at `tick` (Simulation.saveState). Version 2 on. */
  state?: EncodedState;
}

/** How to load a save: put its state back (fast), or replay its commands from the start and check. */
export type LoadMode = 'state' | 'replay';

/** Ticks replayed between progress reports while loading. */
const PROGRESS_EVERY = 500;

/**
 * A new game, with a console that records commands so the game can be saved.
 * The one way a game starts, in the browser and in headless runs alike: the
 * same setup must give the same world everywhere, or replays break.
 */
export function startGame(
  setup: GameSetup,
  options: Omit<SimConsoleOptions, 'seed' | 'code'> = {},
  mods: readonly GameMod[] = [],
): { game: GameSim; console: SimConsole } {
  const game = createGameSim(
    setup.seed,
    [...optionalModsById(setup.optionalMods ?? []), ...mods],
    [
      mapConfig(setup.map),
      difficultyConfig(setup.difficulty),
      // After the difficulty: an old save's rules also switch off what a difficulty now sets.
      rulesConfig({ ...startRules(setup.difficulty), ...setup.rules }),
      startedWithConfig(setup.startedWith),
    ],
  );
  const code = encodeMapCode(setup.seed, setup.map);
  return { game, console: new SimConsole(game.sim, { ...options, seed: setup.seed, code }) };
}

/** The save for a running game. */
export function saveGame(setup: GameSetup, game: GameSim, console: SimConsole): SaveGame {
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    seed: setup.seed,
    map: { ...setup.map },
    rules: rulesOf({ ...startRules(setup.difficulty), ...setup.rules }),
    ...(setup.difficulty && setup.difficulty !== 'normal' ? { difficulty: setup.difficulty } : {}),
    ...(setup.optionalMods?.length ? { optionalMods: [...setup.optionalMods] } : {}),
    startedWith: startedWithOf(game),
    mods: game.mods.map((m) => ({ id: m.id, version: m.version })),
    modHash: hashHex(game.modHash),
    tick: game.sim.tick,
    hash: hashHex(game.sim.hash()),
    commands: console.history.map((h) =>
      h.data === undefined ? { tick: h.tick, type: h.type } : { tick: h.tick, type: h.type, data: h.data },
    ),
    state: game.sim.saveState(SNAPSHOT_CLASSES),
  };
}

export interface RestoredGame {
  game: GameSim;
  console: SimConsole;
  /** The state hash after loading, which should equal the save's. */
  hash: string;
  /** How it was loaded. */
  mode: LoadMode;
  /** Why the replay may differ from the saved game, if it might. */
  warnings: string[];
}

/**
 * Rebuild a saved game. With `mode` 'state' (the default) and a save that has
 * its state, the state goes straight back in; if that fails or its hash is
 * off, the commands are replayed instead. 'replay' always replays from the
 * start (the verify mode). Calls `progress` with ticks done and ticks in all.
 */
export function restoreGame(
  save: SaveGame,
  progress?: (done: number, total: number) => void,
  options: Omit<SimConsoleOptions, 'seed'> = {},
  mode: LoadMode = 'state',
): RestoredGame {
  const warnings: string[] = [];
  if (mode === 'state' && save.state !== undefined) {
    const { game, console } = startGame(save, options);
    let problem: string | null = null;
    try {
      const hash = hashHex(game.sim.loadState(save.state, SNAPSHOT_CLASSES));
      if (hash !== save.hash) problem = `its state hash is ${hash}, saved ${save.hash}`;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    if (problem === null) {
      for (const c of save.commands)
        console.history.push({ tick: c.tick, type: c.type, data: c.data, text: null });
      progress?.(save.tick, save.tick);
      return { game, console, hash: save.hash, mode: 'state', warnings: modWarnings(save, game) };
    }
    warnings.push(`The saved state did not load (${problem}), so the game was replayed from its commands.`);
  }
  return replayGame(save, progress, options, warnings);
}

function modWarnings(save: SaveGame, game: GameSim): string[] {
  if (hashHex(game.modHash) === save.modHash) return [];
  const now = game.mods.map((m) => `${m.id} ${m.version}`).join(', ');
  const then = save.mods.map((m) => `${m.id} ${m.version}`).join(', ');
  return [`The save was made with mods ${then}; this game has ${now}.`];
}

function replayGame(
  save: SaveGame,
  progress: ((done: number, total: number) => void) | undefined,
  options: Omit<SimConsoleOptions, 'seed'>,
  warnings: string[],
): RestoredGame {
  const { game, console } = startGame(save, options);
  warnings.push(...modWarnings(save, game));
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
  return { game, console, hash, mode: 'replay', warnings };
}

/** Check a save read from a file or storage. Returns what is wrong, if anything. */
export function checkSave(value: unknown): { save: SaveGame | null; problem: string | null } {
  const bad = (problem: string) => ({ save: null, problem });
  if (typeof value !== 'object' || value === null) return bad('Not a save file.');
  const v = value as Record<string, unknown>;
  if (v['format'] !== SAVE_FORMAT) return bad('Not a Firstfolk save file.');
  if (!LOADS_VERSIONS.includes(v['version'] as number))
    return bad(`Save format version ${String(v['version'])} is not supported.`);
  if (v['state'] !== undefined && (typeof v['state'] !== 'object' || v['state'] === null))
    return bad('The save has a broken state.');
  const int = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0;
  if (!int(v['seed']) || (v['seed'] as number) > 0xffffffff) return bad('The save has no valid seed.');
  // Saves from before a map setting existed read it as normal.
  const map = readMapSettings(v['map']);
  if (!map) return bad('The save has invalid map settings.');
  v['map'] = map;
  // Saves made before this fix dropped the optional mod list but still name
  // the mods they ran with: take the optional ones from there.
  if (v['optionalMods'] === undefined && Array.isArray(v['mods'])) {
    const ids = (v['mods'] as { id?: unknown }[])
      .map((m) => m?.id)
      .filter((id): id is string => typeof id === 'string' && optionalGameMods().some((o) => o.id === id));
    if (ids.length > 0) v['optionalMods'] = ids;
  }
  // A game from before borders goes on without them: its buildings stand anywhere.
  const rules = v['rules'];
  if (rules !== undefined && (typeof rules !== 'object' || rules === null))
    return bad('The save has broken rules.');
  // One from before everyone ate keeps its old food rules: its farms were never meant to feed everyone.
  // One from before food went bad in depots keeps its stores: its larders were filled to last.
  // One from before homes had rising needs keeps its homes as they were.
  // One from before bad years has none: nobody laid in stores for them.
  // One from before the merchant never sees one.
  // One from before the neighbours has none.
  // One from before the cold had its own pace keeps the one pace for cold and hunger.
  // One from before the raiders never meets them: it had no word of them, and no soldiers to train.
  v['rules'] = {
    borders: false,
    everyoneEats: false,
    storesSpoil: false,
    risingNeeds: false,
    badYears: false,
    merchant: false,
    neighbour: false,
    coldDrivesOut: false,
    raiders: 'off',
    ...rules,
  };
  if (!isRaidersRule((v['rules'] as Record<string, unknown>)['raiders']))
    return bad('The save has an unknown raiders setting.');
  if (v['difficulty'] !== undefined && !isDifficulty(v['difficulty']))
    return bad('The save has an unknown difficulty.');
  if (v['startedWith'] === undefined) v['startedWith'] = { ...STARTED_BEFORE };
  const land = v['startedWith'] as Partial<StartedWith> | null;
  const sizes = typeof land === 'object' && land !== null ? land : {};
  const percent = (x: unknown) => int(x) && (x as number) >= 1 && (x as number) <= 1000;
  if (!percent(sizes.depositPercent) || !percent(sizes.startStonePercent) || !int(sizes.hqRadius))
    return bad('The save has broken deposit or border sizes.');
  const optional = v['optionalMods'];
  if (optional !== undefined) {
    if (!Array.isArray(optional) || !optional.every((id) => typeof id === 'string'))
      return bad('The save has a broken list of optional mods.');
    // Mods that became part of the base game (the eras) are dropped: the base game has them.
    v['optionalMods'] = optional.filter((id) => !RETIRED_MODS.includes(id));
    if ((v['optionalMods'] as string[]).length === 0) delete v['optionalMods'];
    const missing = ((v['optionalMods'] as string[] | undefined) ?? []).filter(
      (id) => !optionalGameMods().some((m) => m.id === id),
    );
    if (missing.length > 0) return bad(`The save needs mods this game does not have: ${missing.join(', ')}.`);
  }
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
