# Tabtime

A Chrome (MV3) extension that tracks how much **active time** you spend on each website, by day, week, and month.

Only the active, focused tab is timed — background tabs are ignored, and the clock pauses when the machine locks or no Chrome window has focus. Time is stored locally in your browser. No accounts, no servers, no data leaves the machine.

## Features

- Per-site time tracking by day, week, and month
- Toolbar popup: today's total, top sites with bars, live "tracking now" indicator, pause/resume
- The popup always says **why** it is or is not counting, and the toolbar badge greys out for a site that is on screen but excluded from tracking
- Full dashboard tab with day/week/month charts (Chart.js), refreshing every 30 seconds while it is open
- Options for tracking mode, idle behaviour, export/import, and clearing data
- Reminders that warn you when a budget is set on a site that is not being recorded
- Heartbeats every 30s so a suspended service worker loses at most one interval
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

To drop the dev build and keep only the finished one: open `chrome://extensions`, remove **Tabtime (dev)**, then **Load unpacked** → `.output/chrome-mv3`. Chrome keeps a separate set of tracking data per extension ID, so the finished extension starts with an empty history — export your data from the old one first if you want to keep it.

## Sharing with someone else

```bash
npm run zip     # → .output/tabtime-0.2.0-chrome.zip
```

Send them the zip. They unzip it, open `chrome://extensions`, turn on **Developer mode**, and press **Load unpacked** picking the folder they unzipped to. Two things worth knowing:

- Chrome shows a warning that the extension is "not from the Chrome Web Store", and it will keep showing that on every start. That is normal for a manually installed extension.
- Manually installed extensions do not update themselves. When you ship a new version they need to unzip the new zip and point Chrome at the new folder.

## What the popup is telling you

The status line in the popup is the extension's honest answer to "am I counting right now?":

| Status              | What it means                                                            |
| ------------------- | ------------------------------------------------------------------------ |
| **Tracking**        | The named site is on screen and its time is being recorded.              |
| **Not counting**    | The site is on screen but excluded by your tracking mode, so no time is recorded for it. |
| **Paused**          | You paused it, the screen is locked, or there has been no input — the reason is spelled out. |
| **Idle**            | No Chrome window is focused, or the focused tab is not a site that can be tracked. |

The toolbar badge follows the same rule: blue when the site is being counted, grey when it is not.

## Idle and media behaviour

The clock only moves while the focused tab is on screen and the machine is not locked.

**Pause after a period of no input** (off by default) stops the clock once you have not touched the keyboard or mouse for the *Idle threshold* (15–14400 seconds; Chrome clamps this range). The threshold applies to the machine as a whole, so it fires whether or not a video is playing.

To stop that from penalising video, Tabtime checks whether the focused tab is currently producing sound. While a tab is audible, an idle machine does **not** pause the clock, so watching a video with the sound on keeps counting. Pausing resumes automatically as soon as you move the mouse, and the tab's audible state is watched live, so starting or stopping audio takes effect immediately.

Two caveats:

- Chrome's `audible` flag means "this tab is making noise". **Video with the sound off, or a muted track, still counts as idle** and will pause. There is no extension API that detects "a video element is playing" without injecting a content script on every site, which this extension deliberately avoids.
- A locked or screensaver-locked screen always pauses, even if audio is playing.

## Configuration

The extension ships with **whitelist** mode, so nothing is tracked until you add sites. The popup says so and links straight to the options page when the list is empty. To track everything by default instead, change `DEFAULT_MODE` in `utils/storage.ts` from `'whitelist'` to `'all'`, then rebuild. Site lists are managed in the options page, which is also available inline on the dashboard.

Reminders only fire for sites whose time is actually being recorded. If you set a budget on a site that your current mode excludes, the options page says so rather than letting it sit there silently.

## Scripts

| Command              | Purpose                                   |
| -------------------- | ----------------------------------------- |
| `npm run dev`        | Dev server with hot reload                |
| `npm run build`      | Production build → `.output/chrome-mv3`   |
| `npm run zip`        | Production build + shareable zip          |
| `npm run compile`    | Type check (`tsc --noEmit`)               |
| `npm test`           | Run unit tests (Vitest)                   |
| `npm run icons`      | Regenerate icons (`public/icon/`)         |

## Licence

MIT — see [LICENSE](LICENSE).
