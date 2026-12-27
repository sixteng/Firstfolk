import { describe, expect, it, vi } from 'vitest';
import { createAudio, volumeGain, type SoundList } from './audio';

/** A stand-in for the browser's sound: it notes what was started. */
function setup(sounds: SoundList, { slow = false, missing = '' } = {}) {
  const started: { file: string; rate: number; volume: number }[] = [];
  const out = { value: 1, setTargetAtTime: (v: number) => void (out.value = v) };
  let gains = 0;
  const context = {
    state: 'suspended',
    currentTime: 0,
    destination: {},
    resume: async () => void (context.state = 'running'),
    decodeAudioData: async (b: unknown) => b,
    createGain: () => {
      const gain = gains++ === 0 ? out : { value: 1 };
      return { gain, connect: (to: unknown) => to };
    },
    createBufferSource: () => {
      const source = {
        buffer: '',
        playbackRate: { value: 1 },
        level: { gain: { value: 1 } },
        connect: (to: { gain: { value: number } }) => ((source.level = to), to),
        start: () =>
          void started.push({
            file: source.buffer,
            rate: source.playbackRate.value,
            volume: source.level.gain.value,
          }),
      };
      return Object.assign(source, {
        connect: (to: { gain: { value: number } }) => {
          source.level = to;
          return Object.assign(to, { connect: () => undefined });
        },
      });
    },
  };
  const gestures = new EventTarget();
  let time = 0;
  let arrive: () => void = () => undefined;
  const gate = slow ? new Promise<void>((resolve) => (arrive = resolve)) : Promise.resolve();
  const audio = createAudio({
    sounds,
    url: (file) => (file === missing ? null : file),
    gestures,
    createContext: () => context as unknown as AudioContext,
    fetchFile: async (url) => {
      await gate;
      return url as unknown as ArrayBuffer;
    },
    now: () => time,
    random: () => 0.5,
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return {
    audio,
    started,
    out,
    click: async () => {
      gestures.dispatchEvent(new Event('pointerdown'));
      await settle();
    },
    settle,
    arrive: () => arrive(),
    pass: (ms: number) => (time += ms),
  };
}

describe('audio', () => {
  it('is silent until the player has clicked, and does not save up sounds', async () => {
    const t = setup({ tap: { files: ['a'] } });
    t.audio.play('tap');
    await t.click();
    expect(t.started).toEqual([]);
    t.audio.play('tap');
    expect(t.started.map((s) => s.file)).toEqual(['a']);
  });

  it('never plays the same take twice in a row, at the volume of the list', async () => {
    const t = setup({ tap: { files: ['a', 'b', 'c'], volume: 0.4 } });
    await t.click();
    for (let i = 0; i < 9; i++) t.audio.play('tap');
    const files = t.started.map((s) => s.file);
    expect(files).toHaveLength(9);
    expect(files.some((f, i) => f === files[i - 1])).toBe(false);
    expect(t.started[0]!.volume).toBe(0.4);
  });

  it('drops plays that come too close together', async () => {
    const t = setup({ tap: { files: ['a'], gapMs: 50 } });
    await t.click();
    t.audio.play('tap');
    t.pass(49);
    t.audio.play('tap');
    t.pass(1);
    t.audio.play('tap');
    expect(t.started).toHaveLength(2);
  });

  it('plays a sound that loads in time and drops one that comes late', async () => {
    for (const [wait, played] of [
      [100, 1],
      [400, 0],
    ] as const) {
      const t = setup({ tap: { files: ['a'] } }, { slow: true });
      await t.click();
      t.audio.play('tap');
      t.pass(wait);
      t.arrive();
      await t.settle();
      expect(t.started).toHaveLength(played);
    }
  });

  it('carries on without a file it cannot get, or a name it does not know', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup({ tap: { files: ['gone'] }, ok: { files: ['a'] } }, { missing: 'gone' });
    await t.click();
    t.audio.play('tap');
    t.audio.play('nothing');
    t.audio.play('ok');
    await t.settle();
    expect(t.started.map((s) => s.file)).toEqual(['a']);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('follows the sliders, and plays nothing at zero', async () => {
    const t = setup({ tap: { files: ['a'] } });
    t.audio.setVolumes({ master: 50, effects: 100 });
    await t.click();
    expect(t.out.value).toBe(0.25);
    t.audio.setVolumes({ master: 100, effects: 0 });
    expect(t.out.value).toBe(0);
    t.audio.play('tap');
    expect(t.started).toEqual([]);
    expect(volumeGain(120)).toBe(1);
  });
});
