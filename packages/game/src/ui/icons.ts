import { el } from './dom';

/**
 * Pictures of buildings and goods for the UI, rendered from the art by
 * art/tools/icons.py into mods/base/art/icons/<id>.png. Any mod in mods/ can
 * add pictures the same way, in mods/<mod>/art/icons/.
 */
const URLS = import.meta.glob('../../../../mods/*/art/icons/*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const BY_ID = new Map(
  Object.entries(URLS).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.png'.length), url]),
);

/** Icons already fetched and decoded: id -> in-memory (blob:) url. */
const READY = new Map<string, string>();
/**
 * The decoded pictures, kept alive so the browser keeps them decoded: a new
 * <img> for the same url then paints in the same frame instead of fetching
 * (the dev server asks for a revalidation every time) and decoding again.
 */
const KEEP: HTMLImageElement[] = [];
let preloading: Promise<void> | null = null;

/**
 * Fetch and decode every icon once, in the background. Call it at page load,
 * long before the build menu opens. Safe to call again; never rejects.
 */
export function preloadIcons(): Promise<void> {
  if (preloading) return preloading;
  if (
    typeof Image === 'undefined' ||
    typeof fetch === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  )
    return (preloading = Promise.resolve());
  preloading = Promise.all(
    [...BY_ID].map(async ([id, url]) => {
      try {
        const response = await fetch(url);
        if (!response.ok) return;
        const local = URL.createObjectURL(await response.blob());
        const img = new Image();
        img.src = local;
        await img.decode();
        KEEP.push(img);
        READY.set(id, local);
      } catch {
        // Leave this one to load the normal way.
      }
    }),
  ).then(() => undefined);
  return preloading;
}

/** Pictures that stand in for a building's own until the art has one. */
const STAND_INS: Readonly<Record<string, string>> = { warehouse: 'depot', 'porter-lodge': 'house' };

/** The picture of a building or good, if there is one. */
export function iconUrl(id: string): string | undefined {
  const own = READY.get(id) ?? BY_ID.get(id);
  if (own) return own;
  const standIn = STAND_INS[id];
  return standIn === undefined ? undefined : iconUrl(standIn);
}

/**
 * A small picture of a good (or building) to go before its name or amount;
 * a coloured dot when no picture exists.
 */
export function icon(id: string, title: string, cls = 'ff-icon'): HTMLElement {
  const url = iconUrl(id);
  if (url)
    return el('img', { class: cls, src: url, alt: title, title, draggable: 'false', decoding: 'sync' });
  return el('i', { class: `${cls} missing`, title });
}
