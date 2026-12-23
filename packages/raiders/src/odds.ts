import { blows } from './blows';

/** One side's fighters in a fight that may come. */
export interface OddsInput {
  /** Each soldier's strength in percent where the fight would be, and the wounds left before they die. */
  soldiers: readonly { strength: number; life: number }[];
  /** Raiders, the wounds they already have between them, the strength of one, and the wounds one takes. */
  raiders: number;
  hits: number;
  strength: number;
  wounds: number;
  /** They run once this many percent are down. */
  fleePercent: number;
}

const FIGHTS = 400;
const ROUNDS = 200;

/**
 * The chance (0..1) that the soldiers win, and how many of them fall on
 * average: the fight played many times over with the game's own blows. The
 * dice are the same every time, so the numbers don't flicker. For the player's
 * eyes only: never part of the simulation.
 */
export function odds(o: OddsInput): { win: number; fall: number } {
  if (o.soldiers.length === 0) return { win: 0, fall: 0 };
  if (o.raiders === 0) return { win: 1, fall: 0 };
  let x = 12345;
  const roll = (n: number) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return (x >>> 12) % n;
  };
  let won = 0;
  let fell = 0;
  for (let k = 0; k < FIGHTS; k++) {
    let us = o.soldiers.map((s) => ({ ...s }));
    let them = Array.from(
      { length: o.raiders },
      (_, i) => o.wounds - Math.floor(o.hits / o.raiders) - (i < o.hits % o.raiders ? 1 : 0),
    );
    for (let r = 0; r < ROUNDS; r++) {
      const b = blows(
        us.map((s) => s.strength),
        them.length,
        o.strength,
        roll,
      );
      us = us.map((s, i) => ({ ...s, life: s.life - b.soldiers[i]! })).filter((s) => s.life > 0);
      them = them.map((l, i) => l - b.raiders[i]!).filter((l) => l > 0);
      if (us.length === 0) break;
      if (them.length === 0 || (o.raiders - them.length) * 100 >= o.raiders * o.fleePercent) {
        won++;
        break;
      }
    }
    fell += o.soldiers.length - us.length;
  }
  return { win: won / FIGHTS, fall: fell / FIGHTS };
}
