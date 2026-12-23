import type { Status } from '@game/production';
import { el } from './dom';
import { icon } from './icons';

/** The `building-stats` query: day by day, oldest first, today last. */
export interface BuildingStats {
  day: number;
  made: Record<string, number[]>;
  used: Record<string, number[]>;
  /** Ticks spent in each status, by status name. */
  status: Record<string, number[]>;
}

/**
 * Series colours for goods made, in fixed order (main output first). Checked
 * with the dataviz palette validator against the parchment surface: they pass
 * colour-blind separation; contrast is low, so every bar has its number in the
 * legend and tooltip.
 */
const SERIES = ['#e0662a', '#2370cd', '#00a888'];

/**
 * Statuses grouped into what the player cares about, each with a status colour
 * and a label. Time under construction isn't counted. Every other status of
 * `@game/production` must be in a group (a test checks).
 */
export const TIME_GROUPS: readonly {
  id: string;
  label: string;
  color: string;
  statuses: readonly (keyof typeof Status)[];
}[] = [
  { id: 'working', label: 'Working', color: '#4f8a2f', statuses: ['Working', 'Ready'] },
  {
    id: 'idle',
    label: 'Idle: stock at Make up to, or out of season',
    color: '#9a8f80',
    statuses: ['AtMax', 'OutOfSeason'],
  },
  {
    id: 'waiting',
    label: 'Waiting: inputs, food, workers, tools',
    color: '#d9a21b',
    statuses: ['WaitingForInputs', 'WaitingForFood', 'NoWorkers', 'NoTools'],
  },
  {
    id: 'blocked',
    label: 'Stuck: doorstep full (or carrying it out), no resource, no depot',
    color: '#b4553a',
    statuses: ['DoorstepFull', 'CarryingOut', 'NoResource', 'NoNetwork', 'LandLost'],
  },
];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const dayLabel = (stats: BuildingStats, i: number, n: number) =>
  i === n - 1 ? 'today' : `day ${stats.day - (n - 1 - i) + 1}`;

const W = 500;
const H = 150;
const PAD = { left: 30, right: 6, top: 8, bottom: 20 };

/** Grouped bars: units made per day, one bar per good. */
function madeChart(stats: BuildingStats, goods: string[], goodName: (good: string) => string): string {
  const n = Math.max(1, ...goods.map((g) => stats.made[g]!.length));
  const max = Math.max(1, ...goods.flatMap((g) => stats.made[g]!));
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / n;
  const gap = 2;
  const barW = Math.max(3, Math.min(18, (slot - 8) / goods.length - gap));
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const parts: string[] = [];
  for (let v = 0; v <= top; v += step) {
    parts.push(
      `<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(v)}" y2="${y(v)}" class="grid"/>`,
      `<text x="${PAD.left - 5}" y="${y(v) + 4}" class="tick" text-anchor="end">${v}</text>`,
    );
  }
  for (let i = 0; i < n; i++) {
    const x0 = PAD.left + i * slot + (slot - goods.length * (barW + gap) + gap) / 2;
    const tip = `${dayLabel(stats, i, n)}: ${goods.map((g) => `${stats.made[g]![i]} ${goodName(g)}`).join(', ')}`;
    goods.forEach((g, k) => {
      const v = stats.made[g]![i] ?? 0;
      if (v <= 0) return;
      const h = y(0) - y(v);
      const x = x0 + k * (barW + gap);
      // Rounded top, square base on the axis.
      const r = Math.min(4, barW / 2, h);
      parts.push(
        `<path d="M${x},${y(0)} V${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} H${x + barW - r} Q${x + barW},${y(v)} ${x + barW},${y(v) + r} V${y(0)} Z" fill="${SERIES[k % SERIES.length]}"/>`,
      );
    });
    if (i === n - 1 || (n - 1 - i) % 3 === 0)
      parts.push(
        `<text x="${PAD.left + i * slot + slot / 2}" y="${H - 5}" class="tick" text-anchor="middle">${i === n - 1 ? 'today' : `−${n - 1 - i}d`}</text>`,
      );
    // Hover target: the whole day's column.
    parts.push(
      `<rect x="${PAD.left + i * slot}" y="${PAD.top}" width="${slot}" height="${plotH}" class="hit"><title>${esc(tip)}</title></rect>`,
    );
  }
  parts.push(`<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(0)}" y2="${y(0)}" class="axis"/>`);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Units made per day">${parts.join('')}</svg>`;
}

/**
 * Columns as tall as the time the building stood finished that day (a full
 * day is full height), split by how it was spent.
 */
function timeChart(stats: BuildingStats, ticksPerDay: number): string {
  const n = Math.max(1, ...Object.values(stats.status).map((v) => v.length));
  const plotW = W - PAD.left - PAD.right;
  const plotH = 70;
  const h = plotH + 20;
  const slot = plotW / n;
  const barW = Math.min(26, slot - 6);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const per = TIME_GROUPS.map((grp) => grp.statuses.reduce((a, st) => a + (stats.status[st]?.[i] ?? 0), 0));
    const total = per.reduce((a, b) => a + b, 0);
    const x = PAD.left + i * slot + (slot - barW) / 2;
    // Stacked up from the baseline, working first; 2px surface gap between segments.
    // The whole day, faintly: a short column is a day it only partly stood (or today, still running).
    parts.push(`<rect x="${x}" y="0" width="${barW}" height="${plotH}" rx="2" class="day"/>`);
    let yBottom = plotH;
    if (total > 0) {
      TIME_GROUPS.forEach((grp, k) => {
        const seg = (per[k]! / Math.max(total, ticksPerDay)) * plotH;
        if (seg <= 0) return;
        const gap = yBottom < plotH ? 2 : 0;
        parts.push(
          `<rect x="${x}" y="${yBottom - seg}" width="${barW}" height="${Math.max(0, seg - gap)}" rx="2" fill="${grp.color}"/>`,
        );
        yBottom -= seg;
      });
    }
    const tip = `${dayLabel(stats, i, n)}: ${
      total > 0
        ? TIME_GROUPS.map((grp, k) => `${grp.label.split(':')[0]} ${Math.round((per[k]! / total) * 100)}%`)
            .filter((t) => !t.endsWith(' 0%'))
            .join(', ')
        : 'no data'
    }`;
    parts.push(
      `<rect x="${PAD.left + i * slot}" y="0" width="${slot}" height="${plotH}" class="hit"><title>${esc(tip)}</title></rect>`,
    );
    if (i === n - 1 || (n - 1 - i) % 3 === 0)
      parts.push(
        `<text x="${PAD.left + i * slot + slot / 2}" y="${h - 5}" class="tick" text-anchor="middle">${i === n - 1 ? 'today' : `−${n - 1 - i}d`}</text>`,
      );
  }
  return `<svg viewBox="0 0 ${W} ${h}" role="img" aria-label="How each day was spent">${parts.join('')}</svg>`;
}

function niceStep(max: number): number {
  for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]) if (max / s <= 4) return s;
  return Math.ceil(max / 4);
}

/** The Statistics tab's body for a producing building. */
/**
 * The days the building has been at work: from the first day it spent a tick
 * finished (days before it stood, or while it was built, are left out).
 */
function sinceStarted(raw: BuildingStats, makes: string[]): BuildingStats {
  const n = Math.max(0, ...Object.values(raw.status).map((v) => v.length));
  const active = (i: number) =>
    Object.entries(raw.status).reduce((a, [st, v]) => a + (st === 'UnderConstruction' ? 0 : (v[i] ?? 0)), 0);
  let first = 0;
  while (first < n - 1 && active(first) === 0) first++;
  const cut = (rec: Record<string, number[]>) =>
    Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, v.slice(first)]));
  const made = cut(raw.made);
  // What the building makes shows even before the first unit.
  for (const g of makes) made[g] ??= new Array<number>(n - first).fill(0);
  return { day: raw.day, made, used: cut(raw.used), status: cut(raw.status) };
}

/** `raw`: the building's stats, null while they load, or 'none' when the simulation had none to give. */
export function statsBody(
  raw: BuildingStats | null | 'none',
  makes: string[],
  ticksPerDay: number,
  goodName: (good: string) => string,
): Node[] {
  if (raw === 'none') return [el('div', { class: 'dim' }, 'No statistics for this building right now.')];
  if (!raw) return [el('div', { class: 'dim' }, 'Loading…')];
  const stats = sinceStarted(raw, makes);
  const goods = Object.keys(stats.made);
  const n = Math.max(0, ...Object.values(stats.status).map((v) => v.length));
  // Per day at work: everything made over the ticks it stood finished, so a
  // first day that began mid-day or today's unfinished one don't drag it down.
  const activeTicks = Object.entries(stats.status).reduce(
    (a, [st, v]) => a + (st === 'UnderConstruction' ? 0 : v.reduce((x, y) => x + y, 0)),
    0,
  );
  const workDays = activeTicks / Math.max(1, ticksPerDay);
  const full = workDays >= 1 ? Math.floor(workDays) : 0;
  const avg = (v: number[]) => (workDays >= 1 ? v.reduce((a, b) => a + b, 0) / workDays : 0);
  const fmt = (x: number) => (x >= 10 || Number.isInteger(x) ? String(Math.round(x)) : x.toFixed(1));

  const body: Node[] = [];
  // Headline: today, and per day lately, for each good made.
  const tiles = el('div', { class: 'stat-tiles' });
  if (goods.length === 0) tiles.append(el('div', { class: 'dim' }, 'It makes nothing.'));
  goods.forEach((g, k) => {
    const v = stats.made[g]!;
    tiles.append(
      el(
        'div',
        { class: 'stat-tile' },
        el('span', { class: 'swatch', style: `background:${SERIES[k % SERIES.length]}` }),
        icon(g, goodName(g)),
        el('b', {}, goodName(g)),
        el('span', { class: 'big' }, fmt(v[v.length - 1] ?? 0)),
        el('span', { class: 'dim' }, 'today'),
        el('span', { class: 'big' }, full > 0 ? fmt(avg(v)) : '—'),
        el(
          'span',
          { class: 'dim' },
          full > 0 ? `a day, over ${full} day${full === 1 ? '' : 's'}` : 'a day: after its first full day',
        ),
      ),
    );
  });
  body.push(el('h3', {}, 'Made per day'), tiles);
  if (goods.length > 0) {
    const chart = el('div', { class: 'stat-chart' });
    chart.innerHTML = madeChart(stats, goods, goodName);
    body.push(chart);
  }

  // Time spent, as a share of each day.
  const chart = el('div', { class: 'stat-chart' });
  chart.innerHTML = timeChart(stats, ticksPerDay);
  const totals = TIME_GROUPS.map((grp) =>
    grp.statuses.reduce((a, st) => a + (stats.status[st]?.reduce((x, y) => x + y, 0) ?? 0), 0),
  );
  const all = totals.reduce((a, b) => a + b, 0) || 1;
  const legend = el(
    'div',
    { class: 'stat-legend' },
    ...TIME_GROUPS.map((grp, k) =>
      el(
        'span',
        {},
        el('i', { style: `background:${grp.color}` }),
        grp.label,
        el('b', {}, ` ${Math.round((totals[k]! / all) * 100)}%`),
      ),
    ),
  );
  body.push(
    el('h3', {}, n === 1 ? 'How the time is spent today' : `How the time was spent · last ${n} days`),
    chart,
    legend,
  );

  // Inputs used.
  const used = Object.entries(stats.used);
  if (used.length > 0) {
    const table = el(
      'table',
      { class: 'stat-used' },
      el('tr', {}, el('th', {}, 'Used'), el('th', {}, 'Today'), el('th', {}, 'A day')),
    );
    for (const [g, v] of used)
      table.append(
        el(
          'tr',
          {},
          el('td', {}, icon(g, goodName(g)), ` ${goodName(g)}`),
          el('td', {}, String(v[v.length - 1] ?? 0)),
          el('td', {}, full > 0 ? fmt(avg(v)) : '—'),
        ),
      );
    body.push(el('h3', {}, 'Inputs, food and tools used'), table);
  }
  return body;
}

export const STATS_CSS = `
#ui-info.wide { width: min(560px, calc(100vw - 20px)); }
#ui-info .stat-tiles { display: flex; flex-wrap: wrap; gap: 8px; }
#ui-info .stat-tile {
  display: grid; grid-template-columns: auto auto 1fr; grid-auto-rows: auto; align-items: center; column-gap: 6px;
  padding: 8px 10px; border: 2px solid var(--ff-plank-dark); border-radius: 8px; background: rgb(255 250 235 / .6); min-width: 150px;
}
#ui-info .stat-tile .swatch { width: 10px; height: 10px; border-radius: 3px; }
#ui-info .stat-tile .big { grid-column: 1 / 3; font: 800 20px/1.1 var(--ff-font); text-align: right; }
#ui-info .stat-chart svg { width: 100%; height: auto; display: block; margin-top: 6px; }
#ui-info .stat-chart .grid { stroke: rgb(148 104 61 / .25); stroke-width: 1; }
#ui-info .stat-chart .axis { stroke: var(--ff-plank-dark); stroke-width: 1.5; }
#ui-info .stat-chart .tick { font: 600 10px var(--ff-font); fill: var(--ff-ink-soft); }
#ui-info .stat-chart .hit { fill: transparent; }
#ui-info .stat-chart .day { fill: rgb(148 104 61 / .12); }
#ui-info .stat-chart .hit:hover { fill: rgb(227 195 90 / .18); }
#ui-info .stat-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--ff-ink-soft); margin-top: 4px; }
#ui-info .stat-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
#ui-info .stat-legend b { color: var(--ff-ink); }
#ui-info table.stat-used { width: 100%; border-collapse: collapse; font-size: 13px; }
#ui-info table.stat-used th { text-align: right; font: 800 10.5px/1 var(--ff-font); text-transform: uppercase; color: var(--ff-ink-soft); padding: 4px; }
#ui-info table.stat-used th:first-child, #ui-info table.stat-used td:first-child { text-align: left; }
#ui-info table.stat-used td { text-align: right; padding: 3px 4px; border-bottom: 1px dashed rgb(148 104 61 / .3); font-variant-numeric: tabular-nums; }
`;
