/** The Problems and Ratios side panels. */
import { compact, h } from './dom';
import { calculateRatios, DEFAULT_TIERS, producersOf, workersFor } from './ratios';
import type { RatioNode, RatioOptions } from './ratios';
import type { Store } from './store';

const ICON = { error: '●', warning: '▲', info: 'ℹ' } as const;

export class ProblemsPanel {
  readonly el = h('div', { class: 'problems' });

  constructor(
    private store: Store,
    private onPick: () => void,
  ) {}

  render(): void {
    const { issues } = this.store.analysis;
    const fileProblems = this.store.mods.flatMap((m) => m.problems.map((p) => `mods/${m.manifest.id}: ${p}`));
    this.el.replaceChildren(
      ...compact(
        h(
          'label',
          { class: 'row' },
          h('span', { class: 'label' }, 'Chain cap'),
          h('input', {
            type: 'number',
            min: 0,
            value: String(this.store.maxChainSteps),
            onchange: (e: Event) => {
              this.store.maxChainSteps = Math.max(
                0,
                Math.round(Number((e.target as HTMLInputElement).value)) || 0,
              );
              this.store.recompute();
            },
          }),
          h(
            'span',
            { class: 'hint' },
            'buildings in a row, 0 = no limit (from config.production.maxChainSteps)',
          ),
        ),
        ...fileProblems.map((p) =>
          h('div', { class: 'issue error' }, h('span', { class: 'icon' }, ICON.error), p),
        ),
        issues.length === 0 && fileProblems.length === 0
          ? h('p', { class: 'empty' }, 'No problems found.')
          : null,
        ...issues.map((issue) =>
          h(
            'div',
            {
              class: `issue ${issue.severity}${issue.refs.length ? ' clickable' : ''}`,
              onclick: () => {
                const ref = issue.refs[0];
                if (!ref) return;
                this.store.select(ref);
                this.onPick();
              },
            },
            h('span', { class: 'icon' }, ICON[issue.severity]),
            issue.message,
          ),
        ),
      ),
    );
  }
}

const fmt = (n: number, digits = 2) => (Number.isFinite(n) ? n.toFixed(digits).replace(/\.?0+$/, '') : '∞');

export class RatiosPanel {
  readonly el = h('div', { class: 'ratios' });
  private options: RatioOptions;

  constructor(private store: Store) {
    const saved = localStorage.getItem('chain-tool.ratios');
    this.options = {
      target: 'tools',
      perMinute: 1,
      speedBonus: 0,
      extraWorkers: 0,
      recipeFor: {},
      alternative: {},
    };
    if (saved) {
      try {
        this.options = { ...this.options, ...(JSON.parse(saved) as Partial<RatioOptions>) };
      } catch {
        // Ignore a broken saved state.
      }
    }
  }

  private set(change: Partial<RatioOptions>): void {
    this.options = { ...this.options, ...change };
    localStorage.setItem('chain-tool.ratios', JSON.stringify(this.options));
    this.render();
  }

  render(): void {
    const data = this.store.merged.data;
    const tiers = data.rationTiers.length ? data.rationTiers : DEFAULT_TIERS;
    if (!data.goods.some((g) => g.id === this.options.target) && data.goods[0])
      this.options.target = data.goods[0].id;
    const o = this.options;
    const result = calculateRatios(data, o);
    const goods = new Map(data.goods.map((g) => [g.id, g]));
    const buildings = new Map(data.buildings.map((b) => [b.id, b]));
    const name = (id: string) => goods.get(id)?.name ?? id;

    const controls = h(
      'div',
      { class: 'controls' },
      h(
        'label',
        { class: 'row' },
        h('span', { class: 'label' }, 'Make'),
        h('input', {
          type: 'number',
          min: 0,
          step: 0.5,
          value: String(o.perMinute),
          onchange: (e: Event) =>
            this.set({ perMinute: Math.max(0, Number((e.target as HTMLInputElement).value) || 0) }),
        }),
        h(
          'select',
          { onchange: (e: Event) => this.set({ target: (e.target as HTMLSelectElement).value }) },
          ...data.goods.map((g) => h('option', { value: g.id, selected: g.id === o.target }, g.name)),
        ),
        h('span', { class: 'hint' }, 'per minute'),
      ),
      h(
        'label',
        { class: 'row' },
        h('span', { class: 'label' }, 'Rations'),
        h(
          'select',
          { onchange: (e: Event) => this.set({ speedBonus: Number((e.target as HTMLSelectElement).value) }) },
          ...tiers.map((t) =>
            h(
              'option',
              { value: t.speedBonus, selected: t.speedBonus === o.speedBonus },
              `${t.name} (+${t.speedBonus}%)`,
            ),
          ),
        ),
      ),
      h(
        'label',
        { class: 'row' },
        h('span', { class: 'label' }, 'Extensions'),
        h(
          'select',
          {
            onchange: (e: Event) => this.set({ extraWorkers: Number((e.target as HTMLSelectElement).value) }),
          },
          ...[0, 1, 2].map((l) =>
            h(
              'option',
              { value: l, selected: l === o.extraWorkers },
              l === 0 ? 'None' : `+${l} worker${l > 1 ? 's' : ''} (extra workplace)`,
            ),
          ),
        ),
      ),
    );

    const totals = h(
      'table',
      null,
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, 'Building'),
          h('th', null, 'Needed'),
          h('th', null, 'Build'),
          h('th', null, 'Workers'),
        ),
      ),
      h(
        'tbody',
        null,
        ...result.totals.map((t) => {
          const b = buildings.get(t.recipe.building);
          return h(
            'tr',
            { class: 'clickable', onclick: () => this.store.select({ kind: 'recipe', id: t.recipe.id }) },
            h('td', null, `${b?.name ?? t.recipe.building}`, h('span', { class: 'hint' }, ` ${t.recipe.id}`)),
            h('td', { class: 'num' }, fmt(t.buildings)),
            h(
              'td',
              { class: 'num' },
              Number.isFinite(t.buildings) ? String(Math.ceil(t.buildings - 1e-9)) : '∞',
            ),
            h('td', { class: 'num' }, fmt(t.workers, 1)),
          );
        }),
      ),
    );

    const tree = (node: RatioNode): HTMLElement => {
      const recipe = node.recipe;
      const producers = producersOf(data, node.good);
      const b = recipe ? buildings.get(recipe.building) : undefined;
      const line = h(
        'div',
        { class: 'tree-line' },
        h('strong', null, `${fmt(node.perMinute)} ${name(node.good)}`),
        node.problem === 'no-producer' ? h('span', { class: 'bad' }, ' nothing makes this') : null,
        node.problem === 'loop' ? h('span', { class: 'bad' }, ' loop: needs itself') : null,
        recipe
          ? h(
              'span',
              { class: 'hint' },
              ` ${fmt(node.buildings)} × ${b?.name ?? recipe.building} (${fmt(node.perBuilding)}/min each, ${workersFor(b, o.extraWorkers)} workers)`,
            )
          : null,
        producers.length > 1
          ? h(
              'select',
              {
                class: 'inline',
                onchange: (e: Event) =>
                  this.set({
                    recipeFor: { ...o.recipeFor, [node.good]: (e.target as HTMLSelectElement).value },
                  }),
              },
              ...producers.map((p) =>
                h('option', { value: p.id, selected: p.id === recipe?.id }, `via ${p.id}`),
              ),
            )
          : null,
      );
      const children = recipe
        ? recipe.inputs.map((slot, i) => {
            const childNode = node.children[i];
            const pick = o.alternative[`${recipe.id}:${i}`] ?? 0;
            const chooser =
              slot.length > 1
                ? h(
                    'select',
                    {
                      class: 'inline',
                      onchange: (e: Event) =>
                        this.set({
                          alternative: {
                            ...o.alternative,
                            [`${recipe.id}:${i}`]: Number((e.target as HTMLSelectElement).value),
                          },
                        }),
                    },
                    ...slot.map((a, ai) =>
                      h('option', { value: ai, selected: ai === pick }, `${name(a.good)} ×${a.amount}`),
                    ),
                  )
                : null;
            return h(
              'li',
              null,
              chooser ? h('div', { class: 'hint' }, 'input: ', chooser) : null,
              childNode ? tree(childNode) : null,
            );
          })
        : [];
      return h('div', null, line, children.length ? h('ul', null, ...children) : null);
    };

    const byproducts = [...result.byproducts.entries()];
    this.el.replaceChildren(
      ...compact(
        controls,
        h('h3', null, 'Buildings needed'),
        totals,
        byproducts.length
          ? h(
              'p',
              { class: 'meta' },
              'Byproducts: ',
              byproducts.map(([g, n]) => `${fmt(n)} ${name(g)}/min`).join(', '),
            )
          : null,
        h('h3', null, 'Chain'),
        h('div', { class: 'tree' }, tree(result.root)),
        h(
          'p',
          { class: 'meta' },
          'Assumes every building runs with all its workers. The ration bonus applies only to buildings that eat rations; the food they eat is not counted yet.',
        ),
      ),
    );
  }
}
