import type { AssetManifest, ModelSpec } from '../assets';
import type { FrameBuilding, FrameSnapshot } from '../renderer';

/**
 * How a kind of building looks alive, as data: the one table behind drawing
 * production buildings, houses, depots and the HQ alike. Types not listed
 * (every production building, the trade house) follow `DEFAULT_LOOK`.
 */
export interface KindLook {
  /** Its model is chosen by level: `house-1`, `depot-2`. */
  levelled: boolean;
  /** Turned a little by its tile's hash, so a street of them isn't regimented. */
  turned: boolean;
  /** When its windows, lanterns and hearth are lit. */
  lit: 'always' | 'working';
  /** When it works (chimney smoke, sparks, moving parts). */
  works: 'always' | 'working' | 'never';
  /** A dwelling: its chimney smokes whenever it is lit (see LifeEffects.site). */
  home: boolean;
  /** Settlers live here: commuters walk from the nearest one, builders set out from it. */
  residents: boolean;
  /** Pitched on the bare ground as it lies: no stone terrace under it on a slope. */
  pitched?: boolean;
}

const DEFAULT_LOOK: KindLook = {
  levelled: false,
  turned: true,
  lit: 'working',
  works: 'working',
  home: false,
  residents: false,
};

export const KIND_LOOKS: Readonly<Record<string, KindLook>> = {
  // The settlement's hearth: one model for the depot and the quarters, always lit and smoking.
  hq: { levelled: false, turned: false, lit: 'always', works: 'always', home: true, residents: true },
  // Someone home: windows lit, the hearth burning and the chimney smoking.
  house: { levelled: true, turned: true, lit: 'working', works: 'working', home: true, residents: true },
  // Porters live and work here: lanterns and hearth always lit.
  depot: { levelled: true, turned: false, lit: 'always', works: 'never', home: true, residents: false },
  'mountain-depot': {
    levelled: true,
    turned: false,
    lit: 'always',
    works: 'never',
    home: true,
    residents: false,
  },
  // A depot's add-ons. The warehouse is only a store: a lantern at the door, nobody home.
  warehouse: { levelled: false, turned: true, lit: 'always', works: 'never', home: false, residents: false },
  // Builders wait here for work: lit and smoking, whether or not they are out.
  'builders-hut': {
    levelled: false,
    turned: true,
    lit: 'always',
    works: 'never',
    home: true,
    residents: false,
  },
  // A lantern shows while somebody stands guard.
  'guard-tower': {
    levelled: false,
    turned: true,
    lit: 'working',
    works: 'never',
    home: false,
    residents: false,
  },
  // Raiders sleep here: a fire burns and smokes while any are in.
  'raider-camp': {
    levelled: false,
    turned: false,
    lit: 'working',
    works: 'working',
    home: false,
    residents: false,
    pitched: true,
  },
  // What soldiers left of it: it smoulders, nothing is lit.
  'raider-camp-burnt': {
    levelled: false,
    turned: false,
    lit: 'working',
    works: 'always',
    home: false,
    residents: false,
    pitched: true,
  },
  // Lit, with the hearth smoking, while soldiers are there.
  watchtower: {
    levelled: false,
    turned: true,
    lit: 'working',
    works: 'never',
    home: true,
    residents: false,
  },
  barracks: {
    levelled: false,
    turned: true,
    lit: 'working',
    works: 'never',
    home: true,
    residents: false,
  },
  // Porters sleep here: lit and smoking like a depot.
  'porter-lodge': {
    levelled: false,
    turned: true,
    lit: 'always',
    works: 'never',
    home: true,
    residents: false,
  },
};

export const lookOf = (type: string): KindLook => KIND_LOOKS[type] ?? DEFAULT_LOOK;

/** The manifest id of a building's art: its type, or `type-level` for levelled kinds. */
export function artId(type: string, level: number): string {
  return lookOf(type).levelled ? `${type}-${level}` : type;
}

/** The building type an art id draws: `house-1` → house, `sawmill` → sawmill. */
export function typeOfArt(id: string): string {
  const m = /^(.*)-\d+$/.exec(id);
  return m && KIND_LOOKS[m[1]!]?.levelled ? m[1]! : id;
}

/** Is a manifest building id the art of a game kind with its own fallback (house-1, depot-0, hq)? */
export const isKindArt = (id: string): boolean => typeOfArt(id) in KIND_LOOKS;

/**
 * The model spec for a building's art id: the manifest's own entry, else the
 * kind's base spec (`hq`, `house`, `depot`, level 0 first), else the catch-all.
 */
export function buildingSpec(mf: AssetManifest, id: string): ModelSpec {
  const own = mf.buildings[id];
  if (own) return own;
  const kind = /^(.*)-\d+$/.exec(id)?.[1] ?? id;
  if (kind === 'hq') return mf.hq;
  if (kind === 'house') return mf.buildings['house-0'] ?? mf.house;
  if (kind === 'depot') return mf.buildings['depot-0'] ?? mf.depot;
  // Stand-in until the mountain depot has art of its own: the small depot.
  if (kind === 'mountain-depot') return mf.buildings['depot-0'] ?? mf.depot;
  return mf.buildings['*'] ?? { placeholder: { shape: 'house' } };
}

/**
 * One building on the map as the renderer draws it, whatever its kind: the
 * snapshot's production buildings, sites, houses, depots and the HQ in one list.
 */
export interface Standing {
  /** Stable within its kind's list; with `type` it names the building. */
  id: number;
  type: string;
  /** Manifest id of its art (see `artId`). */
  art: string;
  col: number;
  row: number;
  /** Construction progress in percent; left out once finished. */
  construction?: number;
  /** Someone works or lives here right now (before the kind's look applies). */
  active: boolean;
  variant?: number;
  /** Turned this many 60° steps from its default look, if the frame says (see FrameBuilding.rotation). */
  rotation?: number;
  /** The production building, for its workers, builders and fields. */
  building: FrameBuilding;
}

/**
 * Every building of a snapshot as one list. Houses, depots and the HQ come in
 * their own lists from the game; here they become buildings of type `house`,
 * `depot` and `hq` (the HQ's quarters are part of the HQ, not a house).
 */
export function standingOf(frame: FrameSnapshot): Standing[] {
  const out: Standing[] = [];
  const add = (b: FrameBuilding, active: boolean) =>
    out.push({
      id: b.id,
      type: b.type,
      art: artId(b.type, b.level),
      col: b.col,
      row: b.row,
      ...(b.construction !== undefined ? { construction: b.construction } : {}),
      active,
      ...(b.variant !== undefined ? { variant: b.variant } : {}),
      ...(b.rotation !== undefined ? { rotation: b.rotation } : {}),
      building: b,
    });
  for (const d of frame.depots ?? []) {
    const type = d.hq ? 'hq' : (d.type ?? 'depot');
    add(
      { id: d.id, type, col: d.col, row: d.row, level: d.level, working: true, workers: 0, ...variantOf(d) },
      true,
    );
  }
  for (const h of frame.houses ?? []) {
    if (h.quarters) continue;
    add(
      {
        id: h.id,
        type: 'house',
        col: h.col,
        row: h.row,
        level: h.level,
        working: false,
        workers: 0,
        ...variantOf(h),
      },
      h.residents > 0,
    );
  }
  for (const b of frame.buildings ?? []) add(b, b.working);
  return out;
}

const variantOf = (x: { variant?: number; rotation?: number }) => ({
  ...(x.variant !== undefined ? { variant: x.variant } : {}),
  ...(x.rotation !== undefined ? { rotation: x.rotation } : {}),
});
