import {
  attribute,
  clamp,
  cos,
  float,
  Fn,
  length,
  positionGeometry,
  select,
  sin,
  transformNormalToView,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { LANTERN, lanternLod, nearestWithin } from './lanterns';
import { Batch, type LifeView } from './lifeEffects';
import { flicker, type SharedUniforms } from './materials';
import { FIRE_GLOW } from './soup';
import { sharedUniform } from './uniforms';

/** Pools sit this far above the ground, so they don't fight it for depth. */
const POOL_LIFT = 0.035;
/** A walking settler's lantern swings this far either way, in radians, about this fast (radians per second). */
const SWING = 0.3;
const SWING_RATE = 6.3;
/** The stand-in drawn this much larger than its settler-unit size, so it reads at play zoom. */
const STAND_IN_SIZE = 1.5;

/**
 * The stand-in lantern until the art's own lands: a hanging iron cap, a warm
 * glass core (_FIRE, so it flickers like a hearth) and a base plate, 28
 * triangles. In settler units with the bail at the origin, hanging down:
 * the same attributes a catalog model has (position, normal, color, glow).
 */
export function standInLantern(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const glow: number[] = [];
  const iron = [0.09, 0.075, 0.06];
  const glass = [1.0, 0.78, 0.45];
  const tri = (a: number[], b: number[], c: number[], colour: number[], g: number) => {
    const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    for (const p of [a, b, c]) {
      pos.push(p[0]!, p[1]!, p[2]!);
      nrm.push(n[0]! / l, n[1]! / l, n[2]! / l);
      col.push(colour[0]!, colour[1]!, colour[2]!);
      glow.push(g);
    }
  };
  const box = (h: number, y0: number, y1: number, colour: number[], g: number) => {
    const c = [
      [-h, y0, -h],
      [h, y0, -h],
      [h, y0, h],
      [-h, y0, h],
      [-h, y1, -h],
      [h, y1, -h],
      [h, y1, h],
      [-h, y1, h],
    ] as const;
    const quad = (a: number, b: number, cc: number, d: number) => {
      tri([...c[a]], [...c[b]], [...c[cc]], colour, g);
      tri([...c[a]], [...c[cc]], [...c[d]], colour, g);
    };
    quad(0, 1, 2, 3); // bottom (faces down)
    quad(4, 7, 6, 5); // top
    quad(0, 4, 5, 1); // back (-z)
    quad(1, 5, 6, 2); // right (+x)
    quad(2, 6, 7, 3); // front (+z)
    quad(3, 7, 4, 0); // left (-x)
  };
  // The cap: a four-sided roof from the bail down to the glass.
  const top = [0, 0, 0];
  const r = 0.022;
  const eaves = [
    [-r, -0.028, -r],
    [r, -0.028, -r],
    [r, -0.028, r],
    [-r, -0.028, r],
  ];
  for (let k = 0; k < 4; k++) tri(top, eaves[(k + 1) % 4]!, eaves[k]!, iron, 0);
  box(0.016, -0.072, -0.028, glass, FIRE_GLOW + 1);
  box(0.021, -0.08, -0.072, iron, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1));
  return g;
}

/** A growable list of this frame's lanterns, in world space. */
class Lamps {
  x = new Float32Array(1024);
  y = new Float32Array(1024);
  z = new Float32Array(1024);
  ground = new Float32Array(1024);
  yaw = new Float32Array(1024);
  seed = new Float32Array(1024);
  swing = new Float32Array(1024);
  count = 0;
  push(x: number, y: number, z: number, ground: number, yaw: number, seed: number, swing: number): void {
    if (this.count === this.x.length) this.grow();
    const i = this.count++;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.ground[i] = ground;
    this.yaw[i] = yaw;
    this.seed[i] = seed;
    this.swing[i] = swing;
  }
  private grow(): void {
    const n = this.x.length * 2;
    const more = (a: Float32Array) => {
      const b = new Float32Array(n);
      b.set(a);
      return b;
    };
    this.x = more(this.x);
    this.y = more(this.y);
    this.z = more(this.z);
    this.ground = more(this.ground);
    this.yaw = more(this.yaw);
    this.seed = more(this.seed);
    this.swing = more(this.swing);
  }
}

/**
 * Lanterns settlers carry at night, as two instanced batches: the lanterns
 * (hanging from the free hand, swinging as they walk, the glass flickering
 * like a hearth) and a small warm light pool on the ground under each, the
 * nearest the view centre first within a cap. No lights. By day, at the
 * logistics map and far out, nothing is listed at all.
 */
export class Lanterns {
  /** One batch per lantern model (the art's variants, or the stand-in). */
  private meshes: Batch[];
  /** True once the art's lantern replaced the stand-in. */
  hasArt = false;
  private readonly pools: Batch;
  private readonly meshFade = sharedUniform(1);
  private readonly poolFade = sharedUniform(1);
  private readonly lamps = new Lamps();
  private view: LifeView = { cx: 0, cz: 0, hx: 0, hz: 0, zoom: 1 };
  private lod = { mesh: 0, pools: 0 };
  private on = false;
  private chosen = new Int32Array(1024);
  private scratch = new Float32Array(1024);
  private readonly counts = new Int32Array(8);
  /** Lanterns and their pools drawn last frame, for the debug views. */
  readonly stats = { lanterns: 0, pools: 0 };

  constructor(
    private readonly scene: THREE.Scene,
    private readonly u: SharedUniforms,
    /** Settlers' drawn scale: the lantern is in settler units. */
    private readonly scale: number,
  ) {
    this.meshes = [this.batch(standInLantern(), scale * STAND_IN_SIZE)];
    const disc = new THREE.PlaneGeometry(2, 2, 1, 1);
    disc.rotateX(-Math.PI / 2);
    this.pools = new Batch(scene, disc, this.poolMaterial(u), LANTERN.maxPools, ['lpool', 'lpoolB']);
    this.pools.mesh.renderOrder = 2;
  }

  private batch(geometry: THREE.BufferGeometry, scale: number): Batch {
    return new Batch(this.scene, geometry, this.lanternMaterial(this.u, scale), LANTERN.maxMeshes, [
      'lamp',
      'lampB',
    ]);
  }

  /**
   * Draw the art's lantern models (settler units, grip at the origin, hanging
   * down, glass marked _FIRE) instead of the stand-in: one batch per variant.
   */
  useArt(models: THREE.BufferGeometry[]): void {
    if (models.length === 0) return;
    for (const b of this.meshes) b.dispose(this.scene);
    this.meshes = models.map((m) => {
      // Our own geometry over the model's attributes: the batch adds its instance attributes to it.
      const g = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color', 'glow']) {
        const a = m.getAttribute(name);
        if (a) g.setAttribute(name, a);
      }
      if (m.index) g.setIndex(m.index);
      return this.batch(g, this.scale);
    });
    this.hasArt = true;
  }

  private lanternMaterial(u: SharedUniforms, scale: number): THREE.Material {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, metalness: 0 });
    const a = attribute('lamp', 'vec4'); // hand x, y, z, seed
    const b = attribute('lampB', 'vec4'); // yaw, swing (0..1)
    const g = positionGeometry;
    // Swing fore and aft about the hand, then turn with the settler.
    const sw = sin(u.seconds.mul(SWING_RATE).add(a.w.mul(40)))
      .mul(SWING)
      .mul(b.y);
    const cs = cos(sw);
    const ss = sin(sw);
    const swung = vec3(g.x, g.y.mul(cs).sub(g.z.mul(ss)), g.y.mul(ss).add(g.z.mul(cs)));
    const c = cos(b.x);
    const s = sin(b.x);
    const turn = (v: Node<'vec3'>) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
    m.positionNode = turn(swung).mul(this.meshFade.mul(scale)).add(a.xyz);
    m.normalNode = varying(transformNormalToView(turn(attribute('normal', 'vec3'))));
    const colour = attribute('color', 'vec3');
    const fire = select(attribute('glow', 'float').greaterThan(FIRE_GLOW), float(1), float(0));
    m.colorNode = vec4(colour, 1);
    // The glass glows warm and flickers; by day (and with life effects off) it is just glass.
    const lit = clamp(this.meshFade.mul(4), 0, 1).mul(u.night).mul(u.life);
    m.emissiveNode = vec3(1.0, 0.6, 0.22).mul(fire.mul(flicker(u.seconds, a.w)).mul(lit).mul(1.6));
    return m;
  }

  /** A small soft warm disc on the ground under a lantern, flickering with it. */
  private poolMaterial(u: SharedUniforms): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // Added light: fog must not add its own colour on top.
    m.fog = false;
    const a = attribute('lpool', 'vec4'); // x, y, z, radius
    const b = attribute('lpoolB', 'vec4'); // seed
    m.positionNode = vec3(positionGeometry.x.mul(a.w), 0, positionGeometry.z.mul(a.w)).add(a.xyz);
    const d = length(positionGeometry.xz);
    const fall = clamp(float(1).sub(d.mul(d)), 0, 1);
    const intensity = flicker(u.seconds, b.x).mul(this.poolFade).mul(u.life);
    m.colorNode = Fn(() =>
      vec4(vec3(1.0, 0.5, 0.17).mul(fall.mul(fall).mul(fall).mul(intensity).mul(0.3)), 1),
    )();
    return m;
  }

  /** Start listing lanterns for a frame seen from `view`. `on` false hides them. */
  begin(view: LifeView, on: boolean): void {
    this.view = view;
    this.lod = lanternLod(view.zoom, this.u.night.value);
    this.on = on && (this.lod.mesh > 0 || this.lod.pools > 0);
    this.lamps.count = 0;
  }

  /** Will a lantern at world (x, z) be drawn this frame? Ask before working out where the hand is. */
  wants(x: number, z: number): boolean {
    if (!this.on) return false;
    const v = this.view;
    return Math.abs(x - v.cx) < v.hx + 1 && Math.abs(z - v.cz) < v.hz + 1.5;
  }

  /** A lantern hanging from a hand at world (x, y, z) over ground at `ground`; `swing` 1 while walking. */
  add(x: number, y: number, z: number, ground: number, yaw: number, seed: number, swing: number): void {
    this.lamps.push(x, y, z, ground, yaw, seed, swing);
  }

  /** Choose what to draw (nearest the view centre first, within the caps) and upload it. */
  end(): void {
    const L = this.lamps;
    const v = this.view;
    if (this.chosen.length < L.count) {
      this.chosen = new Int32Array(L.x.length);
      this.scratch = new Float32Array(L.x.length);
    }
    let n = 0;
    const counts = this.counts.fill(0);
    const kinds = this.meshes.length;
    if (this.on && this.lod.mesh > 0) {
      n = nearestWithin(L.count, LANTERN.maxMeshes, L.x, L.z, v.cx, v.cz, this.chosen, this.scratch);
      for (let k = 0; k < n; k++) {
        const i = this.chosen[k]!;
        // The variant follows the settler: its seed.
        const which = Math.min(kinds - 1, Math.floor(L.seed[i]! * 7.31 * kinds) % kinds);
        const batch = this.meshes[which]!;
        const j = counts[which]!++;
        batch.put(0, j, L.x[i]!, L.y[i]!, L.z[i]!, L.seed[i]!);
        batch.put(1, j, L.yaw[i]!, L.swing[i]!, 0, 0);
      }
    }
    this.meshes.forEach((b, k) => b.finish(counts[k]!, counts[k]! > 0));
    this.meshFade.value = this.lod.mesh;
    this.stats.lanterns = n;

    let p = 0;
    if (this.on && this.lod.pools > 0) {
      p = nearestWithin(L.count, LANTERN.maxPools, L.x, L.z, v.cx, v.cz, this.chosen, this.scratch);
      for (let k = 0; k < p; k++) {
        const i = this.chosen[k]!;
        this.pools.put(0, k, L.x[i]!, L.ground[i]! + POOL_LIFT, L.z[i]!, LANTERN.poolRadius);
        this.pools.put(1, k, L.seed[i]!, 0, 0, 0);
      }
    }
    this.pools.finish(p, p > 0);
    this.poolFade.value = this.lod.pools;
    this.stats.pools = p;
  }

  dispose(): void {
    for (const b of this.meshes) b.dispose(this.scene);
    this.pools.dispose(this.scene);
  }
}
