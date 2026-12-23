import { describe, expect, it } from 'vitest';
import { areaFits, isFull, lowGoodsAlerts, surveyText, type StoreLevel } from './workArea';

const store = (stock: Record<string, number>, storage = 100, incoming = {}): StoreLevel => ({
  stock,
  incoming,
  storage,
});
const rules = {
  depotFullPercent: 95,
  stoppedDays: 1,
  digDays: 8,
  lowGoods: [{ good: 'planks', below: 10, why: 'Sites need them.' }],
};
const name = (id: string) => (id === 'planks' ? 'Planks' : id);

describe('store warnings', () => {
  it('counts goods on their way in, and never warns about a store without room of its own', () => {
    expect(isFull(store({ logs: 94 }), 95)).toBe(false);
    expect(isFull(store({ logs: 90 }, 100, { logs: 5 }), 95)).toBe(true);
    expect(isFull(store({}, 0), 95)).toBe(false);
  });

  it('adds up every store before it calls a good low', () => {
    expect(lowGoodsAlerts([], rules, name)).toEqual([]);
    expect(lowGoodsAlerts([store({ planks: 6 }), store({ planks: 4 })], rules, name)).toEqual([]);
    expect(lowGoodsAlerts([store({ planks: 6 }), store({})], rules, name)[0]).toMatchObject({
      text: 'Planks low: 6 left',
      severity: 'warn',
    });
    expect(lowGoodsAlerts([store({ logs: 5 })], rules, name)[0]).toMatchObject({
      text: 'Planks: none left',
      severity: 'danger',
    });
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
