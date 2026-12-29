import { offsetSteps, offsetToWorld } from '@game/world';
import * as THREE from 'three/webgpu';
import {
  colourOf,
  modelPath,
  type AssetManifest,
  type GoodSpec,
  type JobSpec,
  type ModelSpec,
  type Socket,
} from '../assets';
import type { FrameBuilding, FrameFigure, FrameSnapshot, GhostBuilding, ViewOverrides } from '../renderer';
import type { SharedUniforms } from './materials';
import { drape, subdivideGround, type DrapeItem } from './drape';
import { fightLines } from './fightLines';
import { keepClear, type Aside } from './keepClear';
import { overriddenSeason } from './lighting';
import { buildingInstZ, poolFloor } from './life';
import {
  courseCount,
  courseScale,
  COURSE_HEIGHT,
  footing,
  FOOTPRINT_SHARE,
  groundLean,
  terraceSteps,
} from './footing';
import { garrisonPosts, type Post } from './garrison';
import type { Model, ModelLibrary } from './models';
import type { LifeEffects } from './lifeEffects';
import { PoolSet } from './pool';
import { Pennants } from './flags';
import { Settlers, walkPhase, workDress } from './settlers';
import { FINISHED } from './soup';
import { artId, buildingSpec, lookOf, standingOf, type KindLook, type Standing } from './standing';
import type { TilePaths } from './tilePaths';

const SQRT3 = 1.7320508075688772;
/** A porter's first step, before we have seen how fast they walk. */
const FIRST_STEP_MS = 700;
/** How fast commuters walk, in world units per game tick: about a porter's pace. */
const COMMUTE_UNITS_PER_TICK = 0.17;
/** Commutes longer than this part of a day aren't walked: those workers are simply at work. */
const LONGEST_COMMUTE = 0.18;
/** How fast a builder walks to a new construction site, in world units per second. */
const BUILDER_UNITS_PER_SECOND = 1.7;

/** A walk along tile centres: points and the distance to each from the start. */
interface Walk {
  xs: number[];
  zs: number[];
  at: number[];
  length: number;
}

function walkOf(points: { x: number; z: number }[]): Walk {
  const w: Walk = { xs: [], zs: [], at: [], length: 0 };
  for (const p of points) {
    if (w.xs.length > 0) w.length += Math.hypot(p.x - w.xs[w.xs.length - 1]!, p.z - w.zs[w.zs.length - 1]!);
    w.xs.push(p.x);
    w.zs.push(p.z);
    w.at.push(w.length);
  }
  return w;
}

/** Position and heading `d` world units along a walk. */
function alongWalk(w: Walk, d: number): { x: number; z: number; yaw: number } {
  let k = 1;
  while (k < w.xs.length - 1 && w.at[k]! < d) k++;
  const ax = w.xs[k - 1]!;
  const az = w.zs[k - 1]!;
  const bx = w.xs[k] ?? ax;
  const bz = w.zs[k] ?? az;
  const seg = Math.max(1e-6, (w.at[k] ?? 0) - w.at[k - 1]!);
  const t = Math.min(1, Math.max(0, (d - w.at[k - 1]!) / seg));
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, yaw: Math.atan2(bx - ax, bz - az) };
}

const siteKey = (col: number, row: number) => row * 65536 + col;

/**
 * Buildings this far outside the view (world units) are still drawn: tall
 * models and their shadows reach in from beyond the edge.
 */
const VIEW_MARGIN = 8;
/** The view's edges are rounded out to this grid, so panning lays buildings out again only now and then. */
const VIEW_STEP = 8;

/** The part of the ground on screen: centre and half extents in world units. */
export interface GroundView {
  cx: number;
  cz: number;
  hx: number;
  hz: number;
}

/** A view rounded out to the VIEW_STEP grid, with the margin: what a refill draws. */
interface DrawRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

function drawRectOf(v: GroundView): DrawRect {
  const out = (a: number) => Math.floor(a / VIEW_STEP) * VIEW_STEP;
  return {
    x0: out(v.cx - v.hx - VIEW_MARGIN),
    x1: out(v.cx + v.hx + VIEW_MARGIN) + VIEW_STEP,
    z0: out(v.cz - v.hz - VIEW_MARGIN),
    z1: out(v.cz + v.hz + VIEW_MARGIN) + VIEW_STEP,
  };
}
/** A little turn per tile, so a street of houses isn't regimented. */
const yawAt = (col: number, row: number) => ((tileHash(col, row) & 255) / 255 - 0.5) * 0.16;

/** Small stable number per tile, for variety that never changes between frames or machines. */
export function tileHash(col: number, row: number): number {
  let h = (Math.imul(col, 73856093) ^ Math.imul(row, 19349663)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * Ground falling away less than this under a building needs no foundation: the
 * model's own footings cover it. Keeps the eased ground round a levelled pad
 * from growing a slab.
 */
const PLINTH_MIN = 0.2;
/** The foundation reaches this far into the ground below its lowest point. */
const PLINTH_SINK = 0.06;
/** Footprints never reach past the building's own tile and its walled-off neighbours. */
const MAX_FOOTPRINT = 1.6;

/** A caravan donkey carries at most this many loads, one per carry socket. */
const CARAVAN_LOADS = 6;
/** Goods on a donkey are drawn smaller than in a porter's arms, so six fit on its back. */
const CARAVAN_GOOD_SCALE = 0.7;

/**
 * Which of `n` art variants the extension in slot `k` of the building on a
 * tile gets: by the tile and the slot, so it never changes between frames or
 * machines and two alike extensions side by side can differ.
 */
export function extensionVariant(col: number, row: number, k: number, n: number): number {
  return n > 1 ? tileHash(col * 31 + k + 1, row * 17 + k) % n : 0;
}

/** Building types that work fields around them. */
const FIELD_BUILDINGS = new Set(['farm']);
/** Fields per farm, on the free tiles within this many steps. */
const FIELDS_PER_FARM = 6;
const FIELD_RINGS = 2;
/** Refills a farm's draped fields are kept for after they were last drawn. */
const DRAPED_KEEP_REFILLS = 600;

/**
 * The wheat stage the calendar shows: ploughed in early spring, shoots, tall
 * and green in early summer, ripe gold from late summer, stubble after the
 * autumn harvest, bare ploughed soil through winter.
 */
export function fieldStageAt(
  season: string,
  time: { day: number; daysPerSeason: number } | undefined,
  overrides: ViewOverrides,
): string {
  const through = overrides.season !== null || !time ? 0.5 : time.day / Math.max(1, time.daysPerSeason);
  switch (season) {
    case 'spring':
      return through < 0.35 ? '0' : '1';
    case 'summer':
      return through < 0.5 ? '2' : '3';
    case 'autumn':
      return through < 0.3 ? '3' : 'stubble';
    default:
      return '0';
  }
}

/** A porter's position right now. */
export interface Walking {
  x: number;
  y: number;
  z: number;
  good: number;
  id: number;
}

/** The game clock for the view: tick within the day (with the fraction since the last snapshot). */
export interface ViewClock {
  tickOfDay: number;
  ticksPerDay: number;
}

/** Where raiders and soldiers, who share tiles, walk, around the middle of their tile. */
const SQUAD_SPOTS: readonly (readonly [number, number])[] = [
  [0, 0.45],
  [-0.4, 0.1],
  [0.4, 0.15],
  [0, -0.3],
  [-0.65, 0.55],
  [0.65, 0.6],
  [-0.55, -0.45],
  [0.55, -0.4],
];
const NO_SPOT = [0, 0] as const;

/** A walker's look (body and prop variants), from its id. */
const lookOfWalker = (id: number): number => Math.imul(id + 1, 2654435761) >>> 8;

/** The fallen lie there this long after they fell. */
const FALLEN_MS = 2500;

/** A raider or soldier who fell: drawn where they stood for a while. */
interface Fallen {
  id: number;
  squad: 'raider' | 'soldier';
  owner: number;
  x: number;
  z: number;
  yaw: number;
  at: number;
}

/** Raiders and other people's soldiers: those the player's soldiers fight. */
const isFoe = (w: Pick<Walker, 'squad' | 'owner'>): boolean => w.squad === 'raider' || w.owner > 1;

interface Walker {
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  start: number;
  duration: number;
  lastChange: number;
  col: number;
  row: number;
  good: number;
  yaw: number;
  seen: number;
  /** World units walked so far, for the walk cycle. */
  travelled: number;
  lastX: number;
  lastZ: number;
  /** Where it was drawn last: beside its tile's middle, or stepped up to its foe. */
  drawnX: number;
  drawnZ: number;
  /** A trade caravan: a leader with a pack donkey, not a porter. */
  caravan: boolean;
  /** The job of a raider or soldier: they walk as a loose group. Null for everyone else. */
  squad: 'raider' | 'soldier' | null;
  /** Whose soldier, as for borders: 1 = the player. */
  owner: number;
  fighting: boolean;
  /** How far a raider or soldier has stepped aside for the other side by now (see keepClear). */
  aside: Aside;
  /** Raiders and soldiers: their wounds, and when the latest came (view time). */
  hits: number;
  hitAt: number;
  /**
   * When a snapshot moved it more than one tile (a fast game), the tiles in
   * between, round any building: a straight line could cut through one.
   */
  walk: Walk | null;
}

/** A building, house or depot as placed: where it stands and its model's sockets. */
/** One instanced piece of a building's foundation: which pool, its model and where it stands. */
interface Foundation {
  key: string;
  model: Model;
  m: THREE.Matrix4;
}

interface Site {
  col: number;
  row: number;
  yaw: number;
  /** Floor height: the highest ground under the footprint (see Entities.stand). */
  base: number;
  /** Half the footprint along the model's own x and z (0 where nothing stands). */
  hx: number;
  hz: number;
  sockets: Record<string, Socket> | undefined;
  /** Pitched on the slope as it lies, so what stands around it does too (see KindLook). */
  pitched?: boolean;
}

/** An extension as laid out by the last refill: where its smoke, light and sparks come from. */
interface PlacedExtension {
  spec: ModelSpec;
  variant: number;
  x: number;
  z: number;
  yaw: number;
  base: number;
  hx: number;
  hz: number;
  lit: boolean;
  working: boolean;
}

/** Someone drawn at work or in a fight this frame, in world units. */
export interface DrawnWorker {
  /** The building they work at or on; below zero for soldiers and raiders. */
  id: number;
  job: string;
  clip: string;
  phase: number;
  x: number;
  y: number;
  z: number;
}

/** A building as laid out by the last refill, for the per-frame part (life, workers, builders). */
interface Placed {
  standing: Standing;
  look: KindLook;
  spec: ModelSpec;
  variant: number;
  site: Site;
  finished: boolean;
  lit: boolean;
  working: boolean;
}

/**
 * Buildings, houses, depots, settlers (porters, workers, commuters) with what
 * they carry, and doorstep piles. Refilled from each snapshot; porters move
 * smoothly between the tiles the simulation reports. Commuters are looks only:
 * the simulation counts commutes as a daily flow, and here a worker walks from
 * the nearest house in the morning and back in the evening.
 */
export class Entities {
  /** Per-frame instances: settlers' tools and props, carried goods, caravans. */
  private readonly models: PoolSet;
  private readonly goods: PoolSet;
  /** Instances that change only on a refill (see `draw`): buildings, foundations, fields, piles. */
  private readonly fixed: PoolSet;
  private readonly fixedGoods: PoolSet;
  /** What the fixed instances were laid out for; a refill happens when it changes. */
  private fixedKey = '';
  private placed: Placed[] = [];
  private placedExtensions: PlacedExtension[] = [];
  /** Where settlers live (the HQ and houses), for commuters and builders. */
  private homes: Site[] = [];
  /** Each staffed building's way from home, found once per refill. By building id. */
  private readonly routes = new Map<number, { home: Site; walk: Walk | null } | null>();
  /** Floor height and foundation of each building model on its tile, while the ground and models stay. */
  private readonly stands = new Map<string, { base: number; foundation: Foundation[] }>();
  private standGround = -1;
  /** The placement ghost (see setGhost) and the pool it is drawn with. */
  private ghost: GhostBuilding | null = null;
  private readonly ghostPool: PoolSet | null;
  private standModels = -1;
  /** Milliseconds the last `draw` spent laying out buildings (0 when nothing changed) and on settlers. */
  readonly timing = { buildings: 0, effects: 0, settlers: 0 };
  /** Who was drawn at work or fighting in the last frame. */
  readonly atWork: DrawnWorker[] = [];
  private readonly settlers: Settlers;
  private readonly walkers = new Map<number, Walker>();
  private fallen: Fallen[] = [];
  private readonly pennants: Pennants;
  private frame: FrameSnapshot | null = null;
  private serial = 0;
  private readonly m = new THREE.Matrix4();
  private readonly m2 = new THREE.Matrix4();
  private readonly pack = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private goodColours = new Map<string, THREE.Color>();
  /** When each construction site's builder was first seen, for the walk there. By building id. */
  private readonly builderSince = new Map<number, number>();
  /** Field models cut small enough to follow the ground, by source geometry. */
  private readonly fineFields = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
  /** Each farm's fields draped over the ground as one model, by layout; `used` is the last refill that drew it. */
  private readonly draped = new Map<string, { model: Model; used: number }>();
  private refills = 0;
  /** Each farm's latest draped fields (key into `draped`), drawn while newer ones wait their turn. */
  private readonly lastDraped = new Map<string, string>();
  /** Farms draped in this refill; a farm left waiting asks for another refill next frame. */
  private drapedThisRefill = 0;
  private drapePending = false;
  /** Footprint half sizes by model geometry (see footprintOf). */
  private readonly footprints = new WeakMap<THREE.BufferGeometry, { hx: number; hz: number }>();

  constructor(
    scene: THREE.Scene,
    material: THREE.Material,
    private readonly lib: ModelLibrary,
    private readonly manifest: AssetManifest,
    /** Height of a tile's centre in world units, 0 if not loaded. */
    private readonly tileTop: (col: number, row: number) => number,
    /** Height of the ground at a world point (smooth between tiles). */
    private readonly groundAt: (x: number, z: number) => number,
    /** Can a settler walk here (land)? */
    private readonly walkable: (x: number, z: number) => boolean,
    /** Could a field lie on this tile: open, vegetated land with no tree, rock or worn path? */
    private readonly fieldable: (col: number, row: number) => boolean,
    /** Walks round buildings, for commuters and builders. */
    private readonly paths: TilePaths,
    uniforms: SharedUniforms,
    url: (file: string) => string | null,
    /** Smoke, light pools and sparks of working buildings. */
    private readonly life: LifeEffects | null = null,
    /** Changes whenever the ground changes (chunks loaded or rebuilt). */
    private readonly groundVersion: () => number = () => 0,
    /** See-through material for the placement ghost; none: no ghost is drawn. */
    ghostMaterial: THREE.Material | null = null,
    /** Material for draped fields, which sway in the wind. */
    private readonly fieldMaterial: THREE.Material = material,
  ) {
    this.ghostPool = ghostMaterial ? new PoolSet(scene, ghostMaterial) : null;
    this.models = new PoolSet(scene, material);
    this.goods = new PoolSet(scene, material, true);
    this.fixed = new PoolSet(scene, material);
    this.fixedGoods = new PoolSet(scene, material, true);
    this.pennants = new Pennants(scene);
    this.settlers = new Settlers(
      scene,
      lib,
      manifest,
      uniforms,
      url,
      this.models,
      (m, good) => this.drawGood(m, good),
      life?.lanterns ?? null,
    );
  }

  goodSpec(id: string | undefined): GoodSpec {
    return (
      (id !== undefined ? this.manifest.goods[id] : undefined) ??
      this.manifest.goods['*'] ?? { shape: 'sack', colour: 'sack' }
    );
  }

  goodColour(id: string | undefined): THREE.Color {
    const key = id ?? '';
    let c = this.goodColours.get(key);
    if (!c) {
      c = new THREE.Color().setHex(colourOf(this.manifest, this.goodSpec(id).colour, 0xd8c38f));
      this.goodColours.set(key, c);
    }
    return c;
  }

  /** One unit of a good with its bottom centre at `m`: the catalog model, or the shape in the good's colour. */
  private drawGood(m: THREE.Matrix4, good: string, variant = 0, fixed = false): void {
    const spec = this.goodSpec(good);
    const file = spec.models?.[variant % spec.models.length];
    const model = file ? this.lib.plain(file, 1) : null;
    if (model) (fixed ? this.fixed : this.models).pool(`gm:${file}`, model).add(m, FINISHED);
    else
      (fixed ? this.fixedGoods : this.goods)
        .pool(`g:${spec.shape}`, this.lib.good(spec.shape))
        .add(m, FINISHED, 0, 0, 0, this.goodColour(good));
  }

  /**
   * A trade caravan: a pack donkey with its goods at the carry sockets, led by
   * a settler walking at its head. The donkey's model has one walking pose, so
   * it bobs a little while on the move. Without the donkey's model the leader
   * walks alone, carrying the good like a porter.
   */
  private drawCaravan(
    id: number,
    w: Walker,
    x: number,
    z: number,
    walking: boolean,
    good: string | undefined,
    now: number,
  ): void {
    const files = this.manifest.props?.['caravan'];
    const look = Math.imul(id + 1, 2654435761) >>> 8;
    const variant = files && files.length > 0 ? (look >> 3) % files.length : 0;
    const file = files?.[variant];
    const donkey = file ? this.lib.plain(file, 1) : null;
    const size = this.manifest.settlerScale ?? 1;
    const job = this.job('caravan');
    const clip = walking ? 'walk' : 'idle';
    const loop = this.settlers.loop(clip);
    const phase = loop.units > 0 ? w.travelled / loop.units : now / 1000 / loop.seconds + (id % 97) * 0.37;
    if (!donkey) {
      const carry = walking ? 'walk-carry' : 'idle';
      const l = this.settlers.loop(carry);
      this.settlers.add({
        x,
        y: this.groundAt(x, z),
        z,
        yaw: w.yaw,
        clip: carry,
        phase: l.units > 0 ? w.travelled / l.units : phase,
        look,
        role: 'porter',
        good,
        hat: job.hat,
        tool: job.tool,
      });
      return;
    }
    const sockets = this.manifest.propSockets?.['caravan']?.[variant] ?? {};
    const bob = walking ? Math.abs(Math.sin(phase * Math.PI * 2)) * 0.025 * size : 0;
    this.q.setFromAxisAngle(this.up, w.yaw);
    this.s.setScalar(size);
    const body = this.m2.compose(this.v.set(x, this.groundAt(x, z) + bob, z), this.q, this.s);
    this.models.pool(`caravan:${file}`, donkey).add(body, FINISHED);
    if (good !== undefined) {
      for (let k = 0; k < CARAVAN_LOADS; k++) {
        const socket = sockets[`carry_${k}`];
        if (!socket) break;
        this.pack.makeRotationY(socket.yaw).setPosition(socket.pos[0], socket.pos[1], socket.pos[2]);
        this.pack.scale(this.s.setScalar(CARAVAN_GOOD_SCALE));
        this.drawGood(this.pack.premultiply(body), good, k);
      }
    }
    // The leader walks a step ahead of the donkey's head, on the rope.
    const lead = sockets['lead'];
    const ahead = ((lead?.pos[2] ?? 0.42) + 0.16) * size;
    const side = (lead?.pos[0] ?? 0) * size;
    const lx = x + Math.sin(w.yaw) * ahead + Math.cos(w.yaw) * side;
    const lz = z + Math.cos(w.yaw) * ahead - Math.sin(w.yaw) * side;
    this.settlers.add({
      x: lx,
      y: this.groundAt(lx, lz),
      z: lz,
      yaw: w.yaw,
      clip,
      phase,
      look,
      role: 'porter',
      hat: job.hat,
      tool: job.tool,
    });
  }

  /** Where a walker is, `t` (0..1) of the way through its current move. */
  private walkerAt(w: Walker, t: number): { x: number; z: number } {
    if (w.walk) return alongWalk(w.walk, t * w.walk.length);
    return { x: w.fromX + (w.toX - w.fromX) * t, z: w.fromZ + (w.toZ - w.fromZ) * t };
  }

  /** New snapshot: remember it and move porters towards their new tiles. */
  update(frame: FrameSnapshot, now: number): void {
    this.frame = frame;
    this.serial++;
    this.track(frame.porters, false, now);
    this.track(frame.caravans, true, now);
    this.track(frame.raiders, false, now, 'raider', frame.raidersState);
    this.track(frame.soldiers, false, now, 'soldier');
    const others = frame.otherSoldiers;
    if (others) this.track(others.men, false, now, 'soldier', undefined, others.owner);
    for (const [id, w] of this.walkers) {
      if (w.seen === this.serial) continue;
      this.walkers.delete(id);
      // Gone in the middle of a fight: they fell.
      if (w.squad && w.fighting)
        this.fallen.push({
          id,
          squad: w.squad,
          owner: w.owner,
          x: w.drawnX,
          z: w.drawnZ,
          yaw: w.yaw,
          at: now,
        });
    }
    // Cached walks hold while the buildings stand where they did.
    const places: number[] = [];
    for (const list of [frame.buildings, frame.houses, frame.depots])
      for (const b of list ?? []) places.push(b.row * 65536 + b.col);
    places.sort((a, b) => a - b);
    this.paths.setVersion(places.join(','));
    const building = new Set<number>();
    for (const b of frame.buildings ?? [])
      if (b.construction !== undefined && (b.builders ?? 0) > 0) building.add(b.id);
    for (const id of [...this.builderSince.keys()]) if (!building.has(id)) this.builderSince.delete(id);
    for (const id of building) if (!this.builderSince.has(id)) this.builderSince.set(id, now);
  }

  /** Move walkers (porters, caravans, raiders or soldiers) towards the tiles a snapshot gives them. */
  private track(
    porters: Int32Array | undefined,
    caravan: boolean,
    now: number,
    squad: Walker['squad'] = null,
    states?: Int32Array,
    owner = 1,
  ): void {
    if (!porters) return;
    for (let i = 0; i + 3 < porters.length; i += 4) {
      const col = porters[i]!;
      const row = porters[i + 1]!;
      // Soldiers carry nothing to see: that place holds their state (see FrameSnapshot.soldiers).
      const good = squad === 'soldier' ? -1 : porters[i + 2]!;
      const state = squad === 'soldier' ? porters[i + 2]! : (states?.[i / 4] ?? 0);
      const fighting = (state & 1) === 1;
      const hits = state >> 1;
      const id = porters[i + 3]!;
      const p = offsetToWorld(col, row);
      let w = this.walkers.get(id);
      if (!w) {
        w = {
          fromX: p.x,
          fromZ: p.y,
          toX: p.x,
          toZ: p.y,
          start: now,
          duration: FIRST_STEP_MS,
          lastChange: now,
          col,
          row,
          good,
          yaw: 0,
          seen: this.serial,
          travelled: 0,
          lastX: p.x,
          lastZ: p.y,
          caravan,
          squad,
          owner,
          fighting,
          hits,
          hitAt: -Infinity,
          aside: { x: 0, z: 0, close: 0, side: 0 },
          drawnX: p.x,
          drawnZ: p.y,
          walk: null,
        };
        this.walkers.set(id, w);
      } else if (w.col !== col || w.row !== row) {
        const t = Math.min(1, (now - w.start) / w.duration);
        const was = this.walkerAt(w, t);
        w.fromX = was.x;
        w.fromZ = was.z;
        w.toX = p.x;
        w.toZ = p.y;
        w.walk = null;
        const [oldCol, oldRow] = [w.col, w.row];
        const adjacent = offsetSteps(oldRow).some(([dc, dr]) => oldCol + dc === col && oldRow + dr === row);
        if (!adjacent) {
          const tiles = this.paths.between(oldCol, oldRow, col, row);
          if (tiles && tiles.length > 2 && tiles.length < 40) {
            const points = [{ x: was.x, z: was.z }];
            for (let k = 1; k < tiles.length - 1; k++) {
              const q = offsetToWorld(tiles[k]![0], tiles[k]![1]);
              points.push({ x: q.x, z: q.y });
            }
            points.push({ x: p.x, z: p.y });
            w.walk = walkOf(points);
          }
        }
        // A step takes about as long as the last one did.
        w.duration = Math.min(2000, Math.max(90, now - w.lastChange));
        w.start = now;
        w.lastChange = now;
        w.col = col;
        w.row = row;
      }
      w.good = good;
      w.fighting = fighting;
      if (hits > w.hits) w.hitAt = now;
      w.hits = hits;
      w.seen = this.serial;
    }
  }

  private place(col: number, row: number, dx = 0, dz = 0, yaw = 0, scale = 1, y?: number): THREE.Matrix4 {
    const p = offsetToWorld(col, row);
    this.q.setFromAxisAngle(this.up, yaw);
    this.s.setScalar(scale);
    return this.m.compose(this.v.set(p.x + dx, y ?? this.tileTop(col, row), p.y + dz), this.q, this.s);
  }

  /** Slant a placed model with the ground under it: every part stands on the slope, and stays upright. */
  private slant(m: THREE.Matrix4, x: number, z: number, reach: number): THREE.Matrix4 {
    const { gx, gz } = groundLean(this.groundAt, x, z, reach);
    return m.premultiply(this.m2.set(1, 0, 0, 0, gx, 1, gz, -gx * x - gz * z, 0, 0, 1, 0, 0, 0, 0, 1));
  }

  /** Half size of a model's footprint along its own x and z, from its bounds. */
  private footprintOf(model: Model): { hx: number; hz: number } {
    let f = this.footprints.get(model.geometry);
    if (!f) {
      const g = model.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox!;
      // Centred on the tile: the larger side of the box from the origin.
      const hx = Math.max(-b.min.x, b.max.x) * FOOTPRINT_SHARE;
      const hz = Math.max(-b.min.z, b.max.z) * FOOTPRINT_SHARE;
      f = { hx: Math.min(hx, MAX_FOOTPRINT), hz: Math.min(hz, MAX_FOOTPRINT) };
      this.footprints.set(g, f);
    }
    return f;
  }

  /**
   * The floor height for a building model on its tile: the highest ground
   * under its footprint, so no corner sinks into a slope. Where the ground
   * falls away below that, a built terrace reaches down to it: dry-stone
   * courses (the foundation-* props), each a little wider than the one above,
   * with steps down from the door. Until those models load, one stone box.
   * A pitched kind (see KindLook) stands on the ground at its middle instead,
   * and `slant` lays it along the slope.
   */
  private stand(
    model: Model,
    art: string,
    variant: number,
    col: number,
    row: number,
    yaw: number,
    pitched: boolean,
    sockets?: Record<string, Socket>,
  ): number {
    const key = `${art}:${variant}:${col}:${row}:${yaw}`;
    let s = this.stands.get(key);
    if (!s) {
      const p = offsetToWorld(col, row);
      if (pitched) {
        s = { base: this.groundAt(p.x, p.y), foundation: [] };
        this.stands.set(key, s);
        return s.base;
      }
      const { hx, hz } = this.footprintOf(model);
      const { base, low } = footing(this.groundAt, p.x, p.y, yaw, hx, hz);
      const doorX = sockets?.['door']?.pos[0] ?? 0;
      const foundation = this.foundationUnder(p.x, p.y, yaw, hx, hz, base, low, col, row, doorX);
      s = { base, foundation };
      this.stands.set(key, s);
    }
    for (const f of s.foundation) this.fixed.pool(f.key, f.model).add(f.m, FINISHED);
    return s.base;
  }

  /**
   * The foundation from a floor at `base` down to the lowest ground under it,
   * `low`: none where the model's own footings cover the drop. `doorX` null:
   * no steps down from the front.
   */
  private foundationUnder(
    x: number,
    z: number,
    yaw: number,
    hx: number,
    hz: number,
    base: number,
    low: number,
    col: number,
    row: number,
    doorX: number | null,
  ): Foundation[] {
    const depth = base - low;
    if (depth <= PLINTH_MIN) return [];
    this.q.setFromAxisAngle(this.up, yaw);
    const terrace = this.terrace(x, z, yaw, hx, hz, base, depth, col, row, doorX);
    if (terrace) return terrace;
    this.s.set(hx * 2, depth + PLINTH_SINK, hz * 2);
    const m = new THREE.Matrix4().compose(this.v.set(x, base - 0.01, z), this.q, this.s);
    return [{ key: 'plinth', model: this.lib.plinth(), m }];
  }

  /** Draw the foundation under an extension whose floor is at `base` (its building's, see drawExtensions). */
  private standExtension(
    art: string,
    col: number,
    row: number,
    at: { x: number; z: number; yaw: number },
    hx: number,
    hz: number,
    base: number,
  ): void {
    const key = `${art}:${col}:${row}:${at.x}:${at.z}:${at.yaw}`;
    let s = this.stands.get(key);
    if (!s) {
      const { low } = footing(this.groundAt, at.x, at.z, at.yaw, hx, hz);
      s = { base, foundation: this.foundationUnder(at.x, at.z, at.yaw, hx, hz, base, low, col, row, null) };
      this.stands.set(key, s);
    }
    for (const f of s.foundation) this.fixed.pool(f.key, f.model).add(f.m, FINISHED);
  }

  /**
   * The terrace pieces under a building (see `stand`), or null while their
   * models are still loading. Expects `this.q` turned to the building's yaw.
   */
  private terrace(
    x: number,
    z: number,
    yaw: number,
    hx: number,
    hz: number,
    base: number,
    depth: number,
    col: number,
    row: number,
    doorX: number | null,
  ): Foundation[] | null {
    const props = this.manifest.props ?? {};
    const load = (id: string) => (props[id] ?? []).map((f) => this.lib.plain(f, 1));
    const caps = load('foundation-cap');
    const courses = load('foundation-course');
    const steps = load('foundation-steps');
    const all = [...caps, ...courses, ...steps];
    if (caps.length === 0 || courses.length === 0 || steps.length === 0 || all.some((m) => !m)) return null;
    const out: Foundation[] = [];
    const n = courseCount(depth, PLINTH_SINK);
    for (let k = 0; k < n; k++) {
      const set = k === 0 ? caps : courses;
      const v = tileHash(col * 37 + k, row * 11 - k) % set.length;
      const w = courseScale(k);
      this.s.set(hx * 2 * w, 1, hz * 2 * w);
      const m = new THREE.Matrix4().compose(this.v.set(x, base - (k + 1) * COURSE_HEIGHT, z), this.q, this.s);
      out.push({ key: `${k === 0 ? 'foundation-cap' : 'foundation-course'}:${v}`, model: set[v]!, m });
    }
    // Steps down from the door, turned with the building.
    if (doorX === null) return out;
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    this.s.set(1, 1, 1);
    for (const b of terraceSteps(this.groundAt, x, z, yaw, doorX, hz, base, PLINTH_SINK)) {
      const v = tileHash(col * 13 + b.step, row) % steps.length;
      const m = new THREE.Matrix4().compose(
        this.v.set(x + b.lx * c + b.lz * sn, b.y, z + b.lz * c - b.lx * sn),
        this.q,
        this.s,
      );
      out.push({ key: `foundation-steps:${v}`, model: steps[v]!, m });
    }
    return out;
  }

  /**
   * Wheat fields on the open tiles around a farm, growing with the season.
   * Looks only: the game has no fields as such (a farm works the land in reach),
   * so the stage follows the calendar, and the tiles are the free ones nearest the farm.
   */
  private drawFields(farm: FrameBuilding, sites: Map<number, Site>, season: string, stage: string): void {
    const variants = this.manifest.nature?.[`field-wheat-${stage}`];
    if (!variants || variants.length === 0) return;
    const centre = offsetToWorld(farm.col, farm.row);
    const turned = sites.get(siteKey(farm.col, farm.row))?.yaw ?? 0;
    const cos = Math.cos(turned);
    const sin = Math.sin(turned);
    const seen = new Set<number>([siteKey(farm.col, farm.row)]);
    let ring: [number, number][] = [[farm.col, farm.row]];
    const candidates: [number, number][] = [];
    for (let r = 0; r < FIELD_RINGS; r++) {
      const next: [number, number][] = [];
      for (const [c0, r0] of ring) {
        for (const [dc, dr] of offsetSteps(r0)) {
          const c = c0 + dc;
          const rr = r0 + dr;
          const key = siteKey(c, rr);
          if (seen.has(key)) continue;
          seen.add(key);
          next.push([c, rr]);
          candidates.push([c, rr]);
        }
      }
      ring = next;
    }
    const items: DrapeItem[] = [];
    const layout: string[] = [];
    const fieldTiles: [number, number][] = [];
    for (const [c, r] of candidates) {
      if (items.length >= FIELDS_PER_FARM) break;
      const p = offsetToWorld(c, r);
      // Keep the farm's front clear: its door and yard, in the model's own +z (south unless turned).
      const dx = p.x - centre.x;
      const dz = p.y - centre.y;
      if (dx * sin + dz * cos > 0 && Math.abs(dx * cos - dz * sin) < 1.3) continue;
      if (sites.has(siteKey(c, r)) || !this.fieldable(c, r)) continue;
      const hash = tileHash(c, r);
      const file = modelPath(this.manifest, variants[hash % variants.length]!, season);
      const model = this.lib.plain(file, 1);
      if (!model) continue;
      let fine = this.fineFields.get(model.geometry);
      if (!fine) {
        fine = subdivideGround(model.geometry);
        this.fineFields.set(model.geometry, fine);
      }
      // Turned by whole sixths so neighbouring fields line up their furrows.
      const yaw = ((hash >>> 9) % 6) * (Math.PI / 3);
      items.push({ geometry: fine, x: p.x, z: p.y, yaw });
      layout.push(`${c},${r},${file}`);
      fieldTiles.push([c, r]);
    }
    if (items.length === 0) return;
    // One model per farm, following the ground under every vertex, so slopes and hilltops don't cover it.
    // Draped again only when the ground under these fields changes, not for every change on the map.
    const farmKey = `${farm.col},${farm.row}`;
    const key = `${farmKey}|${this.lib.version}|${layout.join(';')}|${this.groundUnder(fieldTiles)}`;
    let d = this.draped.get(key);
    if (!d) {
      // Draping is slow (tens of ms): one farm per refill. The others keep their last fields
      // and are draped on the next frames.
      const last = this.draped.get(this.lastDraped.get(farmKey) ?? '');
      if (this.drapedThisRefill > 0) {
        this.drapePending = true;
        if (!last) return;
        d = last;
      } else {
        this.drapedThisRefill++;
        const origin = { x: centre.x, y: this.tileTop(farm.col, farm.row), z: centre.y };
        const geometry = drape(items, this.groundAt, origin);
        d = { model: { geometry, height: 0, final: true }, used: 0 };
        d.model.geometry.userData.origin = origin;
        this.draped.set(key, d);
        this.lastDraped.set(farmKey, key);
      }
    }
    d.used = this.refills;
    const o = d.model.geometry.userData.origin as { x: number; y: number; z: number };
    this.fixed
      .pool(`fields:${farmKey}`, d.model, true, this.fieldMaterial)
      .add(this.m.makeTranslation(o.x, o.y, o.z), FINISHED);
  }

  /** The heights of some tiles and their neighbours, as a key: the ground a draped model lies on. */
  private groundUnder(tiles: readonly (readonly [number, number])[]): string {
    const heights: number[] = [];
    for (const [c, r] of tiles) {
      heights.push(this.tileTop(c, r));
      for (const [dc, dr] of offsetSteps(r)) heights.push(this.tileTop(c + dc, r + dr));
    }
    return heights.map((h) => h.toFixed(3)).join(',');
  }

  /** Free draped fields no refill has drawn for a while (off screen, or the stage moved on). */
  private pruneDraped(): void {
    for (const [key, d] of this.draped)
      if (this.refills - d.used > DRAPED_KEEP_REFILLS) {
        d.model.geometry.dispose();
        this.draped.delete(key);
        const farm = key.slice(0, key.indexOf('|'));
        if (this.lastDraped.get(farm) === key) this.lastDraped.delete(farm);
      }
  }

  /** Hand a placed site to the life effects (smoke, light pools, sparks). */
  private lifeAt(
    spec: ModelSpec,
    variant: number,
    site: Site,
    lit: boolean,
    working: boolean,
    home: boolean,
  ): void {
    if (!this.life || (!lit && !working)) return;
    const p = offsetToWorld(site.col, site.row);
    this.life.site(spec, variant, p.x, p.y, site.yaw, site.base, site.hx, site.hz, lit, working, home);
  }

  /** One `<type>-pennant` prop per finished tier, at the model's tier_<i> sockets (see FrameBuilding.tiers). */
  private drawTierMarks(b: FrameBuilding, site: Site): void {
    const files = this.manifest.props?.[`${b.type}-pennant`] ?? [];
    if (files.length === 0) return;
    const id = `${b.type}-pennant`;
    const sockets = this.manifest.propSockets?.[id];
    const effects = this.manifest.propEffects?.[id];
    const model = this.lib.spec(
      { variants: files, hexUnits: true, ...(sockets ? { sockets } : {}), ...(effects ? { effects } : {}) },
      '',
    );
    // Nothing until the art is there: no stand-in house on the pole's holder.
    if (!model.final) return;
    for (let i = 0; i < (b.tiers ?? 0); i++) {
      const socket = site.sockets?.[`tier_${i}`];
      if (!socket) break;
      const at = this.socketAt(site, `tier_${i}`, [0, 0, 0]);
      this.q.setFromAxisAngle(this.up, at.yaw);
      this.s.setScalar(1);
      const m = new THREE.Matrix4().compose(
        this.v.set(at.x, site.base + socket.pos[1], at.z),
        this.q,
        this.s,
      );
      this.fixed.pool(id, model).add(m, FINISHED, 0, buildingInstZ(at.yaw, false));
    }
  }

  /** A site's socket in world space: x, z and facing. Falls back to [x, z, yaw] from the centre. */
  private socketAt(
    site: Site,
    name: string,
    fallback: [number, number, number],
  ): { x: number; z: number; yaw: number } {
    const s = site.sockets?.[name];
    const [lx, lz, lyaw] = s ? [s.pos[0], s.pos[2], s.yaw] : fallback;
    const c = Math.cos(site.yaw);
    const sn = Math.sin(site.yaw);
    const p = offsetToWorld(site.col, site.row);
    return { x: p.x + lx * c + lz * sn, z: p.y + lz * c - lx * sn, yaw: site.yaw + lyaw };
  }

  private modelFor(spec: ModelSpec, season: string, hash = 0) {
    return this.lib.spec(spec, season, hash);
  }

  /** Variant number of a spec at a tile: stable for the tile, so replays and every machine agree. */
  private variant(spec: ModelSpec, col: number, row: number, chosen?: number): number {
    const n = spec.variants?.length ?? 1;
    if (chosen !== undefined) return ((chosen % n) + n) % n;
    return n > 1 ? tileHash(col, row) % n : 0;
  }

  private job(type: string): JobSpec {
    return this.manifest.jobs?.[type] ?? this.manifest.jobs?.['*'] ?? {};
  }

  /**
   * The walk from one site's entry to another's, over land and round the
   * buildings between, or null if there is no way.
   */
  private walkBetween(a: Site, b: Site): Walk | null {
    const tiles = this.paths.between(a.col, a.row, b.col, b.row);
    if (!tiles) return null;
    const points = [this.socketAt(a, 'entry', [0, 0.95, 0])];
    for (let k = 1; k < tiles.length - 1; k++) {
      const p = offsetToWorld(tiles[k]![0], tiles[k]![1]);
      points.push({ x: p.x, z: p.y, yaw: 0 });
    }
    points.push(this.socketAt(b, 'entry', [0, 0.95, 0]));
    return walkOf(points);
  }

  /** The home nearest to a site, or null. */
  private nearestHouse(site: Site, houses: readonly Site[] = this.homes): Site | null {
    const door = this.socketAt(site, 'entry', [0, 0.95, 0]);
    let home: Site | null = null;
    let best = Infinity;
    for (const h of houses) {
      const p = offsetToWorld(h.col, h.row);
      const d = (p.x - door.x) ** 2 + (p.y - door.z) ** 2;
      if (d < best) {
        best = d;
        home = h;
      }
    }
    return home;
  }

  /**
   * The builder of a construction site: walking there from the nearest house
   * when first sent, then hammering in front of it. Looks only: the game
   * counts a builder as a worker of the site.
   */
  private drawBuilder(b: FrameBuilding, site: Site, now: number): void {
    if ((b.builders ?? 0) === 0) return;
    const job = this.job('builder');
    const look = tileHash(b.col + 11, b.row + 5) >>> 4;
    const spot = this.socketAt(site, 'entry', [0, 0.95, 0]);
    const since = this.builderSince.get(b.id) ?? now;
    const walked = ((now - since) / 1000) * BUILDER_UNITS_PER_SECOND;
    const walk = this.commute(b.id, site)?.walk ?? null;
    if (walk && walked < walk.length) {
      const p = alongWalk(walk, walked);
      const loop = this.settlers.loop('walk');
      this.settlers.add({
        x: p.x,
        y: this.groundAt(p.x, p.z),
        z: p.z,
        yaw: p.yaw,
        clip: 'walk',
        phase: walkPhase(walked, loop.units),
        look,
        role: 'worker',
        hat: job.hat,
        tool: job.tool,
      });
      return;
    }
    const clip = job.work ?? 'work-hammer';
    // Facing the building, a little to one side of its entry.
    const side = ((look & 7) - 3.5) * 0.08;
    const x = spot.x + Math.cos(site.yaw) * side;
    const z = spot.z - Math.sin(site.yaw) * side;
    const y = this.groundAt(x, z);
    const phase = now / 1000 / this.settlers.loop(clip).seconds + (look & 1023) * 0.01;
    this.atWork.push({ id: b.id, job: 'builder', clip, phase, x, y, z });
    this.settlers.add({
      x,
      y,
      z,
      yaw: site.yaw + Math.PI,
      clip,
      phase,
      look,
      role: 'worker',
      hat: job.hat,
      tool: job.tool,
    });
  }

  /**
   * Draw this frame. Buildings, foundations, fields and doorstep piles change
   * only with the snapshot, the ground, loaded models, the season or the view
   * overrides: they are refilled then and left alone (no upload) otherwise.
   * Settlers move every frame.
   * `map`: in the logistics map, models give way to marks (drawn elsewhere).
   */
  draw(
    now: number,
    season: string,
    overrides: ViewOverrides,
    map: boolean,
    clock: ViewClock | null,
    view: GroundView | null = null,
  ): void {
    const f = this.frame;
    const fieldStage = fieldStageAt(
      overriddenSeason(overrides) ?? f?.time?.season ?? 'summer',
      f?.time,
      overrides,
    );
    const ground = this.groundVersion();
    // Only what is on screen (and a margin) is drawn; the rect moves in steps, so most frames reuse it.
    const rect = view ? drawRectOf(view) : null;
    const key =
      `${this.serial}|${ground}|${this.lib.version}|${season}|${overrides.construction}|${map}|${fieldStage}` +
      (rect ? `|${rect.x0},${rect.x1},${rect.z0},${rect.z1}` : '');
    const t0 = performance.now();
    if (key !== this.fixedKey || this.drapePending) {
      if (ground !== this.standGround || this.lib.version !== this.standModels) {
        this.stands.clear();
        this.standGround = ground;
        this.standModels = this.lib.version;
      }
      this.fixedKey = key;
      this.refill(f && !map ? f : null, season, overrides, fieldStage, rect);
    }
    this.drawGhost(season, map);
    const t1 = performance.now();
    if (f && !map)
      for (const p of this.placed)
        if (p.lit || p.working) this.lifeAt(p.spec, p.variant, p.site, p.lit, p.working, p.look.home);
    if (f && !map && this.life)
      for (const e of this.placedExtensions)
        this.life.site(e.spec, e.variant, e.x, e.z, e.yaw, e.base, e.hx, e.hz, e.lit, e.working, false);
    const t2 = performance.now();
    this.models.begin();
    this.goods.begin();
    this.settlers.begin();
    this.pennants.begin();
    this.atWork.length = 0;
    if (f && !map) {
      for (const p of this.placed) {
        if (p.finished) {
          this.drawWorker(p.standing.building, p.site, now, clock);
          this.drawGarrison(p.standing.building, p.site, now);
        } else this.drawBuilder(p.standing.building, p.site, now);
      }
      this.drawWalkers(f.goods ?? [], now);
      for (const [k, fig] of (f.figures ?? []).entries()) this.drawFigure(fig, k, now);
    }
    this.models.end();
    this.goods.end();
    this.settlers.end();
    this.pennants.end();
    this.timing.buildings = t1 - t0;
    this.timing.effects = t2 - t1;
    this.timing.settlers = performance.now() - t2;
  }

  /** Show a see-through building where the player is placing one, or none. */
  setGhost(ghost: GhostBuilding | null): void {
    this.ghost = ghost;
  }

  /** The placement ghost: its model, turned as it would stand, on the ground under it. */
  private drawGhost(season: string, map: boolean): void {
    const pool = this.ghostPool;
    if (!pool) return;
    pool.begin();
    const g = this.ghost;
    if (g && !map) {
      const art = artId(g.type, 0);
      const spec = buildingSpec(this.manifest, art);
      const v = this.variant(spec, g.col, g.row);
      const model = this.modelFor(spec, season, v);
      const yaw = g.rotation * (Math.PI / 3) + (lookOf(g.type).turned ? yawAt(g.col, g.row) : 0);
      const { hx, hz } = this.footprintOf(model);
      const p = offsetToWorld(g.col, g.row);
      const { base } = footing(this.groundAt, p.x, p.y, yaw, hx, hz);
      pool
        .pool(`ghost:${art}:${v}`, model, false)
        .add(this.place(g.col, g.row, 0, 0, yaw, 1, base), FINISHED);
    }
    pool.end();
  }

  /** Buildings laid out by the last refill, and walkers tracked. */
  get counts(): { buildings: number; walkers: number } {
    return { buildings: this.placed.length, walkers: this.walkers.size };
  }

  /** Lay out every building, foundation, field and doorstep pile of a snapshot (null: none). */
  private refill(
    f: FrameSnapshot | null,
    season: string,
    overrides: ViewOverrides,
    fieldStage: string,
    rect: DrawRect | null,
  ): void {
    this.refills++;
    this.drapedThisRefill = 0;
    this.drapePending = false;
    this.fixed.begin();
    this.fixedGoods.begin();
    this.placed = [];
    this.placedExtensions = [];
    this.homes = [];
    this.routes.clear();
    if (f) {
      const sites = new Map<number, Site>();
      for (const standing of standingOf(f)) {
        const look = lookOf(standing.type);
        const at = offsetToWorld(standing.col, standing.row);
        // Nobody of the player's lives with the neighbours.
        const home = look.residents && (standing.building.owner ?? 1) === 1;
        const shown = !rect || (at.x >= rect.x0 && at.x <= rect.x1 && at.y >= rect.z0 && at.y <= rect.z1);
        // Homes off screen still send their commuters into view.
        if (!shown) {
          if (home && standing.construction === undefined && overrides.construction === null)
            this.homes.push({
              col: standing.col,
              row: standing.row,
              yaw: 0,
              base: 0,
              hx: 0,
              hz: 0,
              sockets: undefined,
            });
          continue;
        }
        const spec = buildingSpec(this.manifest, standing.art);
        const v = this.variant(spec, standing.col, standing.row, standing.variant);
        const model = this.modelFor(spec, season, v);
        // The way the player turned it (its door on the map), then a little by its tile's hash.
        const rotation = standing.rotation ?? this.paths.rotationAt(standing.col, standing.row) ?? 0;
        const yaw = rotation * (Math.PI / 3) + (look.turned ? yawAt(standing.col, standing.row) : 0);
        const pct = overrides.construction ?? standing.construction;
        const progress =
          pct === undefined || pct === null
            ? FINISHED
            : 0.02 + (Math.min(100, Math.max(0, pct)) / 100) * 5.98;
        const finished = progress >= FINISHED;
        const lit = finished && (look.lit === 'always' || standing.active);
        const working =
          finished && (look.works === 'always' || (look.works === 'working' && standing.active));
        const base = this.stand(
          model,
          standing.art,
          v,
          standing.col,
          standing.row,
          yaw,
          look.pitched ?? false,
          spec.sockets?.[v],
        );
        const placed = this.place(standing.col, standing.row, 0, 0, yaw, 1, base);
        const foot = this.footprintOf(model);
        if (look.pitched) this.slant(placed, at.x, at.y, Math.max(foot.hx, foot.hz));
        this.fixed
          .pool(`${standing.art}:${v}`, model)
          .add(placed, progress, lit ? 1 : 0, buildingInstZ(yaw, working));
        const site = {
          col: standing.col,
          row: standing.row,
          yaw,
          base,
          ...foot,
          sockets: spec.sockets?.[v],
          ...(look.pitched ? { pitched: true } : {}),
        };
        sites.set(siteKey(standing.col, standing.row), site);
        this.placed.push({ standing, look, spec, variant: v, site, finished, lit, working });
        if (finished && standing.building.tiers) this.drawTierMarks(standing.building, site);
        if (finished) this.drawExtensions(standing, site, season, lit, working);
        if (home && finished) this.homes.push(site);
      }
      for (const p of this.placed) {
        const b = p.standing.building;
        // No fields where the farm finds no field land: the game wouldn't farm there.
        if (FIELD_BUILDINGS.has(b.type) && !b.noResource && p.finished)
          this.drawFields(b, sites, season, fieldStage);
      }
      // Doorstep piles: real goods stacked by the art's rules at the site's out sockets.
      const piles = f.piles;
      const goods = f.goods ?? [];
      if (piles) {
        const slots = new Map<number, number>();
        for (let i = 0; i + 3 < piles.length; i += 4) {
          const col = piles[i]!;
          const row = piles[i + 1]!;
          const k = siteKey(col, row);
          const slot = slots.get(k) ?? 0;
          slots.set(k, slot + 1);
          this.drawPile(
            sites.get(k) ?? {
              col,
              row,
              yaw: 0,
              base: this.tileTop(col, row),
              hx: 0,
              hz: 0,
              sockets: undefined,
            },
            slot,
            goods[piles[i + 2]!],
            piles[i + 3]!,
            season,
          );
        }
      }
    }
    this.fixed.end();
    this.pruneDraped();
    this.fixedGoods.end();
  }

  /** Porters and caravans, smoothly between tiles, on the ground, carrying their good. */
  private drawWalkers(goods: readonly string[], now: number): void {
    const porterJob = this.job('porter');
    const lines = fightLines(
      [...this.walkers].flatMap(([id, w]) =>
        w.squad && w.fighting ? [{ id, raider: isFoe(w), x: w.toX, z: w.toZ }] : [],
      ),
    );
    const clear = keepClear(
      [...this.walkers].flatMap(([id, w]) =>
        w.squad && !w.fighting
          ? [{ id, raider: isFoe(w), x: w.lastX, z: w.lastZ, yaw: w.yaw, side: w.aside.side }]
          : [],
      ),
    );
    for (const [id, w] of this.walkers) {
      const t = Math.min(1, (now - w.start) / w.duration);
      const { x, z } = this.walkerAt(w, t);
      const ahead = w.walk ? this.walkerAt(w, Math.min(1, t + 0.05)) : null;
      const dx = ahead ? ahead.x - x : w.toX - w.fromX;
      const dz = ahead ? ahead.z - z : w.toZ - w.fromZ;
      if (dx * dx + dz * dz > 1e-4) {
        const target = Math.atan2(dx, dz);
        let d = target - w.yaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        w.yaw += d * 0.25;
      }
      w.travelled += Math.hypot(x - w.lastX, z - w.lastZ);
      w.lastX = x;
      w.lastZ = z;
      const walking = t < 1 || now - w.lastChange < w.duration * 1.2;
      const good = w.good >= 0 ? goods[w.good] : undefined;
      if (w.caravan) {
        this.drawCaravan(id, w, x, z, walking, good, now);
        continue;
      }
      const job = w.squad ? this.job(w.squad) : porterJob;
      const fights = w.fighting && !walking;
      const flinch =
        fights && job.hit !== undefined && now - w.hitAt < this.settlers.loop(job.hit).seconds * 1000;
      const clip = flinch
        ? job.hit!
        : fights
          ? (job.fight ?? job.work ?? 'idle')
          : walking
            ? good !== undefined
              ? 'walk-carry'
              : (job.walk ?? 'walk')
            : 'idle';
      const loop = this.settlers.loop(clip);
      // Raiders and soldiers share a tile: each keeps a place of their own around its middle.
      const spot = w.squad ? SQUAD_SPOTS[id % SQUAD_SPOTS.length]! : NO_SPOT;
      const to = clear.get(id);
      w.aside.x += ((to?.x ?? 0) - w.aside.x) * 0.08;
      w.aside.z += ((to?.z ?? 0) - w.aside.z) * 0.08;
      w.aside.close += ((to?.close ?? 0) - w.aside.close) * 0.08;
      w.aside.side = to?.side ?? 0;
      // Narrower across the road while aside, not along it: they still need room.
      const off = Math.hypot(w.aside.x, w.aside.z);
      const across =
        off > 0.01 ? (w.aside.close * (spot[0] * w.aside.x + spot[1] * w.aside.z)) / (3 * off * off) : 0;
      let px = x + spot[0] + w.aside.x * (1 - across);
      let pz = z + spot[1] + w.aside.z * (1 - across);
      const line = fights ? lines.get(id) : undefined;
      if (line) {
        px = line.x;
        pz = line.z;
        w.yaw = line.yaw;
      }
      // Step up to a foe and back, rather than jump.
      if (w.squad && !walking) {
        px = w.drawnX + (px - w.drawnX) * 0.15;
        pz = w.drawnZ + (pz - w.drawnZ) * 0.15;
      }
      w.drawnX = px;
      w.drawnZ = pz;
      const y = this.groundAt(px, pz);
      const phase = flinch
        ? (now - w.hitAt) / 1000 / loop.seconds
        : loop.units > 0
          ? w.travelled / loop.units
          : now / 1000 / loop.seconds + (id % 97) * 0.37;
      if (fights && w.squad) this.atWork.push({ id: -1 - id, job: w.squad, clip, phase, x: px, y, z: pz });
      this.settlers.add({
        x: px,
        y,
        z: pz,
        yaw: w.yaw,
        clip,
        phase,
        look: lookOfWalker(id),
        role: w.squad ? 'worker' : 'porter',
        good,
        hat: job.hat,
        tool: good === undefined ? job.tool : undefined,
        back: job.back,
        unlit: isFoe(w),
      });
      if (w.owner > 1) this.pennants.add(px, y, pz, w.yaw, w.owner);
    }
    this.drawFallen(now);
  }

  /** Those who fell in a fight go down, and lie there for a while. */
  private drawFallen(now: number): void {
    this.fallen = this.fallen.filter((f) => now - f.at < FALLEN_MS && this.job(f.squad).fall !== undefined);
    for (const f of this.fallen) {
      const job = this.job(f.squad);
      const clip = job.fall!;
      const { x, z } = f;
      const y = this.groundAt(x, z);
      const phase = (now - f.at) / 1000 / this.settlers.loop(clip).seconds;
      // Once down they lie still.
      if (phase < 1) this.atWork.push({ id: -1 - f.id, job: f.squad, clip, phase, x, y, z });
      this.settlers.add({
        x,
        y,
        z,
        yaw: f.yaw,
        clip,
        phase,
        look: lookOfWalker(f.id),
        role: 'worker',
        hat: job.hat,
        tool: job.tool,
        back: job.back,
        unlit: true,
      });
    }
  }

  /** A settler placed by hand (debug views): its job's hat and tool, the clip asked for, pacing if asked. */
  private drawFigure(fig: FrameFigure, k: number, now: number): void {
    const job = this.job(fig.job);
    const p = offsetToWorld(fig.col, fig.row);
    const loop = this.settlers.loop(fig.clip);
    let x = p.x;
    let z = p.y;
    let yaw = fig.yaw ?? 0;
    let phase = now / 1000 / loop.seconds + k * 0.13;
    const pace = fig.pace ?? 0;
    if (pace > 0) {
      // Back and forth along the facing at the clip's own speed, so feet don't slide.
      const speed = loop.units > 0 ? loop.units / loop.seconds : 1;
      // Starts (now = 0) on the figure's own tile, walking out.
      const d = ((now / 1000) * speed + pace / 2) % (2 * pace);
      const out = d < pace;
      const along = (out ? d : 2 * pace - d) - pace / 2;
      x += Math.sin(yaw) * along;
      z += Math.cos(yaw) * along;
      if (!out) yaw += Math.PI;
      if (loop.units > 0) phase = d / loop.units;
    }
    this.settlers.add({
      x,
      y: this.groundAt(x, z),
      z,
      yaw,
      clip: fig.clip,
      phase,
      look: tileHash(fig.col, fig.row) >>> 4,
      role: fig.job === 'porter' || fig.job === 'caravan' ? 'porter' : 'worker',
      ...(fig.good !== undefined ? { good: fig.good } : {}),
      hat: job.hat,
      tool: job.tool,
      back: job.back,
    });
  }

  /** The way from the nearest home to a building, found once per refill (null: no home). */
  private commute(id: number, site: Site): { home: Site; walk: Walk | null } | null {
    let c = this.routes.get(id);
    if (c === undefined) {
      const home = this.nearestHouse(site);
      c = home ? { home, walk: this.walkBetween(home, site) } : null;
      this.routes.set(id, c);
    }
    return c;
  }

  /** Where a worker stands working on another tile: beside its centre, facing it. */
  private awayAt(tile: { col: number; row: number }, site: Site): { x: number; z: number; yaw: number } {
    const p = offsetToWorld(tile.col, tile.row);
    const home = offsetToWorld(site.col, site.row);
    // Stand on the side towards the building, so the worker faces the rock it works.
    const dx = home.x - p.x;
    const dz = home.y - p.y;
    const len = Math.hypot(dx, dz) || 1;
    const x = p.x + (dx / len) * 0.45;
    const z = p.y + (dz / len) * 0.45;
    return { x, z, yaw: Math.atan2(-dx, -dz) };
  }

  /** The worker of a building: at work by day, walking from or to home at the day's ends. */
  private drawWorker(b: FrameBuilding, site: Site, now: number, clock: ViewClock | null): void {
    const staffed = (b.workers ?? (b.working ? 1 : 0)) > 0;
    if (!staffed) return;
    const job = this.job(b.type);
    const look = tileHash(b.col + 7, b.row + 3) >>> 4;
    const work = b.workAt
      ? this.awayAt(b.workAt, site)
      : this.socketAt(site, 'work_0', [0.75, 0.85, 0.6 + (look & 7) * 0.1]);
    const atWork = () => {
      if (!b.working) return;
      const dress = workDress(job);
      const { x, z } = work;
      const y = this.groundAt(x, z);
      const phase = now / 1000 / this.settlers.loop(dress.clip).seconds + (look & 1023) * 0.01;
      this.atWork.push({ id: b.id, job: b.type, clip: dress.clip, phase, x, y, z });
      this.settlers.add({
        x,
        y,
        z,
        yaw: work.yaw,
        phase,
        look,
        role: 'worker',
        ...dress,
      });
    };
    if (!clock) return atWork();

    // Home: the nearest house. The walk goes round the buildings in between.
    const route = this.commute(b.id, site)?.walk;
    if (!route) return atWork();
    const dist = route.length;
    const tpd = clock.ticksPerDay;
    const walk = Math.max(1, dist / COMMUTE_UNITS_PER_TICK);
    if (walk > tpd * LONGEST_COMMUTE) return atWork();

    // The game day starts at dawn (see lighting): out early in the morning, home at dusk.
    const t = clock.tickOfDay;
    const leave = tpd * (0.02 + ((look & 255) / 255) * 0.05);
    const back = tpd * (0.5 + (((look >> 8) & 255) / 255) * 0.05);
    let along: number;
    let backwards = false;
    if (t >= leave && t < leave + walk) along = (t - leave) / walk;
    else if (t >= back && t < back + walk) {
      along = (t - back) / walk;
      backwards = true;
    } else if (t >= leave + walk && t < back) return atWork();
    else return; // at home
    const p = alongWalk(route, (backwards ? 1 - along : along) * dist);
    const { x, z } = p;
    const loop = this.settlers.loop('walk');
    this.settlers.add({
      x,
      y: this.groundAt(x, z),
      z,
      yaw: backwards ? p.yaw + Math.PI : p.yaw,
      clip: 'walk',
      phase: walkPhase(along * dist, loop.units),
      look,
      role: 'worker',
      hat: job.hat,
      tool: job.tool,
    });
  }

  /** Guards and soldiers on duty: on a tower's platform or before the barracks, and a recruit at `work_0`. */
  private drawGarrison(b: FrameBuilding, site: Site, now: number): void {
    const g = b.garrison;
    if (!g) return;
    const job = this.job(g.job);
    const stand = (post: Post, k: number, clip: string) => {
      const p = offsetToWorld(site.col, site.row);
      const c = Math.cos(site.yaw);
      const s = Math.sin(site.yaw);
      const x = p.x + post.x * c + post.z * s;
      const z = p.y + post.z * c - post.x * s;
      const look = tileHash(b.col * 5 + k, b.row + 13) >>> 4;
      this.settlers.add({
        ...workDress(job),
        x,
        y: poolFloor(post, site.hx, site.hz, site.base, this.groundAt(x, z)) + post.y,
        z,
        yaw: site.yaw + post.yaw,
        clip,
        phase: now / 1000 / this.settlers.loop(clip).seconds + (look & 1023) * 0.01,
        look,
        role: 'worker',
      });
      if ((b.owner ?? 1) > 1)
        this.pennants.add(
          x,
          poolFloor(post, site.hx, site.hz, site.base, this.groundAt(x, z)) + post.y,
          z,
          site.yaw + post.yaw,
          b.owner!,
        );
    };
    const posts = garrisonPosts(site.sockets, g.count, site.yaw);
    for (const [k, post] of posts.entries()) stand(post, k, job.work ?? 'idle');
    const yard = site.sockets?.['work_0'];
    if (g.training && yard)
      stand(
        { x: yard.pos[0], y: yard.pos[1], z: yard.pos[2], yaw: yard.yaw },
        posts.length,
        job.fight ?? job.work ?? 'idle',
      );
  }

  /**
   * A building's extensions, beside it: at its `ext_<k>` sockets, else left
   * and right of the building, a little back. The model is the manifest's
   * `<type>.<extension>`, then `ext.<extension>`, else a small placeholder shed
   * whose roof colour tells the kinds apart until they have art. They stand
   * on the building's own floor height (its levelled pad), with a foundation
   * where the ground falls away under them, and light up, smoke and move
   * while the building does.
   */
  private drawExtensions(
    standing: Standing,
    site: Site,
    season: string,
    lit: boolean,
    working: boolean,
  ): void {
    const list = standing.building.extensions;
    if (!list || list.length === 0) return;
    const at = offsetToWorld(standing.col, standing.row);
    list.forEach((id, k) => {
      const side = k % 2 === 0 ? 1 : -1;
      const out = this.socketAt(site, `ext_${k}`, [
        side * (site.hx + 0.55),
        0,
        -site.hz * 0.35 - Math.floor(k / 2) * 0.9,
      ]);
      const spec: ModelSpec = this.manifest.buildings[`${standing.type}.${id}`] ??
        this.manifest.buildings[`ext.${id}`] ?? {
          placeholder: { shape: 'house', size: [0.75, 0.55, 0.65], walls: 'plank', roof: extRoof(id) },
        };
      const v = extensionVariant(standing.col, standing.row, k, spec.variants?.length ?? 1);
      const model = this.modelFor(spec, season, v);
      const art = `ext:${standing.type}.${id}`;
      const { hx, hz } = this.footprintOf(model);
      const base = site.base + (site.sockets?.[`ext_${k}`]?.pos[1] ?? 0);
      this.standExtension(`${art}:${v}`, standing.col, standing.row, out, hx, hz, base);
      this.fixed
        .pool(`${art}:${v}`, model)
        .add(
          this.place(standing.col, standing.row, out.x - at.x, out.z - at.y, out.yaw, 1, base),
          FINISHED,
          lit ? 1 : 0,
          buildingInstZ(out.yaw, working),
        );
      if (lit || working)
        this.placedExtensions.push({
          spec,
          variant: v,
          x: out.x,
          z: out.z,
          yaw: out.yaw,
          base,
          hx,
          hz,
          lit,
          working,
        });
    });
  }

  /** A doorstep pile: stacked catalog goods, a pile model, or stacked shapes. */
  private drawPile(site: Site, slot: number, gid: string | undefined, amount: number, season: string): void {
    const mf = this.manifest;
    const spec = this.goodSpec(gid);
    const socket = site.sockets?.[`out_${slot}`];
    const out = this.socketAt(site, `out_${slot}`, [-0.95 + slot * 0.55, 0.95, 0.3]);
    // A loose pile (no building: hx 0) lies on the ground where it is, not at its tile centre's height.
    const y = site.hx === 0 || site.pitched ? this.groundAt(out.x, out.z) : site.base + (socket?.pos[1] ?? 0);
    this.q.setFromAxisAngle(this.up, out.yaw);
    const base = this.pack.compose(this.v.set(out.x, y, out.z), this.q, this.s.setScalar(1));

    const stack = spec.stack;
    if (spec.models && stack && gid !== undefined) {
      const n = Math.min(amount, stack.max);
      let k = 0;
      for (let layer = 0; k < n; layer++) {
        const rows = stack.taper ? Math.max(1, stack.rows - layer) : stack.rows;
        const cols = stack.cols;
        for (let r = 0; r < rows && k < n; r++) {
          for (let c = 0; c < cols && k < n; c++, k++) {
            const lx = (c - (cols - 1) / 2) * stack.step[0];
            const lz = (r - (rows - 1) / 2) * stack.step[2];
            const ly = stack.spread ? 0 : layer * stack.step[1];
            this.m2.makeTranslation(lx, ly, lz).premultiply(base);
            this.drawGood(this.m2, gid, k, true);
          }
        }
        // Spread goods (animals) never stack: one layer only.
        if (stack.spread) break;
      }
      return;
    }
    const pileModel = spec.pile ? this.lib.plain(modelPath(mf, spec.pile, season), mf.scale) : null;
    if (pileModel) {
      const scale = 0.55 + Math.min(1, amount / 8) * 0.6;
      this.fixed.pool(`pile:${spec.pile}`, pileModel).add(base.scale(this.s.setScalar(scale)));
      return;
    }
    const gp = this.fixedGoods.pool(`g:${spec.shape}`, this.lib.good(spec.shape));
    const n = Math.min(amount, 12);
    for (let k = 0; k < n; k++) {
      const layer = Math.floor(k / 4);
      const cell = k % 4;
      const ox = ((cell & 1) - 0.5) * 0.3 * mf.scale * 1.6;
      const oz = ((cell >> 1) - 0.5) * 0.22 * mf.scale * 1.6;
      this.m2.makeTranslation(ox, layer * 0.13 * mf.scale * 1.6, oz).premultiply(base);
      gp.add(this.m2, FINISHED, 0, 0, 0, this.goodColour(gid));
    }
  }

  /** Porter positions right now, for the logistics map: x, z, good index. */
  walkerPositions(now: number): Walking[] {
    const out: Walking[] = [];
    for (const [id, w] of this.walkers) {
      const t = Math.min(1, (now - w.start) / w.duration);
      const { x, z } = this.walkerAt(w, t);
      out.push({
        x,
        y: this.tileTop(w.col, w.row),
        z,
        good: w.good,
        id,
      });
    }
    return out;
  }

  get snapshot(): FrameSnapshot | null {
    return this.frame;
  }

  dispose(): void {
    this.models.dispose();
    this.goods.dispose();
    this.fixed.dispose();
    this.fixedGoods.dispose();
    this.settlers.dispose();
    this.pennants.dispose();
  }
}

export { SQRT3 };

/** Placeholder roof colours (palette names) for extensions without art, so the kinds can be told apart. */
function extRoof(id: string): string {
  if (id.includes('porter')) return 'thatch';
  if (id.includes('workplace')) return 'roof_tile';
  if (id.includes('gear')) return 'stone_dark';
  return 'plank_dark';
}
