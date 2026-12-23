import { describe, expect, it } from 'vitest';
import { lineCommand, settleLine } from './lineEditor';

const line = { min: 10, max: 20, importTo: 'keep' as const };

describe('stock line editor', () => {
  it('lets either number be the higher one', () => {
    expect(settleLine(line, { min: '30', max: '20' })).toEqual({ min: 30, max: 20 });
    expect(settleLine(line, { min: '10', max: '4' })).toEqual({ min: 10, max: 4 });
  });

  it('puts an emptied box back, and takes whole amounts from 0 up', () => {
    expect(settleLine(line, { min: '', max: ' ' })).toEqual({ min: 10, max: 20 });
    expect(settleLine(line, { min: '-3', max: '20.9' })).toEqual({ min: 0, max: 20 });
  });

  it('sends how far trade imports, so a new number never changes it', () => {
    expect(lineCommand('planks', 2, line)).toBe('line planks 10 20 2 to-keep');
    expect(lineCommand('planks', 2, { ...line, importTo: 'nothing' })).toBe('line planks 10 20 2 to-nothing');
    expect(lineCommand('planks', 0, { ...line, importTo: 'make' })).toBe('line planks 10 20 0 to-make');
  });
});
