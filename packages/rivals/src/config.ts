/** What they want to have in store, and how badly. */
export interface Goal {
  /** Goods that serve the same end; the first one they can make comes first. */
  goods: string[];
  /** Units for every ten people, on top of `least`. */
  perTen: number;
  least: number;
  /** How much a shortage counts against the others. */
  weight: number;
  /** Only made on the way to something else: they never build or claim land for it by itself. */
  between?: boolean;
}

/** What some people care about more than others do. Drawn by the seed, never told to the player. */
export interface Leaning {
  id: string;
  /** Weight against the other leanings. */
  chance: number;
  /** Goals these people put higher: percent of the usual amount and weight, by the goal's first good. */
  goals: { good: string; percent: number }[];
  /** Towers they put up at most, and how many of them for the land alone. */
  towers: number;
  landTowers: number;
  /** Percent of the usual amount they make to sell. */
  selling: number;
}

/** Their soldiers. They fight, heal and eat outside as the player's do: keep those numbers as in `military`. */
export interface SoldierRules {
  /** What makes one of them a soldier. */
  weapon: string;
  /** At most one in so many people is one. */
  onePer: number;
  /** Days from one new soldier to the next. */
  trainDays: number;
  /** How much they want to make weapons while soldiers are missing, against the goals' weights. */
  weight: number;
  /** Days of food in store below which food comes before arms. Below half of it nobody becomes a soldier. */
  foodAhead: number;
  /** Refused, they look for iron and coal this far from home, and put up this many more towers to reach it. */
  seekRadius: number;
  moreTowers: number;
  /** Strength in percent on their own land, on any other, and with nothing left to eat. */
  strengthHome: number;
  strengthAway: number;
  strengthHungry: number;
  wounds: number;
  healTicks: number;
  blowTicks: number;
  /** They run once this many percent of them are down. */
  fleePercent: number;
  /** Units one soldier carries off. */
  carry: number;
  /** Soldiers who always stay at home, and those left to hold a place they took. */
  atHome: number;
  holders: number;
}

/** When they go to war, and what for. */
export interface WarRules {
  /** After a refusal they come from this year on. */
  fromYear: number;
  /** Days of food they take along at least, and at most for a place far away, and how much of a unit one soldier eats a day outside, in percent. */
  foodDays: number;
  mostDays: number;
  eatPercent: number;
  /** Ticks somebody has to hold the ground beside a place to take it, and to rob a depot. */
  holdTicks: number;
  robTicks: number;
  /** Ticks the player's soldiers have to hold the ground beside their home to take it. */
  homeTicks: number;
  /** One in so many of them who is no soldier stands up for their home, and how strong each is, in percent. */
  folkPer: number;
  folkStrength: number;
  /** When a war of the player's ended the town: its soldiers and one in so many of the others turn raider, at least and at most so many. */
  outlawPer: number;
  leastOutlaws: number;
  mostOutlaws: number;
  /** Days without another attack after a war, and those without a fight that end one the player started. */
  quietDays: number;
  overDays: number;
  /** Units of what they asked for that make a place worth it. */
  worthLeast: number;
  /** Dawns after which what stands on lost land is a ruin. */
  ruinDays: number;
  /** Days goods they dropped lie outside every depot's area. */
  dropDays: number;
}

/** A good they deal in. */
export interface Ware {
  good: string;
  /** What a piece is worth against the others. */
  value: number;
  /** Whether they sell it (only what they don't need) and buy it (only while they are short of it). */
  sells: boolean;
  buys: boolean;
  /** Units beyond their own needs they go on making, to sell. */
  extra: number;
}

export interface RivalsConfig {
  /** Off: nobody ever comes. */
  enabled: boolean;
  /** They come on a day the seed picks in these years (1 = the game's first), both included. */
  fromYear: number;
  toYear: number;
  /** Days until they look again when no place suits them. */
  lookAgainDays: number;
  /** Days after a town ended before others set out, and up to a year more. */
  othersAfterDays: number;

  /** Where they look: tiles from the player's headquarters at most, and between the places looked at. */
  searchRadius: number;
  searchStep: number;
  /** Places looked at per tick. */
  searchPerTick: number;
  /** Free ground there has to be between their first land and the player's. */
  gap: number;
  /** What every tile further from the player's land than it needs to be costs a place. */
  farCost: number;
  /** A place must have a way to the player's headquarters of at most this many steps. */
  maxWalk: number;
  /** What a place is worth: per unit of each deposit that nobody owns within `depositReach`, counted up to `cap`. */
  worth: { deposit: string; percent: number; cap: number }[];
  /** They don't come to a place without this much of these. */
  must: { deposit: string; amount: number }[];
  depositReach: number;
  /** Of the ground around it, the least percent they can build on and fell trees on, and either plough or fish. */
  minRoom: number;
  minFields: number;
  minWater: number;
  minTrees: number;
  /** Places worth at least this percent of the best one are as good to them: the seed picks. */
  tiePercent: number;

  /** Who comes, and what with. Nothing is given to them after that. */
  people: number;
  goods: { good: string; amount: number }[];
  leanings: Leaning[];

  /** Land around their first building and around each tower. */
  homeRadius: number;
  towerRadius: number;
  /** How far from their home they look for what they lack, and the least a deposit must hold. */
  seekRadius: number;
  seekLeast: number;
  /** Where each map resource comes from, for those worth claiming land for. */
  seeks: { resource: string; deposit: string }[];

  /** Workplaces they know how to run (production building ids), and one more of a kind for every so many people. */
  workplaces: { building: string; peoplePer: number }[];
  goals: Goal[];
  houseCost: { good: string; amount: number }[];
  towerCost: { good: string; amount: number }[];
  houseTicks: number;
  towerTicks: number;
  houseRoom: number;
  builders: number;

  /** Of everyone, the percent who work in workplaces; the rest carry, cook and mind children. */
  handsPercent: number;
  /** How much of a day they really work. */
  workPercent: number;
  /** Tools, best first, and how long one lasts in use. Without any, work goes at `bareHandsPercent`. */
  tools: { good: string; ticks: number }[];
  bareHandsPercent: number;

  /** What they eat: one unit lasts one person this many days. */
  food: string[];
  mealDays: number;
  /** Heat a person burns per winter day, in hundredths of a firewood, and what a unit of each fuel gives. */
  heatPerHead: number;
  coldSeason: string;
  fuels: { good: string; heat: number }[];
  /** Days they put up with hunger or cold, and the percent who then leave each day. */
  graceDays: number;
  hungryLeavePercent: number;
  coldLeavePercent: number;
  /** Newcomers per day in hundredths: a flat number and one per person, while there is food for `growFoodDays`. */
  growFlat: number;
  growPerHead: number;
  growFoodDays: number;
  /** What they wear, '' = nothing: one unit lasts one person this many days. */
  clothing: { good: string; days: number };
  mostPeople: number;
  /** With fewer than this they give up and go. */
  leastPeople: number;
  /** They take goods worth `price` percent of what they give, down to `fairPrice` for what they have none of. */
  price: number;
  fairPrice: number;
  wares: Ware[];
  /** How badly they want to make something only to sell it, against the goals' weights. */
  sellWeight: number;
  /** Days a trade counts: they make as much to sell again, for what it brought them. */
  customerDays: number;
  /** Days a workplace may find nothing to work before they tear it down. */
  idleDays: number;

  /** What they ask the player for at first, and by how many percent more each time, paid or not. */
  demandLeast: number;
  demandGrowth: number;
  /** But at most this, or this percent of what the player has of it, whichever is more. */
  demandMost: number;
  demandShare: number;
  /** Seasons without a new demand after one was met. */
  peaceSeasons: number;
  /** A refused demand can't be paid later. Off: it can, for as long as they hold it against the player. */
  refusalIsFinal: boolean;
  /** How their messengers and soldiers walk on the travel profile below: the cost they cover per tick. */
  walkSpeed: number;

  soldiers: SoldierRules;
  war: WarRules;

  /** Travel profile (see the pathfinding config) of the people seen walking about, how many, and ticks per step. For looks only. */
  profile: string;
  walkers: number;
  walkTicks: number;
}

export const RIVALS_DEFAULTS: RivalsConfig = {
  enabled: false,
  fromYear: 3,
  toYear: 5,
  lookAgainDays: 8,
  othersAfterDays: 64,
  searchRadius: 150,
  searchStep: 6,
  searchPerTick: 3,
  gap: 12,
  farCost: 2,
  maxWalk: 300,
  worth: [],
  must: [],
  depositReach: 30,
  minRoom: 35,
  minFields: 15,
  minWater: 10,
  minTrees: 5,
  tiePercent: 75,
  people: 20,
  goods: [],
  leanings: [{ id: 'land', chance: 1, goals: [], towers: 6, landTowers: 2, selling: 100 }],
  homeRadius: 14,
  towerRadius: 9,
  seekRadius: 60,
  seekLeast: 40,
  seeks: [],
  workplaces: [],
  goals: [],
  houseCost: [],
  towerCost: [],
  houseTicks: 240,
  towerTicks: 240,
  houseRoom: 6,
  builders: 2,
  handsPercent: 60,
  workPercent: 60,
  tools: [],
  bareHandsPercent: 40,
  food: [],
  mealDays: 8,
  heatPerHead: 25,
  coldSeason: 'winter',
  fuels: [],
  graceDays: 3,
  hungryLeavePercent: 5,
  coldLeavePercent: 15,
  growFlat: 10,
  growPerHead: 1,
  growFoodDays: 12,
  clothing: { good: '', days: 48 },
  mostPeople: 70,
  leastPeople: 6,
  price: 150,
  fairPrice: 100,
  wares: [],
  sellWeight: 5,
  customerDays: 16,
  idleDays: 16,
  demandLeast: 12,
  demandGrowth: 150,
  demandMost: 40,
  demandShare: 33,
  peaceSeasons: 2,
  refusalIsFinal: true,
  walkSpeed: 10,
  soldiers: {
    weapon: 'weapons',
    onePer: 5,
    trainDays: 3,
    weight: 200,
    foodAhead: 16,
    seekRadius: 90,
    moreTowers: 5,
    strengthHome: 100,
    strengthAway: 80,
    strengthHungry: 50,
    wounds: 3,
    healTicks: 1200,
    blowTicks: 30,
    fleePercent: 50,
    carry: 20,
    atHome: 2,
    holders: 2,
  },
  war: {
    fromYear: 4,
    foodDays: 4,
    mostDays: 20,
    eatPercent: 50,
    holdTicks: 300,
    robTicks: 150,
    homeTicks: 600,
    folkPer: 4,
    folkStrength: 50,
    outlawPer: 5,
    leastOutlaws: 3,
    mostOutlaws: 6,
    quietDays: 32,
    overDays: 32,
    worthLeast: 12,
    ruinDays: 3,
    dropDays: 8,
  },
  profile: 'porter',
  walkers: 6,
  walkTicks: 7,
};

/** One thing a workplace makes, as the player's workplaces do (production's recipes). */
export interface CraftRecipe {
  workTicks: number;
  /** One alternative from every slot, best first. */
  inputs: { good: string; amount: number }[][];
  /** Byproducts included, after what it is for. */
  outputs: { good: string; amount: number }[];
  /** Map resource it works, '' = none. */
  resource: string;
  /** The only season it runs in, '' = all year. */
  season: string;
}

/** A kind of workplace, from the production data: the neighbours follow the same recipes as the player. */
export interface Craft {
  building: string;
  workers: number;
  cost: { good: string; amount: number }[];
  buildTicks: number;
  needsTools: boolean;
  recipes: CraftRecipe[];
}

export function checkConfig(c: RivalsConfig, crafts: readonly Craft[]): void {
  const numbers: [keyof RivalsConfig, number][] = [
    ['fromYear', 1],
    ['toYear', c.fromYear],
    ['lookAgainDays', 1],
    ['othersAfterDays', 1],
    ['searchRadius', 1],
    ['searchStep', 1],
    ['searchPerTick', 1],
    ['gap', 0],
    ['farCost', 0],
    ['maxWalk', 1],
    ['depositReach', 0],
    ['people', 1],
    ['homeRadius', 4],
    ['towerRadius', 1],
    ['seekRadius', 0],
    ['seekLeast', 0],
    ['houseTicks', 1],
    ['towerTicks', 1],
    ['houseRoom', 1],
    ['builders', 1],
    ['mealDays', 1],
    ['heatPerHead', 0],
    ['graceDays', 0],
    ['growFlat', 0],
    ['growPerHead', 0],
    ['growFoodDays', 0],
    ['mostPeople', 1],
    ['leastPeople', 0],
    ['idleDays', 1],
    ['fairPrice', 1],
    ['price', c.fairPrice],
    ['sellWeight', 1],
    ['customerDays', 0],
    ['demandLeast', 1],
    ['demandGrowth', 100],
    ['demandMost', c.demandLeast],
    ['demandShare', 0],
    ['peaceSeasons', 0],
    ['walkSpeed', 1],
    ['walkers', 0],
    ['walkTicks', 1],
  ];
  for (const [key, least] of numbers) {
    const v = c[key] as number;
    if (!Number.isInteger(v) || v < least)
      throw new Error(`rivals.${key} must be a whole number of at least ${least}`);
  }
  for (const [name, part] of [
    ['soldiers', c.soldiers],
    ['war', c.war],
  ] as const)
    for (const [key, v] of Object.entries(part))
      if (key !== 'weapon' && (!Number.isInteger(v) || (v as number) < (key === 'atHome' ? 0 : 1)))
        throw new Error(`rivals.${name}.${key} must be a whole number of at least 1`);
  for (const key of [
    'minRoom',
    'minFields',
    'minWater',
    'minTrees',
    'tiePercent',
    'handsPercent',
    'workPercent',
    'bareHandsPercent',
    'hungryLeavePercent',
    'coldLeavePercent',
  ] as const)
    if (!Number.isInteger(c[key]) || c[key] < 0 || c[key] > 100)
      throw new Error(`rivals.${key} must be a whole number of 0..100`);
  if (c.leanings.reduce((n, l) => n + l.chance, 0) < 1) throw new Error('rivals.leanings: none can be drawn');
  for (const w of c.workplaces) {
    if (!crafts.some((x) => x.building === w.building))
      throw new Error(`rivals.workplaces: no workplace "${w.building}"`);
    if (!Number.isInteger(w.peoplePer) || w.peoplePer < 1)
      throw new Error(`rivals.workplaces: ${w.building} needs a whole peoplePer of at least 1`);
  }
  if (c.clothing.good !== '' && (!Number.isInteger(c.clothing.days) || c.clothing.days < 1))
    throw new Error('rivals.clothing needs whole days of at least 1');
  for (const w of c.wares)
    if (!Number.isInteger(w.value) || w.value < 1 || !Number.isInteger(w.extra) || w.extra < 0)
      throw new Error(`rivals.wares: ${w.good} needs a whole value of at least 1 and extra of at least 0`);
}
