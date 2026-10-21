import '../../assets/base.css';
import {
  Chart,
  BarController,
  LineController,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Tooltip,
  Legend,
} from 'chart.js';
import { aggregateSites, fmtDuration, type Period } from '../../utils/time';
import { createSettingsForm, loadSettings, saveAndReinit } from '../../utils/settings-form';
import type { Settings } from '../../utils/storage';

Chart.register(
  BarController,
  LineController,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Tooltip,
  Legend,
);

Chart.defaults.color = '#9aa0b5';
Chart.defaults.borderColor = '#2e3342';

interface DataPayload {
  period: Period;
  startKey: string;
  endKey: string;
  days: Record<string, Record<string, number>>;
  totals: number;
}

const PALETTE = ['#4c6fff', '#7a5cff', '#2bd97c', '#ffb454', '#ff5c7a', '#3fd0e0', '#a06bff', '#e0d33f', '#60d48a', '#ff8f5c', '#5c8fe0', '#c46bff'];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const rangeLabel = $<HTMLParagraphElement>('rangeLabel');
const periodBar = $<HTMLDivElement>('periodBar');
const lineWrap = $<HTMLDivElement>('lineWrap');
const breakdown = $<HTMLDivElement>('breakdown');
const breakdownCount = $<HTMLSpanElement>('breakdownCount');
const breakdownActions = $<HTMLDivElement>('breakdownActions');
const toggleAllSitesBtn = $<HTMLButtonElement>('toggleAllSitesBtn');

/** How many sites the bar chart and the default breakdown list show. */
const TOP_SITES = 12;

let lineChart: Chart | null = null;
let barChart: Chart | null = null;
let showAllSites = false;

const dayKeyLabel = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return `${y!.toString().slice(2)}-${String(m!).padStart(2, '0')}-${String(d!).padStart(2, '0')}`;
};

async function load(period: Period): Promise<DataPayload> {
  const res = (await browser.runtime.sendMessage({ type: 'get-data', period })) as {
    ok: boolean;
    data: DataPayload;
  };
  return res.data;
}

function formatRange(p: DataPayload): string {
  const start = dayKeyLabel(p.startKey);
  const end = dayKeyLabel(p.endKey);
  return `${fmtDuration(p.totals)} recorded · ${start}${start === end ? '' : ` → ${end}`}`;
}

function renderCharts(p: DataPayload) {
  const dayKeys = Object.entries(p.days)
    .map(([k, v]) => [k, Object.values(v).reduce((a, b) => a + b, 0)] as const)
    .sort((a, b) => a[0].localeCompare(b[0]));

  const showLine = dayKeys.length > 1;
  lineWrap.style.display = showLine ? '' : 'none';
  if (showLine) {
    lineChart?.destroy();
    lineChart = new Chart($<HTMLCanvasElement>('lineChart'), {
      type: 'line',
      data: {
        labels: dayKeys.map(([k]) => dayKeyLabel(k)),
        datasets: [
          {
            data: dayKeys.map(([, v]) => Math.round(v / 60000)),
            borderColor: '#4c6fff',
            backgroundColor: 'rgba(76,111,255,0.18)',
            fill: true,
            tension: 0.3,
            pointRadius: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (i) => `${i.parsed.y} min` } } },
        scales: { y: { title: { display: true, text: 'minutes' } } },
      },
    });
  } else if (lineChart) {
    lineChart.destroy();
    lineChart = null;
  }

  const all = aggregateSites(p.days);
  const totalMs = all.reduce((a, [, ms]) => a + ms, 0);
  const top = all.slice(0, TOP_SITES);

  barChart?.destroy();
  barChart = new Chart($<HTMLCanvasElement>('barChart'), {
    type: 'bar',
    data: {
      labels: top.map(([site]) => site).reverse(),
      datasets: [
        {
          data: top.map(([, ms]) => Math.round(ms / 60000)).reverse(),
          backgroundColor: top.map((_, i) => PALETTE[i % PALETTE.length]!).reverse(),
          borderRadius: 6,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (i) => `${i.parsed.x} min` } } },
      scales: { x: { title: { display: true, text: 'minutes' } } },
    },
  });

  const shown = showAllSites ? all : top;
  breakdownCount.textContent =
    all.length > TOP_SITES ? `Showing ${shown.length} of ${all.length} sites` : `${all.length} sites`;
  breakdownActions.hidden = all.length <= TOP_SITES;
  toggleAllSitesBtn.textContent = showAllSites ? `Show top ${TOP_SITES} only` : 'Show all sites';

  breakdown.innerHTML = '';
  for (const [site, ms] of shown) {
    const row = document.createElement('div');
    row.className = 'badge-row';
    const icon = document.createElement('div');
    icon.className = 'badge-icon';
    icon.style.background = PALETTE[all.findIndex(([s]) => s === site) % PALETTE.length] ?? '#4c6fff';
    const name = document.createElement('span');
    name.className = 'badge-name';
    name.textContent = site;
    const value = document.createElement('span');
    value.className = 'badge-value';
    // Percentages are of everything recorded in the range, not just the
    // sites that happen to be listed.
    const pct = totalMs ? Math.round((ms / totalMs) * 100) : 0;
    value.textContent = `${fmtDuration(ms)} · ${pct}%`;
    row.append(icon, name, value);
    breakdown.appendChild(row);
  }
  if (all.length === 0) {
    breakdown.innerHTML = '<div class="empty-state">No data in this range yet. Open some tabs and browse.</div>';
  }
}

async function refresh(period: Period) {
  currentPeriod = period;
  for (const btn of periodBar.querySelectorAll('button')) {
    btn.classList.toggle('active', btn.dataset.period === period);
  }
  const p = await load(period);
  rangeLabel.textContent = formatRange(p);
  renderCharts(p);
}

periodBar.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-period]');
  if (!btn) return;
  void refresh(btn.dataset.period as Period);
});

toggleAllSitesBtn.addEventListener('click', () => {
  showAllSites = !showAllSites;
  void refresh(currentPeriod);
});

const settingsToggle = $<HTMLButtonElement>('settingsToggle');
const settingsSection = $<HTMLElement>('settingsSection');
const settingsMount = $<HTMLElement>('settingsMountDash');
let settingsForm: ReturnType<typeof createSettingsForm> | null = null;
let settings: Settings | null = null;
let currentPeriod: Period = 'week';

settingsToggle.addEventListener('click', async () => {
  const showing = settingsSection.hidden;
  settingsSection.hidden = !showing;
  settingsToggle.textContent = showing ? 'Hide settings' : 'Settings';
  settingsToggle.classList.toggle('active', showing);

  if (showing && !settingsForm) {
    settings = await loadSettings();
    settingsForm = createSettingsForm(
      settingsMount,
      settings,
      async (patch, current) => {
        settings = await saveAndReinit(patch, current);
      },
      { onDataChanged: () => void refresh(currentPeriod) },
    );
  }
});

document.addEventListener('DOMContentLoaded', () => void refresh('week'));

// Keep the numbers honest while the dashboard sits open, on the same 30-second
// cadence as the background heartbeat.
window.setInterval(() => {
  if (document.visibilityState === 'visible') {
    void refresh(currentPeriod);
  }
}, 30_000);
