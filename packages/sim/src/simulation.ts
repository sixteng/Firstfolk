import { mergeConfig, type ConfigLayer } from './config';
import { Hasher, hashString } from './hash';
import type { Services, SimEvents } from './index';
import type { AnyModule, EventType, ModuleContext, ServiceName } from './module';
import { Rng } from './rng';

/** Simulation ticks per second of game time at normal speed. */
export const TICKS_PER_SECOND = 10;

/**
 * A player's request to change the game. The only way anything outside the
 * simulation can change game state. Scheduled for a future tick so it can be
 * sent to every player first (lockstep).
 */
export interface Command {
  tick: number;
  player: number;
  type: string;
  data?: unknown;
}

export interface Snapshot {
  tick: number;
  /** Per-module snapshot data, by module id. */
  modules: Record<string, unknown>;
}

export interface SimulationOptions {
  seed: number;
  /** Modules in tick order. The order is part of the game's rules. */
  modules: readonly AnyModule[];
  /** Config layers, applied in order over each module's defaults. */
  config?: readonly ConfigLayer[];
}

interface Entry {
  module: AnyModule;
  state: unknown;
  ctx: ModuleContext<object> & { tick: number };
  rng: Rng;
}

/** After this many event deliveries in one tick we assume an event loop and stop. */
const MAX_EVENTS_PER_TICK = 100_000;

export class Simulation {
  private _tick = 0;
  private readonly entries: Entry[] = [];
  private readonly services = new Map<string, unknown>();
  private readonly commandRoutes = new Map<string, Entry>();
  private pending: Command[] = [];
  private eventQueue: { type: EventType; payload: unknown }[] = [];

  constructor(readonly options: SimulationOptions) {
    const { seed, modules, config = [] } = options;
    const ids = new Set(modules.map((m) => m.id));
    if (ids.size !== modules.length) throw new Error('Duplicate module id');
    for (const layer of config) {
      for (const id of Object.keys(layer)) {
        if (!ids.has(id)) throw new Error(`Config for unknown module "${id}"`);
      }
    }

    const provided = new Set<string>();
    for (const module of modules) {
      for (const need of module.needs ?? []) {
        if (!provided.has(need)) {
          throw new Error(`Module "${module.id}" needs "${need}", which no earlier module provides`);
        }
      }

      const rng = new Rng(hashString(module.id, seed));
      const moduleConfig = mergeConfig(module.defaults, ...config.map((layer) => layer[module.id]));
      const allowed = new Set<string>(module.needs ?? []);
      const ctx = {
        tick: 0,
        config: moduleConfig,
        rng,
        service: <K extends ServiceName>(name: K): Services[K] => {
          if (!allowed.has(name)) throw new Error(`Module "${module.id}" did not declare it needs "${name}"`);
          return this.services.get(name) as Services[K];
        },
        emit: <K extends EventType>(type: K, payload: SimEvents[K]): void => {
          this.eventQueue.push({ type, payload });
        },
      };
      const entry: Entry = { module, state: undefined, ctx, rng };
      entry.state = module.init(ctx);

      if (module.provide) {
        const made = module.provide(entry.state, ctx) as Record<string, unknown>;
        for (const name of module.provides ?? []) {
          if (!(name in made)) throw new Error(`Module "${module.id}" did not provide "${name}"`);
          if (provided.has(name)) throw new Error(`Service "${name}" is provided twice`);
          this.services.set(name, made[name]);
          provided.add(name);
        }
      }

      for (const type of Object.keys(module.commands ?? {}).sort()) {
        if (this.commandRoutes.has(type)) throw new Error(`Command "${type}" is handled twice`);
        this.commandRoutes.set(type, entry);
      }
      this.entries.push(entry);
    }
    // Init may emit events; deliver them before the first tick.
    this.flushEvents();
  }

  get tick(): number {
    return this._tick;
  }

  /** Schedule a command. It runs at the start of `command.tick`. */
  enqueue(command: Command): void {
    if (!Number.isInteger(command.tick) || command.tick < this._tick) {
      throw new Error(`Command for tick ${command.tick} is in the past (now ${this._tick})`);
    }
    this.pending.push(command);
  }

  /** Advance one tick: commands, then each module in order, then events. */
  step(): void {
    const tick = this._tick;
    for (const entry of this.entries) entry.ctx.tick = tick;

    const due = this.pending.filter((c) => c.tick === tick);
    if (due.length > 0) {
      this.pending = this.pending.filter((c) => c.tick !== tick);
      // Stable sort: by player, then in the order each player issued them.
      due.sort((a, b) => a.player - b.player);
      for (const command of due) {
        const entry = this.commandRoutes.get(command.type);
        // Unknown commands are dropped the same way on every machine.
        entry?.module.commands?.[command.type]?.(entry.state, command.data, entry.ctx);
      }
    }

    for (const entry of this.entries) entry.module.tick?.(entry.state, entry.ctx);
    this.flushEvents();
    this._tick = tick + 1;
  }

  private flushEvents(): void {
    let delivered = 0;
    for (let i = 0; i < this.eventQueue.length; i++) {
      const { type, payload } = this.eventQueue[i]!;
      for (const entry of this.entries) {
        const handler = entry.module.on?.[type];
        if (!handler) continue;
        if (++delivered > MAX_EVENTS_PER_TICK) throw new Error(`Event loop detected at "${type}"`);
        handler(entry.state, payload as never, entry.ctx);
      }
    }
    this.eventQueue = [];
  }

  /** Hash of all game state. Same seed, mods and commands must give the same hash on every machine. */
  hash(): number {
    const h = new Hasher().u32(this._tick);
    for (const entry of this.entries) {
      h.string(entry.module.id).bytes(entry.rng.state);
      entry.module.hash(entry.state, h);
    }
    return h.digest();
  }

  snapshot(): Snapshot {
    const modules: Record<string, unknown> = {};
    for (const entry of this.entries) {
      if (entry.module.snapshot) modules[entry.module.id] = entry.module.snapshot(entry.state, entry.ctx);
    }
    return { tick: this._tick, modules };
  }

  /** A module's state, for tests and debugging tools. Game code goes through services. */
  stateOf<T>(moduleId: string): T {
    const entry = this.entries.find((e) => e.module.id === moduleId);
    if (!entry) throw new Error(`No module "${moduleId}"`);
    return entry.state as T;
  }
}
