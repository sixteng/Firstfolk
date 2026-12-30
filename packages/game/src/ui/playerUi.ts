import type { ProspectArea } from '@game/knowledge';
import { Status } from '@game/production';
import { hexCss, ownerColour, type Highlight, type Renderer } from '@game/renderer';
import { ROTATIONS, type Snapshot } from '@game/sim';
import type { ImportTo, PartySnapshot, TradeHouseSnapshot, TradeWait } from '@game/trade';
import type { UnlocksSnapshot } from '@game/unlocks';
import type { ErasSnapshot } from '@game/eras';
import { createGoalsPanel, eraName, GOALS_CSS } from './goalsPanel';
import {
  homeMissingText,
  homeNeedText,
  homesAlerts,
  homesHoldBack,
  limitLines,
  limitsOpened,
  limitText,
  levelNeedsText,
  NO_NEWCOMERS_CLOTHES,
  noNewcomersLimit,
  type LevelNeeds,
} from './homesText';
import { charterBody, charterRemoveText, CHARTER_CSS } from './charterPanel';
import {
  armourNote,
  armourText,
  desertions,
  foodText,
  goOut,
  outsideText,
  postNote,
  postProblem,
  recruitText,
  soldierAlerts,
  STANCE_NAMES,
} from './soldiersText';
import { borderAlerts, OUTSIDE } from './borderText';
import type { UiSound } from '../sound/gameSound';
import { ALERTS_CSS, createAlertList, type AlertItem } from './alertList';
import { gameCatalog, statusText, type Catalog } from '../catalog';
import type { ConsoleResult } from '../console/format';
import { buildMenu, type MenuItem } from './buildMenu';
import { capital, el, UI_CSS } from './dom';
import { icon } from './icons';
import { statsBody, STATS_CSS, type BuildingStats } from './statsView';
import { firstAlerts, firstNote, isFirst, lentNotes, onlyLent } from './firstText';
import { depotKind, depotName, depotsWithPorters, kindOf, SPECIAL_KINDS } from './kinds';
import type { DepotSnapshot, SiteWait, Way } from '@game/logistics';
import { networkCss } from '@game/renderer/networkColours';
import { createMinimap, MINIMAP_CSS, type MinimapPin } from './minimap';
import { createMapLegend, LEGEND_CSS } from './mapLegend';
import { createLineEditor, LINE_CSS, LINE_HELP, lineCommand, lineIn, type NetworkLines } from './lineEditor';
import { createKeySheet, KEYS_CSS, type KeyHelp } from './keySheet';
import { createWishes } from './wishes';
import { buildingWaits, madeText, siteWaitText, waitText } from './waitText';
import {
  CUT_OFF,
  cutOffAlerts,
  cutOffTiles,
  detourText,
  isDetour,
  unmannedAlerts,
  unmannedText,
} from './wayText';
import { daysText, foundingSection, newPosts, routeText, type PostRoute } from './foundingPanel';
import { createMessageLog, MESSAGES_CSS, type MessageTone } from './messageLog';
import { BUILDINGS_CSS, createBuildingsWindow, type BuildingRow } from './buildingsWindow';
import { createStatsWindow, STATS_WINDOW_CSS } from './statsWindow';
import { createStockWindow, STOCK_CSS } from './stockWindow';
import { recipeRows } from './recipeView';
import type { VisitSnapshot } from '@game/merchant';
import type { Stance } from '@game/military';
import { hexDistance, offsetToAxial, type Offset } from '@game/world';
import type { BadSeason } from '@game/seasons';
import { BAD_SEASON_TEXT, badSeasonNews } from './seasonText';
import { levelRow, materialsList, upgradeSection, type UpgradeInfo } from './upgradeView';
import { EXTENSION_CSS, extensionSection, milestoneText, type ExtensionTypeInfo } from './extensionView';
import {
  markerPanel,
  mineFor,
  prospectRows,
  resourceOfType,
  workOf,
  type FindAt,
  type FindTile,
  type ResourceInfo,
} from './minerals';
import {
  areaFits,
  areaName,
  fullKey,
  isFull,
  goneGoodsAlerts,
  storesUnsettled,
  surveyText,
  type AreaSurvey,
  type MovingArea,
} from './workArea';
import { dealLine, MERCHANT_CSS, MERCHANT_NAME, merchantBody, merchantNewsText } from './merchantPanel';
import { bandSeen, CAMP, raidersAlerts, raidNewsText, type RaidersTextHost } from './raidersText';
import {
  armyAlerts,
  demandAlerts,
  demandButtons,
  demandText,
  neighbourAt,
  neighbourName,
  neighbourNewsText,
} from './neighbours';
import {
  abroadNewsText,
  neighboursBody,
  NEIGHBOURS_CSS,
  NEIGHBOURS_NAME,
  pickFrom,
  type BarterPick,
} from './neighboursPanel';
import { orderLine, soldiersAt, squadLines, targetAt, targetText } from './squad';
import { needsText } from './unlockText';
import {
  defeatReasonText,
  foodAlerts,
  growthLines,
  leftText,
  outcomeAlerts,
  ranOutLines,
  reputationChip,
  supplyChip,
} from './outcomeText';
import { diggingAlerts, digText, isDugOut, type Digger } from './digging';
import { AlertNews } from './alertNews';
import { spoiledBetween, spoiledText } from './spoiledText';
import { isClosed, stoppedAlert, StoppedTracker } from './stoppedBuildings';
import { NETWORK_CSS, networkNamer, networkSwatch, networkTag, type NetworkNamer } from './networkNames';
import type { BuildRejection, WorldSnapshot } from '@game/world';
import type { HistorySnapshot, NetworkDay } from '@game/history';
import type { LinkSnapshot, RoadDetail } from '@game/roads';
import { pairKey, ROADS_CSS, roadsTab } from './roadsView';
import {
  blueprintRadius,
  canBuildQuery,
  areaHighlights,
  depotAreaHighlights,
  depotJoined,
  startZoneHighlights,
  depotReachQuery,
  isUnderConstruction,
  MapIndex,
  networkNote,
  networksTouched,
  touchesPlanned,
  placeCommand,
  placementVerdict,
  reasonText,
  thingKind,
  tradeHouseOf,
  tilesAround,
  uiSnapshot,
  type Blueprint,
  type Thing,
  type UiSnapshot,
} from './placement';

export interface PlayerUiHost {
  renderer: Renderer;
  canvas: HTMLCanvasElement;
  root: HTMLElement;
  /**
   * Run console input in the simulation worker. Every player action is a dev
   * console line, so it goes through the same sim command (and into `history`
   * for replays) as if typed.
   */
  sim(input: string): Promise<ConsoleResult>;
  /** Whether a key press is the player's key for an action (they can rebind them). */
  isKey(action: UiKey, e: KeyboardEvent): boolean;
  /** The key's short name for an action, for tips ("R"). */
  keyName(action: UiKey): string;
  /** Goods, buildings and the build menu of the loaded mods. Default: the base game's. */
  catalog?: Catalog;
  /** Open the game menu (load, new game, quit), for the defeat screen. */
  openMenu?: () => void;
  /** Every rebindable key with its action, for the keys sheet. Left out: the sheet lists only fixed keys. */
  keyList?: () => KeyHelp[];
  /** Hears of the player's actions, new alerts and news. Left out: silence. */
  sound?: UiSound;
}

/** The keys the player UI answers to (the player may rebind them). */
export type UiKey =
  | 'build'
  | 'network'
  | 'stock'
  | 'minerals'
  | 'rotate'
  | 'pause'
  | 'stats'
  | 'buildings'
  | 'keys'
  | 'minimap'
  | 'messages';

/** The simulation's real-time clock, as the worker reports it. */
export interface ClockState {
  paused: boolean;
  /** 1 = 10 ticks a second. */
  speed: number;
}

/** The speeds the top bar offers. */
export const GAME_SPEEDS = [1, 2, 3] as const;

export interface PlayerUi {
  update(snapshot: Snapshot): void;
  /** The clock changed (paused, resumed, another speed): the top bar shows it. */
  setClock(clock: ClockState): void;
  /**
   * Back out of what the player is doing (placing, the build palette, a
   * selection), as Escape does. False if there was nothing to back out of.
   */
  cancel(): boolean;
  /** For agents: what the UI shows right now. */
  state(): { placing: Blueprint | null; selected: Thing | null; hover: { col: number; row: number } | null };
}

/** One row of the `trade-balance` query. */
interface TradeLine {
  good: string;
  min: number;
  max: number;
  importTo: ImportTo;
  stock: number;
  inbound: number;
}

/** A network's stock line for a good, from the `networks` query. */
interface LineData {
  min: number;
  max: number;
  importTo: ImportTo;
}

type PanelTab = 'general' | 'production' | 'extensions' | 'storage' | 'trade' | 'stats';
const TAB_LABELS: Record<PanelTab, { label: string; title: string }> = {
  general: { label: 'General', title: 'Status, workers, what it makes now' },
  production: { label: 'Recipes', title: 'Recipes, inputs, doorstep and rations' },
  extensions: { label: 'Extensions', title: 'Add-ons that make it better' },
  storage: { label: 'Storage', title: 'Stock and store rules' },
  trade: { label: 'Trade', title: 'Caravans, links and parties that found new trading posts' },
  stats: { label: 'Stats', title: 'Statistics: what it made and how its time was spent, day by day' },
};

/** `{ stock }` when it is known, for an UpgradeInfo. */
const withStock = (stock: Record<string, number> | undefined) => (stock ? { stock } : {});

/** A click that moved less than this many pixels is a click, not a pan. */
const CLICK_SLOP = 5;
/** How often open panels ask the simulation for details. */
const POLL_MS = 1000;

/**
 * The player's mouse-driven UI: HUD, build menu, selection panels and the
 * network panel. It never touches simulation state: it reads snapshots and
 * queries, and every action is a console command.
 */
export function createPlayerUi(host: PlayerUiHost): PlayerUi {
  const { renderer, canvas, root } = host;
  const catalog = host.catalog ?? gameCatalog();
  const goodName = catalog.goodName;
  /** The name of a kind: headquarters, house, depot, trade house, or a building type. */
  const buildingName = (id: string) => kindOf(id, catalog.buildingName).name;
  const blueprintName = (b: Blueprint) => buildingName(b.id);
  /** A good's picture with an amount: "3 [planks]". */
  const goodAmount = (good: string, amount: number | string) =>
    el('span', { class: 'ff-good', title: goodName(good) }, String(amount), icon(good, goodName(good)));
  /** A good's amount, picture and name: "3 [planks] Planks". */
  const goodNamed = (good: string, amount: number | string) =>
    el('span', { class: 'ff-good named amount' }, String(amount), icon(good, goodName(good)), goodName(good));
  /** A good's picture before its name. */
  const goodLabel = (good: string) =>
    el('span', { class: 'ff-good named' }, icon(good, goodName(good)), goodName(good));
  /** A home's fuel by good, with pictures: "3 [firewood] 1 [coal]"; "0" when it has none. */
  const fuelText = (h: { fuel: { good: string; amount: number }[] }): Node | string =>
    h.fuel.length === 0 ? '0' : el('span', {}, ...h.fuel.map((f) => goodAmount(f.good, f.amount)));
  document.head.append(
    el(
      'style',
      {},
      UI_CSS +
        NETWORK_CSS +
        STOCK_CSS +
        STATS_CSS +
        STATS_WINDOW_CSS +
        BUILDINGS_CSS +
        KEYS_CSS +
        LEGEND_CSS +
        MINIMAP_CSS +
        MESSAGES_CSS +
        GOALS_CSS +
        ALERTS_CSS +
        CHARTER_CSS +
        LINE_CSS +
        ROADS_CSS +
        MERCHANT_CSS +
        NEIGHBOURS_CSS +
        EXTENSION_CSS,
    ),
  );

  // ---- State ------------------------------------------------------------
  let index = new MapIndex({});
  let snap: UiSnapshot = {};
  let placing: Blueprint | null = null;
  /** The way the player turned what they place (0..5 steps of 60°); null: World picks the door. */
  let rotation: number | null = null;
  /** Where the headquarters may go (from the world snapshot); null: anywhere. */
  let startZone: WorldSnapshot['startZone'] | null = null;
  /** A marker stake (a mineral find) the player clicked: its panel shows when nothing else is selected. */
  let marker: FindAt | null = null;
  /** The map resources buildings work (the `resources` query), for work areas and mine rules. */
  let resourceInfo: ResourceInfo[] = [];
  /** Known finds of the kinds a mine being placed needs, by kinds and knowledge version. */
  let finds: { key: string; tiles: FindTile[] } = { key: '', tiles: [] };
  let findsAsked = '';
  let knowledgeVersion = -1;
  let selected: Thing | null = null;
  /** Selected soldiers, by id. Never together with a selected thing or marker. */
  let squad: number[] = [];
  /** The merchant's panel is open. Never together with a selected thing, marker or soldiers. */
  let bartering = false;
  /** The neighbours' panel likewise, and what is picked in it. */
  let visiting = false;
  let barterPick: BarterPick = { house: -1, sell: '', pay: '', loads: 1 };
  /** The merchant, while they are here to trade. */
  const merchantHere = () => (snap.merchant?.visit?.trade ? snap.merchant.visit : undefined);
  const squadMen = () => (snap.military?.men ?? []).filter((x) => squad.includes(x.id));
  let hover: { col: number; row: number } | null = null;
  /** A trade house waiting for the player to click the house to link it with. */
  let linking: number | null = null;
  /** A building whose work area the player is moving: the next click on the map picks its middle. */
  let moving: MovingArea | null = null;
  /** What lies around a tile for the area being moved, by query. Forgotten when the move ends. */
  const areaSurveys = new Map<string, AreaSurvey | null>();
  let networkOpen = false;
  /** The network window's tab. */
  let netTab: 'overview' | 'flow' | 'roads' | 'lines' | 'rations' = 'overview';
  /** The Flow tab's days (last season), and the last finished day they cover. */
  let flowData: HistorySnapshot | null = null;
  let flowDay = -1;
  /** The Roads tab's links and roads, every network's; null until asked for. */
  let roadData: { links: LinkSnapshot[]; roads: RoadDetail[] } | null = null;
  /** The way picked there (see `pairKey`), shown on the map while the tab is open. */
  let pickedWay: string | null = null;
  let confirmLift: number | null = null;
  /** Roads that were still being paved in the last snapshot. */
  let layingRoads: Set<number> | null = null;
  /** Roads the player stopped before they were done: no news of those. */
  const stoppedRoads = new Set<number>();
  /** True once the first snapshot arrived. */
  let started = false;
  let network = 0;
  let buildingTypes: {
    id: string;
    maxWorkers: number;
    cost?: { good: string; amount: number }[];
    /** Extension slots. */
    slots?: number;
    /** Extension types it takes, with its own name for each. */
    extensions?: { id: string; name: string }[];
  }[] = [];
  /** Extension types (the `extension-types` query). */
  let extensionTypes: ExtensionTypeInfo[] = [];
  /** House levels (the `house-levels` query): what each holds and costs to reach. */
  let houseLevels: ({
    capacity: number;
    firewoodPerDay: number;
    upgradeCost: { good: string; amount: number }[];
  } & LevelNeeds)[] = [];
  /** Depot sizes per depot type (the `depot-types` query; "depot" = the plain one), from level 0 up. */
  let depotLevels: Record<
    string,
    {
      radius: number;
      storage: number;
      porterSlots: number;
      upgradeCost?: { good: string; amount: number }[];
    }[]
  > = {};
  /** A new depot's area radius per depot type, from the same query. */
  let depotRadius: Record<string, number> = {};
  /** What houses, depots and trade houses cost, by site kind. */
  let siteCosts: { kind: string; cost: { good: string; amount: number }[] }[] = [];
  /** The build menu's open tab. */
  let buildTab = '';
  /**
   * The simulation's build rules' answers (a reason code, or null for yes), by
   * `can-build` query. Forgotten whenever something is built or removed.
   */
  const verdicts = new Map<string, string | null>();
  const verdictsAsked = new Map<string, Promise<void>>();
  /** The rotation each answer says the building would stand in (-1: no door), by the same query. */
  const facings = new Map<string, number>();
  /** `depot-reach` answers, by query; forgotten with the verdicts. */
  const reaches = new Map<string, number[]>();
  let thingsSignature = '';
  /** The last build-rule rejection the player was told about; -1 before the first snapshot. */
  let lastRejection = -1;
  /** The last unlock the player was told about; -1 before the first snapshot. */
  let lastUnlock = -1;
  /** Settlers who had left when the player was last told; -1 before the first snapshot. */
  let lastLeft = -1;
  /** The defeat screen was shown (and maybe closed): it comes once. */
  let defeatShown = false;

  // ---- Elements ---------------------------------------------------------
  // Everything sits in one root with the "village workshop" style (ui/theme.css).
  const uiRoot = el('div', { id: 'ui-root', class: 'ff' });
  const topbar = el('div', { id: 'ui-top', class: 'ff-bar' });
  const buildBar = el('div', { id: 'ui-build', class: 'ff-bar' });
  const palette = el('div', { id: 'ui-palette', hidden: true });
  const info = el('div', { id: 'ui-info', class: 'ui-panel ff-panel', hidden: true });
  const netPanel = el('div', { id: 'ui-network', class: 'ui-panel ff-panel', hidden: true });
  const tip = el('div', { id: 'ui-tip', class: 'ff-tip', hidden: true });
  const boxEl = el('div', { id: 'ui-box', hidden: true });
  const toast = el('div', { id: 'ui-toast', class: 'ff-toast bad', hidden: true });
  const defeatScreen = el('div', { id: 'ui-defeat', hidden: true });
  /** The building panel's tab: Storage for depots, Statistics for producers. */
  let infoTab: PanelTab = 'general';
  const stock = createStockWindow(
    {
      send: (line) => send(line),
      query: (line) => query(line),
      selectDepot(id) {
        const thing = index.things.find((t) => t.kind === 'depot' && t.id === id);
        if (thing) select(thing);
      },
      close: () => select(null),
      tabs: () => panelTabs('storage', selected),
      networkName: (n) => netName(n),
      keeps: (good) => snap.logistics?.keeps?.[good],
      spoiledDays: () => snap.time?.daysPerSeason ?? 8,
      spoiled: spoiledLately,
    },
    () => snap.logistics?.goods ?? [],
    catalog,
  );
  /** The Statistics window (key Tab). It never pauses the game. */
  let statusCursor = 0;
  const statsWindow = createStatsWindow({
    query: (line) => query(line),
    goodName,
    calendar: () => ({
      daysPerSeason: snap.time?.daysPerSeason ?? 8,
      seasons: snap.time?.seasons ?? ['spring', 'summer', 'autumn', 'winter'],
    }),
    showStatus(name) {
      const status = Status[name as keyof typeof Status];
      const things = index.things.filter((t) => t.kind === 'building' && t.info.status === status);
      if (things.length === 0) return say('None of them right now');
      showThing(things[statusCursor++ % things.length]!);
    },
    keyHint: host.keyName('stats'),
    onClose: () => renderBuildBar(),
  });
  /** The Buildings list (key L). */
  const buildingsWindow = createBuildingsWindow({
    buildingName: (type) => buildingName(type),
    networkName: (n) => netName(n),
    networkTag: (n) => netTag(n),
    show(id) {
      const thing = index.things.find((t) => t.kind === 'building' && t.id === id);
      if (thing) showThing(thing);
    },
    keyHint: host.keyName('buildings'),
    onClose: () => renderBuildBar(),
  });
  const buildingRows = (): BuildingRow[] =>
    (snap.production?.buildings ?? []).map((b) => ({
      id: b.id,
      type: b.type,
      network: networkAt(b.col, b.row),
      status: b.status,
      workers: b.workers,
      wanted: b.workersWanted,
      making: b.recipe && b.construction === undefined ? recipeName(b.type, b.recipe) : null,
      doorstep: b.doorstep,
      ...(b.construction !== undefined ? { construction: b.construction } : {}),
      ...(isFirst(snap.logistics?.first, b) ? { first: true } : {}),
    }));
  /** What the logistics map's marks mean, while it shows. */
  const legend = createMapLegend();
  const renderLegend = () => {
    if (renderer.camera().zoom >= renderer.zoomRange.map || !index.founded) return legend.render(null);
    const nets = [...new Set((snap.logistics?.depots ?? []).map((d) => d.network))]
      .filter((n) => n >= 0)
      .sort((a, b) => a - b);
    legend.render({
      networks: nets.map((n) => ({ tag: netTag(n), key: `${n}:${netName(n)}` })),
      trade: (snap.trade?.houses ?? []).length > 1,
      borders: (snap.territory?.claims ?? []).length > 0,
      minerals: snap.knowledge?.hiddenDeposits
        ? { on: mineralsShown(), toggle: () => toggleMinerals(), keyHint: host.keyName('minerals') }
        : null,
    });
  };
  /** The minimap in the bottom left corner, under the goals. */
  const minimap = createMinimap({
    lookAt: (col, row) => renderer.lookAt(col, row),
    openPin(pin) {
      const thing = index.at(pin.col, pin.row);
      if (thing) showThing(thing);
      else renderer.lookAt(pin.col, pin.row);
    },
    keyHint: host.keyName('minimap'),
  });
  /** Where the warnings on the right are about, by the last redraw. */
  let pins: MinimapPin[] = [];
  const renderMinimap = () => {
    const things = index.things.filter((t) => t.kind !== 'depot');
    minimap.setMarks({
      borders: snap.territory?.borders ?? [],
      areas: index.depots
        .filter((d) => d.radius > 0)
        .map((d) => ({ col: d.col, row: d.row, radius: d.radius, colour: networkCss(d.network) })),
      depots: index.depots
        .filter((d) => d.parent === undefined)
        .map((d) => ({ col: d.col, row: d.row, colour: networkCss(d.network), hq: d.hq })),
      buildings: [
        ...things.map((t) => ({ col: t.col, row: t.row, site: isUnderConstruction(t) })),
        ...(snap.rivals?.town?.buildings ?? []).map((b) => ({
          col: b.col,
          row: b.row,
          site: b.built < 100,
          colour: hexCss(ownerColour(snap.rivals!.town!.owner)),
        })),
      ],
      starts: index.founded ? [] : (startZone?.starts ?? []),
      startRadius: startZone?.radius ?? 0,
      pins,
    });
  };
  // The view moves between snapshots (panning), so the minimap follows it every frame.
  const followView = () => {
    const c = renderer.camera();
    const size = renderer.viewSize();
    minimap.draw(renderer.mapImage, { col: c.col, row: c.row, ...size });
    requestAnimationFrame(followView);
  };
  requestAnimationFrame(followView);
  /** The keys sheet (F1) and the message log (H). */
  const keySheet = createKeySheet(host.keyName('keys'), () => undefined);
  const messages = createMessageLog({
    dayText: (day) => {
      const per = snap.time?.daysPerSeason ?? 8;
      const seasons = snap.time?.seasons ?? ['spring', 'summer', 'autumn', 'winter'];
      const year = Math.floor(day / (per * seasons.length));
      const season = seasons[Math.floor(day / per) % seasons.length] ?? '';
      return `Year ${year + 1} · ${capital(season)}, day ${(day % per) + 1}`;
    },
    keyHint: host.keyName('messages'),
    onClose: () => renderBuildBar(),
  });
  const today = () => Math.floor((snap.time?.tick ?? 0) / Math.max(1, snap.time?.ticksPerDay ?? 600));
  /** Which alerts are news: those go into the log. */
  const alertNews = new AlertNews();
  /** Good news: a toast now and a line in the log. */
  const goodNews = (text: string) => {
    say(text, 'good');
    messages.add({ day: today(), text, tone: 'good' });
    host.sound?.news('good');
    renderBuildBar();
  };
  /** The settlement's era and its goals. */
  const goals = createGoalsPanel();
  /** Warnings (supplies running low, an empty HQ, cold homes) as a list on the right. */
  const alertList = createAlertList();
  let eras: ErasSnapshot | undefined;
  /** The last rank-up the player was told about; -1 before the first snapshot. */
  let lastRank = -1;
  /** Founding parties at the last snapshot. */
  let parties: readonly PartySnapshot[] = [];
  /** The last raiders' news the player was told; -1 before the first snapshot. */
  let lastRaid = -1;
  /** The last news of the merchant the player was told; -1 before the first snapshot. */
  let lastMerchant = -1;
  /** The same for the neighbours. */
  let lastNeighbours = -1;
  /** And for trade with them. */
  let lastAbroad = -1;
  /** Soldiers who had deserted from each post when the player was last told; null before the first snapshot. */
  let deserted: Map<number, number> | null = null;
  /** The season (counted from the start) at the last snapshot; -1 before the first. */
  let lastSeason = -1;
  /** The bad season at the last snapshot; undefined before the first. */
  let lastBadSeason: BadSeason | null | undefined;
  /** The newest filled charter tier told about; -1 until the first snapshot. */
  let lastCharter = -1;
  uiRoot.append(
    topbar,
    palette,
    buildBar,
    info,
    stock.element,
    netPanel,
    statsWindow.element,
    buildingsWindow.element,
    keySheet.element,
    messages.element,
    legend.element,
    // After the network panel and stock window: its CSS hides it while either is open.
    goals.element,
    minimap.element,
    alertList.element,
    tip,
    boxEl,
    toast,
    defeatScreen,
  );
  root.append(uiRoot);
  // Panels open below the top bar, which wraps onto more lines on a narrow screen.
  const topSpace = () => {
    const bottom = topbar.offsetHeight > 0 ? topbar.getBoundingClientRect().bottom : 0;
    uiRoot.style.setProperty('--ui-top-space', `${Math.ceil(bottom) + 8}px`);
  };
  new ResizeObserver(topSpace).observe(topbar);
  // The build menu sits just above the bottom bar, which wraps too.
  const bottomSpace = () => {
    const top = buildBar.offsetHeight > 0 ? buildBar.getBoundingClientRect().top : window.innerHeight - 10;
    uiRoot.style.setProperty('--ui-bottom-space', `${Math.ceil(window.innerHeight - top) + 8}px`);
  };
  // The goals sit on the minimap; both rise above the bottom bar where it reaches their corner.
  const leftSpace = () => {
    const bar = buildBar.offsetWidth > 0 ? buildBar.getBoundingClientRect() : null;
    const base = bar && bar.left < 270 ? Math.ceil(window.innerHeight - bar.top) + 8 : 10;
    uiRoot.style.setProperty('--ui-left-bottom', `${base}px`);
    const map = minimap.element.offsetHeight;
    uiRoot.style.setProperty('--ui-goals-bottom', `${base + (map > 0 ? map + 8 : 0)}px`);
  };
  new ResizeObserver(() => (bottomSpace(), leftSpace())).observe(buildBar);
  new ResizeObserver(leftSpace).observe(minimap.element);
  window.addEventListener('resize', leftSpace);
  // The alert list moves left of an open building panel; behind the wide Storage window it hides.
  const rightSpace = () => {
    let used = 0;
    for (const panel of [info, stock.element, messages.element])
      if (panel.offsetWidth > 0) used = Math.max(used, panel.getBoundingClientRect().width);
    const right = used > 0 ? Math.ceil(used) + 18 : 10;
    uiRoot.style.setProperty('--ui-right-space', `${right}px`);
    alertList.element.classList.toggle('covered', window.innerWidth - right < 250);
  };
  const rightObserver = new ResizeObserver(rightSpace);
  rightObserver.observe(info);
  rightObserver.observe(stock.element);
  rightObserver.observe(messages.element);
  window.addEventListener('resize', rightSpace);

  let toastTimer = 0;
  const say = (text: string, tone: 'good' | 'bad' = 'bad') => {
    toast.textContent = text;
    toast.className = `ff-toast ${tone}`;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast.hidden = true), 3500);
  };

  /** Say why what the player asked for can't be done. */
  const refuse = (text: string) => {
    say(text);
    host.sound?.play('refuse');
  };

  /** Send one console line; show a failure to the player. */
  const send = async (line: string): Promise<ConsoleResult> => {
    const result = await host.sim(line);
    if (!result.ok) refuse(result.text.replace(/^error: /, ''));
    return result;
  };
  const query = async <T>(line: string): Promise<T | null> => {
    const result = await host.sim(line);
    return result.ok ? (result.value as T) : null;
  };

  // ---- Build menu -------------------------------------------------------
  const startPlacing = (b: Blueprint) => {
    if (moving) stopMoving();
    // A new tool starts unturned: World picks the door until the player turns it.
    if (placing?.id !== b.id) rotation = null;
    placing = b;
    selected = null;
    palette.hidden = true;
    renderInfo();
    renderBuildBar();
    refreshHighlights();
  };
  const stopPlacing = () => {
    placing = null;
    tip.hidden = true;
    renderer.setGhost(null);
    renderBuildBar();
    refreshHighlights();
  };
  const isPlacing = (b: Blueprint) => placing?.id === b.id;

  const togglePalette = () => {
    palette.hidden = !palette.hidden;
    renderBuildBar();
  };

  /** What a menu item costs to build (empty when construction is off). */
  const costOf = (item: MenuItem): { good: string; amount: number }[] => {
    const kind = SPECIAL_KINDS[item.id];
    if (!kind) return buildingTypes.find((t) => t.id === item.id)?.cost ?? [];
    return siteCosts.find((c) => c.kind === item.id)?.cost ?? [];
  };

  /** What a locked menu item still needs, in words; null when it is open. */
  const lockedNeeds = (id: string): string | null => {
    if (id === 'charter' && snap.charter?.placed) return 'You have one already: one per settlement';
    const l = snap.unlocks?.locked.find((x) => x.building === id);
    return l ? needsText(l.needs, goodName) || 'Not unlocked yet' : null;
  };

  /** One card of the build menu: picture, name, cost, and what it makes (or, locked, what it needs). */
  const card = (item: MenuItem) => {
    const b: Blueprint = item;
    const type = buildingTypes.find((t) => t.id === item.id);
    const cost = costOf(item);
    const makes = catalog.makes(item.id);
    const needs = lockedNeeds(item.id);
    const hint = [
      needs ? `Locked. ${needs}` : '',
      kindOf(item.id).hint,
      makes.length > 0 ? `Makes ${makes.map(goodName).join(', ')}` : '',
      cost.length > 0 ? `Costs ${cost.map((c) => `${c.amount} ${goodName(c.good)}`).join(', ')}` : 'Free',
      type ? `${type.maxWorkers} worker${type.maxWorkers === 1 ? '' : 's'}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const button = el(
      'button',
      {
        class: `ff-card${isPlacing(b) ? ' active' : ''}${needs ? ' locked' : ''}`,
        title: hint,
        ...(needs ? { 'aria-disabled': 'true' } : {}),
        'aria-label': `${buildingName(item.id)}. ${hint}`,
        'data-id': item.id,
      },
      el('span', { class: 'pic' }, icon(item.id, buildingName(item.id), 'ff-card-pic')),
      el('span', { class: 'name' }, buildingName(item.id)),
      el(
        'span',
        { class: 'cost' },
        ...(cost.length > 0
          ? cost.map((c) => goodAmount(c.good, c.amount))
          : [el('span', { class: 'free' }, 'free')]),
      ),
      ...(needs
        ? [el('span', { class: 'needs' }, '🔒 ', needs)]
        : makes.length > 0
          ? [
              el(
                'span',
                { class: 'makes', title: `Makes ${makes.map(goodName).join(', ')}` },
                '→',
                ...makes.map((g) => icon(g, goodName(g))),
              ),
            ]
          : []),
    );
    button.onclick = () => {
      if (needs) say(`${buildingName(item.id)}: ${needs}`);
      else if (isPlacing(b)) stopPlacing();
      else startPlacing(b);
    };
    return button;
  };

  function renderBuildBar(): void {
    // Until the first snapshot we don't know whether the game founded the settlement itself.
    if (!started) {
      buildBar.hidden = true;
      return;
    }
    buildBar.hidden = false;
    const tabs = menuTabs();
    // Before the settlement is founded, open on the headquarters.
    if (!index.founded && !buildTab)
      buildTab = tabs.find((t) => t.items.some((i) => kindOf(i.id).rule === 'hq'))?.id ?? '';
    const tab = tabs.find((t) => t.id === buildTab) ?? tabs[0];
    const toggle = el(
      'button',
      { class: palette.hidden ? '' : 'active', title: `Everything you can build (${host.keyName('build')})` },
      placing ? `Build: ${blueprintName(placing)}` : 'Build ▴',
    );
    toggle.onclick = togglePalette;
    const net = el(
      'button',
      {
        class: networkOpen ? 'active' : '',
        title: `Stock, stock lines, rations (${host.keyName('network')})`,
      },
      'Network',
    );
    net.onclick = () => toggleNetwork();
    // Prospecting markers: only in a game where minerals must be found.
    const minerals = snap.knowledge?.hiddenDeposits
      ? el(
          'button',
          {
            class: mineralsShown() ? 'active' : '',
            title: `Show or hide prospecting stakes and the Minerals map layer (${host.keyName('minerals')})`,
          },
          'Minerals',
        )
      : null;
    if (minerals) minerals.onclick = toggleMinerals;
    const list = el(
      'button',
      {
        class: buildingsWindow.isOpen() ? 'active' : '',
        title: `Every building and what it is doing (${host.keyName('buildings')})`,
      },
      'Buildings',
    );
    list.onclick = () => toggleBuildings();
    const stats = el(
      'button',
      {
        class: statsWindow.isOpen() ? 'active' : '',
        title: `The settlement day by day (${host.keyName('stats')})`,
      },
      'Statistics',
    );
    stats.onclick = () => toggleStats();
    const unread = messages.unread();
    const log = el(
      'button',
      {
        class: `${messages.isOpen() ? 'active' : ''} ${unread > 0 ? 'unread' : ''}`.trim(),
        title: `Warnings and news so far (${host.keyName('messages')})`,
      },
      'Messages',
      ...(unread > 0 ? [el('b', { class: 'count' }, String(Math.min(unread, 99)))] : []),
    );
    log.onclick = () => toggleMessages();
    buildBar.replaceChildren(
      ...(index.founded
        ? []
        : [
            (() => {
              const found = SPECIAL_KINDS['headquarters']!;
              const b = el(
                'button',
                { class: `primary${isPlacing(found) ? ' active' : ''}`, title: found.hint },
                'Found settlement',
              );
              b.onclick = () => (isPlacing(found) ? stopPlacing() : startPlacing(found));
              return b;
            })(),
          ]),
      toggle,
      net,
      ...(index.founded ? [list, stats, log] : []),
      ...(minerals ? [minerals] : []),
    );
    if (!tab) {
      palette.replaceChildren();
      return;
    }
    const tabBar = el(
      'div',
      { class: 'ff-tabs', role: 'tablist' },
      ...tabs.map((t, i) => {
        const b = el(
          'button',
          { role: 'tab', 'aria-selected': t.id === tab.id ? 'true' : 'false', title: `${t.name} (${i + 1})` },
          t.name,
        );
        b.onclick = () => {
          buildTab = t.id;
          renderBuildBar();
        };
        return b;
      }),
    );
    const close = el('button', { class: 'close', title: `Close (${host.keyName('build')} or Esc)` }, '✕');
    close.onclick = togglePalette;
    // The tab names the section, so no title row: the cards get the height.
    palette.replaceChildren(
      el('div', { class: 'tab-row' }, tabBar, close),
      el('div', { class: 'ff-panel' }, el('div', { class: 'cards' }, ...tab.items.map(card))),
    );
  }
  function menuTabs() {
    return buildMenu(
      catalog.buildMenu,
      buildingTypes.map((t) => t.id),
      index.founded,
      // Without borders there is no land to hold, and nobody to arm.
      snap.territory?.enabled ? [] : ['guard-tower', 'watchtower', 'barracks', 'weaponsmith', 'armourer'],
    );
  }
  /** Number keys pick a tab while the build menu is open. */
  function pickTab(n: number): boolean {
    const t = menuTabs()[n - 1];
    if (!t) return false;
    buildTab = t.id;
    renderBuildBar();
    return true;
  }

  // ---- HUD --------------------------------------------------------------
  // ---- Network names ----------------------------------------------------
  /** Names networks: the player's, Home for the HQ's, or an automatic one. Renewed with every snapshot. */
  let netName: NetworkNamer = networkNamer([]);
  /** A network's colour swatch and name. */
  const netTag = (network: number) => networkTag(network, netName(network));
  /** The network panel's title is a name box. */
  let renaming = false;

  // ---- Top bar: clock, date, settlers, supplies, porters ---------------
  let clock: ClockState = { paused: false, speed: 1 };
  /** Pause or resume the game clock (Space). */
  function togglePause(): void {
    clock = { ...clock, paused: !clock.paused };
    drawSpeeds();
    void host.sim(clock.paused ? 'pause' : 'resume');
  }
  /** Run at a speed; a paused game starts again. */
  function runAt(speed: number): void {
    const wasPaused = clock.paused;
    clock = { paused: false, speed };
    drawSpeeds();
    void host.sim(`speed ${speed}`).then(() => (wasPaused ? host.sim('resume') : undefined));
  }
  /** Pause and speed buttons: made once, so a click never lands on a redrawn button. */
  const pauseButton = el('button', {});
  pauseButton.onclick = () => togglePause();
  const speedButtons = GAME_SPEEDS.map((n) => {
    const b = el('button', { title: n === 1 ? 'Normal speed' : `${n} times as fast` }, `${n}×`);
    b.onclick = () => runAt(n);
    return b;
  });
  const speeds = el(
    'span',
    { class: 'ff-speed', role: 'group', 'aria-label': 'Game speed' },
    pauseButton,
    ...speedButtons,
  );
  function drawSpeeds(): void {
    const key = host.keyName('pause');
    pauseButton.textContent = clock.paused ? '▶' : '❚❚';
    pauseButton.title = clock.paused ? `Resume (${key})` : `Pause (${key})`;
    pauseButton.className = clock.paused ? 'on' : '';
    pauseButton.setAttribute('aria-pressed', clock.paused ? 'true' : 'false');
    speedButtons.forEach((b, i) => {
      const on = !clock.paused && clock.speed === GAME_SPEEDS[i];
      b.className = on ? 'on' : '';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  /** Goods a supply chip shows the picture of. */
  const SUPPLY_ICONS: Record<string, string> = { food: 'bread', firewood: 'firewood', tools: 'tools' };

  function renderTop(): void {
    const d = snap.time?.date;
    const perSeason = snap.time?.daysPerSeason ?? 0;
    const bad = snap.seasons?.now ?? null;
    const nets = snap.population?.networks ?? [];
    let pop = 0;
    let capacity = 0;
    let freeSettlers = 0;
    let porters = 0;
    for (const n of nets) {
      pop += n.pop;
      capacity += n.capacity;
      freeSettlers += n.free;
      porters += n.porters;
    }
    // Founding parties are between networks, but still the player's settlers.
    const away = (snap.trade?.parties ?? [])
      .filter((p) => p.state !== 'gathering')
      .reduce((n, p) => n + p.settlers.have, 0);
    const soldiers = snap.military?.soldiers ?? 0;
    pop += away + soldiers;
    const onTheRoad = Math.floor((snap.logistics?.porters.length ?? 0) / 4);
    renderAlerts(nets.reduce((sum, n) => sum + n.coldHouses, 0));
    const supplies = (index.founded ? (snap.outcome?.supplies ?? []) : []).map(supplyChip);
    const reputation = index.founded ? snap.population?.reputation : undefined;
    const standing = reputation ? reputationChip(reputation) : null;
    const homes = snap.population?.homes;
    const bestHome = Math.max(0, ...(snap.population?.houses ?? []).map((h) => h.level));
    const settlersTitle = [
      nets.length > 1 ? 'Settlers and home places, all networks:' : 'Settlers and home places:',
      ...nets.map((n) => `${netName(n.network)}: ${n.pop} / ${n.capacity}, ${n.free} free`),
      ...(homes ? limitLines(homes, bestHome) : []),
      ...(away > 0 ? [`Away founding a trading post: ${away}`] : []),
      ...(soldiers > 0 ? [`Soldiers: ${soldiers}`] : []),
      ...growthLines(snap.population?.growth, snap.population?.reputation),
      ...(homes ? homesAlerts(homes, goodName).map((a) => a.text) : []),
    ].join('\n');
    const key = JSON.stringify([
      d && [d.year, d.season, d.day],
      bad,
      perSeason,
      pop,
      capacity,
      freeSettlers,
      porters,
      onTheRoad,
      supplies,
      settlersTitle,
      standing,
      merchantHere() !== undefined,
    ]);
    drawSpeeds();
    if (key === lastTop) return;
    lastTop = key;

    const chip = (text: string, title: string, extra: Node[] = [], cls = '', onclick?: () => void) => {
      const c = el(onclick ? 'button' : 'span', { class: `ff-chip ${cls}`.trim(), title }, ...extra, text);
      if (onclick) c.onclick = onclick;
      return c;
    };
    const parts: Node[] = [speeds];
    if (d) {
      const left = perSeason > 0 ? perSeason - d.day : 0;
      const bar = el(
        'span',
        { class: 'season', 'aria-hidden': 'true' },
        el('b', { style: `width: ${perSeason > 0 ? Math.round(((d.day + 1) * 100) / perSeason) : 0}%` }),
      );
      parts.push(
        chip(
          `Year ${d.year + 1} · ${capital(d.seasonName)}, day ${d.day + 1}`,
          [
            ...(perSeason > 0
              ? [
                  `${capital(d.seasonName)}: day ${d.day + 1} of ${perSeason}, ${left === 1 ? 'this is the last day' : `${left} days left`}`,
                ]
              : []),
            ...(bad ? [BAD_SEASON_TEXT[bad]] : []),
          ].join('\n'),
          [],
          'date',
        ),
      );
      if (perSeason > 0) (parts[parts.length - 1] as HTMLElement).append(bar);
    }
    parts.push(
      chip(
        `Settlers ${pop} / ${capacity} · ${freeSettlers} free`,
        settlersTitle,
        [icon('house', '')],
        '',
        () => openNetwork(network, 'overview'),
      ),
    );
    // Only while it is worth a look: a good name needs no chip.
    if (standing && standing.severity !== 'ok')
      parts.push(
        chip(standing.text, standing.title, [], standing.severity, () => openNetwork(network, 'overview')),
      );
    const outcome = index.founded ? (snap.outcome?.supplies ?? []) : [];
    outcome.forEach((x, i) => {
      const c = supplies[i]!;
      const good = SUPPLY_ICONS[x.id];
      parts.push(
        chip(c.text, c.title, good ? [icon(good, '')] : [], c.severity === 'ok' ? '' : c.severity, () =>
          openNetwork(network, 'lines'),
        ),
      );
    });
    parts.push(
      chip(`Porters ${onTheRoad} / ${porters}`, 'Porters on the road now, of all porters', [
        icon('depot', ''),
      ]),
    );
    const seller = merchantHere();
    if (seller)
      parts.push(
        chip(
          'Merchant',
          'A travelling merchant is at the headquarters',
          [icon('trade-house', '')],
          '',
          () => {
            renderer.lookAt(seller.col, seller.row);
            openMerchant();
          },
        ),
      );
    topbar.replaceChildren(...parts);
  }
  let lastTop = '';

  /** The HQ, once placed. */
  const hqThing = () => index.things.find((t) => t.kind === 'depot' && t.info.hq) ?? null;
  /** Whether a building stands on land that is no longer the player's. */
  const isLost = (t: { col: number; row: number }): boolean =>
    snap.territory?.lost.some((l) => l.col === t.col && l.row === t.row) ?? false;
  /** Buildings porters can't walk to, as "col,row". */
  let cutOff = new Set<string>();
  const isCutOff = (t: { col: number; row: number }) => cutOff.has(`${t.col},${t.row}`);
  /** Select a thing and bring it on screen. */
  const showThing = (t: Thing) => {
    renderer.lookAt(t.col, t.row);
    select(t);
  };
  /** A workplace whose people have nothing to eat. */
  const isHungry = (t: Thing) => (t.kind === 'building' || t.kind === 'guardTower') && t.info.hungry === true;
  /** The warnings: what runs low (outcome), an empty HQ, cold homes. A click goes to what it is about. */
  const stoppedTracker = new StoppedTracker();
  /** Every mine, quarry and pit that digs a deposit which runs out. */
  function diggers(): Digger[] {
    return index.things.flatMap((t) => {
      if (t.kind !== 'building' || t.info.digsLeft === undefined || isUnderConstruction(t)) return [];
      const { id, type, digsLeft, workersWanted } = t.info;
      return [{ id, name: buildingName(type), digsLeft, workersWanted }];
    });
  }
  /** Which stopped building a click on the alert shows next. */
  let stoppedCursor = 0;
  /** The same for the alert about buildings porters can't walk to. */
  let cutOffCursor = 0;
  function renderAlerts(cold: number): void {
    const items: AlertItem[] = (snap.outcome ? outcomeAlerts(snap.outcome) : []).map((a) => {
      if (a.id === 'hq-empty')
        return {
          ...a,
          ...(a.title ? { detail: a.title } : {}),
          actionLabel: 'Show the headquarters',
          action: () => {
            const hq = hqThing();
            if (hq) showThing(hq);
          },
        };
      return {
        ...a,
        ...(a.title ? { detail: a.title } : {}),
        actionLabel: 'Open the network panel: stock and stock lines',
        action: () => {
          const hq = hqThing();
          openNetwork(hq?.kind === 'depot' && hq.info.network >= 0 ? hq.info.network : network, 'lines');
        },
      };
    });
    const food = index.founded ? snap.population?.food : undefined;
    for (const a of food ? foodAlerts(food, snap.population?.growth) : [])
      items.push({
        ...a,
        ...(a.title ? { detail: a.title } : {}),
        actionLabel:
          a.id === 'hungry' ? 'Show a hungry workplace' : 'Open the network panel: stock and stock lines',
        action: () => {
          const where = a.id === 'hungry' ? food?.hungriest : undefined;
          const at =
            a.id === 'hungry'
              ? ((where && index.at(where.col, where.row)) ?? index.things.find(isHungry))
              : undefined;
          if (at) showThing(at);
          else openNetwork(network, 'lines');
        },
      });
    const homes = index.founded ? snap.population?.homes : undefined;
    for (const a of homes ? homesAlerts(homes, goodName) : [])
      items.push({
        ...a,
        actionLabel:
          a.id === 'homes-wanting'
            ? 'Show a home that goes without'
            : a.id === 'homes-clothes'
              ? 'Open the network panel: stock and stock lines'
              : 'Show a home',
        action: () => {
          if (a.id === 'homes-clothes') {
            const waiting = snap.population?.networks.find((n) => n.clothesWait);
            return openNetwork(waiting?.network ?? network, 'lines');
          }
          const list = index.things.flatMap((t) => (t.kind === 'house' && !t.info.quarters ? [t] : []));
          const [home] =
            a.id === 'homes-wanting'
              ? list
                  .filter((t) => t.info.needs?.some((n) => n.missing))
                  .sort((x, y) => (x.info.fallsIn ?? 0) - (y.info.fallsIn ?? 0))
              : list.filter((t) => t.info.level === homes!.limitedBy);
          if (home) showThing(home);
          else openNetwork(network);
        },
      });
    if (cold > 0)
      items.push({
        id: 'cold-homes',
        text: `${cold} cold ${cold === 1 ? 'home' : 'homes'}`,
        severity: 'warn',
        actionLabel: 'Show a cold home',
        action: () => {
          const home = index.things.find((t) => t.kind === 'house' && t.info.cold);
          if (home) showThing(home);
          else openNetwork(network);
        },
      });
    const stores = snap.logistics?.depots ?? [];
    const rules = catalog.alerts;
    for (const gone of goneGoodsAlerts(stores, rules, goodName))
      items.push({
        ...gone,
        actionLabel: 'Open the network panel: stock and stock lines',
        action: () => openNetwork(network, 'lines'),
      });
    const full = stores.filter((d) => isFull(d, rules.depotFullPercent));
    if (full.length > 0)
      items.push({
        id: 'depot-full',
        keys: full.map((d) => fullKey(d.id)),
        text: full.length === 1 ? `${depotName(full[0]!)} full` : `${full.length} depots full`,
        severity: 'warn',
        actionLabel: 'Show the full depot',
        action: () => {
          const thing = index.things.find((t) => t.kind === 'depot' && t.id === full[0]!.id);
          if (thing) showThing(thing);
        },
      });
    const showDepot = (id: number) => {
      const thing = index.things.find((t) => t.kind === 'depot' && t.id === id);
      if (thing) showThing(thing);
    };
    items.push(
      ...firstAlerts(snap.logistics?.first, stores, showDepot),
      ...unmannedAlerts(snap.logistics, showDepot),
    );
    const borders = borderAlerts(snap.territory, (at) => {
      const thing = index.at(at.col, at.row);
      if (thing) showThing(thing);
    });
    borders.push(
      ...soldierAlerts(snap.military, (id) => {
        const thing = index.things.find((t) => t.kind === 'post' && t.id === id);
        if (thing) showThing(thing);
      }),
    );
    items.unshift(...borders.filter((a) => a.severity === 'danger'));
    items.unshift(
      ...cutOffAlerts(cutOffTiles(snap.logistics?.cutOff), () => {
        const tiles = cutOffTiles(snap.logistics?.cutOff);
        const at = tiles[cutOffCursor++ % tiles.length];
        const thing = at && index.at(at.col, at.row);
        if (thing) showThing(thing);
      }),
    );
    items.unshift(...armyAlerts(snap.rivals, names, (at) => renderer.lookAt(at.col, at.row)));
    items.unshift(...demandAlerts(snap.rivals, names, (line) => void send(line), openNeighbours));
    const raids = raidersAlerts(snap.raiders, raidersHost);
    items.unshift(...raids.filter((a) => a.severity === 'danger'));
    items.push(...raids.filter((a) => a.severity !== 'danger'));
    items.push(...borders.filter((a) => a.severity !== 'danger'));
    const idle = index.things.filter((t) => t.kind === 'building' && noSpace(t.info));
    if (idle.length > 0)
      items.push({
        id: 'no-planting-space',
        text: `${idle.length} ${idle.length === 1 ? 'forester has' : 'foresters have'} no space`,
        severity: 'warn',
        actionLabel: 'Show the forester',
        action: () => showThing(idle[0]!),
      });
    const ticksPerDay = snap.time?.ticksPerDay ?? 600;
    const tick = snap.time?.tick ?? 0;
    items.push(
      ...diggingAlerts(diggers(), (id) => {
        const thing = index.things.find((t) => t.kind === 'building' && t.id === id);
        if (thing) showThing(thing);
      }),
    );
    const open = index.things.flatMap((t) =>
      t.kind === 'building' && !isUnderConstruction(t) && !isClosed(t.info)
        ? [{ id: t.id, status: t.info.status, dugOut: isDugOut(t.info) }]
        : [],
    );
    // Buildings on lost land and dug-out ones have warnings of their own.
    stoppedTracker.update(
      open.filter((b) => b.status !== Status.LandLost && !b.dugOut),
      tick,
    );
    const stopped = stoppedTracker.stopped(tick, catalog.alerts.stoppedDays * ticksPerDay);
    const stoppedItem = stoppedAlert(stopped, open.length, statusText);
    if (stoppedItem)
      items.splice(stoppedItem.severity === 'danger' ? 0 : items.length, 0, {
        ...stoppedItem,
        actionLabel: 'Show the next stopped building',
        action: () => {
          const ids = stoppedTracker.stopped(snap.time?.tick ?? 0, catalog.alerts.stoppedDays * ticksPerDay);
          if (ids.length === 0) return;
          const pick = ids[stoppedCursor++ % ids.length]!;
          const thing = index.things.find((t) => t.kind === 'building' && t.id === pick.id);
          if (thing) showThing(thing);
        },
      });
    // The list shows all that is wrong now; the log and the sounds only tell news.
    const news = alertNews.update(items, storesUnsettled(stores, rules), tick, ticksPerDay);
    alertList.render(items, news);
    host.sound?.alerts(news);
    host.sound?.showing(items);
    const stoppedIds = new Set(stopped.map((x) => x.id));
    const pinOf = (t: Thing | null | undefined, text: string, severity: MinimapPin['severity']) =>
      t ? [{ col: t.col, row: t.row, text, severity }] : [];
    const { camp, band } = snap.raiders ?? {};
    pins = [
      ...(camp ? [{ col: camp.col, row: camp.row, text: CAMP, severity: 'danger' as const }] : []),
      ...(band && bandSeen(band)
        ? [{ col: band.atCol, row: band.atRow, text: 'Raiders', severity: 'danger' as const }]
        : []),
      ...(snap.rivals?.town?.armies ?? [])
        .filter((a) => a.inSight)
        .map((a) => ({
          col: a.col,
          row: a.row,
          text: 'The neighbours’ soldiers',
          severity: 'danger' as const,
        })),
      ...full.flatMap((d) =>
        pinOf(
          index.things.find((t) => t.kind === 'depot' && t.id === d.id),
          `${depotName(d)} full`,
          'warn',
        ),
      ),
      ...index.things.flatMap((t) => {
        if (t.kind === 'guardTower')
          return t.info.holding ? [] : pinOf(t, 'Guard tower without a guard: it claims no land', 'warn');
        if (t.kind === 'post') {
          const problem = postProblem(t.info, snap.military!);
          if (problem) return pinOf(t, `${buildingName(t.info.type)}: ${problem.text}`, problem.severity);
        }
        if (isLost(t)) return pinOf(t, OUTSIDE, 'danger');
        if (isCutOff(t)) return pinOf(t, CUT_OFF, 'danger');
        if (t.kind === 'house') return t.info.cold ? pinOf(t, 'Cold home', 'warn') : [];
        if (t.kind !== 'building') return [];
        if (noSpace(t.info)) return pinOf(t, 'Forester: no space to plant', 'warn');
        if (!isUnderConstruction(t) && isDugOut(t.info))
          return pinOf(t, `${buildingName(t.info.type)} dug out`, 'warn');
        return stoppedIds.has(t.id)
          ? pinOf(
              t,
              `${buildingName(t.info.type)}: ${buildingStatus(t.info)}`,
              stoppedItem?.severity ?? 'warn',
            )
          : [];
      }),
      ...(items.some((a) => a.id === 'hq-empty')
        ? pinOf(hqThing(), 'The headquarters is empty', 'danger')
        : []),
    ];
    for (const a of news) {
      const tone: MessageTone = a.severity === 'danger' ? 'danger' : 'warn';
      messages.add({
        day: today(),
        text: a.text,
        ...(a.detail ? { detail: a.detail } : {}),
        tone,
        ...(a.action ? { action: a.action } : {}),
        ...(a.actionLabel ? { actionLabel: a.actionLabel } : {}),
      });
    }
    if (news.length > 0) renderBuildBar();
  }

  // ---- Highlights -------------------------------------------------------
  let lastHighlights = '';
  function refreshHighlights(): void {
    const list: Highlight[] = [];
    // Mark construction sites on the ground. Finished buildings get no ground mark: the model shows them.
    for (const t of index.things)
      if (isUnderConstruction(t)) list.push({ col: t.col, row: t.row, style: 'site' });
    if (selected?.kind === 'depot') {
      const d = selected.info;
      list.push(...areaHighlights(d.col, d.row, d.radius, 'area', d.unserved, d.network));
    }
    // The land a guard tower holds, or would with a guard.
    const claims = snap.territory;
    if (selected?.kind === 'guardTower' && claims && !placing)
      for (const t of tilesAround(selected.col, selected.row, claims.towerRadius))
        list.push({ ...t, style: 'claim' });
    if (selected?.kind === 'post' && selected.info.type === 'watchtower' && snap.military && !placing)
      for (const t of tilesAround(selected.col, selected.row, snap.military.towerRadius))
        list.push({ ...t, style: 'claim' });
    // Where founding parties are going to build.
    for (const p of snap.trade?.parties ?? [])
      if (p.state !== 'returning') list.push({ col: p.col, row: p.row, style: 'site' });
    const trading = tradeHouseOf(selected);
    if (trading) {
      for (const id of trading.links) {
        const other = snap.trade?.houses.find((h) => h.id === id);
        if (other) list.push({ col: other.col, row: other.row, style: 'valid' });
      }
    }
    if (networkOpen && netTab === 'roads' && pickedWay && !placing)
      for (const t of wayTiles(pickedWay)) list.push({ ...t, style: 'route' });
    if (selected && !placing && !moving && selectedWay && isDetour(selectedWay))
      for (const t of cutOffTiles(selectedWay.tiles)) list.push({ ...t, style: 'route' });
    if (selected) list.push({ col: selected.col, row: selected.row, style: 'selected' });
    for (const x of squadMen()) list.push({ col: x.col, row: x.row, style: 'selected' });
    const seller = bartering ? merchantHere() : undefined;
    if (seller && !placing) list.push({ col: seller.col, row: seller.row, style: 'selected' });
    const home = visiting ? snap.rivals?.town : undefined;
    if (home && !placing) list.push({ col: home.col, row: home.row, style: 'selected' });
    if (squad.length > 0 && hover && !placing) list.push({ ...hover, style: 'valid' });
    // A selected building that works the map (prospector, woodcutter, mine): its reach.
    if (selected?.kind === 'building' && !placing) {
      const work = workOf(selected.info.type, catalog, resourceInfo, snap.knowledge);
      if (moving) {
        // Where the area's middle may go, and the area as it would be there.
        for (const t of tilesAround(moving.col, moving.row, moving.range)) list.push({ ...t, style: 'zone' });
        if (hover) {
          const ok = areaFits(moving, hover.col, hover.row);
          if (ok)
            for (const t of tilesAround(hover.col, hover.row, moving.reach))
              list.push({ ...t, style: 'ghost' });
          list.push({ ...hover, style: ok ? 'valid' : 'invalid' });
        }
      } else if (work && work.reach > 0) {
        const middle = selected.info.area ?? selected;
        for (const t of tilesAround(middle.col, middle.row, work.reach)) list.push({ ...t, style: 'ghost' });
        if (selected.info.area) list.push({ col: middle.col, row: middle.row, style: 'find' });
      }
    }
    if (marker && !selected && !placing) {
      list.push({ col: marker.col, row: marker.row, style: 'selected' });
    }
    // The headquarters goes inside the start zone: mark it while placing one.
    if (placing?.id === 'headquarters' && startZone && !index.founded)
      list.push(...startZoneHighlights(startZone));
    if (placing && hover) {
      // Every depot's area in its network's colour, depots being built, and a new depot's own area.
      const radius = blueprintRadius(placing, depotRadius);
      list.push(
        ...depotAreaHighlights(
          index.depots,
          snap.logistics?.building ?? [],
          radius === null ? null : { ...hover, radius, unserved: reachAt(hover.col, hover.row, radius) },
        ),
      );
      // The headquarters: the edge of the land it would claim, so the player sees what lies inside.
      if (placing.id === 'headquarters' && claims?.enabled) {
        const here = offsetToAxial(hover.col, hover.row);
        for (const t of tilesAround(hover.col, hover.row, claims.hqRadius))
          if (hexDistance(here, offsetToAxial(t.col, t.row)) === claims.hqRadius)
            list.push({ ...t, style: 'claim' });
      }
      // A trading post far away: the land it would claim.
      if (placing.house !== undefined && claims) {
        for (const t of tilesAround(hover.col, hover.row, claims.outpostRadius))
          list.push({ ...t, style: 'claim' });
      }
      // A guard tower: the land it would claim, and what the towers being built will.
      else if (kindOf(placing.id).claims !== undefined && claims) {
        for (const p of [hover, ...claims.towers.filter((p) => !p.built)])
          for (const t of tilesAround(p.col, p.row, claims.towerRadius)) list.push({ ...t, style: 'claim' });
      }
      // A building that works the map: its reach; a mine: the known finds it may go near.
      const work = SPECIAL_KINDS[placing.id]
        ? null
        : workOf(placing.id, catalog, resourceInfo, snap.knowledge);
      if (work && work.reach > 0 && radius === null) {
        for (const t of tilesAround(hover.col, hover.row, work.reach)) list.push({ ...t, style: 'ghost' });
      }
      if (work && work.gated.length > 0) {
        for (const f of findsOf(work.gated)) list.push({ col: f.col, row: f.row, style: 'find' });
      }
      const check = placementAt(hover.col, hover.row);
      list.push({ ...hover, style: check.ok ? 'valid' : 'invalid' });
      // The building itself, see-through, turned as it would stand.
      const facing = facingAt(hover.col, hover.row);
      renderer.setGhost(
        facing === null
          ? null
          : { type: kindOf(placing.id).art, col: hover.col, row: hover.row, rotation: facing },
      );
    } else if (hover && !moving) {
      list.push({ ...hover, style: 'hover' });
    }
    if (!placing || !hover) renderer.setGhost(null);
    const signature = list.map((h) => `${h.col},${h.row},${h.style},${h.network ?? ''}`).join(';');
    if (signature === lastHighlights) return;
    lastHighlights = signature;
    renderer.setHighlights(list);
  }

  /** Known finds of some deposit kinds, asked for once per knowledge version (empty until the answer is in). */
  function findsOf(kinds: readonly string[]): FindTile[] {
    const key = `${snap.knowledge?.version ?? 0}:${kinds.join(',')}`;
    if (finds.key !== key && findsAsked !== key) {
      findsAsked = key;
      void query<FindTile[]>('finds').then((all) => {
        if (findsAsked !== key) return;
        finds = { key, tiles: (all ?? []).filter((f) => kinds.includes(f.kind)) };
        refreshHighlights();
      });
    }
    return finds.key === key ? finds.tiles : [];
  }

  /** Open the panel of the marker stake on a tile, if the player knows a find there. */
  async function openMarker(col: number, row: number): Promise<void> {
    // A stake stands up from its tile, so a click on its top lands on the tile
    // behind it: try the clicked tile, then the tiles in front (towards the camera), then the rest.
    const tiles = [{ col, row }, ...tilesAround(col, row, 1).filter((t) => t.col !== col || t.row !== row)];
    tiles.sort((a, b) =>
      a.col === col && a.row === row ? -1 : b.col === col && b.row === row ? 1 : b.row - a.row,
    );
    let at: FindAt | null = null;
    for (const t of tiles) {
      at = await query<FindAt>(`find-at ${t.col} ${t.row}`);
      if (at?.state === 'find') break;
    }
    if (selected || placing || bartering || visiting) return;
    marker = at && at.state === 'find' ? at : null;
    lastInfo = '';
    renderInfo();
    refreshHighlights();
  }

  /**
   * Tiles a new depot here would not serve, from the simulation; empty while
   * the answer is on its way. Forgotten with the rules' answers.
   */
  function reachAt(col: number, row: number, radius: number): readonly number[] {
    const k = depotReachQuery(col, row, radius);
    const known = reaches.get(k);
    if (known) return known;
    if (!verdictsAsked.has(k)) {
      const asked = query<number[]>(k).then((v) => {
        if (verdictsAsked.get(k) !== asked) return;
        reaches.set(k, v ?? []);
        if (placing && hover) refreshHighlights();
      });
      verdictsAsked.set(k, asked);
    }
    return [];
  }

  /** Ask the simulation's build rules about a tile once; resolves when the answer is in. */
  function askRules(blueprint: Blueprint, col: number, row: number): Promise<void> {
    const k = canBuildQuery(blueprint, col, row, rotation);
    let asked = verdictsAsked.get(k);
    if (!asked) {
      asked = query<{ reason: string | null; rotation?: number }>(k).then((v) => {
        // An answer for a map that changed meanwhile is stale: ask again next time.
        if (verdictsAsked.get(k) !== asked) return;
        verdicts.set(k, v ? v.reason : 'off-map');
        facings.set(k, v?.rotation ?? -1);
        if (placing && hover && canBuildQuery(placing, hover.col, hover.row, rotation) === k) onHover();
      });
      verdictsAsked.set(k, asked);
    }
    return asked;
  }
  /**
   * The rotation a building placed here would stand in: the player's turn, or
   * the one World picks (null while the answer is on its way or no door fits).
   */
  function facingAt(col: number, row: number): number | null {
    if (rotation !== null) return rotation;
    const f = facings.get(canBuildQuery(placing!, col, row, rotation));
    return f === undefined || f < 0 ? null : f;
  }
  /** Turn what the player is placing one step: clockwise, or anticlockwise with `back`. */
  function turn(back: boolean): void {
    const from = rotation ?? (hover ? facingAt(hover.col, hover.row) : null) ?? 0;
    rotation = (from + (back ? 1 : ROTATIONS - 1)) % ROTATIONS;
    host.sound?.play('rotate');
    onHover();
  }
  /** Ways from a trade house to where a party could build, by query; cleared like the verdicts. */
  const routes = new Map<string, Promise<PostRoute | null>>();
  const routesFound = new Map<string, PostRoute>();
  const routeKey = (house: number, col: number, row: number) => `can-found ${house} ${col} ${row}`;
  function routeTo(house: number, col: number, row: number): Promise<PostRoute | null> {
    const k = routeKey(house, col, row);
    let asked = routes.get(k);
    if (!asked) {
      asked = query<PostRoute>(k).then((v) => {
        if (v && routes.get(k) === asked) routesFound.set(k, v);
        if (placing && hover?.col === col && hover.row === row) onHover();
        return v;
      });
      routes.set(k, asked);
    }
    return asked;
  }
  let routeTimer = 0;
  /** The way the timer is about, so that redrawing the same hover doesn't put it off. */
  let routeWaiting = '';
  /** The way there, asked for once the pointer rests: a far search takes the simulation a moment. */
  function routeAt(house: number, col: number, row: number): PostRoute | undefined {
    const k = routeKey(house, col, row);
    const known = routesFound.get(k);
    if (known || k === routeWaiting) return known;
    clearTimeout(routeTimer);
    routeWaiting = k;
    routeTimer = window.setTimeout(() => {
      routeWaiting = '';
      if (hover?.col === col && hover.row === row) void routeTo(house, col, row);
    }, 150);
    return undefined;
  }
  function placementAt(col: number, row: number) {
    const k = canBuildQuery(placing!, col, row, rotation);
    if (!verdicts.has(k)) void askRules(placing!, col, row);
    return placementVerdict(verdicts.get(k));
  }

  /**
   * Place the current blueprint on a tile, waiting for the rules' answer if it
   * is still on its way. The simulation checks the command again when it runs.
   */
  async function placeAt(col: number, row: number, keepTool: boolean): Promise<void> {
    const blueprint = placing;
    if (!blueprint) return;
    const k = canBuildQuery(blueprint, col, row, rotation);
    // An answer can go stale on its way if the map changes; then ask again.
    for (let tries = 0; tries < 3 && !verdicts.has(k); tries++) await askRules(blueprint, col, row);
    // The player may have picked another tool meanwhile.
    if (placing !== blueprint) return;
    const check = placementVerdict(verdicts.get(k));
    if (!check.ok) {
      refuse(check.reason);
      return;
    }
    if (blueprint.house !== undefined) {
      const route = await routeTo(blueprint.house, col, row);
      if (placing !== blueprint) return;
      if (!route?.ok) {
        refuse(reasonText(route?.reason ?? 'no-way'));
        return;
      }
    }
    void send(placeCommand(blueprint, col, row, rotation)).then((r) => {
      if (r.ok) host.sound?.play('place');
    });
    // Shift keeps the tool for placing more; the HQ is placed once.
    if (!keepTool || kindOf(blueprint.id).once) stopPlacing();
  }

  // ---- Pointer ----------------------------------------------------------
  let down: { x: number; y: number; button: number } | null = null;
  let pointer = { x: 0, y: 0 };
  let hoverQueued = false;
  /** False once the pointer left the map (for a panel, the build bar, another window). */
  let pointerOnMap = false;

  function onHover(): void {
    hoverQueued = false;
    const rect = canvas.getBoundingClientRect();
    hover = pointerOnMap ? renderer.pickTile(pointer.x - rect.left, pointer.y - rect.top) : null;
    if (placing && hover) {
      const { house } = placing;
      const ground = placementAt(hover.col, hover.row);
      const route = house !== undefined && ground.ok ? routeAt(house, hover.col, hover.row) : undefined;
      const check = route && !route.ok ? placementVerdict(route.reason) : ground;
      const radius = blueprintRadius(placing, depotRadius);
      // A depot says what it does to the networks: the coloured areas show the same.
      const joins = kindOf(placing.id).addOn ? depotJoined(index.depots, hover.col, hover.row) : null;
      const note =
        radius !== null && kindOf(placing.id).rule === 'depot'
          ? ` · ${networkNote(
              networksTouched(index.depots, hover.col, hover.row, radius),
              touchesPlanned(snap.logistics?.building ?? [], hover.col, hover.row, radius),
              netName,
            )}${house !== undefined ? ` · ${routeText(route, snap.time?.ticksPerDay ?? 600)}` : ''}`
          : joins
            ? ` · joins ${depotName(joins)}`
            : '';
      const turnKey = host.keyName('rotate');
      tip.textContent = check.ok
        ? `${blueprintName(placing)}${note}: click to place · ${turnKey} to turn · right-click to stop`
        : `${blueprintName(placing)}: ${check.reason}${
            rotation !== null && check.reason === reasonText('no-door') ? ` · ${turnKey} to turn` : ''
          }`;
      tip.className = `ff-tip ${check.ok ? 'ok' : 'bad'}`;
      tip.hidden = false;
      if (radius === null) {
        tip.style.left = `${Math.min(pointer.x + 16, window.innerWidth - 300)}px`;
        tip.style.top = `${pointer.y + 18}px`;
      } else placeTipOutside(hover, radius, rect);
    } else if (linking !== null && hover) {
      const other = tradeHouseOf(index.at(hover.col, hover.row));
      const ok = other !== undefined && other.id !== linking;
      tip.textContent = ok
        ? 'Click to link these trading posts'
        : 'Click another trading post to link it · Esc to stop';
      tip.className = `ff-tip ${ok ? 'ok' : 'bad'}`;
      tip.style.left = `${Math.min(pointer.x + 16, window.innerWidth - 300)}px`;
      tip.style.top = `${pointer.y + 18}px`;
      tip.hidden = false;
    } else if (moving && hover) {
      const ok = areaFits(moving, hover.col, hover.row);
      const what = ok ? surveyAt(moving, hover.col, hover.row) : null;
      tip.textContent = ok
        ? `${areaName(moving.kind)}${what ? `: ${surveyText(what)}` : ''} · click to move it here · Esc to stop`
        : `Too far: at most ${moving.range} tiles from the building · Esc to stop`;
      tip.className = `ff-tip ${ok ? 'ok' : 'bad'}`;
      tip.style.left = `${Math.min(pointer.x + 16, window.innerWidth - 300)}px`;
      tip.style.top = `${pointer.y + 18}px`;
      tip.hidden = false;
    } else if (squad.length > 0 && hover && snap.military && !box) {
      tip.textContent = targetText(squadTarget(hover));
      tip.className = 'ff-tip ok';
      tip.style.left = `${Math.min(pointer.x + 16, window.innerWidth - 300)}px`;
      tip.style.top = `${pointer.y + 18}px`;
      tip.hidden = false;
    } else if (hover && !placing && neighbourAt(snap.rivals, hover)) {
      tip.textContent = neighbourName(neighbourAt(snap.rivals, hover)!, buildingName);
      tip.className = 'ff-tip';
      tip.style.left = `${Math.min(pointer.x + 16, window.innerWidth - 300)}px`;
      tip.style.top = `${pointer.y + 18}px`;
      tip.hidden = false;
    } else {
      tip.hidden = true;
    }
    refreshHighlights();
  }

  function squadTarget(at: { col: number; row: number }) {
    const thing = index.at(at.col, at.row);
    const post =
      thing?.kind === 'post' && thing.info.built
        ? { id: thing.id, name: buildingName(thing.info.type) }
        : undefined;
    return targetAt(at, snap.raiders, post, snap.rivals);
  }

  /** Shift and drag: the box drawn around soldiers, from where it began. */
  let box: { x: number; y: number } | null = null;
  function drawBox(e: PointerEvent): void {
    if (!box) return;
    boxEl.hidden = false;
    boxEl.style.left = `${Math.min(box.x, e.clientX)}px`;
    boxEl.style.top = `${Math.min(box.y, e.clientY)}px`;
    boxEl.style.width = `${Math.abs(e.clientX - box.x)}px`;
    boxEl.style.height = `${Math.abs(e.clientY - box.y)}px`;
  }
  /** Everyone outside whose tile shows inside the box. */
  function takeBox(from: { x: number; y: number }, to: PointerEvent): void {
    const rect = canvas.getBoundingClientRect();
    const [x0, x1] = [Math.min(from.x, to.clientX), Math.max(from.x, to.clientX)];
    const [y0, y1] = [Math.min(from.y, to.clientY), Math.max(from.y, to.clientY)];
    const inside = (snap.military?.men ?? []).filter((x) => {
      const p = x.duty === undefined ? null : renderer.tileToScreen(x.col, x.row);
      if (!p) return false;
      const [x2, y2] = [rect.left + p.x, rect.top + p.y];
      return x2 >= x0 && x2 <= x1 && y2 >= y0 && y2 <= y1;
    });
    if (inside.length > 0) selectSquad(inside.map((x) => x.id));
    else say('No soldiers outside a building in there');
  }

  /**
   * Put the tip next to the area under the pointer instead of on it: below the
   * area if it fits above the build bar, else above it, else by the pointer.
   */
  function placeTipOutside(at: { col: number; row: number }, radius: number, rect: DOMRect): void {
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const below = renderer.tileToScreen(at.col, at.row + radius + 1);
    const above = renderer.tileToScreen(at.col, at.row - radius - 1);
    const bottomLimit = window.innerHeight - 90;
    let y = pointer.y + 18;
    if (below && rect.top + below.y + h < bottomLimit) y = rect.top + below.y;
    else if (above && rect.top + above.y - h > 60) y = rect.top + above.y - h;
    const x = Math.max(8, Math.min(pointer.x - w / 2, window.innerWidth - w - 8));
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  const queueHover = () => {
    if (!hoverQueued) {
      hoverQueued = true;
      requestAnimationFrame(onHover);
    }
  };
  canvas.addEventListener('pointermove', (e) => {
    pointer = { x: e.clientX, y: e.clientY };
    pointerOnMap = true;
    queueHover();
  });
  // Zooming moves the map under a still pointer.
  canvas.addEventListener('wheel', queueHover, { passive: true });
  canvas.addEventListener('pointerleave', () => {
    pointerOnMap = false;
    hover = null;
    tip.hidden = true;
    refreshHighlights();
  });
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, button: e.button };
    if (e.shiftKey && e.button === 0 && !placing && !moving && linking === null && snap.military?.soldiers) {
      box = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    }
  });
  canvas.addEventListener('pointermove', drawBox);
  canvas.addEventListener('pointercancel', () => {
    box = null;
    boxEl.hidden = true;
  });
  canvas.addEventListener('pointerup', (e) => {
    const start = down;
    down = null;
    const from = box;
    box = null;
    boxEl.hidden = true;
    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > CLICK_SLOP) {
      takeBox(from, e);
      return;
    }
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_SLOP) return;
    const rect = canvas.getBoundingClientRect();
    const tile = renderer.pickTile(e.clientX - rect.left, e.clientY - rect.top);
    if (start.button === 2) {
      if (linking !== null) stopLinking();
      else if (moving) stopMoving();
      else if (placing) stopPlacing();
      else if (squad.length > 0 && tile) void send(orderLine(squadTarget(tile), squad));
      else select(null);
      return;
    }
    if (start.button !== 0 || !tile) return;
    if (linking !== null) {
      const from = linking;
      const to = tradeHouseOf(index.at(tile.col, tile.row));
      stopLinking();
      if (to && to.id !== from) void send(`trade-link ${from} ${to.id}`);
      else say('Not linked: click another trading post');
      return;
    }
    if (moving) {
      if (!areaFits(moving, tile.col, tile.row)) {
        say(`Too far: at most ${moving.range} tiles from the building`);
        return;
      }
      const { id } = moving;
      stopMoving();
      void send(`work-area ${id} ${tile.col} ${tile.row}`).then(() => pollDetail());
      return;
    }
    if (placing) {
      void placeAt(tile.col, tile.row, e.shiftKey);
      return;
    }
    const thing = index.at(tile.col, tile.row) ?? null;
    const men = thing ? [] : soldiersAt(snap.military, tile);
    if (men.length > 0) {
      selectSquad(
        men.map((x) => x.id),
        e.shiftKey,
      );
      return;
    }
    // The merchant and their donkey take more than one tile.
    const seller = thing ? undefined : merchantHere();
    if (
      seller &&
      hexDistance(offsetToAxial(tile.col, tile.row), offsetToAxial(seller.col, seller.row)) <= 1
    ) {
      openMerchant();
      host.sound?.play('click');
      return;
    }
    if (!thing && neighbourAt(snap.rivals, tile)) {
      openNeighbours();
      host.sound?.play('click');
      return;
    }
    select(thing);
    if (thing) host.sound?.play('click');
    // Nothing built there: maybe a marker stake.
    if (!thing) void openMarker(tile.col, tile.row);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    // Escape goes through cancel(), which the game shell calls before it opens its menu.
    if (host.isKey('pause', e) && !e.repeat) {
      e.preventDefault();
      togglePause();
    } else if (host.isKey('stats', e)) {
      e.preventDefault();
      toggleStats();
    } else if (host.isKey('buildings', e)) {
      toggleBuildings();
    } else if (host.isKey('keys', e)) {
      e.preventDefault();
      if (keySheet.isOpen()) keySheet.close();
      else keySheet.open(host.keyList?.() ?? []);
    } else if (host.isKey('messages', e)) {
      toggleMessages();
    } else if (host.isKey('minimap', e)) {
      minimap.toggle();
    } else if (host.isKey('build', e)) {
      togglePalette();
    } else if (!palette.hidden && /^[1-9]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (!pickTab(Number(e.key))) return;
      e.preventDefault();
    } else if (host.isKey('network', e)) {
      toggleNetwork();
    } else if (host.isKey('minerals', e) && snap.knowledge?.hiddenDeposits) {
      toggleMinerals();
    } else if (host.isKey('rotate', e) && placing) {
      // Turning has a sound of its own.
      return turn(e.shiftKey);
    } else if (host.isKey('stock', e) && selected?.kind === 'depot') {
      setTab(infoTab === 'storage' ? 'general' : 'storage');
    } else return;
    // A key does what a button does, so it sounds like one.
    if (!e.repeat) host.sound?.play('click');
  });

  // ---- Selection panel --------------------------------------------------
  let detail: Record<string, unknown> | null = null;
  /** The way porters walk to what is selected; null while unknown, or if there is none. */
  let selectedWay: (Way & { tiles: number[] }) | null = null;
  let confirmRemove = false;

  function startLinking(house: number): void {
    linking = house;
    stopPlacing();
    say('Click the trading post to link with');
  }
  function stopLinking(): void {
    linking = null;
    tip.hidden = true;
  }

  /** Let the player pick a new middle for a building's work area on the map. */
  function startMoving(area: MovingArea): void {
    stopPlacing();
    stopLinking();
    areaSurveys.clear();
    moving = area;
    lastInfo = '';
    renderInfo();
    refreshHighlights();
  }
  function stopMoving(): void {
    moving = null;
    tip.hidden = true;
    lastInfo = '';
    renderInfo();
    refreshHighlights();
  }
  /** What lies around a tile for the area being moved; null while the answer is on its way. */
  function surveyAt(area: MovingArea, col: number, row: number): AreaSurvey | null {
    const k = `resource ${area.resource} ${col} ${row}`;
    if (!areaSurveys.has(k)) {
      areaSurveys.set(k, null);
      void query<AreaSurvey>(k).then((v) => {
        areaSurveys.set(k, v);
        if (moving === area) onHover();
      });
    }
    return areaSurveys.get(k) ?? null;
  }

  function select(thing: Thing | null): void {
    if (moving) stopMoving();
    const selected0 = selected;
    selected = thing;
    marker = null;
    squad = [];
    bartering = false;
    visiting = false;
    if (thing?.kind !== selected0?.kind || !tabsOf(thing).includes(infoTab)) infoTab = 'general';
    detail = null;
    selectedWay = null;
    confirmRemove = false;
    lastInfo = '';
    renderInfo();
    renderStock();
    refreshHighlights();
    void pollDetail();
    void pollWay();
  }

  /** Ask for the way to what is selected: paths wear, and what is built or torn down moves it. */
  async function pollWay(): Promise<void> {
    const thing = selected;
    if (!thing) return;
    const way = await query<typeof selectedWay>(`way ${thing.col} ${thing.row}`);
    if (selected?.kind !== thing.kind || selected.col !== thing.col || selected.row !== thing.row) return;
    selectedWay = way;
    renderInfo();
    refreshHighlights();
  }

  async function pollDetail(): Promise<void> {
    const trading = tradeHouseOf(selected);
    if (trading) {
      const { id, network: n } = trading;
      const gathers = snap.trade?.parties?.some((p) => p.house === id && p.state === 'gathering');
      const [houses, balance, waits, partyWaits] = await Promise.all([
        query<{ id: number; doorstep: Record<string, number> }[]>('trade-houses'),
        query<TradeLine[]>(`trade-balance ${n}`),
        query<TradeWait[]>(`trade-waits ${n}`),
        gathers ? query<SiteWait[]>(`site-waits ${trading.col} ${trading.row}`) : null,
      ]);
      if (tradeHouseOf(selected)?.id === id) {
        detail = {
          doorstep: houses?.find((h) => h.id === id)?.doorstep ?? {},
          balance: balance ?? [],
          waits: waits ?? [],
          partyWaits: partyWaits ?? [],
        };
        renderInfo();
      }
      return;
    }
    if (!selected && marker) return refreshMarker();
    if (selected?.kind === 'site') {
      const { site, col, row: r } = selected.info;
      const waits = await query<SiteWait[]>(`site-waits ${col} ${r}`);
      if (selected?.kind === 'site' && selected.info.site === site) {
        detail = { siteWaits: waits ?? [] };
        renderInfo();
      }
      return;
    }
    if (selected?.kind !== 'building') return;
    const id = selected.id;
    const { col, row: r, type } = selected.info;
    const res = resourceOfType(type, catalog, resourceInfo);
    const middle = selected.info.area ?? { col, row: r };
    const [value, stats, area, survey, networks, siteWaits] = await Promise.all([
      query<Record<string, unknown>>(`building ${id}`),
      infoTab === 'stats' ? query<BuildingStats>(`building-stats ${id}`) : null,
      res?.kind === 'prospect' ? query<ProspectArea>(`prospect-area ${col} ${r} ${res.reach}`) : null,
      res && res.kind !== 'prospect' && res.kind !== 'terrain'
        ? query<AreaSurvey>(`resource ${res.name} ${middle.col} ${middle.row}`)
        : null,
      selected.info.status === Status.AtMax ? query<NetworkLines[]>('networks') : null,
      selected.info.construction !== undefined || lacksGoods(selected.info.status)
        ? query<SiteWait[]>(`site-waits ${col} ${r}`)
        : null,
    ]);
    if (selected?.kind === 'building' && selected.id === id) {
      // Not `area`: that is the building's own work area in the `building` answer.
      const extra = {
        ...(area ? { prospect: area } : {}),
        ...(survey ? { survey } : {}),
        ...(networks ? { networks } : {}),
        ...(siteWaits ? { siteWaits } : {}),
      };
      // On the Statistics tab, `stats: null` means the query answered nothing (not "still loading").
      detail = value && infoTab === 'stats' ? { ...value, ...extra, stats } : value && { ...value, ...extra };
      renderInfo();
    }
  }

  /** Ask again what the open marker shows (its survey moves on). */
  async function refreshMarker(): Promise<void> {
    const at = marker;
    if (!at) return;
    const now = await query<FindAt>(`find-at ${at.col} ${at.row}`);
    if (marker !== at) return;
    marker = now && now.state === 'find' ? now : null;
    renderInfo();
    refreshHighlights();
  }

  /** Has a finished building stopped because goods it asked for aren't there? */
  const lacksGoods = (status: number): boolean =>
    status === Status.NoTools || status === Status.WaitingForInputs || status === Status.WaitingForFood;

  /** A building's status in words: a prospector's hut with nothing left to search says so. */
  const buildingStatus = (b: { type: string; status: number; digsLeft?: number }) =>
    b.status === Status.NoResource && resourceOfType(b.type, catalog, resourceInfo)?.kind === 'prospect'
      ? 'Area searched'
      : noSpace(b)
        ? 'No space to plant'
        : b.status === Status.NoResource && b.digsLeft === 0
          ? 'Deposit used up'
          : statusText(b.status);
  /** A forester with no free tile left in its area. */
  function noSpace(b: { type: string; status: number }): boolean {
    return b.status === Status.NoResource && resourceOfType(b.type, catalog, resourceInfo)?.kind === 'plant';
  }
  /** Whether a building type is a builders' hut: its workers are builders kept ready. */
  const isHut = (type: string) => catalog.buildings.find((b) => b.id === type)?.builders === true;

  /** A gatherer's area: what is in it, and the buttons that move it. */
  const areaRows = (b: {
    id: number;
    type: string;
    col: number;
    row: number;
    area?: Offset;
    digsLeft?: number;
  }): Node[] => {
    const res = resourceOfType(b.type, catalog, resourceInfo);
    if (!res) return [];
    const survey = detail?.['survey'] as AreaSurvey | undefined;
    const range = res.areaRange ?? 0;
    const label = range > 0 ? areaName(res.kind) : 'Left in reach';
    const out: Node[] = [];
    if (b.digsLeft !== undefined) out.push(row(label, digText(b.digsLeft)));
    else if (survey) out.push(row(label, range > 0 ? surveyText(survey) : String(survey.left)));
    if (range === 0) return out;
    const move = el(
      'button',
      { title: `Pick a new middle on the map, up to ${range} tiles from the building` },
      moving ? 'Click the map…' : `Move ${areaName(res.kind).toLowerCase()}`,
    );
    move.onclick = () =>
      moving
        ? stopMoving()
        : startMoving({
            id: b.id,
            col: b.col,
            row: b.row,
            resource: res.name,
            kind: res.kind,
            reach: res.reach,
            range,
          });
    const actions = el('div', { class: 'actions area-actions' }, move);
    if (b.area)
      actions.append(
        button(
          'Back to the building',
          `work-area ${b.id} ${b.col} ${b.row}`,
          'Work around the building again',
        ),
      );
    out.push(actions);
    return out;
  };

  /** The selected thing's picture under the panel's title. */
  const picture = (t: Thing | string) => {
    const id = typeof t === 'string' ? t : thingKind(t);
    return el('div', { class: 'info-pic' }, icon(kindOf(id).picture ?? id, buildingName(id), 'ff-info-pic'));
  };
  const row = (label: string, ...value: (Node | string)[]) =>
    el('div', { class: 'row' }, el('span', { class: 'label' }, label), el('span', {}, ...value));
  const button = (label: string, line: string, title = '') => {
    const b = el('button', { title }, label);
    b.onclick = () => void send(line);
    return b;
  };
  const callOut = (ids: readonly number[], title: string) => {
    const b = el('button', { title }, 'Select soldiers');
    b.onclick = () => selectSquad(ids);
    return b;
  };
  /** A setting just picked, until the game has it: a paused game takes orders only once it runs again, at `tick`. */
  let chosenStance: { post: number; stance: Stance; tick: number } | null = null;
  const stanceOf = (p: { id: number; stance: Stance }): Stance =>
    chosenStance?.post === p.id ? chosenStance.stance : p.stance;
  /** Who leaves a barracks or tower when raiders come near. */
  const stanceSelect = (p: { id: number; stance: Stance }) => {
    const select = el('select', { 'aria-label': 'Who goes out when raiders come near' });
    for (const [id, name] of STANCE_NAMES) select.append(el('option', { value: id }, name));
    select.value = stanceOf(p);
    select.onchange = () => {
      const mine = { post: p.id, stance: select.value as Stance, tick: Infinity };
      chosenStance = mine;
      void send(`stance ${p.id} ${select.value}`).then((r) => {
        if (r.ok) mine.tick = (r.value as { tick?: number } | undefined)?.tick ?? Infinity;
        else if (chosenStance === mine) chosenStance = null;
        renderInfo();
      });
      renderInfo();
    };
    return select;
  };
  /** Numbers set with + and −, until the game has them. */
  const wishes = createWishes(
    async (line) => {
      const r = await send(line);
      return r.ok ? ((r.value as { tick?: number } | undefined)?.tick ?? 0) : null;
    },
    () => renderInfo(),
  );
  /**
   * − and + around a number the player sets. `line`: the console line that sets
   * it, without the number. `have`: how many there are now. `next`: where a
   * step goes, if not just one up or down.
   */
  const stepper = (
    line: string,
    now: number,
    min: number,
    max: number,
    have?: number,
    next = (from: number, by: number) => from + by,
  ) => {
    const value = wishes.of(line, now);
    const step = (label: string, by: number) => {
      const to = next(value, by);
      const b = el('button', to === value || to < min || to > max ? { disabled: true } : {}, label);
      b.onclick = () => wishes.set(line, to);
      return b;
    };
    return el(
      'span',
      { class: 'stepper' },
      step('−', -1),
      el('b', {}, have === undefined ? String(value) : `${have} / ${value}`),
      step('+', 1),
    );
  };
  const goodsList = (goods: Record<string, number> | undefined): Node | string => {
    const entries = Object.entries(goods ?? {}).filter(([, n]) => n > 0);
    return entries.length === 0
      ? '—'
      : el('span', { class: 'goods' }, ...entries.map(([g, n]) => goodAmount(g, n)));
  };
  /** `warn`: the first button says what is lost too. */
  const removeButton = (line: string, what: string, warn = false) => {
    const b = el(
      'button',
      { class: 'danger', ...(warn ? { title: what } : {}) },
      confirmRemove ? `Really remove? ${what}` : 'Remove',
    );
    b.onclick = () => {
      if (!confirmRemove) {
        confirmRemove = true;
        lastInfo = '';
        renderInfo();
        return;
      }
      void send(line);
      select(null);
    };
    return b;
  };

  /** A recipe in words: what it makes ("Flour"), or its id if it makes nothing known. */
  const recipeName = (type: string, recipe: string): string => {
    const r = catalog.recipes(type).find((x) => x.id === recipe);
    const out = r?.outputs[0]?.good;
    return out ? goodName(out) : capital(recipe.replace(/-/g, ' '));
  };
  /** A ration tier's name ("Simple meal"), from the mods. */
  const tierName = (id: string) => catalog.rationTiers.find((t) => t.id === id)?.name ?? capital(id);
  /** A milestone id without its kind, in words: "rank-hamlet" → "Hamlet". */
  const milestoneWord = (m: string) => capital(m.replace(/^(rank|charter)-/, '').replace(/-/g, ' '));
  /** A milestone an upgrade waits for, in words: "Level 2 needs the Founding charter". */
  const waitsFor = (milestone: string | undefined, level: number): { waits?: string } => {
    if (!milestone) return {};
    const tier = snap.charter?.tiers.find((x) => `charter-${x.id}` === milestone);
    const what = tier
      ? `the ${tier.name}`
      : milestoneText(eraName(eras, milestone), milestone).replace(/^Needs /, '');
    return { waits: `Level ${level} needs ${what}` };
  };
  /** Where a good comes from in a network: its workshops there, and trade houses. */
  const sourcesIn = (network: number, good: string): string => {
    const counts = new Map<string, number>();
    for (const b of snap.production?.buildings ?? []) {
      if (b.construction !== undefined || !catalog.makes(b.type).includes(good)) continue;
      if (networkAt(b.col, b.row) !== network) continue;
      counts.set(b.type, (counts.get(b.type) ?? 0) + 1);
    }
    const parts = [...counts].map(([type, n]) => `${buildingName(type)}${n > 1 ? ` ×${n}` : ''}`);
    if ((snap.trade?.houses ?? []).some((h) => h.network === network)) parts.push('trading posts');
    return parts.join(', ');
  };
  /** A panel's upgrade rows and button, with this panel's row and button makers. */
  const upgradeParts = (u: UpgradeInfo) =>
    upgradeSection(u, { row, goodAmount, goodNamed, goodName, button });
  /** A network's goods, stored and on their way into its depots. */
  const networkStock = (network: number): Record<string, number> | undefined => {
    const depots = (snap.logistics?.depots ?? []).filter((d) => d.network === network);
    if (network < 0 || depots.length === 0) return undefined;
    const out: Record<string, number> = {};
    for (const d of depots)
      for (const src of [d.stock, d.incoming])
        for (const [g, n] of Object.entries(src)) out[g] = (out[g] ?? 0) + n;
    return out;
  };
  /** The network of the first depot whose area covers a tile, or -1. */
  const networkAt = (col: number, r: number): number => {
    const at = offsetToAxial(col, r);
    const d = (snap.logistics?.depots ?? []).find(
      (x) => hexDistance(at, offsetToAxial(x.col, x.row)) <= x.radius,
    );
    return d ? d.network : -1;
  };

  /** After the porters stepper: that a depot has fewer porters than it wants. */
  const porterShort = (d: DepotSnapshot): HTMLElement =>
    d.granted < d.wanted && !onlyLent(snap.logistics?.first, d)
      ? el('span', { class: 'warn' }, ' short of settlers')
      : el('span', {});

  /** Under the porters stepper: porters lent for a building marked First. */
  const lentRows = (d: DepotSnapshot): Node[] =>
    lentNotes(snap.logistics?.first, d, snap.logistics?.depots ?? [], nameAt).map((n) =>
      el('div', { class: 'dim' }, n.text),
    );

  /** After the porters stepper: how many are out fetching from a neighbouring depot. */
  const porterFetching = (d: { fetching?: number }): HTMLElement =>
    d.fetching ? el('span', { class: 'dim' }, ` ${d.fetching} fetching from a neighbour`) : el('span', {});

  /**
   * A network's settlers, and a button that walks one free settler over from
   * the network with the most free ones: e.g. to start or revive an outpost.
   */
  const settlersRow = (network: number): Node[] => {
    const nets = snap.population?.networks ?? [];
    const here = nets.find((p) => p.network === network);
    if (!here) return [];
    const room = here.capacity - here.pop - here.incoming;
    let from: (typeof nets)[number] | undefined;
    for (const p of nets) if (p.network >= 0 && p.network !== network && p.free > (from?.free ?? 0)) from = p;
    const move =
      room > 0 && from
        ? button(
            'Move 1 here',
            `migrate ${from.network} ${network} 1`,
            `A free settler walks over from ${netName(from.network)} (${from.free} free there)`,
          )
        : el(
            'button',
            {
              disabled: true,
              title: room > 0 ? 'No free settlers elsewhere' : 'No free homes or bunks here',
            },
            'Move 1 here',
          );
    return [
      row(
        'Settlers',
        `${here.pop} / ${here.capacity}`,
        here.incoming > 0 ? el('span', { class: 'dim' }, ` +${here.incoming} on the way `) : ' ',
        move,
      ),
    ];
  };

  /** What stands on a tile, by name: "Watchtower". */
  const nameAt = (col: number, r: number): string => {
    const t = index.at(col, r);
    if (!t) return 'a building';
    return t.kind === 'depot' ? depotName(t.info) : buildingName(thingKind(t));
  };

  /** Normal or First: whether porters serve a building or site before the others. */
  const firstRows = (t: Thing): Node[] => {
    const first = snap.logistics?.first;
    // Depots have a priority of their own, and the HQ's quarters are the HQ.
    if (!first || first.max === 0 || t.kind === 'depot' || t.kind === 'tradeHouse') return [];
    if (t.kind === 'house' && t.info.quarters) return [];
    const on = isFirst(first, t);
    const full = !on && first.sites.length >= first.max;
    const choice = (label: string, active: boolean, line: string, title: string, disabled = false) => {
      const b = button(label, line, title);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(active));
      if (active) b.classList.add('active');
      b.disabled = disabled;
      return b;
    };
    const line = `first ${t.col} ${t.row}`;
    const note = firstNote(first, t, snap.logistics?.depots ?? []);
    return [
      row(
        'Supply',
        el(
          'span',
          { class: 'choice', role: 'radiogroup', 'aria-label': 'Supply' },
          choice('Normal', !on, `${line} off`, 'Porters bring its goods in turn, the oldest request first'),
          choice(
            'First',
            on,
            `${line} on`,
            `Porters bring its goods right after food, weapons and armour. Everything else in the area waits longer. ${first.max} at most`,
            full,
          ),
        ),
        el('span', { class: 'dim', title: 'Marks in use' }, ` ${first.sites.length} of ${first.max}`),
      ),
      ...(full
        ? [
            el(
              'div',
              { class: 'first-taken' },
              'First is taken by ',
              ...first.sites.flatMap((s, i) => {
                const b = el('button', { title: 'Show it' }, nameAt(s.col, s.row));
                b.onclick = () => {
                  const other = index.at(s.col, s.row);
                  if (other) showThing(other);
                };
                return i > 0 ? [' ', b] : [b];
              }),
            ),
          ]
        : []),
      ...(note ? [el('div', { class: note.warn ? 'warn' : 'dim' }, note.text)] : []),
    ];
  };

  /** What a building or site waits for, a line per good and reason. */
  const waitRows = (waits: readonly SiteWait[]): HTMLElement[] =>
    waits.map((w) => el('div', { class: w.why === 'coming' ? 'dim' : 'warn' }, siteWaitText(w, goodName)));

  /** Progress, materials and builders of a construction site. */
  const siteRows = (
    construction: number,
    materials: Record<string, { have: number; need: number }> | undefined,
    builders: number | undefined,
  ): Node[] => {
    const list = Object.entries(materials ?? {});
    // Builders work only as far as the goods on site allow (the share delivered).
    const need = list.reduce((a, [, m]) => a + m.need, 0);
    const have = list.reduce((a, [, m]) => a + m.have, 0);
    const stalled = need > 0 && have < need && construction >= Math.floor((100 * have) / need);
    return [
      row('Building', el('progress', { max: 100, value: construction }), ` ${construction}%`),
      row('Materials', materialsList(materials, { goodAmount })),
      ...waitRows((detail?.['siteWaits'] as SiteWait[] | undefined) ?? []),
      row(
        'Builder',
        !builders
          ? el('span', { class: 'warn' }, stalled ? 'waiting for goods' : 'waiting: everyone is busy')
          : stalled
            ? el('span', { class: 'warn' }, 'waiting for goods')
            : 'at work',
      ),
    ];
  };

  let lastInfo = '';
  /** Don't rebuild the panel under a pressed mouse button, or the click is lost. */
  let pressingInfo = false;
  info.addEventListener('pointerdown', () => (pressingInfo = true));
  window.addEventListener('pointerup', () => (pressingInfo = false));
  /** An amount in the panel (the Charter's) is being typed: don't redraw under it. */
  const typingInfo = () => document.activeElement?.matches('#ui-info input.line-amount') ?? false;
  info.addEventListener('change', (e) => (e.target as HTMLElement).blur(), true);

  /** Select soldiers instead of whatever is selected. `add`: keep those already selected. */
  function selectSquad(ids: readonly number[], add = false): void {
    const all = add ? [...new Set([...squad, ...ids])] : [...ids];
    select(null);
    squad = all;
    lastInfo = '';
    renderInfo();
    refreshHighlights();
  }

  /** Trade with the merchant instead of whatever is selected. */
  function openMerchant(): void {
    select(null);
    bartering = true;
    renderInfo();
    refreshHighlights();
  }

  function renderMerchant(now: NonNullable<VisitSnapshot['trade']>): void {
    const trade = {
      ...now,
      deals: now.deals.map((d) => ({ ...d, want: wishes.of(dealLine(d), d.want) })),
    };
    const held = networkStock(index.depots.find((d) => d.hq)?.network ?? -1) ?? {};
    const ticksPerDay = snap.time?.ticksPerDay ?? 600;
    const signature = JSON.stringify([
      'merchant',
      { ...trade, ticksLeft: daysText(trade.ticksLeft, ticksPerDay) },
      trade.wants.map((w) => held[w.good]),
    ]);
    if (signature === lastInfo || pressingInfo || typingInfo()) return;
    lastInfo = signature;
    info.hidden = false;
    info.classList.remove('wide');
    const close = el('button', { class: 'close', title: 'Close (Esc)' }, '✕');
    close.onclick = () => select(null);
    info.replaceChildren(
      el('div', { class: 'ff-title' }, MERCHANT_NAME, close),
      ...merchantBody(trade, {
        row,
        goodAmount,
        goodNamed,
        goodLabel,
        goodName,
        ask: (deal, times) => wishes.set(dealLine(deal), times),
        ticksPerDay,
        stock: (good) => held[good] ?? 0,
      }),
    );
  }

  /** The neighbours' town instead of whatever is selected. */
  function openNeighbours(): void {
    select(null);
    visiting = true;
    renderInfo();
    refreshHighlights();
  }

  function renderNeighbours(): void {
    const demand = snap.rivals?.town?.demand;
    const partner = snap.trade?.partners?.find((p) => p.id === 'neighbours');
    const posts = (snap.trade?.houses ?? []).filter((h) => h.network >= 0);
    // Posts of one network are told apart by a number.
    const houses = posts.map((h) => {
      const same = posts.filter((x) => x.network === h.network);
      const name = netName(h.network);
      return { id: h.id, name: same.length > 1 ? `${name} ${same.indexOf(h) + 1}` : name };
    });
    if (partner)
      barterPick = pickFrom(
        partner,
        houses.map((h) => h.id),
        barterPick,
      );
    const held = networkStock(posts.find((h) => h.id === barterPick.house)?.network ?? -1) ?? {};
    const signature = JSON.stringify([
      'neighbours',
      partner,
      demand,
      houses,
      barterPick,
      partner?.wants.map((g) => held[g]),
      wishes.count(),
    ]);
    const choosing = document.activeElement?.matches('#ui-info select') ?? false;
    if (signature === lastInfo || pressingInfo || choosing) return;
    lastInfo = signature;
    info.hidden = false;
    info.classList.remove('wide');
    const close = el('button', { class: 'close', title: 'Close (Esc)' }, '✕');
    close.onclick = () => select(null);
    info.replaceChildren(
      el('div', { class: 'ff-title' }, NEIGHBOURS_NAME, close),
      ...(partner
        ? neighboursBody(partner, {
            row,
            goodAmount,
            goodLabel,
            goodName,
            houses,
            stock: (good) => held[good] ?? 0,
            pick: barterPick,
            repick: (change) => {
              barterPick = { ...barterPick, ...change };
              renderNeighbours();
            },
            stepper,
            wished: (line, now) => wishes.of(line, now),
            order: (line, loads) => wishes.set(line, loads),
            send: (line) => void send(line),
            ...(demand
              ? {
                  demand: {
                    text: demandText(demand, names),
                    daysLeft: demand.daysLeft,
                    buttons: demandButtons(demand, names, (line) => void send(line)),
                  },
                }
              : {}),
          })
        : []),
    );
  }

  /** The selected soldiers' panel. */
  function renderSquad(): void {
    const army = snap.military!;
    const men = squadMen();
    const lines = squadLines(men, army);
    const band = snap.raiders?.band;
    const chase = band !== undefined && !['gathering', 'fleeing'].includes(band.state);
    const signature = JSON.stringify(['squad', squad, lines, chase]);
    if (signature === lastInfo || pressingInfo) return;
    lastInfo = signature;
    info.hidden = false;
    info.classList.remove('wide');
    const close = el('button', { class: 'close', title: 'Let them be (Esc)' }, '✕');
    close.onclick = () => select(null);
    const ids = squad.join(' ');
    info.replaceChildren(
      el('div', { class: 'ff-title' }, men.length === 1 ? '1 soldier' : `${men.length} soldiers`, close),
      ...lines.map((l) => row(l.label, l.warn ? el('span', { class: 'warn' }, l.text) : l.text)),
      el('div', { class: 'dim' }, 'Right-click the map to send them there.'),
      el(
        'div',
        { class: 'actions' },
        ...(chase
          ? [
              button(
                'After the raiders',
                `attack-raiders ${ids}`,
                'They follow the raiders wherever those go',
              ),
            ]
          : []),
        button('Back to their building', `enter-post -1 ${ids}`, 'They go back inside'),
      ),
    );
  }

  function renderInfo(): void {
    if (!selected && marker) {
      const signature = JSON.stringify(['marker', marker]);
      if (signature === lastInfo || pressingInfo) return;
      lastInfo = signature;
      info.hidden = false;
      info.classList.remove('wide');
      const close = el('button', { class: 'close', title: 'Close (Esc)' }, '✕');
      close.onclick = () => {
        marker = null;
        renderInfo();
        refreshHighlights();
      };
      const mine = mineFor(marker.kind ?? '', catalog, resourceInfo);
      info.replaceChildren(
        ...markerPanel(marker, {
          row,
          close,
          mine: mine ? { id: mine, name: buildingName(mine) } : null,
          send: (line) => void send(line).then(() => refreshMarker()),
          place: (type) => {
            marker = null;
            startPlacing({ id: type });
          },
        }),
      );
      return;
    }
    if (!selected && squad.length > 0) return renderSquad();
    const trade = bartering ? merchantHere()?.trade : undefined;
    if (!selected && trade) return renderMerchant(trade);
    bartering = false;
    if (!selected && visiting && snap.rivals?.town) return renderNeighbours();
    visiting = false;
    if (!selected) {
      info.hidden = true;
      return;
    }
    const t0 = selected;
    const signature = JSON.stringify([
      selected,
      detail,
      confirmRemove,
      network,
      infoTab,
      // A trade house shows its founding party, or what one would take.
      tradeHouseOf(selected)
        ? [snap.trade?.parties, snap.population?.networks, networkStock(tradeHouseOf(selected)!.network)]
        : null,
      // A depot shows its network's settlers and where one could move from.
      selected.kind === 'depot' || (selected.kind === 'building' && isHut(selected.info.type))
        ? [snap.population?.networks, snap.population?.hqBuilders]
        : null,
      moving !== null,
      isLost(selected),
      isCutOff(selected),
      detourText(selectedWay, nameAt),
      unmannedText(snap.logistics, selected),
      chosenStance?.stance,
      wishes.count(),
    ]);
    if (signature === lastInfo || pressingInfo || typingInfo()) return;
    lastInfo = signature;
    // The Storage tab takes the panel's place.
    info.hidden = infoTab === 'storage' && t0.kind === 'depot';
    if (info.hidden) return;
    info.classList.toggle('wide', infoTab === 'stats');
    const close = el('button', { class: 'close', title: 'Close (Esc)' }, '✕');
    close.onclick = () => select(null);
    const body: Node[] = [];
    const t = selected;
    if (t.kind === 'building' && infoTab === 'stats') {
      body.push(
        el('div', { class: 'ff-title' }, buildingName(t.info.type), close),
        panelTabs('stats', t),
        ...statsBody(
          detail && 'stats' in detail ? ((detail['stats'] as BuildingStats | null) ?? 'none') : null,
          catalog.makes(t.info.type),
          snap.time?.ticksPerDay ?? 600,
          goodName,
        ),
      );
    } else if (t.kind === 'building') {
      const b = t.info;
      const type = buildingTypes.find((x) => x.id === b.type);
      const hut = isHut(b.type);
      const tab = tabsOf(t).includes(infoTab) ? infoTab : 'general';
      body.push(el('div', { class: 'ff-title' }, buildingName(b.type), close), panelTabs(tab, t));
      // A compact head on every tab: status, and what it makes now.
      const statusRow = row(
        'Status',
        el(
          'span',
          {
            class: !b.hungry && (b.status === Status.Working || b.status === Status.Ready) ? 'good' : 'warn',
          },
          b.hungry && b.status !== Status.WaitingForFood ? `${buildingStatus(b)}, hungry` : buildingStatus(b),
        ),
      );
      // What it makes is at its Make up to: which good, and the numbers.
      const nets =
        b.status === Status.AtMax ? (detail?.['networks'] as NetworkLines[] | undefined) : undefined;
      const at = networkAt(b.col, b.row);
      const own = nets?.find((x) => x.network === at);
      const held = networkStock(at) ?? {};
      const outputs = catalog
        .recipes(b.type)
        .filter((r) => !(b.recipesOff ?? []).includes(r.id))
        .flatMap((r) => r.outputs.slice(0, 1).map((o) => o.good));
      const stops: HTMLElement[] = [...new Set(own ? outputs : [])].flatMap((good) => {
        const text = madeText(lineIn(own!, good).max, held[good] ?? 0);
        return text ? [el('div', { class: 'dim' }, `${goodName(good)}: ${text}`)] : [];
      });
      // It stands still for want of tools or goods: where those are, and why nobody brings them.
      if (lacksGoods(b.status))
        stops.push(
          ...waitRows(
            buildingWaits(
              (detail?.['siteWaits'] as SiteWait[] | undefined) ?? [],
              (detail?.['buffer'] as Record<string, number> | undefined) ?? {},
            ),
          ),
        );
      const making = row(
        'Making',
        b.recipe
          ? el('span', {}, recipeName(b.type, b.recipe), ' ', el('progress', { max: 100, value: b.percent }))
          : el('span', { class: 'dim' }, 'nothing'),
      );
      if (tab === 'production') {
        body.push(
          statusRow,
          making,
          ...stops,
          ...recipeRows(
            catalog.recipes(b.type),
            b.recipe,
            snap.time?.ticksPerDay ?? 600,
            { row, goodNamed, goodName },
            {
              off: b.recipesOff ?? [],
              set: (recipe, on) =>
                void send(`recipe ${b.id} ${recipe} ${on ? 'on' : 'off'}`).then(() => pollDetail()),
            },
          ),
          row(
            'Fed',
            b.hungry
              ? el('span', { class: 'warn' }, 'Hungry: no food here')
              : b.rationTier
                ? tierName(b.rationTier)
                : '—',
          ),
          row(
            'Ration cap',
            rationSelect(b.id, (detail?.['rationOverride'] as string | null | undefined) ?? null),
          ),
        );
        if (detail)
          body.push(
            row('Inputs', goodsList(detail['buffer'] as Record<string, number>)),
            row('Doorstep', goodsList(detail['doorstep'] as Record<string, number>)),
          );
      } else if (tab === 'extensions' && type) {
        body.push(
          statusRow,
          ...extensionSection(
            {
              id: b.id,
              slots: type.slots ?? 0,
              offered: type.extensions ?? [],
              types: extensionTypes,
              built: b.extensions ?? [],
              open: snap.production?.extensionsOpen ?? [],
              ...(b.extending ? { extending: b.extending } : {}),
              ...withStock(networkStock(networkAt(b.col, b.row))),
              waitText: (m) => milestoneText(eraName(eras, m), m),
            },
            { row, goodAmount, goodNamed, goodName, button },
          ),
        );
      } else {
        body.push(picture(t), statusRow, ...stops);
        if (b.construction !== undefined) body.push(...siteRows(b.construction, b.materials, b.builders));
        // Prospector's hut: what it searched; other gatherers: what is left in their area.
        if (detail?.['prospect']) body.push(...prospectRows(detail['prospect'] as ProspectArea, row));
        body.push(...areaRows(b));
        const net = networkAt(b.col, b.row);
        body.push(
          row(
            hut ? 'Builders kept' : 'Workers',
            stepper(`workers ${b.id}`, b.workersWanted, 0, b.maxWorkers, b.workers),
            el('span', { class: 'dim' }, ` max ${b.maxWorkers}`),
          ),
          row('Network', net >= 0 ? netTag(net) : el('span', { class: 'warn' }, 'none: no depot reaches it')),
        );
        if (hut) {
          const crew = snap.population?.networks.find((n) => n.network === net)?.builders;
          body.push(
            ...(crew ? [row('Out building', `${crew.busy} of ${crew.total} in this network`)] : []),
            el('div', { class: 'dim' }, 'These settlers only build.'),
          );
        } else if (b.construction === undefined) {
          body.push(making);
          if (detail) body.push(row('Doorstep', goodsList(detail['doorstep'] as Record<string, number>)));
          if ((b.extensions ?? []).length > 0 || b.extending)
            body.push(
              row(
                'Extensions',
                `${(b.extensions ?? []).length} of ${type?.slots ?? 0}${b.extending ? ', one being built' : ''}`,
              ),
            );
        }
        if (b.stationPorters) body.push(row('Own porters', String(b.stationPorters)));
        const actions = el('div', { class: 'actions' });
        actions.append(removeButton(`remove ${b.id}`, 'Its goods are lost'));
        body.push(actions);
      }
    } else if (t.kind === 'house') {
      const h = t.info;
      const townLimit = snap.population?.homes?.limits[h.level] ?? 0;
      body.push(
        el('div', { class: 'ff-title' }, buildingName('house'), close),
        picture(t),
        ...(h.quarters ? [] : [levelRow(h.level, Math.max(houseLevels.length, h.level + 1), { row })]),
        row('Residents', `${h.residents} / ${h.capacity}`),
        ...(townLimit > 0 ? [row('Room in town', limitText(townLimit, h.level))] : []),
        row('Fuel', fuelText(h)),
        row(
          'Network',
          h.network >= 0
            ? netTag(h.network)
            : el(
                'span',
                { class: 'warn' },
                h.lost ? 'none: outside your borders' : 'none: no depot reaches it',
              ),
        ),
      );
      for (const n of h.needs ?? [])
        body.push(row(goodName(n.good), el('span', { class: n.missing ? 'warn' : '' }, homeNeedText(n))));
      if (h.cold) body.push(el('div', { class: 'warn' }, 'Cold: out of fuel'));
      const missing = homeMissingText(h, goodName);
      if (missing) body.push(el('div', { class: 'warn' }, missing));
      if (!h.quarters && h.residents < h.capacity) {
        const clothes = snap.population?.networks.find((n) => n.network === h.network)?.clothesWait;
        const town = snap.population?.homes;
        const why = homesHoldBack(town, h.level)
          ? noNewcomersLimit(town!)
          : clothes
            ? NO_NEWCOMERS_CLOTHES
            : null;
        if (why) body.push(el('div', { class: 'warn' }, why));
      }
      const waits = h.nextNeeds ? (eraName(eras, h.nextNeeds) ?? milestoneWord(h.nextNeeds)) : null;
      const next = houseLevels[h.level + 1];
      const actions = el('div', { class: 'actions' });
      if (!h.quarters && !h.lost && houseLevels.length > 0) {
        const takes = levelNeedsText(next, goodName);
        const up = upgradeParts({
          level: h.level,
          levels: houseLevels.length,
          cost: h.restoreCost ?? next?.upgradeCost ?? [],
          gives:
            `${h.restoreCost ? 'Restores the home. ' : ''}Room for ${h.capacity} → ${next?.capacity ?? h.capacity} settlers` +
            (takes ? `. From then on it needs ${takes}` : ''),
          ...(waits ? { waits: `Level ${h.level + 2} needs the ${waits} era` } : {}),
          ...(h.upgrading ? { progress: h.upgradeGoods ?? {} } : {}),
          ...withStock(networkStock(h.network)),
          upgrade: `upgrade-house ${h.id}`,
          cancel: `cancel-upgrade-house ${h.id}`,
        });
        body.push(...up.rows);
        actions.append(...up.actions);
      }
      actions.append(removeButton(`remove-house ${h.id}`, 'Residents without a home leave'));
      body.push(actions);
    } else if (t.kind === 'tradeHouse') {
      body.push(
        el('div', { class: 'ff-title' }, buildingName('trade-house'), close),
        picture('trade-house'),
        ...tradeHouseInfo(
          t.info,
          removeButton(`remove-trade-house ${t.id}`, 'Its caravans and their loads are lost'),
        ),
      );
    } else if (t.kind === 'guardTower') {
      const p = t.info;
      const max = snap.territory?.towerMaxGuards ?? p.wanted;
      const held = snap.territory?.towerRadius ?? 0;
      body.push(
        el('div', { class: 'ff-title' }, buildingName('guard-tower'), close),
        picture(t),
        row(
          'Status',
          p.holding
            ? el('span', { class: 'good' }, `Holds the land ${held} tiles around`)
            : el('span', { class: 'warn' }, 'No guard: it claims no land'),
        ),
        row(
          'Guards',
          stepper(`guards ${p.id}`, p.wanted, 0, max, p.guards),
          el('span', { class: 'dim' }, ` max ${max}`),
        ),
        ...(p.hungry ? [row('Fed', el('span', { class: 'warn' }, 'Hungry: no food here'))] : []),
        row(
          'Network',
          p.network >= 0
            ? netTag(p.network)
            : el('span', { class: 'warn' }, 'none: no depot reaches it, so no guard comes'),
        ),
        el('div', { class: 'dim' }, 'One guard is enough to hold the land.'),
        el(
          'div',
          { class: 'actions' },
          removeButton(`remove-guard-tower ${p.id}`, 'Its land is given up, and what stands on it stops'),
        ),
      );
    } else if (t.kind === 'post') {
      const p = t.info;
      const army = snap.military!;
      const tower = p.type === 'watchtower';
      const problem = postProblem(p, army);
      const max = tower ? army.towerMax : army.barracksBeds;
      const out = goOut(p, stanceOf(p));
      const outside = outsideText(p);
      // Not before the town can make it, unless someone has some.
      const armour =
        army.armourWounds > 0 &&
        (lockedNeeds('armourer') === null || p.armoured !== undefined || army.men.some((x) => x.armoured));
      // One soldier can't hold a tower: its stepper goes from the fewest who can to none.
      const step = (from: number, by: number) => {
        const n = from + by;
        return tower && n < army.towerHold ? (by < 0 ? 0 : army.towerHold) : n;
      };
      const ticksPerDay = snap.time?.ticksPerDay ?? 600;
      body.push(
        el('div', { class: 'ff-title' }, buildingName(p.type), close),
        picture(t),
        ...(tower || problem
          ? [
              row(
                'Status',
                problem
                  ? el('span', { class: 'warn' }, problem.text)
                  : el('span', { class: 'good' }, `Holds the land ${army.towerRadius} tiles around`),
              ),
            ]
          : []),
        row(
          tower ? 'Soldiers' : 'Keep ready',
          stepper(`soldiers ${p.id}`, p.wanted, 0, max, p.soldiers, step),
          el('span', { class: 'dim' }, ` max ${max}`),
        ),
        ...(outside ? [row('Outside', outside)] : []),
        el(
          'div',
          { class: 'stance' },
          el('span', { class: 'label' }, 'When raiders come near'),
          stanceSelect(p),
          el('div', { class: out.warn ? 'warn' : 'dim' }, out.text),
        ),
        ...(tower
          ? []
          : [row('Recruit', recruitText(p, ticksPerDay)), row('Weapons', String(p.weapons ?? 0))]),
        ...(armour ? [row('Armour', armourText(p))] : []),
        ...(p.food ? [row('Food', foodText(p))] : []),
        row(
          'Network',
          p.network >= 0
            ? netTag(p.network)
            : el('span', { class: 'warn' }, 'none: no depot reaches it, so nothing is brought'),
        ),
        el('div', { class: 'dim' }, postNote(p, army)),
        ...(armour ? [el('div', { class: 'dim' }, armourNote(army))] : []),
        el(
          'div',
          { class: 'actions' },
          ...(p.soldiers > 0
            ? [
                callOut(
                  army.men.filter((x) => x.post === p.id && x.duty === undefined).map((x) => x.id),
                  'Select them, to send them somewhere',
                ),
              ]
            : []),
          ...(!tower && p.soldiers > 0
            ? [
                button(
                  'Dismiss one',
                  `dismiss-soldier ${p.id}`,
                  'A soldier goes back to being a settler. The weapon stays here, armour goes back to the stores, the training is lost',
                ),
              ]
            : []),
          removeButton(
            `remove-post ${p.id}`,
            tower
              ? 'Its land is given up, and its soldiers go to a barracks or tower with room'
              : 'Its soldiers go to a barracks or tower with room, or become settlers again',
          ),
        ),
      );
    } else if (t.kind === 'charter') {
      body.push(
        el('div', { class: 'ff-title' }, buildingName('charter'), close),
        picture(t),
        ...charterBody(t.info, {
          row,
          goodNamed,
          goodName,
          button,
          send: (line) => void send(line),
          sources: (good) => sourcesIn(t.info.network, good),
        }),
        el('div', { class: 'actions' }, removeButton('remove-charter', charterRemoveText(t.info), true)),
      );
    } else if (t.kind === 'site') {
      const c = t.info;
      body.push(
        el('div', { class: 'ff-title' }, buildingName(c.kind), close),
        picture(t),
        row('Status', el('span', { class: 'warn' }, 'Under construction')),
        ...siteRows(c.construction, c.materials, c.builders),
        el('div', { class: 'dim' }, kindOf(c.kind).siteNote),
        el(
          'div',
          { class: 'actions' },
          removeButton(`remove-site ${c.site}`, 'Goods delivered to it are lost'),
        ),
      );
    } else if (t.trade && infoTab === 'trade') {
      body.push(
        el('div', { class: 'ff-title' }, depotName(t.info), close),
        panelTabs('trade', t),
        ...tradeHouseInfo(t.trade),
      );
    } else if (t.info.parent !== undefined) {
      body.push(...addOnInfo(t.info, close));
    } else {
      const d = t.info;
      const q = t.quarters;
      const stored = Object.values(d.stock).reduce((a, b) => a + b, 0);
      body.push(
        el('div', { class: 'ff-title' }, depotName(d), close),
        panelTabs('general', t),
        picture(t),
        ...(d.hq
          ? [
              el(
                'div',
                { class: 'dim' },
                'Your first settlers live here. It holds the settlement’s first stores.',
              ),
              ...(q
                ? [
                    // Settlers in the quarters and porters in their bunks: everyone who lives here.
                    row(
                      'Residents',
                      `${q.residents + d.staff} / ${q.capacity + d.wanted}`,
                      el('span', { class: 'dim' }, ` ${q.residents} settlers, ${d.staff} porters`),
                    ),
                    row('Fuel', fuelText(q)),
                  ]
                : []),
              ...(snap.population?.hqBuilders
                ? [
                    row(
                      'Own builders',
                      `${snap.population.hqBuilders.total}`,
                      el('span', { class: 'dim' }, ` ${snap.population.hqBuilders.busy} out building`),
                    ),
                  ]
                : []),
            ]
          : [
              levelRow(d.level, Math.max(depotLevels[d.type ?? 'depot']?.length ?? 0, d.level + 1), { row }),
              row('Network', netTag(d.network)),
              ...settlersRow(d.network),
              ...(q ? [row('Homes', `${q.residents} / ${q.capacity}`), row('Fuel', fuelText(q))] : []),
            ]),
        row(
          'Porters',
          stepper(`porters ${d.id}`, d.wanted, 0, d.porterSlots, d.staff),
          porterShort(d),
          porterFetching(d),
        ),
        ...lentRows(d),
        row('Priority', stepper(`priority ${d.id}`, d.priority, -9, 9)),
        row('Area', `${d.radius} tiles`),
        row('Storage', `${stored} / ${d.storage}`),
        ...addOnRows(d),
      );
      if (q?.cold) body.push(el('div', { class: 'warn' }, 'Cold: short of firewood'));
      const rules = Object.values(d.rules);
      if (rules.length > 0) {
        const denied = rules.filter((r) => r === 'deny').length;
        const clearing = rules.length - denied;
        body.push(
          row(
            'Rules',
            [denied > 0 ? `${denied} denied` : '', clearing > 0 ? `${clearing} clearing out` : '']
              .filter(Boolean)
              .join(' · '),
          ),
        );
      }
      const actions = el('div', { class: 'actions' });
      const levels = depotLevels[d.type ?? 'depot'] ?? [];
      const now = levels[d.level];
      const next = levels[d.level + 1];
      if (!d.hq && now) {
        const up = upgradeParts({
          level: d.level,
          levels: levels.length,
          cost: (next?.upgradeCost ?? []).filter((c) => c.amount > 0),
          gives: next ? levelGains(now, next) : '',
          ...waitsFor(snap.logistics?.upgradeNeeds?.[d.level + 1], d.level + 2),
          ...(d.upgrading ? { progress: d.upgrading } : {}),
          ...withStock(networkStock(d.network)),
          upgrade: `upgrade-depot ${d.id}`,
          cancel: `cancel-upgrade-depot ${d.id}`,
        });
        body.push(...up.rows);
        actions.append(...up.actions);
      }
      const net = el('button', {}, 'Network…');
      net.onclick = () => openNetwork(d.network);
      actions.append(net);
      // The HQ stays for the whole game.
      if (!d.hq)
        actions.append(
          removeButton(
            `remove-depot ${d.id}`,
            t.trade ? 'Its stock, homes and caravans are lost' : 'Its stock is lost',
          ),
        );
      body.push(actions);
    }
    const supply = infoTab === 'general' || t.kind !== 'building' ? firstRows(t) : [];
    if (supply.length > 0) {
      const end = body.findLastIndex((n) => n instanceof HTMLElement && n.classList.contains('actions'));
      body.splice(end < 0 ? body.length : end, 0, ...supply);
    }
    const lost = isLost(t);
    const note = lost
      ? OUTSIDE
      : isCutOff(t)
        ? CUT_OFF
        : (unmannedText(snap.logistics, t) ?? detourText(selectedWay, nameAt));
    if (note)
      // Under the title, and the tabs where there are any.
      body.splice(
        body.findIndex((n) => n instanceof HTMLElement && n.classList.contains('panel-tabs')) > 0 ? 2 : 1,
        0,
        el('div', { class: 'warn' }, note),
      );
    info.replaceChildren(...body);
  }

  /**
   * A depot's add-ons in its panel: how many of each, and what they bring to
   * the depot's own storage and porters.
   */
  function addOnRows(d: DepotSnapshot): Node[] {
    const ids = d.addOns ?? [];
    const all = snap.logistics?.depots ?? [];
    const mine = all.filter((a) => ids.includes(a.id));
    const store = mine.reduce((n, a) => n + a.storage, 0);
    const porters = mine.reduce((n, a) => n + a.staff, 0);
    const counts = new Map<string, number>();
    for (const a of mine) counts.set(a.type ?? 'depot', (counts.get(a.type ?? 'depot') ?? 0) + 1);
    const list = [...counts].map(([k, n]) => `${n} ${kindOf(k).name.toLowerCase()}${n > 1 ? 's' : ''}`);
    if (mine.length === 0) return [];
    const held = mine.reduce((n, a) => n + Object.values(a.stock).reduce((x, y) => x + y, 0), 0);
    return [
      row('Add-ons', list.join(', ')),
      ...(store > 0 ? [row('In warehouses', `${held} / ${store}`)] : []),
      ...(porters > 0 || mine.some((a) => a.wanted > 0) ? [row('Lodge porters', String(porters))] : []),
    ];
  }

  /** A warehouse's or porter lodge's panel: the depot it belongs to and what it holds. */
  function addOnInfo(d: DepotSnapshot, close: HTMLElement): Node[] {
    const all = snap.logistics?.depots ?? [];
    const parent = all.find((a) => a.id === d.parent);
    const stored = Object.values(d.stock).reduce((a, b) => a + b, 0);
    const out: Node[] = [
      el('div', { class: 'ff-title' }, depotName(d), close),
      ...(d.storage > 0 ? [panelTabs('general', { kind: 'depot', info: d } as Thing)] : []),
      picture({ kind: 'depot', info: d } as Thing),
      el('div', { class: 'dim' }, kindOf(depotKind(d)).hint),
      row(
        'Belongs to',
        parent
          ? depotName(parent)
          : el('span', { class: 'warn' }, 'none: no depot area reaches it, so it stands idle'),
      ),
      ...(parent ? [row('Network', netTag(d.network))] : []),
    ];
    if (d.wanted > 0 || d.staff > 0 || (depotLevels[d.type ?? '']?.[0]?.porterSlots ?? 0) > 0) {
      out.push(
        row(
          'Porters',
          stepper(`porters ${d.id}`, d.wanted, 0, d.porterSlots, d.staff),
          porterShort(d),
          porterFetching(d),
        ),
        ...lentRows(d),
      );
    }
    if (d.storage > 0) out.push(row('Storage', `${stored} / ${d.storage}`));
    const rules = Object.values(d.rules);
    if (rules.length > 0) {
      const denied = rules.filter((r) => r === 'deny').length;
      const clearing = rules.length - denied;
      out.push(
        row(
          'Rules',
          [denied > 0 ? `${denied} denied` : '', clearing > 0 ? `${clearing} clearing out` : '']
            .filter(Boolean)
            .join(' · '),
        ),
      );
    }
    const actions = el('div', { class: 'actions' });
    if (parent) {
      const net = el('button', {}, 'Network…');
      net.onclick = () => openNetwork(d.network);
      actions.append(net);
    }
    actions.append(
      removeButton(`remove-depot ${d.id}`, d.storage > 0 ? 'Its stock is lost' : 'Its porters move out'),
    );
    out.push(actions);
    return out;
  }

  /** The building panel's tabs a thing has: Storage for stores, Statistics for finished producers. */
  function tabsOf(t: Thing | null): PanelTab[] {
    // A porter lodge stores nothing: no Storage tab.
    if (t?.kind === 'depot' && t.info.storage <= 0) return ['general'];
    if (t?.kind === 'depot') return t.trade ? ['general', 'storage', 'trade'] : ['general', 'storage'];
    if (t?.kind === 'building' && t.info.construction === undefined) {
      const tabs: PanelTab[] = ['general'];
      const hut = isHut(t.info.type);
      if (!hut) tabs.push('production');
      if ((buildingTypes.find((x) => x.id === t.info.type)?.slots ?? 0) > 0) tabs.push('extensions');
      if (catalog.makes(t.info.type).length > 0) tabs.push('stats');
      return tabs;
    }
    return ['general'];
  }

  /** The building panel's tab strip; nothing when a thing has only General. */
  function panelTabs(active: PanelTab, t: Thing | null): Node {
    const tabs = tabsOf(t);
    if (tabs.length < 2) return document.createTextNode('');
    return el(
      'div',
      { class: 'ff-tabs panel-tabs', role: 'tablist' },
      ...tabs.map((id) => {
        const { label, title: plain } = TAB_LABELS[id];
        const title = id === 'storage' ? `${plain} (${host.keyName('stock')})` : plain;
        const b = el(
          'button',
          { role: 'tab', 'aria-selected': id === active ? 'true' : 'false', title, 'data-tab': id },
          label,
        );
        b.onclick = () => setTab(id);
        return b;
      }),
    );
  }

  /** Show a tab of the selected thing's panel. */
  function setTab(tab: PanelTab): void {
    infoTab = tabsOf(selected).includes(tab) ? tab : 'general';
    lastInfo = '';
    renderInfo();
    renderStock();
    void pollDetail();
  }

  function renderStock(): void {
    const depot = infoTab === 'storage' && selected?.kind === 'depot' ? selected.info : null;
    stock.render(depot, snap.logistics?.depots ?? []);
  }

  /** Opens the network panel on a network. */
  /** Open the network panel on a network, on the tab it had or a given one. */
  function openNetwork(n: number, tab = netTab): void {
    netTab = tab;
    lastNet = '';
    network = n;
    if (!networkOpen) toggleNetwork();
    else void pollNetwork();
  }

  /** The founding part of a trade house's panel; nothing where no parties are sent. */
  function foundingRows(h: TradeHouseSnapshot): Node[] {
    const founding = snap.trade?.founding;
    if (!founding || h.network < 0) return [];
    const party = snap.trade?.parties?.find((p) => p.house === h.id);
    return foundingSection(
      {
        house: h.id,
        founding,
        ...(party ? { party } : {}),
        waits: (detail?.['partyWaits'] as SiteWait[] | undefined) ?? [],
        ...withStock(networkStock(h.network)),
        freeSettlers: snap.population?.networks.find((n) => n.network === h.network)?.free ?? 0,
        locked: lockedNeeds(founding.type),
        pick: () => startPlacing({ id: founding.type, house: h.id }),
        show: (col, r) => renderer.lookAt(col, r),
      },
      { row, button, goodAmount, goodName, ticksPerDay: snap.time?.ticksPerDay ?? 600 },
    );
  }

  /** What a trade house does and trades: its own panel, and the Trade tab of a trading post far away. */
  function tradeHouseInfo(h: TradeHouseSnapshot, remove?: HTMLElement): Node[] {
    const houses = snap.trade?.houses ?? [];
    const links = el('div', { class: 'links' });
    for (const id of h.links) {
      const other = houses.find((x) => x.id === id);
      const unlink = el('button', { class: 'small quiet', title: 'Remove this link' }, '×');
      unlink.onclick = () => void send(`trade-unlink ${h.id} ${id}`);
      links.append(
        el(
          'div',
          {},
          ...(other && other.network >= 0
            ? ['Trading post in ', netTag(other.network), ' ']
            : [`Trading post ${id} `]),
          unlink,
        ),
      );
    }
    if (h.links.length === 0)
      links.append(el('span', { class: 'dim' }, 'none: trades with any unlinked trading post'));
    const balance = (detail?.['balance'] as TradeLine[] | undefined) ?? [];
    const lines = el(
      'table',
      {},
      el(
        'tr',
        {},
        el('th', {}, ''),
        el('th', { title: `${LINE_HELP.min}. ${LINE_HELP.max}` }, 'Keep / Make'),
        el('th', {}, 'Stock'),
        el('th', { title: 'Coming in by caravan' }, 'In'),
      ),
    );
    for (const l of balance) {
      lines.append(
        el(
          'tr',
          {},
          el('td', {}, importChip(l.good, l.importTo)),
          el('td', {}, `${l.min} / ${l.max}`),
          el('td', {}, String(l.stock)),
          el('td', {}, l.inbound > 0 ? `+${l.inbound}` : '—'),
        ),
      );
    }
    const waits = ((detail?.['waits'] as TradeWait[] | undefined) ?? []).map((w) =>
      el('div', { class: 'warn trade-wait' }, `${goodName(w.good)}: ${waitText(w, netName)}`),
    );
    const actions = el('div', { class: 'actions' });
    const link = el('button', { title: 'Then click another trading post' }, 'Link…');
    link.onclick = () => startLinking(h.id);
    const lineList = el(
      'button',
      { title: "This network's stock lines: Keep and Make up to per good" },
      'Stock lines…',
    );
    lineList.onclick = () => openNetwork(h.network, 'lines');
    actions.append(link, lineList, ...(remove ? [remove] : []));
    return [
      row('Network', h.network >= 0 ? netTag(h.network) : el('span', { class: 'warn' }, 'none')),
      row('Caravans', stepper(`caravans ${h.id}`, h.wanted, 0, h.maxCaravans, h.caravans)),
      row('Priority', stepper(`trade-priority ${h.id}`, h.priority, -9, 9)),
      row('Doorstep', goodsList(detail?.['doorstep'] as Record<string, number> | undefined)),
      ...foundingRows(h),
      el('h3', {}, 'Links'),
      links,
      el(
        'h3',
        {
          title:
            'This network imports up to Keep (or Make up to, for lines marked ↑); stock above Keep may go to others',
        },
        'Stock lines',
      ),
      balance.length > 0
        ? lines
        : el('div', { class: 'dim' }, 'No stock lines of its own: it imports nothing'),
      ...waits,
      actions,
    ];
  }

  /** A good, marked when its line imports up to Make up to (a hub) instead of Keep. */
  const importChip = (good: string, to: ImportTo) =>
    el(
      'span',
      {
        class: `ff-chip flag${to === 'make' ? ' available' : ''}`,
        title: {
          nothing: 'Imports nothing',
          keep: 'Imports up to Keep',
          make: 'Imports up to Make up to, to stock up for other networks',
        }[to],
      },
      icon(good, goodName(good)),
      goodName(good),
      to === 'make' ? ' ↑' : '',
    );

  function rationSelect(id: number, override: string | null): HTMLSelectElement {
    const select = el(
      'select',
      {},
      el('option', { value: 'network' }, 'Network setting'),
      ...catalog.rationTiers.map((t) => el('option', { value: t.id }, t.name)),
    );
    select.value = override ?? 'network';
    select.onchange = () => void send(`building-ration ${id} ${select.value}`).then(() => pollDetail());
    return select;
  }

  // ---- Network panel ----------------------------------------------------
  let netData: {
    stock: { good: string; stock: number; min: number; max: number }[];
    settings: { rationCaps: Record<string, string> } | null;
    /** The network's own stock lines (the rest use the default). */
    lines: { lines: Record<string, LineData> } | null;
    /** Goods coming in by caravan, per good. */
    coming: Record<string, number>;
    /** Goods that trade doesn't move, and why. */
    waits: TradeWait[];
  } | null = null;

  function mineralsShown(): boolean {
    return renderer.overlays()['minerals'] ?? true;
  }
  function toggleMinerals(): void {
    const on = !mineralsShown();
    renderer.setOverlay('minerals', on);
    say(
      on
        ? 'Prospecting markers shown'
        : `Prospecting markers hidden (${host.keyName('minerals')} shows them again)`,
    );
    renderBuildBar();
  }

  function toggleMessages(): void {
    if (messages.isOpen()) messages.close();
    else {
      messages.open();
      renderBuildBar();
    }
  }

  function toggleBuildings(): void {
    if (buildingsWindow.isOpen()) buildingsWindow.close();
    else {
      buildingsWindow.update(buildingRows());
      buildingsWindow.open();
      renderBuildBar();
    }
  }

  function toggleStats(): void {
    if (statsWindow.isOpen()) statsWindow.close();
    else {
      statsWindow.open();
      renderBuildBar();
    }
  }

  function toggleNetwork(): void {
    networkOpen = !networkOpen;
    netPanel.hidden = !networkOpen;
    renderBuildBar();
    if (networkOpen) void pollNetwork();
    refreshHighlights();
  }

  /** What went bad in a network over the last season, by good. */
  async function spoiledLately(n: number): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    if (!snap.time || !snap.logistics?.keeps) return out;
    const today = Math.floor(snap.time.tick / Math.max(1, snap.time.ticksPerDay));
    const answer = await query<HistorySnapshot>(
      `daily-stats ${Math.max(0, today - snap.time.daysPerSeason)}`,
    );
    for (const d of answer?.days ?? [])
      for (const [good, amount] of Object.entries(d.networks[String(n)]?.spoiled ?? {}))
        out[good] = (out[good] ?? 0) + amount;
    return out;
  }

  /** Read the last season's days for the Flow tab, once per new day. */
  async function pollFlow(): Promise<void> {
    if (!networkOpen || netTab !== 'flow' || !snap.time) return;
    const day = Math.floor(snap.time.tick / Math.max(1, snap.time.ticksPerDay)) - 1;
    if (day === flowDay && flowData) return;
    flowDay = day;
    const answer = await query<HistorySnapshot>(
      `daily-stats ${Math.max(0, day - snap.time.daysPerSeason + 1)}`,
    );
    flowData = answer ?? { days: [] };
    lastNet = '';
    renderNetwork();
  }

  /** Read links and roads for the Roads tab. */
  async function pollRoads(): Promise<void> {
    if (!networkOpen || netTab !== 'roads') return;
    const [links, roads] = await Promise.all([query<LinkSnapshot[]>('links'), query<RoadDetail[]>('roads')]);
    roadData = { links: links ?? [], roads: roads ?? [] };
    renderNetwork();
    refreshHighlights();
  }

  /** The tiles of a way in the Roads tab, whether it is a road or could be one. */
  function wayTiles(way: string): { col: number; row: number }[] {
    const is = (x: { from: number; to: number }) => pairKey(x.from, x.to) === way;
    return (roadData?.roads.find(is) ?? roadData?.links.find(is))?.way ?? [];
  }

  /** Show a way on the map and bring its middle into view; the same way again puts it away. */
  function pickWay(way: string): void {
    pickedWay = pickedWay === way ? null : way;
    const tiles = pickedWay ? wayTiles(pickedWay) : [];
    const middle = tiles[Math.floor(tiles.length / 2)];
    if (middle) {
      renderer.lookAt(middle.col, middle.row);
      // Into the middle of what the window leaves free, unless that is only a sliver.
      const { right } = netPanel.getBoundingClientRect();
      if (window.innerWidth - right > 300) renderer.panBy(right / 2, 0);
    }
    renderNetwork();
    refreshHighlights();
  }

  /** The Roads tab for the network shown. */
  function roadsBody(): Node[] {
    if (!roadData) return [el('div', { class: 'dim' }, 'Loading…')];
    const depots = new Map((snap.logistics?.depots ?? []).map((d) => [d.id, d]));
    const here = (x: { from: number }) => depots.get(x.from)?.network === network;
    const locked = snap.roads?.locked ?? null;
    return roadsTab(
      {
        links: roadData.links.filter(here),
        roads: roadData.roads.filter(here),
        locked: locked === null ? null : needsText({ event: locked }, goodName),
        ticksPerDay: snap.time?.ticksPerDay ?? 600,
        picked: pickedWay,
        confirmLift,
      },
      {
        depot: (id) => {
          const d = depots.get(id);
          return d ? depotName(d) : `Depot ${id}`;
        },
        goodAmount,
        stock: (good) => netData?.stock.find((l) => l.good === good)?.stock ?? 0,
        onPick: pickWay,
        onPave: (from, to) => {
          if (pickedWay !== pairKey(from, to)) pickWay(pairKey(from, to));
          void send(`pave ${from} ${to}`).then(pollRoads);
        },
        onCancel: (road) => {
          stoppedRoads.add(road);
          void send(`cancel-road ${road}`).then(pollRoads);
        },
        onLift: (road) => {
          if (confirmLift !== road) {
            confirmLift = road;
            renderNetwork();
            return;
          }
          confirmLift = null;
          void send(`lift-road ${road}`).then(pollRoads);
        },
      },
    );
  }

  async function pollNetwork(): Promise<void> {
    if (!networkOpen) return;
    void pollFlow();
    void pollRoads();
    const n = network;
    const [stock, settings, networks, balance, waits] = await Promise.all([
      query<{ good: string; stock: number; min: number; max: number }[]>(`stock ${n}`),
      query<{ rationCaps: Record<string, string> }>(`production-settings ${n}`),
      query<{ network: number; lines: Record<string, LineData> }[]>('networks'),
      query<TradeLine[]>(`trade-balance ${n}`),
      query<TradeWait[]>(`trade-waits ${n}`),
    ]);
    if (n !== network) return;
    const coming: Record<string, number> = {};
    for (const l of balance ?? []) if (l.inbound > 0) coming[l.good] = l.inbound;
    netData = {
      stock: stock ?? [],
      settings,
      lines: networks?.find((x) => x.network === n) ?? null,
      coming,
      waits: waits ?? [],
    };
    renderNetwork();
  }

  let lastNet = '';
  let editingNet = false;
  // Only boxes and pickers: a clicked button (a tab, a row) has focus too, and must redraw at once.
  netPanel.addEventListener(
    'focusin',
    (e) => (editingNet = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement),
  );
  netPanel.addEventListener('focusout', () => (editingNet = false));
  /** The button is down in the panel: a redraw now would swallow the click. */
  let pressingNet = false;
  netPanel.addEventListener('pointerdown', () => (pressingNet = true), true);
  window.addEventListener('pointerup', () => (pressingNet = false), true);
  // A control that commits on change (network picker, Keep, Make up to, Import to,
  // ration cap) lets go of focus at once, so the answer shows without a click
  // elsewhere. Capture phase: focus is released before the control's own
  // handler asks for fresh data. The "Add a good" draft keeps focus until Set.
  netPanel.addEventListener(
    'change',
    (e) => {
      const target = e.target;
      if (target instanceof HTMLElement && !target.closest('.add-line')) target.blur();
    },
    true,
  );

  function renderNetwork(): void {
    if (!networkOpen) return;
    const networks = [...new Set((snap.logistics?.depots ?? []).map((d) => d.network))]
      .filter((n) => n >= 0)
      .sort((a, b) => a - b);
    const pop = snap.population?.networks.find((p) => p.network === network);
    const houses = (snap.trade?.houses ?? []).filter((h) => h.network === network).length;
    const signature = JSON.stringify([
      netData,
      networks.map((n) => netName(n)),
      pop,
      network,
      houses,
      renaming,
      netTab,
      netTab === 'overview' ? networksCompared(networks) : null,
      netTab === 'flow' ? flowDay : null,
      netTab === 'roads' ? [roadData, pickedWay, confirmLift, snap.roads?.locked] : null,
    ]);
    if (signature === lastNet || editingNet || pressingNet) return;
    lastNet = signature;

    const close = el('button', { class: 'close', title: `Close (${host.keyName('network')})` }, '✕');
    close.onclick = () => toggleNetwork();
    const pick = el(
      'select',
      { 'aria-label': 'Network' },
      ...networks.map((n) => el('option', { value: String(n) }, netName(n))),
    );
    if (networks.length === 0) pick.append(el('option', { value: '0' }, 'No depots yet'));
    pick.value = String(network);
    pick.onchange = () => {
      network = Number(pick.value);
      netData = null;
      void pollNetwork();
    };
    // Rename: the title turns into a name box; Enter keeps it, Escape or leaving the box drops it.
    let title: Node[];
    if (renaming && networks.includes(network)) {
      const box = el('input', {
        class: 'rename',
        value: netName(network),
        maxlength: 24,
        'aria-label': 'Network name',
        title: 'Enter to keep, Esc to cancel. Empty: the automatic name',
      });
      const done = (keep: boolean) => {
        if (!renaming) return;
        renaming = false;
        editingNet = false;
        if (keep && box.value.trim() !== netName(network))
          void send(`name-network ${network} ${box.value.trim()}`);
        lastNet = '';
        renderNetwork();
      };
      box.onkeydown = (e) => {
        if (e.key === 'Enter') done(true);
        else if (e.key === 'Escape') {
          e.stopPropagation();
          done(false);
        }
      };
      box.onblur = () => done(true);
      title = [el('span', { class: 'net-name' }, networkSwatch(network), box)];
      queueMicrotask(() => {
        box.focus();
        box.select();
      });
    } else {
      const edit = el('button', { class: 'small quiet rename-btn', title: 'Rename this network' }, '✎');
      edit.onclick = () => {
        renaming = true;
        lastNet = '';
        renderNetwork();
      };
      title = [
        el(
          'span',
          { class: 'net-name' },
          ...(networks.length > 0 ? [networkSwatch(network)] : []),
          pick,
          ...(networks.length > 0 ? [edit] : []),
        ),
      ];
    }

    const tabs = el(
      'div',
      { class: 'ff-tabs panel-tabs', role: 'tablist' },
      ...(
        [
          ['overview', 'Overview', 'All networks side by side, and this one'],
          ['flow', 'Flow', 'Goods made, used, spoiled and traded a day, over the last season'],
          ['roads', 'Roads', 'Pave the ways porters relay goods over between depots'],
          ['lines', 'Stock lines', 'Keep and Make up to for each good'],
          ['rations', 'Rations', 'The best meal each building type may eat'],
        ] as const
      ).map(([id, label, tip]) => {
        const b = el(
          'button',
          { role: 'tab', 'aria-selected': id === netTab ? 'true' : 'false', title: tip, 'data-tab': id },
          label,
        );
        b.onclick = () => {
          netTab = id;
          lastNet = '';
          confirmLift = null;
          renderNetwork();
          refreshHighlights();
          void pollFlow();
          void pollRoads();
        };
        return b;
      }),
    );
    netPanel.classList.toggle('wide', netTab === 'overview' || netTab === 'flow' || netTab === 'roads');
    const body: Node[] = [el('div', { class: 'ff-title' }, ...title, close), tabs];
    if (netTab === 'overview') {
      body.push(...networksOverview(networks));
      netPanel.replaceChildren(...body);
      return;
    }
    if (netTab === 'flow') {
      body.push(...flowTab());
      netPanel.replaceChildren(...body);
      return;
    }
    if (netTab === 'roads') {
      body.push(...roadsBody());
      netPanel.replaceChildren(...body);
      return;
    }

    // Stock lines: other networks' trade houses may order stock above Keep;
    // workshops stop at Make up to. Neither number limits the other. Trade
    // houses here import up to Keep, or up to Make up to for a hub line.
    const trading = (snap.trade?.houses ?? []).some((h) => h.network === network);
    const own = netData?.lines?.lines ?? {};
    const table = el(
      'table',
      {},
      el(
        'tr',
        {},
        el('th', {}, 'Good'),
        el('th', {}, 'Stock'),
        el('th', { title: LINE_HELP.min }, 'Keep'),
        el('th', { title: LINE_HELP.max }, 'Make up to'),
        el('th', { title: LINE_HELP.to }, 'Import to'),
      ),
    );
    const shown = new Set((netData?.stock ?? []).map((l) => l.good));
    const rows = [...(netData?.stock ?? [])];
    // Lines set for goods the network doesn't hold yet.
    for (const good of Object.keys(own)) {
      if (!shown.has(good)) rows.push({ good, stock: 0, min: own[good]!.min, max: own[good]!.max });
    }
    for (const line of rows) {
      const mine = own[line.good];
      const edit = createLineEditor({
        line: { min: line.min, max: line.max, importTo: mine?.importTo ?? 'nothing' },
        label: goodName(line.good),
        onSet: (next) => void send(lineCommand(line.good, network, next)).then(pollNetwork),
      });
      const coming = netData?.coming[line.good] ?? 0;
      table.append(
        el(
          'tr',
          {
            class: mine ? '' : 'default-line',
            title: mine ? '' : 'Default line',
          },
          el('td', {}, goodLabel(line.good)),
          el('td', {}, String(line.stock), coming > 0 ? el('span', { class: 'good' }, ` +${coming}`) : ''),
          el('td', {}, edit.min),
          el('td', {}, edit.max),
          el('td', {}, edit.to),
        ),
      );
      for (const w of netData?.waits ?? [])
        if (w.good === line.good)
          table.append(
            el('tr', { class: 'line-wait' }, el('td', { colspan: 5, class: 'warn' }, waitText(w, netName))),
          );
      shown.add(line.good);
    }
    const goods = (snap.logistics?.goods ?? []).filter((g) => !shown.has(g));
    let addLine: HTMLElement | null = null;
    if (goods.length > 0) {
      const add = el(
        'select',
        {},
        el('option', { value: '' }, 'Add a good…'),
        ...goods.map((g) => el('option', { value: g }, goodName(g))),
      );
      const edit = createLineEditor({
        line: { min: 10, max: 10, importTo: 'nothing' },
        label: 'the new line',
        onSet: () => undefined,
      });
      const ok = el('button', {}, 'Set');
      ok.onclick = () => {
        if (!add.value) return;
        ok.blur();
        void send(lineCommand(add.value, network, edit.value())).then(pollNetwork);
      };
      // A line of its own under the table: in a row of it, its wide controls would widen every column.
      addLine = el('div', { class: 'add-line' }, add, edit.min, edit.max, edit.to, ok);
    }
    if (netTab === 'lines') body.push(table, ...(addLine ? [addLine] : []));
    if (netTab === 'lines')
      body.push(
        el(
          'div',
          { class: 'dim' },
          trading
            ? 'Only stock above Keep may go to other networks. Workshops stop at Make up to. Neither number limits the other. Trading posts import nothing, up to Keep, or up to Make up to for a hub.'
            : 'Only stock above Keep may go to other networks by trade. Workshops stop at Make up to. Neither number limits the other.',
        ),
      );

    // Ration caps: the best meal each building type may eat in this network.
    const caps = netData?.settings?.rationCaps ?? {};
    const rations = el('table', {});
    for (const [building, tier] of Object.entries(caps).sort(([a], [b]) =>
      buildingName(a) < buildingName(b) ? -1 : 1,
    )) {
      const select = el(
        'select',
        {},
        ...catalog.rationTiers.map((t) => el('option', { value: t.id }, t.name)),
      );
      select.value = tier;
      select.onchange = () => void send(`ration ${building} ${select.value} ${network}`).then(pollNetwork);
      rations.append(el('tr', {}, el('td', {}, buildingName(building)), el('td', {}, select)));
    }
    if (netTab === 'rations')
      body.push(
        Object.keys(caps).length > 0
          ? rations
          : el('div', { class: 'dim' }, 'No building here eats yet. Caps show once one does.'),
        el('div', { class: 'dim' }, 'The best meal each kind of building may eat in this network.'),
      );
    netPanel.replaceChildren(...body);
  }

  /** The Flow tab: per good, a day's average made, used, traded in and out, and the stock's change. */
  function flowTab(): Node[] {
    if (!flowData) return [el('div', { class: 'dim' }, 'Loading…')];
    const days = flowData.days.map((d) => d.networks[String(network)]).filter((x) => x !== undefined);
    if (days.length === 0)
      return [
        el('div', { class: 'dim' }, 'Nothing yet: the flow shows once this network has had a full day.'),
      ];
    const n = days.length;
    const goods = new Set<string>();
    for (const d of days)
      for (const r of [d.stock, d.made, d.used, d.spoiled, d.tradeIn, d.tradeOut])
        for (const g of Object.keys(r)) goods.add(g);
    const avg = (pick: (d: NetworkDay) => Record<string, number>, g: string) =>
      days.reduce((a, d) => a + (pick(d)[g] ?? 0), 0) / n;
    const fmt = (x: number) =>
      x === 0 ? '—' : Math.abs(x) >= 10 ? String(Math.round(x)) : Math.abs(x) < 0.05 ? '<0.1' : x.toFixed(1);
    const signed = (x: number) => (x >= 0.05 ? `+${fmt(x)}` : x <= -0.05 ? `−${fmt(-x)}` : '±0');
    const rows = [...goods].map((g) => {
      const last = days[n - 1]!.stock[g] ?? 0;
      const change = n > 1 ? (last - (days[0]!.stock[g] ?? 0)) / (n - 1) : 0;
      return {
        g,
        stock: last,
        made: avg((d) => d.made, g),
        used: avg((d) => d.used, g),
        spoiled: avg((d) => d.spoiled, g),
        tin: avg((d) => d.tradeIn, g),
        tout: avg((d) => d.tradeOut, g),
        change,
      };
    });
    rows.sort(
      (a, b) => b.made + b.used + b.tin + b.tout - (a.made + a.used + a.tin + a.tout) || b.stock - a.stock,
    );
    const head = (label: string, title: string, cls = '') => el('th', { title, class: cls }, label);
    const table = el(
      'table',
      { class: 'compare flow' },
      el(
        'tr',
        {},
        head('Good', '', 'l'),
        head('Stock', 'In its depots and on the way in, at the end of the last day'),
        head('Made', 'Made a day by its workshops'),
        head('Used', 'Taken in a day by its workshops'),
        head('Spoiled', 'Went bad a day'),
        head('Trade in', 'Brought in a day by trade caravans'),
        head('Trade out', 'Taken out a day by trade caravans'),
        head('Change', 'How the stock changed a day: building and the Charter count here too'),
      ),
    );
    for (const r of rows)
      table.append(
        el(
          'tr',
          {},
          el('td', { class: 'l' }, goodLabel(r.g)),
          el('td', {}, String(r.stock)),
          el('td', {}, fmt(r.made)),
          el('td', {}, fmt(r.used)),
          el('td', { class: r.spoiled > 0 ? 'bad' : '' }, fmt(r.spoiled)),
          el('td', {}, fmt(r.tin)),
          el('td', {}, fmt(r.tout)),
          el('td', { class: r.change <= -0.05 ? 'bad' : '' }, n > 1 ? signed(r.change) : '—'),
        ),
      );
    return [
      el('div', { class: 'dim' }, `A day, on average over the last ${n} ${n === 1 ? 'day' : 'days'}.`),
      table,
    ];
  }

  /** Per network: the numbers its row in the overview shows. */
  function networksCompared(networks: number[]) {
    const depots = snap.logistics?.depots ?? [];
    return networks.map((n) => {
      const pop = snap.population?.networks.find((p) => p.network === n);
      const own = index.things.filter(
        (t) =>
          t.kind === 'building' &&
          !isUnderConstruction(t) &&
          !isClosed(t.info) &&
          networkAt(t.col, t.row) === n,
      );
      const working = own.filter(
        (t) => t.kind === 'building' && (t.info.status === Status.Working || t.info.status === Status.Ready),
      ).length;
      return {
        n,
        depots: depots.filter((d) => d.network === n && d.parent === undefined).length,
        pop: pop?.pop ?? 0,
        capacity: pop?.capacity ?? 0,
        free: pop?.free ?? 0,
        porters: pop?.porters ?? 0,
        fuel: pop?.firewoodHave ?? 0,
        cold: pop?.coldHouses ?? 0,
        penalty: pop?.penaltyPercent ?? 0,
        working,
        buildings: own.length,
        trade: (snap.trade?.houses ?? []).filter((h) => h.network === n).length,
      };
    });
  }

  /** The Overview tab: every network side by side; a row click picks it. */
  function networksOverview(networks: number[]): Node[] {
    if (networks.length === 0) return [el('div', { class: 'dim' }, 'No depots yet.')];
    const head = (label: string, title: string, cls = '') => el('th', { title, class: cls }, label);
    const table = el(
      'table',
      { class: 'compare' },
      el(
        'tr',
        {},
        head('Network', '', 'l'),
        head('Depots', 'Depots, the HQ included; add-ons not counted'),
        head('Settlers', 'Settlers and home places'),
        head('Free', 'Settlers free to take work'),
        head('Porters', 'Porters living at its depots'),
        head('Fuel', 'Fuel homes may burn, counted in firewood'),
        head('Cold', 'Cold homes, and how much slower settlers work'),
        head('Working', 'Buildings at work, of all finished ones you have not closed'),
        head('Trade', 'Trading posts'),
      ),
    );
    for (const r of networksCompared(networks)) {
      const tr = el(
        'tr',
        { class: r.n === network ? 'on' : '', tabindex: 0, title: 'Show this network' },
        el('td', { class: 'l' }, netTag(r.n)),
        el('td', {}, String(r.depots)),
        el('td', {}, `${r.pop} / ${r.capacity}`),
        el('td', {}, String(r.free)),
        el('td', {}, String(r.porters)),
        el('td', { class: r.fuel === 0 ? 'bad' : '' }, String(r.fuel)),
        el(
          'td',
          { class: r.cold > 0 ? 'bad' : '' },
          r.cold > 0 ? `${r.cold}${r.penalty > 0 ? ` · −${r.penalty}%` : ''}` : '—',
        ),
        el(
          'td',
          { class: r.buildings > 0 && r.working * 2 < r.buildings ? 'bad' : '' },
          r.buildings > 0 ? `${r.working} of ${r.buildings}` : '—',
        ),
        el('td', {}, r.trade > 0 ? String(r.trade) : '—'),
      );
      const pickIt = () => {
        if (network === r.n) return;
        network = r.n;
        netData = null;
        lastNet = '';
        renderNetwork();
        void pollNetwork();
      };
      tr.onclick = pickIt;
      tr.onkeydown = (e) => {
        if (e.key === 'Enter') pickIt();
      };
      table.append(tr);
    }
    const pop = snap.population?.networks.find((p) => p.network === network);
    const facts: Node[] = pop
      ? [
          el('h3', {}, netName(network)),
          row('Settlers', `${pop.pop} / ${pop.capacity} (${pop.free} free, ${pop.employed} at work)`),
          row('Porters', String(pop.porters)),
          row('Fuel', `${pop.firewoodHave} firewood`),
        ]
      : [];
    return [table, ...facts, ...portersByDepot()];
  }

  /** This network's depots and porter lodges: porters there, wanted, and at work now. A row click goes there. */
  function portersByDepot(): Node[] {
    const depots = depotsWithPorters(snap.logistics?.depots ?? [], network);
    if (depots.length === 0) return [];
    const head = (label: string, title: string, cls = '') => el('th', { title, class: cls }, label);
    const table = el(
      'table',
      { class: 'compare porters' },
      el(
        'tr',
        {},
        head('Depot', '', 'l'),
        head('Present', 'Porters who live and work there'),
        head('Wanted', 'Porters it is set to have'),
        head('Busy', 'Porters walking to a load or carrying one right now'),
      ),
    );
    for (const d of depots) {
      const short = d.staff < d.wanted;
      const tr = el(
        'tr',
        { tabindex: 0, title: 'Show it on the map' },
        el('td', { class: 'l' }, `${d.parent === undefined ? '' : '↳ '}${depotName(d)}`),
        el('td', { class: short ? 'bad' : '' }, String(d.staff)),
        el('td', {}, String(d.wanted)),
        el('td', {}, String(d.busy)),
      );
      const show = () => {
        const thing = index.things.find((t) => t.kind === 'depot' && t.id === d.id);
        if (thing) showThing(thing);
      };
      tr.onclick = show;
      tr.onkeydown = (e) => {
        if (e.key === 'Enter') show();
      };
      table.append(tr);
    }
    return [el('h3', {}, 'Porters by depot'), table];
  }

  window.setInterval(() => {
    void pollDetail();
    void pollWay();
    void pollNetwork();
    if (infoTab === 'storage') void stock.poll();
  }, POLL_MS);

  // Last, once every helper above is defined.
  renderBuildBar();
  void query<typeof buildingTypes>('building-types').then((types) => {
    buildingTypes = types ?? [];
    renderBuildBar();
  });
  void query<ExtensionTypeInfo[]>('extension-types').then((types) => {
    extensionTypes = types ?? [];
    lastInfo = '';
  });
  void query<typeof houseLevels>('house-levels').then((levels) => {
    houseLevels = levels ?? [];
    lastInfo = '';
  });
  void query<{ type: string; levels: (typeof depotLevels)[string] }[]>('depot-types').then((types) => {
    depotLevels = Object.fromEntries((types ?? []).map((x) => [x.type, x.levels]));
    depotRadius = Object.fromEntries((types ?? []).map((x) => [x.type, x.levels[0]?.radius ?? 0]));
    lastInfo = '';
  });
  void query<typeof siteCosts>('site-costs').then((costs) => {
    siteCosts = costs ?? [];
    renderBuildBar();
  });
  void query<ResourceInfo[]>('resources').then((list) => {
    resourceInfo = list ?? [];
    refreshHighlights();
  });

  /** Say when a building type opens up, once per unlock. */
  function tellUnlocks(recent: UnlocksSnapshot['recent']): void {
    const newest = recent.at(-1)?.seq ?? 0;
    // The first snapshot may carry unlocks from before this page loaded.
    const quiet = lastUnlock < 0;
    if (newest <= lastUnlock) return;
    const fresh = recent.filter((r) => r.seq > lastUnlock);
    lastUnlock = newest;
    renderBuildBar();
    if (quiet) return;
    // A trade house and the post it founds share a name: say it once.
    const names = new Set(fresh.map((r) => buildingName(r.building)));
    goodNews(`Unlocked: ${[...names].join(', ')}`);
  }

  /** Say when the settlement reaches a new era, once per rank-up. */
  function tellRank(): void {
    if (!eras) return;
    const newest = eras.ranks.at(-1)?.seq ?? 0;
    const quiet = lastRank < 0;
    if (newest <= lastRank) return;
    lastRank = newest;
    if (quiet || newest === 0) return;
    const reached = eras.eras[eras.ranks.at(-1)!.era];
    if (!reached) return goodNews('Every era reached!');
    const opened = limitsOpened(houseLevels, `rank-${reached.id}`);
    goodNews(
      `Your settlement is now a ${reached.name}${opened.length > 0 ? `, with ${opened.join(' and ')}` : ''}!`,
    );
  }

  /** Say when a charter tier is filled, once per tier. */
  function tellCharter(): void {
    const c = snap.charter;
    if (!c) return;
    const newest = c.finished.at(-1)?.seq ?? 0;
    const quiet = lastCharter < 0;
    if (newest <= lastCharter) return;
    lastCharter = newest;
    if (quiet || newest === 0) return;
    const name = c.tiers[c.finished.at(-1)!.tier]?.name ?? 'charter';
    const opens = c.tiers[c.finished.at(-1)!.tier]?.rewards ?? [];
    goodNews(`${name} filled!${opens.length > 0 ? ` ${opens.join('. ')}.` : ''}`);
  }

  /** Say when a road is finished. */
  function tellRoads(): void {
    const roads = snap.roads?.roads;
    if (!roads) return;
    const before = layingRoads;
    layingRoads = new Set(roads.filter((r) => r.todo > 0).map((r) => r.id));
    for (const r of roads) {
      if (r.todo > 0 || !before?.has(r.id) || stoppedRoads.has(r.id)) continue;
      const name = (id: number) => {
        const d = snap.logistics?.depots.find((x) => x.id === id);
        return d ? depotName(d) : `Depot ${id}`;
      };
      goodNews(`Road paved: ${name(r.from)} to ${name(r.to)}`);
    }
  }

  /** Say when a founding party has built its trading post. */
  function tellParties(): void {
    const now = snap.trade?.parties ?? [];
    for (const d of newPosts(parties, now, index.depots))
      goodNews(`Trading post founded: ${netName(d.network)}`);
    parties = now;
  }

  const raidersHost: RaidersTextHost = {
    depot(at) {
      const d = index.depots.find((x) => x.col === at.col && x.row === at.row);
      return d ? depotName(d) : 'a depot that is gone';
    },
    goodName,
    buildingName,
    show: (at) => renderer.lookAt(at.col, at.row),
  };

  const names = { goodName, buildingName };

  /** Write what raiders did into the message log, once each. */
  function tellRaids(): void {
    const news = snap.raiders?.news ?? [];
    const before = lastRaid;
    lastRaid = news.at(-1)?.seq ?? 0;
    // The first snapshot may carry news from before this page loaded.
    if (before < 0) return;
    for (const n of news) {
      const told = n.seq > before ? raidNewsText(n, raidersHost) : null;
      if (!told) continue;
      say(told.text);
      host.sound?.news(told.tone);
      messages.add({
        ...told,
        day: n.day,
        actionLabel: 'Show where',
        action: () => raidersHost.show(n),
      });
      renderBuildBar();
    }
  }

  /** Say when the merchant comes and goes, once each. */
  function tellMerchant(): void {
    const news = snap.merchant?.news ?? [];
    const before = lastMerchant;
    lastMerchant = news.at(-1)?.seq ?? 0;
    if (before < 0) return;
    for (const n of news) {
      if (n.seq <= before) continue;
      const told = merchantNewsText(n, goodName);
      say(told.text, 'good');
      host.sound?.news('good');
      messages.add({
        ...told,
        day: n.day,
        tone: 'good',
        ...(n.kind === 'arrived'
          ? {
              actionLabel: 'Show the merchant',
              action: () => {
                renderer.lookAt(n.col, n.row);
                if (merchantHere()) openMerchant();
              },
            }
          : {}),
      });
      renderBuildBar();
    }
  }

  /** Say when other people settle, ask for something, take it badly or leave, once each. */
  function tellNeighbours(): void {
    const news = snap.rivals?.news ?? [];
    const before = lastNeighbours;
    lastNeighbours = news.at(-1)?.seq ?? 0;
    if (before < 0) return;
    for (const n of news) {
      if (n.seq <= before) continue;
      // The alert with the answers tells of a demand, in the messages too.
      if (n.kind === 'demand') continue;
      const told = neighbourNewsText(n, names);
      say(told.text);
      host.sound?.news(told.tone);
      messages.add({
        ...told,
        day: n.day,
        actionLabel: 'Show where',
        action: () => renderer.lookAt(n.col, n.row),
      });
      renderBuildBar();
    }
  }

  /** Say what caravans to the neighbours bring home and how agreements end, once each. */
  function tellAbroad(): void {
    const news = snap.trade?.news ?? [];
    const before = lastAbroad;
    lastAbroad = news.at(-1)?.seq ?? 0;
    if (before < 0) return;
    for (const n of news) {
      if (n.seq <= before) continue;
      const { text, detail, quiet } = abroadNewsText(n, goodName);
      if (!quiet) {
        say(text);
        host.sound?.news('warn');
      }
      messages.add({ text, detail, day: n.day, tone: quiet ? 'good' : 'warn' });
      renderBuildBar();
    }
  }

  /** Say when hungry soldiers desert. */
  function tellDesertions(): void {
    const posts = snap.military?.posts ?? [];
    const before = deserted;
    deserted = new Map(posts.map((p) => [p.id, p.deserted ?? 0]));
    if (!before) return;
    for (const { post, text } of desertions(before, posts, buildingName)) {
      say(text);
      host.sound?.news('danger');
      messages.add({
        day: today(),
        text,
        tone: 'danger',
        actionLabel: 'Show where',
        action: () => renderer.lookAt(post.col, post.row),
      });
      renderBuildBar();
    }
  }

  /** Say when a dry summer or a hard winter starts. */
  function tellBadSeason(): void {
    const now = snap.seasons?.now ?? null;
    const before = lastBadSeason;
    lastBadSeason = now;
    // A game loaded in the middle of one: the date's tooltip has it.
    if (before === undefined) return;
    const text = badSeasonNews(before, now);
    if (!text) return;
    say(text);
    host.sound?.news('warn');
    messages.add({ day: today(), text, tone: 'warn' });
    renderBuildBar();
  }

  /** Once a season is over: what went bad in it, if anything did. */
  async function tellSpoiled(): Promise<void> {
    if (!snap.time) return;
    const per = Math.max(1, snap.time.daysPerSeason);
    const season = Math.floor(today() / per);
    const over = lastSeason;
    lastSeason = season;
    // The first snapshot may come at any time: only a season seen ending is told.
    if (over < 0 || season <= over) return;
    const answer = await query<HistorySnapshot>(`daily-stats ${over * per}`);
    const spoiled = spoiledBetween(answer?.days ?? [], over * per, (over + 1) * per);
    const text = spoiledText(snap.time.seasons[over % snap.time.seasons.length] ?? '', spoiled, goodName);
    if (!text) return;
    say(text);
    host.sound?.news('warn');
    messages.add({
      day: today(),
      text,
      detail: 'Went bad in depots, on doorsteps and at workplaces.',
      tone: 'warn',
      actionLabel: 'Open the network panel: what spoiled, by good',
      action: () => openNetwork(network, 'flow'),
    });
    renderBuildBar();
  }

  /** Say when settlers give up and leave, once per change. */
  function tellLeaving(): void {
    const left = snap.outcome?.left;
    if (!left) return;
    const quiet = lastLeft < 0;
    const before = lastLeft;
    lastLeft = left.total;
    if (quiet || left.total <= before) return;
    // Why, roughly: whichever reasons have grown since the game began.
    say(leftText(left.total - before, left.cold, left.hungry, left.homes));
    host.sound?.news('warn');
  }

  /** The defeat screen, once, when the settlement falls. */
  function showDefeat(): void {
    const o = snap.outcome;
    if (!o?.defeat || defeatShown) return;
    defeatShown = true;
    host.sound?.news('danger');
    if (placing) stopPlacing();
    const lines = ranOutLines(o, (day) => `day ${day + 1}`);
    const close = el('button', { class: 'ff-btn' }, 'Keep watching');
    close.onclick = () => (defeatScreen.hidden = true);
    const actions = el('div', { class: 'actions' }, close);
    if (host.openMenu) {
      const menu = el('button', { class: 'ff-btn primary' }, 'Main menu');
      menu.onclick = () => {
        defeatScreen.hidden = true;
        host.openMenu!();
      };
      actions.append(menu);
    }
    const left = o.left.total;
    defeatScreen.replaceChildren(
      el(
        'div',
        { class: 'ff-panel card', role: 'dialog', 'aria-label': 'Settlement fallen' },
        el('h2', { class: 'ff-title' }, 'The settlement has fallen'),
        el('p', { class: 'reason' }, `${defeatReasonText(o.defeat.reason)} Day ${o.defeat.day + 1}.`),
        el('h3', {}, 'What ran out'),
        lines.length > 0
          ? el('ul', {}, ...lines.map((line) => el('li', {}, line)))
          : el('p', { class: 'none' }, 'Nothing the settlement lived on ran out.'),
        el(
          'p',
          { class: 'left' },
          left > 0
            ? `${left} settlers gave up and left: ${o.left.cold} over cold homes, ${o.left.hungry} over hunger${o.left.homes ? `, ${o.left.homes} when their home fell a level` : ''}.`
            : 'Nobody left over shortages.',
          o.killed ? ` Raiders killed ${o.killed === 1 ? '1 settler' : `${o.killed} settlers`}.` : '',
        ),
        actions,
      ),
    );
    defeatScreen.hidden = false;
  }

  /** Say why a place command did nothing, once per rejection. */
  function tellRejections(rejections: readonly BuildRejection[]): void {
    const newest = rejections.at(-1)?.seq ?? 0;
    // The first snapshot may carry old rejections from before this page loaded.
    const quiet = lastRejection < 0;
    if (newest <= lastRejection) return;
    lastRejection = newest;
    if (quiet) return;
    const r = rejections.at(-1)!;
    // A party that turned back is far from what the player looks at: into the log too.
    if (parties.some((p) => p.col === r.col && p.row === r.row)) {
      const text = `A founding party turned back: ${reasonText(r.reason)}`;
      say(text);
      messages.add({ day: today(), text, tone: 'warn' });
      host.sound?.news('warn');
      renderBuildBar();
    } else refuse(`Not built at ${r.col}, ${r.row}: ${reasonText(r.reason)}`);
  }

  return {
    setClock(next: ClockState) {
      if (next.paused === clock.paused && next.speed === clock.speed) return;
      clock = { paused: next.paused, speed: next.speed };
      drawSpeeds();
    },
    update(snapshot: Snapshot) {
      const m = snapshot.modules;
      snap = uiSnapshot(snapshot);
      if (chosenStance && snapshot.tick > chosenStance.tick) chosenStance = null;
      wishes.seen(snapshot.tick);
      netName = networkNamer(snap.logistics?.depots ?? []);
      if (buildingsWindow.isOpen()) buildingsWindow.update(buildingRows());
      if (snap.time) statsWindow.onDay(Math.floor(snap.time.tick / Math.max(1, snap.time.ticksPerDay)));
      const wasFounded = started ? index.founded : null;
      started = true;
      index = new MapIndex(snap);
      if (wasFounded !== index.founded) {
        renderBuildBar();
        // A new game: the HQ tool is in hand from the start.
        if (wasFounded === null && !index.founded) startPlacing(SPECIAL_KINDS['headquarters']!);
        // Founded some other way (the console, a save): put the HQ tool down.
        if (index.founded && placing && kindOf(placing.id).rule === 'hq') stopPlacing();
      }
      cutOff = new Set(cutOffTiles(snap.logistics?.cutOff).map((t) => `${t.col},${t.row}`));
      // Something was built or removed: the rules may answer differently now.
      const signature = index.things
        .map((t) => `${t.kind}:${t.id}:${t.col},${t.row}`)
        .sort()
        .concat(snap.raiders?.camp ? [`camp:${snap.raiders.camp.col},${snap.raiders.camp.row}`] : [])
        .concat((snap.rivals?.town?.buildings ?? []).map((b) => `neighbour:${b.col},${b.row}`))
        .concat(snap.merchant?.visit ? [`merchant:${snap.merchant.visit.state}`] : [])
        .join(';');
      // New finds change where mines may go, too.
      const version = snap.knowledge?.version ?? 0;
      if (signature !== thingsSignature || version !== knowledgeVersion) {
        if (version !== knowledgeVersion && marker) void refreshMarker();
        thingsSignature = signature;
        knowledgeVersion = version;
        verdicts.clear();
        verdictsAsked.clear();
        facings.clear();
        reaches.clear();
        routes.clear();
        routesFound.clear();
      }
      const world = m['world'] as WorldSnapshot | undefined;
      startZone = world?.startZone ?? null;
      tellRejections(world?.rejections ?? []);
      tellUnlocks(snap.unlocks?.recent ?? []);
      eras = m['eras'] as ErasSnapshot | undefined;
      goals.update(eras, (milestone) => limitsOpened(houseLevels, milestone));
      tellRank();
      tellCharter();
      tellRoads();
      tellParties();
      tellRaids();
      tellMerchant();
      tellNeighbours();
      tellAbroad();
      tellDesertions();
      tellLeaving();
      void tellSpoiled();
      tellBadSeason();
      showDefeat();
      if (selected) {
        selected = index.same(selected) ?? null;
        if (!selected) {
          detail = null;
          if (moving) stopMoving();
        }
      }
      // The fallen leave the selection.
      if (squad.length > 0) {
        const alive = squadMen().map((x) => x.id);
        if (alive.length === 0) select(null);
        else squad = alive;
        if (pointerOnMap) queueHover();
      }
      renderTop();
      renderInfo();
      renderStock();
      renderNetwork();
      renderLegend();
      renderMinimap();
      refreshHighlights();
    },
    cancel: () => {
      if (keySheet.isOpen()) keySheet.close();
      else if (statsWindow.isOpen()) statsWindow.close();
      else if (buildingsWindow.isOpen()) buildingsWindow.close();
      else if (messages.isOpen()) messages.close();
      else if (linking !== null) stopLinking();
      else if (moving) stopMoving();
      else if (placing) stopPlacing();
      else if (!palette.hidden) togglePalette();
      else if (infoTab !== 'general' && selected) setTab('general');
      else if (selected || squad.length > 0 || bartering || visiting) select(null);
      else if (marker) {
        marker = null;
        renderInfo();
        refreshHighlights();
      } else if (networkOpen) toggleNetwork();
      else return false;
      return true;
    },
    state: () => ({ placing, selected, hover }),
  };
}

/** What the next depot level gives: only what changes (upgrades grow the area; storage and porters come from add-ons). */
export function levelGains(
  now: { radius: number; storage: number; porterSlots: number },
  next: { radius: number; storage: number; porterSlots: number },
): string {
  const parts: string[] = [];
  if (next.radius !== now.radius) parts.push(`area ${now.radius} → ${next.radius} tiles`);
  if (next.storage !== now.storage) parts.push(`storage ${now.storage} → ${next.storage}`);
  if (next.porterSlots !== now.porterSlots) parts.push(`porters ${now.porterSlots} → ${next.porterSlots}`);
  return capital(parts.join(', '));
}
