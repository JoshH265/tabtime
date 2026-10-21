import { defineBackground } from '#imports';
import { normalizeSite } from '../utils/domain';
import { TrackEngine, type EngineDeps, type IdleState } from '../utils/engine';
import { buildReminderNotification, overdueReminders } from '../utils/reminders';
import * as store from '../utils/storage';
import type { Settings } from '../utils/storage';
import { dateRange, dayKey, sumSiteMaps, type Period } from '../utils/time';

const HEARTBEAT_ALARM = 'tabtime-heartbeat';

/** Chrome clamps the idle detection interval to 15..14400 seconds. */
const MIN_IDLE_SEC = 15;
const MAX_IDLE_SEC = 4 * 60 * 60;

let idleIntervalSec = 60;

async function syncIdleInterval(): Promise<void> {
  const settings = await store.getSettings();
  idleIntervalSec = Math.min(MAX_IDLE_SEC, Math.max(MIN_IDLE_SEC, settings.idleThresholdSec));
  try {
    browser.idle.setDetectionInterval(idleIntervalSec);
  } catch {
    /* ignore — interval is a hint */
  }
}

const engine = new TrackEngine({
  loadSession: () => store.getSession(),
  saveSession: (s) => store.saveSession(s),
  loadSettings: () => store.getSettings(),
  loadPaused: () => store.getPaused(),
  savePaused: (v) => store.savePaused(v),
  addTimed: (deltas) => store.addTimedDeltas(deltas),
  clearTimed: () => store.clearTimedData(),
  async activeTab(windowId) {
    const [tab] = await browser.tabs.query({ active: true, windowId });
    if (!tab || typeof tab.id !== 'number') return undefined;
    return { id: tab.id, url: tab.url, audible: tab.audible === true };
  },
  async lastFocusedWindowId() {
    const win = await browser.windows.getLastFocused({ populate: false });
    return typeof win.id === 'number' ? win.id : null;
  },
  async idleState() {
    const state = await browser.idle.queryState(idleIntervalSec);
    return state as IdleState;
  },
  onBadgeChange(site, counted) {
    void refreshBadge(site, counted);
  },
  now: () => Date.now(),
} satisfies EngineDeps);

const BADGE_COUNTED = '#4c6fff';
const BADGE_NOT_COUNTED = '#5a6072';

async function refreshBadge(site: string | null, counted: boolean): Promise<void> {
  if (!site) {
    await browser.action.setBadgeText({ text: '' });
    return;
  }
  const short = normalizeSite(site).split('.')[0] ?? '';
  await browser.action.setBadgeBackgroundColor({ color: counted ? BADGE_COUNTED : BADGE_NOT_COUNTED });
  await browser.action.setBadgeText({ text: short.slice(0, 5) });
}

async function getStatePayload() {
  const settings = await store.getSettings();
  const today = await store.readDay(dayKey(new Date()));
  const todayTotal = Object.values(today).reduce((a, b) => a + b, 0);
  return {
    settings,
    sessionSite: engine.currentSite,
    status: engine.trackingStatus,
    paused: engine.isPaused,
    today,
    todayTotal,
    todayStart: engine.session?.startedAt ?? null,
  };
}

async function getDataPayload(period: Period) {
  const { start, end } = dateRange(period);
  const days = await store.readRange(dayKey(start), dayKey(end));
  return {
    period,
    startKey: dayKey(start),
    endKey: dayKey(end),
    days,
    totals: Object.values(sumSiteMaps(days)).reduce((a, b) => a + b, 0),
  };
}

const NOTIFICATION_PREFIX = 'tabtime-reminder-';

async function checkReminders(): Promise<void> {
  const settings = await store.getSettings();
  if (!settings.notificationsEnabled || settings.reminders.length === 0) return;

  const today = dayKey(new Date());
  const totals = await store.readDay(today);
  const notified = await store.getNotified();
  const breaches = overdueReminders(totals, settings.reminders, notified, today);
  if (breaches.length === 0) return;

  for (const breach of breaches) {
    const { title, message } = buildReminderNotification(breach);
    await browser.notifications.create(NOTIFICATION_PREFIX + breach.site, {
      type: 'basic',
      iconUrl: 'icon/128.png',
      title,
      message,
    });
    notified[breach.site] = today;
  }
  await store.setNotified(notified);
}

async function handleMessage(msg: unknown, _sender: chrome.runtime.MessageSender) {
  const m = msg as Record<string, unknown>;
  await engine.ensureReady();
  switch (m.type) {
    case 'get-state':
      return { ok: true, data: await getStatePayload() };
    case 'get-data': {
      const period = m.period as Period;
      return { ok: true, data: await getDataPayload(['day', 'week', 'month'].includes(period) ? period : 'week') };
    }
    case 'set-paused': {
      await engine.setPaused(m.paused as boolean);
      return { ok: true, data: { paused: engine.isPaused } };
    }
    case 'set-settings': {
      await engine.setSettings(m.settings as Settings);
      await syncIdleInterval();
      return { ok: true };
    }
    case 'reinit': {
      await engine.reloadSettings();
      await syncIdleInterval();
      await engine.evaluate();
      return { ok: true };
    }
    case 'clear-data': {
      await engine.clearTimed();
      return { ok: true };
    }
    case 'open-dashboard': {
      await browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') });
      return { ok: true };
    }
    default:
      return { ok: false, error: `Unknown message type: ${m.type}` };
  }
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    void handleMessage(msg, sender).then(sendResponse);
    return true;
  });

  browser.tabs.onActivated.addListener((info) => {
    void engine.ensureReady().then(() => engine.handleActivated(info.tabId, info.windowId));
  });

  browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (typeof changeInfo.url === 'string' || typeof changeInfo.audible === 'boolean') {
      void engine.ensureReady().then(() => engine.handleTabUpdated(tabId, changeInfo));
    }
  });

  browser.windows.onFocusChanged.addListener((windowId) => {
    void engine.ensureReady().then(() => engine.handleFocusChanged(windowId));
  });

  browser.idle.onStateChanged.addListener((newState) => {
    void engine.ensureReady().then(() => engine.handleIdleState(newState as IdleState));
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === HEARTBEAT_ALARM) {
      void engine
        .ensureReady()
        .then(() => engine.reloadSettings())
        .then(() => engine.evaluate())
        .then(() => checkReminders());
      void syncIdleInterval();
    }
  });

  browser.runtime.onInstalled.addListener(() => {
    void syncIdleInterval().then(() => engine.ensureReady());
    void browser.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 0.5 });
  });

  browser.runtime.onStartup.addListener(() => {
    void syncIdleInterval().then(() => engine.ensureReady());
    void browser.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 0.5 });
  });
});