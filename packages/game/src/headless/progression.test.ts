import { describe, expect, it } from 'vitest';
import { runProgressionScenario } from './progression';

describe('progression scenario', () => {
  it('opens the year-one buildings on a normal seed, and says when', () => {
    // Seed 4: the start has its clay bank, water and wool in easy reach (not every seed does).
    const report = runProgressionScenario({ seed: 4, years: 1 });
    const days = report.unlockDays;
    // The start set, and what the start stock feeds.
    for (const b of [
      'woodcutter',
      'forester',
      'quarry',
      'well',
      'fisher',
      'farm',
      'sheep-farm',
      'woodworker',
      'smokehouse',
    ])
      expect(days[b], b).toBe(0);
    // Wood within days, wool and grain within the first summer, clay from the start kit's clay bank.
    for (const b of ['sawmill', 'charcoal-burner', 'weaver', 'clay-pit'])
      expect(days[b], b).toBeLessThanOrEqual(8);
    for (const b of ['mill', 'pig-farm', 'brewery']) expect(days[b], b).toBeLessThanOrEqual(16);
    // Coal, iron and salt wait for prospecting; the weaponsmith for the military.
    for (const b of ['coal-mine', 'iron-mine', 'salt-works', 'weaponsmith'])
      expect(days[b], b).toBeUndefined();
  }, 60_000);
});
