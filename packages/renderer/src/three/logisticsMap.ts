import { offsetToWorld } from '@game/world';
import * as THREE from 'three/webgpu';
import type { FrameSnapshot } from '../renderer';
import { SQRT3, type Walking } from './entities';
import { BORDER_CASING, edgeEnds, ownerColour, type BorderEdge } from './borders';
import { networkColour } from '../networkColours';

/** Trade links between trade houses. */
const TRADE_LINK_COLOUR = 0xf2c230;
/** The pale rim of a surface hint: something the land shows, nobody has searched there. */
const HINT_RIM = 0xfff3d0;

/** One mark of the Minerals layer. */
export interface MineralMark {
  col: number;
  row: number;
  colour: number;
  /** A surface hint instead of a known find: bigger, with a pale rim, so a lone one is seen from afar. */
  hint: boolean;
}

/** Trail points kept per porter for the flow lines. */
const TRAIL = 10;

function marks(
  geometry: THREE.BufferGeometry,
  capacity: number,
  opacity: number,
  order: number,
): THREE.InstancedMesh {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, opacity, depthWrite: false });
  m.depthTest = false;
  const mesh = new THREE.InstancedMesh(geometry, m, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color());
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000 + order;
  mesh.count = 0;
  return mesh;
}

/**
 * The logistics map: what the far zoom is for. Depot areas and the links that
 * make networks, buildings as icons, and porters as moving dots with short
 * flow trails in the colour of what they carry. Marks keep their size on
 * screen at any zoom. Depot areas can also be shown in the normal view.
 */
export class LogisticsMap {
  private readonly group = new THREE.Group();
  private readonly areas: THREE.InstancedMesh;
  private readonly rings: THREE.InstancedMesh;
  /** Everyone's borders, over the depot areas. */
  private readonly border: THREE.InstancedMesh;
  private readonly links: THREE.InstancedMesh;
  private readonly depots: THREE.InstancedMesh;
  private readonly icons: THREE.InstancedMesh;
  private readonly dots: THREE.InstancedMesh;
  private readonly trails: THREE.InstancedMesh;
  /** The Minerals layer: a mark per known find, in its mineral's colour. */
  private readonly minerals: THREE.InstancedMesh;
  private readonly history = new Map<number, { x: number[]; z: number[]; seen: number }>();
  private serial = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    const flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2);
    this.areas = marks(flat(new THREE.CircleGeometry(1, 64)), 256, 0.13, 0);
    this.rings = marks(flat(new THREE.RingGeometry(0.975, 1, 96)), 256, 0.85, 1);
    this.border = marks(flat(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)), 16384, 1, 1.5);
    this.links = marks(flat(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)), 2048, 0.9, 2);
    this.trails = marks(flat(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)), 4096, 0.55, 3);
    this.icons = marks(flat(new THREE.CircleGeometry(1, 4).rotateZ(Math.PI / 4)), 1024, 0.95, 4);
    this.depots = marks(flat(new THREE.CircleGeometry(1, 6).rotateZ(Math.PI / 6)), 256, 1, 5);
    this.dots = marks(flat(new THREE.CircleGeometry(1, 12)), 4096, 1, 6);
    this.minerals = marks(flat(new THREE.CircleGeometry(1, 6).rotateZ(Math.PI / 6)), 8192, 0.9, 3.5);
    this.group.add(
      this.areas,
      this.rings,
      this.border,
      this.links,
      this.trails,
      this.minerals,
      this.icons,
      this.depots,
      this.dots,
    );
    scene.add(this.group);
  }

  /** Remember where porters are, for their trails. Call once per snapshot. */
  track(walkers: Walking[]): void {
    this.serial++;
    for (const w of walkers) {
      let h = this.history.get(w.id);
      if (!h) {
        h = { x: [], z: [], seen: 0 };
        this.history.set(w.id, h);
      }
      const n = h.x.length;
      if (n === 0 || (h.x[n - 1]! - w.x) ** 2 + (h.z[n - 1]! - w.z) ** 2 > 0.04) {
        h.x.push(w.x);
        h.z.push(w.z);
        if (h.x.length > TRAIL) {
          h.x.shift();
          h.z.shift();
        }
      }
      h.seen = this.serial;
    }
    for (const [id, h] of this.history) if (h.seen !== this.serial) this.history.delete(id);
  }

  private add(
    mesh: THREE.InstancedMesh,
    x: number,
    y: number,
    z: number,
    sx: number,
    sz: number,
    yaw: number,
    hex: number | THREE.Color,
  ): void {
    const i = mesh.count;
    if (i >= mesh.instanceMatrix.count) return;
    this.q.setFromAxisAngle(this.up, yaw);
    mesh.setMatrixAt(i, this.m.compose(this.v.set(x, y, z), this.q, this.s.set(sx, 1, sz)));
    mesh.setColorAt(i, typeof hex === 'number' ? this.c.setHex(hex) : hex);
    mesh.count = i + 1;
  }

  /** A bar from (x0, z0) to (x1, z1). */
  private bar(
    mesh: THREE.InstancedMesh,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y: number,
    width: number,
    hex: number | THREE.Color,
  ): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len < 1e-4) return;
    // The plane runs along its local -z after the flat rotation; yaw turns it onto the bar.
    this.add(mesh, x0, y, z0, width, len, Math.atan2(-dx, -dz), hex);
  }

  /**
   * Refill the marks. `full`: the logistics map is showing (everything);
   * otherwise only depot areas, if `areas` is on. `pixel` is one screen pixel in world units.
   */
  draw(
    frame: FrameSnapshot | null,
    walkers: Walking[],
    full: boolean,
    areas: boolean,
    pixel: number,
    tileTop: (col: number, row: number) => number,
    goodColour: (good: number) => THREE.Color,
    /** Known finds and surface hints for the Minerals layer, or null when the layer is off. */
    minerals: readonly MineralMark[] | null = null,
    /** The sides of tiles the borders run along. */
    border: readonly BorderEdge[] = [],
  ): void {
    for (const mesh of this.all()) mesh.count = 0;
    const depots = frame?.depots ?? [];
    const y = (col: number, row: number) => tileTop(col, row) + 0.3;
    if (full || areas) {
      for (const d of depots) {
        // Add-ons (warehouses, porter lodges) have no area of their own.
        if (d.radius <= 0) continue;
        const p = offsetToWorld(d.col, d.row);
        const r = (d.radius + 0.5) * SQRT3;
        this.add(this.areas, p.x, y(d.col, d.row), p.y, r, r, 0, networkColour(d.network));
        this.add(this.rings, p.x, y(d.col, d.row), p.y, r, r, 0, networkColour(d.network));
      }
    }
    if (full) {
      // The borders: the dark casing of all of them first, so the pale lines run unbroken over it.
      for (const casing of [true, false]) {
        for (const e of border) {
          const { x0, z0, x1, z1 } = edgeEnds(e);
          const colour = casing ? BORDER_CASING : ownerColour(e.owner);
          this.bar(this.border, x0, z0, x1, z1, y(e.col, e.row), pixel * (casing ? 5 : 2.5), colour);
        }
      }
      // Links between depots whose areas touch: that is what makes them one network.
      for (let a = 0; a < depots.length; a++) {
        for (let b = a + 1; b < depots.length; b++) {
          const da = depots[a]!;
          const db = depots[b]!;
          if (da.network !== db.network || da.radius <= 0 || db.radius <= 0) continue;
          const pa = offsetToWorld(da.col, da.row);
          const pb = offsetToWorld(db.col, db.row);
          const reach = (da.radius + db.radius + 1) * SQRT3;
          if ((pa.x - pb.x) ** 2 + (pa.y - pb.y) ** 2 > reach * reach) continue;
          this.bar(
            this.links,
            pa.x,
            pa.y,
            pb.x,
            pb.y,
            y(da.col, da.row),
            pixel * 5,
            networkColour(da.network),
          );
        }
      }
      // Trade links: a dashed gold line between trade houses that trade; solid where the player linked them.
      const trade = frame?.tradeLinks;
      for (let i = 0; trade && i + 4 < trade.length; i += 5) {
        const pa = offsetToWorld(trade[i]!, trade[i + 1]!);
        const pb = offsetToWorld(trade[i + 2]!, trade[i + 3]!);
        const ty = Math.max(y(trade[i]!, trade[i + 1]!), y(trade[i + 2]!, trade[i + 3]!)) + 0.05;
        const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
        const dash = pixel * 16;
        const solid = trade[i + 4] === 1;
        const pieces = solid ? 1 : Math.max(1, Math.floor(len / (dash * 1.6)));
        for (let k = 0; k < pieces; k++) {
          const t0 = solid ? 0 : (k * dash * 1.6) / len;
          const t1 = solid ? 1 : Math.min(1, t0 + dash / len);
          this.bar(
            this.links,
            pa.x + (pb.x - pa.x) * t0,
            pa.y + (pb.y - pa.y) * t0,
            pa.x + (pb.x - pa.x) * t1,
            pa.y + (pb.y - pa.y) * t1,
            ty,
            pixel * (solid ? 5 : 4),
            TRADE_LINK_COLOUR,
          );
        }
      }
      // Minerals: every find as a small hex in its mineral's colour, under the buildings; surface hints with a rim.
      for (const m of minerals ?? []) {
        if (this.minerals.count >= this.minerals.instanceMatrix.count) break;
        const p = offsetToWorld(m.col, m.row);
        const r = Math.max(pixel * (m.hint ? 7 : 3), SQRT3 * 0.5);
        if (m.hint) {
          const rim = r + pixel * 2;
          this.add(this.minerals, p.x, y(m.col, m.row), p.y, rim, rim, 0, HINT_RIM);
        }
        this.add(this.minerals, p.x, y(m.col, m.row), p.y, r, r, 0, m.colour);
      }
      for (const d of depots) {
        const p = offsetToWorld(d.col, d.row);
        this.add(this.depots, p.x, y(d.col, d.row), p.y, pixel * 11, pixel * 11, 0, networkColour(d.network));
      }
      for (const b of frame?.buildings ?? []) {
        const p = offsetToWorld(b.col, b.row);
        const colour =
          (b.owner ?? 1) > 1
            ? ownerColour(b.owner!)
            : b.construction !== undefined
              ? 0xb0a080
              : b.working
                ? 0x5fbf4a
                : 0xe0a030;
        this.add(this.icons, p.x, y(b.col, b.row), p.y, pixel * 6, pixel * 6, 0, colour);
      }
      for (const h of frame?.houses ?? []) {
        const p = offsetToWorld(h.col, h.row);
        this.add(
          this.icons,
          p.x,
          y(h.col, h.row),
          p.y,
          pixel * 5,
          pixel * 5,
          0,
          h.residents > 0 ? 0xf0e6c8 : 0x9a9488,
        );
      }
      for (const w of walkers) {
        const colour = w.good >= 0 ? goodColour(w.good) : this.c.setHex(0xffffff).clone();
        const h = this.history.get(w.id);
        if (h) {
          let px = w.x;
          let pz = w.z;
          for (let k = h.x.length - 1; k >= 0; k--) {
            this.bar(this.trails, h.x[k]!, h.z[k]!, px, pz, w.y + 0.25, pixel * 2.5, colour);
            px = h.x[k]!;
            pz = h.z[k]!;
          }
        }
        this.add(this.dots, w.x, w.y + 0.35, w.z, pixel * 3.5, pixel * 3.5, 0, colour);
      }
    }
    for (const mesh of this.all()) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.visible = mesh.count > 0;
    }
  }

  private all(): THREE.InstancedMesh[] {
    return [
      this.areas,
      this.rings,
      this.border,
      this.links,
      this.trails,
      this.minerals,
      this.icons,
      this.depots,
      this.dots,
    ];
  }

  dispose(): void {
    for (const mesh of this.all()) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}
