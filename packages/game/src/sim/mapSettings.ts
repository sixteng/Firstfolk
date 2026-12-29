import type { ConfigLayer } from '@game/sim';

/**
 * The map settings a player picks for a new game. Each is a level into a fixed
 * list of choices, so a seed plus settings fits in a short code that can be
 * shared: the same code gives the same world on every machine.
 */
export interface MapSettings {
  size: number;
  water: number;
  mountains: number;
  minerals: number;
  climate: number;
  ruggedness: number;
}

export interface MapChoice {
  label: string;
  value: number;
}

export interface MapOption {
  key: keyof MapSettings;
  label: string;
  /** What it changes, for a tooltip. */
  help: string;
  /** At most four choices: the seed code holds two bits per setting. */
  choices: readonly MapChoice[];
  /** The level a new game starts with. */
  normal: number;
}

/** Every map setting, in the order the New Game screen shows them and the seed code packs them. */
export const MAP_OPTIONS: readonly MapOption[] = [
  {
    key: 'size',
    label: 'Map size',
    help: 'Width and height in 64-tile chunks. Bigger maps cost nothing until someone travels there.',
    choices: [
      { label: 'Small (2k tiles)', value: 32 },
      { label: 'Medium (4k tiles)', value: 64 },
      { label: 'Large (6k tiles)', value: 96 },
      { label: 'Huge (8k tiles)', value: 128 },
    ],
    // Medium: plenty of room, and a new game starts quicker than on the huge map.
    normal: 1,
  },
  {
    key: 'water',
    label: 'Water',
    help: 'How much of the map is sea and lakes.',
    choices: [
      { label: 'Dry', value: 25 },
      { label: 'Normal', value: 40 },
      { label: 'Wet', value: 55 },
      { label: 'Islands', value: 70 },
    ],
    normal: 1,
  },
  {
    key: 'mountains',
    label: 'Mountains',
    help: 'Share of land that is mountain. Minerals are found in mountains.',
    choices: [
      { label: 'Few', value: 8 },
      { label: 'Normal', value: 14 },
      { label: 'Many', value: 22 },
      { label: 'Very many', value: 30 },
    ],
    normal: 1,
  },
  {
    key: 'minerals',
    label: 'Minerals',
    help: 'How many deposits the mountains hold.',
    choices: [
      { label: 'Rich', value: 60 },
      { label: 'Normal', value: 100 },
      { label: 'Scarce', value: 150 },
      { label: 'Very scarce', value: 220 },
    ],
    normal: 1,
  },
  {
    key: 'climate',
    label: 'Climate',
    help: 'How strongly latitude sets climate: cold north, warm south.',
    choices: [
      { label: 'Mild', value: 50 },
      { label: 'Normal', value: 100 },
      { label: 'Harsh', value: 150 },
      { label: 'Extreme', value: 200 },
    ],
    normal: 1,
  },
  {
    key: 'ruggedness',
    label: 'Terrain',
    help: 'How much cliffs, plateaus, peaks and gorges limit where you can build and walk.',
    choices: [
      { label: 'Gentle', value: 50 },
      { label: 'Normal', value: 100 },
      { label: 'Rugged', value: 160 },
    ],
    normal: 1,
  },
];

export const NORMAL_MAP: MapSettings = Object.fromEntries(
  MAP_OPTIONS.map((o) => [o.key, o.normal]),
) as unknown as MapSettings;

function choiceOf(settings: MapSettings, key: keyof MapSettings): number {
  const option = MAP_OPTIONS.find((o) => o.key === key)!;
  const choice = option.choices[settings[key]];
  if (!choice) throw new Error(`Map setting "${key}" has no level ${settings[key]}`);
  return choice.value;
}

/**
 * Map settings from a save: older saves lack settings added since, which
 * read as their normal level. Null if any setting is not a valid level.
 */
export function readMapSettings(value: unknown): MapSettings | null {
  if (typeof value !== 'object' || value === null) return null;
  const map = { ...NORMAL_MAP, ...(value as Partial<MapSettings>) };
  return isMapSettings(map) ? map : null;
}

/** True if every setting is a valid level. */
export function isMapSettings(value: unknown): value is MapSettings {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return MAP_OPTIONS.every((o) => {
    const level = v[o.key];
    return typeof level === 'number' && Number.isInteger(level) && level >= 0 && level < o.choices.length;
  });
}

/** The config layer these settings put over the mods. */
export function mapConfig(settings: MapSettings): ConfigLayer {
  const chunks = choiceOf(settings, 'size');
  return {
    world: {
      widthChunks: chunks,
      heightChunks: chunks,
      generation: {
        waterPercent: choiceOf(settings, 'water'),
        mountainPercent: choiceOf(settings, 'mountains'),
        mineralScarcity: choiceOf(settings, 'minerals'),
        climateStrength: choiceOf(settings, 'climate'),
        ruggedness: choiceOf(settings, 'ruggedness'),
      },
    },
  };
}

// ---- Game rules ------------------------------------------------------------
//
// On/off rules for a new game that are not part of the map, so the seed code
// leaves them out. A save keeps them with the seed and map settings.

export interface GameRules {
  /** Coal, iron ore and salt must be prospected before a mine can go on them. Off: all known (sandbox). */
  hiddenDeposits: boolean;
  /** About a third of hidden deposits show a sign on the surface. */
  surfaceHints: boolean;
  /** Players build only on their own land, claimed by the HQ and manned guard towers. */
  borders: boolean;
  /**
   * Every settler eats, and people who leave hungry or cold cost the town its
   * reputation. Always on in a new game (not a choice on the New Game screen);
   * a save from before it goes on without.
   */
  everyoneEats: boolean;
  /**
   * Better homes need cloth, bricks and leather all the time, and a town grows
   * past 50 only with them. Always on in a new game, off in a save from before it.
   */
  risingNeeds: boolean;
  /** Fish and meat go bad. Off: all goods keep for ever. */
  spoilage: boolean;
  /**
   * With `spoilage`: they go bad in depots and on doorsteps, not only in
   * workplaces. Always on in a new game (not a choice on the New Game screen);
   * a save from before it goes on without.
   */
  storesSpoil: boolean;
  /** From year 3 a year may bring a dry summer or a hard winter. A save from before them has it off. */
  badYears: boolean;
  /** From year 3 a merchant comes once a season and barters. A save from before them has it off. */
  merchant: boolean;
  /**
   * Other people settle on free land in years 3 to 5 and claim more of it. Off
   * unless the player picks it, until they can be dealt with. Needs borders.
   */
  neighbour: boolean;
  /**
   * Cold homes drive people out at a pace of their own, faster than hunger.
   * Always on in a new game (not a choice on the New Game screen); a save from
   * before it keeps the one pace for both.
   */
  coldDrivesOut: boolean;
  /** When wild raiders settle near the borders, if they ever do. A save from before them has them off. */
  raiders: RaidersRule;
}

/** The year the raiders come in, or never. */
export type RaidersRule = 'off' | 'year4' | 'year3';

/** The choices, in the order the New Game screen shows them. */
export const RAIDERS_CHOICES: readonly { id: RaidersRule; label: string; help: string; startYear: number }[] =
  [
    { id: 'off', label: 'Off', help: 'Nobody robs your depots.', startYear: 0 },
    {
      id: 'year4',
      label: 'From year 4',
      help: 'Raiders camp near your borders in year 4. They rob the depots nobody guards.',
      startYear: 4,
    },
    {
      id: 'year3',
      label: 'From year 3 (hard)',
      help: 'Raiders come a year earlier, before most towns have the iron for weapons.',
      startYear: 3,
    },
  ];

export const isRaidersRule = (value: unknown): value is RaidersRule =>
  RAIDERS_CHOICES.some((c) => c.id === value);

/** The rules that are simply on or off. */
type SwitchRule = Exclude<keyof GameRules, 'raiders'>;

export const NORMAL_RULES: GameRules = {
  hiddenDeposits: true,
  surfaceHints: true,
  borders: true,
  everyoneEats: true,
  risingNeeds: true,
  spoilage: true,
  storesSpoil: true,
  badYears: true,
  merchant: true,
  neighbour: false,
  coldDrivesOut: true,
  raiders: 'year4',
};

export interface RuleOption {
  key: SwitchRule;
  label: string;
  help: string;
}

/** The rules, in the order the New Game screen shows them. */
export const RULE_OPTIONS: readonly RuleOption[] = [
  {
    key: 'hiddenDeposits',
    label: 'Hidden deposits',
    help: "Coal, iron ore and salt lie hidden until a prospector's hut finds them; mines go only on known finds. Off: every deposit is known.",
  },
  {
    key: 'surfaceHints',
    label: 'Surface hints',
    help: 'About a third of hidden deposits show rusty, dark or white stones above ground.',
  },
  {
    key: 'borders',
    label: 'Borders',
    help: 'You build only on your own land: around the headquarters, around guard towers with a guard in them, and around watchtowers with soldiers. Off: build anywhere, no towers and no soldiers.',
  },
  {
    key: 'spoilage',
    label: 'Food spoils',
    help: 'Fish and meat go bad after some days in store; bread and preserved food keep. Off: all food keeps for ever.',
  },
  {
    key: 'badYears',
    label: 'Bad years',
    help: 'From year 3 some years bring a dry summer or a hard winter. Off: every year is a usual one.',
  },
  {
    key: 'merchant',
    label: 'Travelling merchant',
    help: 'From year 3 a merchant comes to the headquarters once each season and trades goods for goods. Off: nobody comes.',
  },
  {
    key: 'neighbour',
    label: 'Neighbours (early version)',
    help: 'Other people may settle on free land and claim more of it. Your caravans can trade with them; you cannot fight them yet. Needs borders.',
  },
];

/** Rules with anything missing filled in from the normal ones (older saves have none). */
export function rulesOf(rules: Partial<GameRules> | undefined): GameRules {
  const out = { ...NORMAL_RULES };
  for (const key of Object.keys(NORMAL_RULES) as (keyof GameRules)[])
    if (key !== 'raiders' && typeof rules?.[key] === 'boolean') out[key] = rules[key];
  if (isRaidersRule(rules?.raiders)) out.raiders = rules.raiders;
  return out;
}

/** The config layer the rules put over the mods: only what differs from the mods' own setting. */
export function rulesConfig(rules: Partial<GameRules> | undefined): ConfigLayer {
  const r = rulesOf(rules);
  const layer: Record<string, Record<string, unknown>> = {};
  if (!r.hiddenDeposits) layer['knowledge'] = { hiddenDeposits: false };
  if (!r.surfaceHints) layer['world'] = { surfaceHintPercent: 0 };
  if (!r.badYears) layer['seasons'] = { firstYear: 0 };
  if (!r.merchant) layer['merchant'] = { firstYear: 0 };
  if (r.neighbour) layer['rivals'] = { enabled: true };
  if (!r.borders) layer['territory'] = { enabled: false };
  if (!r.spoilage) layer['production'] = { spoilage: false };
  if (!r.storesSpoil) layer['production'] = { ...layer['production'], storesSpoil: false };
  if (!r.everyoneEats) {
    layer['production'] = { ...layer['production'], everyoneEats: false };
    layer['population'] = {
      food: { depotMeals: false, reserveDays: 0, hungerSteps: [] },
      reputation: { lossPoints: 0 },
    };
    layer['territory'] = { ...layer['territory'], guardMeals: false };
    layer['military'] = { meals: false };
  }
  if (!r.risingNeeds)
    layer['population'] = {
      ...layer['population'],
      homeNeeds: { limits: [], limitsAfter: [], clothedPercent: [], goods: [] },
    };
  if (!r.coldDrivesOut) layer['population'] = { ...layer['population'], coldLeavePercent: -1 };
  if (r.raiders !== NORMAL_RULES.raiders)
    layer['raiders'] = { startYear: RAIDERS_CHOICES.find((c) => c.id === r.raiders)!.startYear };
  return layer as ConfigLayer;
}

// ---- Seed codes -------------------------------------------------------------
//
// A seed code is 10 characters of Crockford base32 ("K7Q2M-9XFA3"): 50 bits
// holding, from the top, a 4-bit check digit, a 4-bit format field, 2 bits per
// map setting and the 32-bit seed. The check catches most typos. It is
// case-insensitive, and O, I and L read as 0, 1 and 1, so a code read aloud or
// copied by hand still works.
//
// The format field is 1 for the first codes (no Terrain setting: they read as
// Normal terrain), or 2 + the Terrain level: the setting added later rides in
// the field, so codes stayed 10 characters.

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** Format field of the first codes, and the one Terrain levels count up from. */
const CODE_VERSION_1 = 1;
const CODE_VERSION_2 = 2;
/** The settings with two bits each in the code; Terrain rides in the format field. */
const CODED_OPTIONS = MAP_OPTIONS.filter((o) => o.key !== 'ruggedness');
const NORMAL_RUGGEDNESS = MAP_OPTIONS.find((o) => o.key === 'ruggedness')!.normal;
const CODE_CHARS = 10;
const SEED_SPAN = 0x1_0000_0000;
const SETTING_BITS = 2;

/** Check digit (0..15) over the code's digits, the first counting only its lowest bit. */
function checkOf(digits: readonly number[]): number {
  let check = digits[0]! % 2;
  for (let i = 1; i < digits.length; i++) check = (check * 7 + digits[i]!) % 16;
  return check;
}

export interface MapCode {
  seed: number;
  map: MapSettings;
}

/** The shareable code for a seed and map settings. */
export function encodeMapCode(seed: number, map: MapSettings): string {
  if (!Number.isInteger(seed) || seed < 0 || seed >= SEED_SPAN)
    throw new Error('Seed must be a 32-bit number');
  if (!isMapSettings(map)) throw new Error('Bad map settings');
  let high = CODE_VERSION_2 + map.ruggedness;
  for (const o of CODED_OPTIONS) high = high * (1 << SETTING_BITS) + map[o.key];
  // high has at most 14 bits, so high * 2^32 + seed stays below 2^53.
  let value = high * SEED_SPAN + seed;
  const digits: number[] = [];
  for (let i = 0; i < CODE_CHARS; i++) {
    digits.unshift(value % 32);
    value = Math.floor(value / 32);
  }
  digits[0] = digits[0]! + checkOf(digits) * 2;
  const out = digits.map((d) => ALPHABET[d]).join('');
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

/**
 * Read what a player typed as a seed: a seed code, or a plain whole number
 * (that seed with normal settings). Returns null if it is neither.
 */
export function parseMapCode(text: string): MapCode | null {
  const trimmed = text.trim();
  if (/^\d{1,10}$/.test(trimmed)) {
    const seed = Number(trimmed);
    return seed < SEED_SPAN ? { seed, map: { ...NORMAL_MAP } } : null;
  }
  const chars = trimmed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (chars.length !== CODE_CHARS) return null;
  const digits = [...chars].map((c) => ALPHABET.indexOf(c));
  if (digits.some((d) => d < 0)) return null;
  if (Math.floor(digits[0]! / 2) !== checkOf(digits)) return null;
  let value = digits[0]! % 2;
  for (let i = 1; i < digits.length; i++) value = value * 32 + digits[i]!;
  const seed = value % SEED_SPAN;
  let high = Math.floor(value / SEED_SPAN);
  const levels: number[] = [];
  for (let i = 0; i < CODED_OPTIONS.length; i++) {
    levels.unshift(high % (1 << SETTING_BITS));
    high = Math.floor(high / (1 << SETTING_BITS));
  }
  if (high < CODE_VERSION_1) return null;
  const ruggedness = high === CODE_VERSION_1 ? NORMAL_RUGGEDNESS : high - CODE_VERSION_2;
  const map = Object.fromEntries(CODED_OPTIONS.map((o, i) => [o.key, levels[i]])) as unknown as MapSettings;
  map.ruggedness = ruggedness;
  return isMapSettings(map) ? { seed, map } : null;
}
