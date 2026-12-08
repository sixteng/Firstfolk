import { createThreeRenderer, type Renderer } from '@game/renderer';
import { TICKS_PER_SECOND } from '@game/sim';
import type { TimeSnapshot } from '@game/time';
import type { WorldSnapshot } from '@game/world';
import type { FromWorker, ToWorker } from './sim/protocol';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const hud = document.querySelector<HTMLElement>('#hud')!;

function seedFromUrl(): number {
  const param = new URLSearchParams(location.search).get('seed');
  const parsed = param === null ? NaN : Number(param);
  return Number.isInteger(parsed) ? parsed >>> 0 : Math.floor(Math.random() * 0x100000000);
}

function setupInput(target: HTMLCanvasElement, renderer: Renderer): void {
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  target.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    target.setPointerCapture(e.pointerId);
    target.classList.add('dragging');
  });
  target.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    renderer.panBy(e.clientX - lastX, e.clientY - lastY);
    lastX = e.clientX;
    lastY = e.clientY;
  });
  const stop = () => {
    dragging = false;
    target.classList.remove('dragging');
  };
  target.addEventListener('pointerup', stop);
  target.addEventListener('pointercancel', stop);
  target.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      renderer.zoomBy(Math.exp(-e.deltaY * 0.0015));
    },
    { passive: false },
  );
}

async function main(): Promise<void> {
  const seed = seedFromUrl();
  const renderer = await createThreeRenderer(canvas);

  const resize = () => renderer.resize(canvas.clientWidth, canvas.clientHeight);
  new ResizeObserver(resize).observe(canvas);
  resize();
  setupInput(canvas, renderer);

  let lastSnapshotAt = performance.now();
  let lastHash = '–';
  let date = '';
  let tick = 0;
  const showHud = () => {
    hud.textContent = `seed ${seed}   ${renderer.backend}\ntick ${tick}   ${date}\nstate hash ${lastHash}`;
  };

  const worker = new Worker(new URL('./sim/worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<FromWorker>) => {
    const message = event.data;
    if (message.type === 'error') {
      console.error('[sim]', message.message);
      return;
    }
    const { snapshot } = message;
    tick = snapshot.tick;
    renderer.update({ tick, world: snapshot.modules['world'] as WorldSnapshot | undefined });
    lastSnapshotAt = performance.now();
    const time = snapshot.modules['time'] as TimeSnapshot | undefined;
    if (time) {
      const d = time.date;
      date = `year ${d.year + 1}, ${d.seasonName} day ${d.day + 1}`;
    }
    if (message.hash !== undefined) lastHash = message.hash.toString(16).padStart(8, '0');
    showHud();
  };
  worker.onerror = (event) => {
    hud.textContent = `Simulation worker failed: ${event.message}`;
  };
  worker.postMessage({ type: 'start', seed } satisfies ToWorker);

  const frame = (now: number) => {
    const alpha = Math.min(1, (now - lastSnapshotAt) / (1000 / TICKS_PER_SECOND));
    renderer.render(alpha);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

main().catch((error: unknown) => {
  console.error(error);
  hud.textContent = `Could not start: ${error instanceof Error ? error.message : String(error)}`;
});
