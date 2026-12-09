export {
  intArg,
  isInt,
  isObj,
  maxArgs,
  placeArgs,
  ROTATIONS,
  rotationArg,
  rotationOf,
  wordArg,
} from './consoleArgs';
export { mergeConfig, type ConfigLayer, type DeepPartial } from './config';
export { Hasher, hashString } from './hash';
export {
  defineModule,
  type AnyModule,
  type ConsoleBinding,
  type ConsoleQuery,
  type EventHandlers,
  type EventType,
  type ModuleContext,
  type ServiceName,
  type SimModule,
} from './module';
export { modListHash, orderMods, type ModManifest } from './mods';
export { Rng } from './rng';
export {
  decodeState,
  encodeState,
  fixedState,
  type EncodedState,
  type SelfSaving,
  type SnapshotClasses,
} from './snapshot';
export {
  Simulation,
  TICKS_PER_SECOND,
  type Command,
  type ConsoleEntry,
  type SimulationOptions,
  type Snapshot,
  type TickProfile,
} from './simulation';

/*
 * These two are declared here, in the package entry, because TypeScript only
 * merges module augmentations into the file that declares the interface.
 */

/**
 * Interfaces that modules provide to each other, by name.
 * Each module adds its own entry by declaration merging:
 *
 *   declare module '@game/sim' { interface Services { time: TimeService } }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface Services {}

/**
 * Simulation events, by type. Extended the same way:
 *
 *   declare module '@game/sim' { interface SimEvents { 'time/dayStarted': { day: number } } }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SimEvents {}
