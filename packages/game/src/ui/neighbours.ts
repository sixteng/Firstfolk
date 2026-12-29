import type { DemandSnapshot, RivalBuilding, RivalsNews, RivalsSnapshot } from '@game/rivals';
import type { AlertItem } from './alertList';
import type { MessageTone } from './messageLog';

export interface NeighbourWords {
  goodName(good: string): string;
  buildingName(id: string): string;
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

/** The neighbours in words. What the player isn't told: why they came, what they lack and what they plan. */
export function neighbourNewsText(
  news: RivalsNews,
  words: NeighbourWords,
): { text: string; detail?: string; tone: MessageTone } {
  const { asked } = news;
  const goods = asked && asked.kind === 'goods' ? `${asked.amount} ${words.goodName(asked.good)}` : '';
  switch (news.kind) {
    case 'settled':
      return { text: 'Other people have settled', tone: 'warn' };
    case 'left':
      return { text: 'Your neighbours have left', tone: 'warn' };
    case 'demand':
      return {
        text: 'A messenger from the neighbours',
        ...(asked ? { detail: demandText(asked, words) } : {}),
        tone: 'warn',
      };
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
