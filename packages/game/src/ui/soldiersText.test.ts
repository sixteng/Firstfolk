import type { MilitarySnapshot, PostSnapshot } from '@game/military';
import { describe, expect, it } from 'vitest';
import {
  armourNote,
  armourText,
  desertions,
  foodText,
  goOut,
  outsideText,
  postProblem,
  recruitText,
  soldierAlerts,
} from './soldiersText';

const post = (over: Partial<PostSnapshot>): PostSnapshot => ({
  id: 1,
  type: 'watchtower',
  site: 9,
  col: 5,
  row: 6,
  built: true,
  soldiers: 2,
  coming: 0,
  away: 0,
  wounded: 0,
  keptIn: { all: 0, healthy: over.wounded ?? 0, none: over.soldiers ?? 2 },
  stance: 'all',
  wanted: 2,
  holding: true,
  network: 0,
  ...over,
});
const army = (...posts: PostSnapshot[]): MilitarySnapshot => ({
  enabled: true,
  posts,
  soldiers: posts.reduce((n, p) => n + p.soldiers, 0),
  men: [],
  wounds: 3,
  armourWounds: 1,
  strengthHome: 100,
  strengthAway: 80,
  strengthHungry: 50,
  sight: 12,
  walking: new Int32Array(),
  towerRadius: 15,
  towerHold: 2,
  towerMax: 4,
  barracksBeds: 6,
});
const nothing = () => undefined;

describe('soldier warnings', () => {
  it('says nothing while all is well, or without soldiers', () => {
    expect(soldierAlerts(undefined, nothing)).toEqual([]);
    const idle = post({ id: 2, type: 'barracks', soldiers: 0, wanted: 0, holding: false });
    expect(
      soldierAlerts(army(post({}), idle, post({ id: 3, built: false, holding: false })), nothing),
    ).toEqual([]);
  });

  it('warns of hunger, and goes to the garrison with the least time', () => {
    const seen: number[] = [];
    const alerts = soldierAlerts(
      army(post({ id: 1, desertsIn: 3 }), post({ id: 2, soldiers: 3, desertsIn: 1 })),
      (id) => void seen.push(id),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.severity).toBe('danger');
    expect(alerts[0]!.text).toBe('5 soldiers hungry');
    expect(alerts[0]).not.toHaveProperty('detail');
    alerts[0]!.action!();
    expect(seen).toEqual([2]);
  });

  it('says what is wrong at a post, not what comes of it', () => {
    const last = post({ desertsIn: 2 });
    expect(postProblem(last, army(last))!.text).toBe('Hungry');
    const empty = post({ soldiers: 0, holding: false });
    expect(soldierAlerts(army(empty), nothing)).toMatchObject([
      { text: 'A watchtower lacks soldiers', detail: 'It claims no land.' },
    ]);
  });
});

describe('desertions', () => {
  it('are told once each, by the post they left', () => {
    const name = (type: string) => (type === 'barracks' ? 'Barracks' : 'Watchtower');
    const posts = [
      post({ id: 1, deserted: 1 }),
      post({ id: 2, type: 'barracks', deserted: 3 }),
      post({ id: 3 }),
    ];
    expect(desertions(new Map([[2, 1]]), posts, name).map((d) => [d.post.id, d.text])).toEqual([
      [1, 'A soldier has deserted: Watchtower'],
      [2, '2 soldiers have deserted: Barracks'],
    ]);
    expect(
      desertions(
        new Map([
          [1, 1],
          [2, 3],
        ]),
        posts,
        name,
      ),
    ).toEqual([]);
  });
});

describe('soldier panel texts', () => {
  it('counts the days of training, but not how long food lasts', () => {
    const training = post({ type: 'barracks', recruit: { state: 'training', ticksLeft: 700 } });
    expect(recruitText(training, 600)).toBe('In training, 2 days left');
    expect(foodText(post({ food: { units: 1, ticks: 1100 } }))).toBe('1 unit');
    expect(foodText(post({ food: { units: 0, ticks: 0 } }))).toBe('None: hungry');
  });
});

describe('armour', () => {
  it('is counted, and says what it does', () => {
    expect(armourText(post({}))).toBe('None');
    expect(armourText(post({ soldiers: 3, armoured: 2 }))).toBe('2 of 3 wear it');
    expect(armourNote(army())).toBe('A soldier in armour falls after 4 wounds, one without after 3.');
  });
});

describe('who goes out to raiders', () => {
  it('warns that wounded soldiers will go out, unless they are kept in', () => {
    expect(goOut(post({ wounded: 2 }))).toEqual({
      text: '2 wounded, will go out if raiders come',
      warn: true,
    });
    expect(goOut(post({ wounded: 1, stance: 'healthy' })).text).toBe('1 will go out, 1 rest inside');
    expect(goOut(post({ stance: 'none' })).text).toContain('Nobody will go out');
    expect(goOut(post({})).warn).toBe(false);
  });

  it('says so when everyone inside is resting, and not that nobody wants to go', () => {
    const rest = post({ wounded: 1, keptIn: { all: 2, healthy: 2, none: 2 } });
    expect(goOut(rest)).toEqual({ text: 'All 2 inside are resting', warn: false });
    expect(goOut(rest, 'none').text).toBe('Nobody will go out');
  });

  it('counts only the wounded who are not resting', () => {
    const p = post({ soldiers: 4, wounded: 2, keptIn: { all: 1, healthy: 3, none: 4 } });
    expect(goOut(p).text).toBe('2 wounded, will go out if raiders come');
  });

  it('answers for a setting the game does not have yet', () => {
    expect(goOut(post({ wounded: 1 }), 'healthy').text).toBe('1 will go out, 1 rest inside');
  });

  it('counts those outside', () => {
    expect(outsideText(post({}))).toBe('');
    expect(outsideText(post({ away: 2, coming: 1 }))).toBe('2 out, 1 on the way here');
  });
});
