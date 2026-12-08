/**
 * Layered layout of the production graph: goods and recipes alternate in
 * columns from extraction on the left to finished goods on the right.
 */
import type { ProductionData } from './model';
import { recipeGoods } from './model';

export type NodeKind = 'good' | 'recipe';

export interface LayoutNode {
  key: string;
  kind: NodeKind;
  id: string;
  col: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type EdgeKind = 'input' | 'alternative' | 'output' | 'byproduct';

export interface LayoutEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  amount: number;
  /** Goes against the flow because it closes a loop. */
  back: boolean;
}

export interface Layout {
  nodes: Map<string, LayoutNode>;
  edges: LayoutEdge[];
  width: number;
  height: number;
}

export const nodeKey = (kind: NodeKind, id: string) => `${kind}:${id}`;

const SIZE: Record<NodeKind, { w: number; h: number }> = {
  good: { w: 128, h: 30 },
  recipe: { w: 176, h: 48 },
};
const COL_GAP = 64;
const ROW_GAP = 18;

export function layoutGraph(data: ProductionData, groupOrder: (good: string) => string = () => ''): Layout {
  const nodes = new Map<string, LayoutNode>();
  const add = (kind: NodeKind, id: string) => {
    const key = nodeKey(kind, id);
    if (!nodes.has(key)) nodes.set(key, { key, kind, id, col: 0, x: 0, y: 0, ...SIZE[kind] });
  };
  for (const g of data.goods) add('good', g.id);
  for (const r of data.recipes) add('recipe', r.id);

  const edges: LayoutEdge[] = [];
  for (const r of data.recipes) {
    const rk = nodeKey('recipe', r.id);
    for (const slot of r.inputs) {
      slot.forEach((a, i) => {
        add('good', a.good);
        edges.push({
          from: nodeKey('good', a.good),
          to: rk,
          kind: i === 0 ? 'input' : 'alternative',
          amount: a.amount,
          back: false,
        });
      });
    }
    for (const a of r.outputs) {
      add('good', a.good);
      edges.push({ from: rk, to: nodeKey('good', a.good), kind: 'output', amount: a.amount, back: false });
    }
    for (const a of r.byproducts) {
      add('good', a.good);
      edges.push({ from: rk, to: nodeKey('good', a.good), kind: 'byproduct', amount: a.amount, back: false });
    }
  }

  const outgoing = new Map<string, LayoutEdge[]>();
  const incoming = new Map<string, LayoutEdge[]>();
  for (const e of edges) {
    (outgoing.get(e.from) ?? outgoing.set(e.from, []).get(e.from)!).push(e);
    (incoming.get(e.to) ?? incoming.set(e.to, []).get(e.to)!).push(e);
  }

  // Break loops: a DFS marks edges that point back into the current path.
  const keys = [...nodes.keys()].sort();
  const state = new Map<string, 1 | 2>();
  const visit = (k: string) => {
    state.set(k, 1);
    for (const e of outgoing.get(k) ?? []) {
      const s = state.get(e.to);
      if (s === 1) e.back = true;
      else if (s === undefined) visit(e.to);
    }
    state.set(k, 2);
  };
  for (const k of keys) if (!(incoming.get(k) ?? []).length && !state.has(k)) visit(k);
  for (const k of keys) if (!state.has(k)) visit(k);

  // Longest path from the sources gives each node its column.
  const col = new Map<string, number>();
  const colOf = (k: string): number => {
    const known = col.get(k);
    if (known !== undefined) return known;
    col.set(k, 0);
    let c = 0;
    for (const e of incoming.get(k) ?? []) if (!e.back) c = Math.max(c, colOf(e.from) + 1);
    col.set(k, c);
    return c;
  };
  for (const k of keys) nodes.get(k)!.col = colOf(k);

  // Order within columns: start by group and id, then a few barycenter sweeps.
  const columns: LayoutNode[][] = [];
  for (const n of nodes.values()) (columns[n.col] ??= []).push(n);
  for (const c of columns) {
    c?.sort((a, b) => {
      const ga = a.kind === 'good' ? groupOrder(a.id) : '';
      const gb = b.kind === 'good' ? groupOrder(b.id) : '';
      return ga < gb ? -1 : ga > gb ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  }
  const pos = new Map<string, number>();
  const index = () => columns.forEach((c) => c?.forEach((n, i) => pos.set(n.key, i)));
  index();
  const sweep = (c: LayoutNode[], neighbours: (k: string) => string[]) => {
    const bary = new Map<string, number>();
    for (const n of c) {
      const ns = neighbours(n.key);
      bary.set(n.key, ns.length ? ns.reduce((s, k) => s + pos.get(k)!, 0) / ns.length : pos.get(n.key)!);
    }
    c.sort((a, b) => bary.get(a.key)! - bary.get(b.key)!);
    c.forEach((n, i) => pos.set(n.key, i));
  };
  const preds = (k: string) => (incoming.get(k) ?? []).filter((e) => !e.back).map((e) => e.from);
  const succs = (k: string) => (outgoing.get(k) ?? []).filter((e) => !e.back).map((e) => e.to);
  for (let iter = 0; iter < 6; iter++) {
    for (let i = 1; i < columns.length; i++) if (columns[i]) sweep(columns[i]!, preds);
    for (let i = columns.length - 2; i >= 0; i--) if (columns[i]) sweep(columns[i]!, succs);
  }

  // Positions: stack each column, then pull nodes toward their neighbours without breaking order.
  let x = 0;
  const colX: number[] = [];
  for (let i = 0; i < columns.length; i++) {
    colX[i] = x;
    const widest = Math.max(0, ...(columns[i] ?? []).map((n) => n.w));
    x += widest + COL_GAP;
  }
  for (const c of columns) {
    let y = 0;
    for (const n of c ?? []) {
      n.x = colX[n.col]! + (Math.max(...c!.map((m) => m.w)) - n.w) / 2;
      n.y = y;
      y += n.h + ROW_GAP;
    }
  }
  const centre = (k: string) => {
    const n = nodes.get(k)!;
    return n.y + n.h / 2;
  };
  const place = (c: LayoutNode[], neighbours: (k: string) => string[]) => {
    for (const n of c) {
      const ns = neighbours(n.key);
      if (ns.length) n.y = ns.reduce((s, k) => s + centre(k), 0) / ns.length - n.h / 2;
    }
    // Resolve overlaps top-down, then shift the column so its mean position is kept.
    const before = c.reduce((s, n) => s + n.y, 0);
    for (let i = 1; i < c.length; i++) {
      const prev = c[i - 1]!;
      c[i]!.y = Math.max(c[i]!.y, prev.y + prev.h + ROW_GAP);
    }
    const shift = (before - c.reduce((s, n) => s + n.y, 0)) / c.length;
    for (const n of c) n.y += shift;
  };
  for (let iter = 0; iter < 4; iter++) {
    for (let i = 1; i < columns.length; i++)
      if (columns[i]) place(columns[i]!, (k) => [...preds(k), ...succs(k)]);
    for (let i = columns.length - 2; i >= 0; i--)
      if (columns[i]) place(columns[i]!, (k) => [...preds(k), ...succs(k)]);
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of nodes.values()) {
    minY = Math.min(minY, n.y);
    maxY = Math.max(maxY, n.y + n.h);
  }
  if (!Number.isFinite(minY)) minY = maxY = 0;
  for (const n of nodes.values()) n.y -= minY;
  return { nodes, edges, width: Math.max(0, x - COL_GAP), height: maxY - minY };
}

/** Everything upstream and downstream of a node, following edges in both directions separately. */
export function chainOf(layout: Layout, key: string): Set<string> {
  const result = new Set<string>([key]);
  const walk = (start: string, forward: boolean) => {
    const queue = [start];
    const seen = new Set([start]);
    while (queue.length) {
      const k = queue.pop()!;
      for (const e of layout.edges) {
        const [a, b] = forward ? [e.from, e.to] : [e.to, e.from];
        if (a === k && !seen.has(b)) {
          seen.add(b);
          result.add(b);
          queue.push(b);
        }
      }
    }
  };
  walk(key, true);
  walk(key, false);
  return result;
}

export { recipeGoods };
