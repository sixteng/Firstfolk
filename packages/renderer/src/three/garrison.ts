/**
 * Where a building's guards and soldiers stand, the plain-data half: on the
 * platform of a tower, or in front of the barracks. No three.js here, so it
 * can be tested on its own.
 */
import type { Socket } from '../assets';

/** A place to stand, in the model's own units; `yaw` is the way they look. */
export interface Post {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Soldiers standing by at a barracks: this far out from its entry, away from the yard on the other side. */
const STANDING_BY = [0.3, -0.12];
/** How far in front of the entry they stand. */
const STANDING_BY_AHEAD = 0.35;

/**
 * Places for `count` people of a building turned by `yaw`: its `guard_<n>`
 * sockets in order, or, on a model without any, a few in front of the entry.
 * A single guard takes the platform place nearest the camera (which looks
 * from +z), where the roof doesn't hide them. Fewer places than people: the
 * rest are inside.
 */
export function garrisonPosts(
  sockets: Record<string, Socket> | undefined,
  count: number,
  yaw: number,
): Post[] {
  if (!sockets || count <= 0) return [];
  const posts: Post[] = [];
  for (let k = 0; sockets[`guard_${k}`]; k++) posts.push(postAt(sockets[`guard_${k}`]!));
  if (posts.length > 0) {
    if (count > 1) return posts.slice(0, count);
    const towardsCamera = (p: Post) => p.z * Math.cos(yaw) - p.x * Math.sin(yaw);
    return [posts.reduce((a, b) => (towardsCamera(b) > towardsCamera(a) ? b : a))];
  }
  const entry = sockets['entry'];
  if (!entry) return [];
  const at = postAt(entry);
  const out = at.x < 0 ? -1 : 1;
  return STANDING_BY.slice(0, count).map((dx) => ({
    ...at,
    x: at.x + out * dx,
    z: at.z + STANDING_BY_AHEAD,
  }));
}

const postAt = (s: Socket): Post => ({ x: s.pos[0], y: s.pos[1], z: s.pos[2], yaw: s.yaw });
