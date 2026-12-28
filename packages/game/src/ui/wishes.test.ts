import { describe, expect, it } from 'vitest';
import { createWishes } from './wishes';

describe('+ and − while the game is paused', () => {
  const setup = (answer: number | null = 7) => {
    const sent: string[] = [];
    const wishes = createWishes(
      (line) => (sent.push(line), Promise.resolve(answer)),
      () => {},
    );
    return { sent, wishes };
  };

  it('counts three presses as three, though the game still shows the old number', async () => {
    const { sent, wishes } = setup();
    const key = 'merchant-trade cloth bread';
    for (let i = 0; i < 3; i++) {
      wishes.set(key, wishes.of(key, 0) + 1);
      await Promise.resolve();
    }
    expect(sent.at(-1)).toBe(`${key} 3`);
    expect(wishes.of(key, 0)).toBe(3);
    expect(wishes.of('workers 4', 2)).toBe(2);
  });

  it('shows the game’s number again once the order has run', async () => {
    const { wishes } = setup(7);
    wishes.set('workers 4', 3);
    await Promise.resolve();
    wishes.seen(7);
    expect(wishes.of('workers 4', 2)).toBe(3);
    wishes.seen(8);
    expect(wishes.of('workers 4', 2)).toBe(2);
  });

  it('forgets an order the game refused', async () => {
    const { wishes } = setup(null);
    wishes.set('workers 4', 3);
    await Promise.resolve();
    expect(wishes.of('workers 4', 2)).toBe(2);
  });
});
