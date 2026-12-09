import { offsetSteps, rotationOfDoor } from '@game/world';

/** Tiles a looks-only walk may search before it gives up. */
const MAX_SEARCH = 3000;

/**
 * Walks for settlers the simulation only counts (commuters, builders on their
 * way): the fewest steps between two buildings over land, round other
 * buildings and in and out by their doors, as the simulation's own walkers go.
 * Looks only: a path here never changes the game.
 */
export class TilePaths {
  private readonly cache = new Map<string, readonly [number, number][] | null>();
  private version = '';

  constructor(
    /** Can a settler stand on this tile (land, on the map)? */
    private readonly land: (col: number, row: number) => boolean,
    /** Footprint layer value: 0 open, 1..6 a building whose door is in direction value - 1, 7 a wall beside one. */
    private readonly footprint: (col: number, row: number) => number,
  ) {}

  /** The rotation (0..5) of the building on a tile, from its door; undefined if none stands there. */
  rotationAt(col: number, row: number): number | undefined {
    const v = this.footprint(col, row);
    return v >= 1 && v <= 6 ? rotationOfDoor(v - 1) : undefined;
  }

  /** Forget cached walks when buildings went up or came down. */
  setVersion(version: string): void {
    if (version === this.version) return;
    this.version = version;
    this.cache.clear();
  }

  /** Tiles from one tile to another, both included, or null if there is no way. */
  between(
    fromCol: number,
    fromRow: number,
    toCol: number,
    toRow: number,
  ): readonly [number, number][] | null {
    const key = `${fromCol},${fromRow}:${toCol},${toRow}`;
    if (this.cache.has(key)) return this.cache.get(key)!;
    const path = this.search(fromCol, fromRow, toCol, toRow);
    this.cache.set(key, path);
    return path;
  }

  /** May a walker step from one tile to its neighbour? Buildings only by their door. */
  private open(fc: number, fr: number, tc: number, tr: number): boolean {
    if (!this.land(tc, tr)) return false;
    const from = this.footprint(fc, fr);
    if (from >= 1 && from <= 6) {
      const [dc, dr] = offsetSteps(fr)[from - 1]!;
      if (fc + dc !== tc || fr + dr !== tr) return false;
    }
    const to = this.footprint(tc, tr);
    if (to > 6) return false; // a wall beside a building
    if (to > 0) {
      const [dc, dr] = offsetSteps(tr)[to - 1]!;
      if (tc + dc !== fc || tr + dr !== fr) return false;
    }
    return true;
  }

  private search(fc: number, fr: number, tc: number, tr: number): [number, number][] | null {
    const key = (c: number, r: number) => r * 65536 + c;
    const goal = key(tc, tr);
    const parent = new Map<number, number>([[key(fc, fr), -1]]);
    let frontier: [number, number][] = [[fc, fr]];
    while (frontier.length > 0 && parent.size < MAX_SEARCH) {
      const next: [number, number][] = [];
      for (const [c, r] of frontier) {
        if (key(c, r) === goal) {
          const out: [number, number][] = [];
          for (let k = goal; k !== -1; k = parent.get(k)!) out.push([k % 65536, Math.floor(k / 65536)]);
          return out.reverse();
        }
        for (const [dc, dr] of offsetSteps(r)) {
          const nc = c + dc;
          const nr = r + dr;
          const nk = key(nc, nr);
          if (nc < 0 || nr < 0 || parent.has(nk) || !this.open(c, r, nc, nr)) continue;
          parent.set(nk, key(c, r));
          next.push([nc, nr]);
        }
      }
      frontier = next;
    }
    return null;
  }
}
