import type { GlbPrimitive } from './glb';
import { packMotion, SAIL_TURNS_PER_SECOND, type HubMotion } from './life';

/** Parts with this disappear stage never go away. */
export const NEVER = 99;
/** Construction progress of a finished building, in stages. */
export const FINISHED = 6;

/**
 * A model as plain triangle arrays, ready for a BufferGeometry. Every vertex
 * carries its construction stage: `stage` is (appear, disappear, y) where the
 * part shows while appear < progress < disappear, and y (0..1, bottom to top
 * of the parts of its stage) lets a stage being built rise from the ground.
 */
export interface Soup {
  positions: Float32Array;
  normals: Float32Array;
  colours: Float32Array;
  stage: Float32Array;
  /**
   * 1 on windows that light up at night; 1 + strength (up to 2) on live fire
   * (_FIRE), which flickers while the building works. See FIRE_GLOW.
   */
  glow: Float32Array;
  /** Model height in world units. */
  height: number;
  /**
   * Moving parts, per vertex: the hub (x, y, z) and the motion packed by
   * `packMotion` (0 for parts that stay still). Absent when nothing moves.
   */
  spin?: Float32Array;
}

/** `glow` above this is live fire: glow - 1 is its strength. Windows are 0..1. */
export const FIRE_GLOW = 1.001;
/** Before the mill's art carried `_MOVE`, its sails were drawn at this stage. */
const SPIN_STAGE = 4.9;

/** Where a model's turning part turns: its hub and facing, in model units. */
export interface SpinHub {
  pos: readonly [number, number, number];
  yaw: number;
}

/**
 * What moves in a model: parts tagged `_MOVE = n` move as `hubs.get(n)`; a
 * model whose art has no `_MOVE` but names a `sail` hub turns its stage-4.9
 * parts about it (the mill before its art was migrated).
 */
export interface ModelMotion {
  hubs: Map<number, HubMotion>;
  sail?: SpinHub | undefined;
}

/** Collects triangles, then finishes them into a `Soup`. */
export class SoupBuilder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private col: number[] = [];
  private stg: number[] = [];
  private glw: number[] = [];

  /** One triangle: 9 positions, 9 normals (null: face normal), 9 colours. */
  tri(
    p: ArrayLike<number>,
    n: ArrayLike<number> | null,
    c: ArrayLike<number>,
    appear: number,
    disappear: number,
    glow = 0,
  ): void {
    for (let k = 0; k < 9; k++) this.pos.push(p[k]!);
    if (n) for (let k = 0; k < 9; k++) this.nrm.push(n[k]!);
    else {
      const ux = p[3]! - p[0]!;
      const uy = p[4]! - p[1]!;
      const uz = p[5]! - p[2]!;
      const vx = p[6]! - p[0]!;
      const vy = p[7]! - p[1]!;
      const vz = p[8]! - p[2]!;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      for (let k = 0; k < 3; k++) this.nrm.push(nx, ny, nz);
    }
    for (let k = 0; k < 9; k++) this.col.push(c[k]!);
    for (let k = 0; k < 3; k++) {
      this.stg.push(appear, disappear, p[k * 3 + 1]!);
      this.glw.push(glow);
    }
  }

  /** A quad from four corners (counter-clockwise seen from outside), one colour. */
  quad(
    a: number[],
    b: number[],
    c: number[],
    d: number[],
    rgb: number[],
    appear: number,
    disappear: number,
    glow = 0,
  ): void {
    const col = [...rgb, ...rgb, ...rgb];
    this.tri([...a, ...b, ...c], null, col, appear, disappear, glow);
    this.tri([...a, ...c, ...d], null, col, appear, disappear, glow);
  }

  /** An axis-aligned box. */
  box(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    rgb: number[],
    appear: number,
    disappear = NEVER,
    glow = 0,
  ): void {
    const q = (a: number[], b: number[], c: number[], d: number[]) =>
      this.quad(a, b, c, d, rgb, appear, disappear, glow);
    q([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]); // top
    q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); // south
    q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]); // north
    q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]); // east
    q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]); // west
  }

  get triangles(): number {
    return this.pos.length / 9;
  }

  finish(): Soup {
    // Rise heights per appear stage: 0 at the lowest part of the stage, 1 at the highest.
    const lo = new Map<number, number>();
    const hi = new Map<number, number>();
    let height = 0;
    for (let v = 0; v < this.stg.length / 3; v++) {
      const a = this.stg[v * 3]!;
      const y = this.stg[v * 3 + 2]!;
      lo.set(a, Math.min(lo.get(a) ?? Infinity, y));
      hi.set(a, Math.max(hi.get(a) ?? -Infinity, y));
      height = Math.max(height, y);
    }
    const stage = Float32Array.from(this.stg);
    for (let v = 0; v < stage.length / 3; v++) {
      const a = stage[v * 3]!;
      const span = hi.get(a)! - lo.get(a)!;
      stage[v * 3 + 2] = span > 1e-6 ? (stage[v * 3 + 2]! - lo.get(a)!) / span : 0;
    }
    return {
      positions: Float32Array.from(this.pos),
      normals: Float32Array.from(this.nrm),
      colours: Float32Array.from(this.col),
      stage,
      glow: Float32Array.from(this.glw),
      height,
    };
  }
}

const isWindow = (node: string) => /window/i.test(node);

/** Visit every triangle of some primitives, scaled. `first` is the triangle's first vertex index. */
function eachTriangle(
  prims: readonly GlbPrimitive[],
  scale: number,
  visit: (
    p: number[],
    n: number[] | null,
    c: number[],
    glow: number,
    prim: GlbPrimitive,
    first: number,
  ) => void,
): void {
  for (const prim of prims) {
    const count = prim.indices ? prim.indices.length : prim.positions.length / 3;
    const nodeGlow = isWindow(prim.node) ? 1 : 0;
    for (let t = 0; t < count; t += 3) {
      const p: number[] = [];
      const n: number[] | null = prim.normals ? [] : null;
      const c: number[] = [];
      const first = prim.indices ? prim.indices[t]! : t;
      const fire = prim.fire ? prim.fire[first]! : 0;
      const glow = fire > 0 ? 1 + Math.min(1, fire) : prim.emit ? prim.emit[first]! : nodeGlow;
      for (let k = 0; k < 3; k++) {
        const v = prim.indices ? prim.indices[t + k]! : t + k;
        p.push(
          prim.positions[v * 3]! * scale,
          prim.positions[v * 3 + 1]! * scale,
          prim.positions[v * 3 + 2]! * scale,
        );
        if (n) n.push(prim.normals![v * 3]!, prim.normals![v * 3 + 1]!, prim.normals![v * 3 + 2]!);
        if (prim.colours) c.push(prim.colours[v * 3]!, prim.colours[v * 3 + 1]!, prim.colours[v * 3 + 2]!);
        else c.push(0.8, 0.8, 0.8);
      }
      visit(p, n, c, glow, prim, first);
    }
  }
}

/** Art-spec stages run 0..5 with finished = 5; ours run one higher, so finished = 6. */
const SPEC_STAGE_OFFSET = 1;

/**
 * A single model. Parts are always shown, unless the export carries the art
 * spec's _STAGE/_UNTIL attributes: then a part shows while _STAGE <= progress
 * < _UNTIL, with no rise (the spec's fine stage steps are smooth already).
 */
export function soupFromGlb(prims: readonly GlbPrimitive[], scale: number, motion?: ModelMotion): Soup {
  const b = new SoupBuilder();
  const tagged: number[] = [];
  /** Per triangle: its `_MOVE` value. */
  const moves: number[] = [];
  let anyMove = false;
  eachTriangle(prims, scale, (p, n, c, glow, prim, first) => {
    const move = prim.move ? Math.round(prim.move[first]!) : 0;
    if (move > 0) anyMove = true;
    if (prim.stage) {
      // Spec stage 0 (stakes, a cleared plot) is there from the moment the site is staked out.
      const spec = prim.stage[first]!;
      const appear = spec <= 0 ? -1 : spec + SPEC_STAGE_OFFSET - 1e-3;
      const until = prim.until ? prim.until[first]! : NEVER;
      b.tri(p, n, c, appear, until >= NEVER - 1 ? NEVER : until + SPEC_STAGE_OFFSET - 1e-3, glow);
      tagged.push(b.triangles - 1);
    } else b.tri(p, n, c, 0, NEVER, glow);
    moves.push(move);
  });
  const soup = b.finish();
  // No rise for tagged parts: a rise height below 0 is never clipped.
  for (const t of tagged) for (let k = 0; k < 3; k++) soup.stage[(t * 3 + k) * 3 + 2] = -1;
  if (!motion) return soup;
  const spin = new Float32Array((soup.positions.length / 3) * 4);
  let any = false;
  const mark = (t: number, pos: readonly number[], packed: number) => {
    any = true;
    for (let k = 0; k < 3; k++) {
      const o = (t * 3 + k) * 4;
      spin[o] = pos[0]!;
      spin[o + 1] = pos[1]!;
      spin[o + 2] = pos[2]!;
      spin[o + 3] = packed;
    }
  };
  if (anyMove) {
    const packed = new Map<number, number>();
    for (const [n, h] of motion.hubs) packed.set(n, packMotion(h));
    moves.forEach((n, t) => {
      const h = n > 0 ? motion.hubs.get(n) : undefined;
      if (h) mark(t, h.pos, packed.get(n)!);
    });
  } else if (motion.sail) {
    const hub = motion.sail;
    const pos = [hub.pos[0] * scale, hub.pos[1] * scale, hub.pos[2] * scale];
    const packed = packMotion({
      motion: 'spin',
      yaw: hub.yaw,
      up: false,
      speed: SAIL_TURNS_PER_SECOND,
      amount: 0,
      phase: 0,
    });
    for (const t of tagged) {
      const stage = soup.stage[t * 9]! + 1e-3 - SPEC_STAGE_OFFSET;
      if (Math.abs(stage - SPIN_STAGE) <= 0.04) mark(t, pos, packed);
    }
  }
  if (any) soup.spin = spin;
  return soup;
}

/**
 * One model from the construction stage exports 0..5. A triangle found in
 * stages a..z (unbroken) appears at stage a and goes away after z, so the
 * stakes and scaffolding of early stages vanish as the building finishes.
 */
export function soupFromStages(stages: readonly (readonly GlbPrimitive[])[], scale: number): Soup {
  interface Run {
    from: number;
    to: number;
    p: number[];
    n: number[] | null;
    c: number[];
    glow: number;
  }
  const runs = new Map<string, Run[]>();
  stages.forEach((prims, s) => {
    const seen = new Map<string, number>();
    eachTriangle(prims, 1, (p, n, c, glow) => {
      let key = '';
      for (let k = 0; k < 9; k++) key += Math.round(p[k]! * 200) + ',';
      // The same triangle twice in one stage (coincident faces) counts as two.
      const dup = seen.get(key) ?? 0;
      seen.set(key, dup + 1);
      key += dup;
      const list = runs.get(key);
      const last = list?.[list.length - 1];
      if (last && last.to === s - 1) last.to = s;
      else {
        const run = { from: s, to: s, p, n, c, glow };
        if (list) list.push(run);
        else runs.set(key, [run]);
      }
    });
  });
  const b = new SoupBuilder();
  const last = stages.length - 1;
  for (const list of runs.values()) {
    for (const r of list) {
      const p = r.p.map((v) => v * scale);
      b.tri(p, r.n, r.c, r.from, r.to === last ? NEVER : r.to + 1, r.glow);
    }
  }
  return b.finish();
}
