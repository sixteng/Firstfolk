import type { MilitarySnapshot, SoldierSnapshot } from '@game/military';
import { odds, type RaidersSnapshot } from '@game/raiders';
import { hexDistance, offsetToAxial } from '@game/world';

type Tile = { col: number; row: number };
type Claims = readonly (Tile & { radius: number })[];

const apart = (a: Tile, b: Tile) => hexDistance(offsetToAxial(a.col, a.row), offsetToAxial(b.col, b.row));
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What a right-click with soldiers selected means on this tile. */
export type SquadTarget =
  | { kind: 'raiders' }
  | { kind: 'camp'; col: number; row: number }
  | { kind: 'post'; post: number; name: string }
  | { kind: 'tile'; col: number; row: number };

/** Soldiers outside on a tile, or beside it when nobody stands right there (they are small, and move). */
export function soldiersAt(army: MilitarySnapshot | undefined, at: Tile): SoldierSnapshot[] {
  const out = (army?.men ?? []).filter((x) => x.duty !== undefined);
  const here = out.filter((x) => x.col === at.col && x.row === at.row);
  return here.length > 0 ? here : out.filter((x) => apart(x, at) <= 1);
}

export function targetAt(
  at: Tile,
  raiders: RaidersSnapshot | undefined,
  post: { id: number; name: string } | undefined,
): SquadTarget {
  const band = raiders?.band;
  const camp = raiders?.camp;
  if (
    band &&
    band.state !== 'gathering' &&
    band.state !== 'fleeing' &&
    apart({ col: band.atCol, row: band.atRow }, at) <= 1
  )
    return { kind: 'raiders' };
  if (camp && apart(camp, at) <= 1) return { kind: 'camp', col: camp.col, row: camp.row };
  if (post) return { kind: 'post', post: post.id, name: post.name };
  return { kind: 'tile', col: at.col, row: at.row };
}

/** The console line that gives the order. */
export function orderLine(target: SquadTarget, ids: readonly number[]): string {
  const who = ids.join(' ');
  switch (target.kind) {
    case 'raiders':
      return `attack-raiders ${who}`;
    case 'post':
      return `enter-post ${target.post} ${who}`;
    default:
      return `move-soldiers ${target.col} ${target.row} ${who}`;
  }
}

/** Days of food the hungriest of them has out there. */
export function foodDays(men: readonly SoldierSnapshot[], ticksPerDay: number): number {
  return Math.floor(men.reduce((n, x) => Math.min(n, x.fieldTicks), Infinity) / ticksPerDay);
}

/** What the player should know before giving the order: the odds of a fight, and the food. */
export function targetText(
  target: SquadTarget,
  men: readonly SoldierSnapshot[],
  army: MilitarySnapshot,
  raiders: RaidersSnapshot | undefined,
  claims: Claims,
  ticksPerDay: number,
): string {
  const leave = men.some((x) => x.fighting)
    ? '. Leaving the fight, each may take one last blow without hitting back'
    : '';
  if (target.kind === 'post') return `Right-click: into the ${target.name.toLowerCase()}${leave}`;
  if (target.kind === 'tile') return `Right-click: go there and stand guard${leave}`;
  const camp = target.kind === 'camp' ? raiders?.camp : undefined;
  const band = raiders?.band;
  const count = camp ? camp.raiders : (band?.raiders ?? 0);
  const food = `food for ${plural(foodDays(men, ticksPerDay), 'day')}`;
  if (camp && count === 0) return `Right-click: burn the camp. Nobody defends it now · ${food}`;
  const spot = camp ?? { col: band!.atCol, row: band!.atRow };
  const home = claims.some((c) => apart(c, spot) <= c.radius);
  const { win, fall } = odds({
    soldiers: men.map((x) => ({
      strength:
        x.strength === army.strengthHungry
          ? army.strengthHungry
          : home
            ? army.strengthHome
            : army.strengthAway,
      life: army.wounds - x.hits,
    })),
    raiders: count,
    hits: ((camp ?? band)?.hits ?? []).reduce((n, h) => n + h, 0),
    strength: raiders!.strength,
    wounds: raiders!.wounds,
    fleePercent: raiders!.fleePercent,
  });
  const what = camp ? 'attack the camp and burn it' : 'attack';
  return `Right-click: ${what}. ${plural(men.length, 'soldier')} against ${plural(count, 'raider')}: ${Math.round(win * 100)}% to win, about ${fall.toFixed(1)} fall · ${food}`;
}

/** What one soldier is doing, in words. */
export function dutyText(x: SoldierSnapshot): string {
  if (x.fighting) return 'Fighting';
  switch (x.duty) {
    case undefined:
      return x.resting ? 'Resting inside' : 'In their building';
    case 'posting':
      return x.resting ? 'Going in to rest' : 'On the way to their building';
    case 'attacking':
      return 'After the raiders';
    case 'defending':
      return 'Defending the town';
    case 'ordered':
      return x.there ? 'Standing guard' : 'On the march';
  }
}

/**
 * What the order to go to their own building means for these soldiers, or null
 * if it would change nothing. The wounded, and everyone while raiders are out,
 * stay in there until they are healed and the raiders gone.
 */
export function insideOrder(
  men: readonly SoldierSnapshot[],
  raidersOut: boolean,
): { label: string; title: string } | null {
  const rests = men.some((x) => x.hits > 0) || raidersOut;
  const title = rests
    ? 'The wounded, and everyone while raiders are out, stay in until they are healed and the raiders gone, or you send them out. Until then they don’t defend the town'
    : 'They go in, and come out by themselves if raiders come near';
  if (men.some((x) => x.duty !== undefined)) return { label: 'Back to their building', title };
  return men.some((x) => !x.resting && (x.hits > 0 || raidersOut))
    ? { label: 'Keep them inside', title }
    : null;
}

/** The state of the selected soldiers, a line per thing worth knowing. */
export function squadLines(
  men: readonly SoldierSnapshot[],
  army: MilitarySnapshot,
  ticksPerDay: number,
): { label: string; text: string; warn?: boolean }[] {
  const duties = new Map<string, number>();
  for (const x of men) duties.set(dutyText(x), (duties.get(dutyText(x)) ?? 0) + 1);
  const hurt = men.filter((x) => x.hits > 0);
  const last = hurt.filter((x) => x.hits === army.wounds - 1).length;
  const days = foodDays(men, ticksPerDay);
  const hungry = men.filter((x) => x.strength === army.strengthHungry).length;
  const haul = men.reduce((n, x) => n + x.haul, 0);
  return [
    {
      label: 'Doing',
      text:
        duties.size === 1
          ? [...duties.keys()][0]!
          : [...duties].map(([what, n]) => `${n} ${what.toLowerCase()}`).join(', '),
    },
    {
      label: 'Wounds',
      text:
        hurt.length === 0
          ? 'None'
          : `${plural(hurt.length, 'soldier')} hurt${last > 0 ? `, ${last} of them one blow from death` : ''}`,
      warn: last > 0,
    },
    {
      label: 'Food',
      text:
        hungry > 0
          ? `${plural(hungry, 'soldier')} hungry, at half strength`
          : days < 1
            ? 'Lasts less than a day outside'
            : `Lasts ${plural(days, 'day')} outside`,
      warn: hungry > 0 || days < 1,
    },
    ...(haul > 0 ? [{ label: 'Carrying', text: `${haul} goods they won: send them back to unload` }] : []),
  ];
}
