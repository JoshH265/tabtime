import '../../assets/base.css';
import { fmtDuration, fmtClock } from '../../utils/time';
import { describeStatus } from '../../utils/status';
import type { TrackingStatus } from '../../utils/engine';
import type { Settings } from '../../utils/storage';

interface StatePayload {
  settings: Settings;
  sessionSite: string | null;
  status: TrackingStatus;
  paused: boolean;
  today: Record<string, number>;
  todayTotal: number;
  todayStart: number | null;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const statusPill = $<HTMLSpanElement>('statusPill');
const statusDot = $<HTMLSpanElement>('statusDot');
const statusText = $<HTMLSpanElement>('statusText');
const nowRow = $<HTMLDivElement>('nowRow');
const todayTotal = $<HTMLDivElement>('todayTotal');
const topList = $<HTMLUListElement>('topList');
const pauseBtn = $<HTMLButtonElement>('pauseBtn');
const emptyCta = $<HTMLDivElement>('emptyCta');

let state: StatePayload | null = null;

async function load(): Promise<StatePayload> {
  const res = (await browser.runtime.sendMessage({ type: 'get-state' })) as {
    ok: boolean;
    data: StatePayload;
  };
  return res.data;
}

function render() {
  if (!state) return;

  const view = describeStatus(state.status);
  statusDot.className = `status-dot${view.dot ? ` ${view.dot}` : ''}`;
  statusText.textContent = view.pill;
  nowRow.textContent = view.now;
  pauseBtn.textContent = state.paused ? 'Resume tracking' : 'Pause tracking';

  const nothingTracked =
    state.settings.mode === 'whitelist' && state.settings.trackedDomains.length === 0;
  emptyCta.hidden = !nothingTracked;

  todayTotal.textContent = fmtClock(state.todayTotal);

  const entries = Object.entries(state.today).sort((a, b) => b[1] - a[1]);
  topList.innerHTML = '';
  if (entries.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty-state';
    li.textContent = 'No time recorded yet today.';
    topList.appendChild(li);
  } else {
    const max = entries[0]![1];
    for (const [site, ms] of entries.slice(0, 8)) {
      const li = document.createElement('li');
      li.className = 'site-row';
      const head = document.createElement('div');
      head.className = 'site-name';
      const name = document.createElement('span');
      name.textContent = site;
      const time = document.createElement('span');
      time.className = 'site-time';
      time.textContent = fmtDuration(ms);
      head.append(name, time);
      const track = document.createElement('div');
      track.className = 'bar-track';
      const fill = document.createElement('div');
      fill.className = 'bar-fill';
      fill.style.width = `${Math.max(2, (ms / max) * 100)}%`;
      track.appendChild(fill);
      li.append(head, track);
      topList.appendChild(li);
    }
  }
}

pauseBtn.addEventListener('click', async () => {
  pauseBtn.disabled = true;
  const next = !state?.paused;
  await browser.runtime.sendMessage({ type: 'set-paused', paused: next });
  state = await load();
  pauseBtn.disabled = false;
  render();
});

$<HTMLButtonElement>('dashboardBtn').addEventListener('click', () => {
  void browser.runtime.sendMessage({ type: 'open-dashboard' });
});

$<HTMLButtonElement>('optionsBtn').addEventListener('click', () => {
  void browser.runtime.openOptionsPage();
});

$<HTMLButtonElement>('addSiteBtn').addEventListener('click', () => {
  void browser.runtime.openOptionsPage();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    void load().then((next) => {
      state = next;
      render();
    });
  }
});

document.addEventListener('DOMContentLoaded', async () => {
  state = await load();
  render();
});
