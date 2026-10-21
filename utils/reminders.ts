import type { DayKey } from './time';
import type { NotifiedState, ReminderRule, TrackMode } from './storage';

export interface Breach {
  site: string;
  totalMs: number;
  budgetMs: number;
}

/**
 * Whether a site is actually being recorded under the current settings.
 * A reminder can only ever fire for a site whose time is being counted, so
 * this is what decides whether a rule is meaningful.
 */
export function isTrackableSite(
  site: string,
  mode: TrackMode,
  trackedDomains: string[],
  excludedDomains: string[],
): boolean {
  if (!site) return false;
  switch (mode) {
    case 'whitelist':
      return trackedDomains.includes(site);
    case 'exclude':
      return !excludedDomains.includes(site);
    default:
      return true;
  }
}

/** Explains why a reminder rule will never fire, or null if it is fine. */
export function reminderWarning(
  rule: ReminderRule,
  mode: TrackMode,
  trackedDomains: string[],
  excludedDomains: string[],
): string | null {
  const site = rule.site.trim();
  if (!site) return 'Enter a site for this reminder.';
  if (isTrackableSite(site, mode, trackedDomains, excludedDomains)) return null;
  if (mode === 'exclude') {
    return `${site} is on your exclude list, so this reminder will never fire.`;
  }
  if (mode === 'whitelist') {
    return `${site} is not in your tracked list, so this reminder will never fire.`;
  }
  return null;
}

export function overdueReminders(
  todayTotals: Record<string, number>,
  rules: ReminderRule[],
  notified: NotifiedState,
  today: DayKey,
): Breach[] {
  const out: Breach[] = [];
  for (const rule of rules) {
    if (notified[rule.site] === today) continue;
    const total = todayTotals[rule.site] ?? 0;
    if (total >= rule.budgetMs) {
      out.push({ site: rule.site, totalMs: total, budgetMs: rule.budgetMs });
    }
  }
  return out;
}

export function buildReminderNotification(b: Breach): { title: string; message: string } {
  return {
    title: 'Tabtime — budget reached',
    message: `You've spent ${formatMs(b.totalMs)} on ${b.site} today (budget ${formatMs(b.budgetMs)}).`,
  };
}

export function formatMs(ms: number): string {
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}