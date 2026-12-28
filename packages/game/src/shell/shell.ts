/// The game shell: start screen, new game, load and save, the in-game menu and
/// settings. It never touches the simulation: it hands the host a game to start
/// and asks the host to save.
import { el } from '../ui/dom';
import { DIFFICULTIES, startRules, type Difficulty } from '../sim/difficulty';
import { optionalGameMods } from '../sim/gameMods';
import {
  encodeMapCode,
  MAP_OPTIONS,
  NORMAL_MAP,
  parseMapCode,
  RAIDERS_CHOICES,
  RULE_OPTIONS,
  type GameRules,
  type MapSettings,
} from '../sim/mapSettings';
import type { GameSetup } from '../sim/saveGame';
import {
  DEFAULT_PREFS,
  isKey,
  isModifier,
  KEY_ACTIONS,
  keyConflicts,
  keyName,
  MOUSE,
  savePrefs,
  type KeyAction,
  type Prefs,
} from './prefs';
import {
  deleteSave,
  exportSave,
  importSave,
  listSaves,
  newSaveId,
  putSave,
  type SaveRecord,
} from './saveStore';
import { SHELL_CSS } from './shellCss';

/** What the player chose to play. */
export type Launch = { kind: 'new'; setup: GameSetup } | { kind: 'load'; record: SaveRecord };

export interface ShellHost {
  /** Start a game. Called from the start screen, or from the game menu to leave the running game. */
  launch(launch: Launch): void;
  /** Leave the running game for the start screen. */
  quitToMenu(): void;
  /** Make a save of the running game (the shell names and stores it). */
  save(): Promise<Omit<SaveRecord, 'id' | 'name' | 'savedAt'>>;
  /** Pause or resume the running game while its menu is open. */
  setMenuOpen(open: boolean): void;
  prefsChanged(prefs: Prefs): void;
}

export interface Shell {
  showStart(): void;
  /** A game is running: Escape now opens the game menu. */
  setInGame(setup: GameSetup): void;
  /** Loading progress, 0..1, or null to hide it. */
  showLoading(text: string, fraction: number | null): void;
  openMenu(): void;
  closeMenu(): void;
  readonly menuOpen: boolean;
  /** A short message at the bottom of the screen. */
  notify(text: string, bad?: boolean): void;
}

type View = 'start' | 'new' | 'load' | 'save' | 'settings' | 'menu' | 'loading';

const randomSeed = () => Math.floor(Math.random() * 0x1_0000_0000);

function formatAgo(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Game time from ticks, as hours and minutes played at normal speed. */
function played(ticks: number): string {
  const minutes = Math.floor(ticks / 600);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

export function createShell(root: HTMLElement, host: ShellHost, prefs: Prefs): Shell {
  document.head.append(el('style', {}, SHELL_CSS));
  const overlay = el('div', { id: 'shell', class: 'ff', hidden: true });
  const column = el('div', { class: 'shell-column' });
  /** Tabs sit above the panel, outside it (settings). */
  const tabSlot = el('div', { class: 'shell-tabs' });
  const card = el('div', { class: 'shell-card' });
  const toast = el('div', { id: 'shell-toast', class: 'ff-toast', hidden: true });
  const menuButton = el(
    'button',
    { id: 'shell-menu-button', class: 'ff-btn icon', title: 'Game menu (Esc)', hidden: true },
    '☰',
  );
  column.append(tabSlot, card);
  overlay.append(column);
  root.append(overlay, toast, menuButton);

  let view: View | null = null;
  let inGame: GameSetup | null = null;
  let toastTimer = 0;
  /** The action waiting for its new key in the controls view. */
  let capturing: KeyAction | null = null;

  const notify = (text: string, bad = false) => {
    toast.textContent = text;
    toast.className = `ff-toast ${bad ? 'bad' : 'good'}`;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast.hidden = true), 4000);
  };

  const button = (label: string, onClick: () => void, attrs: Record<string, string | boolean> = {}) => {
    const b = el('button', attrs, label);
    b.onclick = onClick;
    return b;
  };
  const back = () => show(inGame ? 'menu' : 'start');
  /** The timber title bar of a panel view; its close button goes back. */
  const header = (title: string) =>
    el('div', { class: 'ff-title' }, title, button('✕', back, { class: 'close', title: 'Back (Esc)' }));

  function show(next: View | null): void {
    const wasMenu = view !== null && view !== 'loading' && inGame !== null;
    view = next;
    capturing = null;
    menuButton.title = `Game menu (${keyName(prefs.controls.keys.menu)})`;
    overlay.hidden = next === null;
    overlay.className = `ff ${inGame ? 'in-game' : 'title'}`;
    menuButton.hidden = inGame === null || next !== null;
    card.replaceChildren();
    tabSlot.replaceChildren();
    const panelView = next === 'new' || next === 'load' || next === 'save' || next === 'settings';
    card.className = `shell-card view-${next ?? 'none'}${panelView ? ' ff-panel' : ''}`;
    const isMenu = next !== null && next !== 'loading' && inGame !== null;
    if (wasMenu !== isMenu) host.setMenuOpen(isMenu);
    switch (next) {
      case 'start':
        renderStart();
        break;
      case 'new':
        renderNew();
        break;
      case 'load':
        void renderLoad();
        break;
      case 'save':
        void renderSave();
        break;
      case 'settings':
        renderSettings('graphics');
        break;
      case 'menu':
        renderMenu();
        break;
      default:
        break;
    }
    card.querySelector<HTMLElement>('[autofocus]')?.focus();
  }

  // ---- Start screen ---------------------------------------------------------
  function renderStart(): void {
    const title = el(
      'div',
      { class: 'shell-title' },
      el('h1', {}, 'Firstfolk'),
      el('p', {}, 'Settle a new land'),
    );
    const list = el('div', { class: 'shell-buttons' });
    const cont = button('Continue', () => undefined, { class: 'big primary', hidden: true });
    list.append(
      cont,
      button('New game', () => show('new'), { class: 'big primary' }),
      button('Load game', () => show('load'), { class: 'big' }),
      button('Settings', () => show('settings'), { class: 'big' }),
    );
    card.append(
      title,
      list,
      el('div', { class: 'shell-foot' }, 'An early build. Saves stay in this browser.'),
    );
    // Continue = the newest save, once storage answers.
    void listSaves()
      .then((saves) => {
        const newest = saves[0];
        if (!newest || view !== 'start') return;
        cont.hidden = false;
        cont.title = `${newest.name} · ${newest.date}`;
        cont.onclick = () => host.launch({ kind: 'load', record: newest });
        list.querySelectorAll('button')[1]?.classList.remove('primary');
      })
      .catch(() => undefined);
  }

  // ---- New game -------------------------------------------------------------
  function renderNew(): void {
    let seed = randomSeed();
    let map: MapSettings = { ...NORMAL_MAP };
    const code = el('input', {
      class: 'code',
      spellcheck: 'false',
      autocomplete: 'off',
      title: 'A seed code gives the same world everywhere. Paste a friend’s, or type any number.',
    });
    const codeNote = el('div', { class: 'note' });
    const selects = new Map<keyof MapSettings, HTMLSelectElement>();
    const sync = () => {
      code.value = encodeMapCode(seed, map);
      code.classList.remove('bad');
      codeNote.textContent = 'Share this code to play the same world.';
      for (const [key, select] of selects) select.value = String(map[key]);
    };
    code.oninput = () => {
      const parsed = parseMapCode(code.value);
      if (!parsed) {
        code.classList.add('bad');
        codeNote.textContent = 'Not a seed code. Codes look like 1K2M4-9XFA3, or type a number.';
        return;
      }
      seed = parsed.seed;
      map = parsed.map;
      code.classList.remove('bad');
      codeNote.textContent = `Seed ${seed}`;
      for (const [key, select] of selects) select.value = String(map[key]);
    };
    code.onblur = () => {
      if (!code.classList.contains('bad')) sync();
    };
    const copy = button('Copy', () => {
      void navigator.clipboard?.writeText(code.value).then(
        () => notify('Seed code copied'),
        () => notify('Could not copy: select the code and copy it', true),
      );
    });
    const reroll = button('New seed', () => {
      seed = randomSeed();
      sync();
    });

    const grid = el('div', { class: 'shell-form' });
    for (const option of MAP_OPTIONS) {
      const select = el('select', { title: option.help });
      option.choices.forEach((c, i) => select.append(el('option', { value: String(i) }, c.label)));
      select.onchange = () => {
        map = { ...map, [option.key]: Number(select.value) };
        sync();
      };
      selects.set(option.key, select);
      grid.append(el('label', { title: option.help }, option.label), select);
    }
    // Game rules: not part of the map, so not in the seed code.
    let difficulty: Difficulty = 'normal';
    let rules: GameRules = startRules(difficulty);
    const ruleBoxes = new Map<(typeof RULE_OPTIONS)[number]['key'], HTMLInputElement>();
    const ruleGrid = el('div', { class: 'shell-form' });
    for (const option of RULE_OPTIONS) {
      const box = el('input', { type: 'checkbox', title: option.help });
      box.checked = rules[option.key];
      box.onchange = () => (rules = { ...rules, [option.key]: box.checked });
      ruleBoxes.set(option.key, box);
      ruleGrid.append(el('label', { title: option.help }, option.label), box);
    }
    const raiders = el('select', {});
    for (const c of RAIDERS_CHOICES) raiders.append(el('option', { value: c.id, title: c.help }, c.label));
    const raidersLabel = el('label', {}, 'Raiders');
    const showRaiders = () => {
      raiders.value = rules.raiders;
      raiders.title = RAIDERS_CHOICES.find((c) => c.id === rules.raiders)!.help;
      raidersLabel.title = raiders.title;
    };
    showRaiders();
    raiders.onchange = () => {
      rules = { ...rules, raiders: raiders.value as GameRules['raiders'] };
      showRaiders();
    };
    ruleGrid.append(raidersLabel, raiders);
    // Optional mods (experimental rule sets), one tick box each. Off unless ticked.
    let optional: string[] = [];
    const modBoxes: HTMLInputElement[] = [];
    for (const mod of optionalGameMods()) {
      const help = mod.description ?? '';
      const box = el('input', { type: 'checkbox', title: help });
      box.dataset['mod'] = mod.id;
      box.onchange = () =>
        (optional = box.checked ? [...optional, mod.id].sort() : optional.filter((id) => id !== mod.id));
      modBoxes.push(box);
      ruleGrid.append(el('label', { title: help }, mod.title ?? mod.id), box);
    }
    const level = el('select', {});
    for (const d of DIFFICULTIES) level.append(el('option', { value: d.id, title: d.help }, d.label));
    level.value = difficulty;
    const levelLabel = el('label', {}, 'Difficulty');
    const levelHelp = () => {
      level.title = DIFFICULTIES.find((d) => d.id === difficulty)!.help;
      levelLabel.title = level.title;
    };
    levelHelp();
    level.onchange = () => {
      difficulty = level.value as Difficulty;
      // Bad years follow the difficulty until the player says otherwise; the other rules stay as picked.
      rules = { ...rules, badYears: startRules(difficulty).badYears };
      ruleBoxes.get('badYears')!.checked = rules.badYears;
      levelHelp();
    };
    ruleGrid.prepend(levelLabel, level);
    const start = button(
      'Start',
      () => {
        if (code.classList.contains('bad')) return notify('Fix the seed code first', true);
        host.launch({
          kind: 'new',
          setup: {
            seed,
            map,
            rules: { ...rules },
            difficulty,
            ...(optional.length > 0 ? { optionalMods: [...optional] } : {}),
          },
        });
      },
      { class: 'primary' },
    );
    card.append(
      header('New game'),
      el('label', { class: 'field-label' }, 'Seed code'),
      el('div', { class: 'code-row' }, code, copy, reroll),
      codeNote,
      el('h3', {}, 'Map'),
      grid,
      el('h3', {}, 'Rules'),
      ruleGrid,
      el(
        'div',
        { class: 'shell-actions' },
        button(
          'Normal settings',
          () => {
            map = { ...NORMAL_MAP };
            rules = startRules(difficulty);
            for (const [key, box] of ruleBoxes) box.checked = rules[key];
            showRaiders();
            optional = [];
            for (const box of modBoxes) box.checked = false;
            sync();
          },
          { class: 'quiet' },
        ),
        start,
      ),
    );
    sync();
    start.focus();
  }

  // ---- Load -----------------------------------------------------------------
  async function renderLoad(): Promise<void> {
    const list = el('div', { class: 'save-list' }, el('div', { class: 'note' }, 'Reading saves…'));
    const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    file.onchange = async () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      try {
        const record = await importSave(f);
        await putSave(record);
        notify(`Imported “${record.name}”`);
        if (view === 'load') void renderLoad();
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error), true);
      }
    };
    card.replaceChildren(
      header('Load game'),
      list,
      el(
        'div',
        { class: 'shell-actions' },
        file,
        button('Import from file…', () => file.click(), { class: 'quiet' }),
      ),
    );
    let saves: SaveRecord[];
    try {
      saves = await listSaves();
    } catch (error) {
      list.replaceChildren(el('div', { class: 'note bad' }, `Could not read saves: ${String(error)}`));
      return;
    }
    if (view !== 'load') return;
    if (saves.length === 0) {
      list.replaceChildren(
        el('div', { class: 'note' }, 'No saved games yet. Import one from a file, or start a new game.'),
      );
      return;
    }
    list.replaceChildren(
      ...saves.map((record) => {
        let confirming = false;
        const del = button(
          'Delete',
          async () => {
            if (!confirming) {
              confirming = true;
              del.textContent = 'Delete for good?';
              del.classList.add('danger');
              return;
            }
            await deleteSave(record.id);
            notify(`Deleted “${record.name}”`);
            void renderLoad();
          },
          { class: 'quiet small' },
        );
        const row = el(
          'div',
          { class: 'save-row' },
          record.thumbnail ? el('img', { src: record.thumbnail, alt: '' }) : el('div', { class: 'thumb' }),
          el(
            'div',
            { class: 'save-info' },
            el('div', { class: 'save-name' }, record.name),
            el('div', { class: 'note' }, `${record.date} · ${played(record.game.tick)} played`),
            el(
              'div',
              { class: 'note' },
              `Saved ${formatAgo(record.savedAt)} · ${encodeMapCode(record.game.seed, record.game.map)}`,
            ),
          ),
          el(
            'div',
            { class: 'save-buttons' },
            button('Load', () => host.launch({ kind: 'load', record }), { class: 'primary small' }),
            button('Export', () => exportSave(record), { class: 'quiet small', title: 'Download as a file' }),
            del,
          ),
        );
        row.ondblclick = () => host.launch({ kind: 'load', record });
        return row;
      }),
    );
  }

  // ---- Save (in game) ---------------------------------------------------------
  async function renderSave(): Promise<void> {
    const name = el('input', {
      class: 'name',
      placeholder: 'Name this save',
      autofocus: true,
      maxlength: '60',
    });
    const list = el('div', { class: 'save-list compact' });
    let overwrite: SaveRecord | null = null;
    const doSave = async () => {
      const label = name.value.trim() || (overwrite?.name ?? '');
      if (!label) {
        name.focus();
        return notify('Give the save a name', true);
      }
      try {
        const made = await host.save();
        const record: SaveRecord = {
          ...made,
          id: overwrite && overwrite.name === label ? overwrite.id : newSaveId(),
          name: label,
          savedAt: Date.now(),
        };
        await putSave(record);
        notify(`Saved “${label}”`);
        show(null);
      } catch (error) {
        notify(`Could not save: ${error instanceof Error ? error.message : String(error)}`, true);
      }
    };
    const saveButton = button('Save', () => void doSave(), { class: 'primary' });
    name.onkeydown = (e) => {
      if (e.key === 'Enter') void doSave();
    };
    card.replaceChildren(
      header('Save game'),
      el('div', { class: 'code-row' }, name, saveButton),
      el('h3', {}, 'Or overwrite'),
      list,
    );
    name.focus();
    const saves = await listSaves().catch(() => [] as SaveRecord[]);
    if (view !== 'save') return;
    if (saves.length === 0) list.append(el('div', { class: 'note' }, 'No saves yet.'));
    for (const record of saves) {
      const row = el(
        'div',
        { class: 'save-row' },
        el(
          'div',
          { class: 'save-info' },
          el('div', { class: 'save-name' }, record.name),
          el('div', { class: 'note' }, `${record.date} · saved ${formatAgo(record.savedAt)}`),
        ),
      );
      row.onclick = () => {
        overwrite = record;
        name.value = record.name;
        list.querySelectorAll('.save-row').forEach((r) => r.classList.remove('picked'));
        row.classList.add('picked');
        saveButton.textContent = 'Overwrite';
      };
      list.append(row);
    }
  }

  // ---- Settings -------------------------------------------------------------
  function renderSettings(tab: 'graphics' | 'audio' | 'controls' | 'game'): void {
    const changed = () => {
      savePrefs(prefs);
      host.prefsChanged(prefs);
    };
    const tabs = el(
      'div',
      { class: 'ff-tabs', role: 'tablist' },
      ...(['graphics', 'audio', 'controls', 'game'] as const).map((t) =>
        button(
          t[0]!.toUpperCase() + t.slice(1),
          () => {
            capturing = null;
            renderSettings(t);
          },
          {
            role: 'tab',
            'aria-selected': t === tab ? 'true' : 'false',
          },
        ),
      ),
    );
    const form = el('div', { class: 'shell-form' });
    const check = (label: string, get: () => boolean, set: (v: boolean) => void, help = '') => {
      const box = el('input', { type: 'checkbox', checked: get() });
      box.checked = get();
      box.onchange = () => {
        set(box.checked);
        changed();
      };
      form.append(el('label', { title: help }, label), el('div', {}, box));
    };
    const slider = (label: string, min: number, max: number, get: () => number, set: (v: number) => void) => {
      const value = el('span', { class: 'value' }, String(get()));
      const range = el('input', {
        type: 'range',
        min: String(min),
        max: String(max),
        value: String(get()),
      });
      range.oninput = () => {
        set(Number(range.value));
        value.textContent = range.value;
        changed();
      };
      form.append(el('label', {}, label), el('div', { class: 'slider' }, range, value));
    };

    const body: HTMLElement[] = [form];
    if (tab === 'graphics') {
      const scale = el('select');
      for (const [label, v] of [
        ['Screen (sharpest)', 0],
        ['100%', 1],
        ['75%', 0.75],
        ['50% (fastest)', 0.5],
      ] as const) {
        scale.append(el('option', { value: String(v) }, label));
      }
      scale.value = String(prefs.graphics.renderScale);
      scale.onchange = () => {
        prefs.graphics.renderScale = Number(scale.value);
        changed();
      };
      form.append(el('label', {}, 'Render resolution'), scale);
      check(
        'Smooth edges',
        () => prefs.graphics.antialias,
        (v) => (prefs.graphics.antialias = v),
        'Antialiasing',
      );
      check(
        'Wind, clouds and birds',
        () => prefs.graphics.atmosphere,
        (v) => (prefs.graphics.atmosphere = v),
        'Drifting cloud shadows, swaying trees and wheat, falling leaves, birds by day and fireflies on summer nights',
      );
      check(
        'Weather',
        () => prefs.graphics.weather,
        (v) => (prefs.graphics.weather = v),
        'Rain, storms with lightning, snow and morning fog, by season, and thin ice along winter shores. It changes nothing in the game',
      );
      check(
        'Glow and colours',
        () => prefs.graphics.picture,
        (v) => (prefs.graphics.picture = v),
        'Light glows at night, each season has its colours, close views blur softly at the edges',
      );
      check(
        'Debug info',
        () => prefs.graphics.showDebugInfo,
        (v) => (prefs.graphics.showDebugInfo = v),
        'Seed, tick and state hash in the corner',
      );
      check(
        'Performance',
        () => prefs.graphics.showPerf,
        (v) => (prefs.graphics.showPerf = v),
        `Frame and tick times, draw calls and counts (${keyName(prefs.controls.keys.perf)})`,
      );
      body.push(
        el('div', { class: 'note' }, 'Resolution and smooth edges apply the next time a game starts.'),
      );
    } else if (tab === 'game') {
      check(
        'Check saves on load',
        () => prefs.game.verifyLoads,
        (v) => (prefs.game.verifyLoads = v),
        'Replay every command from the start and compare the state hash',
      );
      body.push(
        el(
          'div',
          { class: 'note' },
          'Saves load straight from their stored state. With this on, a load instead replays the whole game from the seed and checks it ends the same: slower on long games, for testing.',
        ),
      );
    } else if (tab === 'audio') {
      slider(
        'Master',
        0,
        100,
        () => prefs.audio.master,
        (v) => (prefs.audio.master = v),
      );
      slider(
        'Music',
        0,
        100,
        () => prefs.audio.music,
        (v) => (prefs.audio.music = v),
      );
      slider(
        'Effects',
        0,
        100,
        () => prefs.audio.effects,
        (v) => (prefs.audio.effects = v),
      );
    } else {
      slider(
        'Zoom speed %',
        25,
        200,
        () => prefs.controls.zoomSpeed,
        (v) => (prefs.controls.zoomSpeed = v),
      );
      check(
        'Invert zoom',
        () => prefs.controls.invertZoom,
        (v) => (prefs.controls.invertZoom = v),
      );
      const conflicts = keyConflicts(prefs);
      const labelOf = (id: KeyAction) => KEY_ACTIONS.find((a) => a.id === id)!.label;
      const keyRows = KEY_ACTIONS.map(({ id, label }) => {
        const listening = capturing === id;
        const keyButton = button(
          listening ? 'Press a key…' : keyName(prefs.controls.keys[id]),
          () => {
            capturing = listening ? null : id;
            renderSettings('controls');
          },
          {
            class: listening ? 'small active key' : 'small key',
            title: listening
              ? 'Press the new key, or click again to keep the old one'
              : 'Click, then press a new key',
          },
        );
        const clash = conflicts[id];
        return el(
          'tr',
          { class: clash.length ? 'conflict' : '' },
          el('td', {}, keyButton),
          el(
            'td',
            {},
            label,
            ...(clash.length
              ? [el('div', { class: 'clash' }, `Same key as: ${clash.map(labelOf).join('; ')}`)]
              : []),
          ),
        );
      });
      const anyClash = KEY_ACTIONS.some(({ id }) => conflicts[id].length > 0);
      body.push(
        el('h3', {}, 'Keys'),
        el('table', { class: 'keys' }, ...keyRows),
        el(
          'div',
          { class: 'shell-actions left' },
          button(
            'Reset keys',
            () => {
              capturing = null;
              prefs.controls.keys = structuredClone(DEFAULT_PREFS.controls.keys);
              changed();
              renderSettings('controls');
            },
            { class: 'small quiet' },
          ),
        ),
        ...(anyClash
          ? [el('div', { class: 'note clash' }, 'Two actions share a key: pressing it does both.')]
          : []),
        el('h3', {}, 'Mouse'),
        el(
          'table',
          { class: 'keys' },
          ...MOUSE.map((k) => el('tr', {}, el('td', {}, el('kbd', {}, k.keys)), el('td', {}, k.action))),
        ),
      );
    }
    tabSlot.replaceChildren(tabs);
    card.replaceChildren(
      header('Settings'),
      ...body,
      el(
        'div',
        { class: 'shell-actions' },
        button(
          'Reset to defaults',
          () => {
            Object.assign(prefs, structuredClone(DEFAULT_PREFS));
            capturing = null;
            changed();
            renderSettings(tab);
          },
          { class: 'quiet' },
        ),
      ),
    );
  }

  // ---- Game menu ------------------------------------------------------------
  function renderMenu(): void {
    let confirmQuit = false;
    const quit = button('Main menu', () => {
      if (!confirmQuit) {
        confirmQuit = true;
        quit.textContent = 'Leave without saving?';
        quit.classList.replace('quiet', 'danger');
        return;
      }
      host.quitToMenu();
    });
    quit.className = 'big quiet';
    const code = inGame ? encodeMapCode(inGame.seed, inGame.map) : '';
    card.append(
      el('div', { class: 'shell-title small' }, el('h1', {}, 'Firstfolk'), el('p', {}, 'Paused')),
      el(
        'div',
        { class: 'shell-buttons' },
        button('Resume', () => show(null), { class: 'big primary', autofocus: true }),
        button('Save game', () => show('save'), { class: 'big' }),
        button('Load game', () => show('load'), { class: 'big' }),
        button('Settings', () => show('settings'), { class: 'big' }),
        quit,
      ),
      el('div', { class: 'shell-foot' }, `World ${code}`),
    );
  }

  // ---- Keys -----------------------------------------------------------------
  // A new key for an action in the controls view. Runs first and swallows the press,
  // so the key doesn't also do what it did before.
  window.addEventListener(
    'keydown',
    (e) => {
      if (capturing === null || view !== 'settings' || isModifier(e.code)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      prefs.controls.keys[capturing] = e.code;
      capturing = null;
      savePrefs(prefs);
      host.prefsChanged(prefs);
      renderSettings('controls');
    },
    { capture: true },
  );
  window.addEventListener('keydown', (e) => {
    if (!(e.key === 'Escape' || isKey(prefs, 'menu', e)) || view === 'loading') return;
    if (view === null) return; // The host decides whether Escape opens the menu.
    if (e.target instanceof HTMLInputElement && e.target.value && view === 'save') return;
    e.preventDefault();
    if (view === 'menu') show(null);
    else if (view !== 'start') back();
  });
  menuButton.onclick = () => show('menu');

  return {
    showStart: () => {
      inGame = null;
      show('start');
    },
    setInGame: (setup) => {
      inGame = setup;
      show(null);
    },
    showLoading(text, fraction) {
      if (fraction === null) {
        if (view === 'loading') show(null);
        return;
      }
      if (view !== 'loading') show('loading');
      card.replaceChildren(
        el('div', { class: 'shell-title small' }, el('h1', {}, 'Firstfolk')),
        el('div', { class: 'note center' }, text),
        el('progress', { max: '1', value: String(fraction) }),
      );
    },
    openMenu: () => show('menu'),
    closeMenu: () => show(null),
    get menuOpen() {
      return view !== null;
    },
    notify,
  };
}
