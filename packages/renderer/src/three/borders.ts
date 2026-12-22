import { hexDistance, offsetToAxial, offsetToWorld } from '@game/world';
import * as THREE from 'three/webgpu';
import type { FrameClaim } from '../renderer';
import { edgeBand, RIM, worldToOffset } from './highlights';

/** The player's border: a pale line with a dark one outside it, so it reads on grass, forest and snow alike. */
export const BORDER_COLOUR = 0xfff1c9;
export const BORDER_CASING = 0x2e2018;
/** How far above the ground the line lies. */
const LIFT = 0.06;

/** One side of a tile with someone else's (or nobody's) land beyond it, in the numbering of `areaEdges`. */
export interface BorderEdge {
  col: number;
  row: number;
  side: number;
}

/**
 * The outline of all claims together. Only tiles on a claim's rim can have the
 * border, so this stays quick for a big settlement.
 */
export function borderEdges(claims: readonly FrameClaim[]): BorderEdge[] {
  const centres = claims.map((c) => ({ at: offsetToAxial(c.col, c.row), radius: c.radius }));
  const seen = new Set<string>();
  const out: BorderEdge[] = [];
  centres.forEach(({ at, radius }, n) => {
    const claim = claims[n]!;
    // Claims that can reach this one's rim or the tiles just past it.
    const near = centres.filter((o) => hexDistance(o.at, at) <= o.radius + radius + 1);
    const owned = (col: number, row: number) => {
      const a = offsetToAxial(col, row);
      return near.some((o) => hexDistance(o.at, a) <= o.radius);
    };
    for (let row = claim.row - radius; row <= claim.row + radius; row++) {
      for (let col = claim.col - radius - 1; col <= claim.col + radius + 1; col++) {
        if (hexDistance(at, offsetToAxial(col, row)) !== radius) continue;
        const key = `${col},${row}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const c = offsetToWorld(col, row, 1);
        for (let side = 0; side < 6; side++) {
          const [dx, dz] = RIM[side * 2]!;
          const next = worldToOffset(c.x + dx * 2, c.y + dz * 2, 1);
          if (!owned(next.col, next.row)) out.push({ col, row, side });
        }
      }
    }
  });
  return out;
}

/** The ends of a border side in world units. */
export function edgeEnds(e: BorderEdge): { x0: number; z0: number; x1: number; z1: number } {
  const c = offsetToWorld(e.col, e.row, 1);
  const a = RIM[(e.side * 2 + 11) % 12]!;
  const b = RIM[e.side * 2 + 1]!;
  return { x0: c.x + a[0], z0: c.y + a[1], x1: c.x + b[0], z1: c.y + b[1] };
}

/**
 * The player's border on the ground. It follows the terrain and lies behind
 * trees and buildings, showing faintly through them. Zoomed out, the logistics map draws the same edges as
 * lines of a fixed width on screen instead.
 */
export class Borders {
  edges: readonly BorderEdge[] = [];
  private readonly meshes: { mesh: THREE.Mesh; outer: number; inner: number; lift: number }[];
  private key = '';
  /** The ground the lines were laid on: laid again when chunks arrive or land is levelled. */
  private ground = -1;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly groundAt: (x: number, z: number) => number,
  ) {
    const band = (
      color: number,
      outer: number,
      inner: number,
      lift: number,
      order: number,
      through = false,
    ) => {
      const material = new THREE.MeshBasicNodeMaterial({
        color,
        transparent: true,
        opacity: through ? 0.4 : 0.9,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      if (through) material.depthTest = false;
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, outer, inner, lift };
    };
    this.meshes = [
      band(BORDER_CASING, 1, 0.76, LIFT, 8),
      band(BORDER_COLOUR, 0.95, 0.81, LIFT + 0.01, 9),
      // Faintly through the trees, or a border in a forest would come and go.
      band(BORDER_COLOUR, 0.95, 0.81, LIFT + 0.01, 890, true),
    ];
  }

  set(claims: readonly FrameClaim[]): void {
    const key = claims.map((c) => `${c.col},${c.row},${c.radius}`).join(' ');
    if (key === this.key) return;
    this.key = key;
    this.edges = borderEdges(claims);
    this.ground = -1;
  }

  draw(visible: boolean, groundVersion: number): void {
    const shown = visible && this.edges.length > 0;
    for (const b of this.meshes) {
      b.mesh.visible = shown;
      if (!shown || this.ground === groundVersion) continue;
      b.mesh.geometry.dispose();
      b.mesh.geometry = edgeBand(this.edges, 1, b.outer, b.inner, b.lift, this.groundAt);
    }
    if (shown) this.ground = groundVersion;
  }

  dispose(): void {
    for (const { mesh } of this.meshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }
}
