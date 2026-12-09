import type { ProductionData } from '@game/production';
import type { UnlockRule } from '@game/unlocks';

/**
 * The unlock rule each production building's `unlock` field implies. By
 * default ("inputs") a building opens once the player holds every input of
 * one of its recipes; a building whose recipes take nothing gets no
 * condition and is open from the start.
 */
export function unlockRules(data: ProductionData): UnlockRule[] {
  return data.buildings.map((b): UnlockRule => {
    const u = b.unlock;
    if (u === 'start') return { building: b.id };
    if (u !== 'inputs')
      return 'deposit' in u ? { building: b.id, deposit: u.deposit } : { building: b.id, event: u.event };
    const inputs = data.recipes
      .filter((r) => r.building === b.id && r.inputs.length > 0)
      .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
      .map((r) => r.inputs.map((slot) => slot.map((a) => a.good)));
    // A building with a recipe that takes nothing is open from the start.
    const free = data.recipes.some((r) => r.building === b.id && r.inputs.length === 0);
    return free || inputs.length === 0 ? { building: b.id } : { building: b.id, inputs };
  });
}
