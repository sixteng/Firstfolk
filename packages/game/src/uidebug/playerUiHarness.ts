/**
 * Runs the real player UI (ui/playerUi.ts) in a gallery frame, without the
 * renderer or the simulation worker: snapshots come from a played world (a
 * copy a story may change), queries are answered by that world's console,
 * and commands are logged instead of sent, so the world stays as it is.
 * Stories reach states the way a player would: clicking tiles, buttons, tabs.
 */
import type { LogisticsSnapshot } from '@game/logistics';
import type { OutcomeSnapshot } from '@game/outcome';
import type { PopulationSnapshot } from '@game/population';
import type { ProductionSnapshot } from '@game/production';
import type { Highlight, Renderer } from '@game/renderer';
import type { RaidersSnapshot } from '@game/raiders';
import type { RivalsSnapshot } from '@game/rivals';
import type { RoadsSnapshot } from '@game/roads';
import type { Snapshot } from '@game/sim';
import type { TimeSnapshot } from '@game/time';
import type { TradeSnapshot } from '@game/trade';
import type { UnlocksSnapshot } from '@game/unlocks';
import type { BuildRejection } from '@game/world';
import { fail, ok, type ConsoleResult } from '../console/format';
import { DEFAULT_PREFS, isKey, KEY_ACTIONS, keyName } from '../shell/prefs';
import { preloadIcons } from '../ui/icons';
import { MapIndex, type Thing } from '../ui/placement';
import { createPlayerUi, type PlayerUi } from '../ui/playerUi';
import type { KnowledgeSnapshot } from '@game/knowledge';
import type { MerchantSnapshot } from '@game/merchant';
import type { MilitarySnapshot } from '@game/military';
import type { SeasonsSnapshot } from '@game/seasons';
import type { TerritorySnapshot } from '@game/territory';
import type { StoryContext } from './stories';
import type { World, WorldName } from './worlds';

/** The snapshot's modules the UI reads, typed, for stories to change. */
export interface UiModules {
  time: TimeSnapshot;
  seasons: SeasonsSnapshot;
  merchant: MerchantSnapshot;
  population: PopulationSnapshot;
  logistics: LogisticsSnapshot;
  trade: TradeSnapshot;
  production: ProductionSnapshot;
  knowledge: KnowledgeSnapshot;
  unlocks: UnlocksSnapshot;
  outcome: OutcomeSnapshot;
  roads: RoadsSnapshot;
  territory: TerritorySnapshot;
  raiders: RaidersSnapshot;
  rivals: RivalsSnapshot;
  military: MilitarySnapshot;
  world: { rejections: BuildRejection[] };
}

export type Answer = unknown | ((args: string[], world: World) => unknown);

export interface UiOptions {
  /** Default `settled`. */
  world?: WorldName;
  /** Change the snapshot (a copy) before the UI sees it. */
  patch?: (m: UiModules) => void;
  /**
   * Answers for queries by name, instead of the world's. A function gets the
   * query's words after its name. `null` answers "failed".
   */
  answers?: Record<string, Answer>;
  /** Zoomed out to the logistics map (its legend shows). */
  mapView?: boolean;
}

export interface UiDriver {
  readonly ui: PlayerUi;
  readonly world: World;
  /** The snapshot the UI last got. Change it and call `push()` to send it again. */
  readonly modules: UiModules;
  push(patch?: (m: UiModules) => void): void;
  /** Selectable things of a kind, as the UI's own map index sees them. */
  things<K extends Thing['kind']>(kind: K): Extract<Thing, { kind: K }>[];
  /** Click a tile on the "map" (left button unless told otherwise). */
  clickTile(col: number, row: number, opts?: { button?: number; shift?: boolean }): void;
  /** Move the pointer over a tile. */
  hover(col: number, row: number, x?: number, y?: number): void;
  /** Click a thing on the map, so its panel opens. */
  select(thing: Thing): void;
  /** Click a button in the UI by its text (exact, then prefix) or by a CSS selector. */
  click(textOrSelector: string): void;
  /** Press a key the way the game hears it; Escape goes through `cancel()` as the game does. */
  key(code: string): void;
  /** Wait until queries are answered and panels redrawn. */
  settle(): Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A stand-in renderer: the gallery draws no map, it only answers what tile the pointer is on. */
function stubRenderer(pointer: { tile: { col: number; row: number } | null }, mapView = false): Renderer {
  const overlays: Record<string, boolean> = { minerals: true };
  const zoomRange = { min: 0.05, max: 4, detail: 1, map: 0.3 };
  let zoom = mapView ? 0.2 : 1;
  const stub: Partial<Renderer> = {
    backend: 'gallery',
    zoomRange,
    camera: () => ({ col: 0, row: 0, zoom }),
    viewSize: () => ({ width: 0, depth: 0 }),
    // No map drawn, so no minimap: it has stories of its own.
    mapImage: () => null,
    setZoom: (z: number) => {
      zoom = z;
    },
    overlays: () => ({ ...overlays }),
    setOverlay: (name: string, on: boolean) => {
      overlays[name] = on;
    },
    pickTile: () => pointer.tile,
    tileToScreen: () => null,
    setHighlights: (list: readonly Highlight[]) => {
      document.body.dataset['highlights'] = String(list.length);
      // Tiles per style (and network), for agents checking what the map would show.
      const styles = new Map<string, number>();
      for (const h of list) {
        const k = h.network === undefined ? h.style : `${h.style}:${h.network}`;
        styles.set(k, (styles.get(k) ?? 0) + 1);
      }
      document.body.dataset['highlightStyles'] = [...styles].map(([k, n]) => `${k}=${n}`).join(' ');
    },
  };
  return new Proxy(stub as Renderer, {
    get(target, prop, receiver) {
      if (prop in target) return Reflect.get(target, prop, receiver);
      // Nothing else of the renderer is used by the UI; anything that is gets a harmless no-op.
      return () => undefined;
    },
  });
}

export async function mountPlayerUi(ctx: StoryContext, options: UiOptions = {}): Promise<UiDriver> {
  const world = await ctx.world(options.world ?? 'settled');
  const canvas = document.createElement('canvas');
  canvas.id = 'view';
  canvas.className = 'gallery-map';
  ctx.root.append(canvas);
  const pointer: { tile: { col: number; row: number } | null } = { tile: null };

  const answers = options.answers ?? {};
  const sim = async (input: string): Promise<ConsoleResult> => {
    const line = input.trim();
    const [name = '', ...args] = line.split(/\s+/);
    if (name in answers) {
      const a = answers[name];
      const value = typeof a === 'function' ? (a as (args: string[], w: World) => unknown)(args, world) : a;
      return value === null ? fail(new Error('no answer (story)')) : ok('', value);
    }
    if (world.isQuery(line)) return world.exec(line);
    ctx.action(line);
    return ok(`${name} (not sent: gallery)`);
  };

  // As the game does at page load: cards show their pictures from the first frame.
  await preloadIcons();
  const ui = createPlayerUi({
    renderer: stubRenderer(pointer, options.mapView ?? false),
    canvas,
    root: ctx.root,
    sim,
    isKey: (action, e) => isKey(DEFAULT_PREFS, action, e),
    keyName: (action) => keyName(DEFAULT_PREFS.controls.keys[action]),
    keyList: () =>
      KEY_ACTIONS.map((a) => ({ label: a.label, key: keyName(DEFAULT_PREFS.controls.keys[a.id]) })),
  });

  let modules = world.snapshot().modules as unknown as UiModules;
  let tick = 0;
  const push = (patch?: (m: UiModules) => void) => {
    patch?.(modules);
    const snapshot: Snapshot = { tick: ++tick, modules: modules as unknown as Record<string, unknown> };
    ui.update(snapshot);
  };
  options.patch?.(modules);
  push();

  const pointerEvent = (type: string, button: number, shift: boolean, x: number, y: number) =>
    canvas.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button, shiftKey: shift, clientX: x, clientY: y }),
    );

  const driver: UiDriver = {
    ui,
    world,
    get modules() {
      return modules;
    },
    push(patch) {
      // A fresh object, as the worker would send.
      modules = { ...modules };
      push(patch);
    },
    things<K extends Thing['kind']>(kind: K) {
      return new MapIndex(modules).things
        .filter((t): t is Extract<Thing, { kind: K }> => t.kind === kind)
        .sort((a, b) => a.id - b.id);
    },
    clickTile(col, row, opts = {}) {
      pointer.tile = { col, row };
      const x = canvas.clientWidth / 2;
      const y = canvas.clientHeight / 2;
      pointerEvent('pointerdown', opts.button ?? 0, opts.shift ?? false, x, y);
      pointerEvent('pointerup', opts.button ?? 0, opts.shift ?? false, x, y);
    },
    hover(col, row, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
      pointer.tile = { col, row };
      pointerEvent('pointermove', 0, false, x, y);
    },
    select(thing) {
      driver.clickTile(thing.col, thing.row);
    },
    click(what) {
      const root = ctx.root;
      const buttons = [...root.querySelectorAll<HTMLElement>('button, [role="tab"]')].filter(
        (b) => !b.closest('[hidden]'),
      );
      const text = (b: HTMLElement) => (b.textContent ?? '').trim();
      const target =
        buttons.find((b) => text(b) === what) ??
        buttons.find((b) => text(b).startsWith(what)) ??
        (() => {
          try {
            return root.querySelector<HTMLElement>(what);
          } catch {
            return null;
          }
        })();
      if (!target) throw new Error(`No button "${what}" to click`);
      target.click();
    },
    key(code) {
      if (code === 'Escape') {
        ui.cancel();
        return;
      }
      const key = code.replace(/^Key|^Digit/, '').toLowerCase();
      window.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true }));
    },
    async settle() {
      for (let i = 0; i < 3; i++) {
        await sleep(20);
        await new Promise((r) => requestAnimationFrame(r));
      }
    },
  };
  await driver.settle();
  return driver;
}
