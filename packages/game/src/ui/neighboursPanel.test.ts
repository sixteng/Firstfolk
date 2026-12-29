import type { AbroadNews, PartnerSnapshot } from '@game/trade';
import { describe, expect, it } from 'vitest';
import { gameCatalog } from '../catalog';
import { abroadNewsText, barterLine, loadsText, loadWaitText, pickFrom } from './neighboursPanel';

const { goodName } = gameCatalog();
const partner: PartnerSnapshot = {
  id: 'neighbours',
  sells: ['stone', 'cloth'],
  wants: ['bread', 'tools'],
  rates: [
    { sell: 'stone', pay: 'bread', get: 2, give: 6 },
    { sell: 'cloth', pay: 'tools', get: 5, give: 6 },
  ],
  terms: [{ sell: 'stone', pay: 'bread', get: 2, give: 5, most: 3 }],
  sour: false,
  mostLoads: 20,
  orders: [],
  agreements: [],
};

describe('trade with the neighbours in words', () => {
  it('keeps what the player picked while it stands, and else takes the first there is', () => {
    const none = { house: -1, sell: '', pay: '', loads: 1 };
    expect(pickFrom(partner, [4, 7], none)).toEqual({ house: 4, sell: 'stone', pay: 'bread', loads: 1 });
    const mine = { house: 7, sell: 'stone', pay: 'bread', loads: 9 };
    expect(pickFrom(partner, [4, 7], mine)).toEqual({ ...mine, loads: 3 });
    // Bread buys no cloth here.
    expect(pickFrom(partner, [4], { ...mine, sell: 'cloth' })).toMatchObject({ house: 4, pay: 'tools' });
    expect(pickFrom({ ...partner, sells: [], rates: [], terms: [] }, [], mine)).toEqual(none);
  });

  it('says how many loads, and the console line for them', () => {
    expect([-1, 1, 3].map(loadsText)).toEqual(['until stopped', '1 load', '3 loads']);
    expect(barterLine({ house: 4, sell: 'stone', pay: 'bread' })).toBe('barter 4 stone bread');
  });

  it('says what a load waits for', () => {
    const say = (w: Parameters<typeof loadWaitText>[0]) => loadWaitText(w, 'Bread');
    expect(say({ why: 'keep', short: 4 })).toBe('Waiting for 4 Bread above Keep');
    expect(say({ why: 'carrier' })).toBe('Waiting for a porter or caravan');
    expect(say({ why: 'unwanted' })).toBe('They don’t want this now');
    expect(say({ why: 'unsold' })).toBe('They don’t sell this now');
  });

  it('tells what happened, without a reason of theirs or advice', () => {
    const n: AbroadNews = {
      seq: 1,
      day: 3,
      kind: 'home',
      with: 'neighbours',
      sell: 'stone',
      pay: 'bread',
      got: 2,
      gave: 6,
    };
    const say = (change: Partial<AbroadNews>) => abroadNewsText({ ...n, ...change }, goodName);
    expect(say({})).toEqual({
      text: 'A caravan is back from the neighbours',
      detail: '2 Stone for 6 Bread.',
      quiet: true,
    });
    expect(say({ got: 0, gave: 0 }).detail).toBe('The neighbours gave no Stone for the Bread.');
    expect(say({ kind: 'missed' }).text).toBe('You missed a season of an agreement');
    expect((['broken', 'lacked', 'gone'] as const).map((why) => say({ kind: 'ended', why }).detail)).toEqual([
      'Stone for Bread. You did not keep it.',
      'Stone for Bread. They could not keep it.',
      'Stone for Bread. They are gone.',
    ]);
  });
});
