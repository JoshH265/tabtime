import { classifyTabUrl } from './domain';
import type { Settings, SessionState } from './storage';
import { accumulateInterval, type IntervalDelta } from './time';

export type IdleState = 'active' | 'idle' | 'locked';

export interface ActiveTabInfo {
  id: number;
  url?: string;
}

export interface EngineDeps {
  loadSession(): Promise<SessionState | null>;
  saveSession(s: SessionState | null): Promise<void>;
  loadSettings(): Promise<Settings>;
  loadPaused(): Promise<boolean>;
  savePaused(v: boolean): Promise<void>;
  addTimed(deltas: IntervalDelta): Promise<void>;
  clearTimed(): Promise<void>;
  activeTab(windowId: number): Promise<ActiveTabInfo | undefined>;
  lastFocusedWindowId(): Promise<number | null>;
  tabUrl(tabId: number): Promise<string | undefined>;
  idleState(): Promise<IdleState>;
  onBadgeChange(site: string | null): void;
  now(): number;
}

export const NO_WINDOW = -1;
export const LOCKED_IDLE_STATE: IdleState = 'locked';

export class TrackEngine {
  private settings: Settings | null = null;
  private paused = false;
  private state: SessionState | null = null;
  private focusedWindowId: number | null = null;
  private ready: Promise<void> | null = null;

  constructor(private readonly d: EngineDeps) {}

  ensureReady(): Promise<void> {
    if (!this.ready) {
      this.ready = this.init().catch((err) => {
        this.ready = null;
        throw err;
      });
    }
    return this.ready;
  }

  get currentSite(): string | null {
    return this.state?.site ?? null;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get session(): SessionState | null {
    return this.state;
  }

  private siteAllowed(site: string): boolean {
    if (!this.settings) return true;
    switch (this.settings.mode) {
      case 'whitelist':
        return this.settings.trackedDomains.includes(site);
      case 'exclude':
        return !this.settings.excludedDomains.includes(site);
      default:
        return true;
    }
  }

  private async flush(now: number): Promise<void> {
    const s = this.state;
    if (!s?.site || now <= s.startedAt) return;
    const deltas = accumulateInterval(s.startedAt, now, s.site);
    if (this.siteAllowed(s.site) && Object.keys(deltas).length > 0) {
      await this.d.addTimed(deltas);
    }
  }

  private async transition(nextSite: string | null, opts: { now?: number; windowId?: number | null; tabId?: number | null }): Promise<void> {
    const now = opts.now ?? this.d.now();
    await this.flush(now);

    const prev = this.state;
    const next: SessionState = {
      site: nextSite,
      startedAt: now,
      focusedWindowId: opts.windowId !== undefined ? opts.windowId : prev?.focusedWindowId ?? null,
      activeTabId: opts.tabId !== undefined ? opts.tabId : prev?.activeTabId ?? null,
    };
    this.state = next;

    if ((prev?.site ?? null) !== nextSite) {
      this.d.onBadgeChange(nextSite);
    }
    await this.d.saveSession(next);
  }

  async init(): Promise<void> {
    const [settings, paused, session] = await Promise.all([
      this.d.loadSettings(),
      this.d.loadPaused(),
      this.d.loadSession(),
    ]);
    this.settings = settings;
    this.paused = paused;
    this.state = session;
    const winId = await this.d.lastFocusedWindowId();
    this.focusedWindowId = winId === null || winId === NO_WINDOW ? null : winId;
    await this.evaluate();
  }

  async reloadSettings(): Promise<void> {
    this.settings = await this.d.loadSettings();
  }

  async evaluate(): Promise<void> {
    const now = this.d.now();
    if (this.paused || !this.settings) return this.transition(null, { now });

    const idle = await this.d.idleState();
    const wantPause =
      idle === LOCKED_IDLE_STATE || (this.settings.pauseOnIdle && idle === 'idle');
    if (wantPause) return this.transition(null, { now });

    const focused = this.focusedWindowId;
    if (focused === null) return this.transition(null, { now });

    const tab = await this.d.activeTab(focused);
    const site = classifyTabUrl(tab?.url);
    await this.transition(site, { now, windowId: focused, tabId: tab?.id ?? null });
  }

  async handleFocusChanged(windowId: number): Promise<void> {
    const now = this.d.now();
    if (windowId === NO_WINDOW) {
      this.focusedWindowId = null;
      return this.transition(null, { now, windowId });
    }
    this.focusedWindowId = windowId;
    const tab = await this.d.activeTab(windowId);
    const site = classifyTabUrl(tab?.url);
    await this.transition(site, { now, windowId, tabId: tab?.id ?? null });
  }

  async handleActivated(tabId: number, windowId: number): Promise<void> {
    if (this.focusedWindowId !== null && windowId !== this.focusedWindowId) return;
    if (this.focusedWindowId === null) this.focusedWindowId = windowId;
    const url = await this.d.tabUrl(tabId);
    const site = classifyTabUrl(url);
    await this.transition(site, { windowId, tabId });
  }

  async handleTabUpdated(tabId: number, changeInfo: { url?: string }): Promise<void> {
    if ('url' in changeInfo && tabId === this.state?.activeTabId) {
      const site = classifyTabUrl(changeInfo.url);
      await this.transition(site, { tabId });
    }
  }

  async handleIdleState(newState: IdleState): Promise<void> {
    const now = this.d.now();
    if (newState === LOCKED_IDLE_STATE) return this.transition(null, { now });
    if (newState === 'idle' && this.settings?.pauseOnIdle) return this.transition(null, { now });
    if (newState === 'active') return this.evaluate();
  }

  async setPaused(paused: boolean): Promise<void> {
    if (this.paused === paused) return;
    this.paused = paused;
    await this.d.savePaused(paused);
    if (paused) {
      await this.transition(null, {});
    } else {
      await this.evaluate();
    }
  }

  async setSettings(s: Settings): Promise<void> {
    this.settings = s;
    await this.evaluate();
  }

  async clearTimed(): Promise<void> {
    await this.d.clearTimed();
    await this.transition(null, {});
  }

  async mergePending(): Promise<IntervalDelta> {
    const s = this.state;
    const now = this.d.now();
    if (!s?.site || now <= s.startedAt) return {};
    const deltas = accumulateInterval(s.startedAt, now, s.site);
    if (this.siteAllowed(s.site)) return deltas;
    return {};
  }

  async flushNow(): Promise<void> {
    const now = this.d.now();
    await this.flush(now);
    const s = this.state;
    if (s?.site) {
      this.state = { ...s, startedAt: now };
      await this.d.saveSession(this.state);
    }
  }
}