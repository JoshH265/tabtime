import type { TrackingStatus } from './engine';

export interface StatusView {
  /** Short label for the status pill. */
  pill: string;
  /** Extra class for the status dot, or an empty string for the default. */
  dot: string;
  /** The sentence shown under the header. */
  now: string;
}

/**
 * Turns the engine's status into what the popup shows. Kept separate from the
 * DOM so the wording can be tested directly.
 */
export function describeStatus(status: TrackingStatus): StatusView {
  switch (status.state) {
    case 'counting':
      return { pill: 'Tracking', dot: 'live', now: `Tracking ${status.site}` };
    case 'not-tracked':
      return {
        pill: 'Not counting',
        dot: 'muted-dot',
        now:
          status.mode === 'exclude'
            ? `${status.site} is on your exclude list, so its time is not counted.`
            : `${status.site} is not in your tracked list, so its time is not counted.`,
      };
    case 'paused':
      if (status.reason === 'locked') {
        return { pill: 'Paused', dot: 'paused-dot', now: 'Paused — your screen is locked.' };
      }
      if (status.reason === 'idle') {
        return {
          pill: 'Paused',
          dot: 'paused-dot',
          now: 'Paused — no keyboard or mouse input, so the clock is on hold.',
        };
      }
      return {
        pill: 'Paused',
        dot: 'paused-dot',
        now: 'Tracking is paused. Your time is not being counted.',
      };
    case 'idle':
      if (status.reason === 'no-window') {
        return { pill: 'Idle', dot: '', now: 'No Chrome window is focused.' };
      }
      return { pill: 'Idle', dot: '', now: 'No trackable site focused right now.' };
  }
}
