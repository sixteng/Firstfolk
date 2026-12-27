/// Named sounds from a data list, played through Web Audio. Presentation only:
/// nothing here is simulation state, so real time and Math.random are fine.

/** One sound of the list. */
export interface SoundSpec {
  /** Takes of the same sound; each play picks one, never the same twice in a row. */
  files: readonly string[];
  /** Loudness, 0..1. Default 1. */
  volume?: number;
  /** How far the pitch strays from the recording each time, in percent either way. Default 0. */
  varyPercent?: number;
  /** Plays closer together than this are dropped, in milliseconds. Default 0. */
  gapMs?: number;
  /**
   * For a sound that goes on and on (see `setLoop`; uses the first file): the
   * part of the file to repeat, in seconds. The file runs on a little before
   * and after it, so the join can't be heard whatever silence the format adds.
   */
  loop?: { from: number; to: number };
  /** For `playMusic`: big, so it loads only when it is about to play. */
  music?: boolean;
}

/** How one play differs from the list. */
export interface PlayOptions {
  /** Loudness, 0..1, on top of the list's volume. Default 1. */
  level?: number;
  /** -1 left, 0 middle, 1 right. Default 0. */
  pan?: number;
}

export type SoundList = Readonly<Record<string, SoundSpec>>;

export interface Audio {
  /** Play a sound now. Does nothing for a name the list doesn't have, or before the player's first click or key. */
  play(name: string, how?: PlayOptions): void;
  /**
   * How loud a looping sound is now, 0..1 on top of the list's volume. It fades
   * there gently; its file loads the first time it is heard.
   */
  setLoop(name: string, level: number): void;
  /**
   * Play a tune in place of the one that plays now, which fades out. One with
   * a `loop` goes on until it is stopped; for the others `ended` is called when
   * they are over, or can't be had. Tunes load when asked for and aren't kept.
   */
  playMusic(name: string, ended: () => void): void;
  /** Fade the music out. Its `ended` is not called. */
  stopMusic(): void;
  /** Volumes as the player sets them, 0..100. */
  setVolumes(volumes: { master: number; effects: number; music: number }): void;
}

export interface AudioOptions {
  sounds: SoundList;
  /** Where to fetch a file of the list, or null if there is no such file. */
  url(file: string): string | null;
  /** Browsers allow sound only after the player has clicked or pressed a key on this. Default: the window. */
  gestures?: EventTarget;
  createContext?: () => AudioContext;
  fetchFile?: (url: string) => Promise<ArrayBuffer>;
  /** Milliseconds. */
  now?: () => number;
  random?: () => number;
}

/** A sound still loading when asked for plays only if it is ready this soon: a late click is worse than none. */
const LATE_MS = 150;
/** How quickly a loop fades to a new level: the time constant, in seconds. */
const LOOP_FADE_S = 0.6;
/** The same for music that is stopped, and after how long it can no longer be heard. */
const MUSIC_FADE_S = 0.7;
const MUSIC_GONE_S = 5;

/** A volume slider (0..100) as a gain. Squared, because hearing is not linear: 50 sounds about half as loud. */
export function volumeGain(percent: number): number {
  const v = Math.min(100, Math.max(0, percent)) / 100;
  return v * v;
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.arrayBuffer();
}

export function createAudio(options: AudioOptions): Audio {
  const { sounds, url } = options;
  const now = options.now ?? (() => performance.now());
  const random = options.random ?? Math.random;
  const fetchFile = options.fetchFile ?? fetchBytes;
  const createContext = options.createContext ?? (() => new AudioContext());
  const gestures = options.gestures ?? window;

  let context: AudioContext | null = null;
  let output: GainNode | null = null;
  let gain = 1;
  let musicOutput: GainNode | null = null;
  let musicGain = 1;
  /** The tune asked for last; `stop` once it plays. */
  let tune: { name: string; ended: () => void; stop: (() => void) | null } | null = null;
  const buffers = new Map<string, AudioBuffer>();
  const loading = new Map<string, Promise<AudioBuffer | null>>();
  const lastPlayed = new Map<string, number>();
  const lastTake = new Map<string, number>();
  /** Loops asked for so far; `gain` is null until it plays. */
  const loops = new Map<string, { level: number; gain: GainNode | null }>();

  /** A file's sound, or null when it can't be had: a missing sound must never stop the game. */
  async function fetchSound(file: string, ctx: AudioContext): Promise<AudioBuffer | null> {
    try {
      const from = url(file);
      if (from === null) throw new Error('no such file');
      return await ctx.decodeAudioData(await fetchFile(from));
    } catch (error) {
      console.warn(`[audio] ${file}:`, error);
      return null;
    }
  }

  /** The same, kept for the next time. */
  function load(file: string, ctx: AudioContext): Promise<AudioBuffer | null> {
    const known = loading.get(file);
    if (known) return known;
    const job = fetchSound(file, ctx).then((buffer) => {
      if (buffer) buffers.set(file, buffer);
      return buffer;
    });
    loading.set(file, job);
    return job;
  }

  function unlock(): void {
    if (!context) {
      try {
        context = createContext();
      } catch (error) {
        console.warn('[audio] no sound here:', error);
        stopWaiting();
        return;
      }
      output = context.createGain();
      output.gain.value = gain;
      output.connect(context.destination);
      musicOutput = context.createGain();
      musicOutput.gain.value = musicGain;
      musicOutput.connect(context.destination);
      for (const spec of Object.values(sounds))
        if (!spec.loop && !spec.music) for (const file of spec.files) void load(file, context);
      for (const name of loops.keys()) void startLoop(name);
      void startTune();
    }
    const ctx = context;
    if (ctx.state === 'running') return stopWaiting();
    void ctx.resume().then(
      () => {
        if (ctx.state === 'running') stopWaiting();
      },
      () => undefined,
    );
  }
  const stopWaiting = () => {
    for (const type of ['pointerdown', 'keydown']) gestures.removeEventListener(type, unlock, true);
  };
  for (const type of ['pointerdown', 'keydown']) gestures.addEventListener(type, unlock, true);

  function takeOf(name: string, spec: SoundSpec): string | undefined {
    const n = spec.files.length;
    const last = lastTake.get(name);
    // Among the other takes, when there are any.
    const pick =
      last === undefined || n < 2
        ? Math.floor(random() * n)
        : (last + 1 + Math.floor(random() * (n - 1))) % n;
    lastTake.set(name, pick);
    return spec.files[pick];
  }

  function start(ctx: AudioContext, buffer: AudioBuffer, spec: SoundSpec, how: PlayOptions): void {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 1 + ((spec.varyPercent ?? 0) / 100) * (2 * random() - 1);
    const level = ctx.createGain();
    level.gain.value = (spec.volume ?? 1) * (how.level ?? 1);
    source.connect(level);
    if (how.pan) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.min(1, Math.max(-1, how.pan));
      level.connect(panner).connect(output!);
    } else level.connect(output!);
    source.start();
  }

  function repeating(ctx: AudioContext, buffer: AudioBuffer, part: { from: number; to: number }) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = part.from;
    source.loopEnd = part.to;
    return source;
  }

  /** Play the tune asked for, once there is sound at all and its file has come. */
  async function startTune(): Promise<void> {
    const mine = tune;
    if (!context || !mine) return;
    const ctx = context;
    const spec = sounds[mine.name];
    const file = spec?.files[0];
    const buffer = spec && file !== undefined ? await fetchSound(file, ctx) : null;
    // Another tune, or none, was asked for in the meantime.
    if (tune !== mine) return;
    const over = () => {
      if (tune !== mine) return;
      tune = null;
      mine.ended();
    };
    if (!spec || !buffer) return over();
    let source: AudioBufferSourceNode;
    if (spec.loop) source = repeating(ctx, buffer, spec.loop);
    else {
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.onended = over;
    }
    const level = ctx.createGain();
    level.gain.value = spec.volume ?? 1;
    source.connect(level);
    level.connect(musicOutput!);
    source.start(0, spec.loop?.from ?? 0);
    mine.stop = () => {
      level.gain.setTargetAtTime(0, ctx.currentTime, MUSIC_FADE_S);
      source.stop(ctx.currentTime + MUSIC_GONE_S);
    };
  }

  function stopMusic(): void {
    const playing = tune;
    tune = null;
    playing?.stop?.();
  }

  /** Get a loop going, silent, and fade it in. It then runs on for good: at level 0 it can't be heard. */
  async function startLoop(name: string): Promise<void> {
    const spec = sounds[name];
    const loop = loops.get(name);
    const file = spec?.files[0];
    if (!context || !spec?.loop || !loop || file === undefined) return;
    const ctx = context;
    const buffer = await load(file, ctx);
    if (!buffer || loop.gain) return;
    const source = repeating(ctx, buffer, spec.loop);
    loop.gain = ctx.createGain();
    loop.gain.gain.value = 0;
    source.connect(loop.gain);
    loop.gain.connect(output!);
    source.start(0, spec.loop.from);
    fadeLoop(name);
  }

  function fadeLoop(name: string): void {
    const loop = loops.get(name);
    if (!context || !loop?.gain) return;
    const level = loop.level * (sounds[name]?.volume ?? 1);
    loop.gain.gain.setTargetAtTime(level, context.currentTime, LOOP_FADE_S);
  }

  return {
    play(name, how = {}) {
      const spec = sounds[name];
      const ctx = context;
      if (!spec || !ctx || gain === 0) return;
      const asked = now();
      if (asked - (lastPlayed.get(name) ?? -Infinity) < (spec.gapMs ?? 0)) return;
      const file = takeOf(name, spec);
      if (file === undefined) return;
      lastPlayed.set(name, asked);
      const ready = buffers.get(file);
      if (ready && ctx.state === 'running') return start(ctx, ready, spec, how);
      // The very first click: the context is waking up and the file may be on its way.
      void Promise.all([load(file, ctx), ctx.resume()]).then(
        ([buffer]) => {
          if (buffer && now() - asked <= LATE_MS) start(ctx, buffer, spec, how);
        },
        () => undefined,
      );
    },
    setLoop(name, level) {
      const loop = loops.get(name);
      if (loop) {
        if (loop.level === level) return;
        loop.level = level;
        fadeLoop(name);
      } else if (level > 0) {
        loops.set(name, { level, gain: null });
        void startLoop(name);
      }
    },
    playMusic(name, ended) {
      stopMusic();
      tune = { name, ended, stop: null };
      void startTune();
    },
    stopMusic,
    setVolumes({ master, effects, music }) {
      gain = volumeGain(master) * volumeGain(effects);
      musicGain = volumeGain(master) * volumeGain(music);
      if (context && musicOutput) musicOutput.gain.setTargetAtTime(musicGain, context.currentTime, 0.02);
      if (context && output) output.gain.setTargetAtTime(gain, context.currentTime, 0.02);
    },
  };
}
