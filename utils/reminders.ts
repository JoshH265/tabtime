import type { DayKey } from './time';
import type { ReminderRule } from './storage';

export interface Breach {
  site: string;
  totalMs: number;
  budgetMs: number;
}

export interface NotifiedState {
  [site: string]: DayKey;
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