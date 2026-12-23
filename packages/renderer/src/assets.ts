/**
 * The asset manifest: which model or placeholder draws each thing the game
 * shows. Plain data (the base game's is mods/base/assets.json), so new art
 * drops in by editing the manifest, and mods can add their own.
 *
 * Model paths are relative to the art model folder. `{season}` in a path is
 * replaced by the season's art (see `seasonArt`), `{stage}` by 0..5.
 * Colours are palette names (art/palette.json) or "#rrggbb".
 */
import { buildingSpec, isKindArt } from './three/standing';
export interface AssetManifest {
  /** Palette colour names to sRGB hex. */
  palette: Record<string, string>;
  /** Model units (metres) to world units. A hex tile is about 1.73 world units across. */
  scale: number;
  /** Game season name to the season the art was made for. */
  seasonArt: Record<string, string>;
  /** Terrain name to colour. */
  terrain: Record<string, string>;
  /** Terrains with grass or forest floor: they take the season tint and get worn into paths. */
  vegetated: string[];
  /** How the `path-band` and `road` layers are drawn. */
  paths: PathStyle;
  trees: TreeStyle;
  /** Natural models by id (catalog `nature` assets: rocks, bushes, stumps…), variants with `{season}`. */
  nature?: Record<string, string[]>;
  /** Small things scattered over the land by tile hash: grass, flowers, bushes, rocks. Looks only. */
  decor?: DecorRule[];
  /** By building type id; `*` for types with no entry. */
  buildings: Record<string, ModelSpec>;
  depot: ModelSpec;
  house: ModelSpec;
  /** The headquarters: the first depot, with the first settlers' quarters. */
  hq: ModelSpec;
  porter: ModelSpec;
  /** A worker standing by a building that is working. */
  worker: ModelSpec;
  /** The animated settler (vertex animation textures) from the art catalog. Without it, placeholders. */
  settler?: { vat: string };
  /** Extra scale for settlers (and what they carry), so they read among buildings and trees. */
  settlerScale?: number;
  /** Things settlers wear or hold, by id (hat-*, tool-*): variant files. */
  props?: Record<string, string[]>;
  /** Sockets of a prop's variants, where it has any (the caravan's carry_* and lead). */
  propSockets?: Record<string, Record<string, Socket>[]>;
  /** Life effects of props that have any (the Charter's pennants turn with the wind), by socket name. */
  propEffects?: Record<string, Record<string, LifeEffect>>;
  /** What settlers of a job wear, hold and do: by building type, `porter` for porters, `*` otherwise. */
  jobs?: Record<string, JobSpec>;
  /** By good id; `*` for goods with no entry. */
  goods: Record<string, GoodSpec>;
}

export interface TreeStyle {
  leafy: string;
  pine: string;
  pineTerrains: string[];
  scale?: number;
  /**
   * Catalog trees by species, then growth stage (0 = sapling), then variants;
   * `{season}` in the paths. Replaces `leafy` and `pine` when present.
   */
  models?: Record<string, string[][]>;
  /** Extra scale for `models`: trees read larger than life from above. */
  modelScale?: number;
  /** Species on terrains that have none here: the default, then by terrain name. */
  species?: {
    default: string;
    terrains?: Record<string, string>;
    mix?: { species: string; percent: number };
  };
}

export interface DecorRule {
  /** Nature model id (see `nature`). */
  model: string;
  /** Terrains it grows on. */
  terrains: string[];
  /** Chance per tile without a tree, in percent. */
  percent: number;
  /** Also needs a water tile next to it (reeds). */
  shore?: boolean;
  scale?: number;
}

export interface JobSpec {
  /** Prop ids (see `props`). */
  hat?: string;
  tool?: string;
  /** Animation clip while working, such as "work" or "work-hammer". */
  work?: string;
  /** Clip while walking with nothing in the hands but a tool; "walk" when left out. */
  walk?: string;
  /** Clip while fighting (raiders, soldiers); `work` when left out. */
  fight?: string;
  /** One-off clips for a wound and for a death; the last is held for a while. None when left out. */
  hit?: string;
  fall?: string;
  /** Prop id worn on the back (a shield, a cloak). */
  back?: string;
  /** Good held on the carry socket while working (the miller's sack in work-carry-sack). */
  carry?: string;
}

/** A place on a model: position in world units (front is +z) and a turn about y. */
export interface Socket {
  pos: [number, number, number];
  yaw: number;
}

/** How a good stacks in a pile: a grid of cols (x) by rows (z) per layer, layers up by step y. */
export interface StackSpec {
  cols: number;
  rows: number;
  step: [number, number, number];
  max: number;
  /** Each layer one row shorter, like a log pile. */
  taper?: boolean;
  /** Side by side, never stacked (animals). */
  spread?: boolean;
}

export interface PathStyle {
  /** Colour per wear band from 1 up (band 0 is untouched ground). */
  bands: string[];
  mud: string;
  /** Layer values from this one up are muddy: value - mudFrom is the band. */
  mudFrom: number;
  /** Stones of a paved road (the `road` layer). */
  paved?: string;
}

/** A model file, a set of construction stage files, or a placeholder made from simple shapes. */
export interface ModelSpec {
  /** One model, `{season}` allowed. */
  model?: string;
  /** Six construction stage models, `{stage}` 0..5 in the path. */
  stages?: string;
  /**
   * Art-catalog variants: one is picked per tile by a stable hash. These are in
   * world units already (`hexUnits`) and carry their own construction stages.
   */
  variants?: string[];
  /** The model is in world units, so the manifest's `scale` doesn't apply. */
  hexUnits?: boolean;
  /** Drawn until the model has loaded, and when there is none. */
  placeholder?: PlaceholderSpec;
  /** Extra scale on top of the manifest's. */
  scale?: number;
  /** Sockets of each variant, by name without the `socket_` prefix (door, entry, work_0, out_0…). */
  sockets?: Record<string, Socket>[];
  /** Life effects by socket name (smoke_0, glow_0, hub_0�), from the art catalog. */
  effects?: Record<string, LifeEffect>;
}

/**
 * How a life-effect socket behaves (art/ASSET_SPEC.md, "Life effects").
 * smoke_<n>: kind and rate. glow_<n>: radius. hub_<n>: motion, speed, amount, axis, phase, windward.
 */
export interface LifeEffect {
  kind?: 'hearth' | 'soot' | 'steam';
  rate?: number;
  radius?: number;
  /** windward: the part turns to face the wind whatever the building's turn (a mill's cap). */
  motion?: 'spin' | 'pump' | 'windward';
  /** How far a windward part swings about its hub, in radians (a flag). Left out: it only faces the wind. */
  sway?: number;
  /** A spin that also faces the wind: it spins in the windward cap's frame (a mill's sails). */
  windward?: boolean;
  /** Turns (spin) or cycles (pump) per second. */
  speed?: number;
  /** Pump travel in model units. */
  amount?: number;
  /** "up": the motion axis is straight up instead of the hub socket's facing. */
  axis?: 'up';
  /** 0..1 offset into the cycle, so several parts don't move in step. */
  phase?: number;
}

export interface PlaceholderSpec {
  /** house: plinth, walls and a pitched roof. figure: a chunky settler. */
  shape: 'house' | 'figure';
  /** Width, wall height, depth in metres (house). */
  size?: [number, number, number];
  walls?: string;
  roof?: string;
  /** Small marker on the roof ridge, so placeholder buildings can be told apart. */
  sign?: string;
  /** Figure clothes. */
  body?: string;
}

export interface GoodSpec {
  /** Shape in a porter's arms and in piles. */
  shape: 'log' | 'plank' | 'block' | 'sack' | 'barrel' | 'lump';
  colour: string;
  /** A doorstep pile model, `{season}` allowed. Otherwise the pile is stacked from `shape`. */
  pile?: string;
  /** Catalog models of one unit (world units), variants. Drawn instead of `shape` once loaded. */
  models?: string[];
  /** How units stack in a pile, for `models`. */
  stack?: StackSpec;
}

/**
 * The art catalog the art pipeline writes (mods/base/art/assets.json): asset
 * ids match game ids (building types, goods, depot-0..2, house-0..2, hq), each
 * with seeded variants. Only the parts the renderer reads are typed here.
 */
export interface ArtCatalog {
  version: number;
  assets: Record<string, CatalogAsset>;
}

interface CatalogAsset {
  kind: string;
  variants: { file: string; season?: string; sockets?: Record<string, Socket> }[];
  /** Trees: species and growth stage. */
  tree?: string;
  growthStage?: number;
  stack?: StackSpec;
  effects?: Record<string, LifeEffect>;
}

/** Variant files with the season part turned into `{season}`, each once, in order. */
function seasonTemplates(variants: CatalogAsset['variants']): string[] {
  const out: string[] = [];
  for (const v of variants) {
    const file = CATALOG_PREFIX + (v.season ? v.file.replace(`_${v.season}.`, '_{season}.') : v.file);
    if (!out.includes(file)) out.push(file);
  }
  return out;
}

/** Socket names without the exporter's `socket_` prefix. */
function socketsOf(v: CatalogAsset['variants'][number]): Record<string, Socket> {
  const out: Record<string, Socket> = {};
  for (const [name, socket] of Object.entries(v.sockets ?? {})) out[name.replace(/^socket_/, '')] = socket;
  return out;
}

/** Prefix for files that live in the art catalog's folder rather than art/models. */
export const CATALOG_PREFIX = 'catalog:';

/**
 * The manifest with every catalog asset that matches a game id switched to
 * its catalog variants. Placeholders stay as the fallback while files load.
 */
export function withArtCatalog(
  manifest: AssetManifest,
  catalog: ArtCatalog | null | undefined,
): AssetManifest {
  if (!catalog) return manifest;
  const buildings = { ...manifest.buildings };
  const goods = { ...manifest.goods };
  const props: Record<string, string[]> = { ...manifest.props };
  const propSockets: Record<string, Record<string, Socket>[]> = { ...manifest.propSockets };
  const propEffects: Record<string, Record<string, LifeEffect>> = { ...manifest.propEffects };
  const nature: Record<string, string[]> = { ...manifest.nature };
  const treeModels: Record<string, string[][]> = {};
  let settler = manifest.settler;
  for (const id of Object.keys(catalog.assets).sort()) {
    const asset = catalog.assets[id]!;
    if (asset.variants.length === 0) continue;
    switch (asset.kind) {
      case 'building': {
        const before = buildings[id] ?? (isKindArt(id) ? undefined : buildings['*']);
        buildings[id] = {
          variants: asset.variants.map((v) => CATALOG_PREFIX + v.file),
          hexUnits: true,
          placeholder:
            before?.placeholder ?? buildingSpec(manifest, id).placeholder ?? manifest.house.placeholder,
          sockets: asset.variants.map(socketsOf),
          ...(asset.effects ? { effects: asset.effects } : {}),
        };
        break;
      }
      case 'good':
        goods[id] = {
          ...(goods[id] ?? goods['*'] ?? { shape: 'sack', colour: 'sack' }),
          models: asset.variants.map((v) => CATALOG_PREFIX + v.file),
          ...(asset.stack ? { stack: asset.stack } : {}),
        };
        break;
      case 'prop':
        props[id] = asset.variants.map((v) => CATALOG_PREFIX + v.file);
        if (asset.variants.some((v) => v.sockets && Object.keys(v.sockets).length > 0))
          propSockets[id] = asset.variants.map(socketsOf);
        if (asset.effects) propEffects[id] = asset.effects;
        break;
      case 'settler':
        // The animated settler; its vertex animation bake sits next to its models.
        if (id === 'settler') {
          const dir = asset.variants[0]!.file.replace(/[^/]*$/, '');
          settler = { vat: `${CATALOG_PREFIX}${dir}vat.json` };
        }
        break;
      case 'nature':
        if (asset.tree !== undefined && asset.growthStage !== undefined) {
          const stages = (treeModels[asset.tree] ??= []);
          stages[asset.growthStage] = seasonTemplates(asset.variants);
        } else nature[id] = seasonTemplates(asset.variants);
        break;
    }
  }
  const trees =
    Object.keys(treeModels).length > 0 ? { ...manifest.trees, models: treeModels } : manifest.trees;
  return {
    ...manifest,
    buildings,
    goods,
    props,
    propSockets,
    propEffects,
    nature,
    trees,
    ...(settler ? { settler } : {}),
  };
}

/** Everything a placeholder: used when no manifest is given. */
export const EMPTY_MANIFEST: AssetManifest = {
  palette: {},
  scale: 0.55,
  seasonArt: {},
  terrain: {},
  vegetated: [],
  paths: { bands: ['#a8a65e', '#a07c4c', '#7c5b37'], mud: '#5a4230', mudFrom: 4 },
  trees: { leafy: '', pine: '', pineTerrains: [] },
  buildings: { '*': { placeholder: { shape: 'house' } } },
  depot: { placeholder: { shape: 'house', size: [3, 1.6, 2.4] } },
  house: { placeholder: { shape: 'house' } },
  hq: { placeholder: { shape: 'house', size: [3.2, 1.8, 2.6] } },
  porter: { placeholder: { shape: 'figure' } },
  worker: { placeholder: { shape: 'figure' } },
  goods: { '*': { shape: 'sack', colour: '#d8c38f' } },
};

/** A colour name or hex as a 0xrrggbb number. */
export function colourOf(manifest: AssetManifest, name: string | undefined, fallback = 0xff00ff): number {
  if (!name) return fallback;
  const hex = name.startsWith('#') ? name : manifest.palette[name];
  if (!hex) return fallback;
  const n = parseInt(hex.slice(1), 16);
  return Number.isFinite(n) ? n : fallback;
}

/** A model path with `{season}` and `{stage}` filled in. */
export function modelPath(manifest: AssetManifest, path: string, season: string, stage = 0): string {
  const art = manifest.seasonArt[season] ?? season;
  return path.replaceAll('{season}', art).replaceAll('{stage}', String(stage));
}

/** Seasons whose art differs: the distinct values of `seasonArt`. */
export function artSeasons(manifest: AssetManifest): string[] {
  const all = new Set(Object.values(manifest.seasonArt));
  return all.size > 0 ? [...all].sort() : ['summer'];
}
