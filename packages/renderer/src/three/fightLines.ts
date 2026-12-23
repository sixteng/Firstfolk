/** A fighter as the fight lines need it: which side, and where the middle of their tile is. */
export interface Fighter {
  id: number;
  raider: boolean;
  x: number;
  z: number;
}

/** Where a fighter stands and which way they face. */
export interface FightPlace {
  x: number;
  z: number;
  yaw: number;
}

/** The two front lines stand this far apart: the reach of a spear or club, in world units. */
const REACH = 1;
/** Room for one fighter beside the next, and from one row to the row behind. */
const SHOULDER = 0.55;
/** Fighters in a row; more stand behind it. */
const ROW = 4;
/** A soldier joins the fight with raiders within this far. */
const NEAR = 5;

/** The `i`th place of `n` in a side's lines: along the line from its middle, and back from the front. */
function place(i: number, n: number): { along: number; back: number } {
  const row = Math.floor(i / ROW);
  const inRow = Math.min(ROW, n - row * ROW);
  return { along: ((i % ROW) - (inRow - 1) / 2) * SHOULDER, back: row * SHOULDER };
}

/**
 * Line fighters up against each other. Raiders on one tile are one side, the
 * soldiers nearest to them the other, on the side they came from. Everyone
 * faces the one they are paired with, as the game pairs them for its blows.
 * For the eye only: in the game they share tiles. Those without a foe in
 * reach get no place.
 */
export function fightLines(fighters: readonly Fighter[]): Map<number, FightPlace> {
  const out = new Map<number, FightPlace>();
  const fights = new Map<string, { x: number; z: number; raiders: Fighter[]; soldiers: Fighter[] }>();
  const sorted = [...fighters].sort((a, b) => a.id - b.id);
  for (const f of sorted) {
    if (!f.raider) continue;
    const key = `${f.x}:${f.z}`;
    const fight = fights.get(key);
    if (fight) fight.raiders.push(f);
    else fights.set(key, { x: f.x, z: f.z, raiders: [f], soldiers: [] });
  }
  for (const f of sorted) {
    if (f.raider) continue;
    let near = NEAR;
    let mine: { soldiers: Fighter[] } | null = null;
    for (const fight of fights.values()) {
      const d = Math.hypot(fight.x - f.x, fight.z - f.z);
      if (d < near) [near, mine] = [d, fight];
    }
    mine?.soldiers.push(f);
  }
  for (const { x, z, raiders, soldiers } of fights.values()) {
    if (soldiers.length === 0) continue;
    // From the raiders towards the soldiers; towards the viewer when they stand on the same tile.
    let ux = soldiers.reduce((n, f) => n + f.x - x, 0);
    let uz = soldiers.reduce((n, f) => n + f.z - z, 0);
    const len = Math.hypot(ux, uz);
    [ux, uz] = len > 0.01 ? [ux / len, uz / len] : [0, 1];
    const spots = (side: Fighter[], towards: number) =>
      side.map((_, i) => {
        const { along, back } = place(i, side.length);
        const out = towards * (REACH / 2 + back);
        return { x: x + ux * out - uz * along, z: z + uz * out + ux * along };
      });
    const [ours, theirs] = [spots(soldiers, 1), spots(raiders, -1)];
    const face = (side: Fighter[], at: typeof ours, foes: typeof ours) =>
      side.forEach((f, i) => {
        const p = at[i]!;
        const foe = foes[i % foes.length]!;
        out.set(f.id, { ...p, yaw: Math.atan2(foe.x - p.x, foe.z - p.z) });
      });
    face(soldiers, ours, theirs);
    face(raiders, theirs, ours);
  }
  return out;
}
