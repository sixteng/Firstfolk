import * as THREE from 'three/webgpu';
import { INST_ITEM_SIZE } from './materials';
import type { Model } from './models';

/** Attributes that are per-instance and owned by one mesh's geometry; the rest are shared. */
const OWN_ATTRIBUTES = new Set(['inst', 'tint', 'ground']);

/**
 * Free a geometry that shares its vertex attributes with others: detach the
 * shared ones first, so disposing frees only the per-instance buffers.
 */
export function releaseGeometry(g: THREE.BufferGeometry): void {
  for (const name of Object.keys(g.attributes)) if (!OWN_ATTRIBUTES.has(name)) g.deleteAttribute(name);
  g.setIndex(null);
  g.dispose();
}

/**
 * Instances of one model, refilled whenever the game changes. Holds one
 * InstancedMesh that grows as needed and swaps geometry when a model loads.
 * The per-instance `inst` attribute feeds the model material.
 */
export class InstancePool {
  private mesh: THREE.InstancedMesh | null = null;
  private geometry: THREE.BufferGeometry | null = null;
  private source: Model | null = null;
  private capacity = 0;
  private inst = new Float32Array(0);
  private count = 0;
  visible = true;
  /** Whether its instances cast shadows. */
  castShadow = true;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly material: THREE.Material,
    private readonly coloured = false,
    private readonly renderOrder = 0,
  ) {}

  /** Start refilling with this model. */
  begin(model: Model, expected = 16): void {
    if (model !== this.source || expected > this.capacity)
      this.rebuild(model, Math.max(expected, this.capacity));
    this.count = 0;
  }

  private rebuild(model: Model, capacity: number): void {
    this.disposeMesh();
    const cap = Math.max(16, 1 << Math.ceil(Math.log2(Math.max(1, capacity))));
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(model.geometry.attributes)) g.setAttribute(name, attr);
    g.setIndex(model.geometry.index);
    this.inst = new Float32Array(cap * INST_ITEM_SIZE);
    const attr = new THREE.InstancedBufferAttribute(this.inst, INST_ITEM_SIZE);
    g.setAttribute('inst', attr);
    const mesh = new THREE.InstancedMesh(g, this.material, cap);
    if (this.coloured) mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    mesh.frustumCulled = false;
    mesh.castShadow = this.castShadow;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.renderOrder = this.renderOrder;
    this.scene.add(mesh);
    this.mesh = mesh;
    this.geometry = g;
    this.source = model;
    this.capacity = cap;
  }

  /** Add an instance. Grows the mesh if full (keeping what was added so far). */
  add(matrix: THREE.Matrix4, progress = 6, lit = 0, phase = 0, walking = 0, colour?: THREE.Color): void {
    if (!this.mesh || !this.source) return;
    if (this.count >= this.capacity) {
      const old = this.mesh;
      const oldInst = this.inst;
      const oldColours = old.instanceColor?.array;
      const n = this.count;
      const matrices = old.instanceMatrix.array.slice(0, n * 16);
      this.rebuild(this.source, this.capacity * 2);
      this.mesh.instanceMatrix.array.set(matrices);
      this.inst.set(oldInst.subarray(0, n * INST_ITEM_SIZE));
      if (oldColours && this.mesh.instanceColor)
        this.mesh.instanceColor.array.set(oldColours.slice(0, n * 3));
    }
    const i = this.count++;
    this.mesh.setMatrixAt(i, matrix);
    const o = i * INST_ITEM_SIZE;
    this.inst[o] = progress;
    this.inst[o + 1] = lit;
    this.inst[o + 2] = phase;
    this.inst[o + 3] = walking;
    if (this.coloured && colour) this.mesh.setColorAt(i, colour);
  }

  /** Finish refilling. */
  end(): void {
    if (!this.mesh || !this.geometry) return;
    this.mesh.count = this.count;
    this.mesh.visible = this.visible && this.count > 0;
    if (this.count === 0) return;
    this.upload(this.mesh.instanceMatrix);
    if (this.mesh.instanceColor) this.upload(this.mesh.instanceColor);
    this.upload(this.geometry.getAttribute('inst') as THREE.InstancedBufferAttribute);
  }

  /**
   * Send an attribute to the graphics card, once, and only the instances drawn.
   * Never mark these as DynamicDrawUsage: three then sends all of them again in
   * every pass of every frame, changed or not.
   */
  private upload(a: THREE.InstancedBufferAttribute): void {
    a.clearUpdateRanges();
    a.addUpdateRange(0, this.count * a.itemSize);
    a.needsUpdate = true;
  }

  get size(): number {
    return this.count;
  }

  setVisible(on: boolean): void {
    this.visible = on;
    if (this.mesh) this.mesh.visible = on && this.count > 0;
  }

  private disposeMesh(): void {
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    if (this.geometry) releaseGeometry(this.geometry);
    this.mesh = null;
    this.geometry = null;
  }

  dispose(): void {
    this.disposeMesh();
    this.source = null;
  }
}

/** Pools by key, created on first use; pools not used in a refill are emptied. */
export class PoolSet {
  private readonly pools = new Map<string, InstancePool>();
  private used = new Set<string>();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly material: THREE.Material,
    private readonly coloured = false,
  ) {}

  begin(): void {
    this.used.clear();
  }

  /** The pool for a key, started with the model on first use in this refill. `material` is for a key's first use. */
  pool(key: string, model: Model, castShadow = true, material = this.material): InstancePool {
    let pool = this.pools.get(key);
    if (!pool) {
      pool = new InstancePool(this.scene, material, this.coloured);
      pool.castShadow = castShadow;
      this.pools.set(key, pool);
    }
    if (!this.used.has(key)) {
      this.used.add(key);
      pool.begin(model);
    }
    return pool;
  }

  end(): void {
    for (const [key, pool] of this.pools) {
      if (!this.used.has(key)) pool.setVisible(false);
      else {
        pool.visible = this.visibleAll;
        pool.end();
      }
    }
  }

  private visibleAll = true;
  setVisible(on: boolean): void {
    this.visibleAll = on;
    for (const [key, pool] of this.pools) pool.setVisible(on && this.used.has(key));
  }

  dispose(): void {
    for (const pool of this.pools.values()) pool.dispose();
    this.pools.clear();
  }
}
