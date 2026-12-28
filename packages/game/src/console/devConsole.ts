import { WEATHERS, type Renderer } from '@game/renderer';
import { fail, ok, type ConsoleResult } from './format';
import type { CommandInfo } from './simConsole';
import { parseStatements, type Statement } from './words';

/** A browser-only command: camera, overlays, screenshots. Never touches game state. */
interface ViewCommand {
  name: string;
  usage?: string;
  help: string;
  run(statement: Statement): Promise<ConsoleResult | string | void> | ConsoleResult | string | void;
}

export interface DevConsoleHost {
  renderer: Renderer;
  /** Run input in the simulation worker. */
  sim(input: string): Promise<ConsoleResult>;
  /** True while map chunks the camera needs are still on their way. */
  loading(): boolean;
  /** Show or hide the corner HUD. */
  setHud(visible: boolean): void;
  /** The player's start tile. */
  start(): { col: number; row: number } | null;
  /** Whether a key press opens or closes the console (the player can rebind it). */
  isToggleKey(e: KeyboardEvent): boolean;
}

/** What agents (and people in devtools) get as `window.gameConsole`. */
export interface GameConsoleApi {
  /** Run console input, one or more `;`- or newline-separated statements. */
  exec(input: string): Promise<ConsoleResult>;
  /** The last `screenshot`, as a PNG data URL. */
  lastScreenshot: string | null;
  open(): void;
  close(): void;
}

const HISTORY_KEY = 'devConsole.history';
const MAX_HISTORY = 200;
const MAX_OUTPUT_LINES = 2000;
/** Longest `wait` for map chunks before giving up. */
const LOAD_TIMEOUT_MS = 15_000;

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The in-game dev console (Quake style: press ` to open). Everything a playtest
 * needs goes through it: view commands run here; game commands, time and
 * queries run in the simulation worker, through the command stream.
 */
export function createDevConsole(host: DevConsoleHost, root: HTMLElement): GameConsoleApi {
  const { renderer } = host;
  const panel = document.createElement('div');
  panel.id = 'dev-console';
  panel.hidden = true;
  const output = document.createElement('pre');
  const input = document.createElement('input');
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.placeholder = 'help · Tab completes · ↑↓ history · Esc closes';
  panel.append(output, input);
  root.append(panel);

  let simCommands: CommandInfo[] = [];
  let history: string[] = [];
  try {
    history = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]') as string[];
  } catch {
    history = [];
  }
  let historyAt = history.length;
  // Statements run one at a time, in order, whoever sends them.
  let queue: Promise<unknown> = Promise.resolve();

  const print = (text: string, kind: 'in' | 'out' | 'error' = 'out') => {
    if (!text) return;
    const line = document.createElement('span');
    line.className = kind;
    line.textContent = text + '\n';
    output.append(line);
    while (output.childNodes.length > MAX_OUTPUT_LINES) output.firstChild!.remove();
    output.scrollTop = output.scrollHeight;
  };

  const waitForLoad = async (): Promise<boolean> => {
    const until = performance.now() + LOAD_TIMEOUT_MS;
    // Give the frame loop a chance to ask for chunks the last command made visible.
    await nextFrame();
    await nextFrame();
    while (host.loading()) {
      if (performance.now() > until) return false;
      await nextFrame();
    }
    await nextFrame();
    return true;
  };

  const intArg = (word: string | undefined, name: string): number => {
    const n = Number(word);
    if (word === undefined || !Number.isInteger(n)) throw new Error(`<${name}> must be an integer`);
    return n;
  };
  const onOff = (word: string | undefined, current: boolean): boolean => {
    if (word === undefined || word === 'toggle') return !current;
    if (word === 'on' || word === '1') return true;
    if (word === 'off' || word === '0') return false;
    throw new Error('Expected on, off or toggle');
  };
  const cameraText = () => {
    const c = renderer.camera();
    return ok(`camera ${c.col} ${c.row}  zoom ${Math.round(c.zoom * 1000) / 1000}`, c);
  };

  const view: ViewCommand[] = [
    {
      name: 'camera',
      usage: '[<col> <row> | start]',
      help: 'Show the camera, or centre it on a tile or the start position',
      run: ({ args }) => {
        if (args[0] === 'start') {
          const start = host.start();
          if (!start) throw new Error('No start position yet');
          renderer.lookAt(start.col, start.row);
        } else if (args.length > 0) {
          renderer.lookAt(intArg(args[0], 'col'), intArg(args[1], 'row'));
        }
        return cameraText();
      },
    },
    {
      name: 'zoom',
      usage: '[level | in | out]',
      help: `Show or set zoom. Tiles are drawn from ${renderer.zoomRange.detail}; below that only the overview`,
      run: ({ args }) => {
        const word = args[0];
        if (word === 'in') renderer.zoomBy(1.5);
        else if (word === 'out') renderer.zoomBy(1 / 1.5);
        else if (word !== undefined) {
          const z = Number(word);
          if (!(z > 0)) throw new Error('Zoom must be a positive number');
          renderer.setZoom(z);
        }
        return cameraText();
      },
    },
    {
      name: 'pan',
      usage: '<dx> <dy>',
      help: 'Move the camera by screen pixels, like dragging',
      run: ({ args }) => {
        renderer.panBy(-intArg(args[0], 'dx'), -intArg(args[1], 'dy'));
        return cameraText();
      },
    },
    {
      name: 'overlay',
      usage: '[name] [on|off|toggle]',
      help: 'List debug overlays, or switch one',
      run: ({ args }) => {
        if (args[0] !== undefined) {
          renderer.setOverlay(args[0], onOff(args[1], renderer.overlays()[args[0]] ?? false));
        }
        const all = renderer.overlays();
        return ok(
          Object.entries(all)
            .map(([name, on]) => `${name} ${on ? 'on' : 'off'}`)
            .join('\n'),
          all,
        );
      },
    },
    {
      name: 'view',
      usage: '[construction|hour|season|weather] [value|off]',
      help: 'Override what the view shows, for playtests and art review (never the game): construction 0..100 for every building, hour 0..24, season name (also dry-summer, hard-winter), weather (clear, cloudy, rain, storm, snow, fog; looks only). "off" follows the game again',
      run: ({ args }) => {
        const [name, value] = args;
        if (name !== undefined) {
          if (name === 'construction' || name === 'hour') {
            const n = Number(value);
            const max = name === 'hour' ? 24 : 100;
            if (value !== 'off' && !(n >= 0 && n <= max)) throw new Error(`${name} must be 0..${max} or off`);
            renderer.setOverride(name, value === 'off' ? null : n);
          } else if (name === 'season') {
            if (value === undefined) throw new Error('season needs a name or off');
            renderer.setOverride('season', value === 'off' ? null : value);
          } else if (name === 'weather') {
            if (value !== 'off' && !(value !== undefined && value in WEATHERS))
              throw new Error(`weather is one of ${Object.keys(WEATHERS).join(', ')} or off`);
            renderer.setOverride('weather', value === 'off' ? null : value);
          } else throw new Error('Overrides: construction, hour, season, weather');
        }
        const all = renderer.overrides();
        const assets = renderer.assetStatus();
        return ok(
          Object.entries(all)
            .map(([k, v]) => `${k} ${v ?? 'off'}`)
            .join('\n') +
            `\nmodels loading ${assets.loading}` +
            (assets.failed.length ? `\nmodels failed: ${assets.failed.join(', ')}` : ''),
          { ...all, assets },
        );
      },
    },
    {
      name: 'hud',
      usage: '[on|off]',
      help: 'Show or hide the corner HUD',
      run: ({ args }) => {
        const on = onOff(args[0], document.getElementById('hud')?.hidden !== true);
        host.setHud(on);
        return `hud ${on ? 'on' : 'off'}`;
      },
    },
    {
      name: 'wait',
      usage: '[ms]',
      help: 'Wait this long, or until the map in view has loaded',
      run: async ({ args }) => {
        if (args[0] !== undefined) {
          await sleep(intArg(args[0], 'ms'));
          return '';
        }
        return (await waitForLoad()) ? 'loaded' : 'still loading after 15 s';
      },
    },
    {
      name: 'screenshot',
      usage: '[download]',
      help: 'Capture the 3D view once the map in view has loaded (no HUD or console). Kept in gameConsole.lastScreenshot',
      run: async ({ args }) => {
        const loaded = await waitForLoad();
        const url = renderer.capture();
        api.lastScreenshot = url;
        if (args[0] === 'download') {
          const a = document.createElement('a');
          a.href = url;
          a.download = `screenshot-${Date.now()}.png`;
          a.click();
        }
        const canvas = document.querySelector('canvas');
        const size = canvas ? `${canvas.width}x${canvas.height}` : '';
        const kb = Math.round((url.length * 3) / 4 / 1024);
        return ok(`screenshot ${size}, ${kb} KB${loaded ? '' : ' (map still loading)'}`, {
          size,
          kb,
          loaded,
        });
      },
    },
    { name: 'clear', help: 'Clear the console output', run: () => void output.replaceChildren() },
  ];
  const viewByName = new Map(view.map((c) => [c.name, c]));

  const allCommands = (): CommandInfo[] =>
    [
      ...simCommands,
      ...view.map((c) => ({ name: c.name, usage: c.usage ?? '', help: c.help, source: 'view' })),
    ].sort((a, b) => (a.name < b.name ? -1 : 1));

  const runStatement = async (st: Statement): Promise<ConsoleResult> => {
    const command = viewByName.get(st.name);
    if (command) {
      try {
        const result = await command.run(st);
        return typeof result === 'object' ? result : ok(result ?? '');
      } catch (error) {
        return fail(error);
      }
    }
    if (st.name === 'help') {
      // Help covers both sides, so build it here from the worker's list.
      const list = allCommands();
      const name = st.args[0];
      if (name !== undefined) {
        const c = list.find((x) => x.name === name);
        return c ? ok(`${c.name} ${c.usage}\n  ${c.help}  [${c.source}]`, c) : fail(`No command "${name}"`);
      }
      const width = Math.max(...list.map((c) => `${c.name} ${c.usage}`.length));
      return ok(
        list.map((c) => `${`${c.name} ${c.usage}`.padEnd(width)}  ${c.help}  [${c.source}]`).join('\n'),
        list,
      );
    }
    return host.sim(st.text);
  };

  const exec = (text: string): Promise<ConsoleResult> => {
    const run = async (): Promise<ConsoleResult> => {
      let statements: Statement[];
      try {
        statements = parseStatements(text);
      } catch (error) {
        return fail(error);
      }
      const texts: string[] = [];
      let last = ok();
      for (const st of statements) {
        print(`> ${st.text}`, 'in');
        last = await runStatement(st);
        print(last.text, last.ok ? 'out' : 'error');
        if (last.text) texts.push(last.text);
        if (!last.ok) break;
      }
      return { ...last, text: texts.join('\n') };
    };
    const result = queue.then(run, run);
    queue = result;
    return result;
  };

  const open = () => {
    panel.hidden = false;
    input.focus();
  };
  const close = () => {
    panel.hidden = true;
    input.blur();
  };

  window.addEventListener('keydown', (e) => {
    if (!host.isToggleKey(e)) return;
    e.preventDefault();
    if (panel.hidden) open();
    else close();
  });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      const text = input.value.trim();
      input.value = '';
      if (!text) return;
      if (history[history.length - 1] !== text) history.push(text);
      history = history.slice(-MAX_HISTORY);
      historyAt = history.length;
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
      void exec(text);
    } else if (e.key === 'Escape') {
      close();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      historyAt = Math.max(0, Math.min(history.length, historyAt + (e.key === 'ArrowUp' ? -1 : 1)));
      input.value = history[historyAt] ?? '';
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const word = input.value.trimStart();
      if (/\s/.test(word)) return;
      const matches = allCommands().filter((c) => c.name.startsWith(word));
      if (matches.length === 1) input.value = matches[0]!.name + ' ';
      else if (matches.length > 1) print(matches.map((c) => c.name).join('  '));
    } else if (host.isToggleKey(e)) {
      e.preventDefault();
      close();
    }
  });

  const api: GameConsoleApi = { exec, lastScreenshot: null, open, close };

  // The worker's commands, for help and Tab.
  void host.sim('help').then((result) => {
    if (result.ok) simCommands = (result.value as CommandInfo[]).filter((c) => c.name !== 'help');
  });

  return api;
}
