import { describe, expect, it } from 'vitest';
import { ENTRIES, GROUPS } from './registry';
import { buildWorld } from './worlds';

/** Every source file under ui/ and shell/, by path from src/. */
const SOURCES = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(['../ui/*.{ts,css}', '../shell/*.{ts,css}'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  ).map(([path, text]) => [path.replace(/^\.\.\//, ''), text]),
);

/** Source files that draw UI: anything building DOM, or a stylesheet. */
function uiFiles(): string[] {
  return Object.keys(SOURCES)
    .filter((path) => !/\.(test|stories)\.ts$/.test(path))
    .filter(
      (path) =>
        path.endsWith('.css') ||
        /document\.createElement|from '\.\/dom'|from '\.\.\/ui\/dom'/.test(SOURCES[path]!),
    )
    .sort();
}

describe('UI gallery stories', () => {
  it('has unique story ids', () => {
    const ids = ENTRIES.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThan(40);
  });

  it('names real files in covers', () => {
    for (const g of GROUPS) {
      expect(g.stories.length, g.title).toBeGreaterThan(0);
      for (const f of g.covers)
        expect(f in SOURCES || f.startsWith('uidebug/'), `${g.title}: ${f}`).toBe(true);
    }
  });

  it('shows every part of the UI: a new panel needs a *.stories.ts file', () => {
    const covered = new Set(GROUPS.flatMap((g) => g.covers));
    const missing = uiFiles().filter((f) => !covered.has(f));
    expect(missing, 'add stories for these (see src/uidebug/stories.ts)').toEqual([]);
  });

  it('plays a settled world with what the stories look for', () => {
    const w = buildWorld('settled');
    const m = w.snapshot().modules as {
      production: { buildings: { type: string; construction?: number }[] };
      logistics: { depots: { hq: boolean; network: number; rules: Record<string, string> }[] };
      population: { houses: { quarters: boolean }[] };
      trade: { houses: unknown[] };
    };
    const depots = m.logistics.depots;
    expect(depots.some((d) => d.hq)).toBe(true);
    expect(depots.some((d) => !d.hq && d.network === 0 && Object.keys(d.rules).length > 0)).toBe(true);
    expect(
      depots.some((d) => d.network !== 0),
      'a far network',
    ).toBe(true);
    expect(m.trade.houses.length).toBeGreaterThan(0);
    expect(m.population.houses.some((h) => !h.quarters)).toBe(true);
    const types = m.production.buildings.map((b) => b.type);
    expect(types).toContain('mill');
    expect(types).toContain('farm');
    expect(
      m.production.buildings.some((b) => b.construction !== undefined),
      'a building site',
    ).toBe(true);
    expect(w.isQuery('building 1')).toBe(true);
    expect(w.isQuery('workers 1 2')).toBe(false);
  }, 20_000);
});
