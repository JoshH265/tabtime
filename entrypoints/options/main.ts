import '../../assets/base.css';
import { createSettingsForm, loadSettings, saveAndReinit } from '../../utils/settings-form';
import type { Settings } from '../../utils/storage';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const settingsMount = $<HTMLDivElement>('settingsMount');
let current: Settings;

async function onChange(patch: Partial<Settings>, settings: Settings) {
  current = await saveAndReinit(patch, settings);
}

$<HTMLButtonElement>('backBtn').addEventListener('click', () => {
  void browser.runtime.openOptionsPage().catch(() => window.close());
});

document.addEventListener('DOMContentLoaded', async () => {
  current = await loadSettings();
  createSettingsForm(settingsMount, current, onChange);
});
