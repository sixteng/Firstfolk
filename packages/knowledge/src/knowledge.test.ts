import baseMod from '@game/mod-base/mod.json';
import { defineModule, Simulation, type ConfigLayer } from '@game/sim';
import { timeModule } from '@game/time';
import { hexDistance, offsetSteps, offsetToAxial, worldModule, type WorldService } from '@game/world';
import { describe, expect, it } from 'vitest';
import {
  decodeFind,
  EMPTY,
  KNOWLEDGE_LAYER,
  knowledgeModule,
  type KnowledgeService,
  type KnowledgeSnapshot,
} from './index';

/** Reaches the services the way the resources module would. */
interface Probe {
  world: WorldService;
  knowledge: KnowledgeService;
  found: { kind: string; col: number; row: number }[];
}
const probe = defineModule<Probe, object>({
  id: 'probe',
  needs: ['world', 'knowledge'],
  defaults: {},
  init: (ctx) => ({ world: ctx.service('world'), knowledge: ctx.service('knowledge'), found: [] }),
  on: { 'deposit/found': (s, e) => void s.found.push(e) },
  hash: () => {},
});

const REACH = 6;

function makeSim(config: ConfigLayer = {}) {
  const sim = new Simulation({
    seed: 11,
    modules: [timeModule, worldModule, knowledgeModule, probe],
    config: [
      {
        world: { ...baseMod.config.world, widthChunks: 16, heightChunks: 16 },
        knowledge: baseMod.config.knowledge,
      },
      config,
    ],
  });
  const { world, knowledge, found } = sim.stateOf<Probe>('probe');
  return { sim, world, knowledge, found, layer: world.layers.denseLayer(KNOWLEDGE_LAYER) };
}

/** A mountain tile with a hidden deposit, and the kind there: the first one on the map, row by row. */
function hiddenDeposit(world: WorldService): { col: number; row: number; kind: number } {
  const mountain = world.terrainId('mountain');
  const terrain = world.layers.denseLayer('terrain');
  for (let row = 0; row < world.layers.heightTiles; row++) {
    for (let col = 0; col < world.layers.widthTiles; col++) {
      const d = world.deposit(col, row);
      if (d && world.hiddenDeposits[d.kind] && terrain.get(col, row) === mountain)
        return { col, row, kind: d.kind };
    }
  }
  throw new Error('No hidden deposit on the test map');
}

const kindMask = (world: WorldService, kind: number) => world.depositKinds.map((_, k) => k === kind);

describe('knowledge', () => {
  it("tells other modules about each find, by the deposit's name", () => {
    const { sim, world, found } = makeSim();
    const at = hiddenDeposit(world);
    sim.enqueue({
      tick: sim.tick,
      player: 0,
      type: 'knowledge/reveal',
      data: { col: at.col, row: at.row, radius: 0 },
    });
    sim.step();
    expect(found).toContainEqual({ kind: world.depositKinds[at.kind], col: at.col, row: at.row });
    expect(found.every((f) => world.hiddenDeposits[world.depositKinds.indexOf(f.kind)])).toBe(true);
  });

  it('hides coal, iron ore and salt but not stone or clay', () => {
    const { world } = makeSim();
    const hidden = world.depositKinds.filter((_, k) => world.hiddenDeposits[k]);
    expect(hidden.sort()).toEqual(['coal', 'iron-ore', 'salt']);
  });

  it('searches a whole area, finds every hidden deposit tile and nothing else', () => {
    const { world, knowledge, layer } = makeSim();
    const at = hiddenDeposit(world);
    const mask = kindMask(world, at.kind);
    expect(knowledge.knowsFind(0, mask, at.col, at.row, 2)).toBe(false);

    let digs = 0;
    while (knowledge.canProspect(0, at.col, at.row, REACH)) {
      knowledge.prospect(0, at.col, at.row, REACH);
      digs++;
      expect(digs).toBeLessThan(200);
    }
    const mountain = world.terrainId('mountain');
    const terrain = world.layers.denseLayer('terrain');
    const here = offsetToAxial(at.col, at.row);
    let tiles = 0;
    for (let row = at.row - REACH; row <= at.row + REACH; row++) {
      for (let col = at.col - REACH - 1; col <= at.col + REACH + 1; col++) {
        if (hexDistance(here, offsetToAxial(col, row)) > REACH) continue;
        const v = layer.get(col, row);
        if (terrain.get(col, row) !== mountain) continue;
        tiles++;
        // Searched, and the answer is the truth: no false negatives, no false finds.
        expect(v, `${col},${row}`).not.toBe(0);
        const d = world.deposit(col, row);
        const hidden = d !== null && world.hiddenDeposits[d.kind] === true;
        if (hidden) expect(decodeFind(v)?.kind).toBe(d.kind);
        else expect(v).toBe(EMPTY);
      }
    }
    // Each dig searches a tile and its neighbours: far fewer digs than tiles.
    expect(digs).toBeLessThan(tiles);
    expect(knowledge.knowsFind(0, mask, at.col, at.row, 2)).toBe(true);
    // A kind that is not hidden is always known; a hidden kind with no find nearby is not.
    const stone = world.depositKinds.indexOf('stone');
    expect(knowledge.knowsFind(0, kindMask(world, stone), 0, 0, 2)).toBe(true);
    expect(knowledge.knowsFind(0, mask, 0, 0, 2)).toBe(false);
  });

  it('follows the vein once something is found', () => {
    const { world, knowledge, sim, layer } = makeSim();
    const at = hiddenDeposit(world);
    let veinDigs = 0;
    for (let i = 0; i < 60 && knowledge.canProspect(0, at.col, at.row, REACH); i++) {
      const vein = unsearchedNextToFind(world, layer, at.col, at.row);
      knowledge.prospect(0, at.col, at.row, REACH);
      const snap = sim.snapshot().modules['knowledge'] as KnowledgeSnapshot;
      const dig = snap.digs[0]!.at;
      // While a find in reach has an unsearched neighbour, the dig goes next to a find.
      if (vein) {
        veinDigs++;
        expect(nextToFind(layer, dig.col, dig.row), `dig ${i} at ${dig.col},${dig.row}`).toBe(true);
      }
    }
    expect(veinDigs).toBeGreaterThan(0);
  });

  it('gives one size band to a whole deposit', () => {
    const { world, knowledge, layer } = makeSim();
    const at = hiddenDeposit(world);
    while (knowledge.canProspect(0, at.col, at.row, REACH)) knowledge.prospect(0, at.col, at.row, REACH);
    const band = decodeFind(layer.get(at.col, at.row))!.band;
    for (const [dc, dr] of offsetSteps(at.row)) {
      const f = decodeFind(layer.get(at.col + dc, at.row + dr));
      if (f && f.kind === at.kind) expect(f.band).toBe(band);
    }
  });

  it('measures a deposit with a deeper survey order', () => {
    const { sim, world, knowledge, layer } = makeSim();
    const at = hiddenDeposit(world);
    knowledge.prospect(0, at.col, at.row, REACH);
    expect(decodeFind(layer.get(at.col, at.row))?.surveyed).toBe(false);
    sim.enqueue({ tick: sim.tick, player: 0, type: 'knowledge/survey', data: { col: at.col, row: at.row } });
    sim.step();
    for (let i = 0; i < 4; i++) knowledge.prospect(0, at.col, at.row, REACH);
    expect(decodeFind(layer.get(at.col, at.row))?.surveyed).toBe(true);
    const snap = sim.snapshot().modules['knowledge'] as KnowledgeSnapshot;
    expect(snap.orders).toEqual([]);
    expect(snap.surveys).toHaveLength(1);
    const survey = snap.surveys[0]!;
    expect(survey.kind).toBe(world.depositKinds[at.kind]);
    expect(survey.total).toBeGreaterThan(0);
    expect(survey.best).not.toBeNull();
    expect(survey.bestReach).toBeGreaterThan(0);
    expect(survey.bestReach).toBeLessThanOrEqual(survey.total);
  });

  it('counts every deposit as known with hidden deposits off', () => {
    const { world, knowledge } = makeSim({ knowledge: { hiddenDeposits: false } });
    const at = hiddenDeposit(world);
    expect(knowledge.knowsFind(0, kindMask(world, at.kind), 0, 0, 2)).toBe(true);
  });

  it('keeps knowledge in the state hash and in saves', () => {
    const a = makeSim();
    const b = makeSim();
    const at = hiddenDeposit(a.world);
    expect(a.sim.hash()).toBe(b.sim.hash());
    a.knowledge.prospect(0, at.col, at.row, REACH);
    expect(a.sim.hash()).not.toBe(b.sim.hash());
    const saved = a.sim.saveState({});
    b.sim.loadState(saved, {});
    expect(b.sim.hash()).toBe(a.sim.hash());
    expect(b.layer.get(at.col, at.row)).toBe(a.layer.get(at.col, at.row));
  });
});

function nextToFind(layer: { get(c: number, r: number): number }, col: number, row: number) {
  return offsetSteps(row).some(([dc, dr]) => decodeFind(layer.get(col + dc, row + dr)) !== null);
}

/** Is there an unsearched mountain tile next to a find, within reach of the hut? */
function unsearchedNextToFind(
  world: WorldService,
  layer: { get(c: number, r: number): number },
  col: number,
  row: number,
): boolean {
  const mountain = world.terrainId('mountain');
  const terrain = world.layers.denseLayer('terrain');
  const here = offsetToAxial(col, row);
  for (let r = row - REACH; r <= row + REACH; r++) {
    for (let c = col - REACH - 1; c <= col + REACH + 1; c++) {
      if (hexDistance(here, offsetToAxial(c, r)) > REACH) continue;
      if (layer.get(c, r) !== 0 || terrain.get(c, r) !== mountain) continue;
      if (nextToFind(layer, c, r)) return true;
    }
  }
  return false;
}
