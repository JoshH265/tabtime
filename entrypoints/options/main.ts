import '../../assets/base.css';
import { normalizeSite } from '../../utils/domain';
import * as store from '../../utils/storage';
import type { Settings } from '../../utils/storage';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const modeGroup = $<HTMLDivElement>('modeGroup');
const trackedWrap = $<HTMLDivElement>('trackedWrap');
const excludedWrap = $<HTMLDivElement>('excludedWrap');
const trackedInput = $<HTMLTextAreaElement>('trackedInput');
const excludedInput = $<HTMLTextAreaElement>('excludedInput');
const pauseOnIdle = $<HTMLInputElement>('pauseOnIdle');
const idleThreshold = $<HTMLInputElement>('idleThreshold');
const toast = $<HTMLDivElement>('toast');

let current: Settings = { ...store.DEFAULT_SETTINGS };
let toastTimer: number | undefined;

function showToast(message: string) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('show'), 2600);
}

function parseDomains(text: string): string[] {
  const seen = new Set<string>();
  for (const raw of text.split(/[\n,;]+/)) {
    const normalized = normalizeSite(raw.trim());
    if (normalized && !seen.has(normalized)) seen.add(normalized);
  }
  return [...seen];
}

function setModeUI() {
  const mode = current.mode;
  trackedWrap.hidden = mode !== 'whitelist';
  excludedWrap.hidden = mode !== 'exclude';
  for (const input of modeGroup.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
    input.checked = input.value === mode;
  }
  trackedInput.value = current.trackedDomains.join('\n');
  excludedInput.value = current.excludedDomains.join('\n');
  pauseOnIdle.checked = current.pauseOnIdle;
  idleThreshold.value = String(current.idleThresholdSec);
}

async function save(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  await store.saveSettings(current);
  await browser.runtime.sendMessage({ type: 'reinit' }).catch(() => undefined);
  showToast('Saved');
}

modeGroup.addEventListener('change', (e) => {
  const value = (e.target as HTMLInputElement).value as Settings['mode'];
  setModeUI();
  void save({ mode: value });
});

trackedInput.addEventListener('change', () => {
  void save({ trackedDomains: parseDomains(trackedInput.value) });
});

excludedInput.addEventListener('change', () => {
  void save({ excludedDomains: parseDomains(excludedInput.value) });
});

pauseOnIdle.addEventListener('change', () => {
  void save({ pauseOnIdle: pauseOnIdle.checked });
});

idleThreshold.addEventListener('change', () => {
  const v = Math.max(15, Number(idleThreshold.value) || 60);
  idleThreshold.value = String(v);
  void save({ idleThresholdSec: v });
});

$<HTMLButtonElement>('exportBtn').addEventListener('click', async () => {
  const payload = await store.exportAll();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tabtime-export-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Exported');
});

$<HTMLButtonElement>('importBtn').addEventListener('click', () => {
  $<HTMLInputElement>('importFile').click();
});

$<HTMLInputElement>('importFile').addEventListener('change', async () => {
  const file = $<HTMLInputElement>('importFile').files?.[0];
  if (!file) return;
  try {
    const payload = JSON.parse(await file.text()) as store.ExportPayload;
    await store.importPayload(payload);
    current = await store.getSettings();
    setModeUI();
    await browser.runtime.sendMessage({ type: 'reinit' }).catch(() => undefined);
    showToast('Imported');
  } catch (err) {
    showToast(`Import failed: ${err instanceof Error ? err.message : 'bad file'}`);
  }
});

$<HTMLButtonElement>('clearBtn').addEventListener('click', async () => {
  if (!window.confirm('Delete all recorded tracking data? This cannot be undone.')) return;
  await browser.runtime.sendMessage({ type: 'clear-data' });
  showToast('All tracking data deleted');
});

$<HTMLButtonElement>('backBtn').addEventListener('click', () => {
  void browser.runtime.openOptionsPage().catch(() => window.close());
});

document.addEventListener('DOMContentLoaded', async () => {
  current = { ...store.DEFAULT_SETTINGS, ...(await store.getSettings()) };
  setModeUI();
});