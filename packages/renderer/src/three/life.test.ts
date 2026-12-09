import { describe, expect, it } from 'vitest';
import type { Socket } from '../assets';
import { parseGlb } from './glb';
import {
  emittersOf,
  hubMotions,
  LIFE_ZOOM,
  lifeLod,
  nearestFirst,
  packMotion,
  poolFloor,
  SAIL_TURNS_PER_SECOND,
  unpackMotion,
} from './life';
import { FIRE_GLOW, soupFromGlb } from './soup';

const FS = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ FS)) as { readFileSync(path: URL): Uint8Array };
const catalog = new URL('../../../../mods/base/art/', import.meta.url);
const load = (file: string) => {
  const b = readFileSync(new URL(file, catalog));
  return parseGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};
const assets = JSON.parse(new TextDecoder().decode(readFileSync(new URL('assets.json', catalog)))) as {
  assets: Record<
    string,
    { effects?: Record<string, object>; variants: { file: string; sockets?: object }[] }
  >;
};

const sock = (x: number, y: number, z: number, yaw = 0): Socket => ({ pos: [x, y, z], yaw });

describe('life effect emitters', () => {
  it('lists smoke, glow and spark sockets with their settings, in name order', () => {
    const list = emittersOf(
      {
        door: sock(0, 0, 1),
        spark_0: sock(1, 0.5, 0),
        smoke_0: sock(0, 2, 0),
        glow_0: sock(0.5, 0, 0.6),
        hub_0: sock(0, 1, 0),
        smoke_1: sock(1, 2, 0),
      },
      { smoke_0: { kind: 'soot', rate: 1.5 }, glow_0: { radius: 0.5 } },
    );
    expect(list.map((e) => e.type)).toEqual(['glow', 'smoke', 'smoke', 'spark']);
    expect(list[0]).toMatchObject({ x: 0.5, y: 0, z: 0.6, radius: 0.5 });
    expect(list[1]).toMatchObject({ kind: 'soot', rate: 1.5, y: 2 });
    // Without settings: hearth smoke at the normal rate.
    expect(list[2]).toMatchObject({ kind: 'hearth', rate: 1 });
  });

  it('finds no effects on a model without sockets', () => {
    expect(emittersOf(undefined, undefined)).toEqual([]);
    expect(emittersOf({ door: sock(0, 0, 1) }, {})).toEqual([]);
  });

  it('reads the bakery example from the art catalog', () => {
    const bakery = assets.assets['bakery']!;
    const sockets = Object.fromEntries(
      Object.entries((bakery.variants[0]!.sockets ?? {}) as Record<string, Socket>).map(([k, v]) => [
        k.replace(/^socket_/, ''),
        v,
      ]),
    );
    const list = emittersOf(sockets, bakery.effects as never);
    expect(list.filter((e) => e.type === 'smoke')).toHaveLength(1);
    expect(list.filter((e) => e.type === 'glow')).toHaveLength(1);
    expect(list.find((e) => e.type === 'smoke')!.y).toBeGreaterThan(1);
  });
});

describe('moving parts', () => {
  it('packs a motion into one float and back, within its steps', () => {
    const cases = [
      { motion: 'spin' as const, yaw: Math.PI / 2, up: false, speed: 0.4, amount: 0, phase: 0 },
      { motion: 'pump' as const, yaw: 0, up: true, speed: 1.5, amount: 0.12, phase: 0.33 },
      {
        motion: 'spin' as const,
        yaw: -Math.PI / 2,
        up: false,
        speed: SAIL_TURNS_PER_SECOND,
        amount: 0,
        phase: 0.67,
      },
    ];
    for (const c of cases) {
      const w = packMotion(c);
      expect(w).toBeGreaterThan(0);
      expect(w).toBeLessThanOrEqual(2 ** 24);
      expect(Math.fround(w)).toBe(w);
      const back = unpackMotion(w)!;
      expect(back.motion).toBe(c.motion);
      expect(back.up).toBe(c.up);
      expect(back.speed).toBeCloseTo(c.speed, 1);
      expect(back.amount).toBeCloseTo(c.amount, 2);
      expect(Math.abs(back.phase - c.phase)).toBeLessThanOrEqual(1 / 16 + 1e-9);
      const dy = Math.atan2(Math.sin(back.yaw - c.yaw), Math.cos(back.yaw - c.yaw));
      expect(Math.abs(dy)).toBeLessThan(Math.PI / 128 + 1e-9);
    }
    expect(unpackMotion(0)).toBeNull();
  });

  it('maps _MOVE = n to hub_<n-1> and its effect, scaled', () => {
    const hubs = hubMotions(
      { hub_0: sock(1, 2, 3, 0.5), hub_1: sock(0, 1, 0), hub_2: sock(0, 0, 0) },
      {
        hub_0: { motion: 'spin', speed: 0.4 },
        hub_1: { motion: 'pump', speed: 2, amount: 0.2, axis: 'up', phase: 0.33 },
      },
      2,
    );
    expect([...hubs.keys()]).toEqual([1, 2]);
    expect(hubs.get(1)).toMatchObject({ pos: [2, 4, 6], motion: 'spin', yaw: 0.5, up: false, speed: 0.4 });
    expect(hubs.get(2)).toMatchObject({ motion: 'pump', up: true, amount: 0.4, phase: 0.33 });
  });

  it('keeps the mill turning about sail_hub while its art has no _MOVE', () => {
    const mill = assets.assets['mill']!;
    const v = mill.variants[0]!;
    const sockets = v.sockets as Record<string, Socket>;
    const prims = load(v.file);
    const moves = prims.some((p) => p.move?.some((m) => m > 0));
    const soup = soupFromGlb(prims, 1, {
      hubs: hubMotions(
        Object.fromEntries(Object.entries(sockets).map(([k, s]) => [k.replace(/^socket_/, ''), s])),
        mill.effects as never,
        1,
      ),
      sail: sockets['socket_sail_hub'],
    });
    expect(soup.spin).toBeDefined();
    const packed = new Set<number>();
    for (let i = 3; i < soup.spin!.length; i += 4) if (soup.spin![i]! > 0) packed.add(soup.spin![i]!);
    expect(packed.size).toBeGreaterThan(0);
    for (const w of packed) expect(['spin', 'pump']).toContain(unpackMotion(w)!.motion);
    if (!moves) expect(unpackMotion([...packed][0]!)!.speed).toBeCloseTo(SAIL_TURNS_PER_SECOND, 2);
  });
});

describe('fire faces', () => {
  it('marks the bakery oven mouth as live fire, apart from its windows', () => {
    const soup = soupFromGlb(load(assets.assets['bakery']!.variants[0]!.file), 1);
    const fire = soup.glow.filter((g) => g > FIRE_GLOW).length;
    const windows = soup.glow.filter((g) => g > 0.5 && g <= FIRE_GLOW).length;
    expect(fire).toBeGreaterThan(0);
    expect(windows).toBeGreaterThan(0);
    expect(Math.max(...soup.glow)).toBeLessThanOrEqual(2);
  });
});

describe('zoom levels', () => {
  it('shows sparks only up close, and smoke and pools fade out towards the map', () => {
    expect(lifeLod(4)).toEqual({ smoke: 1, pools: 1, sparks: 1 });
    expect(lifeLod(1).sparks).toBe(0);
    expect(lifeLod(1).smoke).toBe(1);
    const mid = lifeLod((LIFE_ZOOM.fade + LIFE_ZOOM.full) / 2);
    expect(mid.smoke).toBeGreaterThan(0);
    expect(mid.smoke).toBeLessThan(1);
    // The logistics map starts at zoom 0.4: nothing there.
    expect(lifeLod(0.4)).toEqual({ smoke: 0, pools: 0, sparks: 0 });
  });
});

describe('the effect cap', () => {
  it('takes everything when it fits, else the nearest first by weight', () => {
    const xs = [0, 10, 1, 5];
    const zs = [0, 0, 0, 0];
    expect(nearestFirst(4, 10, xs, zs, 0, 0)).toEqual([0, 1, 2, 3]);
    expect(nearestFirst(4, 2, xs, zs, 0, 0)).toEqual([0, 2]);
    // Weighted: item 2 costs 4, so after item 0 (cost 1) only item 3 still fits in 2.
    expect(nearestFirst(4, 2, xs, zs, 0, 0, (i) => (i === 2 ? 4 : 1))).toEqual([0, 3]);
  });
});

describe('light pools', () => {
  it('lie on the floor over the footprint and on the ground outside it', () => {
    // A house 1 either side, its floor at 5 on a slope falling to 3.2 at its door.
    expect(poolFloor({ x: 0.6, z: 0.5 }, 1, 1, 5, 3.2)).toBe(5);
    expect(poolFloor({ x: 0.6, z: 1.4 }, 1, 1, 5, 3.2)).toBe(3.2);
    expect(poolFloor({ x: -1.2, z: 0 }, 1, 1, 5, 6)).toBe(6);
  });
});
