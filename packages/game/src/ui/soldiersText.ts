import type { MilitarySnapshot, PostSnapshot, Stance } from '@game/military';
import type { AlertItem } from './alertList';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export interface PostProblem {
  text: string;
  severity: 'warn' | 'danger';
}

/** What is wrong at a barracks or watchtower, the worst first; null if nothing. */
export function postProblem(p: PostSnapshot, army: MilitarySnapshot): PostProblem | null {
  if (!p.built) return null;
  if (p.desertsIn !== undefined) return { text: 'Hungry', severity: 'danger' };
  if (p.type === 'watchtower' && !p.holding && p.wanted > 0)
    return {
      text: `${p.soldiers} of the ${army.towerHold} soldiers it takes to hold land`,
      severity: 'warn',
    };
  if (p.type === 'watchtower' && !p.holding)
    return { text: 'No soldiers wanted: it claims no land', severity: 'warn' };
  return null;
}

/** Warnings about soldiers: hungry ones, and watchtowers short of them. `show` goes to a post. */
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
      detail: `${short.length === 1 ? 'It claims' : 'They claim'} no land.`,
      severity: 'warn',
      actionLabel: 'Show the watchtower',
      action: () => show(short[0]!.id),
    });
  return out;
}

/** Soldiers who deserted since `before` (by post, as it was then), a line for each post they left. */
export function desertions(
  before: ReadonlyMap<number, number>,
  posts: readonly PostSnapshot[],
  postName: (type: string) => string,
): { post: PostSnapshot; text: string }[] {
  return posts.flatMap((post) => {
    const n = (post.deserted ?? 0) - (before.get(post.id) ?? 0);
    const who = n === 1 ? 'A soldier has' : `${n} soldiers have`;
    return n > 0 ? [{ post, text: `${who} deserted: ${postName(post.type)}` }] : [];
  });
}

/** What a barracks' next recruit is doing or waiting for. */
export function recruitText(p: PostSnapshot, ticksPerDay: number): string {
  const r = p.recruit;
  if (!r) return 'Nobody needed now';
  if (r.state === 'training')
    return `In training, ${plural(Math.ceil(r.ticksLeft / ticksPerDay), 'day')} left`;
  return r.state === 'weapon' ? 'Waits for a weapon' : 'Waits for a free settler';
}

/** A post's larder: "3 units". */
export function foodText(p: PostSnapshot): string {
  const { units, ticks } = p.food!;
  return p.soldiers > 0 && ticks <= 0 ? 'None: hungry' : plural(units, 'unit');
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

/** Who of those in a post wears armour: "2 of 3 wear it". */
export const armourText = (p: PostSnapshot): string =>
  p.armoured ? `${p.armoured} of ${p.soldiers} wear it` : 'None';

/** What armour does. */
export const armourNote = (army: MilitarySnapshot): string =>
  `A soldier in armour falls after ${army.wounds + army.armourWounds} wounds, one without after ${army.wounds}.`;

export const postNote = (p: PostSnapshot, army: MilitarySnapshot): string =>
  p.type === 'watchtower'
    ? `It takes ${army.towerHold} soldiers to hold the land.`
    : 'Each soldier takes one weapon and one free settler. Watchtowers get their soldiers from here.';
