import type { IntervalDelta, DayKey } from './time';
import { datesBetween, dayKey, parseDayKey } from './time';

export type TrackMode = 'all' | 'whitelist' | 'exclude';

export interface ReminderRule {
  site: string;
  budgetMs: number;
}

export interface Settings {
  version: number;
  mode: TrackMode;
  trackedDomains: string[];
  excludedDomains: string[];
  pauseOnIdle: boolean;
  idleThresholdSec: number;
  notificationsEnabled: boolean;
  reminders: ReminderRule[];
}

export const DEFAULT_MODE: TrackMode = 'whitelist';

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  mode: DEFAULT_MODE,
  trackedDomains: [],
  excludedDomains: [],
  pauseOnIdle: false,
  idleThresholdSec: 60,
  notificationsEnabled: true,
  reminders: [],
};

export interface SessionState {
  site: string | null;
  startedAt: number;
  focusedWindowId: number | null;
  activeTabId: number | null;
  /**
   * Whether the site was being recorded for the interval that began at
   * `startedAt`. Optional so sessions saved by older versions still load.
   */
  counted?: boolean;
}

const K = {
  settings: 'settings',
  paused: 'paused',
  session: 'session',
  dayPrefix: 'day:',
  notified: 'notified',
};

export function dayStorageKey(d: DayKey): string {
  return `${K.dayPrefix}${d}`;
}

export function isDayKey(s: string): boolean {
  return s.startsWith(K.dayPrefix);
}

function read<T>(key: string): Promise<T | undefined> {
  return browser.storage.local.get(key).then((obj) => obj[key] as T | undefined);
}

function write(key: string, value: unknown): Promise<void> {
  return browser.storage.local.set({ [key]: value });
}

export async function getSettings(): Promise<Settings> {
  const stored = await read<Partial<Settings>>(K.settings);
  return { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
}

export function saveSettings(s: Settings): Promise<void> {
  return write(K.settings, s);
}

export async function getPaused(): Promise<boolean> {
  return (await read<boolean>(K.paused)) ?? false;
}

export function savePaused(v: boolean): Promise<void> {
  return write(K.paused, v);
}

export async function getSession(): Promise<SessionState | null> {
  return (await read<SessionState | null>(K.session)) ?? null;
}

export function saveSession(s: SessionState | null): Promise<void> {
  return write(K.session, s);
}

let writeChain: Promise<void> = Promise.resolve();

export function addTimedDeltas(deltas: IntervalDelta): Promise<void> {
  const task = writeChain.then(() => commitDeltas(deltas));
  writeChain = task.catch(() => undefined);
  return task;
}

export function addTimedNow(now: number, site: string, ms: number): Promise<void> {
  return addTimedDeltas({ [dayKey(new Date(now))]: { [site]: ms } });
}

async function commitDeltas(deltas: IntervalDelta): Promise<void> {
  const keys = Object.keys(deltas).map(dayStorageKey);
  const existing = (await browser.storage.local.get(keys)) as Record<string, Record<string, number>>;
  const set: Record<string, Record<string, number>> = {};

  for (const [day, sites] of Object.entries(deltas)) {
    const prev = existing[dayStorageKey(day)] ?? {};
    const next: Record<string, number> = { ...prev };
    for (const [site, ms] of Object.entries(sites)) {
      next[site] = (next[site] ?? 0) + ms;
    }
    set[dayStorageKey(day)] = next;
  }
  await browser.storage.local.set(set);
}

export async function readDay(d: DayKey): Promise<Record<string, number>> {
  const raw = (await browser.storage.local.get(dayStorageKey(d)))[dayStorageKey(d)] as
    | Record<string, number>
    | undefined;
  return raw ?? {};
}

export async function readRange(start: DayKey, end: DayKey): Promise<Record<DayKey, Record<string, number>>> {
  const dates = datesBetween(parseDayKey(start), parseDayKey(end));
  const keys = dates.map(dayKey);
  const raw = (await browser.storage.local.get(keys.map(dayStorageKey))) as Record<string, Record<string, number>>;
  const out: Record<DayKey, Record<string, number>> = {};
  for (const k of keys) {
    out[k] = raw[dayStorageKey(k)] ?? {};
  }
  return out;
}

export interface ExportPayload {
  exportedAt: string;
  schemaVersion: number;
  data: Record<string, unknown>;
}

export async function exportAll(): Promise<ExportPayload> {
  const all = await browser.storage.local.get(null);
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(all)) {
    if (isDayKey(key) || key === K.settings) data[key] = value;
  }
  return { exportedAt: new Date().toISOString(), schemaVersion: 1, data };
}

export async function importPayload(payload: ExportPayload): Promise<void> {
  if (!payload || payload.schemaVersion !== 1 || typeof payload.data !== 'object') {
    throw new Error('Invalid import file');
  }
  await browser.storage.local.set(payload.data);
}

export async function clearTimedData(): Promise<void> {
  const all = await browser.storage.local.get(null);
  const remove = Object.keys(all).filter(isDayKey);
  if (remove.length > 0) await browser.storage.local.remove(remove);
}

export interface NotifiedState {
  [site: string]: DayKey;
}

export async function getNotified(): Promise<NotifiedState> {
  return (await read<NotifiedState>(K.notified)) ?? {};
}

export async function setNotified(state: NotifiedState): Promise<void> {
  await write(K.notified, state);
}

export async function readAllDays(): Promise<Record<DayKey, Record<string, number>>> {
  const all = await browser.storage.local.get(null);
  const out: Record<DayKey, Record<string, number>> = {};
  for (const [key, value] of Object.entries(all)) {
    if (isDayKey(key)) {
      out[key.slice(K.dayPrefix.length)] = (value as Record<string, number>) ?? {};
    }
  }
  return out;
}