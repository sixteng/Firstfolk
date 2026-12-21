import type { HistorySnapshot } from '@game/history';
import { Simulation } from '@game/sim';
import { describe, expect, it } from 'vitest';
import { SimConsole } from '../console/simConsole';
import { createGameSim, FOUND_AT_START, gameModules } from './createGameSim';

describe('history', () => {
  it('samples the settlement once a day, and stays out of the hash', () => {
    const { sim } = createGameSim(5, [], [FOUND_AT_START]);
    const c = new SimConsole(sim, { seed: 5 });
    const r = c.exec('daily-stats');
    if (!r.ok) throw new Error(r.text);
    const empty = (r.value as HistorySnapshot).days;
    expect(empty).toEqual([]);
    c.exec('step 10');
    const [hq] = c.exec('depots').value as { col: number; row: number }[];
    placed: for (let dc = 2; dc < 8; dc++)
      for (let dr = -4; dr < 5; dr++) {
        const at = `${hq!.col + dc} ${hq!.row + dr}`;
        if (!(c.exec(`can-place woodcutter ${at}`).value as { ok: boolean }).ok) continue;
        c.exec(`place woodcutter ${at}`);
        break placed;
      }
    c.exec('step 1890'); // a bit over 3 days at 600 ticks a day
    const days = (c.exec('daily-stats').value as HistorySnapshot).days;
    expect(days.map((d) => d.day)).toEqual([0, 1, 2]);
    const last = days[2]!;
    expect(last.settlers).toBeGreaterThan(0);
    expect(last.porters).toBeGreaterThan(0);
    expect(Object.values(last.stock).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(Object.values(last.status).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    // Split by network: the HQ's network holds the stock and the woodcutter's work.
    const home = Object.values(last.networks)[0]!;
    expect(Object.values(home.stock).reduce((a, b) => a + b, 0)).toBe(
      Object.values(last.stock).reduce((a, b) => a + b, 0),
    );
    expect(days.some((d) => Object.values(d.networks).some((n) => Object.keys(n.made).length > 0))).toBe(
      true,
    );
    expect((c.exec('daily-stats 2').value as HistorySnapshot).days.map((d) => d.day)).toEqual([2]);

    // The same game without the history module hashes the same.
    const { mods } = createGameSim(5, [], [FOUND_AT_START]);
    const other = new Simulation({
      seed: 5,
      modules: gameModules(mods).filter((m) => m.id !== 'history'),
      config: [...mods.map((mod) => mod.config ?? {}), FOUND_AT_START],
    });
    const oc = new SimConsole(other, { seed: 5 });
    for (const h of c.history) oc.send(h.type, h.data, h.tick - other.tick);
    for (let i = 0; i < 1900; i++) other.step();
    expect(other.hash()).toBe(sim.hash());
  }, 30_000);
});
