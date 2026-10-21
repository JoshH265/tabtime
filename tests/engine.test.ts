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
  activeTab: ActiveTabInfo = { id: 1, url: 'https://example.com/', audible: false };
  idle: IdleState = 'active';
  badge: string | null = null;
  badgeCounted: boolean | null = null;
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
      idleState: async () => this.idle,
      onBadgeChange: (site, counted) => {
        this.badge = site;
        this.badgeCounted = counted;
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
  it('does not double count when two transitions overlap', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.now += 60_000;
    // Focusing a window and activating a tab fire together for one user action.
    await Promise.all([engine.handleFocusChanged(1), engine.handleActivated(1, 1)]);
    expect(fake.days['2026-01-01']?.['example.com']).toBe(60_000);
  });
});

describe('TrackEngine tracking status', () => {
  it('reports the site it is counting', async () => {
    const { fake, engine } = make();
    await engine.init();
    expect(engine.trackingStatus).toEqual({ state: 'counting', site: 'example.com' });
    expect(fake.badge).toBe('example.com');
    expect(fake.badgeCounted).toBe(true);
  });

  it('reports a site that is on screen but not being counted', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'whitelist', trackedDomains: ['news.site'] };
    await engine.init();
    expect(engine.trackingStatus).toEqual({
      state: 'not-tracked',
      site: 'example.com',
      mode: 'whitelist',
    });
    // The badge still names the site, but greys out to say it is not counted.
    expect(fake.badge).toBe('example.com');
    expect(fake.badgeCounted).toBe(false);
  });

  it('reports an excluded site as not counted', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'exclude', excludedDomains: ['example.com'] };
    await engine.init();
    expect(engine.trackingStatus).toEqual({
      state: 'not-tracked',
      site: 'example.com',
      mode: 'exclude',
    });
    expect(fake.badgeCounted).toBe(false);
  });

  it('does not count time for a site that is not tracked', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'whitelist', trackedDomains: ['news.site'] };
    await engine.init();
    fake.now += 60_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com'] ?? 0).toBe(0);
  });

  it('reports a manual pause', async () => {
    const { fake, engine } = make();
    await engine.init();
    await engine.setPaused(true);
    expect(engine.trackingStatus).toEqual({ state: 'paused', reason: 'manual' });
    expect(fake.badge).toBeNull();
  });

  it('reports a locked screen as the reason for a pause', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.idle = 'locked';
    await engine.handleIdleState('locked');
    expect(engine.trackingStatus).toEqual({ state: 'paused', reason: 'locked' });
  });

  it('reports no input as the reason for a pause', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'all', pauseOnIdle: true };
    await engine.init();
    fake.idle = 'idle';
    await engine.handleIdleState('idle');
    expect(engine.trackingStatus).toEqual({ state: 'paused', reason: 'idle' });
  });

  it('reports when no window is focused', async () => {
    const { fake, engine } = make();
    await engine.init();
    await engine.handleFocusChanged(NO_WINDOW);
    expect(engine.trackingStatus).toEqual({ state: 'idle', reason: 'no-window' });
  });

  it('reports when the focused tab is not a site that can be tracked', async () => {
    const { fake, engine } = make();
    fake.activeTab = { id: 1, url: 'chrome://settings/', audible: false };
    await engine.init();
    expect(engine.trackingStatus).toEqual({ state: 'idle', reason: 'no-site' });
  });

  it('re-checks the tracked list when the focused tab navigates', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'whitelist', trackedDomains: ['news.site'] };
    await engine.init();
    expect(engine.trackingStatus.state).toBe('not-tracked');

    fake.activeTab = { id: 1, url: 'https://news.site/article', audible: false };
    await engine.handleTabUpdated(1, { url: 'https://news.site/article' });
    expect(engine.trackingStatus).toEqual({ state: 'counting', site: 'news.site' });
    expect(fake.badgeCounted).toBe(true);

    fake.activeTab = { id: 1, url: 'https://example.com/', audible: false };
    await engine.handleTabUpdated(1, { url: 'https://example.com/' });
    expect(engine.trackingStatus).toEqual({
      state: 'not-tracked',
      site: 'example.com',
      mode: 'whitelist',
    });
    expect(fake.badgeCounted).toBe(false);
  });

  it('starts counting again after the tracked list is extended', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'whitelist', trackedDomains: [] };
    await engine.init();
    expect(engine.trackingStatus.state).toBe('not-tracked');

    fake.settings = { ...DEFAULT_SETTINGS, mode: 'whitelist', trackedDomains: ['example.com'] };
    await engine.setSettings(fake.settings);
    expect(engine.trackingStatus).toEqual({ state: 'counting', site: 'example.com' });
  });

  it('does not retroactively credit time from before a site was tracked', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'whitelist', trackedDomains: [] };
    await engine.init();

    // Time passes on the site while it is not being recorded.
    fake.now += 30_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com'] ?? 0).toBe(0);

    // The site is added to the list, so the next interval is recorded.
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'whitelist', trackedDomains: ['example.com'] };
    await engine.setSettings(fake.settings);
    fake.now += 30_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com']).toBe(30_000);
  });

  it('keeps the interval already recorded when a site stops being tracked', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'whitelist', trackedDomains: ['example.com'] };
    await engine.init();
    fake.now += 30_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com']).toBe(30_000);

    // The site is removed, so the next interval is not recorded.
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'whitelist', trackedDomains: [] };
    await engine.setSettings(fake.settings);
    fake.now += 30_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com']).toBe(30_000);
  });
});

describe('TrackEngine idle and media', () => {
  it('keeps counting when the machine goes idle but the tab is playing audio', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'all', pauseOnIdle: true };
    fake.activeTab = { id: 1, url: 'https://example.com/', audible: true };
    await engine.init();
    fake.now += 60_000;
    fake.idle = 'idle';
    await engine.handleIdleState('idle');
    expect(engine.currentSite).toBe('example.com');
    fake.now += 60_000;
    await engine.evaluate();
    expect(fake.days['2026-01-01']?.['example.com']).toBe(120_000);
  });

  it('pauses when the machine goes idle and the tab is silent', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'all', pauseOnIdle: true };
    await engine.init();
    fake.now += 60_000;
    fake.idle = 'idle';
    await engine.handleIdleState('idle');
    expect(engine.currentSite).toBeNull();
    expect(fake.days['2026-01-01']?.['example.com']).toBe(60_000);
  });

  it('keeps counting while idle when pause-on-idle is off', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.now += 60_000;
    fake.idle = 'idle';
    await engine.handleIdleState('idle');
    expect(engine.currentSite).toBe('example.com');
  });

  it('pauses when locked even if the tab is playing audio', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'all', pauseOnIdle: true };
    fake.activeTab = { id: 1, url: 'https://example.com/', audible: true };
    await engine.init();
    fake.now += 60_000;
    fake.idle = 'locked';
    await engine.handleIdleState('locked');
    expect(engine.currentSite).toBeNull();
  });

  it('resumes when the active tab starts playing audio while idle', async () => {
    const { fake, engine } = make();
    fake.settings = { ...DEFAULT_SETTINGS, mode: 'all', pauseOnIdle: true };
    await engine.init();
    fake.now += 60_000;
    fake.idle = 'idle';
    await engine.handleIdleState('idle');
    expect(engine.currentSite).toBeNull();
    fake.activeTab = { id: 1, url: 'https://example.com/', audible: true };
    fake.now += 1_000;
    await engine.handleTabUpdated(1, { audible: true });
    expect(engine.currentSite).toBe('example.com');
  });

  it('does not resume when a window regains focus while the machine is locked', async () => {
    const { fake, engine } = make();
    await engine.init();
    fake.now += 60_000;
    fake.idle = 'locked';
    await engine.handleFocusChanged(1);
    expect(engine.currentSite).toBeNull();
  });
});