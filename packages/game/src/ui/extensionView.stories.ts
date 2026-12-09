/**
 * The Extensions section of a workshop's panel, in the UI gallery: slots, what
 * is built, what is being built, and what can be built next or why not. Runs
 * the real player UI on a played world; patches make the rarer states.
 */
import { mountPlayerUi, type UiDriver, type UiOptions } from '../uidebug/playerUiHarness';
import { stories, type Story } from '../uidebug/stories';
import type { ExtensionTypeInfo } from './extensionView';
import type { Thing } from './placement';

type BuildingThing = Extract<Thing, { kind: 'building' }>;

function ui(
  name: string,
  then: (d: UiDriver) => void | Promise<void>,
  options: UiOptions & { notes?: string } = {},
): Story {
  const { notes, ...rest } = options;
  return {
    name,
    ...(notes ? { notes } : {}),
    async render(ctx) {
      const d = await mountPlayerUi(ctx, rest);
      await then(d);
      await d.settle();
    },
  };
}

const find = (d: UiDriver, type: string): BuildingThing => {
  const b = d.things('building').find((t) => t.info.type === type && t.info.construction === undefined);
  if (!b) throw new Error(`The world has no finished ${type}`);
  return b;
};

/** Patch one building's snapshot, then open its panel. */
const openPatched =
  (type: string, change: (b: BuildingThing['info']) => void = () => undefined) =>
  async (d: UiDriver) => {
    const id = find(d, type).id;
    d.push((m) => {
      const b = m.production.buildings.find((x) => x.id === id);
      if (b) change(b);
    });
    d.select(find(d, type));
    await d.settle();
  };

/** The base game's types, with the eras mod's milestones: for the locked states. */
const ERA_TYPES: ExtensionTypeInfo[] = [
  ['storage-shed', 'Storage shed', 'rank-hamlet', { doorstepBonus: 6, bufferBonus: 2 }],
  ['porter-station', 'Porter station', 'rank-hamlet', { porters: 1 }],
  ['extra-workplace', 'Extra workplace', 'rank-village', { workers: 1 }],
  ['better-gear', 'Better gear', 'rank-town', { inputSavePercent: 20 }],
].map(([id, name, milestone, gives]) => ({
  id: id as string,
  name: name as string,
  milestone: milestone as string,
  cost: [
    { good: 'planks', amount: 2 },
    { good: 'bricks', amount: 2 },
  ],
  workers: 0,
  porters: 0,
  inputSavePercent: 0,
  doorstepBonus: 0,
  bufferBonus: 0,
  ...(gives as object),
}));

const FILES = ['ui/extensionView.ts', 'ui/playerUi.ts'];

export default stories('Building panel · Extensions', FILES, [
  ui('Workshop: none built yet', openPatched('mill'), {
    notes:
      'Two slots. Each type with the mill’s own name for it (Second millstone, Dressed stones), what it gives, its cost, and Build.',
  }),
  ui(
    'Workshop: goods not in stock',
    async (d) => {
      d.push((m) => {
        for (const x of m.logistics.depots)
          for (const g of ['bricks', 'iron']) {
            delete x.stock[g];
            delete x.incoming[g];
          }
      });
      await openPatched('mill')(d);
    },
    {
      notes:
        'No bricks or iron in the network: those costs show in red. Build still works: it waits for them.',
    },
  ),
  ui(
    'Being built: porters bring the goods',
    openPatched('mill', (b) => {
      b.freeSlots = 1;
      b.extending = {
        extension: 'extra-workplace',
        construction: 0,
        builders: 0,
        materials: { planks: { have: 2, need: 2 }, bricks: { have: 1, need: 3 }, iron: { have: 0, need: 1 } },
      };
    }),
    {
      notes:
        'Have/need per good (done ones green), Cancel beside it. The other types are greyed: one extension is built at a time.',
    },
  ),
  ui(
    'Being built: builder at work',
    openPatched('mill', (b) => {
      b.freeSlots = 1;
      b.extending = {
        extension: 'better-gear',
        construction: 60,
        builders: 1,
        materials: {
          planks: { have: 1, need: 1 },
          iron: { have: 2, need: 2 },
          leather: { have: 1, need: 1 },
        },
      };
    }),
    { notes: 'All goods there: the bar shows the builder’s progress.' },
  ),
  ui(
    'One built, one slot free',
    openPatched('mill', (b) => {
      b.extensions = ['extra-workplace'];
      b.freeSlots = 1;
      b.maxWorkers += 1;
    }),
    { notes: 'A tick and Remove for the built one; max workers is one higher.' },
  ),
  ui(
    'Both slots used',
    openPatched('mill', (b) => {
      b.extensions = ['extra-workplace', 'porter-station'];
      b.freeSlots = 0;
      b.maxWorkers += 1;
      b.stationPorters = 1;
    }),
    {
      notes:
        'The rest are greyed with "No free slot: remove one first" on hover. "Own porters 1" shows the porter station at work.',
    },
  ),
  ui(
    'Extraction building: replace',
    openPatched('woodcutter', (b) => {
      b.extensions = ['storage-shed'];
      b.freeSlots = 0;
    }),
    {
      notes:
        'One slot. With it taken, the other types offer Replace: the shed goes at once and the new one is paid in full. Better gear is not offered (no inputs).',
    },
  ),
  ui(
    'Locked by an era',
    openPatched('mill', () => undefined),
    {
      patch: (m) => (m.production.extensionsOpen = ['storage-shed', 'porter-station']),
      answers: { 'extension-types': ERA_TYPES },
      notes:
        'With the eras mod: Extra workplace and Better gear wait for a later era. The reason shows in red under the cost and the button is greyed.',
    },
  ),
]);
