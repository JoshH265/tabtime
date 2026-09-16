import { describe, expect, it } from 'vitest';
import { NO_WINDOW, TrackEngine, type ActiveTabInfo, type EngineDeps, type IdleState } from '../utils/engine';
import { DEFAULT_SETTINGS, type SessionState, type Settings } from '../utils/storage';
import { dayKey, type IntervalDelta } from '../utils/time';

class Fake {
  days: Record<string, Record<string, number>> = {};
  session: SessionState | null = null;
  settings: Settings = { ...DEFAULT_SETTINGS, mode: 'all' };
  paused = false;
  now = new Date(2026, 0, 1, 10, 0, 0).getTime();
  focusedWindow = 1;
  activeTab: ActiveTabInfo = { id: 1, url: 'https://example.com/' };
  idle: IdleState = 'active';
  badge: string | null = null;
  activeTabCalls = 0;

  deps(): EngineDeps {
    return {
      loadSession: async () => this.session,
      saveSession: async (s) => {
        this.session = s;
      },
      loadSettings: async () => ({ ...this.settings }),
      loadPaused: async () => this.paused,
      savePaused: async (v) => {
        this.paused = v;
      },
      addTimed: async (deltas: IntervalDelta) => {
        for (const [day, sites] of Object.entries(deltas)) {
          const bucket = (this.days[day] ??= {});
          for (const [site, ms] of Object.entries(sites)) {
            bucket[site] = (bucket[site] ?? 0) + ms;
          }
        }
      },
      clearTimed: async () => {
        this.days = {};
      },
      activeTab: async () => {
        this.activeTabCalls++;
        return this.activeTab;
      },
      lastFocusedWindowId: async () => this.focusedWindow,
      tabUrl: async (tabId) => (tabId === this.activeTab.id ? this.activeTab.url : undefined),
      idleState: async () => this.idle,
      onBadgeChange: (site) => {
        this.badge = site;
      },
      now: () => this.now,
    };
  }

  get todayPart() {
    return this.days[dayKey(new Date(this.now))];
  }
}

function make() {
  const fake = new Fake();
  const engine = new TrackEngine(fake.deps());
  return { fake, engine };
}

describe('TrackEngine', () => {
  it('starts tracking the focused tab on init', async () => {
    const { fake, engine } = make();
    await engine.init();
    expect(engine.currentSite).toBe('example.com');
    expect(fake.badge).toBe('example.com');
  });

  it('accumulates time across heartbeats toward the current site', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.now += 60_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com']).toBe(60_000);
    expect(fake.session?.startedAt).toBe(fake.now);
  });

  it('switches sites on tab activation and splits time correctly', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.now += 5 * 60_000;
    fake.activeTab = { id: 2, url: 'https://news.site/article' };
    await engine.handleActivated(2, 1);
    fake.now += 3 * 60_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com']).toBe(5 * 60_000);
    expect(fake.days['2026-01-01']?.['news.site']).toBe(3 * 60_000);
  });

  it('pauses when the window loses focus and does not resurrect on evaluate', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.now += 60_000;
    await engine.handleFocusChanged(NO_WINDOW);
    expect(engine.currentSite).toBeNull();
    fake.now += 60_000;
    await engine.evaluate();
    expect(engine.currentSite).toBeNull();
    expect(fake.days['2026-01-01']?.['example.com'] ?? 0).toBe(60_000);
  });

  it('resumes when a window regains focus', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.now += 60_000;
    await engine.handleFocusChanged(NO_WINDOW);
    fake.now += 60_000;
    await engine.handleFocusChanged(1);
    expect(engine.currentSite).toBe('example.com');
    fake.now += 30_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com']).toBe(90_000);
  });

  it('pauses when the machine locks', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.now += 120_000;
    fake.idle = 'locked';
    await engine.handleIdleState('locked');
    expect(engine.currentSite).toBeNull();
    expect(fake.days['2026-01-01']?.['example.com']).toBe(120_000);
    fake.now += 300_000;
    await engine.evaluate();
    expect(engine.currentSite).toBeNull();
  });

  it('resumes after idle unlocks', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.idle = 'locked';
    await engine.handleIdleState('locked');
    fake.now += 60_000;
    fake.idle = 'active';
    await engine.handleIdleState('active');
    expect(engine.currentSite).toBe('example.com');
  });

  it('applies whitelist mode filtering', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'whitelist', trackedDomains: ['news.site'] };
    await engine.init();
    fake.now += 60_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com'] ?? 0).toBe(0);
    fake.activeTab = { id: 2, url: 'https://news.site/' };
    await engine.handleActivated(2, 1);
    fake.now += 60_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['news.site']).toBe(60_000);
  });

  it('applies exclude mode filtering', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'exclude', excludedDomains: ['example.com'] };
    await engine.init();
    fake.now += 60_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com'] ?? 0).toBe(0);
  });

  it('ignores tab activation in a non-focused window', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.now += 10_000;
    fake.activeTab = { id: 3, url: 'https://reddit.com/' };
    await engine.handleActivated(3, 2);
    expect(engine.currentSite).toBe('example.com');
  });

  it('ensureReady initializes exactly once', async () => {
    const { fake, engine } = make();
    await engine.ensureReady();
    expect(engine.currentSite).toBe('example.com');
    const callsAfterFirst = fake.activeTabCalls;
    expect(callsAfterFirst).toBeGreaterThan(0);
    await engine.ensureReady();
    expect(fake.activeTabCalls).toBe(callsAfterFirst);
  });

  it('global pause stops tracking until resumed', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.now += 60_000;
    await engine.setPaused(true);
    expect(engine.currentSite).toBeNull();
    fake.now += 120_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com']).toBe(60_000);
    await engine.setPaused(false);
    expect(engine.currentSite).toBe('example.com');
  });
});