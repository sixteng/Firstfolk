/**
 * "Alive" buildings, the plain-data half: which effects a model carries (from
 * its sockets and the art catalog's `effects`), how a moving part's motion is
 * packed into one vertex float, and how strongly each effect shows at a zoom.
 * No three.js here, so it can be tested on its own. See art/ASSET_SPEC.md, "Life effects".
 */
import type { LifeEffect, Socket } from '../assets';

export type SmokeKind = 'hearth' | 'soot' | 'steam';

/** How each smoke kind looks and moves. Sizes and heights in world units, life in seconds. */
export const SMOKE_KINDS: Record<SmokeKind, { puffs: number; life: number; rise: number; size: number }> = {
  hearth: { puffs: 4, life: 4.5, rise: 1.5, size: 0.19 },
  soot: { puffs: 6, life: 5.5, rise: 2.1, size: 0.26 },
  steam: { puffs: 3, life: 2.6, rise: 1.0, size: 0.21 },
};
export const SMOKE_KIND_INDEX: Record<SmokeKind, number> = { hearth: 0, soot: 1, steam: 2 };
/** Sparks per spark socket in one burst. */
export const SPARKS_PER_EMITTER = 5;

/** Smoke, a light pool or sparks at one socket of a model, in the model's own units. */
export interface Emitter {
  type: 'smoke' | 'glow' | 'spark';
  x: number;
  y: number;
  z: number;
  /** Smoke kind. */
  kind: SmokeKind;
  /** Smoke and spark rate (1 = the normal pace). */
  rate: number;
  /** Light pool radius in model units. */
  radius: number;
  /** A pool reaching past the footprint: only drawn where the ground around is level with the floor. */
  wide?: boolean;
}

/**
 * A glow higher than this is a light up on a platform, where a roof can hide
 * its pool: it also lights the ground round the foot of the tower.
 */
const LIFTED_GLOW = 1;
const LIFTED_GLOW_RADIUS = 1.5;

const NUMBERED = /^(smoke|glow|spark)_\d+$/;

/**
 * The height a light pool lies at. A glow over the building's footprint (half
 * sizes `hx`, `hz` in its own units) lights its floor, `base`, which is the
 * highest ground under it; one outside lights the ground where it is, so a
 * lantern by the door of a house on a slope lights the slope, not the air.
 */
export function poolFloor(
  e: { x: number; z: number },
  hx: number,
  hz: number,
  base: number,
  ground: number,
): number {
  return Math.abs(e.x) <= hx && Math.abs(e.z) <= hz ? base : ground;
}

/**
 * The effects a model variant carries: one per `smoke_<n>`, `glow_<n>` and
 * `spark_<n>` socket, with its settings from `effects` (defaults where the
 * catalog leaves them out). Sorted by socket name, so the order is stable.
 */
export function emittersOf(
  sockets: Record<string, Socket> | undefined,
  effects: Record<string, LifeEffect> | undefined,
): Emitter[] {
  if (!sockets) return [];
  const out: Emitter[] = [];
  for (const name of Object.keys(sockets).sort()) {
    if (!NUMBERED.test(name)) continue;
    const s = sockets[name]!;
    const e = effects?.[name] ?? {};
    const type = name.slice(0, name.indexOf('_')) as Emitter['type'];
    const kind: SmokeKind = e.kind && e.kind in SMOKE_KINDS ? e.kind : 'hearth';
    const emitter: Emitter = {
      type,
      x: s.pos[0],
      y: s.pos[1],
      z: s.pos[2],
      kind,
      rate: e.rate !== undefined && e.rate > 0 ? e.rate : 1,
      radius: e.radius !== undefined && e.radius > 0 ? e.radius : 1,
    };
    out.push(emitter);
    if (type === 'glow' && emitter.y > LIFTED_GLOW)
      out.push({ ...emitter, y: 0, radius: LIFTED_GLOW_RADIUS, wide: true });
  }
  return out;
}

/** A moving part's motion: where it turns or slides and how. */
export interface HubMotion {
  /** Hub position in model units (already scaled). */
  pos: [number, number, number];
  motion: 'spin' | 'pump';
  /** Facing of the hub socket: the axis is (sin yaw, 0, cos yaw), unless `up`. */
  yaw: number;
  /** The axis is straight up instead of the socket's facing. */
  up: boolean;
  /** Turns (spin) or cycles (pump) per second. */
  speed: number;
  /** Pump travel in model units. */
  amount: number;
  /** 0..1 offset into the cycle. */
  phase: number;
  /**
   * The part also turns about the model's vertical axis to undo the building's
   * yaw, so it faces the wind (WIND_YAW) whatever way the building is turned.
   * Spins only: a spin of speed 0 is a part that only faces the wind.
   */
  windward: boolean;
  /**
   * How far a windward part swings from side to side about its hub, in radians
   * (a flag; 0 = held still, like a mill's cap). The wind blows whether or not
   * the building works, so this does too.
   */
  sway: number;
}

/**
 * Where windward parts face, as a model yaw: 0 is the way the art faces at
 * turn 0 (towards the camera's side), so a mill reads as its art was drawn.
 */
export const WIND_YAW = 0;

/** What windward parts turn by, about the model's vertical axis, in a building turned by `yaw`. */
export const windwardTurn = (yaw: number) => WIND_YAW - yaw;

/**
 * A building's `inst.z` (see materials.ts): its yaw in [0, 2pi), plus `working`
 * (BUILDING_WORKING) while it works. Moving parts read the yaw back out of it.
 */
export function buildingInstZ(yaw: number, working: boolean): number {
  const turn = ((yaw % TAU) + TAU) % TAU;
  return (working ? BUILDING_WORKING : 0) + turn;
}

/** A working building's `inst.z`: this plus the building's yaw. An idle one's is its yaw alone. */
export const BUILDING_WORKING = 10;

/**
 * Moving parts of a variant by `_MOVE` value: `_MOVE = n` moves with socket
 * `hub_<n-1>` as `effects.hub_<n-1>` says. Hubs without a motion are left out.
 */
export function hubMotions(
  sockets: Record<string, Socket> | undefined,
  effects: Record<string, LifeEffect> | undefined,
  scale: number,
): Map<number, HubMotion> {
  const out = new Map<number, HubMotion>();
  if (!sockets || !effects) return out;
  for (const name of Object.keys(sockets).sort()) {
    const m = /^hub_(\d+)$/.exec(name);
    const e = effects[name];
    if (!m || !e || (e.motion !== 'spin' && e.motion !== 'pump' && e.motion !== 'windward')) continue;
    const s = sockets[name]!;
    const pos: [number, number, number] = [s.pos[0] * scale, s.pos[1] * scale, s.pos[2] * scale];
    // A windward hub only faces the wind: a spin that never turns.
    if (e.motion === 'windward') {
      out.set(Number(m[1]) + 1, {
        pos,
        motion: 'spin',
        yaw: s.yaw,
        up: false,
        speed: 0,
        amount: 0,
        phase: 0,
        windward: true,
        sway: e.sway ?? 0,
      });
      continue;
    }
    out.set(Number(m[1]) + 1, {
      pos,
      motion: e.motion,
      yaw: s.yaw,
      up: e.axis === 'up',
      speed: e.speed ?? (e.motion === 'spin' ? 0.3 : 1),
      amount: (e.amount ?? 0.1) * scale,
      phase: e.phase ?? 0,
      windward: e.motion === 'spin' && e.windward === true,
      sway: 0,
    });
  }
  return out;
}

/*
 * A motion packed into one float (the `spin` attribute's w, 0 = still), so
 * moving parts cost no vertex memory beyond what the mill's sails already used.
 * An integer below 2^24, exact in a float32:
 *   bits 0-6 axis yaw in 128ths of a turn, 7 axis up, 8 pump (else spin),
 *   9-14 speed in steps of SPEED_STEP, 15-20 pump travel in steps of AMOUNT_STEP
 *   (a spin has no travel: bit 15 marks it windward, 16-20 its sway in steps of SWAY_STEP), 21-23 phase in eighths. Stored plus one.
 */
export const SPEED_STEP = 0.04;
export const AMOUNT_STEP = 0.01;
export const SWAY_STEP = 0.02;
const TAU = Math.PI * 2;

const q = (v: number, step: number, max: number) => Math.min(max, Math.max(0, Math.round(v / step)));

export function packMotion(
  h: Pick<HubMotion, 'motion' | 'yaw' | 'up' | 'speed' | 'amount' | 'phase'> & {
    windward?: boolean;
    sway?: number;
  },
): number {
  const travel =
    h.motion === 'pump'
      ? q(h.amount, AMOUNT_STEP, 63)
      : h.windward
        ? 1 + 2 * q(h.sway ?? 0, SWAY_STEP, 31)
        : 0;
  const yaw = Math.round((((h.yaw % TAU) + TAU) % TAU) / (TAU / 128)) % 128;
  const phase = Math.round((((h.phase % 1) + 1) % 1) * 8) % 8;
  const code =
    yaw +
    (h.up ? 1 : 0) * 128 +
    (h.motion === 'pump' ? 1 : 0) * 256 +
    q(h.speed, SPEED_STEP, 63) * 512 +
    travel * 32768 +
    phase * 2097152;
  return code + 1;
}

/** The inverse of packMotion, quantised. The shader does the same with floor and mod. */
export function unpackMotion(w: number): Omit<HubMotion, 'pos'> | null {
  if (w < 0.5) return null;
  const c = Math.round(w) - 1;
  const bits = (shift: number, n: number) => Math.floor(c / 2 ** shift) % 2 ** n;
  const windward = bits(8, 1) === 0 && bits(15, 1) === 1;
  return {
    yaw: (bits(0, 7) / 128) * TAU,
    up: bits(7, 1) === 1,
    motion: bits(8, 1) === 1 ? 'pump' : 'spin',
    speed: bits(9, 6) * SPEED_STEP,
    amount: bits(8, 1) === 1 ? bits(15, 6) * AMOUNT_STEP : 0,
    phase: bits(21, 3) / 8,
    windward,
    sway: windward ? bits(16, 5) * SWAY_STEP : 0,
  };
}

/** The mill's sails before its art carries `_MOVE`: they turn this fast about `sail_hub`. */
export const SAIL_TURNS_PER_SECOND = 0.16;

/** Zoom bands (camera zoom; 1 shows 60 world units top to bottom). */
export const LIFE_ZOOM = {
  /** Sparks show from here in, fully from `sparksFull`. */
  sparks: 1.2,
  sparksFull: 1.6,
  /** Smoke and light pools fade in between these. Below `fade`, nothing (the logistics map is at 0.4). */
  fade: 0.45,
  full: 0.85,
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How strongly each effect shows at a zoom, 0..1. Nothing at the logistics map or map view. */
export function lifeLod(zoom: number): { smoke: number; pools: number; sparks: number } {
  const near = smooth(LIFE_ZOOM.fade, LIFE_ZOOM.full, zoom);
  return { smoke: near, pools: near, sparks: smooth(LIFE_ZOOM.sparks, LIFE_ZOOM.sparksFull, zoom) };
}

/**
 * At most `cap` of `count` items, nearest to (cx, cz) first: their indices in
 * ascending order. Everything when it fits. `weight(i)` is what item i costs
 * against the cap (smoke emitters cost their puffs).
 */
export function nearestFirst(
  count: number,
  cap: number,
  xs: ArrayLike<number>,
  zs: ArrayLike<number>,
  cx: number,
  cz: number,
  weight: (i: number) => number = () => 1,
): number[] {
  let total = 0;
  for (let i = 0; i < count; i++) total += weight(i);
  const all = Array.from({ length: count }, (_, i) => i);
  if (total <= cap) return all;
  const d = all.map((i) => (xs[i]! - cx) ** 2 + (zs[i]! - cz) ** 2);
  all.sort((a, b) => d[a]! - d[b]! || a - b);
  const out: number[] = [];
  let used = 0;
  for (const i of all) {
    const w = weight(i);
    if (used + w > cap) continue;
    used += w;
    out.push(i);
  }
  return out.sort((a, b) => a - b);
}
