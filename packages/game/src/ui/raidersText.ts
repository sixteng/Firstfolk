import type { RaidersSnapshot, RaidNews } from '@game/raiders';
import type { AlertItem } from './alertList';
import type { MessageTone } from './messageLog';

type Tile = { col: number; row: number };

export interface RaidersTextHost {
  /** The name of the depot on a tile. */
  depot(at: Tile): string;
  goodName(good: string): string;
  buildingName(type: string): string;
  /** Move the view to a tile. */
  show(at: Tile): void;
}

const band = (n: number) => (n === 1 ? '1 raider' : `${n} raiders`);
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

/** What became of goods the soldiers won, a sentence each; empty when they won none. */
function wonGoods(news: RaidNews, host: RaidersTextHost): string {
  const { goods = [], dropped, lost = [] } = news;
  const list = (g: readonly { good: string; amount: number }[]) => listGoods(g, host.goodName);
  const out: string[] = [];
  if (goods.length > 0) out.push(`Your soldiers carry home ${list(goods)}.`);
  if (dropped)
    out.push(
      dropped.reached
        ? `On the ground for your porters: ${list(dropped.goods)}.`
        : `Out of reach of your depots: ${list(dropped.goods)}.`,
    );
  if (lost.length > 0) out.push(`Burned with the camp: ${list(lost)}.`);
  return out.join(' ');
}

/**
 * Warnings about raiders: that they are coming, and what the band that is out
 * does. How many they are and where they head is on the map, for the player to see.
 */
export function raidersAlerts(raiders: RaidersSnapshot | undefined, host: RaidersTextHost): AlertItem[] {
  if (!raiders) return [];
  const b = raiders.band;
  if (!b)
    return raiders.warned && !raiders.camp
      ? [{ id: 'raiders-coming', text: 'Raiders are coming', severity: 'warn' }]
      : [];
  // Gathering in their camp: nobody in the town has seen it. Beaten: the message log has told it.
  if (b.state === 'gathering' || b.state === 'fleeing') return [];
  const at = { col: b.atCol, row: b.atRow };
  if (b.fighting)
    return [
      {
        id: 'raiders-fight',
        everyTime: true,
        text: 'Your soldiers are fighting',
        severity: 'danger',
        actionLabel: 'Show the fight',
        action: () => host.show(at),
      },
    ];
  const out = { id: 'raiders-out', everyTime: true as const };
  // On the road nobody has seen where they are: the player looks for them.
  if (b.state === 'marching') return [{ ...out, text: 'Raiders have left their camp', severity: 'danger' }];
  const seen = {
    ...out,
    actionLabel: 'Show the raiders',
    action: () => host.show(at),
  };
  if (b.state === 'returning')
    return b.loot.length === 0
      ? []
      : [
          {
            ...seen,
            text: `Raiders carry off ${units(b.loot)} goods`,
            detail: `${listGoods(b.loot, host.goodName)}.`,
            severity: 'warn',
          },
        ];
  return [
    {
      ...seen,
      text: `Raiders are robbing ${host.depot({ col: b.col, row: b.row })}`,
      severity: 'danger',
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
        detail: `${fallen(news)} ${wonGoods(news, host)}`.trim(),
        tone: 'good',
      };
    case 'won': {
      const took = ['weapons', ...(news.worn ?? []).map((g) => host.goodName(g.good).toLowerCase())];
      return {
        text: 'Raiders fought off your soldiers',
        detail: `${fallen(news)} The raiders took their ${took.join(' and ')}.`,
        tone: 'danger',
      };
    }
    case 'burned': {
      const won = wonGoods(news, host);
      return {
        text: 'Your soldiers burned the raiders’ camp',
        ...(won ? { detail: won } : {}),
        tone: 'good',
      };
    }
    case 'wrecked':
      return {
        text: `Raiders wrecked a building: ${host.buildingName(news.building ?? '')}`,
        ...(news.killed
          ? { detail: `${news.killed === 1 ? '1 settler' : `${news.killed} settlers`} died in it.` }
          : {}),
        tone: 'danger',
      };
  }
}

/** Whether the minimap marks the band: not before it robs or fights. */
export const bandSeen = (b: NonNullable<RaidersSnapshot['band']>): boolean =>
  b.fighting || (b.state !== 'gathering' && b.state !== 'marching');

/** The camp's tip on the minimap: who is home, and what they hold, is for the player to find out. */
export const CAMP = 'Raiders’ camp';
