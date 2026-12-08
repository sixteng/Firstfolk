/** Forms for editing the selected good, building or recipe. */
import { TICKS_PER_SECOND } from '@game/sim';
import { groupColour, h } from './dom';
import {
  deleteBuilding,
  deleteGood,
  deleteRecipe,
  isValidId,
  move,
  newRecipe,
  renameBuilding,
  renameGood,
  renameRecipe,
  uniqueId,
} from './edits';
import type { Amount, Building, EntityKind, Good, ProductionData, RationTier, Recipe } from './model';
import type { Store } from './store';

type Edit<T> = (fn: (entity: T, own: ProductionData) => void) => void;

const SEASONS = ['', 'spring', 'summer', 'autumn', 'winter'];

function text(
  key: string,
  value: string,
  onChange: (v: string) => void,
  attrs: Record<string, unknown> = {},
) {
  return h('input', {
    type: 'text',
    value,
    'data-key': key,
    onchange: (e: Event) => onChange((e.target as HTMLInputElement).value.trim()),
    ...attrs,
  });
}

function int(key: string, value: number, onChange: (v: number) => void, min = 0) {
  return h('input', {
    type: 'number',
    value: String(value),
    min,
    step: 1,
    'data-key': key,
    onchange: (e: Event) => {
      const v = Math.round(Number((e.target as HTMLInputElement).value));
      onChange(Number.isFinite(v) ? Math.max(min, v) : min);
    },
  });
}

function check(key: string, value: boolean, onChange: (v: boolean) => void) {
  return h('input', {
    type: 'checkbox',
    checked: value,
    'data-key': key,
    onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked),
  });
}

function select(key: string, value: string, options: [string, string][], onChange: (v: string) => void) {
  const known = options.some(([v]) => v === value);
  return h(
    'select',
    { 'data-key': key, onchange: (e: Event) => onChange((e.target as HTMLSelectElement).value) },
    ...(known ? [] : [h('option', { value, selected: true }, `${value || '(none)'} (missing)`)]),
    ...options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)),
  );
}

const row = (label: string, input: Node, hint?: string) =>
  h(
    'label',
    { class: 'row' },
    h('span', { class: 'label' }, label),
    input,
    hint ? h('span', { class: 'hint' }, hint) : null,
  );

export class Inspector {
  readonly el = h('div', { class: 'inspector' });

  constructor(private store: Store) {}

  render(): void {
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.['key'];
    const sel = this.store.selection;
    const d = this.store.merged.data;
    this.el.replaceChildren();
    if (!sel) {
      this.el.append(
        h('p', { class: 'empty' }, 'Select a good or recipe in the graph, or add something new.'),
        this.buildingList(),
        this.rationTiers(),
      );
    } else if (sel.kind === 'good') {
      const good = d.goods.find((g) => g.id === sel.id);
      if (good) this.el.append(this.good(good));
    } else if (sel.kind === 'building') {
      const b = d.buildings.find((x) => x.id === sel.id);
      if (b) this.el.append(this.building(b));
    } else {
      const r = d.recipes.find((x) => x.id === sel.id);
      if (r) this.el.append(this.recipe(r));
    }
    if (focused) this.el.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus();
  }

  private editor<T extends { id: string }>(kind: EntityKind, id: string): Edit<T> {
    return (fn) =>
      this.store.edit(
        (own) => {
          const list = (kind === 'good'
            ? own.goods
            : kind === 'building'
              ? own.buildings
              : own.recipes) as unknown as T[];
          const entity = list.find((e) => e.id === id);
          if (entity) fn(entity, own);
        },
        { kind, id },
      );
  }

  private isOwn(kind: EntityKind, id: string): boolean {
    return this.store.originOf(kind, id) === this.store.modId;
  }

  private header(
    kind: EntityKind,
    id: string,
    title: string,
    onDelete: () => void,
    extra: (Node | null)[] = [],
  ) {
    const origin = this.store.originOf(kind, id);
    const own = origin === this.store.modId;
    const overridesDep =
      own &&
      this.store.mods.some(
        (m) => m.manifest.id !== this.store.modId && m.production && hasEntity(m.production, kind, id),
      );
    return h(
      'div',
      { class: 'header' },
      h('div', { class: 'kind' }, kind),
      h('h2', null, title),
      !own
        ? h(
            'p',
            { class: 'note' },
            `From mod "${origin}". Editing it makes an override in "${this.store.modId}".`,
          )
        : null,
      overridesDep ? h('p', { class: 'note' }, `Overrides an entry from a dependency.`) : null,
      h(
        'div',
        { class: 'actions' },
        ...extra,
        own ? h('button', { class: 'danger', onclick: onDelete }, 'Delete') : null,
      ),
    );
  }

  private renameField(kind: EntityKind, id: string, rename: (own: ProductionData, to: string) => void) {
    const own = this.isOwn(kind, id);
    return row(
      'Id',
      text(
        `${kind}.id`,
        id,
        (to) => {
          if (to === id) return;
          const d = this.store.merged.data;
          const taken = (kind === 'good' ? d.goods : kind === 'building' ? d.buildings : d.recipes).some(
            (e) => e.id === to,
          );
          if (!isValidId(to) || taken) {
            alert(taken ? `"${to}" is already used.` : 'Ids use lowercase letters, digits and dashes.');
            this.render();
            return;
          }
          this.store.edit((o) => rename(o, to));
          this.store.select({ kind, id: to });
        },
        own ? {} : { disabled: true, title: 'Inherited from another mod: the id cannot change here' },
      ),
    );
  }

  private link(kind: EntityKind, id: string, label: string) {
    const onclick = (e: Event) => {
      e.preventDefault();
      this.store.select({ kind, id });
    };
    return h('a', { href: '#', onclick }, label);
  }

  private recipeLabel(r: Recipe): string {
    const b = this.store.merged.data.buildings.find((x) => x.id === r.building);
    return `${b?.name ?? r.building} (${r.id})`;
  }

  private good(g: Good) {
    const d = this.store.merged.data;
    const edit = this.editor<Good>('good', g.id);
    const groups = [...new Set(d.goods.map((x) => x.group).filter(Boolean))].sort();
    const makers = d.recipes.filter((r) => [...r.outputs, ...r.byproducts].some((a) => a.good === g.id));
    const users = d.recipes.filter((r) => r.inputs.some((slot) => slot.some((a) => a.good === g.id)));
    const tiers = d.rationTiers.filter((t) => t.meal.some((slot) => slot.some((a) => a.good === g.id)));
    const steps = this.store.analysis.goodSteps.get(g.id);
    return h(
      'div',
      null,
      this.header(
        'good',
        g.id,
        g.name,
        () => {
          if (confirm(`Delete good "${g.id}" and remove it from every recipe in this mod?`))
            this.store.edit((o) => deleteGood(o, g.id));
        },
        [
          h(
            'button',
            {
              onclick: () => {
                let id = '';
                this.store.edit((o) => {
                  const r = newRecipe(o);
                  r.id = id = uniqueId(
                    g.id,
                    d.recipes.map((x) => x.id),
                  );
                  r.outputs.push({ good: g.id, amount: 1 });
                });
                this.store.select({ kind: 'recipe', id });
              },
            },
            'New recipe making this',
          ),
        ],
      ),
      this.renameField('good', g.id, (o, to) => renameGood(o, g.id, to)),
      row(
        'Name',
        text('good.name', g.name, (v) => edit((x) => (x.name = v))),
      ),
      row(
        'Group',
        h(
          'span',
          { class: 'with-swatch' },
          h('i', { class: 'swatch', style: `background:${groupColour(g.group)}` }),
          text('good.group', g.group, (v) => edit((x) => (x.group = v)), { list: 'groups' }),
          h('datalist', { id: 'groups' }, ...groups.map((x) => h('option', { value: x }))),
        ),
      ),
      row(
        'End use',
        check('good.endUse', g.endUse, (v) => edit((x) => (x.endUse = v))),
        'Consumed outside production',
      ),
      row(
        'Spoils after',
        int('good.spoilDays', g.spoilDays, (v) => edit((x) => (x.spoilDays = v))),
        'days, 0 = never',
      ),
      h(
        'p',
        { class: 'meta' },
        steps === undefined
          ? 'Can never be made.'
          : `${steps} step${steps === 1 ? '' : 's'} in its chain (extraction = 1).`,
      ),
      h('h3', null, 'Made by'),
      makers.length
        ? h('ul', null, ...makers.map((r) => h('li', null, this.link('recipe', r.id, this.recipeLabel(r)))))
        : h('p', { class: 'meta' }, 'Nothing.'),
      h('h3', null, 'Used by'),
      users.length || tiers.length
        ? h(
            'ul',
            null,
            ...users.map((r) => h('li', null, this.link('recipe', r.id, this.recipeLabel(r)))),
            ...tiers.map((t) => h('li', null, `${t.name} rations`)),
          )
        : h('p', { class: 'meta' }, g.endUse ? 'Nothing here (end use).' : 'Nothing.'),
    );
  }

  private building(b: Building) {
    const d = this.store.merged.data;
    const edit = this.editor<Building>('building', b.id);
    const recipes = d.recipes.filter((r) => r.building === b.id);
    return h(
      'div',
      null,
      this.header(
        'building',
        b.id,
        b.name,
        () => {
          const names = recipes.map((r) => r.id).join(', ');
          if (confirm(`Delete building "${b.id}"${names ? ` and its recipes (${names})` : ''}?`))
            this.store.edit((o) => deleteBuilding(o, b.id));
        },
        [
          h(
            'button',
            {
              onclick: () => {
                let id = '';
                this.store.edit((o) => (id = newRecipe(o, b.id).id));
                this.store.select({ kind: 'recipe', id });
              },
            },
            'Add recipe',
          ),
        ],
      ),
      this.renameField('building', b.id, (o, to) => renameBuilding(o, b.id, to)),
      row(
        'Name',
        text('building.name', b.name, (v) => edit((x) => (x.name = v))),
      ),
      row(
        'Max workers',
        int('building.maxWorkers', b.maxWorkers, (v) => edit((x) => (x.maxWorkers = v)), 1),
      ),
      row(
        'Upgrade levels',
        int('building.upgradeLevels', b.upgradeLevels, (v) => edit((x) => (x.upgradeLevels = v))),
      ),
      b.upgradeLevels > 0
        ? row(
            'Workers per level',
            int('building.workersPerLevel', b.workersPerLevel, (v) => edit((x) => (x.workersPerLevel = v))),
          )
        : null,
      row(
        'Extraction',
        check('building.extraction', b.extraction, (v) => edit((x) => (x.extraction = v))),
        'Limited by a resource area',
      ),
      row(
        'Eats rations',
        check('building.rations', b.rations, (v) => edit((x) => (x.rations = v))),
      ),
      h('h3', null, 'Recipes'),
      recipes.length
        ? h('ul', null, ...recipes.map((r) => h('li', null, this.link('recipe', r.id, r.id))))
        : h('p', { class: 'meta' }, 'None yet.'),
    );
  }

  private recipe(r: Recipe) {
    const d = this.store.merged.data;
    const edit = this.editor<Recipe>('recipe', r.id);
    const goodOptions: [string, string][] = d.goods.map((g) => [g.id, g.name]);
    const amountRow = (key: string, a: Amount, change: (fn: (a: Amount) => void) => void, extra: Node[]) =>
      h(
        'div',
        { class: 'amount-row' },
        select(`${key}.good`, a.good, goodOptions, (v) => change((x) => (x.good = v))),
        int(`${key}.amount`, a.amount, (v) => change((x) => (x.amount = v)), 1),
        ...extra,
      );
    const listEditor = (title: string, field: 'outputs' | 'byproducts') =>
      h(
        'div',
        { class: 'list' },
        h('h3', null, title),
        ...r[field].map((a, i) =>
          amountRow(`${field}.${i}`, a, (fn) => edit((x) => fn(x[field][i]!)), [
            h(
              'button',
              { class: 'icon', title: 'Remove', onclick: () => edit((x) => x[field].splice(i, 1)) },
              '✕',
            ),
          ]),
        ),
        h(
          'button',
          {
            class: 'add',
            onclick: () => edit((x) => x[field].push({ good: d.goods[0]?.id ?? '', amount: 1 })),
          },
          `+ ${field === 'outputs' ? 'output' : 'byproduct'}`,
        ),
      );

    const seasons = (this.store.currentMod?.manifest.config?.['time'] as { seasons?: string[] } | undefined)
      ?.seasons;
    const seasonOptions: [string, string][] = (seasons ? ['', ...seasons] : SEASONS).map((x) => [
      x,
      x || 'All year',
    ]);
    const buildingRow = select(
      'recipe.building',
      r.building,
      d.buildings.map((b) => [b.id, b.name]),
      (v) => edit((x) => (x.building = v)),
    );

    return h(
      'div',
      null,
      this.header(
        'recipe',
        r.id,
        this.recipeLabel(r),
        () => {
          if (confirm(`Delete recipe "${r.id}"?`)) this.store.edit((o) => deleteRecipe(o, r.id));
        },
        [
          h(
            'button',
            {
              onclick: () => {
                const copy = structuredClone(r);
                copy.id = uniqueId(
                  r.id,
                  d.recipes.map((x) => x.id),
                );
                this.store.edit((o) => o.recipes.push(copy));
                this.store.select({ kind: 'recipe', id: copy.id });
              },
            },
            'Duplicate',
          ),
          r.building
            ? h(
                'button',
                { onclick: () => this.store.select({ kind: 'building', id: r.building }) },
                'Building',
              )
            : null,
        ],
      ),
      this.renameField('recipe', r.id, (o, to) => renameRecipe(o, r.id, to)),
      row('Building', buildingRow),
      row(
        'Work time',
        int('recipe.workTicks', r.workTicks, (v) => edit((x) => (x.workTicks = v)), 1),
        `ticks = ${r.workTicks / TICKS_PER_SECOND}s per worker`,
      ),
      row(
        'Resource',
        text('recipe.resource', r.resource, (v) => edit((x) => (x.resource = v)), {
          placeholder: 'e.g. forest',
        }),
      ),
      row(
        'Season',
        select('recipe.season', r.season, seasonOptions, (v) => edit((x) => (x.season = v))),
      ),
      h(
        'div',
        { class: 'list' },
        h('h3', null, 'Inputs'),
        r.inputs.length === 0 ? h('p', { class: 'meta' }, 'None: this is an extraction step.') : null,
        ...r.inputs.map((slot, si) =>
          h(
            'div',
            { class: 'slot' },
            h(
              'div',
              { class: 'slot-head' },
              h('span', null, slot.length > 1 ? `Slot ${si + 1}: one of, best first` : `Slot ${si + 1}`),
              h(
                'button',
                { class: 'icon', title: 'Remove slot', onclick: () => edit((x) => x.inputs.splice(si, 1)) },
                '✕',
              ),
            ),
            ...slot.map((a, ai) =>
              amountRow(`inputs.${si}.${ai}`, a, (fn) => edit((x) => fn(x.inputs[si]![ai]!)), [
                h(
                  'button',
                  {
                    class: 'icon',
                    title: 'Prefer',
                    disabled: ai === 0,
                    onclick: () => edit((x) => move(x.inputs[si]!, ai, -1)),
                  },
                  '↑',
                ),
                h(
                  'button',
                  {
                    class: 'icon',
                    title: 'Prefer less',
                    disabled: ai === slot.length - 1,
                    onclick: () => edit((x) => move(x.inputs[si]!, ai, 1)),
                  },
                  '↓',
                ),
                h(
                  'button',
                  {
                    class: 'icon',
                    title: 'Remove',
                    onclick: () =>
                      edit((x) => {
                        x.inputs[si]!.splice(ai, 1);
                        if (x.inputs[si]!.length === 0) x.inputs.splice(si, 1);
                      }),
                  },
                  '✕',
                ),
              ]),
            ),
            h(
              'button',
              {
                class: 'add',
                onclick: () => edit((x) => x.inputs[si]!.push({ good: d.goods[0]?.id ?? '', amount: 1 })),
              },
              '+ alternative',
            ),
          ),
        ),
        h(
          'button',
          {
            class: 'add',
            onclick: () => edit((x) => x.inputs.push([{ good: d.goods[0]?.id ?? '', amount: 1 }])),
          },
          '+ input slot',
        ),
      ),
      listEditor('Outputs', 'outputs'),
      listEditor('Byproducts', 'byproducts'),
    );
  }

  /** Ration tiers: name, rank, speed bonus and what one meal holds. */
  private rationTiers() {
    const d = this.store.merged.data;
    const goodOptions: [string, string][] = d.goods.map((g) => [g.id, g.name]);
    const firstGood = d.goods[0]?.id ?? '';
    // Tiers have no per-entry origin in the tool; an inherited tier is copied into this mod on first edit.
    const edit = (id: string, fn: (t: RationTier, own: ProductionData) => void) =>
      this.store.edit((own) => {
        let tier = own.rationTiers.find((t) => t.id === id);
        if (!tier) {
          const inherited = d.rationTiers.find((t) => t.id === id);
          if (!inherited) return;
          tier = structuredClone(inherited);
          own.rationTiers.push(tier);
        }
        fn(tier, own);
      });
    const tiers = [...d.rationTiers].sort((a, b) => a.rank - b.rank);
    return h(
      'div',
      { class: 'list' },
      h('h3', null, `Ration tiers (${tiers.length})`),
      ...tiers.map((t) =>
        h(
          'div',
          { class: 'slot' },
          h(
            'div',
            { class: 'slot-head' },
            h('strong', null, `${t.name} (${t.id})`),
            this.store.own.rationTiers.some((x) => x.id === t.id)
              ? h(
                  'button',
                  {
                    class: 'icon',
                    title: 'Delete tier',
                    onclick: () => {
                      if (confirm(`Delete ration tier "${t.id}"?`)) {
                        this.store.edit((o) => (o.rationTiers = o.rationTiers.filter((x) => x.id !== t.id)));
                      }
                    },
                  },
                  '✕',
                )
              : null,
          ),
          row(
            'Name',
            text(`tier.${t.id}.name`, t.name, (v) => edit(t.id, (x) => (x.name = v))),
          ),
          row(
            'Rank',
            int(`tier.${t.id}.rank`, t.rank, (v) => edit(t.id, (x) => (x.rank = v))),
            'higher is better',
          ),
          row(
            'Speed bonus',
            int(`tier.${t.id}.speedBonus`, t.speedBonus, (v) => edit(t.id, (x) => (x.speedBonus = v))),
            '% faster work',
          ),
          h('div', { class: 'hint' }, 'One meal: one of each line'),
          ...t.meal.map((slot, si) =>
            h(
              'div',
              { class: 'amount-row' },
              ...slot.flatMap((a, ai) => [
                select(`tier.${t.id}.${si}.${ai}.good`, a.good, goodOptions, (v) =>
                  edit(t.id, (x) => (x.meal[si]![ai]!.good = v)),
                ),
                int(
                  `tier.${t.id}.${si}.${ai}.amount`,
                  a.amount,
                  (v) => edit(t.id, (x) => (x.meal[si]![ai]!.amount = v)),
                  1,
                ),
              ]),
              h(
                'button',
                {
                  class: 'icon',
                  title: 'Add alternative',
                  onclick: () => edit(t.id, (x) => x.meal[si]!.push({ good: firstGood, amount: 1 })),
                },
                '+',
              ),
              h(
                'button',
                {
                  class: 'icon',
                  title: 'Remove line',
                  onclick: () => edit(t.id, (x) => x.meal.splice(si, 1)),
                },
                '✕',
              ),
            ),
          ),
          h(
            'button',
            { class: 'add', onclick: () => edit(t.id, (x) => x.meal.push([{ good: firstGood, amount: 1 }])) },
            '+ meal line',
          ),
        ),
      ),
      h(
        'button',
        {
          class: 'add',
          onclick: () =>
            this.store.edit((o) => {
              const rank = Math.max(0, ...d.rationTiers.map((t) => t.rank)) + 1;
              o.rationTiers.push({
                id: uniqueId(
                  'new-tier',
                  d.rationTiers.map((t) => t.id),
                ),
                name: 'New tier',
                rank,
                speedBonus: 0,
                meal: [[{ good: firstGood, amount: 1 }]],
              });
            }),
        },
        '+ ration tier',
      ),
    );
  }

  private buildingList() {
    const d = this.store.merged.data;
    return h(
      'div',
      null,
      h('h3', null, `Buildings (${d.buildings.length})`),
      h(
        'ul',
        { class: 'columns' },
        ...d.buildings.map((b) => h('li', null, this.link('building', b.id, b.name))),
      ),
    );
  }
}

function hasEntity(data: ProductionData, kind: EntityKind, id: string): boolean {
  const list = kind === 'good' ? data.goods : kind === 'building' ? data.buildings : data.recipes;
  return list.some((e) => e.id === id);
}
