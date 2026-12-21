import { describe, expect, it } from 'vitest';
import { lineCommand, settleLine } from './lineEditor';

const line = { min: 10, max: 20 };

describe('stock line editor', () => {
  it('moves the other end along to keep Min at or below Max', () => {
    expect(settleLine(line, { min: '30', max: '20' }, 'min')).toEqual({ min: 30, max: 30 });
    expect(settleLine(line, { min: '10', max: '4' }, 'max')).toEqual({ min: 4, max: 4 });
    expect(settleLine(line, { min: '12', max: '20' }, 'min')).toEqual({ min: 12, max: 20 });
  });

  it('puts an emptied box back, and takes whole amounts from 0 up', () => {
    expect(settleLine(line, { min: '', max: '20' }, 'min')).toEqual(line);
    expect(settleLine(line, { min: '10', max: ' ' }, 'max')).toEqual(line);
    expect(settleLine(line, { min: '-3', max: '20.9' }, 'min')).toEqual({ min: 0, max: 20 });
  });

  it('sends how far trade imports only when it is known', () => {
    expect(lineCommand('planks', 2, line)).toBe('line planks 10 20 2');
    expect(lineCommand('planks', 2, { ...line, toMax: false })).toBe('line planks 10 20 2 to-min');
    expect(lineCommand('planks', 0, { ...line, toMax: true })).toBe('line planks 10 20 0 to-max');
  });
});
