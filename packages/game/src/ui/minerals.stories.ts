/**
 * Prospecting in the player UI, for the UI gallery: the prospector's hut's
 * panel, marker stakes with their survey order, and placing a mine near known
 * finds. The settled world has no prospecting yet, so these stories answer the
 * knowledge queries themselves and dress a building up as a hut.
 */
import { Status } from '@game/production';
import type { ProspectArea } from '@game/knowledge';
import { gameCatalog } from '../catalog';
import { mountPlayerUi, type UiDriver, type UiOptions, type UiModules } from '../uidebug/playerUiHarness';
import { stories, type Story, type StoryContext } from '../uidebug/stories';
import type { FindAt, FindTile } from './minerals';

const MENU = gameCatalog().buildMenu;

function ui(
  name: string,
  then: (d: UiDriver, ctx: StoryContext) => void | Promise<void>,
  options: UiOptions & { notes?: string } = {},
): Story {
  const { notes, ...rest } = options;
  return {
    name,
    ...(notes ? { notes } : {}),
    async render(ctx) {
      const d = await mountPlayerUi(ctx, rest);
      await then(d, ctx);
      await d.settle();
    },
  };
}

/** The first finished building, turned into a prospector's hut in the snapshot. */
const asHut = (status: number) => (m: UiModules) => {
  const b = m.production.buildings.find((x) => x.construction === undefined);
  if (!b) throw new Error('The world has no finished building');
  b.type = 'prospector';
  b.status = status as typeof b.status;
  b.recipe = status === Status.Working ? 'prospect' : null;
  b.workers = 1;
  b.workersWanted = 1;
  b.maxWorkers = 1;
};
const hut = (d: UiDriver) => d.things('building').find((t) => t.info.type === 'prospector')!;

const area = (over: Partial<ProspectArea>): ProspectArea => ({
  col: 0,
  row: 0,
  reach: 6,
  tiles: 91,
  searched: 34,
  finds: { coal: 5 },
  done: false,
  survey: null,
  ...over,
});

const hutStory = (name: string, status: number, a: ProspectArea, notes: string) =>
  ui(
    name,
    async (d) => {
      d.select(hut(d));
      await d.settle();
    },
    { patch: asHut(status), answers: { 'prospect-area': a }, notes },
  );

/** A tile with nothing built on it, for clicking a marker stake. */
const EMPTY_TILE = { col: 2, row: 2 };

const find = (over: Partial<FindAt>): FindAt => ({
  ...EMPTY_TILE,
  state: 'find',
  kind: 'iron-ore',
  band: 'medium',
  surveyed: false,
  amount: null,
  order: null,
  survey: null,
  ...over,
});

const markerStory = (name: string, at: FindAt, notes: string) =>
  ui(
    name,
    async (d) => {
      d.clickTile(EMPTY_TILE.col, EMPTY_TILE.row);
      await d.settle();
    },
    { answers: { 'find-at': at }, notes },
  );

/** Pick the coal mine from the build menu and point at a tile with known finds around it. */
const placingMine = (verdict: string | null) => async (d: UiDriver) => {
  d.key('KeyB');
  await d.settle();
  const tab = MENU.find((t) => t.items.includes('coal-mine'));
  if (tab) d.click(`[role="tab"][title^="${tab.name} ("]`);
  await d.settle();
  d.click('[data-id="coal-mine"]');
  const at = d.things('depot')[0]!;
  d.hover(at.col + 3, at.row, 420, 300);
  await d.settle();
  d.hover(at.col + 3, at.row, 420, 300);
  void verdict;
};

const findsNear = (d: { col: number; row: number }): FindTile[] =>
  [0, 1, 2].map((k) => ({ col: d.col + 4 + k, row: d.row, kind: 'coal', band: 'large', surveyed: false }));

export default [
  stories(
    'HUD · Minerals toggle',
    ['ui/minerals.ts'],
    [
      ui('Markers shown', () => {}, {
        notes:
          'In a game with hidden deposits the HUD has a Minerals button (M): on, stakes, find chips, searched dots and the Minerals map layer show.',
      }),
      ui(
        'Markers hidden',
        async (d) => {
          d.key('KeyM');
          await d.settle();
        },
        {
          notes:
            'M or the button hides every prospecting marker; surface hints stay, they are part of the ground.',
        },
      ),
      ui('No hidden deposits', () => {}, {
        patch: (m) => {
          m.knowledge.hiddenDeposits = false;
        },
        notes: 'A game with the Hidden deposits rule off has nothing to prospect, so no button.',
      }),
    ],
  ),
  stories(
    "Building panel · Prospector's hut",
    ['ui/minerals.ts'],
    [
      hutStory(
        'Searching',
        Status.Working,
        area({}),
        'How much rock in reach is searched, and what it found so far, by mineral.',
      ),
      hutStory(
        'Surveying a find',
        Status.Working,
        area({ survey: { col: 12, row: 40, digs: 2, need: 4 } }),
        'A deeper survey ordered on a marker in reach takes the hut’s next cycles.',
      ),
      hutStory(
        'Area searched',
        Status.NoResource,
        area({ searched: 91, done: true, finds: { 'iron-ore': 7, salt: 2 } }),
        'Status says "Area searched": the player tears it down and builds the next one further along.',
      ),
      hutStory(
        'No rock in reach',
        Status.NoResource,
        area({ tiles: 0, searched: 0, finds: {} }),
        'Placed away from the mountains: the panel says where huts belong.',
      ),
    ],
  ),
  stories(
    'Marker stake',
    ['ui/minerals.ts'],
    [
      markerStory(
        'Rough find',
        find({}),
        'Clicking a stake: the mineral, its rough size band, "Survey deeper", and a button that starts placing the mine.',
      ),
      markerStory(
        'Survey under way',
        find({ order: { digs: 1, need: 4 } }),
        'The order waits for a prospector’s hut in reach; it can be called off.',
      ),
      markerStory(
        'Surveyed',
        find({
          kind: 'coal',
          band: 'large',
          surveyed: true,
          amount: 412,
          survey: { tiles: 23, total: 6120, best: { col: 4, row: 3 }, bestReach: 3380 },
        }),
        'Exact amounts after a deeper survey, and the best mine spot (highlighted green on the map).',
      ),
    ],
  ),
  stories(
    'Placement · Mines',
    ['ui/minerals.ts', 'ui/placement.ts'],
    [
      ui('Coal mine with no find in reach', placingMine('no-find'), {
        answers: {
          'can-place': (args: string[]) => ({ ok: false, reason: 'no-find', building: args[0] }),
          finds: (_args: string[], w: { q<T>(l: string): T }) => {
            const [hq] = w.q<{ col: number; row: number }[]>('depots');
            return hq ? findsNear(hq) : [];
          },
        },
        notes:
          'Red, with the reason: prospect first. On the map, known coal finds show in amber and the mine’s reach around the pointer.',
      }),
      ui('Coal mine next to a find', placingMine(null), {
        answers: {
          'can-place': (args: string[]) => ({ ok: true, reason: null, building: args[0] }),
          finds: (_args: string[], w: { q<T>(l: string): T }) => {
            const [hq] = w.q<{ col: number; row: number }[]>('depots');
            return hq ? findsNear(hq) : [];
          },
        },
        notes: 'Green: a known find of coal lies within the mine’s reach of 2 tiles.',
      }),
    ],
  ),
];
