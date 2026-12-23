import * as THREE from 'three/webgpu';
import type { AssetManifest, JobSpec } from '../assets';
import {
  placeholderSettlerMaterial,
  POSE_STAND,
  POSE_WALK,
  POSE_WORK,
  type SharedUniforms,
} from './materials';
import type { Lanterns } from './lanternEffects';
import {
  carriesLantern,
  freeHand,
  isWalk,
  lanternHand,
  PLACEHOLDER_HAND,
  settlerToWorld,
  underLoad,
} from './lanterns';
import type { Model, ModelLibrary } from './models';
import { InstancePool, type PoolSet } from './pool';
import { FINISHED } from './soup';
import { VatSettler, type VatFrame } from './vat';

/** One settler to draw this frame. */
export interface SettlerPose {
  x: number;
  y: number;
  z: number;
  /** Turn about y; 0 faces +z (south). */
  yaw: number;
  /** Animation clip: idle, walk, walk-carry, work, work-hammer. */
  clip: string;
  /** How far into the clip, in loops (only the fraction counts, except in a one-off clip: that ends at 1). */
  phase: number;
  /** A stable number for this settler: picks the body variant and prop variants. */
  look: number;
  /** Placeholder model while the animated settler isn't there: porter or worker. */
  role: 'porter' | 'worker';
  /** Good id carried in both hands. */
  good?: string;
  /** Prop ids from the manifest's `props`. */
  hat?: string;
  tool?: string;
  back?: string;
  /** Never carries a lantern at night: raiders come in the dark. */
  unlit?: boolean;
}

/**
 * How a job's worker looks at work: its work clip, hat, tool, and the good it
 * handles in that clip (the miller's sack), if the job names one.
 */
export function workDress(job: JobSpec): Pick<SettlerPose, 'clip' | 'hat' | 'tool' | 'back' | 'good'> {
  return {
    clip: job.work ?? 'work',
    ...(job.hat !== undefined ? { hat: job.hat } : {}),
    ...(job.tool !== undefined ? { tool: job.tool } : {}),
    ...(job.back !== undefined ? { back: job.back } : {}),
    ...(job.carry !== undefined ? { good: job.carry } : {}),
  };
}

/**
 * Loop timing when the bake doesn't give it. `units` is the stride: how far
 * the planted foot moves back over one loop, in the settler's own units, as
 * the bake's unitsPerLoop gives it (its feet measure about 0.25 and 0.21).
 */
const DEFAULT_LOOPS: Record<string, { seconds: number; units: number }> = {
  idle: { seconds: 2, units: 0 },
  walk: { seconds: 1, units: 0.26 },
  march: { seconds: 1, units: 0.26 },
  'walk-carry': { seconds: 1, units: 0.22 },
  work: { seconds: 1.25, units: 0 },
  'work-hammer': { seconds: 0.9, units: 0 },
};

/**
 * A clip's loop as drawn: the bake's (or the default) timing, with the stride
 * grown by the scale settlers are drawn at, so a walk advances one loop per
 * drawn stride and the feet keep to the ground.
 */
export function drawnLoop(
  baked: { seconds: number; units: number } | null,
  clip: string,
  scale: number,
): { seconds: number; units: number } {
  const fallback = DEFAULT_LOOPS[clip] ?? DEFAULT_LOOPS['idle']!;
  const seconds = baked?.seconds ?? fallback.seconds;
  // A bake without unitsPerLoop gives 0 for walks too: use the default stride.
  const units = baked && baked.units > 0 ? baked.units : fallback.units;
  return { seconds, units: units * scale };
}

/** Where in a walk clip a settler is after walking `distance` world units: one loop per stride. */
export function walkPhase(distance: number, units: number): number {
  return distance / Math.max(0.01, units);
}

/** How a carried good sits: logs go on the shoulder, along the way the settler walks. */
const SHOULDER = new THREE.Matrix4()
  .makeRotationY(Math.PI / 2)
  .premultiply(new THREE.Matrix4().makeRotationX(-0.12))
  .premultiply(new THREE.Matrix4().makeTranslation(0.09, 0, -0.11));

/**
 * Draws settlers: the art catalog's animated settler (vertex animation
 * textures, one draw per body variant) once it has loaded, placeholders with
 * a hand-made bob and bend until then or if it can't load. Hats, tools and
 * carried goods ride on the bake's per-frame sockets. Callers describe each
 * settler as a pose and never see which of the two draws it.
 */
export class Settlers {
  private vat: VatSettler | null = null;
  private vatPools: InstancePool[] = [];
  private readonly placeholderMaterial = placeholderSettlerMaterial();
  private readonly placeholders = new Map<string, InstancePool>();
  private readonly used = new Set<string>();
  private readonly m = new THREE.Matrix4();
  private readonly socket = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  /** Settlers are drawn larger than life, so they read among the buildings. */
  private readonly size: THREE.Vector3;
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly lib: ModelLibrary,
    private readonly manifest: AssetManifest,
    uniforms: SharedUniforms,
    url: (file: string) => string | null,
    /** Pools for props (hats, tools), drawn with the model material. */
    private readonly props: PoolSet,
    /** Draw a carried good with its bottom centre at this matrix. */
    private readonly drawGood: (matrix: THREE.Matrix4, good: string) => void,
    /** Where settlers out at night hang their lanterns, if anywhere. */
    private readonly lanterns: Lanterns | null = null,
  ) {
    this.size = new THREE.Vector3().setScalar(manifest.settlerScale ?? 1);
    this.loadHand = underLoad(manifest.settlerScale ?? 1);
    const vat = manifest.settler?.vat;
    if (vat) {
      lib.loading++;
      VatSettler.load(vat, url, uniforms, manifest.settlerScale ?? 1)
        .then((s) => {
          this.vat = s;
          // Each variant draws with its own textures.
          this.vatPools = s.variants.map((v) => new InstancePool(scene, v.material));
        })
        .catch((error: unknown) => {
          lib.failed.push(`${vat} (${error instanceof Error ? error.message : String(error)})`);
          console.warn('[renderer] animated settler failed to load, using placeholders', error);
        })
        .finally(() => {
          lib.loading--;
          lib.version++;
        });
    }
  }

  /** True once the animated settler is drawing. */
  get animated(): boolean {
    return this.vat !== null;
  }

  /** How long a clip's loop lasts in seconds, and how far a walk clip goes per loop in world units. */
  loop(clip: string): { seconds: number; units: number } {
    return drawnLoop(this.vat?.loop(clip) ?? null, clip, this.size.x);
  }

  /** Turn the hands' carry socket into where this good rides. */
  private carry(good: string, socket: THREE.Matrix4): THREE.Matrix4 {
    const spec = this.manifest.goods[good] ?? this.manifest.goods['*'];
    return spec?.shape === 'log' ? socket.multiply(SHOULDER) : socket;
  }

  begin(): void {
    this.used.clear();
    // The art's lantern, once its models have loaded; the stand-in until then.
    const lanterns = this.lanterns;
    if (lanterns && !lanterns.hasArt) {
      const files = this.manifest.props?.['lantern'] ?? [];
      const models = files.map((f) => this.lib.plain(f, 1));
      if (files.length > 0 && models.every((m) => m !== null))
        lanterns.useArt(models.map((m) => m!.geometry));
    }
    if (this.vat) this.vat.variants.forEach((v, i) => this.vatPools[i]!.begin(this.modelOf(v.geometry), 64));
  }

  private readonly vatModels = new Map<THREE.BufferGeometry, Model>();
  private modelOf(geometry: THREE.BufferGeometry): Model {
    let model = this.vatModels.get(geometry);
    if (!model) {
      model = { geometry, height: 0.5, final: true };
      this.vatModels.set(geometry, model);
    }
    return model;
  }

  add(p: SettlerPose): void {
    this.q.setFromAxisAngle(this.up, p.yaw);
    this.m.compose(this.v.set(p.x, p.y, p.z), this.q, this.size);
    if (this.vat) this.addAnimated(p);
    else this.addPlaceholder(p);
    if (!p.unlit && this.lanterns?.wants(p.x, p.z) && carriesLantern(p.role, p.clip)) this.addLantern(p);
  }

  private readonly hand = { x: 0, y: 0, z: 0 };
  private readonly lampFrame: VatFrame = { row0: 0, row1: 0, frac: 0 };
  /** Where the left hand holds a lantern under a load, from the `carry` socket (settler units). */
  private readonly loadHand: [number, number, number];

  /** The lantern in a hand: see lanternHand. */
  private addLantern(p: SettlerPose): void {
    const walking = isWalk(p.clip);
    let [hx, hy, hz] = PLACEHOLDER_HAND;
    const vat = this.vat;
    if (vat) {
      const variant = p.look % vat.variants.length;
      const hand = lanternHand(p.clip, p.good !== undefined, p.tool !== undefined);
      const h = this.hand;
      if (hand === 'carry') {
        if (!vat.socketPoint(variant, 'carry', vat.frame(p.clip, p.phase, this.lampFrame), h)) return;
        const [ox, oy, oz] = this.loadHand;
        [hx, hy, hz] = [h.x + ox, h.y + oy, h.z + oz];
      } else if (hand === 'tool') {
        if (!vat.socketPoint(variant, 'tool', vat.frame(p.clip, p.phase, this.lampFrame), h)) return;
        [hx, hy, hz] = [h.x, h.y, h.z];
      } else {
        // The left hand swings opposite the right while walking: half a loop on.
        if (
          !vat.socketPoint(
            variant,
            'tool',
            vat.frame(p.clip, walking ? p.phase + 0.5 : p.phase, this.lampFrame),
            h,
          )
        )
          return;
        [hx, hy, hz] = freeHand(h.x, h.y, h.z);
      }
    }
    settlerToWorld(hx, hy, hz, p.x, p.y, p.z, p.yaw, this.size.x, this.hand);
    const seed = ((p.look >>> 2) & 1023) / 1024;
    this.lanterns!.add(this.hand.x, this.hand.y, this.hand.z, p.y, p.yaw, seed, walking ? 1 : 0);
  }

  private addAnimated(p: SettlerPose): void {
    const vat = this.vat!;
    const variant = p.look % vat.variants.length;
    const frame: VatFrame = vat.frame(p.clip, p.phase);
    this.vatPools[variant]!.add(this.m, frame.row0, frame.row1, frame.frac, p.yaw);
    if (p.good !== undefined && vat.socket(variant, 'carry', frame, this.socket))
      this.drawGood(this.carry(p.good, this.socket).premultiply(this.m), p.good);
    for (const [prop, name] of [
      [p.hat, 'hat'],
      [p.tool, 'tool'],
      [p.back, 'back'],
    ] as const) {
      if (!prop) continue;
      const files = this.manifest.props?.[prop];
      if (!files || files.length === 0) continue;
      const file = files[(p.look >> 3) % files.length]!;
      const model = this.lib.plain(file, 1);
      if (!model || !vat.socket(variant, name, frame, this.socket)) continue;
      this.props.pool(`prop:${file}`, model).add(this.socket.premultiply(this.m), FINISHED);
    }
  }

  private addPlaceholder(p: SettlerPose): void {
    const spec = p.role === 'porter' ? this.manifest.porter : this.manifest.worker;
    const key = p.role;
    const model = this.lib.spec(spec, 'summer');
    let pool = this.placeholders.get(key);
    if (!pool) {
      pool = new InstancePool(this.scene, this.placeholderMaterial);
      this.placeholders.set(key, pool);
    }
    if (!this.used.has(key)) {
      this.used.add(key);
      pool.begin(model);
    }
    const pose = isWalk(p.clip)
      ? POSE_WALK
      : p.clip.startsWith('work') || p.clip === 'attack'
        ? POSE_WORK
        : POSE_STAND;
    pool.add(this.m, pose, p.phase - Math.floor(p.phase), p.yaw, 0);
    if (p.good !== undefined) {
      const s = this.manifest.scale;
      this.socket.makeTranslation(0, s * 0.62, s * 0.3).premultiply(this.m);
      this.drawGood(this.socket, p.good);
    }
  }

  end(): void {
    for (const pool of this.vatPools) pool.end();
    for (const [key, pool] of this.placeholders) {
      if (this.used.has(key)) pool.end();
      else pool.setVisible(false);
    }
    // Placeholders are hidden while the animated settler draws, and the other way round.
    for (const pool of this.vatPools) pool.setVisible(pool.size > 0);
  }

  setVisible(on: boolean): void {
    for (const pool of this.vatPools) pool.setVisible(on && pool.size > 0);
    for (const [key, pool] of this.placeholders) pool.setVisible(on && this.used.has(key));
  }

  dispose(): void {
    for (const pool of this.vatPools) pool.dispose();
    for (const pool of this.placeholders.values()) pool.dispose();
    this.placeholderMaterial.dispose();
    this.vat?.dispose();
  }
}
