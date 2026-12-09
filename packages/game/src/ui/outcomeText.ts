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

/** The HUD's warnings, most urgent first: supplies running out, then an empty HQ. */
export function outcomeAlerts(o: OutcomeSnapshot): { text: string; title: string }[] {
  const alerts = o.supplies
    .filter((s) => s.alert)
    .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0))
    .map((s) => ({
      text: supplyAlertText(s),
      title:
        s.id === 'firewood'
          ? `${s.stock} firewood heats today's homes for ${plural(s.daysLeft ?? 0, 'winter day')}. Cold homes drive settlers away.`
          : `${s.stock} in stock. At the last few days' rate it lasts ${plural(s.daysLeft ?? 0, 'day')}.`,
    }));
  if (o.hqEmptyDays > 0 && !o.defeat) {
    const left = o.hqEmptyLimit - o.hqEmptyDays;
    alerts.push({
      text: `HQ empty ${plural(o.hqEmptyDays, 'day')}`,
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
