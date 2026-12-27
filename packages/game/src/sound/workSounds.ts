import type { SeenWorker } from '@game/renderer';

/** The sounds of people at work and in fights. Data: `work` in mods/base/sounds.json. */
export interface WorkSoundRules {
  /** The sound of each job (building type, or `builder`). A job that isn't here works in silence. */
  jobs: Readonly<Record<string, string>>;
  /** The sound of an animation, whoever plays it: the blows of a fight. These are heard before any work. */
  clips: Readonly<Record<string, string>>;
  /** Sounds that don't come every time, and how often they do, 0..1: animals. */
  chance: Readonly<Record<string, number>>;
  /** Where in each animation the tool strikes, 0..1 through it. */
  strikes: Readonly<Record<string, readonly number[]>>;
  /** Nothing is heard at the zoom `from` or further out; all of it at `full` or closer. */
  zoom: { from: number; full: number };
  /** At most this many workers are heard, those nearest the middle of the view. */
  voices: number;
}

export type PlayAt = (sound: string, how: { level: number; pan: number }) => void;

/** How far through a..b a zoom is, 0..1. Zooming goes by factors, so in factors. */
export function zoomShare(zoom: number, a: number, b: number): number {
  return Math.min(1, Math.max(0, Math.log(zoom / a) / Math.log(b / a)));
}

/** Whether an animation passed `strike` on its way from phase `a` to `b`. A jump is not a swing. */
export function struck(a: number, b: number, strike: number): boolean {
  return b > a && b - a < 0.5 && Math.floor(b - strike) > Math.floor(a - strike);
}

/**
 * Sounds for the workers on screen, each at the moment its tool strikes.
 * Called once per frame with who the renderer drew, so it never gives away
 * anything the player can't see.
 */
export function createWorkSounds(
  rules: WorkSoundRules,
  play: PlayAt,
  random: () => number = Math.random,
): (workers: readonly SeenWorker[], zoom: number) => void {
  let before = new Map<number, number>();
  return (workers, zoom) => {
    const near = zoomShare(zoom, rules.zoom.from, rules.zoom.full);
    const phases = new Map<number, number>();
    if (near > 0) {
      const heard = workers
        .map((w) => ({
          w,
          fight: rules.clips[w.clip] !== undefined ? 1 : 0,
          sound: rules.clips[w.clip] ?? rules.jobs[w.job],
          away: Math.min(1, Math.hypot(w.x, w.y)),
        }))
        .filter(({ w, sound }) => sound !== undefined && rules.strikes[w.clip] !== undefined)
        .sort((a, b) => b.fight - a.fight || a.away - b.away)
        .slice(0, rules.voices);
      for (const { w, sound, away } of heard) {
        phases.set(w.id, w.phase);
        const last = before.get(w.id);
        if (last === undefined) continue;
        if (!rules.strikes[w.clip]!.some((s) => struck(last, w.phase, s))) continue;
        if (random() < (rules.chance[sound!] ?? 1))
          play(sound!, { level: near * (1 - 0.7 * away), pan: w.x * 0.7 });
      }
    }
    before = phases;
  };
}
