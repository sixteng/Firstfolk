import type { RivalBuilding, RivalsNews, RivalsSnapshot } from '@game/rivals';

/** The neighbours in words. What the player isn't told: why they came, what they lack and what they plan. */
export function neighbourNewsText(news: RivalsNews): { text: string } {
  return { text: news.kind === 'settled' ? 'Other people have settled nearby' : 'Your neighbours have left' };
}

/** The neighbours' building on a tile. */
export const neighbourAt = (
  rivals: RivalsSnapshot | undefined,
  at: { col: number; row: number },
): RivalBuilding | undefined => rivals?.town?.buildings.find((b) => b.col === at.col && b.row === at.row);

/** What a building of theirs is called. */
export function neighbourName(b: RivalBuilding, buildingName: (id: string) => string): string {
  if (b.type === 'hq') return "The neighbours' home";
  const name = `The neighbours' ${buildingName(b.type).toLowerCase()}`;
  return b.built < 100 ? `${name}, being built` : name;
}
