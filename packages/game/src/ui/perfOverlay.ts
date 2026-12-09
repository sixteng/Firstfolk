import type { FrameStats } from '@game/renderer';
import type { WorkerTiming } from '../sim/protocol';
import { el } from './dom';

/**
 * The performance overlay (Settings → Graphics, or F3): frame rate and frame
 * time, where the main thread's time goes (render by part, applying
 * snapshots), the simulation's tick time per module as the worker measures it,
 * how long a snapshot takes to arrive, what the GPU is asked to draw, and how
 * much there is. Numbers are averages over the last second; "max" is the worst
 * frame in it. It reads timings only, never game state.
 */
export interface PerfOverlay {
  readonly element: HTMLElement;
  setVisible(on: boolean): void;
  readonly visible: boolean;
  /** One drawn frame: time since the last one, CPU time in render(), and the renderer's breakdown. */
  frame(frameMs: number, renderMs: number, stats: FrameStats): void;
  /** A snapshot arrived: the main thread's time applying it, the worker's timing, and its delay. */
  snapshot(applyMs: number, worker: WorkerTiming | undefined, latencyMs: number | undefined): void;
  /** Things in the game, from the last snapshot. */
  counts(counts: Record<string, number>): void;
  /** Draw now, without waiting for the next refresh (for stories and tests). */
  refresh(): void;
}

/** How often the numbers change on screen. */
const REFRESH_MS = 500;
/** Averages run over this window. */
const WINDOW_MS = 1000;

const CPU_PARTS = ['terrain', 'buildings', 'settlers', 'effects', 'overlays', 'submit'] as const;

export const PERF_CSS = `
#ui-perf {
  position: fixed; top: 108px; left: 8px; z-index: 30; pointer-events: none;
  font: 11px/1.35 ui-monospace, Consolas, monospace; color: #f3ead2;
  background: rgba(24, 19, 14, 0.82); border: 1px solid rgba(255, 230, 180, 0.25);
  border-radius: 6px; padding: 6px 9px; min-width: 230px; white-space: pre;
}
#ui-perf .h { color: #ffd88a; font-weight: 600; margin-top: 3px; }
#ui-perf .h:first-child { margin-top: 0; }
#ui-perf .r { display: flex; justify-content: space-between; gap: 14px; }
#ui-perf .bad { color: #ff9a7a; }
#ui-perf .dim { color: #b5a98d; }
`;

interface Sample {
  at: number;
  frameMs: number;
  renderMs: number;
  cpu: FrameStats['cpu'];
}

export function createPerfOverlay(clock: () => number = () => performance.now()): PerfOverlay {
  if (!document.getElementById('ui-perf-css')) {
    document.head.append(el('style', { id: 'ui-perf-css' }, PERF_CSS));
  }
  const element = el('div', { id: 'ui-perf', hidden: true, 'aria-label': 'Performance' });
  let visible = false;
  let frames: Sample[] = [];
  let last: FrameStats | null = null;
  let applies: { at: number; ms: number; latency?: number }[] = [];
  let ticks: { at: number; t: WorkerTiming }[] = [];
  let counts: Record<string, number> = {};
  let lastDraw = 0;

  const fmt = (ms: number) => (ms >= 10 ? ms.toFixed(1) : ms.toFixed(2));
  const row = (label: string, value: string, cls = '') =>
    el('div', { class: `r ${cls}` }, el('span', {}, label), el('span', {}, value));
  const avg = <T>(list: T[], f: (x: T) => number) =>
    list.length === 0 ? 0 : list.reduce((a, x) => a + f(x), 0) / list.length;

  const trim = (now: number) => {
    frames = frames.filter((s) => now - s.at <= WINDOW_MS);
    applies = applies.filter((s) => now - s.at <= WINDOW_MS);
    ticks = ticks.filter((s) => now - s.at <= WINDOW_MS);
  };

  function draw(): void {
    const now = clock();
    lastDraw = now;
    trim(now);
    const parts: Node[] = [];
    const frameMs = avg(frames, (s) => s.frameMs);
    const worst = frames.reduce((a, s) => Math.max(a, s.frameMs), 0);
    const fps = frameMs > 0 ? 1000 / frameMs : 0;
    parts.push(
      el('div', { class: 'h' }, 'Frame'),
      row('FPS', fps.toFixed(0), fps > 0 && fps < 30 ? 'bad' : ''),
      row('frame time', `${fmt(frameMs)} ms  max ${fmt(worst)}`, worst > 50 ? 'bad' : ''),
      row('render (CPU)', `${fmt(avg(frames, (s) => s.renderMs))} ms`),
      ...CPU_PARTS.map((p) => row(`  ${p}`, `${fmt(avg(frames, (s) => s.cpu[p]))} ms`, 'dim')),
      row('snapshot apply', `${fmt(avg(applies, (s) => s.ms))} ms`),
    );
    if (last) {
      parts.push(
        row('draw calls', String(last.drawCalls)),
        row(
          'triangles',
          last.triangles >= 1e6
            ? `${(last.triangles / 1e6).toFixed(2)} M`
            : `${Math.round(last.triangles / 1000)} k`,
        ),
        row(
          'drawn',
          `${last.counts.buildings} buildings, ${last.counts.walkers} walkers, ${last.counts.chunks} chunks`,
          'dim',
        ),
      );
    }
    // The worker: per tick, averaged over the ticks of the last second.
    const n = ticks.reduce((a, s) => a + s.t.ticks, 0);
    const latencies = applies.filter((a) => a.latency !== undefined);
    parts.push(el('div', { class: 'h' }, 'Simulation (worker)'));
    if (ticks.length === 0) parts.push(row('timing', 'waiting…', 'dim'));
    else {
      const perTick = (f: (t: WorkerTiming) => number) =>
        n > 0 ? ticks.reduce((a, s) => a + f(s.t), 0) / n : 0;
      const step = perTick((t) => t.stepMs);
      parts.push(
        row('ticks / s', String(n)),
        row('tick', `${fmt(step)} ms`, step > 50 ? 'bad' : ''),
        ...ticks
          .at(-1)!
          .t.modules.map((m, i) =>
            row(`  ${m.id}`, `${fmt(perTick((t) => t.modules[i]?.ms ?? 0))} ms`, 'dim'),
          ),
        row('snapshot', `${fmt(avg(ticks, (s) => s.t.snapshotMs))} ms`),
        row('hash', `${fmt(avg(ticks, (s) => s.t.hashMs))} ms`),
      );
    }
    if (latencies.length > 0)
      parts.push(row('message delay', `${fmt(avg(latencies, (s) => s.latency!))} ms`));
    const names = Object.keys(counts);
    if (names.length > 0) {
      parts.push(el('div', { class: 'h' }, 'Counts'), ...names.map((k) => row(k, String(counts[k]))));
    }
    element.replaceChildren(...parts);
  }

  return {
    element,
    get visible() {
      return visible;
    },
    setVisible(on) {
      visible = on;
      element.hidden = !on;
      if (on) draw();
    },
    frame(frameMs, renderMs, stats) {
      if (!visible) return;
      const at = clock();
      frames.push({ at, frameMs, renderMs, cpu: { ...stats.cpu } });
      last = stats;
      if (at - lastDraw >= REFRESH_MS) draw();
    },
    snapshot(applyMs, worker, latencyMs) {
      if (!visible) return;
      const at = clock();
      applies.push({ at, ms: applyMs, ...(latencyMs !== undefined ? { latency: latencyMs } : {}) });
      if (worker) ticks.push({ at, t: worker });
    },
    counts(c) {
      counts = c;
    },
    refresh: draw,
  };
}
