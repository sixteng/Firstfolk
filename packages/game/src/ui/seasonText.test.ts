import { describe, expect, it } from 'vitest';
import { badSeasonNews } from './seasonText';

describe('bad seasons in words', () => {
  it('are told once, as they start, with no advice and no numbers', () => {
    expect(badSeasonNews(null, 'dry-summer')).toBe('A dry summer: the fields bear little.');
    expect(badSeasonNews(null, 'hard-winter')).toBe('A hard winter: homes burn far more fuel.');
    expect(badSeasonNews('hard-winter', 'hard-winter')).toBeNull();
    expect(badSeasonNews('dry-summer', null)).toBeNull();
    expect(badSeasonNews(null, null)).toBeNull();
  });
});
