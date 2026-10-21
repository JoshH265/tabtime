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
import { fmtDuration, type Period } from '../../utils/time';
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

let lineChart: Chart | null = null;
let barChart: Chart | null = null;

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

  const sites = new Map<string, number>();
  for (const sitesOfDay of Object.values(p.days)) {
    for (const [site, ms] of Object.entries(sitesOfDay)) {
      sites.set(site, (sites.get(site) ?? 0) + ms);
    }
  }
  const top = [...sites.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);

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

  breakdown.innerHTML = '';
  const total = top.reduce((a, [, ms]) => a + ms, 0);
  for (const [site, ms] of top) {
    const row = document.createElement('div');
    row.className = 'badge-row';
    const icon = document.createElement('div');
    icon.className = 'badge-icon';
    icon.style.background = PALETTE[top.findIndex(([s]) => s === site) % PALETTE.length] ?? '#4c6fff';
    const name = document.createElement('span');
    name.className = 'badge-name';
    name.textContent = site;
    const value = document.createElement('span');
    value.className = 'badge-value';
    const pct = total ? Math.round((ms / total) * 100) : 0;
    value.textContent = `${fmtDuration(ms)} · ${pct}%`;
    row.append(icon, name, value);
    breakdown.appendChild(row);
  }
  if (top.length === 0) {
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