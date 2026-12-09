import { describe, expect, it } from 'vitest';
import { panDirection, stepPan, PAN_SPEED, type PanState } from './keyPan';
import { DEFAULT_PREFS, keyConflicts, loadPrefs } from './prefs';

const press = (code: string, mods: Partial<KeyboardEvent> = {}) => ({ code, ...mods }) as KeyboardEvent;
const prefs = () => structuredClone(DEFAULT_PREFS);

describe('key panning', () => {
  it('maps WASD and the arrow keys to directions', () => {
    const p = prefs();
    expect(['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((c) => panDirection(p, press(c)))).toEqual([
      'panUp',
      'panLeft',
      'panDown',
      'panRight',
    ]);
    expect(panDirection(p, press('ArrowDown'))).toBe('panDown');
    expect(panDirection(p, press('KeyW', { ctrlKey: true }))).toBeNull();
    expect(panDirection(p, press('KeyQ'))).toBeNull();
  });

  it('follows rebinding', () => {
    const p = prefs();
    p.controls.keys.panUp = 'KeyZ';
    expect(panDirection(p, press('KeyZ'))).toBe('panUp');
    expect(panDirection(p, press('KeyW'))).toBeNull();
  });

  it('speeds up smoothly, then glides to a stop', () => {
    const s: PanState = { vx: 0, vy: 0 };
    const first = stepPan(s, new Set(['panRight']), false, 1 / 60);
    expect(first.dx).toBeGreaterThan(0);
    expect(first.dx).toBeLessThan(PAN_SPEED / 60);
    for (let i = 0; i < 60; i++) stepPan(s, new Set(['panRight']), false, 1 / 60);
    expect(s.vx).toBeCloseTo(PAN_SPEED, 0);
    let frames = 0;
    while (s.vx !== 0 && frames < 120) {
      stepPan(s, new Set(), false, 1 / 60);
      frames++;
    }
    expect(s.vx).toBe(0);
    expect(frames).toBeLessThan(60);
  });

  it('keeps the same speed diagonally', () => {
    const s: PanState = { vx: 0, vy: 0 };
    for (let i = 0; i < 120; i++) stepPan(s, new Set(['panUp', 'panLeft']), false, 1 / 60);
    expect(Math.hypot(s.vx, s.vy)).toBeCloseTo(PAN_SPEED, 0);
    expect(s.vx).toBeLessThan(0);
    expect(s.vy).toBeLessThan(0);
  });

  it('has no key clashes by default, and moves an old S stock binding out of the way', () => {
    expect(Object.values(keyConflicts(prefs())).flat()).toEqual([]);
    const old = JSON.stringify({ controls: { keys: { stock: 'KeyS', build: 'KeyB' } } });
    const loaded = loadPrefs({ getItem: () => old });
    expect(loaded.controls.keys.stock).toBe('KeyI');
    expect(loaded.controls.keys.panDown).toBe('KeyS');
  });
});
