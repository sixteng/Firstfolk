import type { MilitarySnapshot, PostSnapshot, Stance } from '@game/military';
import type { AlertItem } from './alertList';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const dawns = (n: number) => (n <= 1 ? 'at the next dawn' : `in ${n} days`);

export interface PostProblem {
  text: string;
  severity: 'warn' | 'danger';
}

/** What is wrong at a barracks or watchtower, the worst first; null if nothing. */
export function postProblem(p: PostSnapshot, army: MilitarySnapshot): PostProblem | null {
  if (!p.built) return null;
  if (p.desertsIn !== undefined) {
    const landToo = p.holding && p.soldiers - 1 < army.towerHold;
    return {
      text: `Hungry: a soldier deserts ${dawns(p.desertsIn)}${landToo ? ', and the land is lost with them' : ''}`,
      severity: 'danger',
    };
  }
  if (p.type === 'watchtower' && !p.holding && p.wanted > 0)
    return {
      text: `${p.soldiers} of the ${army.towerHold} soldiers it takes to hold land`,
      severity: 'warn',
    };
  if (p.type === 'watchtower' && !p.holding)
    return { text: 'No soldiers wanted: it claims no land', severity: 'warn' };
  return null;
}

/** Why a watchtower gets no soldiers, in words. */
function whyEmpty(p: PostSnapshot, army: MilitarySnapshot): string {
  if (p.away > 0) return 'Its soldiers are out on your orders.';
  if (p.coming > 0) return 'Soldiers are on the way.';
  const all = army.posts.filter((x) => x.type === 'barracks');
  if (all.length === 0) return 'Soldiers come from a barracks, and you have none.';
  const barracks = all.filter((x) => x.built);
  if (barracks.length === 0) return 'The barracks is not finished: see what its site waits for.';
  const states = barracks.map((b) => b.recruit?.state);
  if (states.includes('training')) return 'A barracks is training one.';
  if (states.includes('settler'))
    return 'The barracks waits for a free settler: take workers off another building.';
  if (states.includes('weapon')) return 'The barracks waits for weapons. A weaponsmith makes them from iron.';
  return 'No barracks can train one now: look at your barracks.';
}

/** Warnings about soldiers: hungry ones before they desert, and watchtowers short of them. `show` goes to a post. */
export function soldierAlerts(army: MilitarySnapshot | undefined, show: (post: number) => void): AlertItem[] {
  if (!army) return [];
  const out: AlertItem[] = [];
  const hungry = army.posts
    .filter((p) => p.built && p.desertsIn !== undefined)
    .sort((a, b) => a.desertsIn! - b.desertsIn!);
  if (hungry.length > 0) {
    const first = hungry[0]!;
    out.push({
      id: 'soldiers-hungry',
      text: `${plural(
        hungry.reduce((n, p) => n + p.soldiers, 0),
        'soldier',
      )} hungry`,
      detail: `${postProblem(first, army)!.text}. ${
        first.foodInTown
          ? 'The town has food, but porters aren’t getting it there.'
          : 'Bring food to a depot near them.'
      }`,
      severity: 'danger',
      actionLabel: 'Show the hungry soldiers',
      action: () => show(first.id),
    });
  }
  const short = army.posts.filter(
    (p) => p.built && p.type === 'watchtower' && !p.holding && p.wanted > 0 && p.desertsIn === undefined,
  );
  if (short.length > 0)
    out.push({
      id: 'watchtower-short',
      text: short.length === 1 ? 'A watchtower lacks soldiers' : `${short.length} watchtowers lack soldiers`,
      detail: `It claims no land with fewer than ${army.towerHold}. ${whyEmpty(short[0]!, army)}`,
      severity: 'warn',
      actionLabel: 'Show the watchtower',
      action: () => show(short[0]!.id),
    });
  return out;
}

/** What a barracks' next recruit is doing or waiting for. */
export function recruitText(p: PostSnapshot, ticksPerDay: number): string {
  const r = p.recruit;
  if (!r) return 'Nobody needed now';
  if (r.state === 'training')
    return `In training, ${plural(Math.ceil(r.ticksLeft / ticksPerDay), 'day')} left`;
  return r.state === 'weapon' ? 'Waits for a weapon' : 'Waits for a free settler';
}

/** A post's larder: "3 units, lasts 12 days". */
export function foodText(p: PostSnapshot, ticksPerDay: number): string {
  const { units, ticks } = p.food!;
  if (p.soldiers === 0) return `${plural(units, 'unit')}, for when soldiers come`;
  return ticks <= 0
    ? 'None: hungry'
    : `${plural(units, 'unit')}, lasts ${plural(Math.floor(ticks / ticksPerDay), 'day')}`;
}

/** A post's soldiers who are not in it: "2 out, 1 on the way here". Empty when there are none. */
export const outsideText = (p: PostSnapshot): string =>
  [...(p.away > 0 ? [`${p.away} out`] : []), ...(p.coming > 0 ? [`${p.coming} on the way here`] : [])].join(
    ', ',
  );

/** The choices for who goes out when raiders come near, in the player's words. */
export const STANCE_NAMES: readonly (readonly [Stance, string])[] = [
  ['all', 'Everyone goes out'],
  ['healthy', 'Wounded rest until healed'],
  ['none', 'Everyone stays in'],
];

/** What the soldiers in a post will do if raiders come near, under a setting. `warn`: wounded ones go out to fight. */
export function goOut(p: PostSnapshot, stance: Stance = p.stance): { text: string; warn: boolean } {
  if (p.soldiers === 0) return { text: 'Nobody is in now', warn: false };
  const kept = p.keptIn[stance];
  const woundedOut = stance === 'all' ? p.keptIn.healthy - kept : 0;
  if (woundedOut > 0) return { text: `${woundedOut} wounded, will go out if raiders come`, warn: true };
  if (kept === 0) return { text: `${p.soldiers} will go out`, warn: false };
  if (kept < p.soldiers)
    return { text: `${p.soldiers - kept} will go out, ${kept} rest inside`, warn: false };
  if (stance === 'none') return { text: 'Nobody will go out', warn: false };
  return {
    text: kept === 1 ? 'The one inside is resting' : `All ${kept} inside are resting`,
    warn: false,
  };
}

export const postNote = (p: PostSnapshot, army: MilitarySnapshot): string =>
  p.type === 'watchtower'
    ? `It takes ${army.towerHold} soldiers to hold the land. With fewer, buildings that stand only on this tower’s land stop, and fall to ruin after a few days.`
    : 'Each soldier takes one weapon and one free settler, who no longer works for the town. Watchtowers that lack soldiers get them from here.';
