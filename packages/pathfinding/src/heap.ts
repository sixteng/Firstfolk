/**
 * A binary min-heap of tiles keyed by an integer cost. Ties are broken by tile
 * index, so the pop order is a total order: the same on every machine no
 * matter how the heap is laid out inside.
 */
export class TileHeap {
  private keys: number[] = [];
  private tiles: number[] = [];

  get size(): number {
    return this.keys.length;
  }

  clear(): void {
    this.keys.length = 0;
    this.tiles.length = 0;
  }

  private less(i: number, j: number): boolean {
    const a = this.keys[i]!;
    const b = this.keys[j]!;
    return a < b || (a === b && this.tiles[i]! < this.tiles[j]!);
  }

  private swap(i: number, j: number): void {
    const k = this.keys[i]!;
    this.keys[i] = this.keys[j]!;
    this.keys[j] = k;
    const t = this.tiles[i]!;
    this.tiles[i] = this.tiles[j]!;
    this.tiles[j] = t;
  }

  push(key: number, tile: number): void {
    this.keys.push(key);
    this.tiles.push(tile);
    let i = this.keys.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  /** Key of the smallest entry. Only valid when size > 0. */
  peekKey(): number {
    return this.keys[0]!;
  }

  /** Remove the smallest entry and return its tile. */
  pop(): number {
    const tile = this.tiles[0]!;
    const lastKey = this.keys.pop()!;
    const lastTile = this.tiles.pop()!;
    const n = this.keys.length;
    if (n > 0) {
      this.keys[0] = lastKey;
      this.tiles[0] = lastTile;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < n && this.less(l, m)) m = l;
        if (r < n && this.less(r, m)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return tile;
  }
}
