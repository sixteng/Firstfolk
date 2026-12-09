/// Simulation worker: owns the Simulation and advances it on a fixed tick.
import { TICKS_PER_SECOND, type Simulation } from '@game/sim';
import { chunkData, type WorldState } from '@game/world';
import { SimConsole } from '../console/simConsole';
import type { GameSim } from './createGameSim';
import type { FromWorker, ToWorker, WorkerTiming } from './protocol';
import { restoreGame, saveGame, startGame, type GameSetup, type SaveGame } from './saveGame';

/** Most map chunks sent for one view request, so the tick loop never stalls for long. */
const MAX_VIEW_CHUNKS = 6;

/** Commands run this many ticks after they arrive, leaving room for network latency later. */
const COMMAND_DELAY_TICKS = 2;
/** Send a state hash this often. */
const HASH_EVERY_TICKS = 10;
/** If the worker falls further behind than this many ticks per speed step, drop the backlog. */
const MAX_CATCH_UP_TICKS = 5;
const TICK_MS = 1000 / TICKS_PER_SECOND;
const MIN_SPEED = 0.125;
const MAX_SPEED = 32;

let sim: Simulation | null = null;
let simConsole: SimConsole | null = null;
let game: { setup: GameSetup; game: GameSim } | null = null;
/** The real-time clock. Paused, the game only moves on the console's `step`. */
const clock = { paused: false, speed: 1, nextTickAt: 0 };

function post(message: FromWorker): void {
  self.postMessage(message, { transfer: collectTransferables(message) });
}

/** Typed-array buffers in a snapshot are fresh copies, so hand them over instead of copying again. */
function collectTransferables(
  value: unknown,
  out: Transferable[] = [],
  seen = new Set<ArrayBuffer>(),
): Transferable[] {
  if (ArrayBuffer.isView(value)) {
    const buffer = value.buffer;
    if (buffer instanceof ArrayBuffer && !seen.has(buffer)) {
      seen.add(buffer);
      out.push(buffer);
    }
  } else if (Array.isArray(value)) {
    for (const v of value) collectTransferables(v, out, seen);
  } else if (typeof value === 'object' && value !== null) {
    for (const v of Object.values(value)) collectTransferables(v, out, seen);
  }
  return out;
}

/** Measuring tick times for the performance overlay. Wall clock only: never hashed or saved. */
let profiling = false;

function sendSnapshot(current: Simulation, forceHash = false): void {
  const t0 = performance.now();
  const hash = forceHash || current.tick % HASH_EVERY_TICKS === 0 ? current.hash() : undefined;
  const t1 = performance.now();
  const snapshot = current.snapshot();
  const t2 = performance.now();
  let perf: WorkerTiming | undefined;
  if (profiling) {
    const p = current.takeProfile();
    perf = {
      ticks: p.ticks,
      stepMs: p.totalMs,
      modules: p.modules.map((m) => ({ id: m.id, ms: m.tickMs + m.eventsMs })),
      snapshotMs: t2 - t1,
      hashMs: hash === undefined ? 0 : t1 - t0,
      sentAt: performance.timeOrigin + performance.now(),
    };
  }
  post({
    type: 'snapshot',
    snapshot,
    hash,
    clock: { paused: clock.paused, speed: clock.speed },
    ...(perf ? { perf } : {}),
  });
}

function addClockCommands(current: Simulation, c: SimConsole): void {
  const setPaused = (paused: boolean) => {
    clock.paused = paused;
    clock.nextTickAt = performance.now() + TICK_MS / clock.speed;
    sendSnapshot(current, true);
  };
  c.add({ name: 'pause', help: 'Stop the real-time clock', run: () => (setPaused(true), 'paused') });
  c.add({
    name: 'resume',
    help: 'Start the real-time clock again',
    run: () => (setPaused(false), 'running'),
  });
  c.add({
    name: 'speed',
    usage: `[factor ${MIN_SPEED}..${MAX_SPEED}]`,
    help: 'Show or set game speed (1 = 10 ticks a second)',
    run: ({ args }) => {
      if (args[0] !== undefined) {
        const factor = Number(args[0]);
        if (!(factor >= MIN_SPEED && factor <= MAX_SPEED))
          throw new Error(`factor must be ${MIN_SPEED}..${MAX_SPEED}`);
        clock.speed = factor;
        setPaused(clock.paused);
      }
      return `speed ${clock.speed}${clock.paused ? ' (paused)' : ''}`;
    },
  });
}

/** True once the headquarters stands (or the game has no logistics module to found one). */
function founded(current: Simulation): boolean {
  try {
    return current.stateOf<{ hq: number }>('logistics').hq >= 0;
  } catch {
    return true;
  }
}

function start(setup: GameSetup, save: SaveGame | undefined, paused: boolean, verify: boolean): void {
  // Stepping by hand leaves the clock paused, so what you see stays put.
  const options = {
    clock: () => performance.now(),
    afterStep: () => {
      clock.paused = true;
      if (sim) sendSnapshot(sim, true);
    },
  };
  let warnings: string[] = [];
  let made;
  if (save) {
    const restored = restoreGame(
      save,
      (done, total) => post({ type: 'loading', done, total }),
      options,
      verify ? 'replay' : 'state',
    );
    warnings = restored.warnings;
    made = restored;
  } else {
    made = startGame(setup, options);
  }
  const current = made.game.sim;
  sim = current;
  if (profiling) current.profile(() => performance.now());
  simConsole = made.console;
  game = { setup: { seed: setup.seed, map: { ...setup.map } }, game: made.game };
  clock.paused = paused;
  addClockCommands(current, simConsole);
  post({ type: 'ready', warnings });
  sendSnapshot(current, true);

  clock.nextTickAt = performance.now() + TICK_MS;
  setInterval(() => {
    if (clock.paused) return;
    const now = performance.now();
    const tickMs = TICK_MS / clock.speed;
    const maxSteps = Math.ceil(MAX_CATCH_UP_TICKS * clock.speed);
    let steps = 0;
    while (now >= clock.nextTickAt && steps < maxSteps) {
      // A new game waits for the player to place the headquarters: no time passes until then.
      if (!founded(current) && current.pendingCommands === 0) {
        clock.nextTickAt = now + tickMs;
        break;
      }
      current.step();
      clock.nextTickAt += tickMs;
      steps++;
    }
    if (now >= clock.nextTickAt) clock.nextTickAt = now + tickMs;
    if (steps > 0) sendSnapshot(current);
  }, TICK_MS / 4);
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  try {
    switch (message.type) {
      case 'start':
        if (sim) throw new Error('Simulation already started');
        start(message.setup, message.save, message.paused ?? false, message.verify ?? false);
        break;
      case 'save':
        if (!game || !simConsole) throw new Error('Simulation not started');
        post({ type: 'saved', id: message.id, save: saveGame(game.setup, game.game, simConsole) });
        break;
      case 'view': {
        if (!sim) throw new Error('Simulation not started');
        // Generating a chunk to look at it never changes the state hash, so this
        // can run outside the command stream.
        const world = sim.stateOf<WorldState>('world');
        const count = world.layers.size.widthChunks * world.layers.size.heightChunks;
        const wanted = message.chunks
          .filter((i) => Number.isInteger(i) && i >= 0 && i < count)
          .slice(0, MAX_VIEW_CHUNKS);
        post({ type: 'chunks', chunks: wanted.map((i) => chunkData(world, i)) });
        break;
      }
      case 'command':
        if (!simConsole) throw new Error('Simulation not started');
        simConsole.send(message.command.type, message.command.data, COMMAND_DELAY_TICKS);
        break;
      case 'profile':
        profiling = message.on;
        sim?.profile(profiling ? () => performance.now() : null);
        break;
      case 'console': {
        if (!simConsole) throw new Error('Simulation not started');
        post({ type: 'console', id: message.id, result: simConsole.exec(message.input) });
        break;
      }
    }
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
