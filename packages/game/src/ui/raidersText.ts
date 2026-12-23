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
        text: `${band(b.raiders)} gathering`,
        detail: `They are after ${place} and can be there ${when}.`,
        severity: 'danger',
        actionLabel: 'Show the depot they are after',
        action: () => host.show(target),
      },
    ];
  if (b.state === 'returning')
    return b.loot.length === 0
      ? []
      : [
          {
            id,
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
  return n > 0 ? `Raiders' camp, with ${n} stolen goods` : "Raiders' camp";
}
