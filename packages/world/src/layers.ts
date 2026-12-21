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
  /**
   * Filled by the map generator the first time a chunk is read or written.
   * Chunks that still hold exactly what the generator made are left out of the
   * hash, so which chunks a machine happens to have generated never matters.
   */
  generated?: boolean;
}

export interface DenseLayerSpec extends LayerSpec {
  type: LayerValueType;
  /** Value of tiles in chunks that were never written. */
  defaultValue?: number;
  /** A layer added after games were saved without it: the hash leaves it out until it is first written. */
  unhashedWhileEmpty?: boolean;
  /** Sent to the renderer with each chunk (in `WorldChunkData.layers`), for layers it draws. */
  shown?: boolean;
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
  /** Tile indices that hold a value, sorted. Not for generated layers: that would generate the whole map. */
  tiles(): number[];
  /** Tile indices in one chunk that hold a value, sorted. */
  tilesInChunk(index: number): number[];
}

export interface SparseLayerWriter extends SparseLayerReader {
  set(col: number, row: number, value: number): void;
  delete(col: number, row: number): void;
}

/** What LayerRegistry.saveState writes. */
export interface LayersSave {
  /** Generated chunks the game changed since generation. */
  changed: number[];
  dense: [id: string, chunks: [chunk: number, values: LayerArray][]][];
  /** Each chunk's tiles and values, flat: tile, value, tile, value… */
  sparse: [id: string, chunks: [chunk: number, flat: number[]][]][];
}

/** Index of the chunk holding a tile. */
export function chunkIndex(size: MapSize, col: number, row: number): number {
  return (row >> CHUNK_SHIFT) * size.widthChunks + (col >> CHUNK_SHIFT);
}

class DenseLayer implements DenseLayerWriter {
  readonly chunks: (LayerArray | null)[];
  private readonly ctor: (typeof ARRAY_TYPES)[LayerValueType];
  private readonly defaultValue: number;
  private readonly generated: boolean;

  constructor(
    readonly spec: DenseLayerSpec,
    private readonly registry: LayerRegistry,
  ) {
    this.chunks = new Array<LayerArray | null>(registry.size.widthChunks * registry.size.heightChunks).fill(
      null,
    );
    this.ctor = ARRAY_TYPES[spec.type];
    this.defaultValue = spec.defaultValue ?? 0;
    this.generated = spec.generated ?? false;
  }

  get id(): string {
    return this.spec.id;
  }

  get owner(): string {
    return this.spec.owner;
  }

  get(col: number, row: number): number {
    const index = chunkIndex(this.registry.size, col, row);
    if (this.generated) this.registry.ensureChunk(index);
    const c = this.chunks[index];
    if (!c) return this.defaultValue;
    return c[((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1))]!;
  }

  set(col: number, row: number, value: number): void {
    const index = chunkIndex(this.registry.size, col, row);
    if (this.generated) this.registry.ensureChunk(index);
    let c = this.chunks[index];
    if (!c) {
      c = new this.ctor(CHUNK_TILES);
      if (this.defaultValue !== 0) c.fill(this.defaultValue);
      this.chunks[index] = c;
    }
    c[((row & (CHUNK_SIZE - 1)) << CHUNK_SHIFT) | (col & (CHUNK_SIZE - 1))] = value;
    this.registry.changed(index, this.generated);
  }

  chunk(index: number): LayerArray | null {
    if (this.generated) this.registry.ensureChunk(index);
    return this.chunks[index] ?? null;
  }

  /** Saved by the registry (see LayerRegistry.saveState); a layer handle saves nothing itself. */
  saveState(): null {
    return null;
  }

  loadState(): void {}

  hash(h: Hasher): void {
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      if (c && !(this.generated && this.registry.isPristine(i))) h.u32(i).bytes(c);
    }
  }
}

class SparseLayer implements SparseLayerWriter {
  /** Per chunk: tile index → value. */
  readonly chunks = new Map<number, Map<number, number>>();
  private readonly generated: boolean;

  constructor(
    readonly spec: LayerSpec,
    private readonly registry: LayerRegistry,
  ) {
    this.generated = spec.generated ?? false;
  }

  get id(): string {
    return this.spec.id;
  }

  get owner(): string {
    return this.spec.owner;
  }

  private tileIndex(col: number, row: number): number {
    return row * this.registry.widthTiles + col;
  }

  private chunkOf(col: number, row: number): number {
    const index = chunkIndex(this.registry.size, col, row);
    if (this.generated) this.registry.ensureChunk(index);
    return index;
  }

  get(col: number, row: number): number | undefined {
    return this.chunks.get(this.chunkOf(col, row))?.get(this.tileIndex(col, row));
  }

  set(col: number, row: number, value: number): void {
    const index = this.chunkOf(col, row);
    let values = this.chunks.get(index);
    if (!values) {
      values = new Map();
      this.chunks.set(index, values);
    }
    values.set(this.tileIndex(col, row), value);
    this.registry.changed(index, this.generated);
  }

  delete(col: number, row: number): void {
    const index = this.chunkOf(col, row);
    const values = this.chunks.get(index);
    if (values?.delete(this.tileIndex(col, row))) {
      this.registry.changed(index, this.generated);
    }
  }

  saveState(): null {
    return null;
  }

  loadState(): void {}

  tiles(): number[] {
    if (this.generated) throw new Error(`Layer "${this.id}" is generated: read it per chunk`);
    const all: number[] = [];
    for (const values of this.chunks.values()) all.push(...values.keys());
    return all.sort((a, b) => a - b);
  }

  tilesInChunk(index: number): number[] {
    if (this.generated) this.registry.ensureChunk(index);
    return [...(this.chunks.get(index)?.keys() ?? [])].sort((a, b) => a - b);
  }

  hash(h: Hasher): void {
    const chunks = [...this.chunks.keys()]
      .filter((i) => !(this.generated && this.registry.isPristine(i)))
      .sort((a, b) => a - b);
    h.u32(chunks.length);
    for (const i of chunks) {
      const values = this.chunks.get(i)!;
      const tiles = [...values.keys()].sort((a, b) => a - b);
      h.u32(i).u32(tiles.length);
      for (const t of tiles) h.u32(t).i32(values.get(t)!);
    }
  }
}

/**
 * The map as a stack of typed layers. Each layer has exactly one owning module
 * (the only one holding its writer) and any module can read it.
 *
 * Generated layers are filled lazily, a chunk at a time, by the generator the
 * World module installs. Graph layers and the "can I build here" hook come
 * when a module needs them.
 */
export class LayerRegistry {
  readonly widthTiles: number;
  readonly heightTiles: number;
  private readonly dense = new Map<string, DenseLayer>();
  private readonly sparse = new Map<string, SparseLayer>();
  private readonly dirty = new Set<number>();
  private generator: ((chunk: number) => void) | null = null;
  /** 1 once a chunk has been generated. Not game state: generation is invisible to the hash. */
  private readonly generatedChunks: Uint8Array;
  /** 1 while a generated chunk still holds exactly what the generator made. */
  private readonly pristine: Uint8Array;
  private generating = false;

  constructor(readonly size: MapSize) {
    this.widthTiles = size.widthChunks * CHUNK_SIZE;
    this.heightTiles = size.heightChunks * CHUNK_SIZE;
    this.generatedChunks = new Uint8Array(size.widthChunks * size.heightChunks);
    this.pristine = new Uint8Array(size.widthChunks * size.heightChunks);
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

  /** Dense layers registered with `shown`, by id. */
  shownLayers(): DenseLayerReader[] {
    return [...this.dense.keys()]
      .sort()
      .map((id) => this.dense.get(id)!)
      .filter((layer) => layer.spec.shown);
  }

  sparseLayer(id: string): SparseLayerReader {
    const layer = this.sparse.get(id);
    if (!layer) throw new Error(`No sparse layer "${id}"`);
    return layer;
  }

  inBounds(col: number, row: number): boolean {
    return col >= 0 && row >= 0 && col < this.widthTiles && row < this.heightTiles;
  }

  /**
   * Install the function that fills generated layers for one chunk. It must be
   * a pure function of the seed, the settings and the chunk index.
   */
  setGenerator(generate: (chunk: number) => void): void {
    if (this.generator) throw new Error('The map already has a generator');
    this.generator = generate;
  }

  /** Generate a chunk if it hasn't been yet. Reads and writes of generated layers call this. */
  ensureChunk(chunk: number): void {
    if (!this.generator || this.generatedChunks[chunk]) return;
    this.generatedChunks[chunk] = 1;
    this.pristine[chunk] = 1;
    this.generating = true;
    try {
      this.generator(chunk);
    } finally {
      this.generating = false;
    }
  }

  /** True while a generated chunk is unchanged since generation. */
  isPristine(chunk: number): boolean {
    return this.pristine[chunk] === 1;
  }

  /** Generated chunks the game has changed since generation. For the dev console. */
  changedChunkCount(): number {
    let n = 0;
    for (let c = 0; c < this.pristine.length; c++) if (this.generatedChunks[c] && !this.pristine[c]) n++;
    return n;
  }

  /** @internal Called by layers when a tile changes. */
  changed(chunk: number, generatedLayer: boolean): void {
    if (this.generating) return;
    this.dirty.add(chunk);
    if (generatedLayer) this.pristine[chunk] = 0;
  }

  /** Chunks changed since the last call, sorted. For snapshots and cache rebuilds; not game state. */
  takeDirtyChunks(): number[] {
    const chunks = [...this.dirty].sort((a, b) => a - b);
    this.dirty.clear();
    return chunks;
  }

  /**
   * The layers for a save: every chunk except generated chunks the game never
   * changed, which the generator makes again exactly when they are next needed.
   * So a save holds the seed, the settings and only what changed.
   */
  saveState(): LayersSave {
    const keep = (chunk: number, generatedLayer: boolean) =>
      !generatedLayer || (this.generatedChunks[chunk] === 1 && this.pristine[chunk] === 0);
    const changed: number[] = [];
    for (let c = 0; c < this.pristine.length; c++)
      if (this.generatedChunks[c] && !this.pristine[c]) changed.push(c);
    const dense: LayersSave['dense'] = [];
    for (const id of [...this.dense.keys()].sort()) {
      const layer = this.dense.get(id)!;
      const chunks: [number, LayerArray][] = [];
      layer.chunks.forEach((data, c) => {
        if (data && keep(c, layer.spec.generated ?? false)) chunks.push([c, data]);
      });
      dense.push([id, chunks]);
    }
    const sparse: LayersSave['sparse'] = [];
    for (const id of [...this.sparse.keys()].sort()) {
      const layer = this.sparse.get(id)!;
      const chunks: [number, number[]][] = [];
      for (const c of [...layer.chunks.keys()].sort((a, b) => a - b)) {
        if (!keep(c, layer.spec.generated ?? false)) continue;
        const values = layer.chunks.get(c)!;
        // Insertion order kept: it is the order the layer hands tiles out in.
        const flat: number[] = [];
        for (const [tile, value] of values) flat.push(tile, value);
        chunks.push([c, flat]);
      }
      sparse.push([id, chunks]);
    }
    return { changed, dense, sparse };
  }

  /** Restore what `saveState` saved into a registry with the same layers. */
  loadState(data: unknown): void {
    const save = data as LayersSave;
    this.generatedChunks.fill(0);
    this.pristine.fill(0);
    this.dirty.clear();
    for (const c of save.changed) {
      this.generatedChunks[c] = 1;
      this.dirty.add(c);
    }
    for (const layer of this.dense.values()) layer.chunks.fill(null);
    for (const layer of this.sparse.values()) layer.chunks.clear();
    for (const [id, chunks] of save.dense) {
      const layer = this.dense.get(id);
      if (!layer) throw new Error(`The save has a layer "${id}" this game does not`);
      for (const [c, values] of chunks) {
        layer.chunks[c] = values;
        this.dirty.add(c);
      }
    }
    for (const [id, chunks] of save.sparse) {
      const layer = this.sparse.get(id);
      if (!layer) throw new Error(`The save has a layer "${id}" this game does not`);
      for (const [c, flat] of chunks) {
        const values = new Map<number, number>();
        for (let i = 0; i + 1 < flat.length; i += 2) values.set(flat[i]!, flat[i + 1]!);
        layer.chunks.set(c, values);
        this.dirty.add(c);
      }
    }
  }

  hash(h: Hasher): void {
    for (const id of [...this.dense.keys()].sort()) {
      const layer = this.dense.get(id)!;
      if (layer.spec.unhashedWhileEmpty && layer.chunks.every((c) => c === null)) continue;
      h.string(id);
      layer.hash(h);
    }
    for (const id of [...this.sparse.keys()].sort()) {
      h.string(id);
      this.sparse.get(id)!.hash(h);
    }
  }
}
