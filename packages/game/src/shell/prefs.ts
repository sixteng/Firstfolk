/// Player preferences: graphics, audio and controls. Kept in the browser, never
/// part of the game: they change how it looks and feels, not what happens.

export interface Prefs {
  graphics: {
    /** Canvas pixels per CSS pixel, or 0 for the screen's own (up to 2). */
    renderScale: number;
    antialias: boolean;
    /** The corner box with seed, tick and state hash. */
    showDebugInfo: boolean;
  };
  /** Placeholders: the game has no sound yet. 0..100. */
  audio: { master: number; music: number; effects: number };
  game: {
    /** Load saves by replaying every command from the start, checking the result (slow on long games). */
    verifyLoads: boolean;
  };
  controls: {
    /** 25..200: how far one wheel notch zooms, in percent of normal. */
    zoomSpeed: number;
    invertZoom: boolean;
  };
}

export const DEFAULT_PREFS: Prefs = {
  graphics: { renderScale: 0, antialias: true, showDebugInfo: true },
  audio: { master: 80, music: 70, effects: 80 },
  game: { verifyLoads: false },
  controls: { zoomSpeed: 100, invertZoom: false },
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
      if (typeof value === typeof target[key]) target[key] = value;
    }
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

/** The keys the game uses, for the controls view. */
export const KEYS: readonly { keys: string; action: string }[] = [
  { keys: 'Drag', action: 'Pan the map' },
  { keys: 'Wheel', action: 'Zoom (out past the settlements for the logistics map)' },
  { keys: 'Click', action: 'Select a building, house or depot' },
  { keys: 'B', action: 'Open or close the build menu' },
  { keys: 'N', action: 'Open or close the network panel' },
  { keys: 'Shift + click', action: 'Keep placing the same thing' },
  { keys: 'Esc', action: 'Cancel placing or close a panel; with nothing open, the game menu' },
  { keys: '`', action: 'Developer console' },
];
