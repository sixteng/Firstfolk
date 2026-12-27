import type { ErasSnapshot } from '@game/eras';
import { el } from './dom';

export const GOALS_CSS = `
#ui-goals { position: fixed; left: 10px; bottom: var(--ui-goals-bottom, 10px); width: 250px; max-height: calc(100% - var(--ui-goals-bottom, 10px) - max(60px, var(--ui-top-space, 60px))); overflow: auto; padding: 8px 10px 10px; box-sizing: border-box; z-index: 2; }
#ui-goals[hidden] { display: none; }
/* the network panel and the stock window reach down over the bottom left: step aside while one is open */
#ui-network:not([hidden]) ~ #ui-goals, #ui-stock:not([hidden]) ~ #ui-goals { display: none; }
#ui-goals .ff-title { margin: -8px -10px 6px; cursor: pointer; font-size: 15px; }
#ui-goals .era-next { font-size: 12px; opacity: .8; margin-bottom: 6px; }
#ui-goals ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
#ui-goals li { font-size: 13px; }
#ui-goals li.done { opacity: .65; }
#ui-goals li .line { display: flex; justify-content: space-between; gap: 6px; }
#ui-goals li progress { width: 100%; height: 7px; display: block; margin-top: 2px; }
#ui-goals.folded ul, #ui-goals.folded .era-next { display: none; }
`;

/** The era's name for a milestone like "rank-hamlet", if it is one. */
export function eraName(eras: ErasSnapshot | undefined, event: string): string | undefined {
  if (!eras || !event.startsWith('rank-')) return undefined;
  return eras.eras.find((e) => `rank-${e.id}` === event)?.name;
}

/** What reaching a milestone like "rank-hamlet" opens, in words; empty when there is nothing to say. */
export type Opens = (milestone: string) => string[];

/**
 * The goals panel: the settlement's era and the milestones that lead to the
 * next one (its Charter tier among them), with progress. Click the title to fold it.
 */
export function createGoalsPanel(): {
  element: HTMLElement;
  update(eras: ErasSnapshot | undefined, opens?: Opens): void;
} {
  const element = el('div', { id: 'ui-goals', class: 'ff-panel', hidden: true });
  let folded = false;
  let last = '';
  return {
    element,
    update(eras, opens = () => []) {
      if (!eras || eras.eras.length === 0) {
        element.hidden = true;
        return;
      }
      const next = eras.eras[eras.era + 1];
      const gives = next ? opens(`rank-${next.id}`) : [];
      const key = JSON.stringify([eras.era, eras.milestones, folded, gives]);
      if (key === last) return;
      last = key;
      const current = eras.eras[Math.min(eras.era, eras.eras.length - 1)]!;
      const title = el(
        'div',
        { class: 'ff-title', title: 'Goals: meet them all to reach the next era. Click to fold.' },
        `${folded ? '▸' : '▾'} ${current.name}`,
      );
      title.onclick = () => {
        folded = !folded;
        last = '';
        this.update(eras, opens);
      };
      const sub =
        eras.era >= eras.eras.length
          ? 'Every era reached for now.'
          : next
            ? `Meet these, in any order, to become a ${next.name}.`
            : 'The last era for now: its goals lead nowhere yet.';
      element.classList.toggle('folded', folded);
      element.replaceChildren(
        title,
        el('div', { class: 'era-next' }, sub),
        ...gives.map((g) => el('div', { class: 'era-next' }, `${next!.name}: ${g}`)),
        el(
          'ul',
          {},
          ...eras.milestones.map((m) =>
            el(
              'li',
              { class: m.done ? 'done' : '' },
              el(
                'div',
                { class: 'line' },
                el('span', {}, `${m.done ? '✓ ' : ''}${m.name}`),
                el('span', {}, m.need > 1 ? `${Math.min(m.have, m.need)}/${m.need}` : ''),
              ),
              el('progress', { max: m.need, value: Math.min(m.have, m.need) }),
            ),
          ),
        ),
      );
      element.hidden = false;
    },
  };
}
