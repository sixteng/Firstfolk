import type { TradeWait } from '@game/trade';
import { describe, expect, it } from 'vitest';
import { buildingWaits, madeText, siteWaitText, waitText } from './waitText';

const name = (n: number) => ['Riverside', 'Hillfoot'][n]!;
const wait: TradeWait = {
  good: 'planks',
  way: 'in',
  why: 'kept',
  short: 9,
  other: 1,
  keep: 40,
  stock: 31,
  promised: 0,
};

describe('why goods wait', () => {
  it('names the Keep that holds a good back, on both sides', () => {
    expect(waitText(wait, name)).toBe('Import short by 9. Blocked in Hillfoot: Keep 40, stock 31');
    expect(waitText({ ...wait, way: 'out' }, name)).toBe(
      'Hillfoot is short by 9. Blocked: Keep 40, stock 31',
    );
    expect(waitText({ ...wait, way: 'out', stock: 45, promised: 5 }, name)).toBe(
      'Hillfoot is short by 9. Blocked: Keep 40, stock 45 (5 promised)',
    );
  });

  it('says when workshops stopped, whatever Keep is', () => {
    expect(madeText(20, 22)).toBe('Make up to 20, stock 22');
    expect(madeText(20, 19)).toBeNull();
  });
});

describe('why a building site waits', () => {
  it('names the good, how many, and the reason', () => {
    const say = (why: Parameters<typeof siteWaitText>[0]['why']) =>
      siteWaitText({ good: 'planks', units: 3, why }, () => 'Planks');
    expect(say('coming')).toBe('3 planks: on the way');
    const busy = { good: 'tools', units: 1, why: 'busy' as const, stock: 5 };
    expect(siteWaitText({ ...busy, ahead: 14 }, () => 'Tools')).toBe(
      '1 tools: 5 in the town, porters busy with 14 older orders',
    );
    expect(siteWaitText({ ...busy, ahead: 0 }, () => 'Tools')).toBe('1 tools: 5 in the town, porters busy');
    expect(say('no-porters')).toBe(
      '3 planks: no porters at the depot here. Lower the porters at another depot to free some',
    );
  });

  it('leaves out goods a stopped building still has some of', () => {
    const waits = ['tools', 'water'].map((good) => ({ good, units: 1, why: 'busy' as const }));
    expect(buildingWaits(waits, { water: 2, tools: 0 }).map((w) => w.good)).toEqual(['tools']);
  });
});
