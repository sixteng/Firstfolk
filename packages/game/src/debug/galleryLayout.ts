import type { AssetManifest, FrameFigure, FrameSnapshot } from '@game/renderer';
import { buildingSpec, lookOf, tileHash, typeOfArt } from '@game/renderer';
import {
  CHUNK_SHIFT,
  CHUNK_SIZE,
  CHUNK_TILES,
  FOOTPRINT_WALL,
  GENERATED_TERRAINS,
  hexDistance,
  levelPad,
  doorOfRotation,
  offsetSteps,
  offsetToAxial,
  offsetToWorld,
  type WorldChunkData,
} from '@game/world';
import { SPECIAL_KINDS } from '../ui/kinds';

/**
 * The graphics gallery's world: every building in every state, every settler
 * job in every clip, trees, rocks and goods piles, laid out on a grid of a
 * hand-made map. Plain data, no DOM: the gallery page feeds it to the real
 * renderer the way the game feeds snapshots and chunks.
 */

/** Height of the gallery's flat ground, in height steps. */
export const BASE_HEIGHT = 8;
/** Grid spacing between items: columns and rows (even, so every item sits on the same row parity). */
const GAP_COL = 4;
const GAP_ROW = 4;
/** Settlers are small: they sit closer together. */
const SETTLER_GAP_COL = 4;
const SETTLER_GAP_ROW = 2;
/** Variants of the same building side by side: the art may have up to this many. */
const MAX_VARIANTS = 6;
/** Tiles around an item that its terrain edits reshape. */
export const EDIT_RADIUS = 3;
const WIDTH_CHUNKS = 2;
const SQRT3 = 1.7320508075688772;

const TERRAIN = (name: (typeof GENERATED_TERRAINS)[number]) => GENERATED_TERRAINS.indexOf(name);

/** Construction states shown for every building type, in percent; null = finished. */
export const STATES: { label: string; construction: number | null; working: boolean; builders: number }[] = [
  { label: 'staked 0%', construction: 0, working: false, builders: 0 },
  { label: '17%', construction: 17, working: false, builders: 1 },
  { label: '34%', construction: 34, working: false, builders: 1 },
  { label: '50%', construction: 50, working: false, builders: 1 },
  { label: '67%', construction: 67, working: false, builders: 1 },
  { label: '84%', construction: 84, working: false, builders: 1 },
  { label: 'idle', construction: null, working: false, builders: 0 },
  { label: 'working', construction: null, working: true, builders: 0 },
];

/** Who stands on duty at the military buildings while they are manned. */
const GARRISONS: Readonly<Record<string, NonNullable<Building['garrison']>>> = {
  'guard-tower': { job: 'guard', count: 1 },
  watchtower: { job: 'soldier', count: 4 },
  barracks: { job: 'soldier', count: 2, training: true },
};
/** The people of a finished building: its garrison if it is a military one and manned, else one worker. */
function crewOf(type: string, working: boolean): { workers: number; garrison?: Building['garrison'] } {
  const garrison = GARRISONS[type];
  if (!garrison) return { workers: 1 };
  return working ? { workers: 0, garrison } : { workers: 0 };
}

/** Something in the gallery: where it stands and what its label says. */
export interface GalleryItem {
  id: string;
  label: string;
  section: string;
  col: number;
  row: number;
}

/** How the ground under one item is reshaped. Heights in steps, relative to BASE_HEIGHT. */
export interface TerrainEdit {
  /** Raise or lower the item's own tile. */
  centre: number;
  /** Slope direction in twelfths of a turn, 0 = rising east, 3 = rising north… */
  direction: number;
  /** Rise per tile along the slope direction, in steps. */
  slope: number;
  /** Fixed heights for the six neighbours (east first, as AXIAL_DIRECTIONS), or null to follow the slope. */
  ring: (number | null)[];
  /** Level the ground the way the game does when something is built here. */
  flatten: boolean;
}

export const flatEdit = (): TerrainEdit => ({
  centre: 0,
  direction: 0,
  slope: 0,
  ring: [null, null, null, null, null, null],
  flatten: false,
});

/** Buildings the game places that production.json doesn't list, by their art id (from the kinds table). */
const GAME_BUILDINGS = Object.values(SPECIAL_KINDS).map((k) => k.art);

/**
 * Every building type the gallery shows: the production data's types, the
 * game's own buildings that aren't production (the HQ, houses, depots, trade
 * houses), and every building the art manifest knows (house-0..2 and
 * depot-0..2 as house and depot), so new art shows up without an edit here.
 */
export function galleryBuildingTypes(productionTypes: readonly string[], manifest: AssetManifest): string[] {
  const fromArt = Object.keys(manifest.buildings)
    .filter((id) => id !== '*')
    .map(typeOfArt);
  return [...new Set([...productionTypes, ...GAME_BUILDINGS, ...fromArt])].sort();
}

/**
 * The manifest with stand-in life effects on every building whose art has
 * none yet: a chimney's smoke (kinds in turn), a light pool at the entry and
 * sparks by the door. For the stress town only, so it measures the worst
 * case; the art's own markers are left as they are.
 */
export function withStandInLife(manifest: AssetManifest): AssetManifest {
  const kinds = ['hearth', 'soot', 'steam'] as const;
  const buildings: AssetManifest['buildings'] = {};
  Object.keys(manifest.buildings)
    .sort()
    .forEach((id, k) => {
      const spec = manifest.buildings[id]!;
      if (spec.effects || !spec.sockets) {
        buildings[id] = spec;
        return;
      }
      const house = lookOf(typeOfArt(id)).residents;
      buildings[id] = {
        ...spec,
        sockets: spec.sockets.map((s) => {
          const entry = s['entry']?.pos ?? [0, 0, 0.9];
          return {
            ...s,
            smoke_0: { pos: [0.1, 1.4, -0.1], yaw: 0 },
            ...(house
              ? {}
              : {
                  glow_0: { pos: [entry[0], 0, entry[2] - 0.2], yaw: 0 },
                  spark_0: { pos: [entry[0] + 0.3, 0.4, entry[2] - 0.3], yaw: 0 },
                }),
          };
        }),
        effects: {
          smoke_0: { kind: house ? 'hearth' : kinds[k % 3]!, rate: 1 },
          ...(house ? {} : { glow_0: { radius: 0.8 } }),
        },
      };
    });
  return { ...manifest, buildings };
}

/** Ready-made shapes for the terrain panel. */
export const PRESETS: Record<string, (e: TerrainEdit) => TerrainEdit> = {
  flat: () => flatEdit(),
  'gentle slope': (e) => ({ ...flatEdit(), direction: e.direction, slope: 1 }),
  'steep slope (build limit)': (e) => ({ ...flatEdit(), direction: e.direction, slope: 3 }),
  'very steep': (e) => ({ ...flatEdit(), direction: e.direction, slope: 6 }),
  // A ridge across the tile: the neighbours along it stay high, the ones off it fall away.
  ridge: () => ({ ...flatEdit(), centre: 3, ring: [3, -3, -3, 3, -3, -3] }),
  pit: () => ({ ...flatEdit(), centre: -4, ring: [0, 0, 0, 0, 0, 0] }),
  hump: () => ({ ...flatEdit(), centre: 4, ring: [1, 1, 1, 1, 1, 1] }),
  'one high neighbour': () => ({ ...flatEdit(), ring: [null, 6, null, null, null, null] }),
};

interface Building {
  id: number;
  garrison?: { job: string; count: number; training?: boolean };
  type: string;
  col: number;
  row: number;
  level: number;
  construction?: number;
  builders?: number;
  working: boolean;
  workers: number;
  variant: number;
}

export interface GalleryOptions {
  manifest: AssetManifest;
  /** Production building types and goods, from the game data. */
  buildingTypes: readonly string[];
  goods: readonly string[];
  /** Building variant to show in the states section. */
  variant: number;
  /** Every building turned this many 60° steps (0..5), as a player may turn it. Default 0. */
  rotation?: number;
  /**
   * A stress town after the gallery: this many working buildings (every type
   * in turn, every variant) and half as many lived-in houses, packed close,
   * for measuring frame time. 0 or absent: none.
   */
  stress?: number;
  /**
   * Porters walking back and forth in the stress town (needs `stress`), the
   * way the game moves them, for measuring settlers and their lanterns. 0 or absent: none.
   */
  walkers?: number;
}

/** Stress town spacing: columns and rows between buildings, and buildings per row. */
const STRESS_GAP_COL = 3;
const STRESS_GAP_ROW = 3;
const STRESS_PER_ROW = 38;

/** The gallery's layout and map. Change terrain with `edit`; read chunks with `chunk`. */
export class Gallery {
  readonly items: GalleryItem[] = [];
  readonly widthChunks = WIDTH_CHUNKS;
  readonly heightChunks: number;
  readonly frame: FrameSnapshot;
  /** Section headings: label and the tile they sit over. */
  readonly headings: { label: string; col: number; row: number }[] = [];
  private readonly cols: number;
  private readonly rows: number;
  private readonly terrain: Uint8Array;
  private readonly trees: Uint8Array;
  private readonly stumps: Uint8Array;
  private readonly footprint: Uint8Array;
  private readonly outcrops = new Map<number, number>();
  /** Heights as drawn: the flat ground with every item's edit applied. */
  heights: Int16Array;
  readonly edits = new Map<string, TerrainEdit>();
  private readonly byId = new Map<string, GalleryItem>();
  /** Porters and caravans that walk two tiles back and forth: id, two tiles, good index. */
  private readonly walkers: {
    id: number;
    a: [number, number];
    b: [number, number];
    good: number;
    caravan: boolean;
  }[] = [];
  private walkStep = 0;

  constructor(private readonly o: GalleryOptions) {
    const buildings: Building[] = [];
    const houses: NonNullable<FrameSnapshot['houses']> = [];
    const depots: NonNullable<FrameSnapshot['depots']> = [];
    const figures: FrameFigure[] = [];
    const piles: number[] = [];
    const treeTiles: [number, number, number, number][] = [];
    let row = 6;
    const add = (section: string, id: string, label: string, col: number, r: number) => {
      const item = { id, label, section, col, row: r };
      this.items.push(item);
      this.byId.set(id, item);
      return item;
    };
    const mf = o.manifest;
    const variantsOf = (type: string) => buildingSpec(mf, type).variants?.length ?? 1;
    let nextId = 1;

    // Buildings by state, and every variant of each.
    const types = galleryBuildingTypes(o.buildingTypes, mf);
    const statesCol = 8;
    const variantsCol = statesCol + STATES.length * GAP_COL + 6;
    this.headings.push({ label: `Buildings by state (variant ${o.variant})`, col: statesCol, row: row - 3 });
    this.headings.push({ label: 'Every variant, working', col: variantsCol, row: row - 3 });
    for (const type of types) {
      const count = variantsOf(type);
      STATES.forEach((s, k) => {
        const col = statesCol + k * GAP_COL;
        const b: Building = {
          id: nextId++,
          type,
          col,
          row,
          level: 0,
          working: s.working,
          ...crewOf(type, s.working),
          variant: o.variant % count,
        };
        if (s.construction !== null) {
          b.construction = s.construction;
          b.builders = s.builders;
        }
        buildings.push(b);
        add('buildings', `b:${type}:${k}`, `${type} · ${s.label}`, col, row);
      });
      for (let v = 0; v < Math.min(count, MAX_VARIANTS); v++) {
        const col = variantsCol + v * GAP_COL;
        buildings.push({
          id: nextId++,
          type,
          col,
          row,
          level: 0,
          working: true,
          ...crewOf(type, true),
          variant: v,
        });
        add('variants', `v:${type}:${v}`, `${type} · v${v}`, col, row);
      }
      row += GAP_ROW;
    }

    // Homes and depots as the game draws finished ones.
    row += 4;
    this.headings.push({ label: 'Houses, quarters and depots', col: statesCol, row: row - 3 });
    let col = statesCol;
    for (let level = 0; level < 3; level++) {
      for (const residents of [0, 3]) {
        houses.push({ id: nextId++, col, row, level, quarters: false, residents, variant: o.variant });
        add(
          'homes',
          `h:${level}:${residents}`,
          `house-${level} · ${residents ? 'lived in' : 'empty'}`,
          col,
          row,
        );
        col += GAP_COL;
      }
    }
    // The HQ as the game draws a founded one: a depot that is also the first settlers' quarters.
    depots.push({ id: nextId++, col, row, level: 0, radius: 6, network: 0, variant: o.variant, hq: true });
    houses.push({ id: nextId++, col, row, level: 0, quarters: true, residents: 5 });
    add('homes', 'hq', 'HQ (depot and quarters)', col, row);
    col += GAP_COL;
    for (let level = 0; level < 3; level++) {
      depots.push({ id: nextId++, col, row, level, radius: 4, network: 0, variant: o.variant });
      add('homes', `d:${level}`, `depot-${level}`, col, row);
      col += GAP_COL;
    }
    for (let level = 0; level < 2; level++) {
      depots.push({
        id: nextId++,
        col,
        row,
        level,
        radius: 5,
        network: 0,
        variant: o.variant,
        type: 'mountain-depot',
      });
      add('homes', `md:${level}`, `mountain-depot-${level}`, col, row);
      col += GAP_COL;
    }
    row += GAP_ROW;

    // Settlers: every job in every clip.
    row += 4;
    const jobs = [
      ...new Set([
        'porter',
        'builder',
        'caravan',
        ...Object.keys(o.manifest.jobs ?? {}).filter((j) => j !== '*'),
      ]),
    ];
    const clips = (job: string) => [
      { label: 'idle', clip: 'idle' },
      { label: 'walk', clip: 'walk', pace: 2.5 },
      { label: 'walk-carry', clip: 'walk-carry', pace: 2.5, good: 'logs' },
      { label: 'work', clip: o.manifest.jobs?.[job]?.work ?? 'work', good: o.manifest.jobs?.[job]?.carry },
      { label: 'work-hammer', clip: 'work-hammer' },
    ];
    this.headings.push({ label: 'Settlers by job and clip', col: statesCol, row: row - 3 });
    for (const job of jobs) {
      clips(job).forEach((c, k) => {
        const fc = statesCol + k * SETTLER_GAP_COL;
        figures.push({
          col: fc,
          row,
          job,
          clip: c.clip,
          yaw: c.pace ? Math.PI / 2 : 0,
          ...(c.good ? { good: c.good } : {}),
          ...(c.pace ? { pace: c.pace } : {}),
        });
        add('settlers', `s:${job}:${c.label}`, `${job} · ${c.label}`, fc, row);
      });
      row += SETTLER_GAP_ROW;
    }
    // Real walkers, the way the game moves porters and caravans: tile to tile from snapshots.
    const logs = o.goods.indexOf('logs');
    this.walkers.push(
      { id: 1, a: [statesCol, row], b: [statesCol + 3, row], good: -1, caravan: false },
      { id: 2, a: [statesCol + 6, row], b: [statesCol + 9, row], good: logs, caravan: false },
      { id: 3, a: [statesCol + 13, row], b: [statesCol + 17, row], good: logs, caravan: true },
      { id: 4, a: [statesCol + 21, row], b: [statesCol + 25, row], good: -1, caravan: true },
    );
    add('settlers', 'w:porter', 'porter (game walk)', statesCol + 1, row);
    add('settlers', 'w:porter-logs', 'porter + logs (game walk)', statesCol + 7, row);
    add('settlers', 'w:caravan', 'caravan laden', statesCol + 15, row);
    add('settlers', 'w:caravan-empty', 'caravan unladen', statesCol + 23, row);
    row += GAP_ROW;

    // Nature: trees by species and stage, stumps, stone outcrops.
    row += 4;
    this.headings.push({ label: 'Trees, stumps and rocks', col: statesCol, row: row - 3 });
    const species: [string, number, (hash: number) => boolean][] = [
      // Leafy on grass unless the tile hash mixes in a pine.
      ['leafy (grass)', TERRAIN('grass'), (h) => (h >>> 20) % 100 >= 15],
      ['spruce (tundra)', TERRAIN('tundra'), () => true],
      ['pine (mountain)', TERRAIN('mountain'), () => true],
    ];
    for (const [name, terrain, wants] of species) {
      for (let stage = 1; stage <= 4; stage++) {
        let tc = statesCol + (stage - 1) * GAP_COL;
        for (let dc = 0; dc < GAP_COL - 1 && !wants(tileHash(tc, row)); dc++) tc++;
        treeTiles.push([tc, row, stage, terrain]);
        add('nature', `t:${name}:${stage}`, `${name} · stage ${stage}`, tc, row);
      }
      row += GAP_ROW;
    }
    const natureRow = row;
    add('nature', 'n:stump', 'stump', statesCol, natureRow);
    for (let stage = 0; stage < 4; stage++)
      add(
        'nature',
        `n:outcrop:${stage}`,
        `stone outcrop · stage ${stage}`,
        statesCol + (stage + 1) * GAP_COL,
        natureRow,
      );
    row += GAP_ROW;

    // Goods piles at a doorstep with no building: one, a few, a full stack.
    row += 4;
    this.headings.push({ label: 'Goods piles (1, 4, 12)', col: statesCol, row: row - 3 });
    const perRow = 8;
    o.goods.forEach((good, g) => {
      const gc = statesCol + (g % perRow) * (GAP_COL * 3 + 2);
      const gr = row + Math.floor(g / perRow) * GAP_ROW;
      [1, 4, 12].forEach((amount, k) => {
        piles.push(gc + k * GAP_COL, gr, g, amount);
        add('goods', `g:${good}:${amount}`, `${good} ×${amount}`, gc + k * GAP_COL, gr);
      });
    });
    row += Math.ceil(o.goods.length / perRow) * GAP_ROW + 6;

    // Stress town: many working buildings and lived-in houses, close together.
    const stress = o.stress ?? 0;
    if (stress > 0) {
      row += 4;
      this.headings.push({ label: `Stress town (${stress} working)`, col: statesCol, row: row - 3 });
      add('stress', 'stress', 'stress town', statesCol, row);
      const workshops = types.filter((t) => !GAME_BUILDINGS.includes(t));
      const homes = Math.floor(stress / 2);
      for (let k = 0; k < stress + homes; k++) {
        const c = statesCol + (k % STRESS_PER_ROW) * STRESS_GAP_COL;
        const r = row + Math.floor(k / STRESS_PER_ROW) * STRESS_GAP_ROW;
        if (k < stress) {
          const type = workshops[k % workshops.length]!;
          const variant = Math.floor(k / workshops.length) % variantsOf(type);
          buildings.push({
            id: nextId++,
            type,
            col: c,
            row: r,
            level: 0,
            working: true,
            workers: 1,
            variant,
          });
        } else
          houses.push({
            id: nextId++,
            col: c,
            row: r,
            level: k % 3,
            quarters: false,
            residents: 3,
            variant: k,
          });
      }
      // Porters on the rows between the buildings, four tiles each way, half of them laden.
      const lines = Math.ceil((stress + homes) / STRESS_PER_ROW) * 2;
      const span = (STRESS_PER_ROW - 1) * STRESS_GAP_COL - 4;
      for (let k = 0; k < (o.walkers ?? 0); k++) {
        const line = k % lines;
        const r = row + Math.floor(line / 2) * STRESS_GAP_ROW + 1 + (line % 2);
        const c = statesCol + ((Math.floor(k / lines) * 7 + line * 3) % span);
        this.walkers.push({
          id: 10_000 + k,
          a: [c, r],
          b: [c + 4, r],
          good: k % 2 === 0 ? k % o.goods.length : -1,
          caravan: false,
        });
      }
      row += Math.ceil((stress + homes) / STRESS_PER_ROW) * STRESS_GAP_ROW + 4;
    }

    this.heightChunks = Math.ceil(row / CHUNK_SIZE);
    this.cols = WIDTH_CHUNKS * CHUNK_SIZE;
    this.rows = this.heightChunks * CHUNK_SIZE;
    const n = this.cols * this.rows;
    this.terrain = new Uint8Array(n).fill(TERRAIN('grass'));
    this.trees = new Uint8Array(n);
    this.stumps = new Uint8Array(n);
    this.footprint = new Uint8Array(n);
    this.heights = new Int16Array(n).fill(BASE_HEIGHT);
    for (const [tc, tr, stage, terrain] of treeTiles) {
      this.trees[tr * this.cols + tc] = stage;
      this.terrain[tr * this.cols + tc] = terrain;
      for (const [dc, dr] of offsetSteps(tr)) this.terrain[(tr + dr) * this.cols + tc + dc] = terrain;
    }
    this.stumps[natureRow * this.cols + statesCol] = 1;
    for (let stage = 0; stage < 4; stage++)
      this.outcrops.set(natureRow * this.cols + statesCol + (stage + 1) * GAP_COL, stage);
    // Footprints, as World would set them: the door where the rotation puts it, walls round it.
    // The renderer turns each model by its door, as in the game.
    const door = doorOfRotation(o.rotation ?? 0);
    for (const s of [...buildings, ...houses, ...depots]) {
      const steps = offsetSteps(s.row);
      this.footprint[s.row * this.cols + s.col] = door + 1;
      steps.forEach(([dc, dr], d) => {
        const i = (s.row + dr) * this.cols + s.col + dc;
        if (d !== door && this.footprint[i] === 0) this.footprint[i] = FOOTPRINT_WALL;
      });
    }

    this.frame = {
      tick: 0,
      buildings,
      houses,
      depots,
      goods: [...o.goods],
      figures,
      piles: Int32Array.from(piles),
    };
    this.stepWalkers();
  }

  /** Where the camera starts: the first section's top left. */
  get start(): { col: number; row: number } {
    return { col: 30, row: 20 };
  }

  item(id: string): GalleryItem | undefined {
    return this.byId.get(id);
  }

  /** The item nearest a tile, within two steps, or null. */
  itemAt(col: number, row: number): GalleryItem | null {
    const here = offsetToAxial(col, row);
    let best: GalleryItem | null = null;
    let bestD = 3;
    for (const item of this.items) {
      const d = hexDistance(here, offsetToAxial(item.col, item.row));
      if (d < bestD) {
        bestD = d;
        best = item;
      }
    }
    return best;
  }

  /** Move the game-style walkers one tile along, and return the new frame. */
  stepWalkers(): FrameSnapshot {
    this.walkStep++;
    const porters: number[] = [];
    const caravans: number[] = [];
    for (const w of this.walkers) {
      const span = w.b[0] - w.a[0];
      const k = this.walkStep % (2 * span);
      const col = w.a[0] + (k <= span ? k : 2 * span - k);
      (w.caravan ? caravans : porters).push(col, w.a[1], w.good, w.id);
    }
    (this.frame as { tick: number }).tick = this.walkStep;
    this.frame.porters = Int32Array.from(porters);
    this.frame.caravans = Int32Array.from(caravans);
    return this.frame;
  }

  /**
   * Set the terrain edit of an item (null = back to flat) and recompute the
   * heights. Returns the chunks whose heights changed.
   */
  edit(id: string, edit: TerrainEdit | null): number[] {
    if (edit) this.edits.set(id, edit);
    else this.edits.delete(id);
    return this.recompute();
  }

  /** Every edit gone. Returns the chunks whose heights changed. */
  resetAll(): number[] {
    this.edits.clear();
    return this.recompute();
  }

  /** The height the edit gives a tile near an item, before any levelling. */
  private shaped(item: GalleryItem, e: TerrainEdit, col: number, row: number): number {
    const steps = offsetSteps(item.row);
    const dir = steps.findIndex(([dc, dr]) => item.col + dc === col && item.row + dr === row);
    if (dir >= 0 && e.ring[dir] !== null && e.ring[dir] !== undefined) return BASE_HEIGHT + e.ring[dir]!;
    const p = offsetToWorld(col, row);
    const c = offsetToWorld(item.col, item.row);
    const angle = (e.direction * Math.PI) / 6;
    // World z runs south, so "rising north" is towards -z.
    const along = ((p.x - c.x) * Math.cos(angle) - (p.y - c.y) * Math.sin(angle)) / SQRT3;
    const centre = col === item.col && row === item.row ? e.centre : 0;
    return BASE_HEIGHT + centre + Math.round(e.slope * along);
  }

  private recompute(): number[] {
    const next = new Int16Array(this.heights.length).fill(BASE_HEIGHT);
    const inMap = (c: number, r: number) => c >= 0 && r >= 0 && c < this.cols && r < this.rows;
    for (const id of [...this.edits.keys()].sort()) {
      const item = this.byId.get(id);
      const e = this.edits.get(id)!;
      if (!item) continue;
      const here = offsetToAxial(item.col, item.row);
      for (let r = item.row - EDIT_RADIUS; r <= item.row + EDIT_RADIUS; r++) {
        for (let c = item.col - EDIT_RADIUS - 1; c <= item.col + EDIT_RADIUS + 1; c++) {
          if (!inMap(c, r) || hexDistance(here, offsetToAxial(c, r)) > EDIT_RADIUS) continue;
          next[r * this.cols + c] = this.shaped(item, e, c, r);
        }
      }
      if (e.flatten) {
        levelPad(
          {
            height: (c, r) => next[r * this.cols + c]!,
            setHeight: (c, r, h) => void (next[r * this.cols + c] = h),
            fixed: (c, r) => !inMap(c, r),
          },
          item.col,
          item.row,
        );
      }
    }
    const changed = new Set<number>();
    for (let i = 0; i < next.length; i++) {
      if (next[i] === this.heights[i]) continue;
      const col = i % this.cols;
      const row = (i - col) / this.cols;
      changed.add((row >> CHUNK_SHIFT) * WIDTH_CHUNKS + (col >> CHUNK_SHIFT));
    }
    this.heights = next;
    return [...changed].sort((a, b) => a - b);
  }

  /** Heights of an item's tile and its six neighbours (east first), in steps. */
  ringHeights(item: GalleryItem): { centre: number; ring: number[] } {
    const at = (c: number, r: number) => this.heights[r * this.cols + c] ?? BASE_HEIGHT;
    return {
      centre: at(item.col, item.row),
      ring: offsetSteps(item.row).map(([dc, dr]) => at(item.col + dc, item.row + dr)),
    };
  }

  /** One chunk of the gallery map, as World sends chunks to the renderer. */
  chunk(index: number): WorldChunkData {
    const baseCol = (index % WIDTH_CHUNKS) * CHUNK_SIZE;
    const baseRow = Math.floor(index / WIDTH_CHUNKS) * CHUNK_SIZE;
    const pick = <T extends Int16Array<ArrayBuffer> | Uint8Array<ArrayBuffer>>(
      src: Int16Array | Uint8Array,
      out: T,
    ): T => {
      for (let i = 0; i < CHUNK_TILES; i++) {
        const col = baseCol + (i & (CHUNK_SIZE - 1));
        const row = baseRow + (i >> CHUNK_SHIFT);
        out[i] = src[row * this.cols + col]!;
      }
      return out;
    };
    const outcrops: number[] = [];
    for (const [tile, stage] of [...this.outcrops].sort((a, b) => a[0] - b[0])) {
      const col = tile % this.cols;
      const row = (tile - col) / this.cols;
      if (
        col >> CHUNK_SHIFT !== index % WIDTH_CHUNKS ||
        row >> CHUNK_SHIFT !== Math.floor(index / WIDTH_CHUNKS)
      )
        continue;
      // The renderer draws outcrops by depletion stage; the kind doesn't matter here.
      outcrops.push(((row - baseRow) << CHUNK_SHIFT) | (col - baseCol), 0, stage);
    }
    return {
      index,
      height: pick(this.heights, new Int16Array(CHUNK_TILES)),
      terrain: pick(this.terrain, new Uint8Array(CHUNK_TILES)),
      trees: pick(this.trees, new Uint8Array(CHUNK_TILES)),
      deposits: new Int32Array(0),
      outcrops: Int32Array.from(outcrops),
      hints: new Int32Array(0),
      layers: {
        stumps: pick(this.stumps, new Uint8Array(CHUNK_TILES)),
        footprint: pick(this.footprint, new Uint8Array(CHUNK_TILES)),
      },
    };
  }
}
