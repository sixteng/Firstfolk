import type { KnowledgeSnapshot } from '@game/knowledge';
import type { LogisticsSnapshot } from '@game/logistics';
import type { PopulationSnapshot } from '@game/population';
import { Status, type ProductionSnapshot } from '@game/production';
import { createThreeRenderer, type FrameSnapshot, type Renderer } from '@game/renderer';
import { TICKS_PER_SECOND, type Snapshot } from '@game/sim';
import type { SeasonsSnapshot } from '@game/seasons';
import type { TimeSnapshot } from '@game/time';
import type { CharterSnapshot } from '@game/charter';
import type { MerchantSnapshot } from '@game/merchant';
import type { RaidersSnapshot } from '@game/raiders';
import type { RivalsSnapshot } from '@game/rivals';
import type { MilitarySnapshot } from '@game/military';
import type { TerritorySnapshot } from '@game/territory';
import type { TradeSnapshot } from '@game/trade';
import type { WorldSnapshot } from '@game/world';
import { MANIFEST, modelUrl } from './art';
import { createDevConsole, type GameConsoleApi } from './console/devConsole';
import type { ConsoleResult } from './console/format';
import type { FromWorker, ToWorker } from './sim/protocol';
import { encodeMapCode, NORMAL_MAP, parseMapCode } from './sim/mapSettings';
import { optionalGameMods } from './sim/gameMods';
import type { GameSetup, SaveGame } from './sim/saveGame';
import { isKey, KEY_ACTIONS, keyName, loadPrefs, pixelRatioFor, savePrefs, type Prefs } from './shell/prefs';
import { setupKeyPan } from './shell/keyPan';
import { getSave, type SaveRecord } from './shell/saveStore';
import { createShell, type Launch, type Shell } from './shell/shell';
import { createGameSound, type GameSound } from './sound/gameSound';
import './ui/theme.css';
import { preloadIcons } from './ui/icons';
import { kindOf } from './ui/kinds';
import { createPerfOverlay } from './ui/perfOverlay';
import { createPlayerUi, type PlayerUi } from './ui/playerUi';

declare global {
  interface Window {
    /** The dev console, for agents and devtools: `await gameConsole.exec('help')`. */
    gameConsole?: GameConsoleApi;
    /** The player UI, for agents: what is selected, hovered or being placed. */
    playerUi?: PlayerUi;
    /** The game shell, for agents: start a game, open the menu. */
    gameShell?: Shell & { launch(launch: Launch): void };
  }
}

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const hud = document.querySelector<HTMLElement>('#hud')!;
// Fetch and decode the UI's pictures during the start screen, so the build
// menu shows them at once instead of blank cards.
void preloadIcons();
/** Map chunks asked for per request. */
const VIEW_BATCH = 4;

/** Ids for trade houses and caravans among buildings and porters, clear of theirs. */
const TRADE_IDS = 1_000_000;
/** Frame ids for other modules' construction sites, by site id. */
const SITE_IDS = 2_000_000;
/** Frame id for the Charter (one per player). */
const CHARTER_ID = 3_000_000;
/** Guard towers likewise. */
const TOWER_IDS = 4_000_000;
/** Founding parties, on the road and at work, by trade house. */
const PARTY_IDS = 5_000_000;
/** Barracks and watchtowers, and soldiers outside them. */
const POST_IDS = 6_000_000;
const SOLDIER_IDS = 7_000_000;

/** The travelling merchant with their donkey. */
const MERCHANT_ID = 9_000_000;

/** Soldiers outside, for the renderer. Those in a building are part of its look. */
function soldiersOf(military?: MilitarySnapshot): Int32Array | undefined {
  const out = (military?.men ?? []).filter((x) => x.duty !== undefined);
  if (out.length === 0) return undefined;
  return Int32Array.from(
    out.flatMap((x) => [x.col, x.row, 2 * x.hits + (x.fighting ? 1 : 0), SOLDIER_IDS + x.id]),
  );
}

/** The neighbours' buildings, and the people seen walking between them. */
const RIVAL_IDS = 10_000_000;
const RIVAL_WALKER_IDS = 11_000_000;
const MESSENGER = 999;

const RIVAL_SOLDIER_IDS = 12_000_000;
const RIVAL_GARRISON_IDS = 13_000_000;

/** The neighbours' soldiers on the road, and those who fight before a building of theirs. */
function rivalSoldiersOf(rivals?: RivalsSnapshot): FrameSnapshot['otherSoldiers'] {
  const { armies = [], buildings = [], owner = 0 } = rivals?.town ?? {};
  const men = [
    ...armies.flatMap((a) =>
      a.hits.map((h, i) => [a.col, a.row, 2 * h + (a.fighting ? 1 : 0), RIVAL_SOLDIER_IDS + a.id * 100 + i]),
    ),
    ...buildings.flatMap(({ fighting, soldiers = [] }, k) =>
      fighting
        ? soldiers.map((h, i) => [fighting.col, fighting.row, 2 * h + 1, RIVAL_GARRISON_IDS + k * 100 + i])
        : [],
    ),
  ];
  return men.length > 0 ? { owner, men: Int32Array.from(men.flat()) } : undefined;
}

/** Everyone out carrying: the player's porters, and the neighbours' people, who show no goods. */
function portersOf(logistics?: LogisticsSnapshot, rivals?: RivalsSnapshot): Int32Array | undefined {
  const { walkers = [], messenger } = rivals?.town ?? {};
  const out = messenger ? [...walkers, { id: MESSENGER, ...messenger }] : walkers;
  if (!logistics || out.length === 0) return logistics?.porters;
  return Int32Array.from([
    ...logistics.porters,
    ...out.flatMap((w) => [w.col, w.row, -1, RIVAL_WALKER_IDS + w.id]),
  ]);
}

/** The raiders' camp and its band. */
const CAMP_ID = 8_000_000;
const RAIDER_IDS = 8_000_001;

const GUARD_IDS = 8_001_000;

/** Those who defend the camp while nobody gathers there, once soldiers fight them. */
const campFighters = (raiders?: RaidersSnapshot) =>
  raiders?.camp?.fighting && raiders.band?.state !== 'gathering' ? raiders.camp : undefined;

/** Per raider of `raidersOf`: twice their wounds, plus 1 while fighting. */
function raidersStateOf(raiders?: RaidersSnapshot): Int32Array {
  const band = raiders?.band;
  return Int32Array.from([
    ...(band?.hits ?? []).map((h) => 2 * h + (band!.fighting ? 1 : 0)),
    ...(campFighters(raiders)?.hits ?? []).map((h) => 2 * h + 1),
  ]);
}

/** Raiders for the renderer, laid out like porters: each shows some of what the band carries. */
function raidersOf(logistics?: LogisticsSnapshot, raiders?: RaidersSnapshot): Int32Array | undefined {
  const band = raiders?.band;
  const guards = campFighters(raiders);
  if (!band && !guards) return undefined;
  const carried = (band?.loot ?? []).map((g) => logistics?.goods.indexOf(g.good) ?? -1);
  return Int32Array.from([
    ...(band?.hits ?? []).flatMap((_, i) => [
      band!.atCol,
      band!.atRow,
      carried[i % carried.length] ?? -1,
      RAIDER_IDS + i,
    ]),
    ...(guards?.hits ?? []).flatMap((_, i) => [guards!.col, guards!.row, -1, GUARD_IDS + i]),
  ]);
}

/** Doorstep piles, and the heap of stolen goods at the raiders' camp. */
function pilesOf(logistics?: LogisticsSnapshot, raiders?: RaidersSnapshot): Int32Array | undefined {
  const camp = raiders?.camp;
  if (!logistics || !camp || camp.goods.length === 0) return logistics?.piles;
  const heap = camp.goods.flatMap((g) => [camp.col, camp.row, logistics.goods.indexOf(g.good), g.amount]);
  return Int32Array.from([...logistics.piles, ...heap]);
}

/** The goods the frame's lists count by: logistics', and what the merchant brings that the town never had. */
function goodsOf(logistics?: LogisticsSnapshot, merchant?: MerchantSnapshot): string[] | undefined {
  const load = merchant?.visit?.load;
  return logistics && load && !logistics.goods.includes(load) ? [...logistics.goods, load] : logistics?.goods;
}

/** Caravans for the renderer, laid out like porters, their goods by logistics' index. */
function caravansOf(
  logistics?: LogisticsSnapshot,
  trade?: TradeSnapshot,
  merchant?: MerchantSnapshot,
): Int32Array | undefined {
  const visit = merchant?.visit;
  const own = tradeCaravansOf(logistics, trade);
  if (!logistics || !visit) return own;
  const good = visit.load ? goodsOf(logistics, merchant)!.indexOf(visit.load) : -1;
  return Int32Array.from([...(own ?? []), visit.col, visit.row, good, MERCHANT_ID]);
}

/** The town's own caravans and founding parties. */
function tradeCaravansOf(logistics?: LogisticsSnapshot, trade?: TradeSnapshot): Int32Array | undefined {
  // Founding parties walk as caravans, with the planks for their post on top.
  const parties = (trade?.parties ?? []).filter((p) => p.state === 'travelling' || p.state === 'returning');
  if (!logistics || !trade || trade.caravans.length + parties.length === 0) return undefined;
  const out = new Int32Array(trade.caravans.length + 4 * parties.length);
  parties.forEach((p, i) => {
    const good = logistics.goods.indexOf(trade.founding?.goods[0]?.good ?? '');
    out.set([p.atCol, p.atRow, good, PARTY_IDS + p.house], trade.caravans.length + 4 * i);
  });
  for (let i = 0; i + 3 < trade.caravans.length; i += 4) {
    const good = trade.caravans[i + 2]!;
    out[i] = trade.caravans[i]!;
    out[i + 1] = trade.caravans[i + 1]!;
    out[i + 2] = good < 0 ? -1 : logistics.goods.indexOf(trade.goods[good]!);
    out[i + 3] = TRADE_IDS + trade.caravans[i + 3]!;
  }
  return out;
}

/** What the renderer draws, from the modules' snapshots. */
/** How many of each thing the frame holds (its lists), for the performance overlay. */
function countsOf(frame: FrameSnapshot): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [key, value] of Object.entries(frame)) if (Array.isArray(value)) counts[key] = value.length;
  return counts;
}

function frameOf(snapshot: Snapshot, seed: number): FrameSnapshot {
  const m = snapshot.modules;
  const time = m['time'] as TimeSnapshot | undefined;
  const logistics = m['logistics'] as LogisticsSnapshot | undefined;
  const population = m['population'] as PopulationSnapshot | undefined;
  const production = m['production'] as ProductionSnapshot | undefined;
  const trade = m['trade'] as TradeSnapshot | undefined;
  const charter = m['charter'] as CharterSnapshot | undefined;
  const seasons = m['seasons'] as SeasonsSnapshot | undefined;
  const territory = m['territory'] as TerritorySnapshot | undefined;
  const raiders = m['raiders'] as RaidersSnapshot | undefined;
  const merchant = m['merchant'] as MerchantSnapshot | undefined;
  const rivals = m['rivals'] as RivalsSnapshot | undefined;
  const military = m['military'] as MilitarySnapshot | undefined;
  const knowledge = m['knowledge'] as KnowledgeSnapshot | undefined;
  // Where prospectors dig, by their hut's tile.
  const digs = new Map((knowledge?.digs ?? []).map((d) => [`${d.col},${d.row}`, d.at]));
  return {
    tick: snapshot.tick,
    seed,
    world: m['world'] as WorldSnapshot | undefined,
    time: time && {
      tickOfDay: time.date.tickOfDay,
      ticksPerDay: time.ticksPerDay,
      season: time.date.seasonName,
      day: time.date.day,
      daysPerSeason: time.daysPerSeason,
      seasons: time.seasons,
      ...(seasons?.now ? { bad: seasons.now } : {}),
    },
    buildings: [
      ...(production?.buildings.map((b) => ({
        id: b.id,
        type: b.type,
        col: b.col,
        row: b.row,
        level: 0,
        working: b.status === Status.Working && b.workers > 0,
        ...(b.extensions.length > 0 ? { extensions: b.extensions } : {}),
        workers: b.workers,
        ...(b.construction !== undefined ? { construction: b.construction, builders: b.builders ?? 0 } : {}),
        ...(b.status === Status.NoResource ? { noResource: true } : {}),
        ...(digs.has(`${b.col},${b.row}`) && b.status === Status.Working
          ? { workAt: digs.get(`${b.col},${b.row}`)! }
          : {}),
      })) ?? []),
      // Houses, depots and trade houses under construction draw as sites.
      ...(production?.sites.map((c) => ({
        id: SITE_IDS + c.site,
        type: c.kind,
        col: c.col,
        row: c.row,
        level: 0,
        working: false,
        workers: 0,
        construction: c.construction,
        builders: c.builders,
      })) ?? []),
      // A founding party at work on its trading post, far away: a site like any other.
      ...(trade?.parties ?? [])
        .filter((p) => p.state === 'building')
        .map((p) => ({
          id: PARTY_IDS + p.house,
          type: kindOf('trading-post').art,
          col: p.col,
          row: p.row,
          level: 0,
          working: false,
          workers: 0,
          construction: Math.floor(100 - (100 * p.ticksLeft) / Math.max(1, trade?.founding?.buildTicks ?? 1)),
          builders: 2,
        })),
      // Trade houses draw as a building type until they have their own art.
      // One in a trading post founded far away is drawn with its depot.
      ...(trade?.houses
        .filter((h) => !h.post)
        .map((h) => ({
          id: TRADE_IDS + h.id,
          type: 'trade-house',
          col: h.col,
          row: h.row,
          level: 0,
          working: h.caravans > 0,
          // Caravans, not a worker, are what makes it busy.
          workers: 0,
        })) ?? []),
      // Guard towers, once built: until then they are sites above.
      ...(territory?.towers
        .filter((p) => p.built)
        .map((p) => ({
          id: TOWER_IDS + p.id,
          type: 'guard-tower',
          col: p.col,
          row: p.row,
          level: 0,
          working: p.holding,
          workers: 0,
          garrison: { job: 'guard', count: p.guards },
        })) ?? []),
      // The raiders' camp: its fire burns while someone is there.
      ...(raiders?.camp
        ? [
            {
              id: CAMP_ID,
              type: 'raider-camp',
              col: raiders.camp.col,
              row: raiders.camp.row,
              level: 0,
              working: raiders.camp.raiders > 0,
              workers: 0,
            },
          ]
        : []),
      // What soldiers left of the last camp, until the raiders settle again.
      ...(raiders?.burnt
        ? [{ id: CAMP_ID, type: 'raider-camp-burnt', ...raiders.burnt, level: 0, working: false, workers: 0 }]
        : []),
      ...(military?.posts
        .filter((p) => p.built)
        .map((p) => ({
          id: POST_IDS + p.id,
          type: p.type,
          col: p.col,
          row: p.row,
          level: 0,
          working: p.type === 'watchtower' ? p.holding : p.soldiers > 0 || p.recruit?.state === 'training',
          workers: 0,
          garrison: { job: 'soldier', count: p.soldiers, training: p.recruit?.state === 'training' },
        })) ?? []),
      // The neighbours' town. Their homes are lit: somebody lives there.
      ...(rivals?.town?.buildings.map((b) => ({
        id: RIVAL_IDS + b.row * 10_000 + b.col,
        type: b.type,
        col: b.col,
        row: b.row,
        level: 0,
        working: b.working || b.type === 'house' || b.type === 'hq',
        workers: 0,
        owner: rivals.town!.owner,
        ...(b.soldiers && !b.fighting ? { garrison: { job: 'soldier', count: b.soldiers.length } } : {}),
        ...(b.built < 100 ? { construction: b.built } : {}),
      })) ?? []),
      // The Charter: busy while porters bring it goods.
      ...(charter?.built
        ? [
            {
              id: CHARTER_ID,
              type: 'charter',
              col: charter.col,
              row: charter.row,
              level: 0,
              working: charter.feeding && charter.goods.some((g) => g.coming > 0),
              workers: 0,
              // A pennant per filled tier, where the model has room for one.
              tiers: charter.finished.length,
            },
          ]
        : []),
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
      hq: d.hq,
      ...(d.type ? { type: kindOf(d.type).art } : {}),
    })),
    goods: goodsOf(logistics, merchant),
    porters: portersOf(logistics, rivals),
    caravans: caravansOf(logistics, trade, merchant),
    raiders: raidersOf(logistics, raiders),
    raidersState: raidersStateOf(raiders),
    soldiers: soldiersOf(military),
    otherSoldiers: rivalSoldiersOf(rivals),
    piles: pilesOf(logistics, raiders),
    tradeLinks: tradeLinksOf(trade),
    ...(territory ? { borders: territory.borders } : {}),
    minerals: knowledge && { hidden: knowledge.hidden, revealAll: !knowledge.hiddenDeposits },
  };
}

/** Pairs of trade houses that trade, for the logistics map: links, and unlinked houses in different networks. */
function tradeLinksOf(trade?: TradeSnapshot): Int32Array | undefined {
  const houses = trade?.houses ?? [];
  if (houses.length < 2) return undefined;
  const out: number[] = [];
  for (let i = 0; i < houses.length; i++) {
    for (let j = i + 1; j < houses.length; j++) {
      const a = houses[i]!;
      const b = houses[j]!;
      const linked = a.links.includes(b.id);
      const open = a.links.length === 0 && b.links.length === 0 && a.network !== b.network;
      if (linked || open) out.push(a.col, a.row, b.col, b.row, linked ? 1 : 0);
    }
  }
  return out.length > 0 ? Int32Array.from(out) : undefined;
}

/** A game to start after the page reloads (leaving a running game reloads the page). */
type PendingLaunch = { kind: 'new'; setup: GameSetup } | { kind: 'load'; id: string };
const PENDING_KEY = 'firstfolk.launch';

function takePendingLaunch(): PendingLaunch | null {
  const text = sessionStorage.getItem(PENDING_KEY);
  sessionStorage.removeItem(PENDING_KEY);
  try {
    return text ? (JSON.parse(text) as PendingLaunch) : null;
  } catch {
    return null;
  }
}

/**
 * `?seed=123` or `?code=1K2M4-9XFA3` starts that world straight away, skipping
 * the start screen. `&mods=<id>,<id>` ticks optional mods.
 */
function launchFromUrl(params: URLSearchParams): Launch | null {
  const known = optionalGameMods().map((m) => m.id);
  const ids = (params.get('mods') ?? '').split(',').filter((id) => known.includes(id));
  const extra = ids.length > 0 ? { optionalMods: ids } : {};
  const code = params.get('code');
  const parsed = code !== null ? parseMapCode(code) : null;
  if (parsed) return { kind: 'new', setup: { ...parsed, ...extra } };
  const seed = params.get('seed');
  const n = seed === null ? NaN : Number(seed);
  if (Number.isInteger(n)) return { kind: 'new', setup: { seed: n >>> 0, map: { ...NORMAL_MAP }, ...extra } };
  return null;
}

function setupInput(target: HTMLCanvasElement, renderer: Renderer, prefs: Prefs): void {
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  target.addEventListener('pointerdown', (e) => {
    // Shift and drag draws a box around soldiers instead.
    if (e.shiftKey && e.button === 0) return;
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
      const { zoomSpeed, invertZoom } = prefs.controls;
      renderer.zoomBy(Math.exp(-e.deltaY * 0.0015 * (zoomSpeed / 100) * (invertZoom ? -1 : 1)));
    },
    { passive: false },
  );
}

/** A small JPEG of the view for the load screen. */
async function thumbnail(renderer: Renderer): Promise<string | undefined> {
  try {
    const image = new Image();
    image.src = renderer.capture();
    await image.decode();
    const c = document.createElement('canvas');
    c.width = 192;
    c.height = 120;
    const g = c.getContext('2d');
    if (!g) return undefined;
    // Cover: crop the middle of the view to the thumbnail's shape.
    const scale = Math.max(c.width / image.width, c.height / image.height);
    const w = c.width / scale;
    const h = c.height / scale;
    g.drawImage(image, (image.width - w) / 2, (image.height - h) / 2, w, h, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  } catch {
    return undefined;
  }
}

function boot(): void {
  const params = new URLSearchParams(location.search);
  const prefs = loadPrefs();
  hud.hidden = true;
  const sound = createGameSound(prefs, document.body);
  let game: RunningGame | null = null;

  const launchGame = (launch: Launch): void => {
    if (!game) {
      game = startGame(launch, shell, prefs, params, sound);
      return;
    }
    // A running game owns the worker, renderer and UI: start the next one in a fresh page.
    const pending: PendingLaunch = launch.kind === 'new' ? launch : { kind: 'load', id: launch.record.id };
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    location.reload();
  };

  const shell = createShell(
    document.body,
    {
      launch: (launch) => launchGame(launch),
      quitToMenu() {
        location.href = location.pathname;
      },
      save: () => {
        if (!game) return Promise.reject(new Error('No game is running'));
        return game.save();
      },
      setMenuOpen: (open) => game?.setMenuOpen(open),
      prefsChanged() {
        sound.prefsChanged();
        game?.prefsChanged();
      },
    },
    prefs,
  );
  window.gameShell = Object.assign(shell, { launch: launchGame });

  const pending = takePendingLaunch();
  if (pending?.kind === 'load') {
    void getSave(pending.id).then((record) => {
      if (record) game = startGame({ kind: 'load', record }, shell, prefs, params, sound);
      else {
        shell.showStart();
        shell.notify('That save is gone', true);
      }
    });
    return;
  }
  const launch = pending ?? launchFromUrl(params);
  if (launch) game = startGame(launch, shell, prefs, params, sound);
  else shell.showStart();
}

interface RunningGame {
  save(): Promise<Omit<SaveRecord, 'id' | 'name' | 'savedAt'>>;
  setMenuOpen(open: boolean): void;
  prefsChanged(): void;
}

function startGame(
  launch: Launch,
  shell: Shell,
  prefs: Prefs,
  params: URLSearchParams,
  sound: GameSound,
): RunningGame {
  const setup: GameSetup = launch.kind === 'new' ? launch.setup : launch.record.game;
  const save: SaveGame | undefined = launch.kind === 'load' ? launch.record.game : undefined;
  const pendingView = launch.kind === 'load' ? launch.record.view : undefined;
  const code = encodeMapCode(setup.seed, setup.map);
  shell.showLoading(save ? 'Loading the save…' : 'Making the world…', 0);

  let renderer: Renderer | null = null;
  let worker: Worker | null = null;
  let lastDate = '';
  /** The real-time clock was paused before the menu opened. */
  let pausedBeforeMenu = false;
  let clockPaused = false;
  const saves = new Map<number, (save: SaveGame) => void>();
  let nextSaveId = 1;
  let simExec: ((input: string) => Promise<ConsoleResult>) | null = null;
  const perf = createPerfOverlay();
  document.body.append(perf.element);
  /** Shows or hides the overlay, and has the worker measure only while it shows. */
  /** The player's picture settings, which change while the game runs. */
  const showEffects = () => {
    renderer?.setOverlay('atmosphere', prefs.graphics.atmosphere);
    renderer?.setOverlay('weather', prefs.graphics.weather);
    renderer?.setOverlay('picture', prefs.graphics.picture);
  };
  const showPerf = () => {
    if (perf.visible === prefs.graphics.showPerf) return;
    perf.setVisible(prefs.graphics.showPerf);
    worker?.postMessage({ type: 'profile', on: prefs.graphics.showPerf } satisfies ToWorker);
  };

  const running: RunningGame = {
    async save() {
      if (!worker || !renderer) throw new Error('The game is still starting');
      const id = nextSaveId++;
      const w = worker;
      const game = await new Promise<SaveGame>((resolve) => {
        saves.set(id, resolve);
        w.postMessage({ type: 'save', id } satisfies ToWorker);
      });
      const view = renderer.camera();
      const thumb = await thumbnail(renderer);
      return { date: lastDate || `tick ${game.tick}`, view, ...(thumb ? { thumbnail: thumb } : {}), game };
    },
    setMenuOpen(open) {
      if (!simExec) return;
      if (open) {
        pausedBeforeMenu = clockPaused;
        void simExec('pause');
      } else if (!pausedBeforeMenu) void simExec('resume');
    },
    prefsChanged() {
      hud.hidden = !prefs.graphics.showDebugInfo;
      showPerf();
      showEffects();
    },
  };

  void (async () => {
    renderer = await createThreeRenderer(canvas, {
      showDeposits: params.get('deposits') === '1',
      assets: MANIFEST,
      assetUrl: modelUrl,
      pixelRatio: pixelRatioFor(prefs),
      antialias: prefs.graphics.antialias,
    });
    const r = renderer;
    showEffects();
    const resize = () => r.resize(canvas.clientWidth, canvas.clientHeight);
    new ResizeObserver(resize).observe(canvas);
    resize();
    setupInput(canvas, r, prefs);
    setupKeyPan(
      prefs,
      (dx, dy) => r.panBy(dx, dy),
      () => shell.menuOpen,
    );

    let lastSnapshotAt = performance.now();
    let lastHash = '–';
    let date = '';
    let tick = 0;
    let viewRequestPending = false;
    let clock = '';
    let start: { col: number; row: number } | null = null;
    let viewToRestore = pendingView;
    const showHud = () => {
      hud.textContent =
        `world ${code}   ${r.backend}\ntick ${tick}${clock}   ${date}\nstate hash ${lastHash}` +
        `\n${keyName(prefs.controls.keys.console)} opens the console`;
    };

    // Console requests waiting for the worker's answer, by id.
    const pending = new Map<number, (result: ConsoleResult) => void>();
    let nextConsoleId = 1;
    const exec = (input: string) =>
      new Promise<ConsoleResult>((resolve) => {
        const id = nextConsoleId++;
        pending.set(id, resolve);
        w.postMessage({ type: 'console', id, input } satisfies ToWorker);
      });
    let ui: PlayerUi | null = null;

    const w = new Worker(new URL('./sim/worker.ts', import.meta.url), { type: 'module' });
    worker = w;
    w.onmessage = (event: MessageEvent<FromWorker>) => {
      const message = event.data;
      switch (message.type) {
        case 'error':
          console.error('[sim]', message.message);
          return;
        case 'console':
          pending.get(message.id)?.(message.result);
          pending.delete(message.id);
          return;
        case 'chunks':
          r.loadChunks(message.chunks);
          viewRequestPending = false;
          return;
        case 'loading':
          shell.showLoading(
            message.done < message.total
              ? `Replaying the game… tick ${message.done} of ${message.total}`
              : 'Loading the save…',
            message.total > 0 ? message.done / message.total : 1,
          );
          return;
        case 'ready':
          shell.setInGame(setup);
          hud.hidden = !prefs.graphics.showDebugInfo;
          for (const warning of message.warnings) {
            console.warn('[load]', warning);
            shell.notify(warning, true);
          }
          return;
        case 'saved':
          saves.get(message.id)?.(message.save);
          saves.delete(message.id);
          return;
        case 'snapshot':
          break;
      }
      const applyStart = performance.now();
      const { snapshot } = message;
      tick = snapshot.tick;
      const world = snapshot.modules['world'] as WorldSnapshot | undefined;
      if (world?.starts) start = world.starts[0] ?? null;
      const frameSnapshot = frameOf(snapshot, setup.seed);
      r.update(frameSnapshot);
      if (viewToRestore && world) {
        const v = viewToRestore;
        viewToRestore = undefined;
        if (Number.isFinite(v.col) && Number.isFinite(v.row) && Number.isFinite(v.zoom)) {
          r.lookAt(v.col, v.row);
          r.setZoom(v.zoom);
        }
      }
      ui?.update(snapshot);
      ui?.setClock(message.clock);
      clockPaused = message.clock.paused;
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
        lastDate = `Year ${d.year + 1}, ${d.seasonName} day ${d.day + 1}`;
      }
      if (message.hash !== undefined) lastHash = message.hash.toString(16).padStart(8, '0');
      showHud();
      if (perf.visible) {
        const now = performance.now();
        const latency = message.perf ? performance.timeOrigin + now - message.perf.sentAt : undefined;
        perf.snapshot(now - applyStart, message.perf, latency);
        perf.counts(countsOf(frameSnapshot));
      }
    };
    w.onerror = (event) => {
      shell.showLoading(`The simulation failed: ${event.message}`, 0);
    };
    w.postMessage({
      type: 'start',
      setup,
      ...(save ? { save } : {}),
      paused: params.get('paused') === '1',
      verify: prefs.game.verifyLoads || params.get('verify') === '1',
    } satisfies ToWorker);
    if (prefs.graphics.showPerf) {
      perf.setVisible(true);
      w.postMessage({ type: 'profile', on: true } satisfies ToWorker);
    }
    simExec = exec;

    window.gameConsole = createDevConsole(
      {
        renderer: r,
        sim: exec,
        loading: () => viewRequestPending || r.wantedChunks(1).length > 0,
        setHud: (visible) => {
          hud.hidden = !visible;
        },
        start: () => start,
        isToggleKey: (e) => isKey(prefs, 'console', e),
      },
      document.body,
    );
    if (params.get('console') === '1') window.gameConsole.open();
    ui = createPlayerUi({
      renderer: r,
      canvas,
      root: document.body,
      sim: exec,
      isKey: (action, e) => isKey(prefs, action, e),
      keyName: (action) => keyName(prefs.controls.keys[action]),
      keyList: () => [
        ...KEY_ACTIONS.map((a) => ({ label: a.label, key: keyName(prefs.controls.keys[a.id]) })),
        { label: 'Select the soldiers in a box you draw', key: 'Shift + drag' },
        { label: 'Send the selected soldiers somewhere, or after raiders', key: 'Right-click' },
      ],
      openMenu: () => shell.openMenu(),
      sound,
    });
    window.playerUi = ui;
    const playerUi = ui;

    // Escape backs out of what the player is doing; with nothing to back out of, it opens the menu.
    // A press the shell already used (closing its menu) is done.
    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || !isKey(prefs, 'menu', e) || shell.menuOpen) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (!playerUi.cancel()) shell.openMenu();
    });
    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.repeat || !isKey(prefs, 'perf', e) || shell.menuOpen) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      e.preventDefault();
      prefs.graphics.showPerf = !prefs.graphics.showPerf;
      savePrefs(prefs);
      showPerf();
    });

    // Ask the worker for map chunks the camera needs, one batch at a time.
    const requestChunks = () => {
      if (viewRequestPending) return;
      const chunks = r.wantedChunks(VIEW_BATCH);
      if (chunks.length === 0) return;
      viewRequestPending = true;
      w.postMessage({ type: 'view', chunks } satisfies ToWorker);
    };

    let lastFrameAt = 0;
    const frame = (now: number) => {
      requestChunks();
      const alpha = Math.min(1, (now - lastSnapshotAt) / (1000 / TICKS_PER_SECOND));
      const renderStart = performance.now();
      r.render(alpha);
      if (perf.visible && lastFrameAt > 0) {
        perf.frame(now - lastFrameAt, performance.now() - renderStart, r.frameStats());
      }
      sound.frame(r, clockPaused);
      lastFrameAt = now;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  })().catch((error: unknown) => {
    console.error(error);
    shell.showLoading(`Could not start: ${error instanceof Error ? error.message : String(error)}`, 0);
  });

  return running;
}

boot();
