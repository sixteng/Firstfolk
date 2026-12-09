import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, isKey, keyConflicts, keyName, loadPrefs, savePrefs } from './prefs';

const memory = () => {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
  };
};
const press = (code: string, mods: Partial<KeyboardEvent> = {}) => ({ code, ...mods }) as KeyboardEvent;

describe('key bindings', () => {
  it('save and load, keeping defaults for actions the save does not have', () => {
    const store = memory();
    const prefs = loadPrefs(store);
    prefs.controls.keys.build = 'KeyQ';
    savePrefs(prefs, store);
    const saved = JSON.parse(store.getItem('firstfolk.prefs')!);
    delete saved.controls.keys.network;
    saved.controls.keys.console = 42;
    store.setItem('firstfolk.prefs', JSON.stringify(saved));

    const loaded = loadPrefs(store);
    expect(loaded.controls.keys).toEqual({ ...DEFAULT_PREFS.controls.keys, build: 'KeyQ' });
    expect(DEFAULT_PREFS.controls.keys.build).toBe('KeyB');
  });

  it('match the bound key only, without Ctrl, Alt or Meta', () => {
    const prefs = loadPrefs(memory());
    prefs.controls.keys.network = 'KeyM';
    expect(isKey(prefs, 'network', press('KeyM'))).toBe(true);
    expect(isKey(prefs, 'network', press('KeyN'))).toBe(false);
    expect(isKey(prefs, 'network', press('KeyM', { ctrlKey: true }))).toBe(false);
  });

  it('report actions that share a key', () => {
    const prefs = loadPrefs(memory());
    expect(Object.values(keyConflicts(prefs)).flat()).toEqual([]);
    prefs.controls.keys.network = 'KeyB';
    const conflicts = keyConflicts(prefs);
    expect(conflicts.build).toEqual(['network']);
    expect(conflicts.network).toEqual(['build']);
    expect(conflicts.menu).toEqual([]);
  });

  it('name keys as printed on a keyboard', () => {
    expect(['KeyB', 'Digit3', 'Escape', 'Backquote', 'Numpad5', 'F2', 'Backslash'].map(keyName)).toEqual([
      'B',
      '3',
      'Esc',
      '`',
      'Num 5',
      'F2',
      '\\',
    ]);
  });
});
