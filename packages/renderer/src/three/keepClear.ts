/** A raider or soldier who isn't fighting, where they walk, and the way they face. */
export interface Passer {
  id: number;
  raider: boolean;
  x: number;
  z: number;
  yaw: number;
  /** The `side` they were last given, 0 for none. */
  side: number;
}

/** How far a walker steps off the middle of the way, and how much (0..1) their group narrows across it. */
export interface Aside {
  x: number;
  z: number;
  close: number;
  /** The soldiers' side of the raiders: 1 = left, -1 = right. */
  side: number;
}

/** Within this far of each other they are fully apart, in world units; from `FAR` on they pay no heed. */
const NEAR = 2;
const FAR = 5;
/** How far each side steps off. Raiders keep closer to the road: the soldiers make room. */
const SOLDIER_ASIDE = 0.8;
const RAIDER_ASIDE = 0.4;
/** Soldiers this far off to one side of the raiders stay on that side; nearer, they keep the side they had. */
const CLEARLY = 0.6;

/**
 * Soldiers pulled out of a fight, and raiders who go on or run, often take the
 * same road. Each side keeps to its own edge of it: the soldiers to the side of
 * the raiders they are on already, else to their left. For the eye only: in the
 * game they share tiles. Those with nobody of the other side near are left out.
 */
export function keepClear(passers: readonly Passer[]): Map<number, Aside> {
  const out = new Map<number, Aside>();
  const raiders = passers.filter((p) => p.raider);
  const soldiers = passers.filter((p) => !p.raider);
  for (const p of passers) {
    let near = FAR;
    let other: Passer | null = null;
    for (const q of p.raider ? soldiers : raiders) {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < near) [near, other] = [d, q];
    }
    if (!other) continue;
    const close = Math.min(1, (FAR - near) / (FAR - NEAR));
    const [r, s] = p.raider ? [p, other] : [other, p];
    // Left of where the raiders face, for both.
    const [lx, lz] = [Math.cos(r.yaw), -Math.sin(r.yaw)];
    const left = (s.x - r.x) * lx + (s.z - r.z) * lz;
    const side = Math.abs(left) > CLEARLY ? Math.sign(left) : p.side || 1;
    const by = side * close * (p.raider ? -RAIDER_ASIDE : SOLDIER_ASIDE);
    out.set(p.id, { x: lx * by, z: lz * by, close, side });
  }
  return out;
}
