import type { Simulation } from '@game/sim';
import { fail, formatValue, ok, type ConsoleResult } from './format';
import { parseStatements, type Statement } from './words';

/** A console command the host adds (the worker's clock controls, for example). */
export interface ConsoleCommand {
  name: string;
  help: string;
  usage?: string;
  run(statement: Statement): ConsoleResult | string | void;
}

/** One line of help: what `help` lists and the browser console autocompletes. */
export interface CommandInfo {
  name: string;
  usage: string;
  help: string;
  /** "console", a module id, or "view" for browser-only commands. */
  source: string;
}

/** A sim command that was scheduled, for `history` and replays. */
export interface HistoryEntry {
  /** The tick it runs at. */
  tick: number;
  type: string;
  data: unknown;
  /** The console line that sent it, if one did. */
  text: string | null;
}

export interface SimConsoleOptions {
  /** The game's seed, written at the top of replay scripts. */
  seed: number;
  /** The game's seed code (seed plus map settings), written instead of the seed when given. */
  code?: string;
  /** Called after `step` advanced the simulation. */
  afterStep?: () => void;
  /** Wall clock in milliseconds, for tick timing. Leave out for no timing. */
  clock?: () => number;
}

/** Most ticks one `step` may run, so a typo can't hang the game for hours. */
export const MAX_STEP = 1_000_000;
const PLAYER = 0;

export const hashHex = (hash: number) => hash.toString(16).padStart(8, '0');

/**
 * The simulation side of the dev console, shared by the browser's sim worker
 * and the headless runner. Game-changing commands go through the command
 * stream (scheduled for the next tick and recorded), so a console session can
 * be replayed headlessly to the same state hash. Modules add their own
 * commands and read-only queries through `console` and `queries`.
 */
export class SimConsole {
  readonly history: HistoryEntry[] = [];
  readonly perf = { ticks: 0, ms: 0, maxMs: 0 };
  private readonly builtins = new Map<string, ConsoleCommand>();

  constructor(
    readonly sim: Simulation,
    private readonly options: SimConsoleOptions,
  ) {
    const step: ConsoleCommand = {
      name: 'step',
      usage: '[ticks=1]',
      help: 'Advance the simulation this many ticks now (the browser stays paused afterwards)',
      run: ({ args }) => {
        const n = args[0] === undefined ? 1 : Number(args[0]);
        if (!Number.isInteger(n) || n < 0 || n > MAX_STEP) throw new Error(`ticks must be 0..${MAX_STEP}`);
        this.step(n);
        return `tick ${this.sim.tick}`;
      },
    };
    for (const command of [
      step,
      { ...step, name: 'run', help: 'Same as step' },
      {
        name: 'help',
        usage: '[command]',
        help: 'List commands, or show one',
        run: ({ args }) => this.help(this.commands(), args[0]),
      },
      { name: 'tick', help: 'Current tick', run: () => ok(String(this.sim.tick), this.sim.tick) },
      {
        name: 'hash',
        help: 'State hash. Same seed, mods and commands give the same hash everywhere',
        run: () => ok(hashHex(this.sim.hash()), hashHex(this.sim.hash())),
      },
      {
        name: 'send',
        usage: '<type> [json]',
        help: 'Send any sim command by type, with JSON data',
        run: ({ args, rest, text }) => {
          const type = args[0];
          if (!type) throw new Error('Missing <type>');
          const json = rest.slice(rest.indexOf(type) + type.length).trim();
          let data: unknown;
          try {
            data = json === '' ? undefined : JSON.parse(json);
          } catch {
            throw new Error(`Bad JSON: ${json}`);
          }
          return this.schedule(type, data, text);
        },
      },
      {
        name: 'history',
        help: 'Sim commands so far, as a script that replays this game headlessly',
        run: () => ok(this.replayScript()),
      },
      {
        name: 'stats',
        help: 'Tick, hash, tick timing and every module stat',
        run: () => {
          const stats = this.stats();
          return ok(formatValue(stats), stats);
        },
      },
    ] satisfies ConsoleCommand[]) {
      this.builtins.set(command.name, command);
    }
  }

  /** Add a host command. Names must not clash with any other command. */
  add(command: ConsoleCommand): void {
    if (this.builtins.has(command.name) || this.sim.consoleEntries().some((e) => e.name === command.name)) {
      throw new Error(`Console command "${command.name}" exists already`);
    }
    this.builtins.set(command.name, command);
  }

  /** Every command, sorted by name. */
  commands(): CommandInfo[] {
    const list: CommandInfo[] = [...this.builtins.values()].map((c) => ({
      name: c.name,
      usage: c.usage ?? '',
      help: c.help,
      source: 'console',
    }));
    for (const e of this.sim.consoleEntries()) {
      list.push({ name: e.name, usage: e.usage, help: e.help, source: e.module });
    }
    return list.sort((a, b) => (a.name < b.name ? -1 : 1));
  }

  help(list: readonly CommandInfo[], name?: string): ConsoleResult {
    if (name !== undefined) {
      const c = list.find((x) => x.name === name);
      if (!c) throw new Error(`No command "${name}"`);
      return ok(`${c.name} ${c.usage}\n  ${c.help}  [${c.source}]`, c);
    }
    const width = Math.max(...list.map((c) => `${c.name} ${c.usage}`.length));
    const lines = list.map((c) => `${`${c.name} ${c.usage}`.padEnd(width)}  ${c.help}  [${c.source}]`);
    return ok(lines.join('\n'), list);
  }

  /** Whether this console (rather than the browser's view) handles a command. */
  handles(name: string): boolean {
    return this.builtins.has(name) || this.sim.consoleEntries().some((e) => e.name === name);
  }

  /** Run console input: one or more statements. Stops at the first error. */
  exec(input: string): ConsoleResult {
    let statements: Statement[];
    try {
      statements = parseStatements(input);
    } catch (error) {
      return fail(error);
    }
    const texts: string[] = [];
    let last: ConsoleResult = ok();
    for (const statement of statements) {
      last = this.run(statement);
      if (last.text) texts.push(last.text);
      if (!last.ok) break;
    }
    return { ...last, text: texts.join('\n') };
  }

  run(statement: Statement): ConsoleResult {
    try {
      const builtin = this.builtins.get(statement.name);
      if (builtin) {
        const result = builtin.run(statement);
        return typeof result === 'object' ? result : ok(result ?? '');
      }
      const entry = this.sim.consoleEntries().find((e) => e.name === statement.name);
      if (!entry) throw new Error(`Unknown command "${statement.name}". Try help`);
      if (entry.kind === 'query') {
        const value = this.sim.query(statement.name, statement.args);
        return ok(formatValue(value), value);
      }
      const { type, data } = this.sim.consoleCommand(statement.name, statement.args);
      return this.schedule(type, data, statement.text);
    } catch (error) {
      return fail(error);
    }
  }

  /** Put a command on the command stream, `delay` ticks from now, and record it. */
  send(type: string, data: unknown, delay = 0, text: string | null = null): number {
    const tick = this.sim.tick + delay;
    this.sim.enqueue({ tick, player: PLAYER, type, data });
    this.history.push({ tick, type, data, text });
    return tick;
  }

  private schedule(type: string, data: unknown, text: string): ConsoleResult {
    const tick = this.send(type, data, 0, text);
    return ok(`${type} at tick ${tick}`, { type, data, tick });
  }

  step(ticks: number): void {
    const clock = this.options.clock;
    for (let i = 0; i < ticks; i++) {
      const start = clock?.() ?? 0;
      this.sim.step();
      if (clock) {
        const ms = clock() - start;
        this.perf.ms += ms;
        if (ms > this.perf.maxMs) this.perf.maxMs = ms;
      }
      this.perf.ticks++;
    }
    if (ticks > 0) this.options.afterStep?.();
  }

  /** Tick, hash, timing and the result of every query a module marked as a stat. */
  stats(): Record<string, unknown> {
    const stats: Record<string, unknown> = { tick: this.sim.tick, hash: hashHex(this.sim.hash()) };
    if (this.options.clock && this.perf.ticks > 0) {
      stats['timing'] = {
        ticks: this.perf.ticks,
        msPerTick: Math.round((this.perf.ms / this.perf.ticks) * 1000) / 1000,
        maxMs: Math.round(this.perf.maxMs * 1000) / 1000,
      };
    }
    for (const e of this.sim.consoleEntries()) if (e.stat) stats[e.name] = this.sim.query(e.name, []);
    return stats;
  }

  /**
   * The commands so far as a console script. Run it headlessly with the same
   * seed and mods to reach the same tick and state hash.
   */
  replayScript(): string {
    const lines = [
      `# Replay: npm run headless -- ${this.options.code ? `--code ${this.options.code}` : `--seed ${this.options.seed}`} --script <this file>`,
      `# Ends at tick ${this.sim.tick} with hash ${hashHex(this.sim.hash())}`,
    ];
    let tick = 0;
    const entries = this.history.map((e, i) => ({ e, i })).sort((a, b) => a.e.tick - b.e.tick || a.i - b.i);
    for (const { e } of entries) {
      if (e.tick > tick) lines.push(`step ${e.tick - tick}`);
      tick = Math.max(tick, e.tick);
      const json = e.data === undefined ? '' : ` ${JSON.stringify(e.data)}`;
      lines.push(`send ${e.type}${json}${e.text && !e.text.startsWith('send ') ? `  # ${e.text}` : ''}`);
    }
    if (this.sim.tick > tick) lines.push(`step ${this.sim.tick - tick}`);
    lines.push('hash');
    return lines.join('\n');
  }
}
