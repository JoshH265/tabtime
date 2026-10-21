import { describe, expect, it } from 'vitest';
import {
  accumulateInterval,
  addDays,
  aggregateSites,
  dateRange,
  datesBetween,
  dayKey,
  fmtDuration,
  mergeDeltas,
  parseDayKey,
  sumSiteMaps,
} from '../utils/time';

const MIN = 60_000;
const HOUR = 3_600_000;

describe('dayKey / parseDayKey', () => {
  it('round-trips a local date', () => {
    const d = new Date(2026, 8, 12, 15, 30, 0);
    const key = dayKey(d);
    expect(key).toBe('2026-09-12');
    expect(dayKey(parseDayKey(key))).toBe(key);
  });

  it('pads month and day', () => {
    expect(dayKey(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('accumulateInterval', () => {
  it('records a same-day interval', () => {
    const from = new Date(2026, 8, 12, 10, 0, 0).getTime();
    const to = from + 10 * MIN;
    expect(accumulateInterval(from, to, 'example.com')).toEqual({
      '2026-09-12': { 'example.com': 10 * MIN },
    });
  });

  it('splits across the local midnight boundary', () => {
    const from = new Date(2026, 8, 12, 23, 30, 0).getTime();
    const to = new Date(2026, 8, 13, 0, 15, 0).getTime();
    expect(accumulateInterval(from, to, 'youtube.com')).toEqual({
      '2026-09-12': { 'youtube.com': 30 * MIN },
      '2026-09-13': { 'youtube.com': 15 * MIN },
    });
  });

  it('splits across multiple midnights', () => {
    const from = new Date(2026, 8, 12, 23, 0, 0).getTime();
    const to = new Date(2026, 8, 14, 1, 0, 0).getTime();
    const out = accumulateInterval(from, to, 'github.com');
    expect(out['2026-09-12']!['github.com']).toBe(HOUR);
    expect(out['2026-09-13']!['github.com']).toBe(24 * HOUR);
    expect(out['2026-09-14']!['github.com']).toBe(HOUR);
  });

  it('returns nothing for inverted or empty intervals', () => {
    expect(accumulateInterval(1000, 900, 'a.com')).toEqual({});
    expect(accumulateInterval(1000, 1000, 'a.com')).toEqual({});
  });
});

describe('mergeDeltas / sumSiteMaps', () => {
  it('merges by day then site', () => {
    const a = { '2026-09-12': { 'x.com': 1000, 'y.com': 500 } };
    const b = { '2026-09-12': { 'x.com': 1500 }, '2026-09-13': { 'x.com': 2000 } };
    expect(mergeDeltas(a, b)).toEqual({
      '2026-09-12': { 'x.com': 2500, 'y.com': 500 },
      '2026-09-13': { 'x.com': 2000 },
    });
  });

  it('sums across days', () => {
    const days = {
      '2026-09-12': { 'x.com': 1000, 'y.com': 500 },
      '2026-09-13': { 'x.com': 4000 },
    };
    expect(sumSiteMaps(days)).toEqual({ 'x.com': 5000, 'y.com': 500 });
  });
});

describe('aggregateSites', () => {
  it('sums each site across days and sorts biggest first', () => {
    const days = {
      '2026-09-12': { 'x.com': 1000, 'y.com': 500 },
      '2026-09-13': { 'x.com': 4000, 'z.com': 200 },
    };
    expect(aggregateSites(days)).toEqual([
      ['x.com', 5000],
      ['y.com', 500],
      ['z.com', 200],
    ]);
  });

  it('returns nothing for an empty range', () => {
    expect(aggregateSites({})).toEqual([]);
  });
});

describe('ranges', () => {
  it('generates inclusive date lists up to a boundary', () => {
    const start = new Date(2026, 8, 12);
    const end = new Date(2026, 8, 14);
    const out = datesBetween(start, end);
    expect(out.map(dayKey)).toEqual(['2026-09-12', '2026-09-13', '2026-09-14']);
  });

  it('dateRange returns the right window sizes', () => {
    const now = new Date(2026, 8, 12, 20, 0, 0);
    expect(dateRange('day', now)).toEqual({
      start: new Date(2026, 8, 12),
      end: new Date(2026, 8, 12),
    });
    expect(datesBetween(dateRange('week', now).start, dateRange('week', now).end)).toHaveLength(7);
    expect(datesBetween(dateRange('month', now).start, dateRange('month', now).end)).toHaveLength(30);
  });

  it('addDays shifts correctly', () => {
    expect(dayKey(addDays(new Date(2026, 8, 12), 1))).toBe('2026-09-13');
    expect(dayKey(addDays(new Date(2026, 8, 12), -1))).toBe('2026-09-11');
  });
});

describe('fmtDuration', () => {
  it('formats readable durations', () => {
    expect(fmtDuration(0)).toBe('0s');
    expect(fmtDuration(59_000)).toBe('59s');
    expect(fmtDuration(60_000)).toBe('1m 0s');
    expect(fmtDuration(3_660_000)).toBe('1h 1m');
  });
});