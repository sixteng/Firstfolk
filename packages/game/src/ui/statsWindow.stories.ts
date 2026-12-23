/** The Statistics window with a made-up 64-day game (tools run out on day 12), for the UI gallery. */
import type { DaySample, HistorySnapshot } from '@game/history';
import { stories, type Story } from '../uidebug/stories';
import { gameCatalog } from '../catalog';
import { el, UI_CSS } from './dom';
import { STOCK_CSS } from './stockWindow';
import { createStatsWindow, STATS_WINDOW_CSS, type StatsTab } from './statsWindow';

/** A settlement that grows, runs out of tools on day 12, and slowly stalls. Deterministic. */
export function madeUpHistory(days = 64): HistorySnapshot {
  const out: DaySample[] = [];
  let tools = 9;
  let planks = 22;
  let bread = 30;
  for (let day = 0; day < days; day++) {
    const stalled = day >= 12;
    const built = Math.min(22, 4 + Math.floor(day / 2));
    const stopped = stalled ? Math.min(built - 3, Math.floor((day - 11) / 3) + 2) : day % 7 === 3 ? 1 : 0;
    const atMax = day > 30 ? 4 : 1;
    const working = Math.max(0, built - stopped - atMax);
    tools = stalled ? 0 : Math.max(0, tools - (day % 2));
    planks = Math.max(0, planks + (stalled ? -1 : 2) + (day % 5 === 0 ? -4 : 0));
    bread = Math.max(0, bread + (day % 3 === 0 ? 4 : -1) - (stalled && day > 40 ? 2 : 0));
    out.push({
      day,
      settlers: 20 + Math.min(25, Math.floor(day * 0.7)) - (day > 50 ? Math.floor((day - 50) / 3) : 0),
      arrived: day % 2 === 0 && day < 36 ? 1 : 0,
      left: day > 50 && day % 3 === 0 ? 1 : 0,
      porters: Math.min(16, 6 + Math.floor(day / 4)),
      busy: stalled ? Math.max(2, 9 - Math.floor((day - 12) / 6)) : 4 + (day % 4),
      waiting: stalled ? Math.min(78, (day - 11) * 2) : day % 3,
      piles: stalled ? Math.min(21, Math.floor((day - 11) / 2)) : 1,
      status: {
        Working: working,
        AtMax: atMax,
        ...(stopped > 0
          ? stalled
            ? { NoTools: Math.min(5, stopped), WaitingForInputs: Math.max(0, stopped - 5) }
            : { WaitingForInputs: stopped }
          : {}),
        ...(day % 9 === 4 ? { UnderConstruction: 1 } : {}),
      },
      stock: {
        tools,
        planks,
        bread,
        logs: 10 + (day % 6),
        stone: Math.max(0, 14 - Math.floor(day / 5)),
        wheat: day > 20 ? 30 + (day % 8) : 0,
        fish: 12 + (day % 5),
      },
      made: {
        planks: stalled ? 1 : 4,
        logs: 5,
        bread: day % 3 === 0 ? 5 : 1,
        ...(day < 12 ? { tools: 1 } : {}),
      },
      used: { logs: stalled ? 2 : 5, wheat: day > 20 ? 3 : 0, ...(day < 12 ? { iron: 1 } : {}) },
      spoiled: day > 8 && day % 4 === 0 ? { fish: 2 } : {},
      networks: {},
    });
  }
  return { days: out };
}

function window(name: string, notes: string, tab: StatsTab, data: HistorySnapshot, width = 1280): Story {
  return {
    name,
    notes,
    width,
    height: 860,
    async render(ctx) {
      const wrap = el('div', { class: 'ff' }, el('style', {}, UI_CSS + STOCK_CSS + STATS_WINDOW_CSS));
      ctx.root.append(wrap);
      const catalog = gameCatalog();
      const w = createStatsWindow({
        query: async <T>() => data as T,
        goodName: catalog.goodName,
        calendar: () => ({ daysPerSeason: 8, seasons: ['spring', 'summer', 'autumn', 'winter'] }),
        showStatus: (status) => ctx.action(`show buildings: ${status}`),
        keyHint: 'Tab',
        onClose: () => ctx.action('closed'),
      });
      wrap.append(w.element);
      w.open(tab);
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

const game = madeUpHistory();

export default stories(
  'Statistics window',
  ['ui/statsWindow.ts'],
  [
    window(
      'Overview',
      'Tiles click through to their tab. Buildings by state goes red-heavy after day 12; the table names what holds the settlement back, oldest first per count.',
      'overview',
      game,
    ),
    window(
      'Goods',
      'One row per good with a stock sparkline; the picked good shows stock and made vs used.',
      'goods',
      game,
    ),
    window('Buildings', 'Stacked by state per day; the legend counts the last day.', 'buildings', game),
    window('Settlers', 'Settlers over time, and who came and left.', 'settlers', game),
    window(
      'Transport',
      'Porters vs busy porters; deliveries nobody brings yet vs goods on doorsteps.',
      'transport',
      game,
    ),
    window('First days', 'Three days in: short ranges still draw.', 'overview', madeUpHistory(3)),
    window('Day 0', 'Before the first day ends there is nothing to show.', 'overview', { days: [] }),
    window('Narrow screen', 'At 1024 wide the two-column parts still fit.', 'goods', game, 1024),
  ],
);
