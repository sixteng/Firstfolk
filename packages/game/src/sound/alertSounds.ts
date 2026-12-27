import type { AlertItem } from '../ui/alertList';
import type { MessageTone } from '../ui/messageLog';

/** Which sound an alert or a piece of news gets (mods/base/sounds.json, `alerts`). */
export interface AlertSoundRules {
  good: string;
  warn: string;
  danger: string;
  /** Alerts with a sound of their own, by alert id. They win over all others. */
  byId: Readonly<Record<string, string>>;
  /** An alert that was gone for less than this comes back silently. */
  quietSeconds: number;
}

export interface AlertSounds {
  /** The alert list as it is now. A new alert sounds, and so does one that got more serious. */
  alerts(items: readonly Pick<AlertItem, 'id' | 'severity'>[]): void;
  /** A line of news for the message log. */
  news(tone: MessageTone): void;
}

const RANK: Record<MessageTone, number> = { good: 0, warn: 1, danger: 2 };
const OWN_SOUND = 3;
/** After a sound, one no more serious stays silent this long. */
const SPACING_MS = 2500;

/**
 * Turns the alert list and the news into sounds, one at a time: of everything
 * that comes up at once, only the most serious is heard. It hears of nothing
 * the player isn't shown.
 */
export function createAlertSounds(
  rules: AlertSoundRules,
  play: (sound: string) => void,
  now: () => number = () => performance.now(),
  /** Runs once everything of this snapshot has been told. */
  later: (run: () => void) => void = queueMicrotask,
): AlertSounds {
  /** Per alert id: how serious it was and when it was last in the list. */
  const seen = new Map<string, { rank: number; at: number }>();
  let first = true;
  let waiting: { sound: string; rank: number } | null = null;
  let last = { rank: -1, at: -Infinity };

  function tell(sound: string, rank: number): void {
    if (waiting) {
      if (rank > waiting.rank) waiting = { sound, rank };
      return;
    }
    waiting = { sound, rank };
    later(() => {
      const next = waiting!;
      waiting = null;
      const at = now();
      if (at - last.at < SPACING_MS && next.rank <= last.rank) return;
      last = { rank: next.rank, at };
      play(next.sound);
    });
  }

  return {
    alerts(items) {
      const at = now();
      for (const [id, s] of seen) if (at - s.at >= rules.quietSeconds * 1000) seen.delete(id);
      for (const { id, severity } of items) {
        const own = rules.byId[id];
        const rank = own === undefined ? RANK[severity] : OWN_SOUND;
        const before = seen.get(id);
        seen.set(id, { rank, at });
        // What a loaded game already had going on is not news.
        if (!first && (before === undefined || rank > before.rank)) tell(own ?? rules[severity], rank);
      }
      first = false;
    },
    news: (tone) => tell(rules[tone], RANK[tone]),
  };
}
