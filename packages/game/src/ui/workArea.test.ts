import { describe, expect, it } from 'vitest';
import { areaFits, goneGoodsAlerts, isFull, storesUnsettled, surveyText, type StoreLevel } from './workArea';

const store = (stock: Record<string, number>, storage = 100, incoming = {}): StoreLevel => ({
  stock,
  incoming,
  storage,
});
const rules = {
  depotFullPercent: 95,
  stoppedDays: 1,
  digDays: 8,
  goneGoods: ['planks'],
};
const name = (id: string) => (id === 'planks' ? 'Planks' : id);

describe('store warnings', () => {
  it('counts goods on their way in, and never warns about a store without room of its own', () => {
    expect(isFull(store({ logs: 94 }), 95)).toBe(false);
    expect(isFull(store({ logs: 90 }, 100, { logs: 5 }), 95)).toBe(true);
    expect(isFull(store({}, 0), 95)).toBe(false);
  });

  it('says a good is gone only when no store holds any', () => {
    expect(goneGoodsAlerts([], rules, name)).toEqual([]);
    expect(goneGoodsAlerts([store({}), store({ planks: 1 })], rules, name)).toEqual([]);
    expect(goneGoodsAlerts([store({ logs: 5 })], rules, name)).toEqual([
      { id: 'gone:planks', text: 'No planks left', severity: 'danger' },
    ]);
  });
});

describe('stores around their warning line', () => {
  const settled = (planks: number, logs: number) =>
    storesUnsettled([{ id: 3, ...store({ planks, logs }) }], rules);
  it('counts a good as gone until there are ten again, a store as full until it has clear room', () => {
    expect(settled(9, 0)).toEqual(['gone:planks']);
    expect(settled(9, 81)).toEqual(['gone:planks', 'depot-full:3']);
    expect(settled(10, 60)).toEqual([]);
  });
});

describe('work areas', () => {
  it('says what lies in an area', () => {
    expect(surveyText({ kind: 'plant', workableTiles: 1, left: 1, growing: 6 })).toBe(
      '1 free tile, 6 trees growing',
    );
    expect(surveyText({ kind: 'trees', workableTiles: 3, left: 3 })).toBe('3 grown trees, 0 growing');
  });

  it('keeps the middle within range of the building', () => {
    const m = { id: 1, col: 10, row: 10, resource: 'planting', kind: 'plant', reach: 5, range: 4 };
    expect(areaFits(m, 14, 10)).toBe(true);
    expect(areaFits(m, 15, 10)).toBe(false);
  });
});
