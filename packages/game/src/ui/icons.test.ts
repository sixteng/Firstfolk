import { describe, expect, it } from 'vitest';
import { iconUrl, preloadIcons } from './icons';

describe('icons', () => {
  it('preloading does nothing without browser image APIs and the file urls stay', async () => {
    const before = iconUrl('woodcutter');
    expect(before).toMatch(/woodcutter\.png/);
    const first = preloadIcons();
    expect(preloadIcons()).toBe(first);
    await expect(first).resolves.toBeUndefined();
    expect(iconUrl('woodcutter')).toBe(before);
    expect(iconUrl('no-such-building')).toBeUndefined();
  });
});
