import { describe, expect, it } from 'vitest';
import { buildReminderNotification, formatMs, overdueReminders } from '../utils/reminders';

const MIN = 60_000;

describe('overdueReminders', () => {
  const rules = [
    { site: 'youtube.com', budgetMs: 30 * MIN },
    { site: 'reddit.com', budgetMs: 60 * MIN },
  ];

  it('returns breaches that pass their budget and were not notified today', () => {
    const totals = { 'youtube.com': 40 * MIN, 'reddit.com': 10 * MIN };
    const out = overdueReminders(totals, rules, {}, '2026-09-12');
    expect(out).toEqual([{ site: 'youtube.com', totalMs: 40 * MIN, budgetMs: 30 * MIN }]);
  });

  it('does not re-notify a site already notified today', () => {
    const totals = { 'youtube.com': 40 * MIN };
    const notified = { 'youtube.com': '2026-09-12' };
    expect(overdueReminders(totals, rules, notified, '2026-09-12')).toEqual([]);
  });

  it('re-notifies on a new day', () => {
    const totals = { 'youtube.com': 40 * MIN };
    const notified = { 'youtube.com': '2026-09-11' };
    expect(overdueReminders(totals, rules, notified, '2026-09-12')).toHaveLength(1);
  });

  it('ignores sites under budget or missing from totals', () => {
    const totals = { 'youtube.com': 5 * MIN };
    expect(overdueReminders(totals, rules, {}, '2026-09-12')).toEqual([]);
  });
});

describe('formatMs', () => {
  it('formats minutes and hours', () => {
    expect(formatMs(30 * MIN)).toBe('30 min');
    expect(formatMs(90 * MIN)).toBe('1 hr 30 min');
    expect(formatMs(120 * MIN)).toBe('2 hr');
  });
});

describe('buildReminderNotification', () => {
  it('builds title and message with budget details', () => {
    const n = buildReminderNotification({ site: 'youtube.com', totalMs: 45 * MIN, budgetMs: 30 * MIN });
    expect(n.title).toContain('budget');
    expect(n.message).toContain('youtube.com');
    expect(n.message).toContain('45 min');
    expect(n.message).toContain('30 min');
  });
});