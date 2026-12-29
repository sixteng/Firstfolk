/**
 * The player UI's states for the UI gallery (ui-debug.html). Every story runs
 * the real UI on a played world (see uidebug/worlds.ts) and gets to its state
 * the way a player would; patches make the rarer states.
 */
import type { MerchantSnapshot } from '@game/merchant';
import type { PostSnapshot } from '@game/military';
import { Status } from '@game/production';
import { gameCatalog, statusText } from '../catalog';
import { mountPlayerUi, type UiDriver, type UiModules, type UiOptions } from '../uidebug/playerUiHarness';
import { stories, type Story, type StoryContext } from '../uidebug/stories';
import { SPECIAL_KINDS } from './kinds';
import { NEW_DEPOT_RADIUS, networksTouched, type Thing } from './placement';

const MENU = gameCatalog().buildMenu;

const PLAYER_UI = 'ui/playerUi.ts';

/** A story that mounts the player UI, then does `then` to it. */
function ui(
  name: string,
  then: (d: UiDriver, ctx: StoryContext) => void | Promise<void>,
  options: UiOptions & { notes?: string; width?: number; height?: number } = {},
): Story {
  const { notes, width, height, ...ui } = options;
  return {
    name,
    ...(notes ? { notes } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
    async render(ctx) {
      const d = await mountPlayerUi(ctx, ui);
      await then(d, ctx);
      await d.settle();
    },
  };
}

const must = <T>(value: T | undefined | null, what: string): T => {
  if (value === undefined || value === null) throw new Error(`The world has no ${what}`);
  return value;
};
const hq = (d: UiDriver) =>
  must(
    d.things('depot').find((t) => t.info.hq),
    'headquarters',
  );
/** A depot that isn't the HQ, in the home network (it has store rules). */
const depot = (d: UiDriver) =>
  must(
    d.things('depot').find((t) => !t.info.hq && t.info.network === 0 && t.info.parent === undefined),
    'depot',
  );
/** A depot add-on of a type (warehouse, porter-lodge), built by the HQ in the settled world. */
const addOn = (d: UiDriver, type: string) =>
  must(
    d.things('depot').find((t) => t.info.type === type),
    type,
  );
const building = (d: UiDriver, pick: (t: Extract<Thing, { kind: 'building' }>) => boolean, what: string) =>
  must(d.things('building').find(pick), what);
const house = (d: UiDriver) =>
  must(
    d.things('house').find((t) => !t.info.quarters),
    'house',
  );
const tradeHouse = (d: UiDriver) => must(d.things('tradeHouse')[0], 'trade house');

const farPost = (d: UiDriver) =>
  must(
    d.things('depot').find((t) => t.trade),
    'trading post far away',
  );

/** Open a thing's panel, then a tab of it. */
async function open(d: UiDriver, thing: Thing, tab?: 'storage' | 'stats' | 'trade'): Promise<void> {
  d.select(thing);
  await d.settle();
  if (tab) {
    d.click(`[data-tab="${tab}"]`);
    await d.settle();
  }
}

/** Change one thing's snapshot in place, by kind and id. */
const patchBuilding =
  (id: (d: UiDriver) => number, change: (b: Extract<Thing, { kind: 'building' }>['info']) => void) =>
  (d: UiDriver) =>
    d.push((m) => {
      const b = m.production.buildings.find((x) => x.id === id(d));
      if (b) change(b);
    });

// ------------------------------------------------------------------------ HUD

/** Tools and food gone, and cold homes. */
function warnings(m: Parameters<NonNullable<UiOptions['patch']>>[0]): void {
  for (const n of m.population.networks) n.coldHouses = 3;
  for (const s of m.outcome.supplies) {
    if (s.id === 'tools') Object.assign(s, { stock: 0, daysLeft: 0, alert: true });
    if (s.id === 'food') Object.assign(s, { stock: 0, daysLeft: 0, alert: true });
  }
}

/** The merchant at the headquarters, with some of a deal done. */
const visiting = (): MerchantSnapshot => ({
  visit: {
    state: 'here',
    col: 0,
    row: 0,
    load: 'cloth',
    trade: {
      ticksLeft: 900,
      sells: [
        { good: 'cloth', most: 8 },
        { good: 'beer', most: 16 },
      ],
      wants: [
        { good: 'bread', here: 2, coming: 10 },
        { good: 'planks', here: 0, coming: 0 },
      ],
      deals: [
        { sell: 'cloth', pay: 'bread', get: 1, give: 6, want: 5, done: 3 },
        { sell: 'cloth', pay: 'planks', get: 1, give: 6, want: 0, done: 0 },
        { sell: 'beer', pay: 'bread', get: 1, give: 4, want: 0, done: 0 },
        { sell: 'beer', pay: 'planks', get: 1, give: 4, want: 0, done: 0 },
      ],
    },
  },
  news: [{ seq: 1, day: 20, kind: 'arrived', col: 0, row: 0 }],
});

/** Neighbours to trade with, an order under way and an agreement that fell short once. */
function neighboursNear(m: UiModules): void {
  const [col, row] = [m.logistics.depots[0]!.col + 4, m.logistics.depots[0]!.row + 6];
  m.rivals = {
    town: {
      owner: 2,
      col,
      row,
      buildings: [{ type: 'hq', col, row, built: 100, working: true }],
      walkers: [],
    },
    news: [],
  };
  const house = m.trade.houses[0]?.id ?? 0;
  m.trade.partners = [
    {
      id: 'neighbours',
      sells: ['stone', 'cloth'],
      wants: ['bread', 'tools', 'planks'],
      rates: [
        { sell: 'stone', pay: 'bread', get: 2, give: 6 },
        { sell: 'stone', pay: 'tools', get: 6, give: 5 },
        { sell: 'stone', pay: 'planks', get: 2, give: 5 },
        { sell: 'cloth', pay: 'bread', get: 1, give: 5 },
        { sell: 'cloth', pay: 'tools', get: 5, give: 6 },
      ],
      terms: [
        { sell: 'stone', pay: 'bread', get: 2, give: 5, most: 4 },
        { sell: 'stone', pay: 'tools', get: 6, give: 4, most: 1 },
      ],
      sour: false,
      mostLoads: 20,
      orders: [
        { id: 1, house, sell: 'stone', pay: 'bread', left: 3, onTheWay: 1, noWay: false },
        {
          id: 3,
          house,
          sell: 'stone',
          pay: 'planks',
          left: 2,
          onTheWay: 0,
          noWay: false,
          wait: { why: 'keep', short: 4 },
        },
        {
          id: 4,
          house,
          sell: 'stone',
          pay: 'tools',
          left: -1,
          onTheWay: 0,
          noWay: false,
          wait: { why: 'carrier' },
        },
        {
          id: 5,
          house,
          sell: 'stone',
          pay: 'cloth',
          left: 1,
          onTheWay: 0,
          noWay: false,
          wait: { why: 'unwanted' },
        },
      ],
      agreements: [
        {
          id: 2,
          house,
          sell: 'cloth',
          pay: 'tools',
          loads: 2,
          get: 6,
          give: 6,
          done: 1,
          missed: 1,
          onTheWay: 0,
          noWay: false,
        },
      ],
    },
  ];
}

/** Buildings stopped for want of tools (and one with no resource), long enough for the alert. */
async function stopTools(d: UiDriver): Promise<void> {
  let n = 0;
  d.push((m) => {
    for (const b of m.production.buildings) {
      if (b.construction !== undefined) continue;
      if (n < 4) b.status = Status.NoTools;
      else if (n === 4) b.status = Status.NoResource;
      n++;
    }
  });
  await d.settle();
  // A day and a bit later, still stopped.
  d.push((m) => (m.time.tick += 2 * m.time.ticksPerDay));
}

const hud = stories(
  'HUD',
  [
    PLAYER_UI,
    'ui/networkNames.ts',
    'ui/stoppedBuildings.ts',
    'ui/buildingsWindow.ts',
    'ui/keySheet.ts',
    'ui/messageLog.ts',
    'ui/mapLegend.ts',
    'ui/merchantPanel.ts',
    'ui/neighboursPanel.ts',
  ],
  [
    ui('Settled', () => undefined, {
      notes:
        'Pause and speed, the date with how far the season is, settlers (all networks), Food / Fuel / Tools in stock, porters out.',
    }),
    ui(
      'The merchant: trading',
      async (d) => {
        d.push((m) => (m.merchant = visiting()));
        await d.settle();
        d.click('#ui-top button[title*="merchant"]');
      },
      {
        notes:
          'Opened from the Merchant chip in the top bar, or by a click on the merchant. What is for sale, what is wanted, the price, and nothing about whether it is wise.',
      },
    ),
    ui(
      'The neighbours: trading',
      async (d) => {
        const { col, row } = must(d.modules.rivals.town, 'neighbours');
        d.clickTile(col, row);
        await d.settle();
      },
      {
        patch: neighboursNear,
        notes:
          'Opened by a click on their town. What they sell, what a load costs in each good they want, then orders and agreements. Nothing about their stores or plans.',
      },
    ),
    ui(
      'The neighbours ask for something',
      async (d) => {
        const { col, row } = must(d.modules.rivals.town, 'neighbours');
        d.push((m) => {
          m.rivals.town!.demand = {
            kind: 'goods',
            good: 'cloth',
            amount: 12,
            buildings: [],
            daysLeft: 8,
            have: 9,
          };
        });
        d.clickTile(col, row);
        await d.settle();
      },
      {
        patch: neighboursNear,
        notes:
          'The alert and the panel say what, how much and until when, with Pay and Refuse. Pay is off while the headquarters has too little. Nothing on why, or on what a refusal leads to.',
      },
    ),
    ui(
      'A demand in the messages, once',
      async (d) => {
        const asked = { kind: 'goods' as const, good: 'cloth', amount: 12 };
        d.push((m) => {
          m.rivals.news = [
            {
              seq: 1,
              day: Math.floor(m.time.tick / m.time.ticksPerDay),
              kind: 'demand',
              col: 60,
              row: 60,
              asked,
            },
          ];
          m.rivals.town!.demand = { ...asked, buildings: [], daysLeft: 8, have: 9 };
        });
        await d.settle();
        d.key('KeyH');
      },
      {
        patch: neighboursNear,
        notes: 'The alert tells of it, with Pay and Refuse. The messages have it once.',
      },
    ),
    ui(
      'The neighbours trade again a season after they robbed a depot',
      async (d) => {
        const goods = [{ good: 'cloth', amount: 24 }];
        const at = { col: 60, row: 60 };
        d.push((m) => {
          m.rivals.news = [
            { seq: 1, day: 100, kind: 'robbed', ...at, war: { place: 'depot', dead: 0, killed: 1, goods } },
            { seq: 2, day: 108, kind: 'trading', ...at },
          ];
        });
        await d.settle();
        d.key('KeyH');
      },
      { patch: neighboursNear, notes: 'Eight days lie between the two.' },
    ),
    ui(
      'The neighbours don’t trade, and orders stand',
      async (d) => {
        const { col, row } = must(d.modules.rivals.town, 'neighbours');
        d.push((m) => {
          const p = m.trade.partners![0]!;
          Object.assign(p, { closed: true, sells: [], wants: [], rates: [], terms: [], agreements: [] });
          p.orders = p.orders.map(({ wait: _, ...o }) => ({ ...o, onTheWay: 0 }));
        });
        d.clickTile(col, row);
        await d.settle();
      },
      { patch: neighboursNear, notes: 'Orders stay until the player stops them, and go on when trade does.' },
    ),
    ui(
      'A depot without porters',
      async (d) => {
        const b = d.modules.production.buildings.find((x) => x.construction === undefined)!;
        d.push((m) => {
          const depot = m.logistics.depots.find((x) => !x.hq) ?? m.logistics.depots[0]!;
          Object.assign(depot, { staff: 0, granted: 0 });
          m.logistics.unmanned = [{ depot: depot.id, sites: [b.col, b.row] }];
        });
        d.clickTile(b.col, b.row);
        await d.settle();
      },
      { notes: 'The alert names the depot, a click shows it. Buildings in its area say the same.' },
    ),
    ui(
      'The neighbours’ soldiers at a watchtower',
      async (d) => {
        const { col, row } = must(d.modules.rivals.town, 'neighbours');
        const at = { col: col + 3, row, place: 'watchtower' };
        d.push((m) => {
          m.rivals.town!.armies = [
            { id: 1, col: col + 4, row, hits: [0, 0, 1], fighting: false, inSight: true, at, home: false },
          ];
        });
        await d.settle();
      },
      {
        patch: neighboursNear,
        notes:
          'That they are there and where, with a mark on the minimap. Not how many, or what they came for.',
      },
    ),
    ui(
      'The neighbours took a guard tower',
      async (d) => {
        const war = { place: 'guard-tower', dead: 2, killed: 1 };
        d.push((m) => (m.rivals.news = [{ seq: 1, day: 100, kind: 'lost', col: 60, row: 60, war }]));
        await d.settle();
        d.key('KeyH');
      },
      { patch: neighboursNear, notes: 'What was lost and who fell. Not whether they will come again.' },
    ),
    ui('A caravan came back from the neighbours with its load', async (d) => {
      const news = { day: 20, with: 'neighbours', sell: 'stone', pay: 'bread', gave: 0 };
      d.push((m) => (m.trade.news = [{ ...news, seq: 1, kind: 'home', got: 2, gave: 6 }]));
      await d.settle();
      d.push((m) => (m.trade.news = [{ ...news, seq: 2, kind: 'home', got: 0 }]));
    }),
    ui('The merchant has left', async (d) => {
      d.push((m) => (m.merchant = visiting()));
      await d.settle();
      d.push(
        (m) =>
          (m.merchant = {
            news: [
              ...visiting().news,
              {
                seq: 2,
                day: 21,
                kind: 'left',
                col: 0,
                row: 0,
                got: [{ good: 'cloth', amount: 3 }],
                gave: [{ good: 'bread', amount: 18 }],
              },
            ],
          }),
      );
    }),
    ui(
      'A hard winter starts',
      async (d) => {
        d.push((m) => {
          m.seasons = { now: 'hard-winter' };
        });
        await d.settle();
      },
      {
        patch: (m) => {
          m.seasons = { now: null };
        },
        notes: "Said once, as it starts; the date's tooltip says the same while it lasts.",
      },
    ),
    ui(
      'Paused',
      (d) => {
        d.ui.setClock({ paused: true, speed: 1 });
      },
      { notes: 'The pause button turns to ▶ and lights up; no speed is lit.' },
    ),
    ui(
      'Three times as fast',
      (d) => {
        d.ui.setClock({ paused: false, speed: 3 });
      },
      { notes: '3× is lit.' },
    ),
    ui('Buildings list', (d) => d.key('KeyL'), {
      notes:
        'Key L or the Buildings button in the bottom bar: every building with its network, state, workers and what it makes. Not working first; a row click goes to it.',
    }),
    ui(
      'Buildings list, not working',
      async (d) => {
        await stopTools(d);
        d.key('KeyL');
        await d.settle();
        d.click('Not working');
      },
      { notes: 'The Not working filter after tools ran out: counts on every filter, greyed when empty.' },
    ),
    ui('Logistics map legend', () => undefined, {
      mapView: true,
      notes:
        'Zoomed out to the logistics map: a legend bottom right names each network and what the marks mean, with the Minerals layer toggle.',
    }),
    ui('Keys sheet', (d) => d.key('F1'), {
      notes: 'F1: every rebindable key as the player bound it, beside mouse and fixed keys.',
    }),
    ui(
      'Message log',
      async (d) => {
        await stopTools(d);
        d.key('KeyH');
      },
      {
        notes:
          'H or the Messages button (with an unread count): every warning when it first came up, and good news, newest first by day. A click goes to what it is about.',
      },
    ),
    ui('Buildings stopped', stopTools, {
      notes:
        'Buildings stopped for more than a day: one alert with the reasons counted; a click shows them one by one.',
    }),
    ui('Warnings', () => undefined, {
      patch: warnings,
      notes: 'Warnings sit in a list on the right, not in the top bar. Cold homes are a warning too.',
    }),
    ui('Warnings beside a building panel', (d) => open(d, hq(d)), {
      patch: warnings,
      notes: 'The list moves left of the open building panel instead of hiding under it.',
    }),
    ui('Warnings behind the Storage window', (d) => open(d, hq(d), 'storage'), {
      patch: warnings,
      notes: 'The wide Storage window leaves no room: the list hides until it closes.',
    }),
    ui('Before founding', () => undefined, {
      world: 'new',
      notes: 'A new game: no settlers yet, the HQ tool is in hand and the Found settlement button shows.',
    }),
    ui('Narrow screen', () => undefined, {
      width: 600,
      notes: 'The chips wrap; nothing may cover the build bar.',
    }),
  ],
);

// ----------------------------------------------------------------- Build menu

const openTab = (name: string) => async (d: UiDriver) => {
  d.key('KeyB');
  await d.settle();
  d.click(`[role="tab"][title^="${name} ("]`);
};

const buildMenu = stories(
  'Build menu',
  [PLAYER_UI, 'ui/buildMenu.ts', 'ui/icons.ts'],
  [
    // A story per tab of the base mod's menu, so a new tab shows up here by itself.
    ...MENU.map((tab) => ui(`${tab.name} tab`, openTab(tab.name))),
    ui(
      'Before founding',
      async (d) => {
        d.key('KeyB');
        await d.settle();
      },
      {
        world: 'new',
        notes: 'Opens on the Housing tab with the headquarters; other buildings wait for founding.',
      },
    ),
    ui(
      'Placing a building',
      async (d) => {
        await openTab('Gathering')(d);
        await d.settle();
        d.click('[data-id="woodcutter"]');
      },
      { notes: 'The chosen card is marked and the Build button names the tool.' },
    ),
    ui('Locked buildings', openTab('Production'), {
      notes:
        'Locked cards are greyed with a dashed edge and say what they need; the tooltip adds how to get it. A click tells the player instead of picking the tool.',
    }),
    ui(
      'Clicking a locked card',
      async (d) => {
        await openTab('Gathering')(d);
        await d.settle();
        d.click('[data-id="iron-mine"]');
      },
      { notes: 'The toast says what the building still needs.' },
    ),
    ui(
      'Unlock toast',
      (d) =>
        d.push((m) => {
          const last = m.unlocks.recent.at(-1)?.seq ?? 0;
          m.unlocks = {
            ...m.unlocks,
            locked: m.unlocks.locked.filter((l) => l.building !== 'iron-mine'),
            recent: [...m.unlocks.recent, { seq: last + 1, tick: 0, building: 'iron-mine' }],
          };
        }),
      { notes: 'When a building type opens up, a green toast names it and its card turns live.' },
    ),
    ui(
      'Warnings: supplies that ran out',
      (d) =>
        d.push((m) => {
          m.outcome = {
            ...m.outcome,
            hqEmptyDays: 2,
            supplies: [
              { id: 'tools', name: 'Tools', stock: 3, daysLeft: 2, alert: true, ranOutDay: null },
              { id: 'firewood', name: 'Firewood', stock: 14, daysLeft: 5, alert: true, ranOutDay: null },
              { id: 'food', name: 'Food', stock: 0, daysLeft: 0, alert: true, ranOutDay: 12 },
            ],
          };
        }),
      { notes: 'Tools and fuel are low, and nothing says so. Food is gone: a red chip and a warning.' },
    ),
    ui(
      'Settlers leaving',
      (d) =>
        d.push((m) => {
          m.outcome = { ...m.outcome, left: { total: 3, cold: 3, hungry: 0 } };
        }),
      { notes: 'A toast when settlers give up over cold homes or hunger.' },
    ),
    ui(
      'Hungry town with a bad name',
      (d) =>
        d.push((m) => {
          const eaters = 26;
          m.population = {
            ...m.population,
            food: {
              stock: 8,
              eaters,
              perTenDays: 33,
              days: 2,
              reserveDays: 5,
              hungryWorkers: 3,
              unfed: 4,
              longHungryWorkers: 3,
              longUnfed: 4,
            },
            growth: {
              settlers: eaters,
              hungry: 7,
              fedPercent: 73,
              weightPercent: 46,
              perDayPermille: 0,
              lowReserve: true,
            },
            reputation: { percent: 62, cold: 1, hungry: 3, healsInDays: 27 },
          };
          const [first] = m.production.buildings.filter((b) => b.construction === undefined);
          if (first) first.hungry = true;
        }),
      {
        notes:
          'The reputation chip shows only while it is below 90%. Alerts: who is hungry (click shows a hungry workplace), and that no newcomers come over food.',
      },
    ),
    ui(
      'Defeat screen',
      (d) =>
        d.push((m) => {
          m.outcome = {
            ...m.outcome,
            left: { total: 14, cold: 9, hungry: 5 },
            killed: 6,
            defeat: {
              day: 37,
              reason: 'population',
              ranOut: [
                { id: 'firewood', name: 'Firewood', day: 26 },
                { id: 'food', name: 'Food', day: 31 },
              ],
            },
          };
        }),
      {
        notes: 'Once, when the settlement falls: why, what ran out first, who left. The world stays visible.',
      },
    ),
    ui('Laptop screen', openTab('Production'), {
      width: 1280,
      height: 720,
      notes: 'The menu must leave the middle of the map free at 1280 wide.',
    }),
    ui('Narrow screen', openTab('Production'), { width: 800 }),
    ui('Phone-sized', openTab('Production'), { width: 600, height: 700 }),
  ],
);

// ------------------------------------------------------------------ Placement

/** Pick a tool from the build menu and point at a tile. */
const placeAt =
  (tool: string, tile: (d: UiDriver) => { col: number; row: number }) => async (d: UiDriver) => {
    d.key('KeyB');
    await d.settle();
    const tab = MENU.find((t) => t.items.includes(tool));
    if (tab) d.click(`[role="tab"][title^="${tab.name} ("]`);
    await d.settle();
    d.click(`[data-id="${tool}"]`);
    const at = tile(d);
    d.hover(at.col, at.row, 420, 300);
    await d.settle();
    d.hover(at.col, at.row, 420, 300);
  };

const placement = stories(
  'Placement',
  [PLAYER_UI, 'ui/placement.ts'],
  [
    ui(
      'Allowed tile',
      placeAt('woodcutter', (d) =>
        must(
          d.world.q<{ col: number; row: number } | null>(`build-spot building ${hq(d).col} ${hq(d).row} 8`),
          'free tile',
        ),
      ),
      { notes: 'The tip follows the pointer: green when the build rules say yes.' },
    ),
    ui(
      'Refused tile',
      placeAt('woodcutter', (d) => hq(d)),
      {
        notes: 'Red, with the rules’ reason, over a tile that is taken.',
      },
    ),
    ui(
      'Refused on a mountain',
      placeAt('woodcutter', (d) =>
        must(
          d.world.q<{ col: number; row: number } | null>(`find mountain ${hq(d).col} ${hq(d).row} 128`),
          'mountain tile',
        ),
      ),
      {
        notes:
          'Mountains take only mines, quarries and prospectors: a woodcutter there is refused, and the tip says so. Next to a cliff edge the tip says that instead.',
      },
    ),
    ui(
      'Depot joining a network',
      placeAt('depot', (d) =>
        must(
          d.world.q<{ col: number; row: number } | null>(`build-spot depot ${hq(d).col + 10} ${hq(d).row} 4`),
          'free tile',
        ),
      ),
      {
        notes:
          'The tip says which network the new depot joins (or links). This gallery draws no map: in the game, every depot area also shows in its network’s colour, with the new depot’s own area at the pointer.',
      },
    ),
    ui(
      'Depot starting a new network',
      placeAt('depot', (d) => {
        // A free tile out of reach of every depot area, wherever the world has one.
        const depots = d.things('depot').map((t) => t.info);
        const h = hq(d);
        for (const [dc, dr] of [
          [30, 0],
          [-30, 0],
          [0, 30],
          [0, -30],
          [24, 24],
          [-24, 24],
          [24, -24],
          [-24, -24],
        ] as const) {
          const at = d.world.q<{ col: number; row: number } | null>(
            `build-spot depot ${h.col + dc} ${h.row + dr} 6`,
          );
          if (at && networksTouched(depots, at.col, at.row, NEW_DEPOT_RADIUS).length === 0) return at;
        }
        throw new Error('The world has no free tile away from every depot');
      }),
      { notes: 'Far from every depot area: the tip says it starts a new network.' },
    ),
    ui('A long way to a building', (d) => d.select(must(d.things('building')[0], 'building')), {
      answers: {
        way: (args: string[], w: UiDriver['world']) => {
          const [h] = w.q<{ col: number; row: number }[]>('depots');
          const [col, row] = args.map(Number);
          return { from: [h!.col, h!.row], steps: 46, straight: 13, tiles: [col, row] };
        },
      },
      notes: 'Only for long detours. In the game the way is drawn on the map while the building is selected.',
    }),
    ui(
      'Buildings without a way to them',
      async (d) => {
        d.push((m) => {
          m.logistics.cutOff = m.production.buildings.slice(0, 3).flatMap((b) => [b.col, b.row]);
        });
        d.click('[data-alert="cut-off"]');
        await d.settle();
      },
      {
        notes:
          'The alert stays until the way is open again. A click shows the next one; its panel says so too.',
      },
    ),
    ui(
      'Headquarters tool',
      async (d) => {
        const start = d.world.q<{ starts: { col: number; row: number }[] }>('map').starts[0]!;
        d.hover(start.col, start.row, 420, 300);
        await d.settle();
        d.hover(start.col, start.row, 420, 300);
      },
      { world: 'new', notes: 'A new game starts with the HQ tool in hand.' },
    ),
    ui(
      'Not built (toast)',
      (d) =>
        d.push((m) => {
          const t = hq(d);
          const seq = (m.world.rejections.at(-1)?.seq ?? 0) + 1;
          m.world.rejections = [
            ...m.world.rejections,
            {
              seq,
              tick: 0,
              kind: 'building',
              col: t.col,
              row: t.row,
              reason: 'occupied',
            } as (typeof m.world.rejections)[number],
          ];
        }),
      { notes: 'When the simulation refuses a place command, the player hears why.' },
    ),
    ui(
      'Linking trading posts',
      async (d) => {
        await open(d, tradeHouse(d));
        d.click('Link…');
        const t = hq(d);
        d.hover(t.col, t.row, 420, 300);
      },
      { notes: 'After Link…, the tip asks for another trading post.' },
    ),
  ],
);

// ------------------------------------------------------------- Building panel

const producer = (d: UiDriver) => building(d, (b) => b.info.type === 'mill', 'mill');
const farm = (d: UiDriver) => building(d, (b) => b.info.type === 'farm', 'farm');
const site = (d: UiDriver) =>
  building(d, (b) => b.info.construction !== undefined, 'building under construction');

const statusStory = (
  name: string,
  status: number,
  extra?: (b: Extract<Thing, { kind: 'building' }>['info']) => void,
) =>
  ui(name, async (d) => {
    patchBuilding(
      (x) => producer(x).id,
      (b) => {
        b.status = status as typeof b.status;
        extra?.(b);
      },
    )(d);
    await open(d, producer(d));
  });

/** The producer's panel as another building type, for its recipe rows. */
const recipeStory = (type: string, name: string, notes: string) =>
  ui(
    name,
    async (d) => {
      const recipes = gameCatalog().recipes(type);
      const id = producer(d).id;
      patchBuilding(
        () => id,
        (b) => {
          b.type = type;
          b.recipe = recipes[0]?.id ?? null;
        },
      )(d);
      await open(
        d,
        building(d, (b) => b.id === id, type),
      );
      // Recipes live on the Production tab (a builders' hut has none: it stays on General).
      if (document.querySelector('[data-tab=production]')) {
        d.click('[data-tab=production]');
        await d.settle();
      }
    },
    { notes },
  );

const buildingPanel = stories(
  'Building panel',
  [PLAYER_UI, 'ui/statsView.ts', 'ui/recipeView.ts'],
  [
    ui('Working', (d) => open(d, producer(d)), {
      notes:
        'General tab: status, workers, network, what it makes now, doorstep, remove. Tabs: Recipes, Extensions, Stats.',
    }),
    ui(
      'Production tab',
      async (d) => {
        await open(d, producer(d));
        d.click('[data-tab=production]');
      },
      { notes: 'The recipe (1 wheat → 1 flour, work per batch), Fed, ration cap, inputs and doorstep.' },
    ),
    recipeStory(
      'sawmill',
      'Recipes: two, alternatives, by-products',
      'Logs → planks and offcuts; a green edge marks the one it works on now.',
    ),
    recipeStory('bakery', 'Recipe: alternative inputs', 'Inputs it can swap are boxed with "or".'),
    recipeStory('woodcutter', 'Recipe: from the map', 'No inputs: it works the forest.'),
    recipeStory(
      'builders-hut',
      'Builders’ hut',
      'No recipe or rations: how many builders it keeps ready, and how many are out building.',
    ),
    ui(
      'Stopped for want of a tool',
      async (d) => {
        const { id } = producer(d);
        patchBuilding(
          () => id,
          (b) => {
            b.status = Status.NoTools;
          },
        )(d);
        await open(
          d,
          building(d, (b) => b.id === id, 'building'),
        );
      },
      {
        answers: { 'site-waits': [{ good: 'tools', units: 1, why: 'busy', stock: 5, ahead: 14 }] },
        notes: 'Under the status: how many tools the town has, and why nobody has brought one.',
      },
    ),
    ui(
      'Forester without space',
      async (d) => {
        const id = producer(d).id;
        patchBuilding(
          () => id,
          (b) => {
            b.type = 'forester';
            b.recipe = null;
            b.status = Status.NoResource;
          },
        )(d);
        await open(
          d,
          building(d, (b) => b.id === id, 'forester'),
        );
      },
      { notes: 'Says that it stands still, what its area holds, and moves the area. The HUD warns too.' },
    ),
    ui(
      'Quarry dug out',
      async (d) => {
        const id = producer(d).id;
        patchBuilding(
          () => id,
          (b) => {
            b.type = 'quarry';
            b.recipe = 'stone';
            b.status = Status.NoResource;
            b.workers = b.workersWanted = b.maxWorkers = 2;
            b.digsLeft = 0;
          },
        )(d);
        await open(
          d,
          building(d, (b) => b.id === id, 'quarry'),
        );
      },
      { notes: 'Nothing left in reach. The HUD says so now, not before.' },
    ),
    recipeStory('farm', 'Recipe: one season', 'The season it runs in under the recipe.'),
    // Every status a finished building can show, from @game/production: a new one gets its story.
    ...Object.values(Status)
      .filter((v) => v !== Status.Working && v !== Status.UnderConstruction)
      .map((v) => statusStory(statusText(v), v, v === Status.NoWorkers ? (b) => (b.workers = 0) : undefined)),
    ui('Under construction', (d) => open(d, site(d)), {
      notes: 'Progress, materials have/need, builder. No Statistics tab yet.',
    }),
    ui('Under construction, all materials', async (d) => {
      patchBuilding(
        (x) => site(x).id,
        (b) => {
          b.construction = 80;
          b.builders = 1;
          for (const m of Object.values(b.materials ?? {})) m.have = m.need;
        },
      )(d);
      await open(d, site(d));
    }),
    ui(
      'Workers at most',
      async (d) => {
        patchBuilding(
          (x) => producer(x).id,
          (b) => (b.workersWanted = b.maxWorkers),
        )(d);
        await open(d, producer(d));
      },
      { notes: 'The + of the workers stepper is off at the maximum.' },
    ),
    ui(
      'Remove: confirm',
      async (d) => {
        await open(d, producer(d));
        d.click('Remove');
      },
      { notes: 'The first click asks again; the second sends remove.' },
    ),
    ui('Statistics tab', (d) => open(d, farm(d), 'stats'), {
      notes: '12 days of goods made and time spent, from the building-stats query.',
    }),
    ui('Statistics: no history yet', (d) => open(d, producer(d), 'stats'), {
      answers: { 'building-stats': { day: 0, made: {}, used: {}, status: {} } },
      notes: 'A building finished today: what it makes shows at zero.',
    }),
    ui('Statistics: none available', (d) => open(d, producer(d), 'stats'), {
      answers: { 'building-stats': null },
      notes:
        'The query answered nothing (the building went, say): the tab says so instead of loading forever.',
    }),
    ui('Statistics: narrow screen', (d) => open(d, farm(d), 'stats'), { width: 600 }),
  ],
);

// ------------------------------------------------------- Headquarters, depots

const hqPanel = stories(
  'Headquarters',
  [PLAYER_UI, 'ui/stockWindow.ts'],
  [
    ui('General', (d) => open(d, hq(d)), {
      notes: 'Residents are settlers in the quarters plus porters. No Upgrade or Remove.',
    }),
    ui('Storage tab', (d) => open(d, hq(d), 'storage')),
    ui(
      'Storage tab: food went bad',
      async (d) => {
        d.push((m) => {
          const x = m.logistics.depots.find((y) => y.id === hq(d).id);
          if (x) Object.assign(x.stock, { fish: 14, meat: 8 });
        });
        await open(d, hq(d), 'storage');
        d.click('#ui-stock [data-good=fish]');
      },
      {
        answers: { 'daily-stats': { days: [{ networks: { 0: { spoiled: { fish: 9, meat: 3 } } } }] } },
        notes:
          'Fish and meat show what the network lost over the last season; the inspector says how long they keep.',
      },
    ),
    ui('Cold', async (d) => {
      d.push((m) => {
        const q = m.population.houses.find((h) => h.quarters);
        if (q) {
          q.cold = true;
          q.firewood = 0;
          q.fuel = [];
        }
      });
      await open(d, hq(d));
    }),
  ],
);

const addOnPanels = stories(
  'Warehouse and porter lodge',
  [PLAYER_UI, 'ui/stockWindow.ts', 'ui/kinds.ts'],
  [
    ui('Warehouse', (d) => open(d, addOn(d, 'warehouse')), {
      notes: 'Belongs to the HQ: no area, porters or upgrade, just storage and its rules.',
    }),
    ui('Warehouse: Storage tab', (d) => open(d, addOn(d, 'warehouse'), 'storage'), {
      notes: 'The same Allow / Deny / Clear out ledger as a depot; ◀ ▶ step through the network’s stores.',
    }),
    ui('Porter lodge', (d) => open(d, addOn(d, 'porter-lodge')), {
      notes: 'Porters with a stepper like a depot’s; no Storage tab, it holds nothing.',
    }),
    ui(
      'Add-on outside every area',
      async (d) => {
        const id = addOn(d, 'porter-lodge').id;
        d.push((m) => {
          const x = m.logistics.depots.find((y) => y.id === id);
          if (x) {
            x.parent = -1;
            x.network = -1;
            x.staff = 0;
            x.granted = 0;
          }
        });
        await open(d, addOn(d, 'porter-lodge'));
      },
      { notes: 'Its depot was torn down: it stands idle until a depot area reaches it again.' },
    ),
    ui(
      'Depot with add-ons',
      (d) =>
        open(
          d,
          must(
            d.things('depot').find((t) => (t.info.addOns?.length ?? 0) > 0),
            'depot with add-ons',
          ),
        ),
      {
        notes: 'The Add-ons row counts them; what its warehouses hold and how many porters its lodges add.',
      },
    ),
    ui(
      'Placing a warehouse',
      placeAt('warehouse', (d) =>
        must(
          d.world.q<{ col: number; row: number } | null>(
            `build-spot depot:warehouse ${hq(d).col} ${hq(d).row} 14`,
          ),
          'warehouse spot',
        ),
      ),
      {
        notes:
          'The tip names the depot it would join. Outside every area the tip says no depot reaches here.',
      },
    ),
  ],
);

const depotPanel = stories(
  'Depot',
  [PLAYER_UI, 'ui/stockWindow.ts'],
  [
    ui('General', (d) => open(d, depot(d)), {
      notes: 'This depot denies stone and clears out logs: the Rules row counts them.',
    }),
    ui(
      'Porters fetching from a neighbour',
      async (d) => {
        const { id } = depot(d);
        d.push((m) => {
          const x = m.logistics.depots.find((y) => y.id === id);
          if (x) x.fetching = 1;
        });
        await open(d, depot(d));
      },
      { notes: 'Nobody was free at the depot that has the goods, so one of these porters went for them.' },
    ),
    ui(
      'Lent a porter to a First building',
      async (d) => {
        const { from } = await markFirst(d);
        await open(
          d,
          must(
            d.things('depot').find((t) => t.id === from),
            'lender',
          ),
        );
      },
      { notes: 'It wants two porters and has one: the note says where the other went, and for what.' },
    ),
    ui(
      'Got a porter for a First building',
      async (d) => {
        const { to } = await markFirst(d);
        await open(
          d,
          must(
            d.things('depot').find((t) => t.id === to),
            'receiver',
          ),
        );
      },
      { notes: 'It had none of its own.' },
    ),
    ui('Storage tab', (d) => open(d, depot(d), 'storage'), {
      notes: 'Ledger on the left, inspector for one good on the right.',
    }),
    ui('Storage tab: empty', async (d) => {
      d.push((m) => {
        const x = m.logistics.depots.find((y) => y.id === depot(d).id);
        if (x) {
          x.stock = {};
          x.incoming = {};
          x.rules = {};
        }
      });
      await open(d, depot(d), 'storage');
    }),
    ui(
      'Storage tab: full',
      async (d) => {
        d.push((m) => {
          const x = m.logistics.depots.find((y) => y.id === depot(d).id);
          if (!x) return;
          const goods = m.logistics.goods;
          const each = Math.floor(x.storage / goods.length);
          x.stock = Object.fromEntries(
            goods.map((g, i) => [g, each + (i < x.storage - each * goods.length ? 1 : 0)]),
          );
        });
        await open(d, depot(d), 'storage');
      },
      { notes: 'Every good at once, storage at its limit: the long-list layout.' },
    ),
    ui('Storage tab: laptop', (d) => open(d, depot(d), 'storage'), { width: 1024 }),
    ui('Storage tab: narrow', (d) => open(d, depot(d), 'storage'), { width: 800 }),
    ui('Storage tab: phone-sized', (d) => open(d, depot(d), 'storage'), { width: 600, height: 700 }),
    ui(
      'Far depot, no porters',
      (d) =>
        open(
          d,
          must(
            d.things('depot').find((t) => t.info.network !== 0),
            'far depot',
          ),
        ),
      { notes: 'Its own network, nobody living there yet.' },
    ),
    ui('Remove: confirm', async (d) => {
      await open(d, depot(d));
      d.click('Remove');
    }),
  ],
);

// ---------------------------------------------------------------------- House

const patchHouse =
  (change: (h: Extract<Thing, { kind: 'house' }>['info']) => void) => async (d: UiDriver) => {
    const id = house(d).id;
    d.push((m) => {
      const h = m.population.houses.find((x) => x.id === id);
      if (h) change(h);
    });
    await open(d, house(d));
  };

const housePanel = stories(
  'House',
  [PLAYER_UI],
  [
    ui(
      'Lived in',
      patchHouse((h) => (h.residents = Math.max(h.residents, 3))),
    ),
    ui(
      'Empty',
      patchHouse((h) => (h.residents = 0)),
    ),
    ui(
      'Cold',
      patchHouse((h) => ((h.cold = true), (h.firewood = 0), (h.fuel = []))),
    ),
    ui(
      'Level 2, goes without',
      patchHouse((h) => {
        Object.assign(h, { level: 1, capacity: 10, residents: 10, fallsIn: 3 });
        h.needs = [
          { good: 'cloth', clothed: { percent: 68, need: 75 }, missing: true },
          { good: 'bricks', uses: { amount: 1, days: 8, stock: 1 }, missing: false },
        ];
      }),
      { notes: 'What the home needs and what it misses.' },
    ),
    ui(
      'Fell a level',
      patchHouse((h) => {
        h.restoreCost = ['planks', 'bricks', 'leather', 'cloth'].map((good) => ({ good, amount: 1 }));
      }),
      { notes: 'Restoring it costs half of the upgrade.' },
    ),
    ui(
      'Beds stay empty at the limit',
      (d) => {
        d.push((m) => {
          m.population.homes = {
            beds: 62,
            usable: 50,
            limitedBy: 0,
            limit: 50,
            limits: [50, 120],
            settlers: 50,
            wanting: 0,
            missing: [],
          };
        });
        return patchHouse((h) => (h.residents = 0))(d);
      },
      { notes: 'The panel and an alert say that no newcomers come, over homes.' },
    ),
    ui(
      'At the limit of a Hamlet',
      (d) => {
        d.push((m) => {
          m.population.homes = {
            beds: 80,
            usable: 65,
            limitedBy: 0,
            limit: 65,
            limits: [65, 120],
            settlers: 65,
            wanting: 0,
            missing: [],
          };
        });
        return patchHouse((h) => (h.residents = 0))(d);
      },
      { notes: 'The room in town went from 50 to 65 with the era.' },
    ),
    ui(
      'Beds wait for clothes',
      (d) => {
        d.push((m) => {
          m.population.homes = {
            beds: 72,
            usable: 72,
            limitedBy: -1,
            limit: 0,
            limits: [65, 120],
            settlers: 60,
            wanting: 0,
            missing: [],
            clothesWait: true,
          };
          for (const n of m.population.networks) n.clothesWait = { percent: 75, need: 75 };
        });
        return patchHouse((h) => (h.residents = 2))(d);
      },
      { notes: 'The panel and an alert say that no newcomers come, over clothes.' },
    ),
    ui(
      'Mixed fuel',
      patchHouse(
        (h) => (
          (h.firewood = 8),
          (h.fuel = [
            { good: 'firewood', amount: 2 },
            { good: 'coal', amount: 2 },
          ])
        ),
      ),
    ),
    ui(
      'No depot reaches it',
      patchHouse((h) => (h.network = -1)),
    ),
    ui(
      'Upgrading',
      patchHouse((h) => {
        h.upgrading = true;
        h.upgradeGoods = {
          planks: { have: 2, need: 2 },
          bricks: { have: 1, need: 2 },
          cloth: { have: 0, need: 1 },
        };
      }),
      { notes: 'Goods that came, and Cancel upgrade in place of Upgrade.' },
    ),
  ],
);

// ------------------------------------------------------------------- Upgrades

const UPGRADE_FILES = [PLAYER_UI, 'ui/upgradeView.ts'];

const upgrades = stories('Upgrades', UPGRADE_FILES, [
  ui(
    'House: can upgrade',
    patchHouse(() => undefined),
    {
      notes: 'Room for more settlers, and the planks, bricks, leather and cloth it costs.',
    },
  ),
  ui(
    'House: waits for an era',
    patchHouse((h) => (h.nextNeeds = 'rank-hamlet')),
    {
      notes:
        'While the Hamlet era is not reached: the cost shows, the reason is in red and Upgrade is greyed out.',
    },
  ),
  ui('Depot: can upgrade', (d) => open(d, depot(d)), {
    notes: 'Storage, porters and area now → next. Depot upgrades cost nothing and happen at once.',
  }),
  ui(
    'Depot: highest level',
    async (d) => {
      const id = depot(d).id;
      d.push((m) => {
        const x = m.logistics.depots.find((y) => y.id === id);
        if (x) x.level = 2;
      });
      await open(d, depot(d));
    },
    { notes: 'No Upgrade button at the top size.' },
  ),
]);

// ------------------------------------------------------ House/depot/trade-house sites

/** The share of the materials delivered, in percent: how far builders can get. */
const share = (materials: Record<string, [number, number]>) => {
  const list = Object.values(materials);
  const need = list.reduce((a, [, n]) => a + n, 0);
  return need === 0 ? 100 : Math.floor((100 * list.reduce((a, [h]) => a + h, 0)) / need);
};

/** Stake out a house, depot or trade-house site on a free tile near the HQ, then open it. */
const siteStory = (kind: string, name: string, built: number, materials: Record<string, [number, number]>) =>
  ui(name, async (d) => {
    const h = hq(d);
    const at = must(
      d.world.q<{ col: number; row: number } | null>(`build-spot building ${h.col} ${h.row} 10`),
      'free tile',
    );
    d.push((m) =>
      m.production.sites.push({
        site: 9000,
        kind,
        col: at.col,
        row: at.row,
        construction: built,
        // A builder works while there are goods on site to build with, then goes home until more come.
        builders: built > 0 && built < share(materials) ? 1 : 0,
        materials: Object.fromEntries(
          Object.entries(materials).map(([g, [have, need]]) => [g, { have, need }]),
        ),
      }),
    );
    await d.settle();
    await open(
      d,
      must(
        d.things('site').find((t) => t.id === 9000),
        'site',
      ),
    );
  });

const sitePanel = stories(
  'Construction site',
  [PLAYER_UI, 'ui/placement.ts'],
  [
    // Every kind that is built as a site of its own (all but the HQ), in three stages.
    ...Object.values(SPECIAL_KINDS)
      // The HQ stands at once, and a trading post far away is built by its party.
      .filter((k) => k.rule !== 'hq' && k.id !== 'trading-post')
      .flatMap((k) => [
        siteStory(k.id, `${k.name}, just staked out`, 0, { planks: [0, 3], stone: [0, 2] }),
        siteStory(k.id, `${k.name}, half built`, 50, { planks: [2, 2] }),
        // Builders go as far as the goods delivered allow (4 of 5 here: 80%), then go home until more come.
        siteStory(k.id, `${k.name}, built with part of the stone`, 20, { planks: [3, 3], stone: [1, 2] }),
        siteStory(k.id, `${k.name}, waiting for stone`, 80, { planks: [3, 3], stone: [1, 2] }),
      ]),
  ],
);

// ---------------------------------------------------------------- First

/** Marks buildings First (`n` of them), and lends the first one's depot a porter from another. */
async function markFirst(d: UiDriver, n = 1, lender = true): Promise<{ to: number; from: number }> {
  const depots = d.things('depot').filter((t) => !t.info.hq && t.info.parent === undefined);
  const [to, from] = [must(depots[0], 'depot').id, must(depots[1], 'second depot').id];
  d.push((m) => {
    m.logistics.first = {
      max: 3,
      sites: m.production.buildings.slice(0, n).map((b) => ({ col: b.col, row: b.row, depot: to })),
      lent: [{ to, from: lender ? from : -1 }],
      left: [],
    };
    for (const x of m.logistics.depots) {
      if (x.id === from) Object.assign(x, { wanted: 2, granted: 1, staff: 1 });
      if (x.id === to) Object.assign(x, { wanted: 2, granted: lender ? 1 : 0, staff: lender ? 1 : 0 });
    }
  });
  await d.settle();
  return { to, from };
}
const nth = (d: UiDriver, i: number) => must(d.things('building')[i], 'building');

const firstSwitch = stories(
  'First switch',
  [PLAYER_UI, 'ui/firstText.ts', 'ui/buildingsWindow.ts'],
  [
    ui(
      'Normal',
      async (d) => {
        await markFirst(d);
        await open(d, nth(d, 1));
      },
      { notes: 'Supply: porters serve it in turn. One of three marks is in use.' },
    ),
    ui(
      'First, with a lent porter',
      async (d) => {
        await markFirst(d);
        await open(d, nth(d, 0));
      },
      { notes: 'Served right after food. Its depot had no porters, so another lends one.' },
    ),
    ui(
      'First, nobody to lend',
      async (d) => {
        await markFirst(d, 1, false);
        await open(d, nth(d, 0));
      },
      { notes: 'No depot has two porters, so nobody moves.' },
    ),
    ui(
      'All three taken',
      async (d) => {
        await markFirst(d, 3);
        await open(d, nth(d, 4));
      },
      { notes: 'First is off here; the three that have it are named, and a click goes to them.' },
    ),
    ui(
      'Buildings list',
      async (d) => {
        await markFirst(d, 3);
        d.key('KeyL');
      },
      { notes: 'Marked buildings carry a First tag.' },
    ),
    ui(
      'Alert when it ends',
      async (d) => {
        const { to } = await markFirst(d);
        d.push((m) => {
          m.logistics.first = { max: 3, sites: [], lent: [], left: [to] };
        });
      },
      { notes: 'The lent porter went back and the buildings there still wait: the alert names the depot.' },
    ),
  ],
);

// ---------------------------------------------------------------- Trade house

const tradePanel = stories(
  'Trading post',
  [PLAYER_UI, 'ui/foundingPanel.ts'],
  [
    ui('Unlinked', (d) => open(d, tradeHouse(d)), {
      notes: 'Trades with any unlinked house; stock lines from the network.',
    }),
    ui(
      'Linked',
      async (d) => {
        const far = must(
          d.things('depot').find((t) => t.info.network !== 0),
          'far depot',
        );
        d.push((m) => {
          const home = m.trade.houses[0]!;
          home.links = [7];
          m.trade.houses = [
            ...m.trade.houses,
            { ...home, id: 7, col: far.col + 2, row: far.row, network: far.info.network, links: [home.id] },
          ];
        });
        await open(d, tradeHouse(d));
      },
      { notes: 'A made-up partner house in the far network.' },
    ),
    ui('No stock lines', (d) => open(d, tradeHouse(d)), { answers: { 'trade-balance': [] } }),
    ui('No network', async (d) => {
      d.push((m) => (m.trade.houses[0]!.network = -1));
      await open(d, tradeHouse(d));
    }),
    ui('Goods and settlers to spare for a party', async (d) => {
      const id = tradeHouse(d).info.network;
      d.push((m) => {
        for (const g of m.trade.founding!.goods)
          m.logistics.depots.find((x) => x.network === id)!.stock[g.good] = 2 * g.amount;
        m.population.networks.find((n) => n.network === id)!.free = 9;
      });
      await open(d, tradeHouse(d));
    }),
    ...(['gathering', 'travelling', 'building', 'returning'] as const).map((state) =>
      ui(`Its party is ${state}`, async (d) => {
        const from = tradeHouse(d);
        d.push((m) => {
          const goods = Object.fromEntries(
            m.trade.founding!.goods.map((g) => [
              g.good,
              { have: state === 'gathering' ? Math.floor(g.amount / 2) : g.amount, need: g.amount },
            ]),
          );
          m.trade.parties = [
            {
              house: from.id,
              col: from.col + 9,
              row: from.row,
              atCol: from.col + 4,
              atRow: from.row,
              state,
              settlers: { have: state === 'gathering' ? 0 : 8, need: 8 },
              goods,
              ticksLeft: state === 'gathering' ? 0 : 380,
            },
          ];
        });
        await open(d, tradeHouse(d));
      }),
    ),
    ui('Picking a place, too close to home', async (d) => {
      await open(d, tradeHouse(d));
      d.click('Pick a place…');
      const t = hq(d);
      d.hover(t.col + 9, t.row, 520, 300);
      await d.settle();
    }),
    ui('Far away: one building with a depot', (d) => open(d, farPost(d)), {
      notes: 'A small depot, homes and trade in one. The Trade tab has its caravans and links.',
    }),
    ui('Far away: the Trade tab', (d) => open(d, farPost(d), 'trade')),
  ],
);

// ------------------------------------------------------------------- Borders

/** Put a finished guard tower on the map, a few tiles from the HQ. */
async function openTower(d: UiDriver, tower: { guards: number; network?: number }): Promise<void> {
  const at = hq(d);
  d.push((m) => {
    m.territory.towers.push({
      id: 90,
      site: 9090,
      col: at.col + 12,
      row: at.row,
      built: true,
      guards: tower.guards,
      wanted: 1,
      holding: tower.guards > 0,
      network: tower.network ?? at.info.network,
    });
  });
  await open(d, must(d.things('guardTower')[0], 'guard tower'));
}

/** Put a finished watchtower or barracks on the map, a few tiles from the HQ, and open it. */
async function openPost(
  d: UiDriver,
  over: Partial<PostSnapshot> & Pick<PostSnapshot, 'type'>,
): Promise<void> {
  const at = hq(d);
  const tower = over.type === 'watchtower';
  d.push((m) => {
    m.military.posts.push({
      id: 80,
      site: 9080,
      col: at.col + 12,
      row: at.row,
      built: true,
      soldiers: 2,
      away: 0,
      wounded: 0,
      keptIn: { all: 0, healthy: over.wounded ?? 0, none: over.soldiers ?? 2 },
      stance: 'all',
      coming: 0,
      wanted: 2,
      holding: tower,
      network: at.info.network,
      food: { units: 4, ticks: 14 * 600 },
      ...(tower ? {} : { weapons: 1 }),
      ...over,
    });
  });
  await open(d, must(d.things('post')[0], 'post'));
}

/** The land under a thing was lost: `daysLeft` days before it falls to ruin. */
const loseLand = (d: UiDriver, at: Thing, daysLeft: number) =>
  d.push((m) => {
    m.territory.lost.push({ col: at.col, row: at.row, daysLeft });
    const b = m.production.buildings.find((x) => x.col === at.col && x.row === at.row);
    if (b) b.status = Status.LandLost;
    const h = m.population.houses.find((x) => x.col === at.col && x.row === at.row);
    if (h) Object.assign(h, { lost: true, residents: 0, capacity: 0, network: -1 });
  });

const bordersPanel = stories(
  'Borders',
  [PLAYER_UI],
  [
    ui('Guard tower', (d) => openTower(d, { guards: 1 }), {
      notes: 'Guards − / + (the most a tower takes is config), and the land it holds marked on the map.',
    }),
    ui('Guard tower without a guard', (d) => openTower(d, { guards: 0 }), {
      notes: 'It claims nothing, and a warning on the right says so.',
    }),
    ui('Guard tower out of reach', (d) => openTower(d, { guards: 0, network: -1 })),
    ui('Watchtower', (d) => openPost(d, { type: 'watchtower' }), {
      notes:
        'Its stepper goes from 2 straight to 0: one soldier can’t hold it. The land it holds is marked on the map.',
    }),
    ui(
      'Watchtower going hungry',
      (d) =>
        openPost(d, { type: 'watchtower', food: { units: 0, ticks: 0 }, desertsIn: 3, foodInTown: true }),
      { notes: 'The panel and a warning say they are hungry, not what comes of it.' },
    ),
    ui(
      'Watchtower a soldier deserted',
      async (d) => {
        await openPost(d, { type: 'watchtower', food: { units: 0, ticks: 0 }, desertsIn: 1 });
        d.push((m) => {
          const p = m.military.posts.find((x) => x.id === 80)!;
          Object.assign(p, { soldiers: 1, holding: false, deserted: 1 });
        });
      },
      { notes: 'Told when it happens, also in the message log.' },
    ),
    ui(
      'Watchtower without soldiers',
      (d) => openPost(d, { type: 'watchtower', soldiers: 0, holding: false }),
      {
        notes: 'The warning on the right says it claims no land.',
      },
    ),
    ui(
      'Barracks with wounded soldiers',
      (d) => openPost(d, { type: 'barracks', wanted: 4, soldiers: 4, wounded: 2 }),
      {
        notes: 'The setting says who goes out when raiders come near, and warns that the wounded will.',
      },
    ),
    ui('Barracks with two in armour', (d) =>
      openPost(d, { type: 'barracks', wanted: 4, soldiers: 4, armoured: 2 }),
    ),
    ui('Barracks where the wounded rest', (d) =>
      openPost(d, { type: 'barracks', wanted: 4, soldiers: 4, wounded: 2, stance: 'healthy' }),
    ),
    ui('Barracks where all rest, more outside', (d) =>
      openPost(d, {
        type: 'barracks',
        wanted: 6,
        soldiers: 3,
        wounded: 3,
        away: 2,
        coming: 1,
        keptIn: { all: 3, healthy: 3, none: 3 },
      }),
    ),
    ui('Barracks training a soldier', (d) =>
      openPost(d, { type: 'barracks', recruit: { state: 'training', ticksLeft: 900 } }),
    ),
    ui('Barracks waiting for a weapon', (d) =>
      openPost(d, { type: 'barracks', soldiers: 0, weapons: 0, recruit: { state: 'weapon' } }),
    ),
    ui(
      'Building on lost land',
      async (d) => {
        const b = building(d, (t) => t.info.construction === undefined, 'finished building');
        loseLand(d, b, 2);
        await open(
          d,
          must(
            d.things('building').find((t) => t.id === b.id),
            'building',
          ),
        );
      },
      { notes: 'Falling to ruin, not in how many days; the warning on the right goes to it.' },
    ),
    ui('House on lost land', async (d) => {
      const h = house(d);
      loseLand(d, h, 1);
      await open(
        d,
        must(
          d.things('house').find((t) => t.id === h.id),
          'house',
        ),
      );
    }),
  ],
);

// -------------------------------------------------------------- Network panel

const openNetwork = (n?: number) => async (d: UiDriver) => {
  d.key('KeyN');
  await d.settle();
  if (n !== undefined) {
    const pick = document.querySelector<HTMLSelectElement>('#ui-network select');
    if (pick) {
      // Focused like a real pick: the panel must still redraw (it used to wait for a click elsewhere).
      pick.focus();
      pick.value = String(n);
      pick.dispatchEvent(new Event('change'));
    }
  }
};

const networkPanel = stories(
  'Network panel',
  [PLAYER_UI],
  [
    ui('Home network', openNetwork(), {
      notes:
        'Overview tab: every network side by side (a row click picks it), then this network’s settlers, porters and fuel.',
    }),
    ui(
      'Depots short of porters',
      async (d) => {
        d.push((m) => {
          const [hq] = m.logistics.depots;
          if (!hq) return;
          Object.assign(hq, { staff: 8, wanted: 8, busy: 3, addOns: [91] });
          const more = { ...hq, hq: false, network: hq.network };
          m.logistics.depots = [
            hq,
            { ...more, id: 90, staff: 1, wanted: 4, busy: 1, type: 'mountain-depot' },
            { ...more, id: 91, parent: hq.id, staff: 2, wanted: 2, busy: 2, type: 'porter-lodge' },
          ];
        });
        await openNetwork()(d);
      },
      {
        notes: 'Porters by depot: fewer present than wanted stands out in red. A row click shows the depot.',
      },
    ),
    ui(
      'Far network',
      (d) => openNetwork(d.things('depot').find((t) => t.info.network !== 0)?.info.network)(d),
      {
        notes: 'A network with no settlers and no stock yet.',
      },
    ),
    ui(
      'Flow tab',
      async (d) => {
        await openNetwork()(d);
        d.click('[data-tab="flow"]');
        await d.settle();
      },
      {
        notes:
          'Per good over the last season: stock now, made, used, traded in and out a day, and the stock change a day.',
      },
    ),
    ui(
      'Roads tab',
      async (d) => {
        await openNetwork()(d);
        d.click('[data-tab="roads"]');
        await d.settle();
      },
      { notes: 'The ways porters relay goods over in this town, as the game lists them.' },
    ),
    ui(
      'Stock lines tab',
      async (d) => {
        await openNetwork()(d);
        d.click('Stock lines');
      },
      { notes: 'Keep, Make up to and Import to per good; the add row under the table.' },
    ),
    ui(
      'Rations tab',
      async (d) => {
        await openNetwork()(d);
        d.click('Rations');
      },
      { notes: 'The best meal each building type may eat in this network.' },
    ),
    ui('No depots yet', openNetwork(), { world: 'new' }),
    ui(
      'Renaming',
      async (d) => {
        await openNetwork()(d);
        d.click('.rename-btn');
      },
      {
        notes:
          'The title turns into a name box: Enter keeps it (name-network), Esc drops it, empty is the automatic name.',
      },
    ),
    ui('Named by the player', openNetwork(), {
      patch: (m) => {
        for (const dep of m.logistics.depots) if (dep.network === 0) dep.networkName = 'Riverside';
      },
      notes: 'A name the player gave replaces Home; the swatch keeps the map colour.',
    }),
    ui('Narrow screen', openNetwork(), { width: 800 }),
    ui(
      'With a panel open',
      async (d) => {
        await open(d, producer(d));
        await openNetwork()(d);
      },
      { notes: 'Building panel and network panel together.' },
    ),
  ],
);

export default [
  hud,
  buildMenu,
  placement,
  buildingPanel,
  hqPanel,
  depotPanel,
  addOnPanels,
  housePanel,
  upgrades,
  tradePanel,
  bordersPanel,
  sitePanel,
  firstSwitch,
  networkPanel,
];
