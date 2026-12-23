import type { Hasher } from './hash';
// Services and SimEvents are declared in the package entry so modules can extend them.
import type { Services, SimEvents } from './index';
import type { Rng } from './rng';

export type ServiceName = keyof Services & string;
export type EventType = keyof SimEvents & string;

/** What a module sees while it runs. One context per module. */
export interface ModuleContext<Config> {
  /** The tick being simulated (0 during init). */
  readonly tick: number;
  /** This module's merged config: defaults, then base game, mods and settings. */
  readonly config: Readonly<Config>;
  /** This module's own seeded random generator. */
  readonly rng: Rng;
  /** An interface another module provides. Must be listed in `needs`. */
  service<K extends ServiceName>(name: K): Services[K];
  /** Queue an event. Events are delivered after all modules have ticked, in emit order. */
  emit<K extends EventType>(type: K, payload: SimEvents[K]): void;
}

/**
 * A dev-console command that sends a sim command. The console turns typed words
 * into the command's data, and the command then goes through the command stream
 * like any player action, so it stays deterministic and replayable.
 */
export interface ConsoleBinding {
  help: string;
  /** Argument list for help text, e.g. "<building> <col> <row>". */
  usage?: string;
  /** The sim command this sends. Some module must handle it. */
  command: string;
  /** Words after the command name into the command's data. Throw an Error for bad input. */
  parse(args: readonly string[]): unknown;
}

/** A read-only dev-console query. Must not change state or draw from `ctx.rng`. */
export interface ConsoleQuery<State, Config> {
  help: string;
  usage?: string;
  /** Include in the headless runner's stats. Only for queries that take no arguments. */
  stat?: boolean;
  /** Returns plain data (JSON-safe). Throw an Error for bad input. */
  run(state: State, args: readonly string[], ctx: ModuleContext<Config>): unknown;
}

export type EventHandlers<State, Config> = {
  [K in EventType]?: (state: State, payload: SimEvents[K], ctx: ModuleContext<Config>) => void;
};

/**
 * A game system. State is plain data (mostly typed arrays) owned by the module;
 * other modules only reach it through the services it provides.
 */
export interface SimModule<State, Config extends object> {
  readonly id: string;
  /** Services this module uses. They must be provided by a module earlier in the order. */
  readonly needs?: readonly ServiceName[];
  /** Services this module provides from `provide`. */
  readonly provides?: readonly ServiceName[];
  /** Typed config defaults. Layers can only override keys that exist here. */
  readonly defaults: Config;

  init(ctx: ModuleContext<Config>): State;
  /** Build the services listed in `provides`. Called once, right after init. */
  provide?(state: State, ctx: ModuleContext<Config>): Partial<Services>;
  /** Advance one tick. */
  tick?(state: State, ctx: ModuleContext<Config>): void;
  /** Player commands this module handles, by command type. Data is untrusted: validate it. */
  readonly commands?: Readonly<
    Record<string, (state: State, data: unknown, ctx: ModuleContext<Config>) => void>
  >;
  /** Dev-console commands that send one of the game's commands, by console name. */
  readonly console?: Readonly<Record<string, ConsoleBinding>>;
  /** Read-only dev-console queries, by console name. */
  readonly queries?: Readonly<Record<string, ConsoleQuery<State, Config>>>;
  /** Event handlers. */
  readonly on?: EventHandlers<State, Config>;
  /**
   * Statistics only: nothing in the game reads this module's state, so the
   * state hash leaves it out entirely (its id and random generator too).
   * Adding or removing such a module keeps every hash, replays included.
   */
  readonly unhashed?: boolean;
  /**
   * True while the module has never been used. The state hash leaves it out
   * until then, so games from before the module existed keep their hashes.
   */
  untouched?(state: State): boolean;
  /**
   * Bring the state of an older save up to date, once, right after it loads.
   * `hash` still has to hash the old shape as it was, so the save can be checked first.
   */
  upgrade?(state: State, ctx: ModuleContext<Config>): void;
  /** Feed all state that affects the game into the hash. */
  hash(state: State, h: Hasher): void;
  /** Data the main thread needs to draw this module. Plain data and typed arrays only. */
  snapshot?(state: State, ctx: ModuleContext<Config>): unknown;
}

// Modules are stored type-erased; defineModule keeps each one typed where it is written.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyModule = SimModule<any, any>;

export function defineModule<State, Config extends object>(
  module: SimModule<State, Config>,
): SimModule<State, Config> {
  return module;
}
