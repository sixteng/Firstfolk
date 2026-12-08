/**
 * The tool's state: the mods on disk, the one being edited, the merged view,
 * the current selection, and undo history. Views subscribe and redraw.
 */
import { entityKey, mergeMods, parseProduction, serializeProduction, withDependencies } from './format';
import type { MergedData, ModSource } from './format';
import type { EntityKind, ProductionData } from './model';
import { emptyData } from './model';
import { analyse } from './validate';
import type { Analysis } from './validate';

export interface Selection {
  kind: EntityKind;
  id: string;
}

interface RawMod {
  manifest: ModSource['manifest'];
  production: unknown;
}

const HISTORY_LIMIT = 200;

export class Store {
  mods: ModSource[] = [];
  modId = '';
  /** The edited mod's own data. Every edit lands here. */
  own: ProductionData = emptyData();
  merged: MergedData = { data: emptyData(), origin: new Map() };
  analysis: Analysis = { issues: [], goodSteps: new Map(), recipeSteps: new Map(), loops: [] };
  selection: Selection | null = null;
  /** Show only the chain through the selection. */
  focus = false;
  maxChainSteps = 4;
  status = '';
  /** The edited mod's data as last loaded or saved, to tell whether there is anything to save. */
  private savedJson = '';
  private undoStack: ProductionData[] = [];
  private redoStack: ProductionData[] = [];
  private listeners: (() => void)[] = [];

  subscribe(fn: () => void): void {
    this.listeners.push(fn);
  }

  emit(): void {
    for (const fn of this.listeners) fn();
  }

  async load(): Promise<void> {
    const res = await fetch('/api/mods');
    if (!res.ok) throw new Error(`Loading mods failed: ${res.status}`);
    const raw = (await res.json()) as RawMod[];
    this.mods = raw.map((m) => {
      if (m.production === null) return { manifest: m.manifest, production: null, problems: [] };
      const parsed = parseProduction(m.production);
      return { manifest: m.manifest, production: parsed.data, problems: parsed.problems };
    });
    const wanted = localStorage.getItem('chain-tool.mod') ?? 'base';
    this.openMod(
      this.mods.some((m) => m.manifest.id === wanted) ? wanted : (this.mods[0]?.manifest.id ?? ''),
    );
  }

  openMod(id: string): void {
    this.modId = id;
    localStorage.setItem('chain-tool.mod', id);
    const mod = this.mods.find((m) => m.manifest.id === id);
    this.own = structuredClone(mod?.production ?? emptyData());
    this.undoStack = [];
    this.redoStack = [];
    this.savedJson = JSON.stringify(this.own);
    this.selection = null;
    this.maxChainSteps = this.configuredChainCap();
    this.recompute();
  }

  /** config.production.maxChainSteps from the edited mod or the nearest dependency that sets it. */
  private configuredChainCap(): number {
    for (const mod of withDependencies(this.mods, this.modId).reverse()) {
      const production = mod.manifest.config?.['production'] as { maxChainSteps?: unknown } | undefined;
      if (typeof production?.maxChainSteps === 'number') return production.maxChainSteps;
    }
    return 4;
  }

  get dirty(): boolean {
    return JSON.stringify(this.own) !== this.savedJson;
  }

  get currentMod(): ModSource | undefined {
    return this.mods.find((m) => m.manifest.id === this.modId);
  }

  /** Which mod an entity comes from in the merged view. */
  originOf(kind: EntityKind, id: string): string | undefined {
    return this.merged.origin.get(entityKey(kind, id));
  }

  recompute(): void {
    const mods = this.mods.map((m) => (m.manifest.id === this.modId ? { ...m, production: this.own } : m));
    this.merged = mergeMods(withDependencies(mods, this.modId));
    this.analysis = analyse(this.merged.data, { maxChainSteps: this.maxChainSteps });
    if (this.selection && !this.exists(this.selection)) this.selection = null;
    this.emit();
  }

  exists(sel: Selection): boolean {
    const d = this.merged.data;
    const list = sel.kind === 'good' ? d.goods : sel.kind === 'building' ? d.buildings : d.recipes;
    return list.some((e) => e.id === sel.id);
  }

  select(sel: Selection | null): void {
    this.selection = sel;
    this.emit();
  }

  /**
   * Change the edited mod's data. An entity inherited from a dependency is
   * copied into this mod first (`adopt`), so the change becomes an override.
   */
  edit(fn: (own: ProductionData) => void, adopt?: Selection): void {
    this.undoStack.push(structuredClone(this.own));
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    if (adopt) this.adopt(adopt);
    fn(this.own);
    this.recompute();
  }

  private adopt(sel: Selection): void {
    const d = this.merged.data;
    if (sel.kind === 'good' && !this.own.goods.some((g) => g.id === sel.id)) {
      const g = d.goods.find((x) => x.id === sel.id);
      if (g) this.own.goods.push(structuredClone(g));
    } else if (sel.kind === 'building' && !this.own.buildings.some((b) => b.id === sel.id)) {
      const b = d.buildings.find((x) => x.id === sel.id);
      if (b) this.own.buildings.push(structuredClone(b));
    } else if (sel.kind === 'recipe' && !this.own.recipes.some((r) => r.id === sel.id)) {
      const r = d.recipes.find((x) => x.id === sel.id);
      if (r) this.own.recipes.push(structuredClone(r));
    }
  }

  undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.own);
    this.own = prev;
    this.recompute();
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.own);
    this.own = next;
    this.recompute();
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  async save(): Promise<void> {
    const res = await fetch(`/api/mods/${encodeURIComponent(this.modId)}/production`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(serializeProduction(this.own)),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? `Saving failed: ${res.status}`);
    }
    const mod = this.currentMod;
    if (mod) mod.production = structuredClone(this.own);
    this.savedJson = JSON.stringify(this.own);
    this.status = `Saved mods/${this.modId}/production.json`;
    this.emit();
  }
}
