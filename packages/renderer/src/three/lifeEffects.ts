import {
  attribute,
  clamp,
  cos,
  float,
  floor,
  fract,
  Fn,
  length,
  mix,
  positionGeometry,
  select,
  sin,
  smoothstep,
  vec3,
  vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { colourOf, type AssetManifest, type ModelSpec, type Socket } from '../assets';
import {
  emittersOf,
  poolFloor,
  lifeLod,
  nearestFirst,
  SMOKE_KIND_INDEX,
  SMOKE_KINDS,
  SPARKS_PER_EMITTER,
  type Emitter,
} from './life';
import { Lanterns } from './lanternEffects';
import { flicker, hash11, type SharedUniforms } from './materials';
import { sharedUniform } from './uniforms';

/** Most smoke puffs drawn at once; the emitters nearest the view centre get theirs first. */
export const MAX_PUFFS = 4000;
/** Most light pools and spark emitters drawn at once. */
export const MAX_POOLS = 1500;
export const MAX_SPARK_EMITTERS = 160;
/** Below this rate a smoke is a wisp: its puffs shrink with the rate, not only slow down. */
const WISP_RATE = 0.4;
/** Homes smoke a little thinner than workshops. */
const HOME_SMOKE = 0.8;
/** A wide pool isn't drawn where the ground drops further than this under it. */
const POOL_MAX_DROP = 0.35;
/** Pools sit this far above the floor, so they don't fight the ground for depth. */
const POOL_LIFT = 0.04;

/** The part of the ground the camera sees: centre and half sizes, in world units. */
export interface LifeView {
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  zoom: number;
}

/** Stable 0..1 per place, so an emitter's puffs and flicker keep their rhythm frame to frame. */
const seedAt = (x: number, z: number) => {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/** A growable list of candidate emitters for this frame, in world space. */
class Candidates {
  xs: number[] = [];
  ys: number[] = [];
  zs: number[] = [];
  a: number[] = [];
  b: number[] = [];
  c: number[] = [];
  count = 0;
  /** A running checksum of what was pushed, to tell whether this frame's list differs from the last. */
  sum = 0;
  clear(): void {
    this.count = 0;
    this.sum = 0;
  }
  push(x: number, y: number, z: number, a: number, b: number, c = 0): void {
    const i = this.count++;
    this.xs[i] = x;
    this.ys[i] = y;
    this.zs[i] = z;
    this.a[i] = a;
    this.b[i] = b;
    this.c[i] = c;
    this.sum = (this.sum * 1.000173 + x * 3.1 + y * 5.7 + z * 7.3 + a * 11.9 + b * 13.1 + c * 17.3) % 1e9;
  }
}

/** One instanced batch whose instances are placed by their own attributes, not matrices. */
export class Batch {
  readonly mesh: THREE.InstancedMesh;
  private readonly attrs: THREE.InstancedBufferAttribute[];
  private dirty = false;

  constructor(
    scene: THREE.Scene,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    readonly capacity: number,
    names: string[],
  ) {
    this.attrs = names.map((name) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      geometry.setAttribute(name, a);
      return a;
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Write instance i's attribute k; marks the batch for upload only if something changed. */
  set(k: number, i: number, x: number, y: number, z: number, w: number): void {
    const arr = this.attrs[k]!.array as Float32Array;
    const o = i * 4;
    if (arr[o] !== x || arr[o + 1] !== y || arr[o + 2] !== z || arr[o + 3] !== w) {
      arr[o] = x;
      arr[o + 1] = y;
      arr[o + 2] = z;
      arr[o + 3] = w;
      this.dirty = true;
    }
  }

  /** Write instance i's attribute k, no questions asked: for instances that move every frame. */
  put(k: number, i: number, x: number, y: number, z: number, w: number): void {
    const arr = this.attrs[k]!.array as Float32Array;
    const o = i * 4;
    arr[o] = x;
    arr[o + 1] = y;
    arr[o + 2] = z;
    arr[o + 3] = w;
    this.dirty = true;
  }

  finish(count: number, visible: boolean): void {
    if (count !== this.mesh.count) this.dirty = true;
    this.mesh.count = count;
    this.mesh.visible = visible && count > 0;
    // Upload only the instances drawn, not the whole capacity.
    if (this.dirty && count > 0)
      for (const a of this.attrs) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, count * 4);
        a.needsUpdate = true;
      }
    this.dirty = false;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/**
 * Smoke, light pools and sparks for every working building on the map, as
 * three instanced batches: no lights, no per-building particle systems. The
 * CPU only lists emitters (and uploads them only when the list changed); the
 * vertex shaders do the rising, drifting, flickering and bursting from the
 * clock and a per-emitter seed. Fire flicker and moving parts live in the
 * building material (materials.ts).
 */
export class LifeEffects {
  private readonly smoke: Batch;
  private readonly pools: Batch;
  private readonly sparks: Batch;
  private readonly smokeFade = sharedUniform(1);
  private readonly poolFade = sharedUniform(1);
  private readonly sparkFade = sharedUniform(1);
  /** Drift per second of a puff's life, in world units: one wind for the whole map. */
  private readonly wind = sharedUniform(new THREE.Vector3(0.5, 0, -0.22));
  private readonly cache = new WeakMap<Record<string, Socket>, Emitter[]>();
  private readonly smokeC = new Candidates();
  private readonly poolC = new Candidates();
  private readonly sparkC = new Candidates();
  private view: LifeView = { cx: 0, cz: 0, hx: 0, hz: 0, zoom: 1 };
  private lod = { smoke: 1, pools: 1, sparks: 1 };
  private on = true;
  private lastKey: number[] | null = null;
  /** Puffs, pools and spark emitters drawn last frame, for the debug views. */
  readonly stats = { smoke: 0, puffs: 0, pools: 0, sparks: 0 };
  /** Lanterns settlers carry at night; the settlers hand theirs in while they are drawn. */
  readonly lanterns: Lanterns;

  constructor(
    private readonly scene: THREE.Scene,
    u: SharedUniforms,
    manifest: AssetManifest,
    /** Ground height at world (x, z), for light pools outside a footprint. */
    private readonly ground: (x: number, z: number) => number,
  ) {
    this.lanterns = new Lanterns(scene, u, manifest.settlerScale ?? 1);
    const col = (name: string, fallback: number) => {
      const c = new THREE.Color().setHex(colourOf(manifest, name, fallback));
      return vec3(c.r, c.g, c.b) as Node<'vec3'>;
    };
    // Twenty faces with round normals: soft puffs, not stones.
    const puff = new THREE.IcosahedronGeometry(1, 0);
    puff.setAttribute('normal', puff.getAttribute('position').clone());
    this.smoke = new Batch(
      scene,
      puff,
      this.smokeMaterial(u, [col('smoke', 0xb9b4aa), col('smoke_soot', 0x5e5650), col('steam', 0xeef1f2)]),
      MAX_PUFFS,
      ['puff', 'puffB'],
    );
    const disc = new THREE.PlaneGeometry(2, 2, 1, 1);
    disc.rotateX(-Math.PI / 2);
    this.pools = new Batch(scene, disc, this.poolMaterial(u), MAX_POOLS, ['pool', 'poolB']);
    this.pools.mesh.renderOrder = 2;
    this.sparks = new Batch(
      scene,
      new THREE.OctahedronGeometry(1, 0),
      this.sparkMaterial(u),
      MAX_SPARK_EMITTERS * SPARKS_PER_EMITTER,
      ['spark', 'sparkB'],
    );
  }

  /** Puffs rise, drift with the wind, grow, then shrink to nothing: no transparency to sort. */
  private smokeMaterial(u: SharedUniforms, colours: Node<'vec3'>[]): THREE.Material {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
    const a = attribute('puff', 'vec4'); // x, y, z, seed
    const b = attribute('puffB', 'vec4'); // kind, rate, slot (i / puffs), strength
    const kind = b.x;
    const pick = (h: number, s: number, t: number) =>
      select(kind.lessThan(0.5), float(h), select(kind.lessThan(1.5), float(s), float(t)));
    const k = SMOKE_KINDS;
    const life = pick(k.hearth.life, k.soot.life, k.steam.life);
    const rise = pick(k.hearth.rise, k.soot.rise, k.steam.rise);
    const size = pick(k.hearth.size, k.soot.size, k.steam.size);
    const phase = fract(u.seconds.mul(b.y).div(life).add(b.z).add(a.w));
    const up = rise.mul(phase).mul(float(1.5).sub(phase.mul(0.5)));
    const wobble = sin(u.seconds.mul(0.8).add(a.w.mul(20)))
      .mul(0.06)
      .mul(phase);
    const drift = this.wind.mul(phase.mul(phase)).mul(life.mul(0.35));
    const grow = size
      .mul(float(0.5).add(phase.mul(1.2)))
      .mul(smoothstep(0, 0.12, phase))
      .mul(float(1).sub(smoothstep(0.6, 1, phase)))
      .mul(b.w)
      .mul(this.smokeFade);
    // A little squashed and turned per puff, so they don't read as one shape repeated.
    const turn = a.w.mul(6.28).add(b.z.mul(2.1));
    const g = positionGeometry;
    const shaped = vec3(
      g.x.mul(cos(turn)).add(g.z.mul(sin(turn))),
      g.y.mul(0.82),
      g.z.mul(cos(turn)).sub(g.x.mul(sin(turn))),
    );
    m.positionNode = shaped
      .mul(grow)
      .add(a.xyz)
      .add(vec3(drift.x.add(wobble), up, drift.z));
    const colour = select(
      kind.lessThan(0.5),
      colours[0]!,
      select(kind.lessThan(1.5), colours[1]!, colours[2]!),
    );
    // Lighter as it thins out (soot hardly), and dimmer at night: the night sky light
    // would otherwise turn every puff's round top pale, soot included.
    const thin = select(kind.lessThan(0.5).or(kind.greaterThan(1.5)), float(0.25), float(0.08));
    const tone = mix(colour, vec3(0.9, 0.9, 0.9), phase.mul(thin)).mul(float(1).sub(u.night.mul(0.4)));
    m.colorNode = vec4(tone, 1);
    // A little light of its own, so puffs read soft rather than as stones.
    m.emissiveNode = tone.mul(0.14);
    return m;
  }

  /** A soft warm disc on the ground, flickering with the fire, strongest at night. */
  private poolMaterial(u: SharedUniforms): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // Added light: fog must not add its own colour on top.
    m.fog = false;
    const a = attribute('pool', 'vec4'); // x, y, z, radius
    const b = attribute('poolB', 'vec4'); // seed, strength
    m.positionNode = vec3(positionGeometry.x.mul(a.w), 0, positionGeometry.z.mul(a.w)).add(a.xyz);
    const d = length(positionGeometry.xz);
    const fall = clamp(float(1).sub(d.mul(d)), 0, 1);
    const intensity = flicker(u.seconds, b.x)
      .mul(float(0.25).add(u.night.mul(0.75)))
      .mul(b.y)
      .mul(this.poolFade)
      .mul(u.life);
    m.colorNode = Fn(() => vec4(vec3(1.0, 0.5, 0.18).mul(fall.mul(fall).mul(intensity).mul(0.45)), 1))();
    return m;
  }

  /** Short random bursts of tiny bright specks, every one to three seconds per emitter. */
  private sparkMaterial(u: SharedUniforms): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial();
    const a = attribute('spark', 'vec4'); // x, y, z, seed
    const b = attribute('sparkB', 'vec4'); // index in the burst, rate
    const seed = a.w;
    // One to three seconds between bursts at rate 1; a higher rate bursts more often.
    const period = float(1)
      .add(hash11(seed.mul(17.1)).mul(2))
      .div(b.y);
    const tt = u.seconds.div(period).add(seed.mul(7));
    const burst = floor(tt);
    const local = fract(tt).mul(period);
    const h1 = hash11(burst.mul(1.37).add(seed.mul(91)).add(b.x.mul(3.1)));
    const h2 = hash11(h1.mul(7.7).add(0.3));
    const h3 = hash11(h2.mul(5.3).add(0.9));
    const fires = select(hash11(burst.mul(2.1).add(seed.mul(13))).greaterThan(0.3), float(1), float(0));
    const span = float(0.35).add(h3.mul(0.3));
    const alive = select(local.lessThan(span), float(1), float(0)).mul(fires);
    const angle = h1.mul(Math.PI * 2);
    const v = vec3(cos(angle).mul(h2).mul(0.7), float(1.1).add(h3.mul(0.9)), sin(angle).mul(h2).mul(0.7));
    const at = a.xyz.add(v.mul(local)).sub(vec3(0, local.mul(local).mul(2.6), 0));
    const size = float(0.04)
      .mul(float(1).sub(local.div(span)))
      .mul(alive)
      .mul(this.sparkFade)
      .mul(u.life);
    m.positionNode = positionGeometry.mul(size).add(at);
    m.colorNode = vec4(1.0, 0.78, 0.36, 1);
    return m;
  }

  /** Start listing emitters for a frame seen from `view`. `on` false hides everything; `lanterns` false just the lanterns. */
  begin(view: LifeView, on: boolean, lanterns = on): void {
    this.lanterns.begin(view, on && lanterns);
    this.view = view;
    this.on = on;
    this.lod = lifeLod(view.zoom);
    this.smokeC.clear();
    this.poolC.clear();
    this.sparkC.clear();
  }

  /**
   * A placed building, house, depot or HQ at world (x, z), turned by `yaw`, its
   * floor at `base`, its footprint `hx` by `hz` either side. `lit`: someone is in, so its fires and lanterns cast light
   * pools (and homes smoke). `working`: workshops smoke and spark. `home`: a
   * house, depot or HQ, which smokes while lit, a little thinner.
   */
  site(
    spec: ModelSpec,
    variant: number,
    x: number,
    z: number,
    yaw: number,
    base: number,
    hx: number,
    hz: number,
    lit: boolean,
    working: boolean,
    home: boolean,
  ): void {
    if ((!lit && !working) || !this.on) return;
    const sockets = spec.sockets?.[variant];
    if (!sockets) return;
    let list = this.cache.get(sockets);
    if (!list) {
      list = emittersOf(sockets, spec.effects);
      this.cache.set(sockets, list);
    }
    if (list.length === 0) return;
    const v = this.view;
    // Smoke rises a couple of units: keep emitters a little outside the view.
    if (Math.abs(x - v.cx) > v.hx + 3 || Math.abs(z - v.cz) > v.hz + 4) return;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (const e of list) {
      const wx = x + e.x * c + e.z * s;
      const wz = z + e.z * c - e.x * s;
      const wy = base + e.y;
      if (e.type === 'smoke') {
        if (this.lod.smoke > 0 && (home ? lit : working))
          this.smokeC.push(
            wx,
            wy,
            wz,
            SMOKE_KIND_INDEX[e.kind],
            (home ? HOME_SMOKE : 1) * Math.min(1, e.rate / WISP_RATE),
            e.rate,
          );
      } else if (e.type === 'glow') {
        if (this.lod.pools > 0 && lit && !(e.wide && this.fallsAway(wx, wz, e.radius, base))) {
          const floor = poolFloor(e, hx, hz, base, this.ground(wx, wz));
          this.poolC.push(wx, floor + e.y + POOL_LIFT, wz, e.radius, seedAt(wx, wz));
        }
      } else if (this.lod.sparks > 0 && working) this.sparkC.push(wx, wy, wz, seedAt(wx, wz), e.rate);
    }
  }

  /** Does the ground drop below a floor at `base` within `reach`? A flat pool there would hang in the air. */
  private fallsAway(x: number, z: number, reach: number, base: number): boolean {
    const low = base - POOL_MAX_DROP;
    return (
      this.ground(x - reach, z) < low ||
      this.ground(x + reach, z) < low ||
      this.ground(x, z - reach) < low ||
      this.ground(x, z + reach) < low
    );
  }

  /**
   * Choose what to draw (nearest the view centre first, within the caps) and
   * upload what changed. When the emitters, the view centre and the zoom bands
   * are as last frame, nothing is redone: the shaders animate on their own.
   */
  end(): void {
    this.lanterns.end();
    const v = this.view;
    const key = [
      this.smokeC.count,
      this.smokeC.sum,
      this.poolC.count,
      this.poolC.sum,
      this.sparkC.count,
      this.sparkC.sum,
      Math.round(v.cx * 2),
      Math.round(v.cz * 2),
      this.on ? 1 : 0,
      this.lod.smoke > 0 ? 1 : 0,
      this.lod.pools > 0 ? 1 : 0,
      this.lod.sparks > 0 ? 1 : 0,
    ];
    this.smokeFade.value = this.lod.smoke;
    this.poolFade.value = this.lod.pools;
    this.sparkFade.value = this.lod.sparks;
    if (this.lastKey && key.every((k, i) => k === this.lastKey![i])) return;
    this.lastKey = key;
    // Smoke: a = kind index, b = strength, c = rate.
    const sc = this.smokeC;
    const KINDS = ['hearth', 'soot', 'steam'] as const;
    const puffsOf = (i: number) => SMOKE_KINDS[KINDS[sc.a[i]!]!].puffs;
    let n = 0;
    const chosen = nearestFirst(sc.count, MAX_PUFFS, sc.xs, sc.zs, v.cx, v.cz, puffsOf);
    for (const i of chosen) {
      const kind = sc.a[i]!;
      const rate = sc.c[i]!;
      const puffs = puffsOf(i);
      const seed = seedAt(sc.xs[i]!, sc.zs[i]!);
      for (let k = 0; k < puffs; k++) {
        this.smoke.set(0, n, sc.xs[i]!, sc.ys[i]!, sc.zs[i]!, seed);
        this.smoke.set(1, n, kind, rate, k / puffs, sc.b[i]!);
        n++;
      }
    }
    this.smoke.finish(n, this.on && this.lod.smoke > 0);
    this.stats.smoke = chosen.length;
    this.stats.puffs = n;

    const pc = this.poolC;
    const pools = nearestFirst(pc.count, MAX_POOLS, pc.xs, pc.zs, v.cx, v.cz);
    pools.forEach((i, k) => {
      this.pools.set(0, k, pc.xs[i]!, pc.ys[i]!, pc.zs[i]!, pc.a[i]!);
      this.pools.set(1, k, pc.b[i]!, 1, 0, 0);
    });
    this.pools.finish(pools.length, this.on && this.lod.pools > 0);
    this.stats.pools = pools.length;

    const kc = this.sparkC;
    const sparks = nearestFirst(kc.count, MAX_SPARK_EMITTERS, kc.xs, kc.zs, v.cx, v.cz);
    let m = 0;
    for (const i of sparks) {
      for (let k = 0; k < SPARKS_PER_EMITTER; k++) {
        this.sparks.set(0, m, kc.xs[i]!, kc.ys[i]!, kc.zs[i]!, kc.a[i]!);
        this.sparks.set(1, m, k, kc.b[i]!, 0, 0);
        m++;
      }
    }
    this.sparks.finish(m, this.on && this.lod.sparks > 0);
    this.stats.sparks = sparks.length;
  }

  dispose(): void {
    this.lanterns.dispose();
    this.smoke.dispose(this.scene);
    this.pools.dispose(this.scene);
    this.sparks.dispose(this.scene);
  }
}
