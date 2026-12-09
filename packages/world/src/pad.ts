import { offsetSteps } from './hex';

/** The ground a building pad is levelled into. Heights are integer height steps. */
export interface PadGround {
  height(col: number, row: number): number;
  setHeight(col: number, row: number, height: number): void;
  /** Tiles the pad leaves alone: off the map, water, another building's pad. */
  fixed(col: number, row: number): boolean;
}

/** The tiles one and two steps from a centre, each once, in a fixed order. */
function rings(col: number, row: number): { ring1: [number, number][]; ring2: [number, number][] } {
  const ring1: [number, number][] = [];
  const ring2: [number, number][] = [];
  const seen = new Set<string>([`${col},${row}`]);
  for (const [dc, dr] of offsetSteps(row)) {
    const c = col + dc;
    const r = row + dr;
    seen.add(`${c},${r}`);
    ring1.push([c, r]);
  }
  for (const [c1, r1] of ring1) {
    for (const [dc, dr] of offsetSteps(r1)) {
      const c = c1 + dc;
      const r = r1 + dr;
      const key = `${c},${r}`;
      if (seen.has(key)) continue;
      seen.add(key);
      ring2.push([c, r]);
    }
  }
  return { ring1, ring2 };
}

/**
 * Level the ground for a building on (col, row). The building and its six
 * neighbours (walls and door: the art is wider than a tile) become one flat
 * pad at the rounded average of their heights; the next ring out moves half
 * way towards the pad, so the pad meets the land without a cliff. Fixed tiles
 * keep their height and leave the average alone. Integer maths only, a fixed
 * tile order: the same ground always gives the same pad.
 * With `cliffStep`, the easing leaves cliffs alone and makes none: a tile at
 * a cliff edge keeps its height, others stay within that step of their
 * neighbours and of the pad (or keep their height if they can't). The pad
 * itself must not touch a cliff (World's build rules see to that), so
 * levelling never opens or closes a way.
 * Returns the pad height.
 */
export function levelPad(ground: PadGround, col: number, row: number, cliffStep?: number): number {
  const { ring1, ring2 } = rings(col, row);
  const pad: [number, number][] = [[col, row], ...ring1.filter(([c, r]) => !ground.fixed(c, r))];
  let sum = 0;
  for (const [c, r] of pad) sum += ground.height(c, r);
  const n = pad.length;
  // Rounded to the nearest step, halves up: floor((2·sum + n) / 2n), exact in integers.
  const level = Math.floor((2 * sum + n) / (2 * n));
  for (const [c, r] of pad) if (ground.height(c, r) !== level) ground.setHeight(c, r, level);
  for (const [c, r] of ring2) {
    if (ground.fixed(c, r)) continue;
    const h = ground.height(c, r);
    // Half the way to the pad, rounded towards the pad.
    let blended = level + Math.trunc((h - level) / 2);
    if (cliffStep !== undefined && blended !== h) {
      // A tile at a cliff edge keeps its height, so the cliff stays. Others stay
      // within a cliff step of the pad and of every open neighbour (as it stands now).
      let lo = level - cliffStep;
      let hi = level + cliffStep;
      for (const [dc, dr] of offsetSteps(r)) {
        if (ground.fixed(c + dc, r + dr)) continue; // water, off the map, another pad
        const nh = ground.height(c + dc, r + dr);
        if (Math.abs(nh - h) > cliffStep) lo = Infinity;
        lo = Math.max(lo, nh - cliffStep);
        hi = Math.min(hi, nh + cliffStep);
      }
      blended = lo > hi ? h : Math.min(hi, Math.max(lo, blended));
    }
    if (blended !== h) ground.setHeight(c, r, blended);
  }
  return level;
}
