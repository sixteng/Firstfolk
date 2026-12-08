import baseProduction from '@game/mod-base/production.json';
import { describe, expect, it } from 'vitest';
import { emptyData, mergeProduction, parseProduction, serializeProduction } from './data';
import { validateProduction } from './validate';

describe('production data', () => {
  it('reads the base game without problems or errors', () => {
    const { data, problems } = parseProduction(baseProduction);
    expect(problems).toEqual([]);
    const { issues, steps } = validateProduction(data, { maxChainSteps: 4 });
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
    // Iron ore, iron, tools: three steps.
    expect(steps.get('iron-ore')).toBe(1);
    expect(steps.get('tools')).toBe(3);
  });

  it('writes back what it read', () => {
    const { data } = parseProduction(baseProduction);
    expect(serializeProduction(data)).toEqual(baseProduction);
  });

  it('reports bad fields instead of throwing', () => {
    const { data, problems } = parseProduction({
      goods: [{ id: 'logs', spoilDays: 1.5 }, { name: 'no id' }],
      recipes: [{ id: 'r', building: 'b', inputs: [{ good: 'logs' }] }],
    });
    expect(data.goods).toHaveLength(1);
    expect(problems).toEqual([
      'goods[1] needs a text "id"',
      'good "logs": "spoilDays" must be a whole number',
      'recipe "r": inputs[0] must be a list of alternatives',
    ]);
  });

  it('lets later mods replace entries by id', () => {
    const base = parseProduction({
      goods: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    }).data;
    const mod = parseProduction({
      goods: [
        { id: 'b', name: 'Better B' },
        { id: 'c', name: 'C' },
      ],
    }).data;
    const merged = mergeProduction([base, emptyData(), mod]);
    expect(merged.goods.map((g) => g.name)).toEqual(['A', 'Better B', 'C']);
  });
});

describe('validateProduction', () => {
  const chain = (length: number) => {
    const goods = Array.from({ length }, (_, i) => ({ id: `g${i}` }));
    const recipes = goods.map((g, i) => ({
      id: g.id,
      building: 'shop',
      workTicks: 10,
      inputs: i === 0 ? [] : [[{ good: `g${i - 1}`, amount: 1 }]],
      outputs: [{ good: g.id, amount: 1 }],
    }));
    goods[length - 1] = { ...goods[length - 1]!, endUse: true } as never;
    return parseProduction({ goods, buildings: [{ id: 'shop', maxWorkers: 1 }], recipes }).data;
  };

  it('enforces the chain length cap, unless it is 0', () => {
    expect(validateProduction(chain(4), { maxChainSteps: 4 }).issues).toEqual([]);
    const issues = validateProduction(chain(5), { maxChainSteps: 4 }).issues;
    expect(issues).toEqual([
      {
        level: 'error',
        kind: 'good',
        id: 'g4',
        message: 'needs a chain of 5 steps, more than the limit of 4',
      },
    ]);
    expect(validateProduction(chain(5), { maxChainSteps: 0 }).issues).toEqual([]);
  });

  it('takes the shortest alternative when counting steps', () => {
    const data = chain(4);
    data.recipes[3]!.inputs[0]!.push({ good: 'g0', amount: 3 });
    expect(validateProduction(data, { maxChainSteps: 4 }).steps.get('g3')).toBe(2);
  });

  it('flags broken links, unused goods and loops with no way in', () => {
    const { data } = parseProduction({
      goods: [{ id: 'egg' }, { id: 'hen' }, { id: 'feather' }],
      buildings: [
        { id: 'coop', maxWorkers: 1 },
        { id: 'empty', maxWorkers: 0 },
      ],
      recipes: [
        {
          id: 'egg',
          building: 'coop',
          workTicks: 5,
          inputs: [[{ good: 'hen', amount: 1 }]],
          outputs: [{ good: 'egg', amount: 1 }],
        },
        {
          id: 'hen',
          building: 'coop',
          workTicks: 5,
          inputs: [[{ good: 'egg', amount: 1 }]],
          outputs: [{ good: 'hen', amount: 1 }],
        },
        { id: 'bad', building: 'barn', workTicks: 0, outputs: [{ good: 'milk', amount: 1 }] },
      ],
    });
    const messages = validateProduction(data, { maxChainSteps: 4 }).issues.map(
      (i) => `${i.level} ${i.kind} ${i.id}: ${i.message}`,
    );
    expect(messages).toEqual([
      'error recipe bad: unknown building "barn"',
      'error recipe bad: workTicks must be at least 1',
      'error recipe bad: outputs uses unknown good "milk"',
      'error building empty: maxWorkers must be at least 1',
      'warning building empty: no recipe uses this building',
      'warning good feather: nothing produces this good',
      'warning good feather: nothing uses this good',
      'warning good egg: only made in a loop with no way in',
      'warning good hen: only made in a loop with no way in',
    ]);
  });
});
