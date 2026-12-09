import { describe, expect, it } from 'vitest';
import { runHeadless } from './runHeadless';
import { runSettlementScenario } from './scenario';

describe('settlement scenario', () => {
  it('plays the same way twice, and its replay script reaches the same hash', () => {
    const a = runSettlementScenario({ seed: 3, days: 12 });
    const b = runSettlementScenario({ seed: 3, days: 12 });
    expect(a.ticks).toBe(12 * 600);
    expect(b.hash).toBe(a.hash);
    const replay = runHeadless({ seed: 3, script: a.replay });
    expect(replay.ok).toBe(true);
    expect(replay.stats['hash']).toBe(a.hash);
  }, 20_000); // three 12-day games: slow when the whole suite runs at once

  it('starts an outpost and finds no porter deadlocks early on', () => {
    const r = runSettlementScenario({ seed: 1, days: 12 });
    expect(r.samples.length).toBe(12);
    // The outpost depot is ordered; it is a construction site that home supplies.
    // (Trade houses follow once it is built: too late for 12 days at today's balance.)
    expect(r.replay).toContain('logistics/placeDepot');
    expect(r.findings.filter((f) => f.kind === 'deadlock' || f.kind === 'population')).toEqual([]);
  });
});
