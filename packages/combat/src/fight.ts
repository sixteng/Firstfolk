import { blows } from './blows';

export interface Goods {
  good: string;
  amount: number;
}

/** What has happened in a fight so far. */
export interface Fight {
  /** Ticks until the next blows. */
  left: number;
  /** How many of them there were at its start. */
  start: number;
  /** Soldiers who fell in it: their weapons are the winner's. */
  fallen: number;
  /** And what else they wore. Absent while nothing. */
  worn?: Goods[];
}

/** People who fight the player's soldiers as one. */
export interface Party {
  /** Wounds of each one still standing. */
  hits: number[];
  /** Absent while they fight nobody. */
  fight?: Fight;
}

export interface FightRules {
  /** Ticks between blows. */
  blowTicks: number;
  /** The strength of each of the party, in percent, and the wounds that finish one. */
  strength: number;
  wounds: number;
  /** They run once this many percent of them are down. */
  fleePercent: number;
}

/** What a fight needs from the game around it. */
export interface FightHost {
  /** A whole number from 0 up to, not including, n. */
  roll(n: number): number;
  /** Wound a soldier (see SoldiersService.hit). */
  hit(id: number): string[] | null;
  /** So many of the party fall. Called before they are gone from it. */
  fell(dead: number): void;
}

/** Add to a list of goods, each good once. */
export function pile(to: Goods[], good: string, amount: number): void {
  if (amount <= 0) return;
  const same = to.find((g) => g.good === good);
  if (same) same.amount += amount;
  else to.push({ good, amount });
}

/** A soldier takes a blow. True if they fall: what they had counts for the fight. */
export function strike(host: Pick<FightHost, 'hit'>, f: Fight, id: number): boolean {
  const worn = host.hit(id);
  if (!worn) return false;
  f.fallen++;
  for (const good of worn) pile((f.worn ??= []), good, 1);
  return true;
}

/**
 * A tick of the fight between a party and the soldiers beside it (at least
 * one). 'on' while it lasts, 'beaten' once the party is. Both sides land their
 * blows at once, every `blowTicks`.
 */
export function fightOn(
  party: Party,
  foes: readonly { id: number; strength: number }[],
  rules: FightRules,
  host: FightHost,
): 'on' | 'beaten' {
  const { blowTicks, strength, wounds, fleePercent } = rules;
  const f = (party.fight ??= { left: blowTicks, start: party.hits.length, fallen: 0 });
  if (--f.left > 0) return 'on';
  f.left = blowTicks;
  const hit = blows(
    foes.map((x) => x.strength),
    party.hits.length,
    strength,
    (n) => host.roll(n),
  );
  const alive = party.hits.map((h, i) => h + hit.raiders[i]!).filter((h) => h < wounds);
  host.fell(party.hits.length - alive.length);
  party.hits = alive;
  const standing: number[] = [];
  foes.forEach((x, i) => {
    let dead = false;
    for (let k = 0; k < hit.soldiers[i]! && !dead; k++) dead = strike(host, f, x.id);
    if (!dead) standing.push(x.id);
  });
  const down = f.start - party.hits.length;
  if (party.hits.length > 0 && (standing.length === 0 || down * 100 < f.start * fleePercent)) return 'on';
  return 'beaten';
}

/**
 * A soldier walks away from a party beside them: one of those lands a last
 * blow, at the usual odds, and takes none. True if the soldier falls, which
 * counts for the party's fight.
 */
export function lastBlow(
  party: Party,
  left: { id: number; strength: number },
  rules: Pick<FightRules, 'blowTicks' | 'strength'>,
  host: Pick<FightHost, 'roll' | 'hit'>,
): boolean {
  if (party.hits.length === 0) return false;
  if (host.roll(left.strength + rules.strength) < left.strength) return false;
  const f = party.fight ?? { left: rules.blowTicks, start: party.hits.length, fallen: 0 };
  if (!strike(host, f, left.id)) return false;
  party.fight = f;
  return true;
}
