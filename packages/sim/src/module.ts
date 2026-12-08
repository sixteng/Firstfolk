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
  /** Event handlers. */
  readonly on?: EventHandlers<State, Config>;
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
