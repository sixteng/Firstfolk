import type { DaySample, HistorySnapshot } from '@game/history';
import { Status } from '@game/production';
import { statusText } from '../catalog';
import { capital, el } from './dom';
import { icon } from './icons';
import { TIME_GROUPS } from './statsView';

/**
 * The Statistics window (key Tab): the whole settlement day by day, from the
 * `daily-stats` query. Tabs for an overview, goods, buildings, settlers and
 * transport, over the last season, the last year or the whole game. It never
 * pauses the game; it reads again each new day while open.
 */
export interface StatsWindowHost {
  query<T>(line: string): Promise<T | null>;
  goodName(good: string): string;
  /** The calendar, from the time snapshot. */
  calendar(): { daysPerSeason: number; seasons: string[] };
  /** Show the buildings in a status on the map, one by one (the stopped alert's cycling). */
  showStatus?(status: string): void;
  keyHint: string;
  onClose(): void;
}

export type StatsTab = 'overview' | 'goods' | 'buildings' | 'settlers' | 'transport';
type Range = 'season' | 'year' | 'all';

const TABS: { id: StatsTab; name: string }[] = [
  { id: 'overview', name: 'Overview' },
  { id: 'goods', name: 'Goods' },
  { id: 'buildings', name: 'Buildings' },
  { id: 'settlers', name: 'Settlers' },
  { id: 'transport', name: 'Transport' },
];

/** Line colours in fixed order (validated for the parchment surface; see statsView's SERIES). */
const SERIES = ['#e0662a', '#2370cd', '#00a888'];
/** Building groups for stacked days: TIME_GROUPS plus sites being built. */
const GROUPS = [
  ...TIME_GROUPS.map((g) => ({
    id: g.id,
    label: g.label.split(':')[0]!,
    color: g.color,
    statuses: g.statuses,
  })),
  { id: 'site', label: 'Being built', color: '#c9b48a', statuses: ['UnderConstruction'] as const },
];
const WORKING = new Set<string>(['Working', 'Ready']);
/** Not working, and nothing wrong: listed last. */
const FINE = new Set<string>(['AtMax', 'OutOfSeason', 'UnderConstruction']);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (x: number) =>
  Math.abs(x) >= 10 || Number.isInteger(x)
    ? String(Math.round(x))
    : Math.abs(x) < 0.05
      ? '<0.1'
      : x.toFixed(1);
const signed = (x: number) => (x >= 0.05 ? `+${fmt(x)}` : x <= -0.05 ? `−${fmt(-x)}` : '±0');
const total = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
const statusWords = (name: string) => statusText(Status[name as keyof typeof Status] ?? -1);

interface Series {
  name: string;
  color: string;
  values: number[];
}

interface Calendar {
  daysPerSeason: number;
  seasons: string[];
}

function dateOf(cal: Calendar, day: number) {
  const perYear = Math.max(1, cal.daysPerSeason * cal.seasons.length);
  const season = Math.floor((day % perYear) / Math.max(1, cal.daysPerSeason));
  return {
    year: Math.floor(day / perYear) + 1,
    season: cal.seasons[season] ?? '',
    day: (day % Math.max(1, cal.daysPerSeason)) + 1,
  };
}
const dayText = (cal: Calendar, day: number) => {
  const d = dateOf(cal, day);
  return `Year ${d.year} · ${capital(d.season)}, day ${d.day}`;
};

function niceStep(max: number): number {
  for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000]) if (max / s <= 4) return s;
  return Math.ceil(max / 4);
}

/** Chart widths in viewBox units: about one unit per pixel in the window. */
const HALF = 470;
const FULL = 950;
const PAD = { left: 34, right: 92, top: 8, bottom: 20 };

/** Shared frame: grid, y ticks, season ticks on x and a hover column per day with all values. */
function frame(
  cal: Calendar,
  days: number[],
  max: number,
  h: number,
  W: number,
  tip: (i: number) => string,
): { parts: string[]; x: (i: number) => number; y: (v: number) => number; slot: number } {
  const n = Math.max(1, days.length);
  const plotW = W - PAD.left - PAD.right;
  const plotH = h - PAD.top - PAD.bottom;
  const slot = plotW / n;
  const step = niceStep(Math.max(1, max));
  const top = Math.max(step, Math.ceil(max / step) * step);
  const x = (i: number) => PAD.left + i * slot + slot / 2;
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const parts: string[] = [];
  for (let v = 0; v <= top; v += step)
    parts.push(
      `<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(v)}" y2="${y(v)}" class="grid"/>`,
      `<text x="${PAD.left - 5}" y="${y(v) + 4}" class="tick" text-anchor="end">${v}</text>`,
    );
  days.forEach((day, i) => {
    if (day % Math.max(1, cal.daysPerSeason) !== 0 && !(i === 0 && days.length < cal.daysPerSeason)) return;
    const d = dateOf(cal, day);
    const label =
      d.season === cal.seasons[0] || i === 0 ? `${capital(d.season)} Y${d.year}` : capital(d.season);
    parts.push(
      `<line x1="${PAD.left + i * slot}" x2="${PAD.left + i * slot}" y1="${PAD.top}" y2="${y(0) + 4}" class="season"/>`,
      `<text x="${PAD.left + i * slot + 2}" y="${h - 5}" class="tick">${esc(label)}</text>`,
    );
  });
  parts.push(`<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(0)}" y2="${y(0)}" class="axis"/>`);
  const hits = days.map(
    (_, i) =>
      `<rect x="${PAD.left + i * slot}" y="${PAD.top}" width="${slot}" height="${plotH}" class="hit"><title>${esc(tip(i))}</title></rect>`,
  );
  return { parts: [...parts, '<!--marks-->', ...hits], x, y, slot };
}

/** Lines over days, each named at its end. One y axis: only series of the same unit go together. */
export function lineChart(
  cal: Calendar,
  days: number[],
  series: Series[],
  label: string,
  h = 150,
  W = FULL,
): string {
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const tip = (i: number) =>
    `${dayText(cal, days[i]!)}\n${series.map((s) => `${s.name}: ${s.values[i] ?? 0}`).join('\n')}`;
  const { parts, x, y } = frame(cal, days, max, h, W, tip);
  const marks: string[] = [];
  const ends: { y: number; s: Series }[] = [];
  for (const s of series) {
    if (s.values.length === 0) continue;
    const d = s.values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    marks.push(
      s.values.length === 1
        ? `<circle cx="${x(0)}" cy="${y(s.values[0]!)}" r="4" fill="${s.color}"/>`
        : `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
    ends.push({ y: y(s.values[s.values.length - 1]!), s });
  }
  // End labels in the text colour, pushed apart so they never overlap.
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i]!.y = Math.max(ends[i]!.y, ends[i - 1]!.y + 12);
  for (const e of ends)
    marks.push(
      `<rect x="${W - PAD.right + 6}" y="${e.y - 4}" width="8" height="8" rx="2" fill="${e.s.color}"/>`,
      `<text x="${W - PAD.right + 17}" y="${e.y + 4}" class="end">${esc(e.s.name)}</text>`,
    );
  const i = parts.indexOf('<!--marks-->');
  parts.splice(i, 1, ...marks);
  return `<svg viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(label)}">${parts.join('')}</svg>`;
}

/** Buildings by group, stacked per day. */
function stackChart(cal: Calendar, samples: DaySample[], h = 150, W = FULL): string {
  const days = samples.map((s) => s.day);
  const per = samples.map((s) => GROUPS.map((g) => g.statuses.reduce((a, st) => a + (s.status[st] ?? 0), 0)));
  const max = Math.max(1, ...per.map((p) => p.reduce((a, b) => a + b, 0)));
  const tip = (i: number) =>
    `${dayText(cal, days[i]!)}\n${GROUPS.map((g, k) => `${g.label}: ${per[i]![k]}`).join('\n')}`;
  const { parts, y, x, slot } = frame(cal, days, max, h, W, tip);
  const barW = Math.max(2, Math.min(16, slot - 2));
  const marks: string[] = [];
  per.forEach((p, i) => {
    let at = 0;
    p.forEach((v, k) => {
      if (v <= 0) return;
      const top = y(at + v);
      const bottom = y(at);
      const gap = at > 0 ? 1 : 0;
      marks.push(
        `<rect x="${x(i) - barW / 2}" y="${top}" width="${barW}" height="${Math.max(0.5, bottom - top - gap)}" rx="${Math.min(2, barW / 3)}" fill="${GROUPS[k]!.color}"/>`,
      );
      at += v;
    });
  });
  const i = parts.indexOf('<!--marks-->');
  parts.splice(i, 1, ...marks);
  return `<svg viewBox="0 0 ${W} ${h}" role="img" aria-label="Buildings by state, day by day">${parts.join('')}</svg>`;
}

function sparkline(values: number[], color = SERIES[1]!): string {
  const w = 72;
  const h = 22;
  if (values.length === 0) return '';
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? w / (values.length - 1) : 0;
  const d = values
    .map(
      (v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`,
    )
    .join(' ');
  return `<svg viewBox="-2 0 ${w + 4} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.6"/></svg>`;
}

const svgBox = (svg: string, cls = 'chart') => {
  const box = el('div', { class: cls });
  box.innerHTML = svg;
  return box;
};

const legend = (items: { label: string; color: string; value?: string }[]) =>
  el(
    'div',
    { class: 'legend' },
    ...items.map((it) =>
      el(
        'span',
        {},
        el('i', { style: `background:${it.color}` }),
        it.label,
        ...(it.value ? [el('b', {}, ` ${it.value}`)] : []),
      ),
    ),
  );

/** Statuses buildings stand in on the last day that aren't working, with the day each run began. */
export function holdBacks(samples: DaySample[]): { status: string; count: number; since: number }[] {
  const last = samples[samples.length - 1];
  if (!last) return [];
  return Object.entries(last.status)
    .filter(([st, n]) => n > 0 && !WORKING.has(st))
    .map(([status, count]) => {
      let i = samples.length - 1;
      while (i > 0 && (samples[i - 1]!.status[status] ?? 0) > 0) i--;
      return { status, count, since: samples[i]!.day };
    })
    .sort(
      (a, b) =>
        Number(FINE.has(a.status)) - Number(FINE.has(b.status)) || b.count - a.count || a.since - b.since,
    );
}

export interface StatsWindow {
  readonly element: HTMLElement;
  isOpen(): boolean;
  open(tab?: StatsTab): void;
  close(): void;
  /** Read again if a new day finished since the last read. */
  onDay(day: number): void;
}

export function createStatsWindow(host: StatsWindowHost): StatsWindow {
  const element = el('div', { id: 'ui-stats', class: 'ui-panel ff-panel', hidden: true, role: 'dialog' });
  let tab: StatsTab = 'overview';
  let range: Range = 'year';
  let data: HistorySnapshot | null = null;
  let loaded = -1;
  let good: string | null = null;
  let asked = 0;

  const read = async () => {
    const id = ++asked;
    const answer = await host.query<HistorySnapshot>('daily-stats');
    if (id !== asked || element.hidden) return;
    data = answer ?? { days: [] };
    loaded = data.days.length > 0 ? data.days[data.days.length - 1]!.day : -1;
    render();
  };

  const inRange = (): DaySample[] => {
    const days = data?.days ?? [];
    const cal = host.calendar();
    const n =
      range === 'season'
        ? cal.daysPerSeason
        : range === 'year'
          ? cal.daysPerSeason * cal.seasons.length
          : days.length;
    return days.slice(Math.max(0, days.length - n));
  };

  function header(samples: DaySample[]): HTMLElement[] {
    const cal = host.calendar();
    const close = el('button', { class: 'close', title: `Close (${host.keyHint} or Esc)` }, '✕');
    close.addEventListener('click', () => api.close());
    const sel = el(
      'select',
      { 'aria-label': 'Days shown' },
      el('option', { value: 'season' }, `Last season (${cal.daysPerSeason} days)`),
      el('option', { value: 'year' }, `Last year (${cal.daysPerSeason * cal.seasons.length} days)`),
      el('option', { value: 'all' }, 'Whole game'),
    );
    sel.value = range;
    sel.addEventListener('change', () => {
      range = sel.value as Range;
      sel.blur();
      render();
    });
    const first = samples[0];
    const last = samples[samples.length - 1];
    const span = first && last ? `${dayText(cal, first.day)} to ${dayText(cal, last.day)}` : '';
    const tabs = el(
      'div',
      { class: 'ff-tabs panel-tabs', role: 'tablist' },
      ...TABS.map((t) => {
        const b = el(
          'button',
          { role: 'tab', 'aria-selected': t.id === tab ? 'true' : 'false', 'data-tab': t.id },
          t.name,
        );
        b.addEventListener('click', () => {
          tab = t.id;
          render();
        });
        return b;
      }),
    );
    return [
      el('div', { class: 'ff-title' }, 'Statistics', el('span', { class: 'sub' }, span), sel, close),
      tabs,
    ];
  }

  function tile(big: string, label: string, sub: string, onClick?: () => void, tone = ''): HTMLElement {
    const t = el(
      onClick ? 'button' : 'div',
      { class: `tile ${tone}` },
      el('b', {}, big),
      el('span', {}, label),
      el('small', {}, sub),
    );
    if (onClick) t.addEventListener('click', onClick);
    return t;
  }

  function holdBackTable(samples: DaySample[], limit = 99): HTMLElement {
    const cal = host.calendar();
    const rows = holdBacks(samples).slice(0, limit);
    if (rows.length === 0) return el('div', { class: 'dim' }, 'Every building is at work.');
    const t = el(
      'table',
      { class: 'grid-table' },
      el(
        'tr',
        {},
        el('th', { class: 'l' }, 'Why'),
        el('th', {}, 'Buildings'),
        el('th', {}, 'Since'),
        el('th', {}),
      ),
    );
    for (const r of rows) {
      const show = el('button', { class: 'small' }, 'Show');
      if (host.showStatus) show.addEventListener('click', () => host.showStatus!(r.status));
      else show.hidden = true;
      const fine = FINE.has(r.status);
      t.append(
        el(
          'tr',
          {},
          el(
            'td',
            { class: 'l' },
            statusWords(r.status),
            fine ? el('small', { class: 'dim' }, ' (fine)') : '',
          ),
          el('td', {}, String(r.count)),
          el(
            'td',
            {},
            r.since === samples[0]!.day ? `${dayText(cal, r.since)} or earlier` : dayText(cal, r.since),
          ),
          el('td', {}, show),
        ),
      );
    }
    return t;
  }

  function overview(samples: DaySample[]): Node[] {
    const cal = host.calendar();
    const first = samples[0]!;
    const last = samples[samples.length - 1]!;
    const all = total(last.status) - (last.status['UnderConstruction'] ?? 0);
    const working = (last.status['Working'] ?? 0) + (last.status['Ready'] ?? 0);
    const stopped = holdBacks([last]).filter((r) => !FINE.has(r.status));
    const idle = holdBacks([last])
      .filter((r) => r.status === 'AtMax' || r.status === 'OutOfSeason')
      .reduce((a, r) => a + r.count, 0);
    const stoppedN = stopped.reduce((a, r) => a + r.count, 0);
    const days = samples.map((s) => s.day);
    return [
      el(
        'div',
        { class: 'tiles' },
        tile(
          String(last.settlers),
          'Settlers',
          `${signed(last.settlers - first.settlers)} since ${dayText(cal, first.day)}`,
          () => go('settlers'),
        ),
        tile(
          `${working} of ${all}`,
          'Buildings working',
          idle > 0 ? `${stoppedN} not working, ${idle} idle (fine)` : `${stoppedN} not working`,
          () => go('buildings'),
          stoppedN * 2 >= all && all > 0 ? 'danger' : stoppedN > 0 ? 'warn' : '',
        ),
        tile(
          String(last.waiting),
          'Deliveries waiting',
          `${last.piles} goods on doorsteps`,
          () => go('transport'),
          last.waiting > 2 * Math.max(1, last.porters) ? 'warn' : '',
        ),
        tile(`${last.busy} / ${last.porters}`, 'Porters busy', 'at the end of the day', () =>
          go('transport'),
        ),
      ),
      el(
        'div',
        { class: 'cols' },
        el(
          'div',
          {},
          el('h3', {}, 'Settlers'),
          svgBox(
            lineChart(
              cal,
              days,
              [{ name: 'Settlers', color: SERIES[0]!, values: samples.map((s) => s.settlers) }],
              'Settlers, day by day',
              130,
              HALF,
            ),
          ),
        ),
        el(
          'div',
          {},
          el('h3', {}, 'Buildings by state'),
          svgBox(stackChart(cal, samples, 130, HALF)),
          legend(GROUPS.map((g) => ({ label: g.label, color: g.color }))),
        ),
      ),
      el('h3', {}, 'What holds the settlement back'),
      holdBackTable(samples, 5),
    ];
  }

  function goods(samples: DaySample[]): Node[] {
    const cal = host.calendar();
    const last = samples[samples.length - 1]!;
    const n = samples.length;
    const seen = new Set<string>();
    for (const s of samples)
      for (const r of [s.stock, s.made, s.used, s.spoiled]) for (const g of Object.keys(r)) seen.add(g);
    const rows = [...seen].map((g) => {
      const made = samples.reduce((a, s) => a + (s.made[g] ?? 0), 0) / n;
      const used = samples.reduce((a, s) => a + (s.used[g] ?? 0), 0) / n;
      const spoiled = samples.reduce((a, s) => a + (s.spoiled[g] ?? 0), 0) / n;
      // The stock's own change: counts building, trade and the Charter too.
      const change = n > 1 ? ((last.stock[g] ?? 0) - (samples[0]!.stock[g] ?? 0)) / (n - 1) : 0;
      return { g, stock: last.stock[g] ?? 0, made, used, spoiled, change };
    });
    rows.sort((a, b) => b.stock - a.stock || b.made - a.made || a.g.localeCompare(b.g));
    if (!good || !seen.has(good)) good = rows[0]?.g ?? null;

    const table = el(
      'table',
      { class: 'grid-table good-list' },
      el(
        'tr',
        {},
        el('th', { class: 'l' }, 'Good'),
        el('th', {}, 'Stock'),
        el('th', { title: 'Stock over these days' }, 'Lately'),
        el('th', { title: 'Units made a day, on average' }, 'Made'),
        el('th', { title: 'Units workshops used a day, on average' }, 'Used'),
        el('th', { title: 'Units that went bad a day, on average' }, 'Spoiled'),
        el(
          'th',
          { title: 'How the stock changed a day over these days: building, trade and the Charter count too' },
          'Change',
        ),
      ),
    );
    for (const r of rows) {
      const tr = el(
        'tr',
        { class: r.g === good ? 'on' : '', tabindex: 0 },
        el('td', { class: 'l' }, icon(r.g, host.goodName(r.g)), ` ${host.goodName(r.g)}`),
        el('td', {}, String(r.stock)),
        el('td', { class: 'spark' }),
        el('td', {}, r.made > 0 ? fmt(r.made) : '—'),
        el('td', {}, r.used > 0 ? fmt(r.used) : '—'),
        el('td', { class: r.spoiled > 0 ? 'neg' : '' }, r.spoiled > 0 ? fmt(r.spoiled) : '—'),
        el('td', { class: r.change < 0 ? 'neg' : '' }, n > 1 ? signed(r.change) : '—'),
      );
      (tr.children[2] as HTMLElement).innerHTML = sparkline(samples.map((s) => s.stock[r.g] ?? 0));
      const pick = () => {
        good = r.g;
        render();
      };
      tr.addEventListener('click', pick);
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') pick();
      });
      table.append(tr);
    }
    const days = samples.map((s) => s.day);
    const detail: Node[] = [];
    if (good) {
      const name = host.goodName(good);
      const g = good;
      detail.push(
        el('h3', {}, icon(g, name), ` ${name}`),
        el('div', { class: 'sub' }, 'In stock at the end of each day'),
        svgBox(
          lineChart(
            cal,
            days,
            [{ name: 'Stock', color: SERIES[1]!, values: samples.map((s) => s.stock[g] ?? 0) }],
            `${name} in stock`,
            130,
            HALF,
          ),
        ),
        el('div', { class: 'sub' }, 'Made and used each day'),
        svgBox(
          lineChart(
            cal,
            days,
            [
              { name: 'Made', color: SERIES[2]!, values: samples.map((s) => s.made[g] ?? 0) },
              { name: 'Used', color: SERIES[0]!, values: samples.map((s) => s.used[g] ?? 0) },
            ],
            `${name} made and used`,
            130,
            HALF,
          ),
        ),
        el(
          'div',
          { class: 'dim note' },
          'Used counts what workshops take in. Goods spent on building, trade and the Charter show only in the stock.',
        ),
      );
    }
    return [
      rows.length === 0
        ? el('div', { class: 'dim' }, 'No goods yet.')
        : el(
            'div',
            { class: 'cols goods-cols' },
            el('div', { class: 'scroll' }, table),
            el('div', {}, ...detail),
          ),
    ];
  }

  function buildings(samples: DaySample[]): Node[] {
    const cal = host.calendar();
    const last = samples[samples.length - 1]!;
    const counts = GROUPS.map((g) => g.statuses.reduce((a, st) => a + (last.status[st] ?? 0), 0));
    return [
      el('h3', {}, 'Buildings by state, day by day'),
      svgBox(stackChart(cal, samples, 170)),
      legend(GROUPS.map((g, k) => ({ label: g.label, color: g.color, value: String(counts[k]) }))),
      el('h3', {}, 'Not working at the end of the day'),
      holdBackTable(samples),
    ];
  }

  function settlers(samples: DaySample[]): Node[] {
    const cal = host.calendar();
    const days = samples.map((s) => s.day);
    const arrived = samples.reduce((a, s) => a + s.arrived, 0);
    const left = samples.reduce((a, s) => a + s.left, 0);
    return [
      el('h3', {}, 'Settlers'),
      svgBox(
        lineChart(
          cal,
          days,
          [{ name: 'Settlers', color: SERIES[0]!, values: samples.map((s) => s.settlers) }],
          'Settlers, day by day',
          160,
        ),
      ),
      el('h3', {}, `Came and left each day · ${arrived} came, ${left} left`),
      svgBox(
        lineChart(
          cal,
          days,
          [
            { name: 'Came', color: SERIES[2]!, values: samples.map((s) => s.arrived) },
            { name: 'Left', color: SERIES[0]!, values: samples.map((s) => s.left) },
          ],
          'Settlers who came and left',
          130,
        ),
      ),
    ];
  }

  function transport(samples: DaySample[]): Node[] {
    const cal = host.calendar();
    const days = samples.map((s) => s.day);
    return [
      el('h3', {}, 'Porters'),
      svgBox(
        lineChart(
          cal,
          days,
          [
            { name: 'Porters', color: SERIES[1]!, values: samples.map((s) => s.porters) },
            { name: 'Busy', color: SERIES[0]!, values: samples.map((s) => s.busy) },
          ],
          'Porters and busy porters',
          140,
        ),
      ),
      el('h3', {}, 'Goods waiting'),
      svgBox(
        lineChart(
          cal,
          days,
          [
            { name: 'To deliver', color: SERIES[0]!, values: samples.map((s) => s.waiting) },
            { name: 'On doorsteps', color: SERIES[2]!, values: samples.map((s) => s.piles) },
          ],
          'Deliveries nobody is bringing yet, and goods on doorsteps',
          140,
        ),
      ),
      el(
        'div',
        { class: 'dim note' },
        'To deliver: units buildings asked for that no porter is bringing yet. Many of them with idle porters means the depots lack the goods.',
      ),
    ];
  }

  function go(t: StatsTab): void {
    tab = t;
    render();
  }

  function render(): void {
    if (element.hidden) return;
    const samples = inRange();
    const body: Node[] =
      samples.length === 0
        ? [
            el(
              'div',
              { class: 'dim empty' },
              data ? 'Statistics start once the first day is over.' : 'Loading…',
            ),
          ]
        : tab === 'overview'
          ? overview(samples)
          : tab === 'goods'
            ? goods(samples)
            : tab === 'buildings'
              ? buildings(samples)
              : tab === 'settlers'
                ? settlers(samples)
                : transport(samples);
    const scroll = element.querySelector('.scroll')?.scrollTop ?? 0;
    element.replaceChildren(...header(samples), el('div', { class: 'body' }, ...body));
    const list = element.querySelector('.scroll');
    if (list) list.scrollTop = scroll;
  }

  const api: StatsWindow = {
    element,
    isOpen: () => !element.hidden,
    open(t) {
      if (t) tab = t;
      element.hidden = false;
      render();
      void read();
    },
    close() {
      if (element.hidden) return;
      element.hidden = true;
      host.onClose();
    },
    onDay(day) {
      // A day finished since the last read: its sample is new.
      if (!element.hidden && day - 1 > loaded) void read();
    },
  };
  return api;
}

export const STATS_WINDOW_CSS = `
#ui-stats {
  left: 50%; transform: translateX(-50%); top: max(60px, var(--ui-top-space, 60px));
  width: min(1000px, calc(100vw - 20px)); max-height: calc(100vh - max(60px, var(--ui-top-space, 60px)) - 16px);
  display: flex; flex-direction: column; overflow: hidden; padding-bottom: 12px;
}
#ui-stats[hidden] { display: none; }
#ui-stats .ff-title { display: flex; align-items: center; gap: 12px; }
#ui-stats .ff-title .sub { flex: 1; color: var(--ff-cream); opacity: .8; font-size: 13px; font-weight: 600; margin: 0; }
#ui-stats .ff-title select { font-size: 13px; padding: 3px 6px; }
#ui-stats .body { overflow: auto; min-height: 0; padding-right: 4px; }
#ui-stats h3 { margin: 12px 0 4px; font-size: 14px; display: flex; align-items: center; gap: 6px; }
#ui-stats .sub { font-size: 12px; color: var(--ff-ink-soft); margin-top: 6px; }
#ui-stats .note { font-size: 12px; margin-top: 6px; }
#ui-stats .empty { padding: 30px; text-align: center; }
#ui-stats .tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
#ui-stats .tile {
  display: flex; flex-direction: column; align-items: flex-start; gap: 2px; text-align: left; font: inherit; color: var(--ff-ink);
  padding: 8px 12px; border: 2px solid var(--ff-plank-dark); border-radius: 8px; background: rgb(255 250 235 / .6); box-shadow: none; text-shadow: none;
}
#ui-stats button.tile { cursor: pointer; }
#ui-stats button.tile:hover { border-color: var(--ff-gold); }
#ui-stats .tile b { font: 800 22px/1.1 var(--ff-font); }
#ui-stats .tile span { font-weight: 700; font-size: 13px; }
#ui-stats .tile small { color: var(--ff-ink-soft); font-size: 11.5px; }
#ui-stats .tile.warn { border-color: #d9a21b; } #ui-stats .tile.danger { border-color: #b4553a; background: rgb(180 85 58 / .12); }
#ui-stats .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
#ui-stats .goods-cols { grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); align-items: start; }
#ui-stats .goods-cols .scroll { max-height: 470px; overflow: auto; border: 2px solid var(--ff-plank-dark); border-radius: 8px; background: rgb(255 250 235 / .55); }
#ui-stats .chart svg { width: 100%; height: auto; display: block; }
#ui-stats .chart .grid { stroke: rgb(148 104 61 / .22); stroke-width: 1; }
#ui-stats .chart .season { stroke: rgb(148 104 61 / .35); stroke-width: 1; stroke-dasharray: 2 3; }
#ui-stats .chart .axis { stroke: var(--ff-plank-dark); stroke-width: 1.5; }
#ui-stats .chart .tick { font: 600 10px var(--ff-font); fill: var(--ff-ink-soft); }
#ui-stats .chart .end { font: 700 11px var(--ff-font); fill: var(--ff-ink); }
#ui-stats .chart .hit { fill: transparent; }
#ui-stats .chart .hit:hover { fill: rgb(227 195 90 / .25); }
#ui-stats .legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--ff-ink-soft); margin-top: 4px; }
#ui-stats .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
#ui-stats .legend b { color: var(--ff-ink); }
#ui-stats table.grid-table { width: 100%; border-collapse: collapse; font-size: 13px; }
#ui-stats table.grid-table th {
  position: sticky; top: 0; background: linear-gradient(#e6d6b2, #d9c9a6); font: 800 10.5px/1 var(--ff-font); text-transform: uppercase;
  letter-spacing: .05em; color: var(--ff-ink-soft); padding: 7px 6px; text-align: right; border-bottom: 2px solid var(--ff-plank-dark); white-space: nowrap;
}
#ui-stats table.grid-table td { text-align: right; padding: 3px 6px; border-bottom: 1px dashed rgb(148 104 61 / .3); font-variant-numeric: tabular-nums; white-space: nowrap; }
#ui-stats table.grid-table .l { text-align: left; }
#ui-stats table.grid-table td.neg { color: #9c3d22; font-weight: 700; }
#ui-stats table.grid-table td.spark { padding: 0 6px; }
#ui-stats table.grid-table td.spark svg { display: block; margin-left: auto; }
#ui-stats table.good-list tr[tabindex] { cursor: pointer; }
#ui-stats table.good-list tr[tabindex]:hover td { background: rgb(227 195 90 / .15); }
#ui-stats table.good-list tr.on td { background: rgb(227 195 90 / .32); }
#ui-stats table.grid-table img.ff-icon { width: 18px; height: 18px; vertical-align: -4px; }
#ui-stats h3 img.ff-icon { width: 22px; height: 22px; }
#ui-stats button.small { font-size: 12px; padding: 2px 8px; }
`;
