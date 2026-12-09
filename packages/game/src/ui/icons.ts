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

/** The picture of a building or good, if there is one. */
export function iconUrl(id: string): string | undefined {
  return BY_ID.get(id);
}

/**
 * A small picture of a good (or building) to go before its name or amount;
 * a coloured dot when no picture exists.
 */
export function icon(id: string, title: string, cls = 'ff-icon'): HTMLElement {
  const url = iconUrl(id);
  if (url) return el('img', { class: cls, src: url, alt: title, title, draggable: 'false' });
  return el('i', { class: `${cls} missing`, title });
}
