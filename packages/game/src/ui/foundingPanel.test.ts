import type { PartySnapshot } from '@game/trade';
import { describe, expect, it } from 'vitest';
import { daysText, newPosts, partyShort, partyText, partyWaits } from './foundingPanel';
import { siteWaitText } from './waitText';

const party = (state: PartySnapshot['state'], over: Partial<PartySnapshot> = {}): PartySnapshot => ({
  house: 0,
  col: 40,
  row: 8,
  atCol: 20,
  atRow: 8,
  state,
  settlers: { have: 8, need: 8 },
  goods: { planks: { have: 14, need: 14 } },
  ticksLeft: 600,
  ...over,
});

describe('founding a trading post, in words', () => {
  it('tells times in half days', () => {
    expect([100, 300, 600, 900, 1500].map((t) => daysText(t, 600))).toEqual([
      'under half a day',
      'about half a day',
      'about 1 day',
      'about 1.5 days',
      'about 2.5 days',
    ]);
  });

  it('says what a party waits for', () => {
    const short = { settlers: { have: 2, need: 8 } };
    expect(partyText(party('gathering', short), 600)).toMatch(/free settlers/);
    expect(partyText(party('gathering', { ...short, goods: { planks: { have: 3, need: 14 } } }), 600)).toBe(
      'Gathering goods',
    );
    expect(partyText(party('travelling'), 600)).toBe('On the road: there in about 1 day');
    const founding = {
      type: 'trading-post',
      settlers: 8,
      buildTicks: 600,
      goods: [{ good: 'planks', amount: 14 }],
    };
    expect(partyShort(founding, { planks: 13 }, 7)).toEqual(['planks', 'settlers']);
    expect(partyShort(founding, { planks: 14 }, 8)).toEqual([]);
  });

  it('says why the goods a party waits for are not there, as sites do', () => {
    const p = party('gathering', { goods: { planks: { have: 3, need: 14 }, stone: { have: 0, need: 4 } } });
    const waits = [
      { good: 'planks', units: 2, why: 'coming' as const },
      // Some of these go to another network by caravan.
      { good: 'planks', units: 15, why: 'busy' as const, stock: 30, ahead: 6 },
      { good: 'stone', units: 4, why: 'no-porters' as const },
      { good: 'bread', units: 6, why: 'none' as const },
    ];
    expect(partyWaits(p, waits).map((w) => siteWaitText(w, (g) => g))).toEqual([
      '2 planks: on the way',
      '9 planks: 30 in the town, porters busy with 6 older orders',
      '4 stone: no porters at the depot here',
    ]);
    expect(partyWaits(party('travelling'), waits)).toEqual([]);
  });

  it('notices a post when its party is done, not when the party turned back', () => {
    const post = { col: 40, row: 8 };
    expect(newPosts([party('building')], [], [post])).toEqual([post]);
    expect(newPosts([party('building')], [party('returning')], [])).toEqual([]);
    expect(newPosts([party('building')], [party('building')], [post])).toEqual([]);
  });
});
