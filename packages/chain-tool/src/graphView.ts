/**
 * The chain graph: goods (rounded) and recipes (boxes) in columns, flowing
 * left to right. Drag the background to pan, scroll to zoom, click to select.
 * Drag from a node's right-hand handle onto another node to connect them:
 * good → recipe adds an input, recipe → good adds an output.
 */
import { TICKS_PER_SECOND } from '@game/sim';
import { groupColour, s } from './dom';
import { addInput, addOutput } from './edits';
import { chainOf, layoutGraph, nodeKey } from './layout';
import type { Layout, LayoutEdge, LayoutNode } from './layout';
import type { Severity } from './validate';
import type { Store } from './store';

interface View {
  x: number;
  y: number;
  zoom: number;
}

export class GraphView {
  readonly svg: SVGSVGElement;
  private root: SVGGElement;
  private view: View = { x: 40, y: 40, zoom: 1 };
  private layout: Layout | null = null;
  private fitted = false;
  private dragLine: SVGPathElement | null = null;

  constructor(
    private store: Store,
    container: HTMLElement,
  ) {
    this.svg = s('svg', { class: 'graph' });
    this.root = s('g');
    this.svg.append(
      s(
        'defs',
        null,
        s(
          'marker',
          {
            id: 'arrow',
            viewBox: '0 0 10 10',
            refX: 9,
            refY: 5,
            markerWidth: 7,
            markerHeight: 7,
            orient: 'auto-start-reverse',
          },
          s('path', { d: 'M0,0 L10,5 L0,10 z', fill: 'context-stroke' }),
        ),
      ),
      this.root,
    );
    container.append(this.svg);
    this.setupPanZoom();
    store.subscribe(() => this.render());
  }

  fit(): void {
    if (!this.layout) return;
    const { width, height } = this.svg.getBoundingClientRect();
    if (!width || !height || !this.layout.width) return;
    const zoom = Math.min(1.4, (width - 80) / this.layout.width, (height - 80) / this.layout.height);
    this.view = {
      zoom,
      x: (width - this.layout.width * zoom) / 2,
      y: (height - this.layout.height * zoom) / 2,
    };
    this.applyView();
  }

  private applyView(): void {
    this.root.setAttribute('transform', `translate(${this.view.x} ${this.view.y}) scale(${this.view.zoom})`);
  }

  private toGraph(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.svg.getBoundingClientRect();
    return {
      x: (clientX - r.left - this.view.x) / this.view.zoom,
      y: (clientY - r.top - this.view.y) / this.view.zoom,
    };
  }

  private setupPanZoom(): void {
    let panning: { x: number; y: number; moved: boolean } | null = null;
    this.svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target as Element).closest('.node')) return;
      panning = { x: e.clientX, y: e.clientY, moved: false };
      this.svg.setPointerCapture(e.pointerId);
      this.svg.classList.add('panning');
    });
    this.svg.addEventListener('pointermove', (e) => {
      if (!panning) return;
      const dx = e.clientX - panning.x;
      const dy = e.clientY - panning.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) panning.moved = true;
      this.view.x += dx;
      this.view.y += dy;
      panning.x = e.clientX;
      panning.y = e.clientY;
      this.applyView();
    });
    const stop = () => {
      if (panning && !panning.moved) this.store.select(null);
      panning = null;
      this.svg.classList.remove('panning');
    };
    this.svg.addEventListener('pointerup', stop);
    this.svg.addEventListener('pointercancel', stop);
    this.svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = this.svg.getBoundingClientRect();
        const factor = Math.exp(-e.deltaY * 0.0015);
        const zoom = Math.min(3, Math.max(0.15, this.view.zoom * factor));
        const px = e.clientX - r.left;
        const py = e.clientY - r.top;
        this.view.x = px - ((px - this.view.x) * zoom) / this.view.zoom;
        this.view.y = py - ((py - this.view.y) * zoom) / this.view.zoom;
        this.view.zoom = zoom;
        this.applyView();
      },
      { passive: false },
    );
  }

  render(): void {
    const { store } = this;
    const data = store.merged.data;
    const groups = new Map(data.goods.map((g) => [g.id, g.group]));
    let layout = layoutGraph(data, (id) => groups.get(id) ?? '~');
    const sel = store.selection;
    const selKey = sel && sel.kind !== 'building' ? nodeKey(sel.kind, sel.id) : null;
    const selBuildingRecipes = new Set(
      sel?.kind === 'building'
        ? data.recipes.filter((r) => r.building === sel.id).map((r) => nodeKey('recipe', r.id))
        : [],
    );

    let chain: Set<string> | null = null;
    if (selKey && layout.nodes.has(selKey)) chain = chainOf(layout, selKey);
    else if (selBuildingRecipes.size) {
      chain = new Set();
      for (const k of selBuildingRecipes) for (const c of chainOf(layout, k)) chain.add(c);
    }
    if (store.focus && chain) {
      const keep = chain;
      const goodsKept = new Set([...keep].filter((k) => k.startsWith('good:')).map((k) => k.slice(5)));
      const recipesKept = new Set([...keep].filter((k) => k.startsWith('recipe:')).map((k) => k.slice(7)));
      layout = layoutGraph(
        {
          ...data,
          goods: data.goods.filter((g) => goodsKept.has(g.id)),
          recipes: data.recipes.filter((r) => recipesKept.has(r.id)),
        },
        (id) => groups.get(id) ?? '~',
      );
    }
    const relayout = !this.layout || this.layout.nodes.size !== layout.nodes.size;
    this.layout = layout;

    // Worst issue per node.
    const rank: Record<Severity, number> = { error: 3, warning: 2, info: 1 };
    const worst = new Map<string, Severity>();
    for (const issue of store.analysis.issues) {
      for (const ref of issue.refs) {
        const keys = ref.kind === 'building' ? [] : [nodeKey(ref.kind, ref.id)];
        if (ref.kind === 'building') {
          for (const r of data.recipes) if (r.building === ref.id) keys.push(nodeKey('recipe', r.id));
        }
        for (const k of keys) {
          const prev = worst.get(k);
          if (!prev || rank[issue.severity] > rank[prev]) worst.set(k, issue.severity);
        }
      }
    }

    this.root.replaceChildren();
    const edgeLayer = s('g', { class: 'edges' });
    const nodeLayer = s('g', { class: 'nodes' });
    this.root.append(edgeLayer, nodeLayer);

    const dim = (k: string) => (chain && !store.focus && !chain.has(k) ? ' dim' : '');
    for (const e of layout.edges) {
      const from = layout.nodes.get(e.from)!;
      const to = layout.nodes.get(e.to)!;
      const highlighted = chain && chain.has(e.from) && chain.has(e.to);
      edgeLayer.append(this.edge(e, from, to, chain && !highlighted && !store.focus ? ' dim' : ''));
    }

    const buildings = new Map(data.buildings.map((b) => [b.id, b]));
    const goods = new Map(data.goods.map((g) => [g.id, g]));
    for (const n of layout.nodes.values()) {
      const selected = n.key === selKey || selBuildingRecipes.has(n.key);
      const issue = worst.get(n.key);
      const cls = `node ${n.kind}${selected ? ' selected' : ''}${issue ? ` issue-${issue}` : ''}${dim(n.key)}`;
      const g = s('g', { class: cls, transform: `translate(${n.x} ${n.y})` });
      if (n.kind === 'good') {
        const good = goods.get(n.id);
        const colour = good ? groupColour(good.group) : '#555';
        g.append(
          s('rect', { width: n.w, height: n.h, rx: n.h / 2, fill: colour, class: 'body' }),
          s(
            'text',
            { x: n.w / 2, y: n.h / 2 + 4, 'text-anchor': 'middle' },
            good?.name ?? `${n.id} (missing)`,
          ),
        );
        if (good?.endUse)
          g.append(
            s('circle', { cx: 12, cy: n.h / 2, r: 3.5, class: 'end-use' }, s('title', null, 'End use')),
          );
        if (good?.spoilDays)
          g.append(s('text', { x: n.w - 12, y: n.h / 2 + 4, class: 'badge', 'text-anchor': 'middle' }, '⧗'));
      } else {
        const recipe = data.recipes.find((r) => r.id === n.id)!;
        const building = buildings.get(recipe.building);
        const tags = [recipe.id, `${recipe.workTicks / TICKS_PER_SECOND}s`, recipe.season, recipe.resource]
          .filter(Boolean)
          .join(' · ');
        const short = tags.length > 30 ? `${tags.slice(0, 29)}…` : tags;
        g.append(
          s('rect', { width: n.w, height: n.h, rx: 5, class: 'body' }),
          s(
            'text',
            { x: 10, y: 19, class: 'title' },
            building?.name ?? `${recipe.building || '?'} (missing)`,
          ),
          s('text', { x: 10, y: 36, class: 'sub' }, short, s('title', null, tags)),
        );
        const steps = store.analysis.recipeSteps.get(n.id);
        if (steps !== undefined) {
          g.append(
            s(
              'text',
              { x: n.w - 9, y: 19, class: 'steps', 'text-anchor': 'end' },
              `${steps}`,
              s('title', null, 'Chain steps: buildings in a row from extraction'),
            ),
          );
        }
      }
      const handle = s(
        'circle',
        { cx: n.w, cy: n.h / 2, r: 5, class: 'handle' },
        s('title', null, 'Drag onto a node to connect'),
      );
      g.append(handle);
      g.addEventListener('click', (ev) => {
        ev.stopPropagation();
        store.select({ kind: n.kind, id: n.id });
      });
      handle.addEventListener('pointerdown', (ev) => this.startConnect(ev, n));
      nodeLayer.append(g);
    }
    this.applyView();
    if (!this.fitted || (relayout && store.focus)) {
      this.fitted = true;
      requestAnimationFrame(() => this.fit());
    }
  }

  private edge(e: LayoutEdge, from: LayoutNode, to: LayoutNode, extra: string): SVGElement {
    const x1 = from.x + from.w;
    const y1 = from.y + from.h / 2;
    const x2 = to.x;
    const y2 = to.y + to.h / 2;
    let d: string;
    if (e.back) {
      const drop = Math.max(from.y + from.h, to.y + to.h) + 40;
      d = `M${x1},${y1} C${x1 + 60},${y1} ${x1 + 60},${drop} ${(x1 + x2) / 2},${drop} S${x2 - 60},${y2} ${x2},${y2}`;
    } else {
      const dx = Math.max(30, (x2 - x1) / 2);
      d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
    }
    const g = s('g', { class: `edge ${e.kind}${e.back ? ' back' : ''}${extra}` });
    g.append(s('path', { d, 'marker-end': 'url(#arrow)' }));
    if (e.amount !== 1) {
      const lx = e.kind === 'output' || e.kind === 'byproduct' ? x1 + 10 : x2 - 22;
      const ly = e.kind === 'output' || e.kind === 'byproduct' ? y1 - 5 : y2 - 5;
      g.append(s('text', { x: lx, y: ly, class: 'amount' }, `×${e.amount}`));
    }
    return g;
  }

  private startConnect(ev: PointerEvent, from: LayoutNode): void {
    ev.stopPropagation();
    ev.preventDefault();
    const start = { x: from.x + from.w, y: from.y + from.h / 2 };
    this.dragLine = s('path', { class: 'connect-line' });
    this.root.append(this.dragLine);
    const move = (e: PointerEvent) => {
      const p = this.toGraph(e.clientX, e.clientY);
      this.dragLine?.setAttribute('d', `M${start.x},${start.y} L${p.x},${p.y}`);
    };
    const up = (e: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      this.dragLine?.remove();
      this.dragLine = null;
      const p = this.toGraph(e.clientX, e.clientY);
      const target = [...(this.layout?.nodes.values() ?? [])].find(
        (n) => p.x >= n.x && p.x <= n.x + n.w && p.y >= n.y && p.y <= n.y + n.h,
      );
      if (!target || target.kind === from.kind) return;
      const recipeId = from.kind === 'recipe' ? from.id : target.id;
      const good = from.kind === 'good' ? from.id : target.id;
      this.store.edit(
        (own) => {
          const recipe = own.recipes.find((r) => r.id === recipeId)!;
          if (from.kind === 'good') addInput(recipe, good);
          else addOutput(recipe, good);
        },
        { kind: 'recipe', id: recipeId },
      );
      this.store.select({ kind: 'recipe', id: recipeId });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
}
