/// Player preferences: graphics, audio and controls. Kept in the browser, never
/// part of the game: they change how it looks and feels, not what happens.

export interface Prefs {
  graphics: {
    /** Canvas pixels per CSS pixel, or 0 for the screen's own (up to 2). */
    renderScale: number;
    antialias: boolean;
    /** Cloud shadows, wind in trees and wheat, falling leaves, birds, fireflies. */
    atmosphere: boolean;
    /** Rain, storms, snow and fog, snowy roofs and shore ice. Looks only. */
    weather: boolean;
    /** Glow round lights at night, season colours, a light blur when zoomed in close. */
    picture: boolean;
    /** The corner box with seed, tick and state hash. */
    showDebugInfo: boolean;
    /** The performance overlay: frame and tick times, draw calls, counts. */
    showPerf: boolean;
  };
  /** Volumes, 0..100. */
  audio: { master: number; music: number; effects: number };
  game: {
    /** Load saves by replaying every command from the start, checking the result (slow on long games). */
    verifyLoads: boolean;
  };
  controls: {
    /** 25..200: how far one wheel notch zooms, in percent of normal. */
    zoomSpeed: number;
    invertZoom: boolean;
    /** The key for each action, as a KeyboardEvent.code (the key's place, whatever the layout). */
    keys: Record<KeyAction, string>;
  };
}

/** The things a key can be bound to, in the order the controls view lists them. */
export const KEY_ACTIONS = [
  { id: 'menu', label: 'Cancel, close a panel; with nothing open, the game menu', key: 'Escape' },
  { id: 'pause', label: 'Pause or resume the game', key: 'Space' },
  { id: 'build', label: 'Open or close the build menu', key: 'KeyB' },
  { id: 'stats', label: 'Open or close the Statistics window', key: 'Tab' },
  { id: 'buildings', label: 'Open or close the list of all buildings', key: 'KeyL' },
  { id: 'messages', label: 'Open or close the message log', key: 'KeyH' },
  { id: 'keys', label: 'Show or hide the keys sheet', key: 'F1' },
  { id: 'network', label: 'Open or close the network panel', key: 'KeyN' },
  { id: 'stock', label: "Open or close the selected depot's stock", key: 'KeyI' },
  { id: 'minerals', label: 'Show or hide prospecting markers and the Minerals map layer', key: 'KeyM' },
  { id: 'minimap', label: 'Show or hide the minimap', key: 'KeyO' },
  { id: 'rotate', label: 'Turn the building you are placing (Shift: the other way)', key: 'KeyR' },
  { id: 'console', label: 'Developer console', key: 'Backquote' },
  { id: 'perf', label: 'Show or hide the performance overlay', key: 'F3' },
  { id: 'panUp', label: 'Move the view up (the arrow keys work too)', key: 'KeyW' },
  { id: 'panLeft', label: 'Move the view left', key: 'KeyA' },
  { id: 'panDown', label: 'Move the view down', key: 'KeyS' },
  { id: 'panRight', label: 'Move the view right', key: 'KeyD' },
] as const;

export type KeyAction = (typeof KEY_ACTIONS)[number]['id'];

const DEFAULT_KEYS = Object.fromEntries(KEY_ACTIONS.map((a) => [a.id, a.key])) as Record<KeyAction, string>;

export const DEFAULT_PREFS: Prefs = {
  graphics: {
    renderScale: 0,
    antialias: true,
    atmosphere: true,
    weather: true,
    picture: true,
    showDebugInfo: false,
    showPerf: false,
  },
  audio: { master: 80, music: 70, effects: 80 },
  game: { verifyLoads: false },
  controls: { zoomSpeed: 100, invertZoom: false, keys: DEFAULT_KEYS },
};

const KEY = 'firstfolk.prefs';

/** Saved prefs over the defaults; anything missing or broken falls back to its default. */
export function loadPrefs(storage: Pick<Storage, 'getItem'> = localStorage): Prefs {
  const prefs = structuredClone(DEFAULT_PREFS);
  let saved: unknown;
  try {
    saved = JSON.parse(storage.getItem(KEY) ?? '{}');
  } catch {
    return prefs;
  }
  const s = saved as Record<string, Record<string, unknown> | undefined>;
  for (const group of Object.keys(prefs) as (keyof Prefs)[]) {
    const target = prefs[group] as Record<string, unknown>;
    for (const key of Object.keys(target)) {
      const value = s?.[group]?.[key];
      if (key !== 'keys' && typeof value === typeof target[key]) target[key] = value;
    }
  }
  const keys = s?.['controls']?.['keys'] as Record<string, unknown> | undefined;
  // Saves from before WASD panning had the depot stock on S, which now moves the view down.
  if (keys && !('panDown' in keys) && keys['stock'] === 'KeyS') delete keys['stock'];
  for (const { id } of KEY_ACTIONS) {
    const code = keys?.[id];
    if (typeof code === 'string' && code) prefs.controls.keys[id] = code;
  }
  return prefs;
}

export function savePrefs(prefs: Prefs, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(KEY, JSON.stringify(prefs));
}

/** The renderer's pixel ratio for a render scale setting. */
export function pixelRatioFor(prefs: Prefs): number {
  const screen = Math.min(window.devicePixelRatio, 2);
  return prefs.graphics.renderScale > 0 ? prefs.graphics.renderScale : screen;
}

/** The mouse controls, for the controls view. They can't be changed. */
export const MOUSE: readonly { keys: string; action: string }[] = [
  { keys: 'Drag', action: 'Pan the map' },
  { keys: 'Wheel', action: 'Zoom (out past the settlements for the logistics map)' },
  { keys: 'Click', action: 'Select a building, house or depot' },
  { keys: 'Shift + click', action: 'Keep placing the same thing' },
];

/** Whether a key press is the one bound to an action. Ignores presses with Ctrl, Alt or Meta. */
export function isKey(prefs: Prefs, action: KeyAction, e: KeyboardEvent): boolean {
  return !e.ctrlKey && !e.altKey && !e.metaKey && e.code === prefs.controls.keys[action];
}

/** Keys that only modify others: they can't be bound on their own. */
export function isModifier(code: string): boolean {
  return /^(Shift|Control|Alt|Meta|OS)(Left|Right)?$/.test(code) || code === 'CapsLock' || code === 'Fn';
}

const NAMES: Record<string, string> = {
  Escape: 'Esc',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  IntlBackslash: '<',
  Space: 'Space',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

/** A short name for a key code, as printed on a keyboard. */
export function keyName(code: string): string {
  if (NAMES[code]) return NAMES[code];
  const m = /^(?:Key|Digit)(.)$/.exec(code) ?? /^Numpad(.+)$/.exec(code);
  if (m) return code.startsWith('Numpad') ? `Num ${m[1]}` : m[1]!;
  return code;
}

/** For each action, the other actions bound to the same key. */
export function keyConflicts(prefs: Prefs): Record<KeyAction, KeyAction[]> {
  const keys = prefs.controls.keys;
  return Object.fromEntries(
    KEY_ACTIONS.map(({ id }) => [
      id,
      KEY_ACTIONS.filter((o) => o.id !== id && keys[o.id] === keys[id]).map((o) => o.id),
    ]),
  ) as Record<KeyAction, KeyAction[]>;
}
