import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { weld } from './models';

/** A geometry of loose triangles over the given corners: position x, y, z and a glow each. */
function loose(corners: number[][]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const position = Float32Array.from(corners.flatMap((c) => c.slice(0, 3)));
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('glow', new THREE.BufferAttribute(Float32Array.from(corners.map((c) => c[3]!)), 1));
  g.computeBoundingSphere();
  return g;
}

describe('weld', () => {
  const a = [0, 0, 0, 0];
  const b = [1, 0, 0, 0];
  const c = [0, 1, 0, 0];
  const d = [1, 1, 0, 0];

  it('stores a corner shared by two triangles once', () => {
    const g = weld(loose([a, b, c, c, b, d]));
    expect(g.getAttribute('position').count).toBe(4);
    expect([...g.index!.array]).toEqual([0, 1, 2, 2, 1, 3]);
  });

  it('keeps corners apart that differ in any attribute', () => {
    const lit = [1, 0, 0, 1];
    expect(weld(loose([a, b, c, c, lit, d])).getAttribute('position').count).toBe(5);
  });

  it('draws the very same triangles', () => {
    const corners: number[][] = [];
    for (let i = 0; i < 600; i++)
      corners.push([(i * 7) % 13, (i * 5) % 11, (i * 3) % 4, i % 3 === 0 ? 1 : 0]);
    const before = loose(corners);
    const after = weld(before).toNonIndexed();
    for (const name of ['position', 'glow'])
      expect(after.getAttribute(name).array).toEqual(before.getAttribute(name).array);
  });
});
