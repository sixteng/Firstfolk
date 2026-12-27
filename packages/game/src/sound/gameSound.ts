import { createAudio, type Audio, type SoundList } from '@game/audio';
import list from '@game/mod-base/sounds.json';
import type { Prefs } from '../shell/prefs';
import { createAlertSounds, type AlertSoundRules, type AlertSounds } from './alertSounds';
import { isClickable } from './clickable';

const URLS = import.meta.glob('../../../../mods/base/sounds/*.mp3', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const ROOT = '../../../../mods/base/sounds/';

/** The player's own actions that have a sound; clicks on buttons sound by themselves. */
export type ActionSound = 'click' | 'rotate' | 'place' | 'refuse';

/** What the player UI tells the sound about. */
export interface UiSound extends AlertSounds {
  play(sound: ActionSound): void;
}

export interface GameSound extends UiSound {
  /** Take over the volumes from the settings. */
  prefsChanged(): void;
}

/**
 * The game's sound, from the start screen on. It hears only what the page
 * shows: clicks, and what the UI tells it. It never reads or changes the simulation.
 */
export function createGameSound(prefs: Prefs, root: HTMLElement): GameSound {
  const audio: Audio = createAudio({
    sounds: list.sounds satisfies SoundList,
    url: (file) => URLS[ROOT + file] ?? null,
  });
  const prefsChanged = () => audio.setVolumes(prefs.audio);
  prefsChanged();
  // Capturing: a click often redraws the panel, and the button is gone afterwards.
  root.addEventListener(
    'click',
    (e) => {
      if (e.target instanceof Element && isClickable(e.target)) audio.play('click');
    },
    true,
  );
  return {
    ...createAlertSounds(list.alerts satisfies AlertSoundRules, (sound) => audio.play(sound)),
    play: (sound) => audio.play(sound),
    prefsChanged,
  };
}
