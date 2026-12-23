import { describe, expect, it } from 'vitest';
import { garrisonPosts } from './garrison';

const sock = (x: number, y: number, z: number, yaw = 0) => ({
  pos: [x, y, z] as [number, number, number],
  yaw,
});
const tower = { guard_0: sock(-0.15, 1.8, 0.38), guard_1: sock(0.15, 1.8, -0.38, Math.PI) };

describe('garrison posts', () => {
  it('puts a single guard on the side facing the camera, however the tower is turned', () => {
    expect(garrisonPosts(tower, 1, 0)).toEqual([{ x: -0.15, y: 1.8, z: 0.38, yaw: 0 }]);
    expect(garrisonPosts(tower, 1, Math.PI)).toEqual([{ x: 0.15, y: 1.8, z: -0.38, yaw: Math.PI }]);
  });

  it('fills the platform in order and leaves the rest inside', () => {
    expect(garrisonPosts(tower, 2, Math.PI).map((p) => p.z)).toEqual([0.38, -0.38]);
    expect(garrisonPosts(tower, 5, 0)).toHaveLength(2);
    expect(garrisonPosts(tower, 0, 0)).toEqual([]);
  });

  it('stands soldiers in front of the door where the model has no platform', () => {
    const barracks = { entry: sock(-0.43, 0, 0.5) };
    const posts = garrisonPosts(barracks, 4, 0);
    expect(posts).toHaveLength(2);
    for (const p of posts) expect(p.z).toBeGreaterThan(0.5);
    expect(garrisonPosts(undefined, 4, 0)).toEqual([]);
  });
});
