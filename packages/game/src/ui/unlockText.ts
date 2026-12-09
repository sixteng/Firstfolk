import type { UnlockNeed } from '@game/unlocks';

/** "a", "a or b", "a, b or c" */
function either(words: readonly string[], joiner: string): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} ${joiner} ${words.at(-1)}`;
}

/** Milestones in words: what reaching them takes. */
const EVENTS: Record<string, string> = {
  'second-network': 'a second depot network (a depot whose area touches none of the others)',
  military: 'the military (not in the game yet)',
};

const capitalized = (id: string) => `${id.charAt(0).toUpperCase()}${id.slice(1)}`;

/** "rank-hamlet" as "the Hamlet era (see Goals)"; "charter-market" as "the Market charter (fill it at the Charter)". */
function eraText(event: string): string | undefined {
  if (event.startsWith('rank-')) return `the ${capitalized(event.slice(5))} era (see Goals)`;
  if (event.startsWith('charter-'))
    return `the ${capitalized(event.slice(8))} charter (fill it at the Charter)`;
  return undefined;
}

/**
 * What a locked building still needs, in words, with how to get it:
 * "Needs flour and water", "Needs iron ore (prospect the mountains)".
 */
export function needsText(needs: UnlockNeed, goodName: (good: string) => string): string {
  const parts: string[] = [];
  if (needs.goods && needs.goods.length > 0) {
    parts.push(
      either(
        needs.goods.map((slot) => either(slot.map(goodName), 'or')),
        'and',
      ) + ' in a depot',
    );
  }
  if (needs.deposit) {
    const name = goodName(needs.deposit).toLowerCase();
    const a = /^[aeiou]/.test(name) ? 'an' : 'a';
    parts.push(
      needs.hidden
        ? `${a} ${name} deposit (prospect the hills and mountains)`
        : `${a} ${name} deposit near a depot (it shows on the ground)`,
    );
  }
  if (needs.event) parts.push(EVENTS[needs.event] ?? eraText(needs.event) ?? needs.event);
  return parts.length > 0 ? `Needs ${either(parts, 'and')}` : '';
}
