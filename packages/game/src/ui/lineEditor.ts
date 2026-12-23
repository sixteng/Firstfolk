import { el } from './dom';

/**
 * The one editor for a network's stock line: Keep and Make up to for a good
 * (`min` and `max` in the code), and how far trade houses import. The network panel, a depot's Storage tab and the
 * Charter's panel all place these controls in their own layout, so a line
 * reads, corrects itself and is sent the same way everywhere.
 */
export interface StockLine {
  /** Keep: only stock above it may leave the network. */
  min: number;
  /** Make up to: workshops stop there. It may be below Keep. */
  max: number;
  /** Trade houses import up to Make up to instead of Keep (a hub). */
  toMax?: boolean;
}

/** One network's stock lines, from the `networks` query. */
export interface NetworkLines {
  network: number;
  lines: Record<string, StockLine>;
  defaultLine: StockLine;
  /** Per-good defaults over `defaultLine`. */
  lineDefaults?: Record<string, StockLine>;
}

/** A good's line in a network: the player's, or the default one. */
export const lineIn = (n: NetworkLines, good: string): StockLine =>
  n.lines[good] ?? n.lineDefaults?.[good] ?? n.defaultLine;

/** What each part of a line means, for tips and column heads. */
export const LINE_HELP = {
  min: 'Keep: other networks only get stock above it. It never stops workshops',
  max: 'Make up to: workshops stop here. It never stops goods from leaving',
  to: 'How far trading posts here import: up to Keep, or up to Make up to, to stock up for other networks (a hub)',
} as const;

/** A typed amount as a whole number from 0 up; what it was before if it isn't a number. */
const amount = (typed: string, before: number): number => {
  const n = typed.trim() === '' ? NaN : Math.floor(Number(typed));
  return Number.isFinite(n) ? Math.max(0, n) : before;
};

/** The line after the player typed: an emptied box goes back to what it was. Neither number limits the other. */
export const settleLine = (
  before: StockLine,
  typed: { min: string; max: string },
): { min: number; max: number } => ({
  min: amount(typed.min, before.min),
  max: amount(typed.max, before.max),
});

/** The console line that sets a stock line. Without `toMax` the line keeps how far it imports. */
export const lineCommand = (good: string, network: number, line: StockLine): string =>
  `line ${good} ${line.min} ${line.max} ${network}` +
  (line.toMax === undefined ? '' : line.toMax ? ' to-make' : ' to-keep');

export interface LineEditorOptions {
  line: StockLine;
  /** What the line is for, for screen readers: "Planks". */
  label: string;
  /** Nobody set this line: it imports nothing until someone does. */
  unset?: boolean;
  /** The player set the line (Enter, or leaving the box). */
  onSet(line: StockLine): void;
  /** Longer choices for a roomy layout: "Import to Keep". */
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
      'aria-label': `${part === 'min' ? 'Keep' : 'Make up to'} ${o.label}`,
    });
    input.onchange = () => {
      const next = settleLine(line, { min: min.value, max: max.value });
      // Show what counts: rounded.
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
    ...(o.unset ? [el('option', { value: '' }, o.longChoices ? 'Import nothing' : 'Nothing')] : []),
    el('option', { value: 'to-keep' }, `${prefix}Keep`),
    el('option', { value: 'to-make' }, `${prefix}Make up to${o.longChoices ? ' (hub)' : ''}`),
  );
  to.value = o.unset ? '' : line.toMax ? 'to-make' : 'to-keep';
  to.onchange = () => {
    if (to.value === '') return;
    line = { ...line, toMax: to.value === 'to-make' };
    o.onSet(line);
  };
  return { min, max, to, value: () => line };
}

export const LINE_CSS = `
.ff input.line-amount { width: 62px; box-sizing: border-box; padding: 3px 6px; text-align: right; }
.ff select.line-to { max-width: 118px; padding: 3px 24px 3px 6px; }
`;
