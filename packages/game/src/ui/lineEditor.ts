import { el } from './dom';

/**
 * The one editor for a network's stock line: Min and Max for a good, and how
 * far trade houses import. The network panel, a depot's Storage tab and the
 * Charter's panel all place these controls in their own layout, so a line
 * reads, corrects itself and is sent the same way everywhere.
 */
export interface StockLine {
  min: number;
  max: number;
  /** Trade houses import up to Max instead of Min (a hub). */
  toMax?: boolean;
}

/** What each part of a line means, for tips and column heads. */
export const LINE_HELP = {
  min: 'Min: kept for this network. Trade never takes stock below it',
  max: 'Max: workshops stop here. Stock above Min is free for other networks',
  to: 'How far trading posts here import: up to Min (what this network needs), or up to Max to stock up for other networks (a hub)',
} as const;

/** A typed amount as a whole number from 0 up; what it was before if it isn't a number. */
const amount = (typed: string, before: number): number => {
  const n = typed.trim() === '' ? NaN : Math.floor(Number(typed));
  return Number.isFinite(n) ? Math.max(0, n) : before;
};

/**
 * The line after the player typed a new Min or Max: an emptied box goes back
 * to what it was, and Min stays at or below Max by moving the other one along.
 */
export function settleLine(
  before: StockLine,
  typed: { min: string; max: string },
  moved: 'min' | 'max',
): { min: number; max: number } {
  const min = amount(typed.min, before.min);
  const max = amount(typed.max, before.max);
  if (min <= max) return { min, max };
  return moved === 'max' ? { min: max, max } : { min, max: min };
}

/** The console line that sets a stock line. Without `toMax` the line keeps how far it imports. */
export const lineCommand = (good: string, network: number, line: StockLine): string =>
  `line ${good} ${line.min} ${line.max} ${network}` +
  (line.toMax === undefined ? '' : line.toMax ? ' to-max' : ' to-min');

export interface LineEditorOptions {
  line: StockLine;
  /** What the line is for, for screen readers: "Planks". */
  label: string;
  /** The player set the line (Enter, or leaving the box). */
  onSet(line: StockLine): void;
  /** Longer choices for a roomy layout: "Import to Min". */
  longChoices?: boolean;
}

export interface LineEditor {
  min: HTMLInputElement;
  max: HTMLInputElement;
  /** How far trade houses import. Leave it out of the layout where trade doesn't matter. */
  to: HTMLSelectElement;
  /** The line as the controls show it. */
  value(): StockLine;
}

/** The controls for one line. The caller puts them where they fit. */
export function createLineEditor(o: LineEditorOptions): LineEditor {
  let line: StockLine = { ...o.line };
  const box = (part: 'min' | 'max') => {
    const input = el('input', {
      type: 'number',
      min: 0,
      value: line[part],
      class: 'line-amount',
      title: LINE_HELP[part],
      'aria-label': `${part === 'min' ? 'Min' : 'Max'} ${o.label}`,
    });
    input.onchange = () => {
      const next = settleLine(line, { min: min.value, max: max.value }, part);
      // Show what counts: rounded, and the other box moved along.
      min.value = String(next.min);
      max.value = String(next.max);
      if (next.min === line.min && next.max === line.max) return;
      line = { ...line, ...next };
      o.onSet(line);
    };
    return input;
  };
  const min = box('min');
  const max = box('max');
  const prefix = o.longChoices ? 'Import to ' : '';
  const to = el(
    'select',
    { class: 'line-to', title: LINE_HELP.to, 'aria-label': `Import ${o.label} up to` },
    el('option', { value: 'to-min' }, `${prefix}Min`),
    el('option', { value: 'to-max' }, `${prefix}Max${o.longChoices ? ' (hub)' : ''}`),
  );
  to.value = line.toMax ? 'to-max' : 'to-min';
  to.onchange = () => {
    line = { ...line, toMax: to.value === 'to-max' };
    o.onSet(line);
  };
  return { min, max, to, value: () => line };
}

export const LINE_CSS = `
.ff input.line-amount { width: 62px; box-sizing: border-box; padding: 3px 6px; text-align: right; }
.ff select.line-to { max-width: 96px; padding: 3px 24px 3px 6px; }
`;
