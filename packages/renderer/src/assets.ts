/**
 * The asset manifest: which model or placeholder draws each thing the game
 * shows. Plain data (the base game's is mods/base/assets.json), so new art
 * drops in by editing the manifest, and mods can add their own.
 *
 * Model paths are relative to the art model folder. `{season}` in a path is
 * replaced by the season's art (see `seasonArt`), `{stage}` by 0..5.
 * Colours are palette names (art/palette.json) or "#rrggbb".
 */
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
  /** How the `path-band` layer is drawn. */
  paths: PathStyle;
  trees: { leafy: string; pine: string; pineTerrains: string[]; scale?: number };
  /** By building type id; `*` for types with no entry. */
  buildings: Record<string, ModelSpec>;
  depot: ModelSpec;
  house: ModelSpec;
  /** The HQ's quarters. */
  quarters: ModelSpec;
  porter: ModelSpec;
  /** A worker standing by a building that is working. */
  worker: ModelSpec;
  /** By good id; `*` for goods with no entry. */
  goods: Record<string, GoodSpec>;
}

export interface PathStyle {
  /** Colour per wear band from 1 up (band 0 is untouched ground). */
  bands: string[];
  mud: string;
  /** Layer values from this one up are muddy: value - mudFrom is the band. */
  mudFrom: number;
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
}

/**
 * The art catalog the art pipeline writes (mods/base/art/assets.json): asset
 * ids match game ids (building types, goods, depot-0..2, house-0..2), each
 * with seeded variants. Only the parts the renderer reads are typed here.
 */
export interface ArtCatalog {
  version: number;
  assets: Record<string, { kind: string; variants: { file: string; season?: string }[] }>;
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
  for (const id of Object.keys(catalog.assets).sort()) {
    const asset = catalog.assets[id]!;
    if (asset.kind !== 'building' || asset.variants.length === 0) continue;
    const before = buildings[id] ?? (/^(depot|house)-\d+$/.test(id) ? undefined : buildings['*']);
    buildings[id] = {
      variants: asset.variants.map((v) => CATALOG_PREFIX + v.file),
      hexUnits: true,
      placeholder: before?.placeholder ?? manifest.house.placeholder,
    };
  }
  return { ...manifest, buildings };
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
  quarters: { placeholder: { shape: 'house', size: [3.2, 1.8, 2.6] } },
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
