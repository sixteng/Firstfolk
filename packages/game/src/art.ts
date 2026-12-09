import assets from '@game/mod-base/assets.json';
import { CATALOG_PREFIX, withArtCatalog, type ArtCatalog, type AssetManifest } from '@game/renderer';
import palette from '../../../art/palette.json';

/** Every model file under art/models, by its path there, as a URL the browser can fetch. */
const MODEL_URLS = import.meta.glob('../../../art/models/**/*.glb', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const MODEL_ROOT = '../../../art/models/';
/** The art catalog's models and animation bakes (mods/base/art), and the catalog itself if the art pipeline has written it. */
const CATALOG_URLS = import.meta.glob(
  [
    '../../../mods/base/art/**/*.glb',
    '../../../mods/base/art/**/*.bin',
    '../../../mods/base/art/models/**/*.json',
  ],
  {
    query: '?url',
    import: 'default',
    eager: true,
  },
) as Record<string, string>;
const CATALOG_ROOT = '../../../mods/base/art/';
const CATALOG = Object.values(
  import.meta.glob('../../../mods/base/art/assets.json', { import: 'default', eager: true }),
)[0] as ArtCatalog | undefined;

/** The base game's asset manifest with the art palette and the art catalog filled in. */
export const MANIFEST = withArtCatalog(
  { ...assets, palette: palette.colours } as unknown as AssetManifest,
  CATALOG,
);

export function modelUrl(file: string): string | null {
  if (file.startsWith(CATALOG_PREFIX))
    return CATALOG_URLS[CATALOG_ROOT + file.slice(CATALOG_PREFIX.length)] ?? null;
  return MODEL_URLS[MODEL_ROOT + file] ?? null;
}
