import type { DefeatReason, OutcomeSnapshot, SupplySnapshot } from '@game/outcome';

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
  return alerts;
}

const REASON_TEXT: Record<DefeatReason, string> = {
  population: 'Too few settlers were left to carry on.',
  'hq-empty': 'Nobody lived around the headquarters for a whole season.',
  'hq-lost': 'The headquarters was lost.',
  console: 'The settlement was given up.',
};

export const defeatReasonText = (reason: DefeatReason): string => REASON_TEXT[reason];

/** A toast for settlers who gave up today, e.g. "3 settlers left: cold homes". */
export function leftText(count: number, cold: number, hungry: number): string {
  const why =
    cold > 0 && hungry > 0 ? 'cold homes and no food at work' : cold > 0 ? 'cold homes' : 'no food at work';
  return `${plural(count, 'settler')} left the settlement: ${why}`;
}

/** The defeat screen's lines on what ran out, first first. */
export function ranOutLines(o: OutcomeSnapshot, dateOf: (day: number) => string): string[] {
  return (o.defeat?.ranOut ?? []).map((r) => `${r.name} ran out on ${dateOf(r.day)}`);
}
