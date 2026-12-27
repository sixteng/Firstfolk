import { describe, expect, it } from 'vitest';
import { needsText } from './unlockText';

const name = (g: string) =>
  ({
    'iron-ore': 'Iron ore',
    flour: 'Flour',
    water: 'Water',
    coal: 'Coal',
    firewood: 'Firewood',
    clay: 'Clay',
  })[g] ?? g;

describe('needsText', () => {
  it('says what a locked building lacks', () => {
    expect(needsText({ goods: [['flour'], ['water']] }, name)).toBe('Needs Flour and Water in a depot');
    expect(needsText({ goods: [['flour'], ['water'], ['coal', 'firewood']] }, name)).toBe(
      'Needs Flour, Water and Coal or Firewood in a depot',
    );
    expect(needsText({ deposit: 'iron-ore', hidden: true }, name)).toBe('Needs a known iron ore deposit');
    expect(needsText({ deposit: 'clay' }, name)).toBe('Needs a clay deposit near a depot');
    expect(needsText({ event: 'military' }, name)).toBe('Needs the Hamlet era (see Goals)');
    expect(needsText({}, name)).toBe('');
  });
});
