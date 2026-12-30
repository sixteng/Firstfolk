import type { DemandSnapshot, RivalBuilding, RivalsNews, RivalsSnapshot, WarNews } from '@game/rivals';
import type { AlertItem } from './alertList';
import type { MessageTone } from './messageLog';

export interface NeighbourWords {
  goodName(good: string): string;
  buildingName(id: string): string;
}

/** "2 of their soldiers and 1 of yours fell." */
function fallen({ place, dead, killed }: WarNews): string {
  if (dead === 0 && killed === 0) return 'Nobody fell.';
  if (dead === 0) return `${killed} of your soldiers fell.`;
  // At their home not only soldiers fight.
  const who = place === 'hq' ? 'theirs' : 'their soldiers';
  return `${dead} of ${who}${killed > 0 ? ` and ${killed} of yours` : ''} fell.`;
}

/** What came of a war for one place. Who won and who fell, not why they came or whether they will again. */
function warText(
  kind: RivalsNews['kind'],
  war: WarNews,
  words: NeighbourWords,
): { text: string; detail: string; tone: MessageTone } | null {
  const place = words.buildingName(war.place).toLowerCase();
  const goods = (war.goods ?? []).map((g) => `${g.amount} ${words.goodName(g.good)}`).join(', ');
  const took = goods ? ` They took ${goods}.` : '';
  switch (kind) {
    case 'lost':
      return {
        text: `The neighbours have taken your ${place}`,
        detail: `${fallen(war)}${took}`,
        tone: 'danger',
      };
    case 'robbed':
      return { text: `The neighbours robbed your ${place}`, detail: `${fallen(war)}${took}`, tone: 'danger' };
    case 'held':
      return {
        text: 'Your soldiers beat the neighbours’ soldiers',
        detail: `${fallen(war)}${goods ? ` Your soldiers carry home ${goods}.` : ''}`,
        tone: 'good',
      };
    case 'left-off':
      return { text: 'The neighbours’ soldiers have turned back', detail: fallen(war), tone: 'warn' };
    case 'won':
      return {
        text:
          war.place === 'hq'
            ? 'Your soldiers have taken the neighbours’ home'
            : 'Your soldiers have taken a tower of the neighbours',
        detail: `${fallen(war)}${goods ? ` Your soldiers have ${goods}.` : ''}`,
        tone: 'good',
      };
    case 'stood':
      return {
        text: `The neighbours still hold their ${war.place === 'hq' ? 'home' : 'tower'}`,
        detail: fallen(war),
        tone: 'warn',
      };
    default:
      return null;
  }
}

/** Their soldiers where someone can see them, as the raiders: what they do now, not how many or why. */
export function armyAlerts(
  rivals: RivalsSnapshot | undefined,
  words: NeighbourWords,
  show: (at: { col: number; row: number }) => void,
): AlertItem[] {
  const { armies = [], buildings = [] } = rivals?.town ?? {};
  const held = buildings.find((b) => b.fighting);
  const fight = armies.find((a) => a.fighting) ?? held;
  if (fight)
    return [
      {
        id: 'neighbours-fight',
        everyTime: true,
        text:
          held?.type === 'hq'
            ? 'Your soldiers fight at the neighbours’ home'
            : 'Your soldiers fight the neighbours’ soldiers',
        severity: 'danger',
        actionLabel: 'Show the fight',
        action: () => show(fight),
      },
    ];
  const seen = armies.filter((a) => a.inSight && !a.home);
  const army = seen.find((a) => a.at) ?? seen[0];
  if (!army) return [];
  const place = army.at && words.buildingName(army.at.place).toLowerCase();
  return [
    {
      id: 'neighbours-army',
      everyTime: true,
      text: place
        ? `The neighbours’ soldiers are at your ${place}`
        : 'Soldiers of the neighbours are in sight',
      severity: 'danger',
      actionLabel: 'Show the soldiers',
      action: () => show(army),
    },
  ];
}

/** What they ask for, as a sentence. */
export function demandText(
  d: Pick<DemandSnapshot, 'kind' | 'good' | 'amount'> & { buildings?: readonly string[] },
  words: NeighbourWords,
): string {
  if (d.kind === 'goods') return `They ask for ${d.amount} ${words.goodName(d.good)}.`;
  const who = (d.buildings ?? []).map((b) => words.buildingName(b).toLowerCase()).join(' or ');
  return who
    ? `They ask that no ${who} of yours works their land.`
    : `They ask you to take no more ${words.goodName(d.good)} from their land.`;
}

/** The neighbours in words; the alert tells of a demand (`demandAlerts`). What the player isn't told: why they came, what they lack and what they plan. */
export function neighbourNewsText(
  news: RivalsNews,
  words: NeighbourWords,
): { text: string; detail?: string; tone: MessageTone } {
  const { asked } = news;
  const goods = asked && asked.kind === 'goods' ? `${asked.amount} ${words.goodName(asked.good)}` : '';
  const war = news.war && warText(news.kind, news.war, words);
  if (war) return war;
  switch (news.kind) {
    default:
      return { text: 'News of the neighbours', tone: 'warn' };
    case 'settled':
      return { text: 'Other people have settled', tone: 'warn' };
    case 'left':
      return { text: 'Your neighbours have left', tone: 'warn' };
    case 'met':
      return goods
        ? { text: 'You paid the neighbours', detail: `${goods}.`, tone: 'good' }
        : { text: 'You no longer work the neighbours’ land', tone: 'good' };
    case 'refused':
      return {
        text: news.again ? 'You refused the neighbours' : 'The neighbours no longer trade with you',
        detail: goods
          ? `You did not give them ${goods}.`
          : news.broken
            ? 'A building of yours works their land again.'
            : 'You did not stop working their land.',
        tone: 'warn',
      };
    case 'trading':
      return { text: 'The neighbours trade with you again', tone: 'good' };
  }
}

/** The answers to a demand, for the alert and the panel. */
export function demandButtons(
  d: DemandSnapshot,
  words: NeighbourWords,
  send: (line: string) => void,
): NonNullable<AlertItem['buttons']> {
  const refuse = {
    label: 'Refuse',
    title: 'You give them nothing',
    act: () => send('answer-neighbours refuse'),
  };
  if (d.kind !== 'goods') return [refuse];
  const good = words.goodName(d.good);
  return [
    {
      label: 'Pay',
      title: `${d.amount} ${good} from the headquarters, which has ${d.have}`,
      off: d.have < d.amount,
      act: () => send('answer-neighbours pay'),
    },
    refuse,
  ];
}

const days = (n: number) => (n === 1 ? '1 day left' : `${n} days left`);

/** The demand that waits for an answer. */
export function demandAlerts(
  rivals: RivalsSnapshot | undefined,
  words: NeighbourWords,
  send: (line: string) => void,
  show: () => void,
): AlertItem[] {
  const d = rivals?.town?.demand;
  if (!d) return [];
  return [
    {
      id: 'neighbours-demand',
      everyTime: true,
      text: 'A messenger from the neighbours',
      detail: `${demandText(d, words)} ${days(d.daysLeft)}.`,
      severity: 'warn',
      actionLabel: 'Show the neighbours',
      action: show,
      buttons: demandButtons(d, words, send),
    },
  ];
}

/** The neighbours' building on a tile. */
export const neighbourAt = (
  rivals: RivalsSnapshot | undefined,
  at: { col: number; row: number },
): RivalBuilding | undefined => rivals?.town?.buildings.find((b) => b.col === at.col && b.row === at.row);

/** What a building of theirs is called. */
export function neighbourName(b: RivalBuilding, buildingName: (id: string) => string): string {
  if (b.type === 'hq') return "The neighbours' home";
  const name = `The neighbours' ${buildingName(b.type).toLowerCase()}`;
  return b.built < 100 ? `${name}, being built` : name;
}
