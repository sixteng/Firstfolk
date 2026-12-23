/**
 * What a workshop needs and makes, for the building panel: one line per
 * recipe, "1 [wheat] → 1 [flour]", with alternatives ("or"), by-products,
 * the work one batch takes and a season if it has one.
 */
import type { CatalogRecipe } from '../catalog';
import { capital, el } from './dom';

export interface RecipeHelpers {
  row(label: string, ...value: (Node | string)[]): HTMLElement;
  /** A good's amount, picture and name: "1 [wheat] Wheat". */
  goodNamed(good: string, amount: number | string): HTMLElement;
  /** A good's name, for notes. */
  goodName?(good: string): string;
}

/** On/off switches for a building with more than one recipe. */
export interface RecipeSwitches {
  off: readonly string[];
  set(recipe: string, on: boolean): void;
}

/** Work hours for a number of ticks: "12 h", "1.5 h". */
export function workHours(ticks: number, ticksPerDay: number): string {
  const hours = (ticks * 24) / Math.max(1, ticksPerDay);
  return `${Math.round(hours * 10) / 10} h`;
}

/** A map resource's id in words: "water-body" → "Water body". */
const resourceName = (id: string) => capital(id.replace(/-/g, ' '));

/** One recipe as a line of goods: inputs → outputs (+ by-products). */
export function recipeLine(r: CatalogRecipe, h: RecipeHelpers): HTMLElement {
  const parts: (Node | string)[] = [];
  const join = (nodes: Node[], word: string) =>
    nodes.flatMap((n, i) => (i === 0 ? [n] : [el('span', { class: 'dim' }, word), n]));
  if (r.inputs.length > 0) {
    parts.push(
      ...join(
        r.inputs.map((slot) =>
          slot.length === 1
            ? h.goodNamed(slot[0]!.good, slot[0]!.amount)
            : el(
                'span',
                { class: 'alts' },
                ...join(
                  slot.map((a) =>
                    a.onlyAtMax
                      ? el(
                          'span',
                          {
                            class: 'waits',
                            title: `Only once ${h.goodName?.(a.onlyAtMax) ?? a.onlyAtMax} is at its Make up to (or switched off here)`,
                          },
                          h.goodNamed(a.good, a.amount),
                          el('span', { class: 'dim' }, '*'),
                        )
                      : h.goodNamed(a.good, a.amount),
                  ),
                  ' or ',
                ),
              ),
        ),
        ' + ',
      ),
    );
  } else {
    parts.push(el('span', { class: 'dim' }, r.resource ? resourceName(r.resource) : 'nothing'));
  }
  parts.push(el('span', { class: 'arrow' }, ' → '));
  parts.push(
    ...join(
      r.outputs.map((a) => h.goodNamed(a.good, a.amount)),
      ' + ',
    ),
  );
  if (r.byproducts.length > 0)
    parts.push(
      el('span', { class: 'dim' }, ' and '),
      ...join(
        r.byproducts.map((a) => h.goodNamed(a.good, a.amount)),
        ' + ',
      ),
    );
  return el('span', { class: 'recipe' }, ...parts);
}

/**
 * The panel's recipe rows: every recipe the building has, the one it works on
 * now marked, and under each how long one batch takes one worker.
 */
export function recipeRows(
  recipes: CatalogRecipe[],
  current: string | null,
  ticksPerDay: number,
  h: RecipeHelpers,
  switches?: RecipeSwitches,
): Node[] {
  if (recipes.length === 0) return [];
  const onCount = recipes.filter((r) => !switches?.off.includes(r.id)).length;
  return recipes.map((r, i) => {
    const notes = [`${workHours(r.workTicks, ticksPerDay)} of work per batch`];
    if (r.season) notes.push(`${r.season} only`);
    if (r.inputs.length > 0 && r.resource) notes.push(`works ${resourceName(r.resource).toLowerCase()}`);
    for (const slot of r.inputs)
      for (const a of slot)
        if (a.onlyAtMax)
          notes.push(
            `* ${h.goodName?.(a.good) ?? a.good} only once ${h.goodName?.(a.onlyAtMax) ?? a.onlyAtMax} is at Make up to`,
          );
    const off = switches?.off.includes(r.id) ?? false;
    let head: Node = recipeLine(r, h);
    if (switches && recipes.length > 1) {
      const box = el('input', { type: 'checkbox' }) as HTMLInputElement;
      box.checked = !off;
      // The last recipe on stays on: set the workers to 0 to stop the building.
      box.disabled = !off && onCount <= 1;
      box.onchange = () => switches.set(r.id, box.checked);
      head = el(
        'label',
        {
          class: 'check',
          title: box.disabled
            ? 'At least one recipe stays on. Set the workers to 0 to stop the building.'
            : off
              ? 'Switched off: tick to make this again'
              : 'Untick to stop making this here',
        },
        box,
        ' ',
        head,
      );
    }
    const line = el(
      'div',
      {
        class: `recipe-row${recipes.length > 1 && r.id === current ? ' current' : ''}${off ? ' off' : ''}`,
        ...(recipes.length > 1 && r.id === current ? { title: 'Working on this one now' } : {}),
      },
      head,
      el('div', { class: 'dim recipe-note' }, off ? 'Switched off' : notes.join(' · ')),
    );
    return h.row(i === 0 ? (recipes.length > 1 ? 'Recipes' : 'Recipe') : '', line);
  });
}
