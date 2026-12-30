import { offsetToWorld } from '@game/world';
import * as THREE from 'three/webgpu';
import type { FrameBorder } from '../renderer';
import { edgeBand, RIM } from './highlights';

/** The player's border: a pale line with a dark one outside it, so it reads on grass, forest and snow alike. */
export const BORDER_COLOUR = 0xfff1c9;
export const BORDER_CASING = 0x2e2018;
/** Other people's borders, by owner from 2 up, and the colour of the flags on their buildings. */
const OTHERS_COLOURS = [0xd46cf0];
/** How far above the ground the line lies. */
const LIFT = 0.06;

/** The colour of an owner's border and flags (1 = the player). */
export const ownerColour = (owner: number): number =>
  owner <= 1 ? BORDER_COLOUR : OTHERS_COLOURS[(owner - 2) % OTHERS_COLOURS.length]!;

/** One side of a tile with someone else's (or nobody's) land beyond it, in the numbering of `areaEdges`. */
export interface BorderEdge {
  col: number;
  row: number;
  side: number;
  /** Whose land it goes around. */
  owner: number;
}

/** The sides of everyone's borders. World counts a tile's sides the other way round from `areaEdges`. */
export function borderEdges(borders: readonly FrameBorder[]): BorderEdge[] {
  const out: BorderEdge[] = [];
  for (const { owner, edges } of borders)
    for (let i = 0; i + 2 < edges.length; i += 3)
      out.push({ col: edges[i]!, row: edges[i + 1]!, side: (6 - edges[i + 2]!) % 6, owner });
  return out;
}

/** The ends of a border side in world units. */
export function edgeEnds(e: BorderEdge): { x0: number; z0: number; x1: number; z1: number } {
  const c = offsetToWorld(e.col, e.row, 1);
  const a = RIM[(e.side * 2 + 11) % 12]!;
  const b = RIM[e.side * 2 + 1]!;
  return { x0: c.x + a[0], z0: c.y + a[1], x1: c.x + b[0], z1: c.y + b[1] };
}

interface Band {
  mesh: THREE.Mesh;
  outer: number;
  inner: number;
  lift: number;
}

/**
 * Everyone's borders on the ground. It follows the terrain and lies behind
 * trees and buildings, showing faintly through them. Zoomed out, the logistics map draws the same edges as
 * lines of a fixed width on screen instead.
 */
export class Borders {
  edges: readonly BorderEdge[] = [];
  /** Bands by owner, made when they first have land. */
  private readonly meshes = new Map<number, Band[]>();
  private borders: readonly FrameBorder[] = [];
  /** The ground the lines were laid on: laid again when chunks arrive or land is levelled. */
  private ground = -1;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly groundAt: (x: number, z: number) => number,
  ) {}

  private bandsOf(owner: number): Band[] {
    const known = this.meshes.get(owner);
    if (known) return known;
    const colour = ownerColour(owner);
    const band = (
      color: number,
      outer: number,
      inner: number,
      lift: number,
      order: number,
      through = false,
    ) => {
      const material = new THREE.MeshBasicNodeMaterial({
        // A marker for the player, not a thing in the world: fog never hides it.
        fog: false,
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
      this.scene.add(mesh);
      return { mesh, outer, inner, lift };
    };
    const bands = [
      band(BORDER_CASING, 1, 0.76, LIFT, 8),
      band(colour, 0.95, 0.81, LIFT + 0.01, 9),
      // Faintly through the trees, or a border in a forest would come and go.
      band(colour, 0.95, 0.81, LIFT + 0.01, 890, true),
    ];
    this.meshes.set(owner, bands);
    return bands;
  }

  set(borders: readonly FrameBorder[]): void {
    const same = (a: FrameBorder, b: FrameBorder | undefined) =>
      a.owner === b?.owner && a.edges.length === b.edges.length && a.edges.every((v, i) => v === b.edges[i]);
    if (borders.length === this.borders.length && borders.every((b, i) => same(b, this.borders[i]))) return;
    this.borders = borders;
    this.edges = borderEdges(borders);
    this.ground = -1;
  }

  draw(visible: boolean, groundVersion: number): void {
    const owners = new Set(this.borders.map((b) => b.owner));
    for (const owner of owners) this.bandsOf(owner);
    const stale = visible && this.ground !== groundVersion;
    for (const [owner, bands] of this.meshes) {
      const shown = visible && owners.has(owner);
      const edges = shown && stale ? this.edges.filter((e) => e.owner === owner) : [];
      for (const b of bands) {
        b.mesh.visible = shown;
        if (!shown || !stale) continue;
        b.mesh.geometry.dispose();
        b.mesh.geometry = edgeBand(edges, 1, b.outer, b.inner, b.lift, this.groundAt);
      }
    }
    if (stale) this.ground = groundVersion;
  }

  dispose(): void {
    for (const { mesh } of [...this.meshes.values()].flat()) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }
}
