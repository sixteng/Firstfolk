/**
 * Numbers the player just set with + and −, until the game has them. A paused
 * game takes orders only once it runs again: until then its snapshots show the
 * old number, and a second press would count from that one again.
 */
interface Wish {
  value: number;
  /** The tick the order runs at; Infinity while the game hasn't answered. */
  tick: number;
}

export interface Wishes {
  /** The number to show and count from: the player's last, else the game's. `key`: the order's console line without its number. */
  of(key: string, now: number): number;
  /** How many numbers the game doesn't have yet, and which: changes whenever one is set or forgotten. */
  count(): string;
  /** Note a number and send its order. */
  set(key: string, value: number): void;
  /** A snapshot of this tick came: forget the orders it already shows. */
  seen(tick: number): void;
}

/** `send` answers with the tick the order runs at, or null if it was refused. */
export function createWishes(send: (line: string) => Promise<number | null>, changed: () => void): Wishes {
  const wishes = new Map<string, Wish>();
  return {
    of: (key, now) => wishes.get(key)?.value ?? now,
    count: () => [...wishes].map(([key, w]) => `${key} ${w.value}`).join(),
    set(key, value) {
      const mine: Wish = { value, tick: Infinity };
      wishes.set(key, mine);
      void send(`${key} ${value}`).then((tick) => {
        if (tick !== null) mine.tick = tick;
        else if (wishes.get(key) === mine) wishes.delete(key);
        changed();
      });
      changed();
    },
    seen(tick) {
      for (const [key, w] of wishes) if (tick > w.tick) wishes.delete(key);
    },
  };
}
