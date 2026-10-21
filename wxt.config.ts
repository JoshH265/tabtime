import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Tabtime',
    description: 'Track active time spent per website, by day, week, and month.',
    permissions: ['storage', 'tabs', 'alarms', 'idle', 'notifications'],
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      96: 'icon/96.png',
      128: 'icon/128.png',
    },
  },
});