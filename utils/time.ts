export type DayKey = string;

export interface IntervalDelta {
  [dayKey: DayKey]: { [site: string]: number };
}

export function dayKey(d: Date): DayKey {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDayKey(key: DayKey): Date {
  const [y, m, d] = key.split('-').map((n) => Number(n));
  return new Date(y!, m! - 1, d!, 0, 0, 0, 0);
}

export function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function nextLocalMidnight(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime();
}

export function mergeDeltas(a: IntervalDelta, b: IntervalDelta): IntervalDelta {
  const out: IntervalDelta = {};
  for (const src of [a, b]) {
    for (const [day, sites] of Object.entries(src)) {
      const target = (out[day] ??= {});
      for (const [site, ms] of Object.entries(sites)) {
        target[site] = (target[site] ?? 0) + ms;
      }
    }
  }
  return out;
}

export function accumulateInterval(fromMs: number, toMs: number, site: string): IntervalDelta {
  const out: IntervalDelta = {};
  if (toMs <= fromMs || !site) return out;

  let cursor = fromMs;
  while (cursor < toMs) {
    const nextMidnight = nextLocalMidnight(cursor);
    const segEnd = Math.min(nextMidnight, toMs);
    const key = dayKey(new Date(cursor));
    const bucket = (out[key] ??= {});
    bucket[site] = (bucket[site] ?? 0) + (segEnd - cursor);
    cursor = segEnd;
  }
  return out;
}

export function datesBetween(start: Date, end: Date): Date[] {
  const out: Date[] = [];
  const cursor = startOfDay(start);
  const endKey = dayKey(end);
  while (dayKey(cursor) <= endKey) {
    out.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
    if (out.length > 370) break;
  }
  return out;
}

export type Period = 'day' | 'week' | 'month';

export function dateRange(period: Period, now: Date = new Date()): { start: Date; end: Date } {
  const end = startOfDay(now);
  const days = period === 'day' ? 1 : period === 'week' ? 7 : 30;
  return { start: addDays(end, -(days - 1)), end };
}

export function sumSiteMaps(days: Record<DayKey, Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const sites of Object.values(days)) {
    for (const [site, ms] of Object.entries(sites)) {
      out[site] = (out[site] ?? 0) + ms;
    }
  }
  return out;
}

/** Every site in a range, summed across days, biggest first. */
export function aggregateSites(days: Record<DayKey, Record<string, number>>): Array<[string, number]> {
  const totals = new Map<string, number>();
  for (const sites of Object.values(days)) {
    for (const [site, ms] of Object.entries(sites)) {
      totals.set(site, (totals.get(site) ?? 0) + ms);
    }
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]);
}

export function fmtDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function fmtClock(ms: number): string {
  const totalMin = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h ${m}m`;
}