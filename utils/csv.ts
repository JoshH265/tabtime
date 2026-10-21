import type { DayKey } from './time';

export function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export interface CsvRow {
  day: DayKey;
  site: string;
  seconds: number;
}

export function flattenDays(days: Record<DayKey, Record<string, number>>): CsvRow[] {
  const rows: CsvRow[] = [];
  for (const [day, sites] of Object.entries(days)) {
    for (const [site, ms] of Object.entries(sites)) {
      rows.push({ day, site, seconds: Math.round(ms / 1000) });
    }
  }
  rows.sort((a, b) => (a.day === b.day ? a.site.localeCompare(b.site) : a.day.localeCompare(b.day)));
  return rows;
}

export function daysToCsv(days: Record<DayKey, Record<string, number>>): string {
  const rows = flattenDays(days);
  const lines = ['day,site,seconds'];
  for (const r of rows) {
    lines.push(`${csvEscape(r.day)},${csvEscape(r.site)},${r.seconds}`);
  }
  return lines.join('\n') + '\n';
}