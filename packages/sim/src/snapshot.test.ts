import { describe, expect, it } from 'vitest';
import { decodeState, encodeState, fixedState } from './snapshot';

class Box {
  constructor(readonly values: Int32Array) {}
  sum(): number {
    return this.values.reduce((a, b) => a + b, 0);
  }
}

const roundTrip = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T;

describe('state snapshots', () => {
  it('restore into the existing objects, keeping shared references and functions', () => {
    const shared = { n: 1 };
    const fresh = {
      a: shared,
      b: shared,
      list: [1, 2],
      map: new Map<number, { v: number }>([[1, { v: 1 }]]),
      set: new Set(['x']),
      bytes: new Uint16Array([1, 2, 3]),
      fn: () => 'kept',
      odd: [NaN, Infinity, -0, undefined] as unknown[],
    };
    const playing = structuredClone({ ...fresh, fn: undefined });
    playing.a.n = 5;
    playing.list.push(3);
    playing.map.set(2, { v: 2 });
    playing.set.add('y');
    playing.bytes[0] = 9;
    const saved = roundTrip(encodeState({ ...playing, b: playing.a, fn: undefined }));

    const target = { ...fresh };
    const restored = decodeState(saved, target) as typeof fresh;
    expect(restored).toBe(target);
    expect(restored.a).toBe(shared);
    expect(restored.b).toBe(shared);
    expect(shared.n).toBe(5);
    expect(restored.list).toEqual([1, 2, 3]);
    expect([...restored.map.keys()]).toEqual([1, 2]);
    expect([...restored.set]).toEqual(['x', 'y']);
    expect(restored.bytes).toBe(fresh.bytes);
    expect([...restored.bytes]).toEqual([9, 2, 3]);
    expect(Object.is(restored.odd[2], -0)).toBe(true);
    expect(restored.odd[0]).toBeNaN();
    expect(restored.odd[1]).toBe(Infinity);
    expect(restored.odd[3]).toBeUndefined();
  });

  it('rebuilds class instances made during play from the class table', () => {
    const classes = { Box };
    const saved = roundTrip(encodeState({ boxes: [new Box(new Int32Array([2, 3]))] }, classes));
    const restored = decodeState(saved, { boxes: [] }, classes) as { boxes: Box[] };
    expect(restored.boxes[0]).toBeInstanceOf(Box);
    expect(restored.boxes[0]!.sum()).toBe(5);
    expect(() =>
      decodeState(roundTrip(encodeState({ boxes: [new Box(new Int32Array(1))] })), { boxes: [] }),
    ).toThrow('add its class');
  });

  it('leaves fixed state out and keeps the fresh one', () => {
    const plan = fixedState({ big: new Uint8Array(1000) });
    const saved = roundTrip(encodeState({ plan }));
    expect(JSON.stringify(saved).length).toBeLessThan(100);
    const fresh = { plan: { big: new Uint8Array(1000) } };
    const restored = decodeState(saved, fresh) as typeof fresh;
    expect(restored.plan).toBe(fresh.plan);
  });
});
