import { describe, expect, it } from 'vitest';
import { csvEscape, daysToCsv, flattenDays } from '../utils/csv';

describe('csvEscape', () => {
  it('leaves plain values alone', () => {
    expect(csvEscape('example.com')).toBe('example.com');
  });

  it('quotes values with commas, quotes, or newlines', () => {
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"');
  });
});

describe('flattenDays', () => {
  it('flattens and sorts by day then site', () => {
    const days = {
      '2026-09-13': { 'b.com': 2000 },
      '2026-09-12': { 'b.com': 1000, 'a.com': 3000 },
    };
    expect(flattenDays(days)).toEqual([
      { day: '2026-09-12', site: 'a.com', seconds: 3 },
      { day: '2026-09-12', site: 'b.com', seconds: 1 },
      { day: '2026-09-13', site: 'b.com', seconds: 2 },
    ]);
  });
});

describe('daysToCsv', () => {
  it('produces a header and rows', () => {
    const days = { '2026-09-12': { 'example.com': 60_000 } };
    expect(daysToCsv(days)).toBe('day,site,seconds\n2026-09-12,example.com,60\n');
  });

  it('escapes tricky sites', () => {
    const days = { '2026-09-12': { 'we,ird.com': 1000 } };
    expect(daysToCsv(days)).toContain('"we,ird.com"');
  });

  it('handles empty input', () => {
    expect(daysToCsv({})).toBe('day,site,seconds\n');
  });
});