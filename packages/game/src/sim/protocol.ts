import type { Snapshot } from '@game/sim';
import type { WorldChunkData } from '@game/world';
import type { ConsoleResult } from '../console/format';

/** Messages from the main thread to the simulation worker. */
export type ToWorker =
  /** `paused`: start with the real-time clock stopped (for scripted playtests). */
  | { type: 'start'; seed: number; paused?: boolean }
  /** A player command. The worker schedules it a few ticks ahead, as lockstep will. */
  | { type: 'command'; command: { type: string; data?: unknown } }
  /** Map chunks the camera wants to draw. Not a command: it never changes the game. */
  | { type: 'view'; chunks: number[] }
  /** Dev-console input for the simulation side. Answered with a 'console' message of the same id. */
  | { type: 'console'; id: number; input: string };

/** Messages from the simulation worker to the main thread. */
export type FromWorker =
  | { type: 'snapshot'; snapshot: Snapshot; hash?: number; clock: { paused: boolean; speed: number } }
  | { type: 'chunks'; chunks: WorldChunkData[] }
  | { type: 'console'; id: number; result: ConsoleResult }
  | { type: 'error'; message: string };
