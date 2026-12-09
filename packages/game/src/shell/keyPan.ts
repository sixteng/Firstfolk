/// Moving the view with the keyboard: WASD (rebindable) and the arrow keys.
/// The view speeds up and slows down over a few frames, so it glides rather than jumps.
/// Speed is in screen pixels, so it feels the same at every zoom.

import { isKey, type KeyAction, type Prefs } from './prefs';

/** Screen pixels per second at full speed. */
export const PAN_SPEED = 900;
/** Holding Shift multiplies the speed by this. */
export const PAN_FAST = 2.5;
/** Seconds the view takes to reach about two thirds of its new speed. */
export const PAN_EASE = 0.08;

const ARROWS: Record<string, PanDirection> = {
  ArrowUp: 'panUp',
  ArrowLeft: 'panLeft',
  ArrowDown: 'panDown',
  ArrowRight: 'panRight',
};
type PanDirection = Extract<KeyAction, 'panUp' | 'panLeft' | 'panDown' | 'panRight'>;
const DIRECTIONS: readonly PanDirection[] = ['panUp', 'panLeft', 'panDown', 'panRight'];

/** The pan direction a key press stands for, or null. */
export function panDirection(prefs: Prefs, e: KeyboardEvent): PanDirection | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  return DIRECTIONS.find((d) => isKey(prefs, d, e)) ?? ARROWS[e.code] ?? null;
}

/** Whether a key press goes to a text field or list rather than the game. */
export function isTyping(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  );
}

export interface PanState {
  /** Current velocity in screen pixels per second; +x moves the view right, +y down. */
  vx: number;
  vy: number;
}

/**
 * One step: ease the velocity toward what the held keys ask for, and return how far
 * to move the view this frame, in screen pixels (+x right, +y down).
 */
export function stepPan(
  state: PanState,
  held: ReadonlySet<PanDirection>,
  fast: boolean,
  dtSeconds: number,
): { dx: number; dy: number } {
  const dt = Math.min(Math.max(dtSeconds, 0), 0.1);
  let x = (held.has('panRight') ? 1 : 0) - (held.has('panLeft') ? 1 : 0);
  let y = (held.has('panDown') ? 1 : 0) - (held.has('panUp') ? 1 : 0);
  if (x !== 0 && y !== 0) {
    x *= Math.SQRT1_2;
    y *= Math.SQRT1_2;
  }
  const speed = PAN_SPEED * (fast ? PAN_FAST : 1);
  const k = 1 - Math.exp(-dt / PAN_EASE);
  state.vx += (x * speed - state.vx) * k;
  state.vy += (y * speed - state.vy) * k;
  if (x === 0 && Math.abs(state.vx) < 5) state.vx = 0;
  if (y === 0 && Math.abs(state.vy) < 5) state.vy = 0;
  return { dx: state.vx * dt, dy: state.vy * dt };
}

/**
 * Listen for pan keys and move the view each frame while any is held (or the view is
 * still gliding to a stop). `paused` stops panning, e.g. while the game menu is open.
 */
export function setupKeyPan(
  prefs: Prefs,
  panBy: (dxPixels: number, dyPixels: number) => void,
  paused: () => boolean,
): void {
  const held = new Set<PanDirection>();
  const codes = new Map<string, PanDirection>();
  let fast = false;
  const state: PanState = { vx: 0, vy: 0 };
  let last = 0;
  let running = false;

  const frame = (now: number) => {
    const dt = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    if (paused()) {
      held.clear();
      codes.clear();
    }
    const { dx, dy } = stepPan(state, held, fast, dt);
    // Moving the view right drags the map left.
    if (dx !== 0 || dy !== 0) panBy(-dx, -dy);
    if (held.size === 0 && state.vx === 0 && state.vy === 0) {
      running = false;
      last = 0;
      return;
    }
    requestAnimationFrame(frame);
  };

  window.addEventListener('keydown', (e) => {
    fast = e.shiftKey;
    if (e.defaultPrevented || isTyping(e.target) || paused()) return;
    const dir = panDirection(prefs, e);
    if (!dir) return;
    if (e.code.startsWith('Arrow')) e.preventDefault(); // keep the page from scrolling
    codes.set(e.code, dir);
    held.add(dir);
    if (!running) {
      running = true;
      requestAnimationFrame(frame);
    }
  });
  window.addEventListener('keyup', (e) => {
    fast = e.shiftKey;
    const dir = codes.get(e.code);
    if (!dir) return;
    codes.delete(e.code);
    if (![...codes.values()].includes(dir)) held.delete(dir);
  });
  // Keys let go while the window was in the background never send a keyup.
  window.addEventListener('blur', () => {
    held.clear();
    codes.clear();
  });
}
