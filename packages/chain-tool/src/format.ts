/**
 * Mods as the tool sees them. Reading, writing and merging production data is
 * @game/production's job (it owns the format); this adds the per-entity origin
 * tracking the tool needs to show where an entry comes from.
 */
import { mergeProduction } from '@game/production';
import type { ModManifest } from '@game/sim';
import type { EntityKind, ProductionData } from './model';

export { parseProduction, serializeProduction } from '@game/production';

/** A mod: its manifest and its own production data, if it has a file. */
export interface ModSource {
  manifest: ModManifest;
  production: ProductionData | null;
  problems: string[];
}

export interface MergedData {
  data: ProductionData;
  /** Which mod each entity came from, keyed by `${kind}:${id}`. */
  origin: Map<string, string>;
}

export const entityKey = (kind: EntityKind, id: string) => `${kind}:${id}`;

/** Merge mods in load order: later entries replace earlier ones with the same id. */
export function mergeMods(ordered: readonly ModSource[]): MergedData {
  const withData = ordered.filter(
    (m): m is ModSource & { production: ProductionData } => m.production !== null,
  );
  const origin = new Map<string, string>();
  for (const mod of withData) {
    const id = mod.manifest.id;
    for (const g of mod.production.goods) origin.set(entityKey('good', g.id), id);
    for (const b of mod.production.buildings) origin.set(entityKey('building', b.id), id);
    for (const r of mod.production.recipes) origin.set(entityKey('recipe', r.id), id);
  }
  return { data: mergeProduction(withData.map((m) => m.production)), origin };
}

/** A mod plus everything it depends on, in load order. */
export function withDependencies(all: readonly ModSource[], modId: string): ModSource[] {
  const byModId = new Map(all.map((m) => [m.manifest.id, m]));
  const out: ModSource[] = [];
  const seen = new Set<string>();
  const visit = (id: string, path: string[]) => {
    if (seen.has(id) || path.includes(id)) return;
    const mod = byModId.get(id);
    if (!mod) return;
    for (const dep of [...(mod.manifest.dependencies ?? [])].sort()) visit(dep, [...path, id]);
    seen.add(id);
    out.push(mod);
  };
  visit(modId, []);
  return out;
}
