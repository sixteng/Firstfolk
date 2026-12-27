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
}

export type SoundList = Readonly<Record<string, SoundSpec>>;

export interface Audio {
  /** Play a sound now. Does nothing for a name the list doesn't have, or before the player's first click or key. */
  play(name: string): void;
  /** Volumes as the player sets them, 0..100. */
  setVolumes(volumes: { master: number; effects: number }): void;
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
  const buffers = new Map<string, AudioBuffer>();
  const loading = new Map<string, Promise<AudioBuffer | null>>();
  const lastPlayed = new Map<string, number>();
  const lastTake = new Map<string, number>();

  /** A file's sound, or null when it can't be had: a missing sound must never stop the game. */
  function load(file: string, ctx: AudioContext): Promise<AudioBuffer | null> {
    const known = loading.get(file);
    if (known) return known;
    const job = (async () => {
      try {
        const from = url(file);
        if (from === null) throw new Error('no such file');
        const buffer = await ctx.decodeAudioData(await fetchFile(from));
        buffers.set(file, buffer);
        return buffer;
      } catch (error) {
        console.warn(`[audio] ${file}:`, error);
        return null;
      }
    })();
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
      for (const spec of Object.values(sounds)) for (const file of spec.files) void load(file, context);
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

  function start(ctx: AudioContext, buffer: AudioBuffer, spec: SoundSpec): void {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 1 + ((spec.varyPercent ?? 0) / 100) * (2 * random() - 1);
    const level = ctx.createGain();
    level.gain.value = spec.volume ?? 1;
    source.connect(level).connect(output!);
    source.start();
  }

  return {
    play(name) {
      const spec = sounds[name];
      const ctx = context;
      if (!spec || !ctx || gain === 0) return;
      const asked = now();
      if (asked - (lastPlayed.get(name) ?? -Infinity) < (spec.gapMs ?? 0)) return;
      const file = takeOf(name, spec);
      if (file === undefined) return;
      lastPlayed.set(name, asked);
      const ready = buffers.get(file);
      if (ready && ctx.state === 'running') return start(ctx, ready, spec);
      // The very first click: the context is waking up and the file may be on its way.
      void Promise.all([load(file, ctx), ctx.resume()]).then(
        ([buffer]) => {
          if (buffer && now() - asked <= LATE_MS) start(ctx, buffer, spec);
        },
        () => undefined,
      );
    },
    setVolumes({ master, effects }) {
      gain = volumeGain(master) * volumeGain(effects);
      if (context && output) output.gain.setTargetAtTime(gain, context.currentTime, 0.02);
    },
  };
}
