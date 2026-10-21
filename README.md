# Tabtime

A Chrome (MV3) extension that tracks how much **active time** you spend on each website, by day, week, and month.

Only the active, focused tab is timed — background tabs are ignored, and the clock pauses when the machine locks or no Chrome window has focus. Time is stored locally in your browser. No accounts, no servers, no data leaves the machine.

## Features

- Per-site time tracking by day, week, and month
- Toolbar popup: today's total, top sites with bars, live "tracking now" indicator, pause/resume
- Full dashboard tab with day/week/month charts (Chart.js)
- Options for tracking mode, idle behaviour, export/import, and clearing data
- Badge on the toolbar shows the current site; heartbeats every 30s so a suspended service worker loses at most one interval
- Correct handling of midnight boundaries and tab/window focus changes
- Media-aware idle: a tab that is playing audio keeps counting even if you never touch the mouse

## Stack

- [WXT](https://wxt.dev) + TypeScript (Manifest V3)
- [Chart.js](https://www.chart.js.org) for the dashboard
- [Vitest](https://vitest.dev) for the `utils/` and engine unit tests
- No content scripts and **no host permissions** — only tab metadata is read

## Develop

```bash
npm install
npm run dev        # builds and serves; keep running for hot reload
```

Then in Chrome:

1. Open `chrome://extensions`
2. Enable **Developer mode** (top-right)
3. **Load unpacked** → select `.output/chrome-mv3-dev`
4. Pin Tabtime from the puzzle-piece menu to see the popup

WXT uses a throwaway profile, so it won't touch your daily browsing profile; loading the dev build manually is supported and keeps the extension in your normal Chrome.

## Production / permanent use

```bash
npm run build
```

Then **Load unpacked** → select `.output/chrome-mv3`. This build is fully self-contained — no dev server needed, and Chrome keeps it loaded across restarts. Only load one build at a time to avoid double-counting.

## Idle and media behaviour

The clock only moves while the focused tab is on screen and the machine is not locked.

**Pause after a period of no input** (off by default) stops the clock once you have not touched the keyboard or mouse for the *Idle threshold* (15–14400 seconds; Chrome clamps this range). The threshold applies to the machine as a whole, so it fires whether or not a video is playing.

To stop that from penalising video, Tabtime checks whether the focused tab is currently producing sound. While a tab is audible, an idle machine does **not** pause the clock, so watching a video with the sound on keeps counting. Pausing resumes automatically as soon as you move the mouse, and the tab's audible state is watched live, so starting or stopping audio takes effect immediately.

Two caveats:

- Chrome's `audible` flag means "this tab is making noise". **Video with the sound off, or a muted track, still counts as idle** and will pause. There is no extension API that detects "a video element is playing" without injecting a content script on every site, which this extension deliberately avoids.
- A locked or screensaver-locked screen always pauses, even if audio is playing.

## Configuration

The extension ships with **whitelist** mode, so nothing is tracked until you add sites. To track everything by default instead, change `DEFAULT_MODE` in `utils/storage.ts` from `'whitelist'` to `'all'`, then rebuild. Site lists are managed in the options page, which is also available inline on the dashboard.

## Scripts

| Command              | Purpose                                   |
| -------------------- | ----------------------------------------- |
| `npm run dev`        | Dev server with hot reload                |
| `npm run build`      | Production build → `.output/chrome-mv3`   |
| `npm run zip`        | Production build + Web Store zip          |
| `npm run compile`    | Type check (`tsc --noEmit`)               |
| `npm test`           | Run unit tests (Vitest)                   |
| `npm run icons`      | Regenerate icons (`public/icon/`)         |

## Licence

Not yet chosen.