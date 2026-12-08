import type { Hasher } from '@game/sim';

export const CHUNK_SHIFT = 6;
export const CHUNK_SIZE = 1 << CHUNK_SHIFT; // 64
export const CHUNK_TILES = CHUNK_SIZE * CHUNK_SIZE;

export interface MapSize {
  widthChunks: number;
  heightChunks: number;
}

/** Integer element types only: layers live in the deterministic simulation. */
const ARRAY_TYPES = {
  u8: Uint8Array,
  i8: Int8Array,
  u16: Uint16Array,
  i16: Int16Array,
  u32: Uint32Array,
  i32: Int32Array,
};
export type LayerValueType = keyof typeof ARRAY_TYPES;
export type LayerArray = InstanceType<(typeof ARRAY_TYPES)[LayerValueType]>;

export interface LayerSpec {
  id: string;
  /** The one module allowed to write this layer. */
  owner: string;
}

export interface DenseLayerSpec extends LayerSpec {
  type: LayerValueType;
  /** Value of tiles in chunks that were never written. */
  defaultValue?: number;
}

/**
 * Read access to a dense layer: one number per tile, stored per chunk.
 * Any module may read any layer.
 */
export interface DenseLayerReader {
  readonly id: string;
  readonly owner: string;
  get(col: number, row: number): number;
  /** Raw chunk data, or null if the chunk was never written. Do not modify. */
  chunk(index: number): Readonly<LayerArray> | null;
}

/** Write access, held only by the owning module. */
export interface DenseLayerWriter extends DenseLayerReader {
  set(col: number, row: number, value: number): void;
}

export interface SparseLayerReader {
  readonly id: string;
  readonly owner: string;
  get(col: number, row: number): number | undefined;
  /** Tile indices that hold a value, sorted. */
  tiles(): number[];
}

export interface SparseLayerWriter extends SparseLayerReader {
  set(col: number, row: number, value: number): void;
  delete(col: number, row: number): void;
}

/** Index of the chunk holding a tile. */
export function chunkIndex(size: MapSize, col: number, row: number): number {
  return (row >> CHUNK_SHIFT) * size.widthChunks + (col >> CHUNK_SHIFT);
}

class DenseLayer implements DenseLayerWriter {
  readonly chunks: (LayerArray | null)[];
  private readonly ctor: (typeof ARRAY_TYPES)[LayerValueType];
  private readonly defaultValue: number;

  constructor(
    readonly spec: DenseLayerSpec,
    private readonly registry: LayerRegistry,
  ) {
    this.chunks = new Array<LayerArray | null>(registry.size.widthChunks * registry.size.heightChunks).fill(
      null,
    );
    this.ctor = ARRAY_TYPES[spec.type];
    this.defaultValue = spec.defaultValue ?? 0;
  }

  get id(): string {
    return this.spec.id;
  }

  get owner(): string {
    return this.spec.owner;
  }

  get(col: number, row: number): number {
    const c = this.chunks[chunkIndex(this.registry.size, col, row)];
    if (!c) return this.defaultValue;
    return c[((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1))]!;
  }

  set(col: number, row: number, value: number): void {
    const index = chunkIndex(this.registry.size, col, row);
    let c = this.chunks[index];
    if (!c) {
      c = new this.ctor(CHUNK_TILES);
      if (this.defaultValue !== 0) c.fill(this.defaultValue);
      this.chunks[index] = c;
    }
    c[((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1))] = value;
    this.registry.markDirty(index);
  }

  chunk(index: number): LayerArray | null {
    return this.chunks[index] ?? null;
  }

  hash(h: Hasher): void {
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      if (c) h.u32(i).bytes(c);
    }
  }
}

class SparseLayer implements SparseLayerWriter {
  private readonly values = new Map<number, number>();

  constructor(
    readonly spec: LayerSpec,
    private readonly registry: LayerRegistry,
  ) {}

  get id(): string {
    return this.spec.id;
  }

  get owner(): string {
    return this.spec.owner;
  }

  private tileIndex(col: number, row: number): number {
    return row * this.registry.widthTiles + col;
  }

  get(col: number, row: number): number | undefined {
    return this.values.get(this.tileIndex(col, row));
  }

  set(col: number, row: number, value: number): void {
    this.values.set(this.tileIndex(col, row), value);
    this.registry.markDirty(chunkIndex(this.registry.size, col, row));
  }

  delete(col: number, row: number): void {
    if (this.values.delete(this.tileIndex(col, row))) {
      this.registry.markDirty(chunkIndex(this.registry.size, col, row));
    }
  }

  tiles(): number[] {
    return [...this.values.keys()].sort((a, b) => a - b);
  }

  hash(h: Hasher): void {
    const tiles = this.tiles();
    h.u32(tiles.length);
    for (const t of tiles) h.u32(t).i32(this.values.get(t)!);
  }
}

/**
 * The map as a stack of typed layers. Each layer has exactly one owning module
 * (the only one holding its writer) and any module can read it.
 *
 * Graph layers and the "can I build here" / chunk-generated hooks come when a
 * module needs them.
 */
export class LayerRegistry {
  readonly widthTiles: number;
  readonly heightTiles: number;
  private readonly dense = new Map<string, DenseLayer>();
  private readonly sparse = new Map<string, SparseLayer>();
  private readonly dirty = new Set<number>();

  constructor(readonly size: MapSize) {
    this.widthTiles = size.widthChunks * CHUNK_SIZE;
    this.heightTiles = size.heightChunks * CHUNK_SIZE;
  }

  private checkFree(id: string): void {
    if (this.dense.has(id) || this.sparse.has(id)) throw new Error(`Layer "${id}" is already registered`);
  }

  registerDense(spec: DenseLayerSpec): DenseLayerWriter {
    this.checkFree(spec.id);
    const layer = new DenseLayer(spec, this);
    this.dense.set(spec.id, layer);
    return layer;
  }

  registerSparse(spec: LayerSpec): SparseLayerWriter {
    this.checkFree(spec.id);
    const layer = new SparseLayer(spec, this);
    this.sparse.set(spec.id, layer);
    return layer;
  }

  denseLayer(id: string): DenseLayerReader {
    const layer = this.dense.get(id);
    if (!layer) throw new Error(`No dense layer "${id}"`);
    return layer;
  }

  sparseLayer(id: string): SparseLayerReader {
    const layer = this.sparse.get(id);
    if (!layer) throw new Error(`No sparse layer "${id}"`);
    return layer;
  }

  inBounds(col: number, row: number): boolean {
    return col >= 0 && row >= 0 && col < this.widthTiles && row < this.heightTiles;
  }

  /** @internal Called by layers when a tile changes. */
  markDirty(chunk: number): void {
    this.dirty.add(chunk);
  }

  /** Chunks changed since the last call, sorted. For snapshots and cache rebuilds; not game state. */
  takeDirtyChunks(): number[] {
    const chunks = [...this.dirty].sort((a, b) => a - b);
    this.dirty.clear();
    return chunks;
  }

  hash(h: Hasher): void {
    for (const id of [...this.dense.keys()].sort()) {
      h.string(id);
      this.dense.get(id)!.hash(h);
    }
    for (const id of [...this.sparse.keys()].sort()) {
      h.string(id);
      this.sparse.get(id)!.hash(h);
    }
  }
}
