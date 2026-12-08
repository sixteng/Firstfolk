/// Simulation worker: owns the Simulation and advances it on a fixed tick.
import { TICKS_PER_SECOND, type Simulation } from '@game/sim';
import { chunkData, type WorldState } from '@game/world';
import { createGameSim } from './createGameSim';
import type { FromWorker, ToWorker } from './protocol';

/** Most map chunks sent for one view request, so the tick loop never stalls for long. */
const MAX_VIEW_CHUNKS = 6;

/** Commands run this many ticks after they arrive, leaving room for network latency later. */
const COMMAND_DELAY_TICKS = 2;
/** Send a state hash this often. */
const HASH_EVERY_TICKS = 10;
/** If the worker falls further behind than this, drop the backlog instead of fast-forwarding. */
const MAX_CATCH_UP_TICKS = 5;
const TICK_MS = 1000 / TICKS_PER_SECOND;

const PLAYER = 0;
let sim: Simulation | null = null;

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

function sendSnapshot(current: Simulation): void {
  const hash = current.tick % HASH_EVERY_TICKS === 0 ? current.hash() : undefined;
  post({ type: 'snapshot', snapshot: current.snapshot(), hash });
}

function start(seed: number): void {
  const current = createGameSim(seed).sim;
  sim = current;
  sendSnapshot(current);

  let nextTickAt = performance.now() + TICK_MS;
  setInterval(() => {
    const now = performance.now();
    let steps = 0;
    while (now >= nextTickAt && steps < MAX_CATCH_UP_TICKS) {
      current.step();
      nextTickAt += TICK_MS;
      steps++;
    }
    if (now >= nextTickAt) nextTickAt = now + TICK_MS;
    if (steps > 0) sendSnapshot(current);
  }, TICK_MS / 4);
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  try {
    switch (message.type) {
      case 'start':
        if (sim) throw new Error('Simulation already started');
        start(message.seed);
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
        if (!sim) throw new Error('Simulation not started');
        sim.enqueue({ ...message.command, tick: sim.tick + COMMAND_DELAY_TICKS, player: PLAYER });
        break;
    }
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
