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
}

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
    out.push({
      type,
      x: s.pos[0],
      y: s.pos[1],
      z: s.pos[2],
      kind,
      rate: e.rate !== undefined && e.rate > 0 ? e.rate : 1,
      radius: e.radius !== undefined && e.radius > 0 ? e.radius : 1,
    });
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
}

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
    if (!m || !e || (e.motion !== 'spin' && e.motion !== 'pump')) continue;
    const s = sockets[name]!;
    out.set(Number(m[1]) + 1, {
      pos: [s.pos[0] * scale, s.pos[1] * scale, s.pos[2] * scale],
      motion: e.motion,
      yaw: s.yaw,
      up: e.axis === 'up',
      speed: e.speed ?? (e.motion === 'spin' ? 0.3 : 1),
      amount: (e.amount ?? 0.1) * scale,
      phase: e.phase ?? 0,
    });
  }
  return out;
}

/*
 * A motion packed into one float (the `spin` attribute's w, 0 = still), so
 * moving parts cost no vertex memory beyond what the mill's sails already used.
 * An integer below 2^24, exact in a float32:
 *   bits 0-6 axis yaw in 128ths of a turn, 7 axis up, 8 pump (else spin),
 *   9-14 speed in steps of SPEED_STEP, 15-20 pump travel in steps of AMOUNT_STEP,
 *   21-23 phase in eighths. Stored plus one.
 */
export const SPEED_STEP = 0.04;
export const AMOUNT_STEP = 0.01;
const TAU = Math.PI * 2;

const q = (v: number, step: number, max: number) => Math.min(max, Math.max(0, Math.round(v / step)));

export function packMotion(
  h: Pick<HubMotion, 'motion' | 'yaw' | 'up' | 'speed' | 'amount' | 'phase'>,
): number {
  const yaw = Math.round((((h.yaw % TAU) + TAU) % TAU) / (TAU / 128)) % 128;
  const phase = Math.round((((h.phase % 1) + 1) % 1) * 8) % 8;
  const code =
    yaw +
    (h.up ? 1 : 0) * 128 +
    (h.motion === 'pump' ? 1 : 0) * 256 +
    q(h.speed, SPEED_STEP, 63) * 512 +
    q(h.amount, AMOUNT_STEP, 63) * 32768 +
    phase * 2097152;
  return code + 1;
}

/** The inverse of packMotion, quantised. The shader does the same with floor and mod. */
export function unpackMotion(w: number): Omit<HubMotion, 'pos'> | null {
  if (w < 0.5) return null;
  const c = Math.round(w) - 1;
  const bits = (shift: number, n: number) => Math.floor(c / 2 ** shift) % 2 ** n;
  return {
    yaw: (bits(0, 7) / 128) * TAU,
    up: bits(7, 1) === 1,
    motion: bits(8, 1) === 1 ? 'pump' : 'spin',
    speed: bits(9, 6) * SPEED_STEP,
    amount: bits(15, 6) * AMOUNT_STEP,
    phase: bits(21, 3) / 8,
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
