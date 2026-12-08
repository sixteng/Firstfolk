import { h } from './dom';
import { newBuilding, newGood, newRecipe } from './edits';
import { GraphView } from './graphView';
import { Inspector } from './inspector';
import { ProblemsPanel, RatiosPanel } from './panels';
import { Store } from './store';

type Tab = 'inspect' | 'problems' | 'ratios';

const store = new Store();
const app = document.querySelector<HTMLElement>('#app')!;

const graphPane = h('main', { class: 'graph-pane' });
const side = h('aside', { class: 'side' });
const tabBar = h('nav', { class: 'tabs' });
const tabBody = h('div', { class: 'tab-body' });
side.append(tabBar, tabBody);

let tab: Tab = 'inspect';
const inspector = new Inspector(store);
const problems = new ProblemsPanel(store, () => setTab('inspect'));
const ratios = new RatiosPanel(store);

function setTab(t: Tab): void {
  tab = t;
  renderSide();
}

function renderSide(): void {
  const issues = store.analysis.issues;
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const button = (t: Tab, label: Node | string) =>
    h('button', { class: t === tab ? 'active' : '', onclick: () => setTab(t) }, label);
  tabBar.replaceChildren(
    button('inspect', 'Inspector'),
    button(
      'problems',
      h(
        'span',
        null,
        'Problems ',
        errors ? h('span', { class: 'count error' }, String(errors)) : null,
        warnings ? h('span', { class: 'count warning' }, String(warnings)) : null,
      ),
    ),
    button('ratios', 'Ratios'),
  );
  const panel = tab === 'inspect' ? inspector : tab === 'problems' ? problems : ratios;
  panel.render();
  if (tabBody.firstChild !== panel.el) tabBody.replaceChildren(panel.el);
}

const toolbar = h('header', { class: 'toolbar' });

function renderToolbar(): void {
  const add = (label: string, fn: () => void) => h('button', { onclick: fn }, label);
  toolbar.replaceChildren(
    h('strong', { class: 'title' }, 'Production chains'),
    h(
      'select',
      {
        title: 'Mod to edit',
        onchange: (e: Event) => {
          const id = (e.target as HTMLSelectElement).value;
          if (store.dirty && !confirm('Discard unsaved changes?')) return renderToolbar();
          store.openMod(id);
        },
      },
      ...store.mods.map((m) =>
        h(
          'option',
          { value: m.manifest.id, selected: m.manifest.id === store.modId },
          `mods/${m.manifest.id}`,
        ),
      ),
    ),
    h('span', { class: 'sep' }),
    add('+ Good', () => {
      let id = '';
      store.edit((o) => (id = newGood(o).id));
      store.select({ kind: 'good', id });
      setTab('inspect');
    }),
    add('+ Building', () => {
      let id = '';
      store.edit((o) => (id = newBuilding(o).id));
      store.select({ kind: 'building', id });
      setTab('inspect');
    }),
    add('+ Recipe', () => {
      let id = '';
      const sel = store.selection;
      store.edit((o) => (id = newRecipe(o, sel?.kind === 'building' ? sel.id : '').id));
      store.select({ kind: 'recipe', id });
      setTab('inspect');
    }),
    h('span', { class: 'sep' }),
    h('button', { disabled: !store.canUndo, title: 'Undo (Ctrl+Z)', onclick: () => store.undo() }, 'Undo'),
    h('button', { disabled: !store.canRedo, title: 'Redo (Ctrl+Y)', onclick: () => store.redo() }, 'Redo'),
    h('span', { class: 'sep' }),
    h(
      'label',
      { class: 'toggle', title: 'Show only the chain through the selection' },
      h('input', {
        type: 'checkbox',
        checked: store.focus,
        onchange: (e: Event) => {
          store.focus = (e.target as HTMLInputElement).checked;
          store.emit();
        },
      }),
      ' Focus selection',
    ),
    h('button', { onclick: () => graph.fit() }, 'Fit'),
    h('span', { class: 'grow' }),
    h('span', { class: 'status' }, store.dirty ? 'Unsaved changes' : store.status),
    h(
      'button',
      { class: 'primary', disabled: !store.dirty, title: 'Save (Ctrl+S)', onclick: () => void save() },
      'Save',
    ),
  );
}

async function save(): Promise<void> {
  try {
    await store.save();
  } catch (e) {
    alert(e instanceof Error ? e.message : String(e));
  }
}

app.append(toolbar, h('div', { class: 'body' }, graphPane, side));
const graph = new GraphView(store, graphPane);
store.subscribe(() => {
  renderToolbar();
  renderSide();
});

window.addEventListener('keydown', (e) => {
  const typing = (e.target as HTMLElement).closest('input, select, textarea');
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (store.dirty) void save();
  } else if (!typing && mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) store.redo();
    else store.undo();
  } else if (!typing && mod && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    store.redo();
  } else if (!typing && e.key === 'Escape') {
    store.select(null);
  }
});
window.addEventListener('beforeunload', (e) => {
  if (store.dirty) e.preventDefault();
});

store.load().catch((e: unknown) => {
  app.replaceChildren(h('p', { class: 'fatal' }, e instanceof Error ? e.message : String(e)));
});
