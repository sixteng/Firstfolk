import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { drape, DRAPE_EDGE, subdivideGround } from './drape';

/** A flat hexagon plate of radius 1 at height `y`, as a non-indexed fan with up normals. */
function plate(y = 0.02): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    const b = ((k + 1) * Math.PI) / 3;
    pos.push(0, y, 0, Math.sin(a), y, Math.cos(a), Math.sin(b), y, Math.cos(b));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute(
    'normal',
    new THREE.BufferAttribute(new Float32Array(pos.map((_, i) => (i % 3 === 1 ? 1 : 0))), 3),
  );
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.length).fill(0.5), 3));
  return g;
}

describe('subdivideGround', () => {
  it('cuts every edge across the ground down to the limit and keeps the area', () => {
    const fine = subdivideGround(plate());
    const p = fine.getAttribute('position');
    expect(p.count).toBeGreaterThan(18);
    let area = 0;
    for (let i = 0; i < p.count; i += 3) {
      for (let k = 0; k < 3; k++) {
        const a = i + k;
        const b = i + ((k + 1) % 3);
        expect(Math.hypot(p.getX(a) - p.getX(b), p.getZ(a) - p.getZ(b))).toBeLessThanOrEqual(
          DRAPE_EDGE + 1e-6,
        );
      }
      const ux = p.getX(i + 1) - p.getX(i);
      const uz = p.getZ(i + 1) - p.getZ(i);
      const vx = p.getX(i + 2) - p.getX(i);
      const vz = p.getZ(i + 2) - p.getZ(i);
      area += Math.abs(ux * vz - uz * vx) / 2;
    }
    expect(area).toBeCloseTo((3 * Math.sqrt(3)) / 2, 4);
    expect(fine.getAttribute('color').getX(0)).toBeCloseTo(0.5);
  });
});

describe('drape', () => {
  it('keeps every vertex above ground that rises over the centre height', () => {
    // A cone: highest at (5, 5), falling 0.5 per unit away from it.
    const ground = (x: number, z: number) => 3 - 0.5 * Math.hypot(x - 5, z - 5);
    const centre = { x: 6, z: 5 };
    // A flat plate at the centre's height would sink on the uphill side.
    expect(ground(5.2, 5)).toBeGreaterThan(ground(centre.x, centre.z) + 0.02);
    const g = drape(
      [{ geometry: subdivideGround(plate()), x: centre.x, z: centre.z, yaw: Math.PI / 3 }],
      ground,
      { x: centre.x, y: 2, z: centre.z },
    );
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + centre.x;
      const z = p.getZ(i) + centre.z;
      expect(p.getY(i) + 2).toBeGreaterThan(ground(x, z));
    }
  });

  it('turns, moves and leans normals with the slope', () => {
    const ground = (x: number) => x * 0.5;
    const g = drape([{ geometry: plate(0), x: 2, z: 0, yaw: 0 }], ground, { x: 0, y: 0, z: 0 });
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    // The centre vertex lands at x = 2, on the ground there.
    expect(p.getX(0)).toBeCloseTo(2);
    expect(p.getY(0)).toBeCloseTo(1, 1);
    // Leaning back against the slope: up and towards -x.
    expect(n.getX(0)).toBeLessThan(-0.4);
    expect(n.getY(0)).toBeGreaterThan(0.8);
  });
});

it('keeps how high each vertex stands over the ground, whatever the ground does', () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.BufferAttribute(Float32Array.from([0, 0, 0, 1, 0.4, 0, 0, 0.2, 1]), 3),
  );
  const hill = (x: number) => 3 + x;
  const out = drape([{ geometry: g, x: 2, z: 0, yaw: 0 }], hill, { x: 0, y: 0, z: 0 });
  expect([...out.getAttribute('stand').array].map((h) => Math.round(h * 10) / 10)).toEqual([0, 0.4, 0.2]);
});
