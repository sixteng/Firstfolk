import type { Snapshot } from '@game/sim';
import type { WorldChunkData } from '@game/world';

/** Messages from the main thread to the simulation worker. */
export type ToWorker =
  | { type: 'start'; seed: number }
  /** A player command. The worker schedules it a few ticks ahead, as lockstep will. */
  | { type: 'command'; command: { type: string; data?: unknown } }
  /** Map chunks the camera wants to draw. Not a command: it never changes the game. */
  | { type: 'view'; chunks: number[] };

/** Messages from the simulation worker to the main thread. */
export type FromWorker =
  | { type: 'snapshot'; snapshot: Snapshot; hash?: number }
  | { type: 'chunks'; chunks: WorldChunkData[] }
  | { type: 'error'; message: string };
