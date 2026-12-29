import type { WorldChunkData, WorldSnapshot } from '@game/world';
import type { AssetManifest } from './assets';

/** Calendar position, for the sun, the seasons and lit windows. */
export interface FrameTime {
  tickOfDay: number;
  ticksPerDay: number;
  /** Season name from the time config, such as "winter". */
  season: string;
  /** Day within the season, from 0. */
  day: number;
  daysPerSeason: number;
  /** A bad season the game is in now: 'dry-summer' or 'hard-winter'. Never of one to come. */
  bad?: string;
  /** Season names in order, for the weather of the days around this one. Left out, `season` counts for all. */
  seasons?: readonly string[];
}

/** A production building as the renderer draws it. */
export interface FrameBuilding {
  id: number;
  /** Building type id from the production data, such as "woodcutter". */
  type: string;
  col: number;
  row: number;
  level: number;
  /** Someone works here right now. */
  working: boolean;
  /** Workers assigned, whether or not they work right now (they still commute). */
  workers?: number;
  /** Guards or soldiers on duty here, dressed as `job`; `training`: a recruit practises outside. */
  garrison?: { job: string; count: number; training?: boolean };
  /**
   * Construction progress in percent, 0 (staked out) to 100 (finished).
   * Left out for finished buildings.
   */
  construction?: number;
  /** Builders at work on a construction site. */
  builders?: number;
  /** Finds nothing to work in reach, e.g. a farm without field land: it draws no fields. */
  noResource?: boolean;
  /** Model variant to draw; left out, the tile's hash picks one (debug views set it). */
  variant?: number;
  /**
   * Turned this many 60° steps (0..5) from its default look, as the player
   * placed it. Left out, its door on the map says (debug views set it).
   */
  rotation?: number;
  /** Its worker works away from the building, on this tile (a prospector digging). */
  workAt?: { col: number; row: number };
  /**
   * Tiers finished (the Charter): one `<type>-pennant` prop planted at each of
   * the model's sockets tier_0, tier_1, … up to this many. Nothing without the sockets.
   */
  tiers?: number;
  /**
   * Extensions built onto it (production extension ids, e.g. "porter-station"),
   * in the order built. Each draws beside the building: the manifest's
   * `<type>.<id>` or `ext.<id>` model, else a small placeholder shed.
   */
  extensions?: string[];
  /** Whose it is, as for borders. Above 1 (other people's) a flag in their colour stands beside it. Left out: the player's. */
  owner?: number;
}

export interface FrameHouse {
  id: number;
  col: number;
  row: number;
  level: number;
  /** The HQ's quarters for the first settlers: drawn as part of the HQ, not as a house. */
  quarters: boolean;
  residents: number;
  /** Model variant to draw; left out, the tile's hash picks one (debug views set it). */
  variant?: number;
  /**
   * Turned this many 60° steps (0..5) from its default look, as the player
   * placed it. Left out, its door on the map says (debug views set it).
   */
  rotation?: number;
}

export interface FrameDepot {
  id: number;
  col: number;
  row: number;
  level: number;
  /** Area radius in tiles. */
  radius: number;
  network: number;
  /** The headquarters: drawn with its own model. */
  hq?: boolean;
  /** Its depot type (mountain-depot), drawn with that type's art; left out for a plain depot. */
  type?: string;
  /** Model variant to draw; left out, the tile's hash picks one (debug views set it). */
  variant?: number;
  /**
   * Turned this many 60° steps (0..5) from its default look, as the player
   * placed it. Left out, its door on the map says (debug views set it).
   */
  rotation?: number;
}

/**
 * A settler placed by hand rather than by the game, for debug views such as
 * the graphics gallery: every job in every animation, without a game running.
 */
export interface FrameFigure {
  col: number;
  row: number;
  /** Job id from the manifest's `jobs` (porter, builder, woodcutter…): picks the hat and tool. */
  job: string;
  /** Animation clip: idle, walk, walk-carry, work, work-hammer… */
  clip: string;
  /** Facing in radians; 0 faces south (the camera). */
  yaw?: number;
  /** Good id carried in both hands. */
  good?: string;
  /** Walk back and forth over this many world units, facing the way it goes. 0 or left out: stays put. */
  pace?: number;
}

/** The outline of one owner's land. */
export interface FrameBorder {
  /** Whose land it goes around: 1 = the player's, above that other people's. */
  owner: number;
  /** Every side with someone else's or nobody's land beyond it: col, row, side (World's `offsetSteps` order), per side. */
  edges: Int32Array;
}

/** A see-through building where the player is about to place one, turned as it would stand. */
export interface GhostBuilding {
  /** Building type as in FrameBuilding (house, depot, hq, trade-house, a production type). */
  type: string;
  col: number;
  row: number;
  /** 0..5 steps of 60° from the default look (see FrameBuilding.rotation). */
  rotation: number;
}

/** How a highlighted tile is drawn. */
export type HighlightStyle =
  | 'zone'
  | 'claim'
  | 'hover'
  | 'valid'
  | 'invalid'
  | 'selected'
  | 'area'
  | 'planned'
  | 'ghost'
  | 'unserved'
  | 'site'
  | 'find'
  | 'route';

/**
 * A tile the UI wants marked, for hover, placement previews and selection.
 * Area styles (`zone`, `claim`, `area`, `planned`, `ghost`, `route`) also draw a rim around each area
 * their tiles make up. A tile may be listed more than once: overlapping areas
 * show darker there. `unserved` marks tiles inside an area that its porters
 * can't reach (below a cliff, across water). `claim` is land a guard tower
 * would win. `zone` is the start zone the
 * headquarters must go in. `route` is a way between two depots, drawn over
 * trees and buildings.
 */
export interface Highlight {
  col: number;
  row: number;
  style: HighlightStyle;
  /** Draw in this depot network's colour (as on the logistics map) instead of the style's. */
  network?: number;
}

/** The parts of a simulation snapshot the renderer draws. */
export interface FrameSnapshot {
  tick: number;
  /** The map's seed, which decides the weather. Left out, it stays clear. */
  seed?: number;
  world?: WorldSnapshot;
  time?: FrameTime;
  buildings?: FrameBuilding[];
  houses?: FrameHouse[];
  depots?: FrameDepot[];
  /** Good ids; porters and piles refer to goods by index into this list. */
  goods?: string[];
  /** Walking porters: col, row, good index (-1 = empty hands), porter id, per porter. */
  porters?: Int32Array;
  /** Trade caravans on the road, laid out like porters (good index into `goods`, -1 = unladen). */
  caravans?: Int32Array;
  /** A raiding band, laid out like porters: its raiders share a tile and walk side by side. */
  raiders?: Int32Array;
  /** Per raider in `raiders`: twice their wounds, plus 1 while fighting. */
  raidersState?: Int32Array;
  /** Soldiers outside a building: col, row, twice their wounds plus 1 while fighting, id, per soldier. */
  soldiers?: Int32Array;
  /** Other people's soldiers, laid out like `soldiers`: each carries a pennant in `owner`'s colour. */
  otherSoldiers?: { owner: number; men: Int32Array };
  /** Doorstep piles: col, row, good index, amount. */
  piles?: Int32Array;
  /**
   * Trade links between trade houses: col, row, col, row, linked, per pair.
   * linked = 1 for a link the player made; 0 for two unlinked houses, which may trade with each other too.
   */
  tradeLinks?: Int32Array;
  /** Settlers placed by hand, for debug views. The game never sends these. */
  figures?: FrameFigure[];
  /**
   * Prospecting: which deposit kinds are hidden (by World's kind index), and
   * whether the game shows them all (hidden deposits off). Finds come with the
   * world chunks, in the knowledge layer.
   */
  minerals?: { hidden: boolean[]; revealAll: boolean };
  /** Everyone's land, one border around all of each owner's. Left out in a game without borders. */
  borders?: readonly FrameBorder[];
  /** Finds for the logistics map's Minerals layer: col, row, deposit kind index, per find. */
  mineralFinds?: Int32Array;
}

/**
 * The map from above, for the minimap: the whole map coarsely, and a sharper
 * square for every chunk the camera has been to. All pictures are RGBA, north
 * row first.
 */
export interface MapImage {
  /** Tiles per pixel of the whole map's picture along each axis. */
  cellTiles: number;
  w: number;
  h: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
  /** Per chunk index: its square, `chunkPixels` a side. A new array when it changed. */
  chunks: ReadonlyMap<number, Uint8ClampedArray<ArrayBuffer>>;
  chunkPixels: number;
  /** Goes up whenever a chunk's square changed. */
  version: number;
}

/** View settings that override what the snapshot says. For playtests and art review; never game state. */
export interface ViewOverrides {
  /** Construction progress in percent for every building, or null to follow the game. */
  construction: number | null;
  /** Hour of day 0..24, or null to follow the game clock. */
  hour: number | null;
  /** Season name, 'dry-summer' or 'hard-winter', or null to follow the game calendar. */
  season: string | null;
  /** Weather name (see weather.ts), or null to follow the map's own weather (see weatherCalendar.ts). */
  weather: string | null;
}

/**
 * Where the last frame's CPU time went and how much was drawn, for the
 * performance overlay. Times are milliseconds of the last `render`, by part:
 * terrain (chunks, trees, joins), buildings (laid out again only when
 * something changed), settlers, effects (smoke, lights, lanterns), overlays
 * (logistics map, highlights) and submit (handing the frame to the GPU).
 */
export interface FrameStats {
  cpu: {
    terrain: number;
    buildings: number;
    settlers: number;
    effects: number;
    overlays: number;
    submit: number;
  };
  /** Draw calls and triangles of the last frame, shadow passes included. */
  drawCalls: number;
  triangles: number;
  /** Things drawn: buildings, walking porters and caravans, loaded map chunks. */
  counts: { buildings: number; walkers: number; chunks: number };
}

/** Someone seen at work, or in a fight, in the last frame. */
export interface SeenWorker {
  /** The building they work at or on; below zero for soldiers and raiders. */
  id: number;
  /** Building type, `builder`, `soldier` or `raider`. */
  job: string;
  /** The animation they play, and how many rounds of it they have done (the fraction is where in it they are). */
  clip: string;
  phase: number;
  /** Where on the canvas: -1..1 from left to right and from bottom to top. */
  x: number;
  y: number;
}

/** What kind of place and time the view shows. */
export interface Surroundings {
  /** Hour of the day, 0..24. */
  hour: number;
  season: string;
  /** How much of the view is water, and how much is wooded, 0..1. */
  water: number;
  trees: number;
  /** How hard it rains and snows and how hard the wind blows, 0..1, as drawn: they come and go slowly. */
  rain: number;
  snowfall: number;
  wind: number;
  /** The latest lightning: `count` goes up by one per strike, `distance` is 0 (right here) to 1 (far off). */
  lightning: { count: number; distance: number };
}

/**
 * Draws the game. Reads snapshots only, never changes game state: anything the
 * player does goes to the simulation as a command. Any implementation (three.js
 * now, something custom or native later) can replace another without touching game code.
 */
export interface Renderer {
  /** Graphics backend in use, for display and bug reports. */
  readonly backend: string;
  /** A new simulation snapshot arrived. */
  update(snapshot: FrameSnapshot): void;
  /**
   * Map chunks the camera needs and doesn't have yet, nearest first. What is
   * drawn depends only on the camera; asking for chunks never changes the game.
   */
  wantedChunks(max: number): number[];
  /** Chunk data that arrived for a `wantedChunks` request. */
  loadChunks(chunks: readonly WorldChunkData[]): void;
  /** Draw a frame. `alpha` in [0, 1] is how far we are from the last snapshot towards the next. */
  render(alpha: number): void;
  /** Canvas size in CSS pixels. */
  resize(width: number, height: number): void;
  panBy(dxPixels: number, dyPixels: number): void;
  zoomBy(factor: number): void;
  /** Centre the camera on a tile. */
  lookAt(col: number, row: number): void;
  /** Set the zoom, clamped to `zoomRange`. 1 shows about 60 world units top to bottom. */
  setZoom(zoom: number): void;
  /** `map`: below this zoom the logistics map takes over from settlers and buildings. */
  readonly zoomRange: { min: number; max: number; detail: number; map: number };
  /** The tile at the centre of the view, and the zoom. */
  camera(): { col: number; row: number; zoom: number };
  /** How much ground the view covers, in world units at hex radius 1 (as `offsetToWorld`). */
  viewSize(): { width: number; depth: number };
  /** Workers and fighters on the canvas in the last frame, for their sounds. Nobody in the logistics map, which draws no settlers. */
  workersInView(): SeenWorker[];
  /** The place and time in view, for the sounds of nature. */
  surroundings(): Surroundings;
  /** The map from above, for the minimap; null before the first snapshot. */
  mapImage(): MapImage | null;
  /** Debug overlays by name, and whether each is on. */
  overlays(): Record<string, boolean>;
  setOverlay(name: string, on: boolean): void;
  /** Current view overrides. */
  overrides(): ViewOverrides;
  setOverride<K extends keyof ViewOverrides>(name: K, value: ViewOverrides[K]): void;
  /** Models still loading, and models that failed (drawn as placeholders). */
  assetStatus(): { loading: number; failed: string[] };
  /** The tile under a canvas point (CSS pixels from the canvas's top left), or null if none is there. */
  pickTile(x: number, y: number): { col: number; row: number } | null;
  /** Where a tile's centre on the ground shows on the canvas, in CSS pixels, or null if the tile isn't loaded. */
  tileToScreen(col: number, row: number): { x: number; y: number } | null;
  /** Replace the highlighted tiles. The UI decides what is marked; the renderer only draws it. */
  setHighlights(list: readonly Highlight[]): void;
  /** Show a see-through building where the player is placing one, or none. */
  setGhost(ghost: GhostBuilding | null): void;
  /** Where the last frame's time went, for the performance overlay. */
  frameStats(): FrameStats;
  /** Draw a frame now and return it as a PNG data URL. Only the 3D view, no HTML on top. */
  capture(): string;
  dispose(): void;
}

export interface RendererOptions {
  /** Draw the hidden mineral deposits. A debug view: players never see this. */
  showDeposits?: boolean;
  /** Which models and colours to draw things with. Without it everything is a placeholder. */
  assets?: AssetManifest;
  /** URL for a model file named in the manifest; null if the file is missing. */
  assetUrl?: (file: string) => string | null;
  /** Canvas pixels per CSS pixel (the graphics setting). Default: the screen's, up to 2. */
  pixelRatio?: number;
  /** Smooth jagged edges. Default on. */
  antialias?: boolean;
  /**
   * Clock for animations in milliseconds: walks, work loops, sails, water.
   * Default `performance.now`. A debug view passes its own to pause and step them.
   */
  clock?: () => number;
}
