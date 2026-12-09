import { offsetToWorld } from '@game/world';
import * as THREE from 'three/webgpu';
import { colourOf, modelPath, type AssetManifest, type GoodSpec, type ModelSpec } from '../assets';
import type { FrameSnapshot, ViewOverrides } from '../renderer';
import type { ModelLibrary } from './models';
import { PoolSet } from './pool';
import { FINISHED } from './soup';

const SQRT3 = 1.7320508075688772;
/** A porter's first step, before we have seen how fast they walk. */
const FIRST_STEP_MS = 700;

/** Small stable number per tile, for variety that never changes between frames or machines. */
export function tileHash(col: number, row: number): number {
  let h = (Math.imul(col, 73856093) ^ Math.imul(row, 19349663)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/** A porter's position right now. */
export interface Walking {
  x: number;
  y: number;
  z: number;
  good: number;
  id: number;
}

interface Walker {
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  start: number;
  duration: number;
  lastChange: number;
  col: number;
  row: number;
  good: number;
  yaw: number;
  seen: number;
}

/**
 * Buildings, houses, depots, workers, porters with what they carry, and
 * doorstep piles. Refilled from each snapshot; porters move smoothly between
 * the tiles the simulation reports.
 */
export class Entities {
  private readonly models: PoolSet;
  private readonly goods: PoolSet;
  private readonly walkers = new Map<number, Walker>();
  private frame: FrameSnapshot | null = null;
  private serial = 0;
  private readonly m = new THREE.Matrix4();
  private readonly m2 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly c = new THREE.Color();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private goodColours = new Map<string, THREE.Color>();

  constructor(
    scene: THREE.Scene,
    material: THREE.Material,
    private readonly lib: ModelLibrary,
    private readonly manifest: AssetManifest,
    /** Height of a tile's top in world units, 0 if not loaded. */
    private readonly tileTop: (col: number, row: number) => number,
  ) {
    this.models = new PoolSet(scene, material);
    this.goods = new PoolSet(scene, material, true);
  }

  goodSpec(id: string | undefined): GoodSpec {
    return (
      (id !== undefined ? this.manifest.goods[id] : undefined) ??
      this.manifest.goods['*'] ?? { shape: 'sack', colour: 'sack' }
    );
  }

  goodColour(id: string | undefined): THREE.Color {
    const key = id ?? '';
    let c = this.goodColours.get(key);
    if (!c) {
      c = new THREE.Color().setHex(colourOf(this.manifest, this.goodSpec(id).colour, 0xd8c38f));
      this.goodColours.set(key, c);
    }
    return c;
  }

  /** New snapshot: remember it and move porters towards their new tiles. */
  update(frame: FrameSnapshot, now: number): void {
    this.frame = frame;
    const porters = frame.porters;
    if (!porters) return;
    this.serial++;
    for (let i = 0; i + 3 < porters.length; i += 4) {
      const col = porters[i]!;
      const row = porters[i + 1]!;
      const good = porters[i + 2]!;
      const id = porters[i + 3]!;
      const p = offsetToWorld(col, row);
      let w = this.walkers.get(id);
      if (!w) {
        w = {
          fromX: p.x,
          fromZ: p.y,
          toX: p.x,
          toZ: p.y,
          start: now,
          duration: FIRST_STEP_MS,
          lastChange: now,
          col,
          row,
          good,
          yaw: 0,
          seen: this.serial,
        };
        this.walkers.set(id, w);
      } else if (w.col !== col || w.row !== row) {
        const t = Math.min(1, (now - w.start) / w.duration);
        w.fromX = w.fromX + (w.toX - w.fromX) * t;
        w.fromZ = w.fromZ + (w.toZ - w.fromZ) * t;
        w.toX = p.x;
        w.toZ = p.y;
        // A step takes about as long as the last one did.
        w.duration = Math.min(2000, Math.max(90, now - w.lastChange));
        w.start = now;
        w.lastChange = now;
        w.col = col;
        w.row = row;
      }
      w.good = good;
      w.seen = this.serial;
    }
    for (const [id, w] of this.walkers) if (w.seen !== this.serial) this.walkers.delete(id);
  }

  private place(col: number, row: number, dx = 0, dz = 0, yaw = 0, scale = 1): THREE.Matrix4 {
    const p = offsetToWorld(col, row);
    this.q.setFromAxisAngle(this.up, yaw);
    this.s.setScalar(scale);
    return this.m.compose(this.v.set(p.x + dx, this.tileTop(col, row), p.y + dz), this.q, this.s);
  }

  private modelFor(spec: ModelSpec, season: string, hash = 0) {
    return this.lib.spec(spec, season, hash);
  }

  /** Variant number of a spec at a tile: stable for the tile, so replays and every machine agree. */
  private variant(spec: ModelSpec, col: number, row: number): number {
    const n = spec.variants?.length ?? 1;
    return n > 1 ? tileHash(col, row) % n : 0;
  }

  /**
   * Refill every instance for this frame.
   * `map`: in the logistics map, models give way to marks (drawn elsewhere).
   */
  draw(now: number, season: string, overrides: ViewOverrides, map: boolean): void {
    const f = this.frame;
    const mf = this.manifest;
    this.models.begin();
    this.goods.begin();
    if (f && !map) {
      const progressOf = (construction: number | undefined) => {
        const pct = overrides.construction ?? construction;
        return pct === undefined || pct === null
          ? FINISHED
          : 0.02 + (Math.min(100, Math.max(0, pct)) / 100) * 5.98;
      };

      for (const b of f.buildings ?? []) {
        const spec = mf.buildings[b.type] ??
          mf.buildings['*'] ?? { placeholder: { shape: 'house' as const } };
        const v = this.variant(spec, b.col, b.row);
        const model = this.modelFor(spec, season, v);
        const yaw = ((tileHash(b.col, b.row) & 255) / 255 - 0.5) * 0.16;
        const progress = progressOf(b.construction);
        this.models
          .pool(`b:${b.type}:${v}`, model)
          .add(this.place(b.col, b.row, 0, 0, yaw), progress, b.working ? 1 : 0);
        if (b.working && progress >= FINISHED) {
          // A worker by the door, busy.
          const worker = this.modelFor(mf.worker, season);
          const h = tileHash(b.col, b.row);
          this.models
            .pool('worker', worker)
            .add(
              this.place(b.col, b.row, 0.75, 0.85, 0.6 + (h & 7) * 0.1),
              FINISHED,
              0,
              (h & 1023) * 0.01,
              0.35,
            );
        }
      }
      for (const h of f.houses ?? []) {
        const spec = h.quarters ? mf.quarters : (mf.buildings[`house-${h.level}`] ?? mf.house);
        const v = this.variant(spec, h.col, h.row);
        const yaw = ((tileHash(h.col, h.row) & 255) / 255 - 0.5) * 0.16;
        this.models
          .pool(h.quarters ? 'quarters' : `house-${h.level}:${v}`, this.modelFor(spec, season, v))
          .add(this.place(h.col, h.row, 0, 0, yaw), progressOf(undefined), h.residents > 0 ? 1 : 0);
      }
      for (const d of f.depots ?? []) {
        const spec = mf.buildings[`depot-${d.level}`] ?? mf.depot;
        const v = this.variant(spec, d.col, d.row);
        this.models
          .pool(`depot-${d.level}:${v}`, this.modelFor(spec, season, v))
          .add(this.place(d.col, d.row), progressOf(undefined), 1);
      }

      // Porters, smoothly between tiles, each carrying their good in front.
      const goods = f.goods ?? [];
      const porter = this.modelFor(mf.porter, season);
      const pool = this.models.pool('porter', porter);
      for (const [id, w] of this.walkers) {
        const t = Math.min(1, (now - w.start) / w.duration);
        const x = w.fromX + (w.toX - w.fromX) * t;
        const z = w.fromZ + (w.toZ - w.fromZ) * t;
        const dx = w.toX - w.fromX;
        const dz = w.toZ - w.fromZ;
        if (dx * dx + dz * dz > 1e-4) {
          const target = Math.atan2(dx, dz);
          let d = target - w.yaw;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          w.yaw += d * 0.25;
        }
        // Ground height: blend the two tiles' tops.
        const y0 = this.tileTop(w.col, w.row);
        const walking = now - w.lastChange < w.duration * 1.6 ? 1 : 0;
        this.q.setFromAxisAngle(this.up, w.yaw);
        this.s.setScalar(1);
        this.m.compose(this.v.set(x, y0, z), this.q, this.s);
        pool.add(this.m, FINISHED, 0, (id % 97) * 0.37, walking);
        if (w.good >= 0) {
          const gid = goods[w.good];
          const spec = this.goodSpec(gid);
          const gm = this.lib.good(spec.shape);
          this.m2.makeTranslation(0, mf.scale * 0.62, mf.scale * 0.3).premultiply(this.m);
          this.goods
            .pool(`g:${spec.shape}`, gm)
            .add(this.m2, FINISHED, 0, (id % 97) * 0.37, walking, this.goodColour(gid));
        }
      }

      // Doorstep piles: stacked goods, so a growing pile reads at a glance.
      const piles = f.piles;
      if (piles) {
        const slots = new Map<number, number>();
        for (let i = 0; i + 3 < piles.length; i += 4) {
          const col = piles[i]!;
          const row = piles[i + 1]!;
          const gid = goods[piles[i + 2]!];
          const amount = piles[i + 3]!;
          const key = row * 65536 + col;
          const slot = slots.get(key) ?? 0;
          slots.set(key, slot + 1);
          const spec = this.goodSpec(gid);
          const baseX = -0.95 + slot * 0.55;
          const baseZ = 0.95;
          const pileModel = spec.pile ? this.lib.plain(modelPath(mf, spec.pile, season), mf.scale) : null;
          if (pileModel) {
            const scale = 0.55 + Math.min(1, amount / 8) * 0.6;
            this.models
              .pool(`pile:${spec.pile}`, pileModel)
              .add(this.place(col, row, baseX, baseZ, 0.3, scale));
            continue;
          }
          const gm = this.lib.good(spec.shape);
          const gp = this.goods.pool(`g:${spec.shape}`, gm);
          const n = Math.min(amount, 12);
          for (let k = 0; k < n; k++) {
            const layer = Math.floor(k / 4);
            const cell = k % 4;
            const ox = baseX + ((cell & 1) - 0.5) * 0.3 * mf.scale * 1.6;
            const oz = baseZ + ((cell >> 1) - 0.5) * 0.22 * mf.scale * 1.6;
            this.place(col, row, ox, oz, (cell & 1) * 0.15);
            this.m.multiply(this.m2.makeTranslation(0, layer * 0.13 * mf.scale * 1.6, 0));
            gp.add(this.m, FINISHED, 0, 0, 0, this.goodColour(gid));
          }
        }
      }
    }
    this.models.end();
    this.goods.end();
  }

  /** Porter positions right now, for the logistics map: x, z, good index. */
  walkerPositions(now: number): Walking[] {
    const out: Walking[] = [];
    for (const [id, w] of this.walkers) {
      const t = Math.min(1, (now - w.start) / w.duration);
      out.push({
        x: w.fromX + (w.toX - w.fromX) * t,
        y: this.tileTop(w.col, w.row),
        z: w.fromZ + (w.toZ - w.fromZ) * t,
        good: w.good,
        id,
      });
    }
    return out;
  }

  get snapshot(): FrameSnapshot | null {
    return this.frame;
  }

  dispose(): void {
    this.models.dispose();
    this.goods.dispose();
  }
}

export { SQRT3 };
