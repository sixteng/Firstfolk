import baseMod from '@game/mod-base/mod.json';
import baseProduction from '@game/mod-base/production.json';
import baseUi from '@game/mod-base/ui.json';
import type { ModManifest } from '@game/sim';

/**
 * A mod as the game loads it: its manifest and, if it has them, its
 * production.json and ui.json (how the player UI groups things; not part of the game's rules).
 */
export type GameMod = ModManifest & { production?: unknown; ui?: unknown };

/** The mods every game loads: the base game. */
export function baseGameMods(): GameMod[] {
  return [{ ...(baseMod as ModManifest), production: baseProduction, ui: baseUi }];
}
