import baseMod from '@game/mod-base/mod.json';
import { modListHash, orderMods, Simulation, type AnyModule, type ModManifest } from '@game/sim';
import { timeModule } from '@game/time';
import { worldModule } from '@game/world';

/**
 * The game's modules in tick order. The order is part of the rules, so it is
 * fixed here and never depends on load order. Planned: Time, World, Population,
 * Production, Logistics, then mod event handlers.
 */
export const GAME_MODULES: readonly AnyModule[] = [timeModule, worldModule];

export interface GameSim {
  sim: Simulation;
  mods: ModManifest[];
  /** Checked between players before a multiplayer game starts. */
  modHash: number;
}

/** A new game from a seed. The base game loads as a mod, like any other. */
export function createGameSim(seed: number, extraMods: readonly ModManifest[] = []): GameSim {
  const mods = orderMods([baseMod as ModManifest, ...extraMods]);
  const sim = new Simulation({
    seed,
    modules: GAME_MODULES,
    config: mods.map((mod) => mod.config ?? {}),
  });
  return { sim, mods, modHash: modListHash(mods) };
}
