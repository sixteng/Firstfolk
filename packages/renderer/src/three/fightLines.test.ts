import { describe, expect, it } from 'vitest';
import { fightLines, type Fighter } from './fightLines';

const side = (n: number, raider: boolean, x: number, z: number): Fighter[] =>
  Array.from({ length: n }, (_, i) => ({ id: (raider ? 100 : 0) + i, raider, x, z }));

describe('fightLines', () => {
  it('stands two fighters a weapon apart, face to face, though they share a tile', () => {
    const lines = fightLines([...side(1, true, 3, 4), ...side(1, false, 3, 4)]);
    const [s, r] = [lines.get(0)!, lines.get(100)!];
    expect(Math.hypot(s.x - r.x, s.z - r.z)).toBeCloseTo(1);
    expect(s.z).toBeGreaterThan(r.z);
    expect(Math.abs(s.yaw - r.yaw)).toBeCloseTo(Math.PI);
  });

  it('gives everyone room, however many there are', () => {
    const places = [...fightLines([...side(8, true, 0, 0), ...side(6, false, 1.7, 0)]).values()];
    expect(places).toHaveLength(14);
    places.forEach((a, i) =>
      places.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.5)),
    );
  });

  it('puts soldiers on the side they came from, at the raiders they are nearest to', () => {
    const far = side(1, true, 40, 0).map((f) => ({ ...f, id: 200 }));
    const lines = fightLines([...side(2, true, 0, 0), ...far, ...side(2, false, 2, 0)]);
    expect(lines.get(0)!.x).toBeCloseTo(0.5);
    expect(lines.get(100)!.x).toBeCloseTo(-0.5);
    expect(lines.has(200)).toBe(false);
  });
});
