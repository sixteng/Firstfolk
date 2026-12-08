import type { Snapshot } from '@game/sim';

/** Messages from the main thread to the simulation worker. */
export type ToWorker =
  | { type: 'start'; seed: number }
  /** A player command. The worker schedules it a few ticks ahead, as lockstep will. */
  | { type: 'command'; command: { type: string; data?: unknown } };

/** Messages from the simulation worker to the main thread. */
export type FromWorker =
  { type: 'snapshot'; snapshot: Snapshot; hash?: number } | { type: 'error'; message: string };
