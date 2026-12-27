import { describe, expect, it, vi } from 'vitest';
import { createAudio, volumeGain, type SoundList } from './audio';

interface Level {
  gain: { value: number };
  panner: { pan: { value: number } } | null;
}

/** A stand-in for the browser's sound: it notes what was started. */
function setup(sounds: SoundList, { slow = false, missing = '' } = {}) {
  const started: { file: string; rate: number; volume: number; pan: number; from: number }[] = [];
  const loaded: string[] = [];
  /** The gains made for each play and loop, in order, as last set. */
  const gainsMade: { value: number }[] = [];
  const out = { value: 1, setTargetAtTime: (v: number) => void (out.value = v) };
  let gains = 0;
  let musicOut = out;
  const stopped: string[] = [];
  /** Ends the source started last, as when it has played out. */
  let finish = () => {};
  const context = {
    state: 'suspended',
    currentTime: 0,
    destination: {},
    resume: async () => void (context.state = 'running'),
    decodeAudioData: async (b: unknown) => b,
    createGain: () => {
      const made = { value: 1, setTargetAtTime: (v: number) => void (made.value = v) };
      // The first two are the outputs for effects and music.
      if (gains === 1) musicOut = made;
      if (gains > 1) gainsMade.push(made);
      const node = {
        gain: gains++ === 0 ? out : made,
        panner: null as object | null,
        connect: (to: object) => {
          if ('pan' in to) node.panner = to;
          return to;
        },
      };
      return node;
    },
    createStereoPanner: () => ({ pan: { value: 0 }, connect: (to: unknown) => to }),
    createBufferSource: () => {
      const source = {
        buffer: '',
        playbackRate: { value: 1 },
        level: { gain: { value: 1 }, panner: null } as Level,
        connect: (to: Level) => (source.level = to),
        onended: () => {},
        stop: () => void stopped.push(source.buffer),
        start: (_when = 0, from = 0) => {
          finish = () => source.onended();
          started.push({
            file: source.buffer,
            rate: source.playbackRate.value,
            volume: source.level.gain.value,
            pan: source.level.panner?.pan.value ?? 0,
            from,
          });
        },
      };
      return source;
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
      loaded.push(url);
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
    loaded,
    gainsMade,
    out,
    stopped,
    finish: () => finish(),
    musicOut: () => musicOut.value,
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

  it('plays a sound softer and to one side when asked', async () => {
    const t = setup({ tap: { files: ['a'], volume: 0.5 } });
    await t.click();
    t.audio.play('tap', { level: 0.5, pan: -0.7 });
    expect(t.started[0]).toMatchObject({ volume: 0.25, pan: -0.7 });
  });

  it('loads a loop when it is first heard, starts it once and fades it from then on', async () => {
    const t = setup({ wind: { files: ['w'], volume: 0.5, loop: { from: 0.1, to: 5 } } });
    await t.click();
    t.audio.setLoop('wind', 0);
    await t.settle();
    expect(t.loaded).toEqual([]);
    t.audio.setLoop('wind', 0.8);
    await t.settle();
    expect(t.started).toMatchObject([{ file: 'w', volume: 0, from: 0.1 }]);
    expect(t.gainsMade[0]!.value).toBe(0.4);
    t.audio.setLoop('wind', 0);
    t.audio.setLoop('wind', 1);
    await t.settle();
    expect(t.gainsMade[0]!.value).toBe(0.5);
    expect(t.started).toHaveLength(1);
  });

  it('starts a loop asked for before the first click once it comes', async () => {
    const t = setup({ wind: { files: ['w'], loop: { from: 0, to: 5 } } });
    t.audio.setLoop('wind', 1);
    await t.settle();
    expect(t.started).toEqual([]);
    await t.click();
    await t.settle();
    expect(t.started).toHaveLength(1);
  });

  it('plays a tune to its end and tells, loading it only then', async () => {
    const t = setup({ song: { files: ['s'], music: true } });
    await t.click();
    expect(t.loaded).toEqual([]);
    const ended = vi.fn();
    t.audio.playMusic('song', ended);
    await t.settle();
    expect(t.started.map((s) => s.file)).toEqual(['s']);
    expect(ended).not.toHaveBeenCalled();
    t.finish();
    expect(ended).toHaveBeenCalledOnce();
  });

  it('fades a tune out for the next one, and forgets one stopped while it loads', async () => {
    const t = setup({
      a: { files: ['a'], music: true },
      b: { files: ['b'], music: true, loop: { from: 0.2, to: 9 } },
    });
    const ended = vi.fn();
    t.audio.playMusic('a', ended);
    await t.click();
    t.audio.playMusic('b', ended);
    await t.settle();
    expect(t.stopped).toEqual(['a']);
    expect(t.gainsMade[0]!.value).toBe(0);
    expect(t.started.at(-1)).toMatchObject({ file: 'b', from: 0.2 });
    t.audio.playMusic('a', ended);
    t.audio.stopMusic();
    await t.settle();
    expect(t.started).toHaveLength(2);
    expect(ended).not.toHaveBeenCalled();
  });

  it('counts a tune it cannot get as over', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup({ song: { files: ['gone'], music: true } }, { missing: 'gone' });
    await t.click();
    const ended = vi.fn();
    t.audio.playMusic('song', ended);
    await t.settle();
    expect(ended).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('follows the sliders, and plays nothing at zero', async () => {
    const t = setup({ tap: { files: ['a'] } });
    t.audio.setVolumes({ master: 50, effects: 100, music: 50 });
    await t.click();
    expect(t.out.value).toBe(0.25);
    expect(t.musicOut()).toBe(0.0625);
    t.audio.setVolumes({ master: 100, effects: 0, music: 50 });
    expect(t.out.value).toBe(0);
    t.audio.play('tap');
    expect(t.started).toEqual([]);
    expect(volumeGain(120)).toBe(1);
  });
});
