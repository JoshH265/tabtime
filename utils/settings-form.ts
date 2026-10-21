import { normalizeSite } from './domain';
import * as store from './storage';
import type { ReminderRule, Settings } from './storage';
import { formatMs, reminderWarning } from './reminders';
import { daysToCsv } from './csv';

export interface SettingsFormOptions {
  /** Show the export / import / delete data section. Default true. */
  showDataSection?: boolean;
  /** Called after data is imported or deleted so the host page can reload. */
  onDataChanged?: () => void;
}

export interface SettingsForm {
  element: HTMLElement;
  getSettings: () => Settings;
  setSettings: (s: Settings) => void;
  refresh: () => void;
}

const $ = <T extends HTMLElement>(root: HTMLElement, id: string) => root.querySelector(`#${id}`) as T;

export function createSettingsForm(
  container: HTMLElement,
  initial: Settings,
  onChange: (patch: Partial<Settings>, settings: Settings) => void,
  options: SettingsFormOptions = {},
): SettingsForm {
  container.innerHTML = '';

  let current: Settings = JSON.parse(JSON.stringify(initial));
  if (!Array.isArray(current.reminders)) current.reminders = [];

  const toast = document.createElement('div');
  toast.className = 'toast';
  document.body.appendChild(toast);
  let toastTimer: number | undefined;
  function showToast(message: string) {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 2600);
  }

  const wrapper = document.createElement('div');
  wrapper.style.display = 'flex';
  wrapper.style.flexDirection = 'column';
  wrapper.style.gap = '18px';

  // Tracking mode
  const modeBlock = document.createElement('section');
  modeBlock.className = 'block card';
  modeBlock.innerHTML = `
    <h2>Tracking mode</h2>
    <div class="radio-group" id="modeGroup">
      <label><input type="radio" name="mode" value="all" /> Track every site</label>
      <label><input type="radio" name="mode" value="whitelist" /> Only track sites I list</label>
      <label><input type="radio" name="mode" value="exclude" /> Track everything except sites I list</label>
    </div>
    <div id="trackedWrap" class="field" hidden>
      <label>
        Sites to track (one domain per line)
        <textarea id="trackedInput" rows="6" spellcheck="false" placeholder="youtube.com"></textarea>
      </label>
    </div>
    <div id="excludedWrap" class="field" hidden>
      <label>
        Sites to exclude (one domain per line)
        <textarea id="excludedInput" rows="6" spellcheck="false" placeholder="reddit.com"></textarea>
      </label>
    </div>
  `;
  wrapper.appendChild(modeBlock);

  // Counting behaviour
  const countBlock = document.createElement('section');
  countBlock.className = 'block card';
  countBlock.innerHTML = `
    <h2>Counting behaviour</h2>
    <div class="field">
      <label>
        Pause when the computer locks or the screensaver is on
        <span class="muted" style="font-weight: 400">A locked screen never counts, no matter what is playing.</span>
      </label>
    </div>
    <label><input type="checkbox" id="pauseOnIdle" /> Pause after a period of no input</label>
    <div class="field" style="margin-top: 6px; max-width: 420px">
      <span class="muted" style="font-weight: 400">A tab that is playing audio keeps counting even if you never touch the mouse, so watching a video does not pause the clock. Video with the sound off still pauses.</span>
    </div>
    <div class="field" style="margin-top: 10px; max-width: 180px">
      <label>
        Idle threshold (seconds)
        <input type="number" id="idleThreshold" min="15" max="14400" step="15" />
      </label>
    </div>
  `;
  wrapper.appendChild(countBlock);

  // Reminders
  const remBlock = document.createElement('section');
  remBlock.className = 'block card';
  remBlock.innerHTML = `
    <h2>Reminders</h2>
    <p class="muted" style="margin: 0 0 12px">Get a notification once a day when a site passes its time budget.</p>
    <label style="margin-bottom: 12px"><input type="checkbox" id="notificationsEnabled" /> Show reminders</label>
    <div id="reminderList" style="display: flex; flex-direction: column; gap: 10px"></div>
    <div class="actions" style="margin-top: 12px">
      <button type="button" id="addReminderBtn">Add reminder</button>
      <button type="button" id="saveRemindersBtn" class="primary">Save reminders</button>
    </div>
  `;
  wrapper.appendChild(remBlock);

  if (options.showDataSection !== false) {
    const dataBlock = document.createElement('section');
    dataBlock.className = 'block card';
    dataBlock.innerHTML = `
      <h2>Your data</h2>
      <div class="actions">
        <button type="button" id="exportBtn" class="primary">Export to file</button>
        <button type="button" id="exportCsvBtn">Export CSV</button>
        <button type="button" id="importBtn">Import from file</button>
        <button type="button" id="clearBtn" class="confirm">Delete all tracking data</button>
        <input type="file" id="importFile" accept="application/json,text/json" hidden />
      </div>
      <p class="muted" style="margin: 12px 0 0">Data stays in your browser. No servers involved.</p>
    `;
    wrapper.appendChild(dataBlock);
  }

  container.appendChild(wrapper);

  const modeGroupEl = $<HTMLDivElement>(container, 'modeGroup');
  const trackedWrapEl = $<HTMLDivElement>(container, 'trackedWrap');
  const excludedWrapEl = $<HTMLDivElement>(container, 'excludedWrap');
  const trackedInputEl = $<HTMLTextAreaElement>(container, 'trackedInput');
  const excludedInputEl = $<HTMLTextAreaElement>(container, 'excludedInput');
  const pauseOnIdleEl = $<HTMLInputElement>(container, 'pauseOnIdle');
  const idleThresholdEl = $<HTMLInputElement>(container, 'idleThreshold');
  const notificationsEnabledEl = $<HTMLInputElement>(container, 'notificationsEnabled');
  const reminderListEl = $<HTMLDivElement>(container, 'reminderList');
  const reminderWarnEls: HTMLSpanElement[] = [];

  function parseDomains(text: string): string[] {
    const seen = new Set<string>();
    for (const raw of text.split(/[\n,;]+/)) {
      const normalized = normalizeSite(raw.trim());
      if (normalized && !seen.has(normalized)) seen.add(normalized);
    }
    return [...seen];
  }

  function syncUI() {
    const mode = current.mode;
    trackedWrapEl.hidden = mode !== 'whitelist';
    excludedWrapEl.hidden = mode !== 'exclude';
    for (const input of modeGroupEl.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
      input.checked = input.value === mode;
    }
    trackedInputEl.value = current.trackedDomains.join('\n');
    excludedInputEl.value = current.excludedDomains.join('\n');
    pauseOnIdleEl.checked = current.pauseOnIdle;
    idleThresholdEl.value = String(current.idleThresholdSec);
    notificationsEnabledEl.checked = current.notificationsEnabled;
    updateReminderWarnings();
  }

  function renderReminders() {
    reminderListEl.innerHTML = '';
    reminderWarnEls.length = 0;
    current.reminders.forEach((rule, idx) => {
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.gap = '8px';
      row.style.alignItems = 'center';
      row.style.flexWrap = 'wrap';

      const siteInput = document.createElement('input');
      siteInput.type = 'text';
      siteInput.placeholder = 'site.com';
      siteInput.value = rule.site;
      siteInput.style.flex = '1';
      siteInput.style.minWidth = '120px';
      siteInput.addEventListener('change', () => {
        current.reminders[idx]!.site = normalizeSite(siteInput.value);
        updateReminderWarnings();
      });

      const budgetInput = document.createElement('input');
      budgetInput.type = 'number';
      budgetInput.min = '1';
      budgetInput.step = '1';
      budgetInput.value = String(Math.round(rule.budgetMs / 60000));
      budgetInput.style.width = '70px';
      budgetInput.title = 'minutes';
      budgetInput.addEventListener('change', () => {
        const mins = Math.max(1, Number(budgetInput.value) || 1);
        budgetInput.value = String(mins);
        current.reminders[idx]!.budgetMs = mins * 60000;
      });

      const minsLabel = document.createElement('span');
      minsLabel.className = 'muted';
      minsLabel.textContent = 'min';
      minsLabel.style.minWidth = '28px';

      const preview = document.createElement('span');
      preview.className = 'muted';
      preview.style.fontSize = '12px';
      preview.textContent = formatMs(rule.budgetMs);
      budgetInput.addEventListener('input', () => {
        const mins = Number(budgetInput.value) || 0;
        preview.textContent = formatMs(mins * 60000);
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        current.reminders.splice(idx, 1);
        renderReminders();
      });

      const warning = document.createElement('span');
      warning.className = 'reminder-warning';
      warning.hidden = true;
      reminderWarnEls.push(warning);

      row.append(siteInput, budgetInput, minsLabel, preview, removeBtn, warning);
      reminderListEl.appendChild(row);
    });
    updateReminderWarnings();
  }

  /**
   * Warns about rules that can never fire — a budget on a site whose time is
   * not being recorded would sit there silently forever otherwise. Updates
   * the existing rows in place so in-progress edits are not thrown away.
   */
  function updateReminderWarnings() {
    current.reminders.forEach((rule, idx) => {
      const el = reminderWarnEls[idx];
      if (!el) return;
      const message = reminderWarning(rule, current.mode, current.trackedDomains, current.excludedDomains);
      el.textContent = message ?? '';
      el.hidden = !message;
    });
  }

  modeGroupEl.addEventListener('change', (e) => {
    const target = e.target as HTMLInputElement;
    if (!target.name) return;
    const value = target.value as Settings['mode'];
    current.mode = value;
    syncUI();
    onChange({ mode: value }, current);
  });

  trackedInputEl.addEventListener('change', () => {
    const v = parseDomains(trackedInputEl.value);
    current.trackedDomains = v;
    onChange({ trackedDomains: v }, current);
    updateReminderWarnings();
  });

  excludedInputEl.addEventListener('change', () => {
    const v = parseDomains(excludedInputEl.value);
    current.excludedDomains = v;
    onChange({ excludedDomains: v }, current);
    updateReminderWarnings();
  });

  pauseOnIdleEl.addEventListener('change', () => {
    current.pauseOnIdle = pauseOnIdleEl.checked;
    onChange({ pauseOnIdle: pauseOnIdleEl.checked }, current);
  });

  idleThresholdEl.addEventListener('change', () => {
    const v = Math.min(14400, Math.max(15, Number(idleThresholdEl.value) || 60));
    idleThresholdEl.value = String(v);
    current.idleThresholdSec = v;
    onChange({ idleThresholdSec: v }, current);
  });

  notificationsEnabledEl.addEventListener('change', () => {
    current.notificationsEnabled = notificationsEnabledEl.checked;
    onChange({ notificationsEnabled: notificationsEnabledEl.checked }, current);
  });

  $<HTMLButtonElement>(container, 'addReminderBtn').addEventListener('click', () => {
    current.reminders.push({ site: '', budgetMs: 30 * 60000 });
    renderReminders();
  });

  $<HTMLButtonElement>(container, 'saveRemindersBtn').addEventListener('click', () => {
    const cleaned: ReminderRule[] = [];
    const seen = new Set<string>();
    for (const r of current.reminders) {
      const site = normalizeSite(r.site);
      if (!site || seen.has(site)) continue;
      seen.add(site);
      cleaned.push({ site, budgetMs: Math.max(60000, r.budgetMs) });
    }
    current.reminders = cleaned;
    onChange({ reminders: cleaned }, current);
    renderReminders();
  });

  if (options.showDataSection !== false) {
    $<HTMLButtonElement>(container, 'exportBtn').addEventListener('click', async () => {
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

    $<HTMLButtonElement>(container, 'exportCsvBtn').addEventListener('click', async () => {
      const days = await store.readAllDays();
      const csv = daysToCsv(days);
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tabtime-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('CSV exported');
    });

    $<HTMLButtonElement>(container, 'importBtn').addEventListener('click', () => {
      $<HTMLInputElement>(container, 'importFile').click();
    });

    $<HTMLInputElement>(container, 'importFile').addEventListener('change', async () => {
      const file = $<HTMLInputElement>(container, 'importFile').files?.[0];
      if (!file) return;
      try {
        const payload = JSON.parse(await file.text()) as store.ExportPayload;
        await store.importPayload(payload);
        const next = await loadSettings();
        current = next;
        syncUI();
        renderReminders();
        await browser.runtime.sendMessage({ type: 'reinit' }).catch(() => undefined);
        showToast('Imported');
        options.onDataChanged?.();
      } catch (err) {
        showToast(`Import failed: ${err instanceof Error ? err.message : 'bad file'}`);
      }
    });

    $<HTMLButtonElement>(container, 'clearBtn').addEventListener('click', async () => {
      if (!window.confirm('Delete all recorded tracking data? This cannot be undone.')) return;
      await browser.runtime.sendMessage({ type: 'clear-data' });
      showToast('All tracking data deleted');
      options.onDataChanged?.();
    });
  }

  syncUI();
  renderReminders();

  return {
    element: wrapper,
    getSettings: () => JSON.parse(JSON.stringify(current)) as Settings,
    setSettings: (s: Settings) => {
      current = JSON.parse(JSON.stringify(s));
      if (!Array.isArray(current.reminders)) current.reminders = [];
      syncUI();
      renderReminders();
    },
    refresh: () => {
      syncUI();
      renderReminders();
    },
  };
}

export async function loadSettings(): Promise<Settings> {
  const current = await store.getSettings();
  if (!Array.isArray(current.reminders)) current.reminders = [];
  return current;
}

export async function saveAndReinit(patch: Partial<Settings>, current: Settings): Promise<Settings> {
  const updated = { ...current, ...patch };
  await store.saveSettings(updated);
  await browser.runtime.sendMessage({ type: 'reinit' }).catch(() => undefined);
  return updated;
}
