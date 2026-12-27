import type { DefeatReason, OutcomeSnapshot, SupplySnapshot } from '@game/outcome';
import type { FoodInfo, GrowthInfo, ReputationInfo } from '@game/population';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** How bad an alert is: `danger` is days from trouble, `warn` is a heads-up. */
export type AlertSeverity = 'danger' | 'warn';

/** One warning of the HUD's alert list. */
export interface OutcomeAlert {
  /** Stable while the alert lasts, e.g. "supply:food", "hq-empty". */
  id: string;
  text: string;
  /** More on it, a sentence. */
  title?: string;
  severity: AlertSeverity;
}

/** A top-bar chip: what it says, more on it for the tooltip, and how worried to be. */
export interface SupplyChip {
  text: string;
  title: string;
  severity: AlertSeverity | 'ok';
}

/**
 * "Food 16": the stock, red once there is none. How long it lasts isn't told,
 * nor hinted at by a colour (Emuel, 2026-12-27): that is the player's to judge.
 */
export function supplyChip(s: SupplySnapshot): SupplyChip {
  return {
    text: `${s.name} ${s.stock}`,
    title:
      s.id === 'firewood'
        ? `Fuel worth ${s.stock} firewood, in depots and homes, all networks.`
        : `${s.stock} in stock, all networks.`,
    severity: s.stock === 0 ? 'danger' : 'ok',
  };
}

/** The HUD's warnings: supplies that have run out, then an empty HQ. */
export function outcomeAlerts(o: OutcomeSnapshot): OutcomeAlert[] {
  const alerts: OutcomeAlert[] = o.supplies
    .filter((s) => s.alert && s.stock === 0)
    .map((s) => ({ id: `supply:${s.id}`, text: `No ${s.name.toLowerCase()} left`, severity: 'danger' }));
  if (o.hqEmptyDays > 0 && !o.defeat) {
    const left = o.hqEmptyLimit - o.hqEmptyDays;
    alerts.push({
      id: 'hq-empty',
      text: `HQ empty ${plural(o.hqEmptyDays, 'day')}`,
      severity: o.defeatEnabled ? 'danger' : 'warn',
      title: o.defeatEnabled
        ? `Nobody lives around the headquarters. In ${plural(left, 'more day')} the settlement falls.`
        : 'Nobody lives around the headquarters.',
    });
  }
  if (o.stalledDays > 0 && !o.defeat) {
    const left = o.stalledLimit - o.stalledDays;
    alerts.unshift({
      id: 'stalled',
      text: 'Hungry, and nobody works',
      severity: 'danger',
      title:
        o.defeatEnabled && o.stalledLimit > 0
          ? `Nobody has a job and there is no food. In ${plural(left, 'more day')} the settlement falls.`
          : 'Nobody has a job and there is no food.',
    });
  }
  return alerts;
}

const REASON_TEXT: Record<DefeatReason, string> = {
  population: 'Too few settlers were left to carry on.',
  'hq-empty': 'Nobody lived around the headquarters for a whole season.',
  'hq-lost': 'The headquarters was lost.',
  console: 'The settlement was given up.',
  stalled: 'The food was gone and nobody was left at work to make more.',
};

export const defeatReasonText = (reason: DefeatReason): string => REASON_TEXT[reason];

/** A toast for settlers who gave up today, e.g. "3 settlers left: cold homes". */
export function leftText(count: number, cold: number, hungry: number, homes = 0): string {
  const why = [
    cold > 0 ? 'cold homes' : '',
    homes > 0 ? 'homes that fell a level' : '',
    hungry > 0 ? 'no food' : '',
  ]
    .filter(Boolean)
    .join(' and ');
  return `${plural(count, 'settler')} left the settlement: ${why || 'no food'}`;
}

const standing = (r: ReputationInfo): string => (r.percent < 50 ? 'poor' : r.percent < 90 ? 'fair' : 'good');

/** The reputation chip: "Reputation: poor". */
export function reputationChip(r: ReputationInfo): SupplyChip {
  return {
    text: `Reputation: ${standing(r)}`,
    title: '',
    severity: r.percent < 50 ? 'danger' : r.percent < 90 ? 'warn' : 'ok',
  };
}

/**
 * Warnings about food beyond its stock: who has gone hungry for a whole day,
 * and that nobody comes. A workplace that has just opened waits for its first
 * food a while: that is no hunger yet.
 */
export function foodAlerts(f: FoodInfo, g: GrowthInfo | undefined): OutcomeAlert[] {
  const alerts: OutcomeAlert[] = [];
  const hungry = f.longHungryWorkers + f.longUnfed;
  if (hungry > 0) {
    const where = [
      f.longHungryWorkers > 0 ? `${f.longHungryWorkers} at work` : '',
      f.longUnfed > 0 ? `${f.longUnfed} who eat from the depots` : '',
    ].filter(Boolean);
    alerts.push({
      id: 'hungry',
      text: `${plural(hungry, 'settler')} hungry`,
      title: `A day or more without food: ${where.join(', and ')}.`,
      severity: hungry * 4 >= f.eaters ? 'danger' : 'warn',
    });
  }
  if (g?.lowReserve) alerts.push({ id: 'no-newcomers', text: 'No newcomers: food', severity: 'warn' });
  return alerts;
}

/** The settlers chip's lines on growth. */
export function growthLines(g: GrowthInfo | undefined, r?: ReputationInfo): string[] {
  if (!g) return [];
  return [
    '',
    ...(g.lowReserve ? ['No newcomers: food'] : []),
    g.hungry > 0 ? `${plural(g.hungry, 'settler')} hungry` : 'Everyone is fed',
    ...(r ? [`Reputation: ${standing(r)}`] : []),
  ];
}

/** The defeat screen's lines on what ran out, first first. */
export function ranOutLines(o: OutcomeSnapshot, dateOf: (day: number) => string): string[] {
  return (o.defeat?.ranOut ?? []).map((r) => `${r.name} ran out on ${dateOf(r.day)}`);
}
