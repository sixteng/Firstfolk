import assets from '@game/mod-base/assets.json';
import type { LogisticsSnapshot } from '@game/logistics';
import type { PopulationSnapshot } from '@game/population';
import type { ProductionSnapshot } from '@game/production';
import {
  CATALOG_PREFIX,
  createThreeRenderer,
  withArtCatalog,
  type ArtCatalog,
  type AssetManifest,
  type FrameSnapshot,
  type Renderer,
} from '@game/renderer';
import { TICKS_PER_SECOND, type Snapshot } from '@game/sim';
import type { TimeSnapshot } from '@game/time';
import type { TradeSnapshot } from '@game/trade';
import type { WorldSnapshot } from '@game/world';
import palette from '../../../art/palette.json';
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

/** Every model file under art/models, by its path there, as a URL the browser can fetch. */
const MODEL_URLS = import.meta.glob('../../../art/models/**/*.glb', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const MODEL_ROOT = '../../../art/models/';
/** The art catalog's models (mods/base/art), and the catalog itself if the art pipeline has written it. */
const CATALOG_URLS = import.meta.glob('../../../mods/base/art/**/*.glb', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const CATALOG_ROOT = '../../../mods/base/art/';
const CATALOG = Object.values(
  import.meta.glob('../../../mods/base/art/assets.json', { import: 'default', eager: true }),
)[0] as ArtCatalog | undefined;

/** The base game's asset manifest with the art palette and the art catalog filled in. */
const MANIFEST = withArtCatalog({ ...assets, palette: palette.colours } as unknown as AssetManifest, CATALOG);

function modelUrl(file: string): string | null {
  if (file.startsWith(CATALOG_PREFIX))
    return CATALOG_URLS[CATALOG_ROOT + file.slice(CATALOG_PREFIX.length)] ?? null;
  return MODEL_URLS[MODEL_ROOT + file] ?? null;
}

/** Status value of a production building that is working (see @game/production). */
const WORKING = 0;

/** Ids for trade houses and caravans among buildings and porters, clear of theirs. */
const TRADE_IDS = 1_000_000;

/** Caravans walk like porters for now: appended to the porter list, their goods by logistics' index. */
function withCaravans(logistics?: LogisticsSnapshot, trade?: TradeSnapshot): Int32Array | undefined {
  if (!logistics || !trade || trade.caravans.length === 0) return logistics?.porters;
  const out = new Int32Array(logistics.porters.length + trade.caravans.length);
  out.set(logistics.porters);
  for (let i = 0; i + 3 < trade.caravans.length; i += 4) {
    const k = logistics.porters.length + i;
    const good = trade.caravans[i + 2]!;
    out[k] = trade.caravans[i]!;
    out[k + 1] = trade.caravans[i + 1]!;
    out[k + 2] = good < 0 ? -1 : logistics.goods.indexOf(trade.goods[good]!);
    out[k + 3] = TRADE_IDS + trade.caravans[i + 3]!;
  }
  return out;
}

/** What the renderer draws, from the modules' snapshots. */
function frameOf(snapshot: Snapshot): FrameSnapshot {
  const m = snapshot.modules;
  const time = m['time'] as TimeSnapshot | undefined;
  const logistics = m['logistics'] as LogisticsSnapshot | undefined;
  const population = m['population'] as PopulationSnapshot | undefined;
  const production = m['production'] as ProductionSnapshot | undefined;
  const trade = m['trade'] as TradeSnapshot | undefined;
  return {
    tick: snapshot.tick,
    world: m['world'] as WorldSnapshot | undefined,
    time: time && {
      tickOfDay: time.date.tickOfDay,
      ticksPerDay: time.ticksPerDay,
      season: time.date.seasonName,
      day: time.date.day,
      daysPerSeason: time.daysPerSeason,
    },
    buildings: [
      ...(production?.buildings.map((b) => ({
        id: b.id,
        type: b.type,
        col: b.col,
        row: b.row,
        level: b.level,
        working: b.status === WORKING && b.workers > 0,
      })) ?? []),
      // Trade houses draw as a building type until they have their own art.
      ...(trade?.houses.map((h) => ({
        id: TRADE_IDS + h.id,
        type: 'trade-house',
        col: h.col,
        row: h.row,
        level: 0,
        working: h.caravans > 0,
      })) ?? []),
    ],
    houses: population?.houses.map((h) => ({
      id: h.id,
      col: h.col,
      row: h.row,
      level: h.level,
      quarters: h.quarters,
      residents: h.residents,
    })),
    depots: logistics?.depots.map((d) => ({
      id: d.id,
      col: d.col,
      row: d.row,
      level: d.level,
      radius: d.radius,
      network: d.network,
    })),
    goods: logistics?.goods,
    porters: withCaravans(logistics, trade),
    piles: logistics?.piles,
  };
}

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
  const renderer = await createThreeRenderer(canvas, {
    showDeposits: params.get('deposits') === '1',
    assets: MANIFEST,
    assetUrl: modelUrl,
  });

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
    renderer.update(frameOf(snapshot));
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
