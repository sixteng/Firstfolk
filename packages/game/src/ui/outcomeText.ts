import type { DefeatReason, OutcomeSnapshot, SupplySnapshot } from '@game/outcome';
import type { FoodInfo, GrowthInfo, ReputationInfo } from '@game/population';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A HUD warning for a supply running low, e.g. "Food: 3 days left". */
export function supplyAlertText(s: SupplySnapshot): string {
  const days = s.daysLeft ?? 0;
  if (days === 0) return `${s.name}: none left`;
  return s.id === 'firewood'
    ? `${s.name}: ${plural(days, 'winter day')}`
    : `${s.name}: ${plural(days, 'day')} left`;
}

/** How bad an alert is: `danger` is days from trouble, `warn` is a heads-up. */
export type AlertSeverity = 'danger' | 'warn';

/** One warning of the HUD's alert list. */
export interface OutcomeAlert {
  /** Stable while the alert lasts, e.g. "supply:food", "hq-empty". */
  id: string;
  text: string;
  /** The why, a sentence. */
  title: string;
  severity: AlertSeverity;
  /** For supplies: which. */
  supply?: string;
}

/** A supply alert this many days (or fewer) from running out is `danger`. */
export const DANGER_DAYS = 2;

/** A top-bar chip for a supply: stock, how long it lasts, and how worried to be. */
export interface SupplyChip {
  text: string;
  /** The why, for the tooltip. */
  title: string;
  severity: AlertSeverity | 'ok';
}

/**
 * "Food 16 · 7 days", "Fuel 21 · 8 winter days", "Tools 0 · none left · 5 stopped".
 * `stopped`: buildings stopped for want of this supply (tools), shown and counted as danger.
 */
export function supplyChip(s: SupplySnapshot, stopped = 0): SupplyChip {
  const days = s.daysLeft;
  const fuel = s.id === 'firewood';
  const parts = [`${s.name} ${s.stock}`];
  if (days === 0) parts.push('none left');
  else if (days !== null) parts.push(plural(days, 'day'));
  if (stopped > 0) parts.push(`${stopped} stopped`);
  const lasts =
    days === null
      ? fuel
        ? 'No home burns fuel yet.'
        : 'The stock has not fallen over the last few days.'
      : days === 0
        ? 'None left.'
        : s.feedsEveryone
          ? `It feeds everyone for ${plural(days, 'day')}.`
          : fuel
            ? `It heats today's homes for ${plural(days, 'winter day')}.`
            : `At the last few days' rate it lasts ${plural(days, 'day')}.`;
  const title = [
    fuel
      ? `Fuel worth ${s.stock} firewood, in depots and homes, all networks.`
      : `${s.stock} in stock, all networks.`,
    lasts,
    stopped > 0 ? `${plural(stopped, 'building')} stopped for want of ${s.name.toLowerCase()}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const severity: SupplyChip['severity'] =
    stopped > 0 || (s.alert && (days ?? 0) <= DANGER_DAYS) ? 'danger' : s.alert ? 'warn' : 'ok';
  return { text: parts.join(' · '), title, severity };
}

/** The HUD's warnings, most urgent first: supplies running out, then an empty HQ. */
export function outcomeAlerts(o: OutcomeSnapshot): OutcomeAlert[] {
  const alerts: OutcomeAlert[] = o.supplies
    .filter((s) => s.alert)
    .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0))
    .map((s) => ({
      id: `supply:${s.id}`,
      supply: s.id,
      text: supplyAlertText(s),
      severity: (s.daysLeft ?? 0) <= DANGER_DAYS ? 'danger' : 'warn',
      title:
        s.id === 'firewood'
          ? `Fuel worth ${s.stock} firewood heats today's homes for ${plural(s.daysLeft ?? 0, 'winter day')}. Cold homes drive settlers away.`
          : s.feedsEveryone
            ? `${s.stock} in stock feeds everyone for ${plural(s.daysLeft ?? 0, 'day')}. Hungry people work slower, then leave.`
            : `${s.stock} in stock. At the last few days' rate it lasts ${plural(s.daysLeft ?? 0, 'day')}.`,
    }));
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

/** The reputation chip: how many newcomers still come, and why it fell. */
export function reputationChip(r: ReputationInfo): SupplyChip {
  const why = [
    r.hungry > 0 ? `${r.hungry} over hunger` : '',
    r.cold > 0 ? `${r.cold} over cold homes` : '',
    r.homes ? `${r.homes} when homes fell a level` : '',
  ].filter(Boolean);
  const title =
    why.length === 0
      ? 'Reputation: nobody has left in need lately, so newcomers come at the full rate.'
      : `Reputation: people hear of those who left, ${why.join(' and ')}. Only ${r.percent}% of newcomers still come. ` +
        `It is forgotten in ${plural(r.healsInDays, 'day')} if nobody else leaves.`;
  const severity = r.percent < 50 ? 'danger' : r.percent < 90 ? 'warn' : 'ok';
  return { text: `Reputation ${r.percent}%`, title, severity };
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
      f.longHungryWorkers > 0 ? `${f.longHungryWorkers} at work, where no food has arrived` : '',
      f.longUnfed > 0 ? `${f.longUnfed} who eat from the depots` : '',
    ].filter(Boolean);
    alerts.push({
      id: 'hungry',
      text: `${plural(hungry, 'settler')} hungry`,
      title: `A day or more without food: ${where.join(', and ')}. They work ever slower, and after a few days they leave.`,
      severity: hungry * 4 >= f.eaters ? 'danger' : 'warn',
    });
  }
  if (g?.lowReserve)
    alerts.push({
      id: 'no-newcomers',
      text: 'No newcomers: too little food',
      title: `Newcomers come only while the depots hold food for ${plural(f.reserveDays, 'day')}. They hold ${plural(f.days, 'day')}.`,
      severity: 'warn',
    });
  return alerts;
}

/** The settlers chip's lines on growth. */
export function growthLines(g: GrowthInfo | undefined, f?: FoodInfo, r?: ReputationInfo): string[] {
  if (!g) return [];
  const perDay = (g.perDayPermille / 1000).toFixed(1);
  const lines = [
    '',
    g.lowReserve && f
      ? `Nobody comes: food for ${plural(f.days, 'day')} in the depots, newcomers want to see ${f.reserveDays}.`
      : `About ${perDay} newcomers a day while homes are free.`,
    g.hungry > 0
      ? `${plural(g.hungry, 'settler')} hungry: ${g.fedPercent}% fed cuts growth to ${g.weightPercent}%. At half fed, nobody comes.`
      : 'Everyone is fed.',
  ];
  if (r && r.percent < 100) lines.push(`Reputation cuts growth to ${r.percent}%.`);
  return lines;
}

/** The defeat screen's lines on what ran out, first first. */
export function ranOutLines(o: OutcomeSnapshot, dateOf: (day: number) => string): string[] {
  return (o.defeat?.ranOut ?? []).map((r) => `${r.name} ran out on ${dateOf(r.day)}`);
}
