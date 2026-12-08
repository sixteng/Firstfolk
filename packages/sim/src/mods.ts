import type { ConfigLayer } from './config';
import { Hasher } from './hash';

/**
 * A data mod. The base game is one of these too: everything it adds loads
 * through the same path a modder uses.
 */
export interface ModManifest {
  id: string;
  version: string;
  title?: string;
  /** Ids of mods that must load before this one. */
  dependencies?: readonly string[];
  /** Config overrides, keyed by module id. */
  config?: ConfigLayer;
}

/**
 * Order mods so every mod loads after its dependencies.
 * Ties are broken by id, so the order never depends on how mods were found.
 */
export function orderMods(mods: readonly ModManifest[]): ModManifest[] {
  const byId = new Map<string, ModManifest>();
  for (const mod of mods) {
    if (byId.has(mod.id)) throw new Error(`Mod "${mod.id}" is listed twice`);
    byId.set(mod.id, mod);
  }
  for (const mod of mods) {
    for (const dep of mod.dependencies ?? []) {
      if (!byId.has(dep)) throw new Error(`Mod "${mod.id}" needs missing mod "${dep}"`);
    }
  }

  const ordered: ModManifest[] = [];
  const done = new Set<string>();
  const remaining = [...byId.keys()].sort();
  while (remaining.length > 0) {
    const next = remaining.findIndex((id) => (byId.get(id)!.dependencies ?? []).every((d) => done.has(d)));
    if (next < 0) throw new Error(`Mod dependency cycle among: ${remaining.join(', ')}`);
    const [id] = remaining.splice(next, 1);
    done.add(id!);
    ordered.push(byId.get(id!)!);
  }
  return ordered;
}

/** Hash of the mod list and versions. In multiplayer every player must match. */
export function modListHash(mods: readonly ModManifest[]): number {
  const h = new Hasher();
  for (const mod of mods) h.string(mod.id).string(mod.version);
  return h.digest();
}
