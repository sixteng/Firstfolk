/** The performance overlay (F3) with made-up timings, for the UI gallery. */
import type { FrameStats } from '@game/renderer';
import type { WorkerTiming } from '../sim/protocol';
import { stories, type Story } from '../uidebug/stories';
import { createPerfOverlay } from './perfOverlay';

const MODULES = ['world', 'time', 'resources', 'population', 'production', 'logistics', 'trade'];

/** One second of frames and snapshots, fed through a fake clock. */
function overlay(
  name: string,
  notes: string,
  o: { frameMs: number; tickMs: number; worker: boolean },
): Story {
  return {
    name,
    notes,
    width: 420,
    height: 560,
    render({ root }) {
      let t = 0;
      const p = createPerfOverlay(() => t);
      p.element.style.position = 'absolute';
      root.append(p.element);
      p.setVisible(true);
      const stats: FrameStats = {
        cpu: {
          terrain: 0.3,
          buildings: 0.1,
          settlers: 0.9,
          effects: 0.4,
          overlays: 0.05,
          submit: o.frameMs / 3,
        },
        drawCalls: 290,
        triangles: 3_040_000,
        counts: { buildings: 90, walkers: 140, chunks: 12 },
      };
      for (; t < 900; t += o.frameMs) {
        p.frame(o.frameMs, o.frameMs / 2, stats);
        if (o.worker && Math.round(t) % 100 < o.frameMs) {
          const timing: WorkerTiming = {
            ticks: 1,
            stepMs: o.tickMs,
            modules: MODULES.map((id) => ({ id, ms: id === 'logistics' ? o.tickMs * 0.8 : o.tickMs / 30 })),
            snapshotMs: 0.1,
            hashMs: 0.2,
            sentAt: 0,
          };
          p.snapshot(0.4, timing, 1.5);
        }
      }
      p.counts({ buildings: 230, houses: 61, depots: 41, porters: 3, piles: 18 });
      p.refresh();
    },
  };
}

export default stories(
  'Performance overlay',
  ['ui/perfOverlay.ts'],
  [
    overlay('Smooth', 'A medium town at 60 frames a second.', { frameMs: 16.7, tickMs: 0.7, worker: true }),
    overlay('Slow', 'Frames over 33 ms and ticks over 50 ms show in red.', {
      frameMs: 45,
      tickMs: 62,
      worker: true,
    }),
    overlay('Waiting for the worker', 'Just switched on: no timed snapshot has arrived yet.', {
      frameMs: 16.7,
      tickMs: 0,
      worker: false,
    }),
  ],
);
