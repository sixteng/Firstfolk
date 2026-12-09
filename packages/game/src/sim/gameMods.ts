import baseMod from '@game/mod-base/mod.json';
import baseProduction from '@game/mod-base/production.json';
import baseUi from '@game/mod-base/ui.json';
import type { ModManifest } from '@game/sim';

/**
 * A mod as the game loads it: its manifest and, if it has them, its
 * production.json and ui.json (how the player UI groups things; not part of the game's rules).
 */
export type GameMod = ModManifest & { production?: unknown; ui?: unknown; description?: string };

/** The mods every game loads: the base game. */
export function baseGameMods(): GameMod[] {
  return [{ ...(baseMod as ModManifest), production: baseProduction, ui: baseUi }];
}

/**
 * Mods a player may tick on New Game > Rules, by id. A game lists the ones it
 * uses in its setup (and so in its save). Bundled with the game for now: a mod
 * is added here by importing its mod.json. None today: the eras moved into the base game.
 */
export function optionalGameMods(): GameMod[] {
  return [];
}

/** Optional mods that became part of the base game. Older saves and links that name them load without them. */
export const RETIRED_MODS: readonly string[] = ['eras'];

/** The optional mods for these ids, in the order given. Throws for an id the game doesn't have. */
export function optionalModsById(ids: readonly string[]): GameMod[] {
  const all = optionalGameMods();
  return ids
    .filter((id) => !RETIRED_MODS.includes(id))
    .map((id) => {
      const mod = all.find((m) => m.id === id);
      if (!mod) throw new Error(`This game has no mod "${id}"`);
      return mod;
    });
}
