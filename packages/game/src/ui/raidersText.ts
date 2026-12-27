import type { RaidersSnapshot, RaidNews } from '@game/raiders';
import type { AlertItem } from './alertList';
import type { MessageTone } from './messageLog';

type Tile = { col: number; row: number };

export interface RaidersTextHost {
  ticksPerDay: number;
  /** The name of the depot on a tile. */
  depot(at: Tile): string;
  goodName(good: string): string;
  buildingName(type: string): string;
  /** Move the view to a tile. */
  show(at: Tile): void;
}

const band = (n: number) => (n === 1 ? '1 raider' : `${n} raiders`);
const inDays = (ticks: number, ticksPerDay: number) => {
  const days = Math.ceil(ticks / ticksPerDay);
  return days <= 1 ? 'within a day' : `in ${days} days`;
};
const units = (goods: readonly { amount: number }[]) => goods.reduce((n, g) => n + g.amount, 0);
const listGoods = (goods: readonly { good: string; amount: number }[], name: (g: string) => string) =>
  goods.map((g) => `${g.amount} ${name(g.good)}`).join(', ');

/** "2 raiders and 1 of your soldiers fell." */
function fallen(news: RaidNews): string {
  const who = [
    ...(news.raiders ? [band(news.raiders)] : []),
    ...(news.soldiers ? [`${news.soldiers} of your soldiers`] : []),
  ];
  return who.length > 0 ? `${who.join(' and ')} fell.` : 'Nobody fell.';
}

/** What became of goods the soldiers won, a sentence each. */
function wonGoods(news: RaidNews, host: RaidersTextHost): string {
  const { goods = [], dropped, lost = [] } = news;
  const list = (g: readonly { good: string; amount: number }[]) => listGoods(g, host.goodName);
  const out: string[] = [];
  if (goods.length > 0) out.push(`Your soldiers carry home ${list(goods)}.`);
  if (dropped)
    out.push(
      dropped.reached
        ? `On the ground for your porters: ${list(dropped.goods)}.`
        : `Out of reach of your depots, gone in ${dropped.days} days: ${list(dropped.goods)}.`,
    );
  if (lost.length > 0) out.push(`Burned with the camp: ${list(lost)}.`);
  return out.map((x) => ` ${x}`).join('');
}

/** Warnings about raiders: that they are coming, and where the band that is about is going. */
export function raidersAlerts(raiders: RaidersSnapshot | undefined, host: RaidersTextHost): AlertItem[] {
  if (!raiders) return [];
  const b = raiders.band;
  if (!b)
    return raiders.warned && !raiders.camp
      ? [
          {
            id: 'raiders-coming',
            text: 'Raiders are coming',
            detail: `They camp near your borders in year ${raiders.startYear} and rob the depots nobody guards.`,
            severity: 'warn',
          },
        ]
      : [];
  const target = { col: b.col, row: b.row };
  const at = { col: b.atCol, row: b.atRow };
  const place = host.depot(target);
  const when = inDays(b.ticksLeft, host.ticksPerDay);
  // A new id is a new line in the message log: once for word of a band, once as it leaves.
  const id = b.state === 'gathering' ? 'raiders-gathering' : 'raiders-out';
  if (b.state === 'gathering')
    return [
      {
        id,
        everyTime: true,
        text: `${band(b.raiders)} gathering`,
        detail: `They are after ${place} and can be there ${when}.`,
        severity: 'danger',
        actionLabel: 'Show the depot they are after',
        action: () => host.show(target),
      },
    ];
  if (b.fighting)
    return [
      {
        id: 'raiders-fight',
        everyTime: true,
        text: `Your soldiers fight ${band(b.raiders)}`,
        detail: 'Send more, or pull them out before they fall.',
        severity: 'danger',
        actionLabel: 'Show the fight',
        action: () => host.show(at),
      },
    ];
  // Beaten: the message log has told it.
  if (b.state === 'fleeing') return [];
  if (b.state === 'returning')
    return b.loot.length === 0
      ? []
      : [
          {
            id,
            everyTime: true,
            text: `Raiders carry off ${units(b.loot)} goods`,
            detail: `${listGoods(b.loot, host.goodName)}, on the way to their camp.`,
            severity: 'warn',
            actionLabel: 'Show the raiders',
            action: () => host.show(at),
          },
        ];
  return [
    {
      id,
      everyTime: true,
      text:
        b.state === 'robbing'
          ? `${band(b.raiders)} robbing ${place}`
          : `${band(b.raiders)} on the way to ${place}`,
      ...(b.state === 'marching' ? { detail: `They are there ${when}.` } : {}),
      severity: 'danger',
      actionLabel: 'Show the raiders',
      action: () => host.show(at),
    },
  ];
}

/** What to write in the message log about something raiders did; null for what an alert already says. */
export function raidNewsText(
  news: RaidNews,
  host: RaidersTextHost,
): { text: string; detail?: string; tone: MessageTone } | null {
  switch (news.kind) {
    case 'warned':
      return null;
    case 'settled':
      return {
        text: 'Raiders have made camp near your borders',
        detail:
          'They rob the depots nobody guards. From Hamlet on, every raid that pays brings a bigger band.',
        tone: 'danger',
      };
    case 'robbed':
      return {
        text: `Raiders robbed ${host.depot(news)}`,
        detail: `They took ${listGoods(news.goods ?? [], host.goodName)}.`,
        tone: 'danger',
      };
    case 'nothing':
      return { text: `Raiders found nothing to take at ${host.depot(news)}`, tone: 'warn' };
    case 'beaten':
      return {
        text: 'Your soldiers beat the raiders',
        detail: `${fallen(news)}${wonGoods(news, host)}`,
        tone: 'good',
      };
    case 'won':
      return {
        text: 'Raiders fought off your soldiers',
        detail: `${fallen(news)} The raiders took their weapons.`,
        tone: 'danger',
      };
    case 'burned':
      return {
        text: 'Your soldiers burned the raiders’ camp',
        detail: `No raiders for a year.${wonGoods(news, host)}`,
        tone: 'good',
      };
    case 'wrecked':
      return {
        text: `Raiders wrecked a building: ${host.buildingName(news.building ?? '')}`,
        tone: 'danger',
      };
  }
}

/** The camp's tip on the minimap. */
export function campText(camp: NonNullable<RaidersSnapshot['camp']>): string {
  const n = units(camp.goods);
  const who = camp.raiders > 0 ? `${band(camp.raiders)} there` : 'nobody there now';
  return `Raiders' camp, ${who}${n > 0 ? `, with ${n} stolen goods` : ''}`;
}
