import { describe, expect, it } from 'vitest';
import base from '../../../mods/base/production.json';
import { deleteGood, renameGood } from './edits';
import { mergeMods, parseProduction, serializeProduction } from './format';
import type { ProductionData, Recipe } from './model';
import { emptyData } from './model';
import { calculateRatios } from './ratios';
import { analyse } from './validate';

const recipe = (id: string, inputs: string[][], outputs: string[], extra: Partial<Recipe> = {}): Recipe => ({
  id,
  building: 'b',
  workTicks: 600,
  inputs: inputs.map((slot) => slot.map((good) => ({ good, amount: 1 }))),
  outputs: outputs.map((good) => ({ good, amount: 1 })),
  byproducts: [],
  resource: '',
  season: '',
  ...extra,
});

function data(goods: string[], recipes: Recipe[]): ProductionData {
  return {
    ...emptyData(),
    goods: goods.map((id) => ({ id, name: id, group: '', endUse: false, spoilDays: 0 })),
    buildings: [
      {
        id: 'b',
        name: 'B',
        maxWorkers: 1,
        upgradeLevels: 0,
        workersPerLevel: 1,
        cost: [],
        buildTicks: 0,
        extraction: false,
        rations: false,
        noTools: false,
        unlock: 'inputs',
      },
    ],
    recipes,
  };
}

const messages = (d: ProductionData, cap = 4) =>
  analyse(d, { maxChainSteps: cap }).issues.map((i) => i.message);

describe('base mod data', () => {
  it('parses without problems and validates without errors', () => {
    const parsed = parseProduction(base);
    expect(parsed.problems).toEqual([]);
    const errors = analyse(parsed.data, { maxChainSteps: 4 }).issues.filter((i) => i.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('round-trips through the serializer unchanged', () => {
    expect(serializeProduction(parseProduction(base).data)).toEqual(base);
  });
});

describe('validation', () => {
  it('flags goods nothing makes and nothing uses', () => {
    const issues = messages(
      data(['a', 'b', 'orphan'], [recipe('ra', [], ['a']), recipe('rb', [['a']], ['b'])]),
    );
    expect(issues).toContain('Good "orphan": nothing produces this good');
    expect(issues).toContain('Good "b": nothing uses this good');
  });

  it('flags references to missing goods and buildings', () => {
    const d = data(['a'], [recipe('r', [['ghost']], ['a'], { building: 'nowhere' })]);
    const issues = messages(d);
    expect(issues).toContain('Recipe "r": inputs uses unknown good "ghost"');
    expect(issues).toContain('Recipe "r": unknown building "nowhere"');
  });

  it('finds a loop with no way in', () => {
    const d = data(['x', 'y'], [recipe('rx', [['y']], ['x']), recipe('ry', [['x']], ['y'])]);
    const result = analyse(d, { maxChainSteps: 4 });
    expect(result.loops).toEqual([['x', 'y']]);
    expect(result.issues.map((i) => i.message)).toContain('Loop with no way in: x → y');
  });

  it('accepts a loop that has a way in', () => {
    const d = data(
      ['seed', 'x', 'y'],
      [recipe('rs', [], ['seed']), recipe('rx', [['y', 'seed']], ['x']), recipe('ry', [['x']], ['y'])],
    );
    const result = analyse(d, { maxChainSteps: 4 });
    expect(result.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(result.goodSteps.get('y')).toBe(3);
    expect(result.recipeSteps.get('ry')).toBe(3);
  });

  it('flags chains over the cap', () => {
    const d = data(
      ['a', 'b', 'c'],
      [recipe('ra', [], ['a']), recipe('rb', [['a']], ['b']), recipe('rc', [['b']], ['c'])],
    );
    expect(messages(d, 2)).toContain('Good "c": needs a chain of 3 steps, more than the limit of 2');
    expect(messages(d, 3).some((m) => m.includes('more than the limit'))).toBe(false);
  });
});

describe('ratios', () => {
  it('counts buildings up the chain', () => {
    // a: 1 per 60 s with one worker. b takes 2 a per cycle.
    const d = data(['a', 'b'], [recipe('ra', [], ['a']), recipe('rb', [['a']], ['b'])]);
    d.recipes[1]!.inputs[0]![0]!.amount = 2;
    const result = calculateRatios(d, {
      target: 'b',
      perMinute: 3,
      speedBonus: 0,
      upgradeLevel: 0,
      recipeFor: {},
      alternative: {},
    });
    expect(result.totals.map((t) => [t.recipe.id, t.buildings])).toEqual([
      ['ra', 6],
      ['rb', 3],
    ]);
  });

  it('applies ration speed only to buildings that eat rations, and upgrade workers', () => {
    const d = data(['a'], [recipe('ra', [], ['a'])]);
    d.buildings[0] = { ...d.buildings[0]!, rations: true, upgradeLevels: 1, workersPerLevel: 1 };
    const result = calculateRatios(d, {
      target: 'a',
      perMinute: 5,
      speedBonus: 25,
      upgradeLevel: 1,
      recipeFor: {},
      alternative: {},
    });
    expect(result.root.buildings).toBe(2); // 2 workers × 1.25 = 2.5 per building
  });

  it('stops at loops instead of recursing forever', () => {
    const d = data(['x', 'y'], [recipe('rx', [['y']], ['x']), recipe('ry', [['x']], ['y'])]);
    const result = calculateRatios(d, {
      target: 'x',
      perMinute: 1,
      speedBonus: 0,
      upgradeLevel: 0,
      recipeFor: {},
      alternative: {},
    });
    expect(result.root.children[0]!.children[0]!.problem).toBe('loop');
  });
});

describe('edits and merging', () => {
  it('renames and deletes goods everywhere they are used', () => {
    const d = data(['a', 'b'], [recipe('rb', [['a', 'b']], ['b'])]);
    renameGood(d, 'a', 'ore');
    expect(d.recipes[0]!.inputs[0]!.map((x) => x.good)).toEqual(['ore', 'b']);
    deleteGood(d, 'b');
    expect(d.recipes[0]!.inputs).toEqual([[{ good: 'ore', amount: 1 }]]);
    expect(d.recipes[0]!.outputs).toEqual([]);
  });

  it('lets later mods replace entries by id', () => {
    const a = data(['x'], [recipe('rx', [], ['x'])]);
    const b = {
      ...emptyData(),
      goods: [{ id: 'x', name: 'Better X', group: '', endUse: false, spoilDays: 0 }],
    };
    const merged = mergeMods([
      { manifest: { id: 'base', version: '0' }, production: a, problems: [] },
      { manifest: { id: 'mod', version: '0' }, production: b, problems: [] },
    ]);
    expect(merged.data.goods[0]!.name).toBe('Better X');
    expect(merged.origin.get('good:x')).toBe('mod');
    expect(merged.origin.get('recipe:rx')).toBe('base');
  });
});
