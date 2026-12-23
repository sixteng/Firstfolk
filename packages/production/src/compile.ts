import type { InputSlot, ProductionData } from './data';

/** An input alternative, with the good resolved to the building's local buffer index. */
export interface LocalAmount {
  good: string;
  local: number;
  amount: number;
  /** Used only while this good is at its Max (or the recipe making it is off). */
  onlyAtMax?: string;
}

export interface CompiledRecipe {
  id: string;
  workTicks: number;
  slots: LocalAmount[][];
  /** Outputs then byproducts, with indices into the building's doorstep. */
  outputs: LocalAmount[];
  byproducts: LocalAmount[];
  resource: string;
  season: string;
}

export interface CompiledBuilding {
  id: string;
  maxWorkers: number;
  /** Limited by a resource area: fewer extension slots. */
  extraction: boolean;
  /** Some recipe takes inputs (better gear saves on them). */
  hasInputs: boolean;
  rations: boolean;
  /** Its workers are builders kept ready for the network's sites. */
  builders: boolean;
  recipes: CompiledRecipe[];
  /** Goods this building may hold in its input buffer, sorted. */
  bufferGoods: string[];
  /** Goods this building may put on its doorstep, sorted. */
  doorstepGoods: string[];
  /** Meal slots per ration tier (tiers in rank order). Empty if the building takes no rations. */
  meals: LocalAmount[][][];
  /** Buffer indices of the tool goods, best first (the tool good, then fallbacks). Empty when tools are not used. */
  toolLocals: number[];
  /** Construction: goods to deliver and builder-ticks of work (0 = the config's defaults). */
  cost: { good: string; amount: number }[];
  buildTicks: number;
  /** Goods the doorstep holds, before extensions. Absent: the config's default. */
  doorstep?: number;
}

export interface CompiledData {
  /** Building types sorted by id; a building's type is its index here. */
  buildings: CompiledBuilding[];
  buildingIndex: Map<string, number>;
  /** Ration tiers sorted by rank, lowest first. */
  tierIds: string[];
  tierBonus: number[];
  /** Days before a unit spoils, by good. Missing = never. */
  spoilDays: Map<string, number>;
}

/**
 * Turn validated data into lookup tables the module ticks over. `toolGoods`:
 * the goods a worker can work with, best first; empty when no tools are needed.
 * `everyoneEats`: every building takes rations, whatever its data says.
 */
export function compileProduction(
  data: ProductionData,
  toolGoods: readonly string[],
  everyoneEats = false,
): CompiledData {
  const tiers = [...data.rationTiers].sort((a, b) => a.rank - b.rank);
  const spoilDays = new Map<string, number>();
  for (const g of data.goods) if (g.spoilDays > 0) spoilDays.set(g.id, g.spoilDays);

  const buildings: CompiledBuilding[] = data.buildings.map((b) => {
    const recipes = data.recipes.filter((r) => r.building === b.id);
    const rations = b.rations || everyoneEats;
    const inGoods = new Set<string>();
    const outGoods = new Set<string>();
    const addSlots = (slots: InputSlot[]) => {
      for (const slot of slots) for (const a of slot) inGoods.add(a.good);
    };
    for (const r of recipes) {
      addSlots(r.inputs);
      for (const a of [...r.outputs, ...r.byproducts]) outGoods.add(a.good);
    }
    if (rations) for (const t of tiers) addSlots(t.meal);
    const tools = b.noTools ? [] : toolGoods;
    for (const tool of tools) inGoods.add(tool);

    const bufferGoods = [...inGoods].sort();
    const doorstepGoods = [...outGoods].sort();
    const inLocal = (slots: InputSlot[]) =>
      slots.map((slot) =>
        slot.map((a) => ({
          good: a.good,
          amount: a.amount,
          local: bufferGoods.indexOf(a.good),
          ...(a.onlyAtMax ? { onlyAtMax: a.onlyAtMax } : {}),
        })),
      );
    const outLocal = (list: { good: string; amount: number }[]) =>
      list.map((a) => ({ good: a.good, amount: a.amount, local: doorstepGoods.indexOf(a.good) }));

    return {
      id: b.id,
      maxWorkers: b.maxWorkers,
      ...(b.doorstep > 0 ? { doorstep: b.doorstep } : {}),
      extraction: b.extraction,
      hasInputs: recipes.some((r) => r.inputs.length > 0),
      rations,
      builders: b.builders,
      recipes: recipes.map((r) => ({
        id: r.id,
        workTicks: r.workTicks,
        slots: inLocal(r.inputs),
        outputs: outLocal(r.outputs),
        byproducts: outLocal(r.byproducts),
        resource: r.resource,
        season: r.season,
      })),
      bufferGoods,
      doorstepGoods,
      meals: rations ? tiers.map((t) => inLocal(t.meal)) : [],
      toolLocals: tools.map((tool) => bufferGoods.indexOf(tool)),
      cost: b.cost.map((a) => ({ good: a.good, amount: a.amount })),
      buildTicks: b.buildTicks,
    };
  });

  return {
    buildings,
    buildingIndex: new Map(buildings.map((b, i) => [b.id, i])),
    tierIds: tiers.map((t) => t.id),
    tierBonus: tiers.map((t) => t.speedBonus),
    spoilDays,
  };
}
