import { createThreeRenderer, type Renderer } from '@game/renderer';
import { TICKS_PER_SECOND } from '@game/sim';
import type { TimeSnapshot } from '@game/time';
import type { WorldSnapshot } from '@game/world';
import { createDevConsole, type GameConsoleApi } from './console/devConsole';
import type { ConsoleResult } from './console/format';
import type { FromWorker, ToWorker } from './sim/protocol';
import { createPlayerUi, type PlayerUi } from './ui/playerUi';

declare global {
  interface Window {
    /** The dev console, for agents and devtools: `await gameConsole.exec('help')`. */
    gameConsole?: GameConsoleApi;
    /** The player UI, for agents: what is selected, hovered or being placed. */
    playerUi?: PlayerUi;
  }
}

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const hud = document.querySelector<HTMLElement>('#hud')!;
/** Map chunks asked for per request. */
const VIEW_BATCH = 4;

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
  const params = new URLSearchParams(location.search);
  const renderer = await createThreeRenderer(canvas, { showDeposits: params.get('deposits') === '1' });

  const resize = () => renderer.resize(canvas.clientWidth, canvas.clientHeight);
  new ResizeObserver(resize).observe(canvas);
  resize();
  setupInput(canvas, renderer);

  let lastSnapshotAt = performance.now();
  let lastHash = '–';
  let date = '';
  let tick = 0;
  let viewRequestPending = false;
  let clock = '';
  let start: { col: number; row: number } | null = null;
  const showHud = () => {
    hud.textContent =
      `seed ${seed}   ${renderer.backend}\ntick ${tick}${clock}   ${date}\nstate hash ${lastHash}` +
      '\n` opens the console';
  };

  // Console requests waiting for the worker's answer, by id.
  const pending = new Map<number, (result: ConsoleResult) => void>();
  let nextConsoleId = 1;
  const simExec = (input: string) =>
    new Promise<ConsoleResult>((resolve) => {
      const id = nextConsoleId++;
      pending.set(id, resolve);
      worker.postMessage({ type: 'console', id, input } satisfies ToWorker);
    });
  let ui: PlayerUi | null = null;

  const worker = new Worker(new URL('./sim/worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<FromWorker>) => {
    const message = event.data;
    if (message.type === 'error') {
      console.error('[sim]', message.message);
      return;
    }
    if (message.type === 'console') {
      pending.get(message.id)?.(message.result);
      pending.delete(message.id);
      return;
    }
    if (message.type === 'chunks') {
      renderer.loadChunks(message.chunks);
      viewRequestPending = false;
      return;
    }
    const { snapshot } = message;
    tick = snapshot.tick;
    const world = snapshot.modules['world'] as WorldSnapshot | undefined;
    if (world?.starts) start = world.starts[0] ?? null;
    renderer.update({ tick, world });
    ui?.update(snapshot);
    clock = message.clock.paused
      ? '   paused'
      : message.clock.speed === 1
        ? ''
        : `   speed ${message.clock.speed}`;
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
  worker.postMessage({ type: 'start', seed, paused: params.get('paused') === '1' } satisfies ToWorker);

  window.gameConsole = createDevConsole(
    {
      renderer,
      sim: simExec,
      loading: () => viewRequestPending || renderer.wantedChunks(1).length > 0,
      setHud: (visible) => {
        hud.hidden = !visible;
      },
      start: () => start,
    },
    document.body,
  );
  if (params.get('console') === '1') window.gameConsole.open();
  ui = createPlayerUi({ renderer, canvas, root: document.body, sim: simExec });
  window.playerUi = ui;

  // Ask the worker for map chunks the camera needs, one batch at a time.

  const requestChunks = () => {
    if (viewRequestPending) return;
    const chunks = renderer.wantedChunks(VIEW_BATCH);
    if (chunks.length === 0) return;
    viewRequestPending = true;
    worker.postMessage({ type: 'view', chunks } satisfies ToWorker);
  };

  const frame = (now: number) => {
    requestChunks();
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
