import type { Snapshot } from '@game/sim';
import type { WorldChunkData } from '@game/world';
import type { ConsoleResult } from '../console/format';
import type { GameSetup, SaveGame } from './saveGame';

/** Messages from the main thread to the simulation worker. */
export type ToWorker =
  /**
   * Start a new game from `setup`, or rebuild `save` by replaying it.
   * `paused`: start with the real-time clock stopped (for scripted playtests and loaded games).
   * `verify`: load the save by replaying its commands from the start instead of from its state.
   */
  | { type: 'start'; setup: GameSetup; save?: SaveGame; paused?: boolean; verify?: boolean }
  /** Make a save of the game as it is now. Answered with a 'saved' message of the same id. */
  | { type: 'save'; id: number }
  /** A player command. The worker schedules it a few ticks ahead, as lockstep will. */
  | { type: 'command'; command: { type: string; data?: unknown } }
  /** Map chunks the camera wants to draw. Not a command: it never changes the game. */
  | { type: 'view'; chunks: number[] }
  /** Dev-console input for the simulation side. Answered with a 'console' message of the same id. */
  | { type: 'console'; id: number; input: string }
  /** Measure tick times per module and send them with each snapshot (the performance overlay). */
  | { type: 'profile'; on: boolean };

/** The worker's timing since its previous snapshot, while profiling. Never part of the game. */
export interface WorkerTiming {
  ticks: number;
  /** Whole steps: commands, every module's tick and its event handlers. */
  stepMs: number;
  /** Per module in tick order: its tick plus its event handlers. */
  modules: { id: string; ms: number }[];
  /** Building this snapshot, and the state hash when one was sent. */
  snapshotMs: number;
  hashMs: number;
  /** When the worker posted it, as `performance.timeOrigin + performance.now()`. */
  sentAt: number;
}

/** Messages from the simulation worker to the main thread. */
export type FromWorker =
  | {
      type: 'snapshot';
      snapshot: Snapshot;
      hash?: number;
      clock: { paused: boolean; speed: number };
      /** Only while profiling (see 'profile'). */
      perf?: WorkerTiming;
    }
  | { type: 'chunks'; chunks: WorldChunkData[] }
  | { type: 'console'; id: number; result: ConsoleResult }
  /** Replaying a save: ticks done of the total. */
  | { type: 'loading'; done: number; total: number }
  /** The game is ready. `warnings`: why a loaded save may not match what was saved. */
  | { type: 'ready'; warnings: string[] }
  | { type: 'saved'; id: number; save: SaveGame }
  | { type: 'error'; message: string };
