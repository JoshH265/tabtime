import { classifyTabUrl } from './domain';
import type { Settings, SessionState, TrackMode } from './storage';
import { accumulateInterval, type IntervalDelta } from './time';

export type IdleState = 'active' | 'idle' | 'locked';

/**
 * Why the clock is or is not running. The site is only present when there is
 * a focused tab worth naming — `not-tracked` means a site is on screen but
 * deliberately not being counted.
 */
export type TrackingStatus =
  | { state: 'counting'; site: string }
  | { state: 'not-tracked'; site: string; mode: TrackMode }
  | { state: 'paused'; reason: 'manual' | 'locked' | 'idle' }
  | { state: 'idle'; reason: 'no-window' | 'no-site' };

export interface ActiveTabInfo {
  id: number;
  url?: string;
  /** True when the tab is currently producing sound. */
  audible?: boolean;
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
  idleState(): Promise<IdleState>;
  /** `counted` is false when the site is on screen but excluded from tracking. */
  onBadgeChange(site: string | null, counted: boolean): void;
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
  private queue: Promise<unknown> = Promise.resolve();
  private status: TrackingStatus = { state: 'idle', reason: 'no-window' };
  private badgeKey = '';

  constructor(private readonly d: EngineDeps) {}

  /**
   * Serialises state transitions. Browsers fire `windows.onFocusChanged` and
   * `tabs.onActivated` for the same user action, and a transition reads
   * `state.startedAt` before awaiting the storage write — without a queue two
   * overlapping transitions would both flush the same interval.
   */
  private run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task, task);
    this.queue = result.catch(() => undefined);
    return result;
  }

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

  get trackingStatus(): TrackingStatus {
    return this.status;
  }

  private siteAllowed(site: string | null): boolean {
    if (!site) return false;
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

  /**
   * Whether the session that started at `startedAt` was being recorded. The
   * decision is fixed when the interval begins, so adding a site to the
   * tracked list does not retroactively credit the time before it was added.
   */
  private sessionCounted(s: SessionState): boolean {
    return s.counted ?? this.siteAllowed(s.site);
  }

  private async flush(now: number): Promise<void> {
    const s = this.state;
    if (!s?.site || now <= s.startedAt) return;
    const deltas = accumulateInterval(s.startedAt, now, s.site);
    if (this.sessionCounted(s) && Object.keys(deltas).length > 0) {
      await this.d.addTimed(deltas);
    }
  }

  private async transition(
    nextSite: string | null,
    opts: { now?: number; windowId?: number | null; tabId?: number | null; counted?: boolean },
  ): Promise<void> {
    const now = opts.now ?? this.d.now();
    await this.flush(now);

    const prev = this.state;
    const next: SessionState = {
      site: nextSite,
      startedAt: now,
      focusedWindowId: opts.windowId !== undefined ? opts.windowId : prev?.focusedWindowId ?? null,
      activeTabId: opts.tabId !== undefined ? opts.tabId : prev?.activeTabId ?? null,
      counted: nextSite !== null && (opts.counted ?? this.siteAllowed(nextSite)),
    };
    this.state = next;

    await this.d.saveSession(next);
  }

  /**
   * Pushes the current status to the toolbar badge. The site is shown in a
   * muted colour when it is on screen but not being counted, so the badge
   * never implies that time is being recorded for it.
   */
  private syncBadge(): void {
    const counted = this.status.state === 'counting';
    const site =
      this.status.state === 'counting' || this.status.state === 'not-tracked' ? this.status.site : null;
    const key = `${site ?? ''}|${counted ? '1' : '0'}`;
    if (key === this.badgeKey) return;
    this.badgeKey = key;
    this.d.onBadgeChange(site, counted);
  }

  async init(): Promise<void> {
    await this.run(async () => {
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
      await this.evaluateInner();
    });
  }

  async reloadSettings(): Promise<void> {
    this.settings = await this.d.loadSettings();
  }

  async evaluate(): Promise<void> {
    return this.run(() => this.evaluateInner());
  }

  private async evaluateInner(): Promise<void> {
    const now = this.d.now();
    const { status, site, ...opts } = await this.resolveState();
    this.status = status;
    await this.transition(site, { now, counted: status.state === 'counting', ...opts });
    this.syncBadge();
  }

  /**
   * Works out what the engine is doing right now, and what the next session
   * should look like. Keeping this separate from `transition` means the
   * reported status and the recorded data are always derived from the same
   * decision.
   */
  private async resolveState(): Promise<{
    status: TrackingStatus;
    site: string | null;
    windowId?: number | null;
    tabId?: number | null;
  }> {
    const settings = this.settings;
    if (this.paused || !settings) {
      return { status: { state: 'paused', reason: 'manual' }, site: null };
    }

    const focused = this.focusedWindowId;
    const tab = focused === null ? undefined : await this.d.activeTab(focused);

    const idle = await this.d.idleState();
    // A locked screen always pauses. An idle machine only pauses when the
    // focused tab is not playing audio, so watching a video keeps counting.
    const mediaPlaying = tab?.audible === true;

    if (idle === LOCKED_IDLE_STATE) {
      return { status: { state: 'paused', reason: 'locked' }, site: null };
    }
    if (settings.pauseOnIdle && idle === 'idle' && !mediaPlaying) {
      return { status: { state: 'paused', reason: 'idle' }, site: null };
    }
    if (focused === null) {
      return { status: { state: 'idle', reason: 'no-window' }, site: null, windowId: null };
    }

    const site = classifyTabUrl(tab?.url);
    const tabId = tab?.id ?? null;
    if (site === null) {
      return { status: { state: 'idle', reason: 'no-site' }, site: null, windowId: focused, tabId };
    }
    if (!this.siteAllowed(site)) {
      return {
        status: { state: 'not-tracked', site, mode: settings.mode },
        site,
        windowId: focused,
        tabId,
      };
    }
    return { status: { state: 'counting', site }, site, windowId: focused, tabId };
  }

  async handleFocusChanged(windowId: number): Promise<void> {
    return this.run(async () => {
      this.focusedWindowId = windowId === NO_WINDOW ? null : windowId;
      await this.evaluateInner();
    });
  }

  async handleActivated(tabId: number, windowId: number): Promise<void> {
    return this.run(async () => {
      if (this.focusedWindowId !== null && windowId !== this.focusedWindowId) return;
      if (this.focusedWindowId === null) this.focusedWindowId = windowId;
      await this.evaluateInner();
    });
  }

  async handleTabUpdated(tabId: number, changeInfo: { url?: string; audible?: boolean }): Promise<void> {
    return this.run(async () => {
      if (tabId !== this.state?.activeTabId) return;
      // Re-evaluate rather than transitioning straight to the new URL, so the
      // tracked/untracked decision and the reported status stay in step with
      // the site that is actually on screen.
      if ('url' in changeInfo || 'audible' in changeInfo) {
        await this.evaluateInner();
      }
    });
  }

  async handleIdleState(newState: IdleState): Promise<void> {
    return this.run(async () => {
      const now = this.d.now();
      if (newState === LOCKED_IDLE_STATE) {
        // The event is the source of truth here — `idleState()` may not have
        // caught up yet, so the status is set directly.
        this.status = { state: 'paused', reason: 'locked' };
        await this.transition(null, { now });
        this.syncBadge();
        return;
      }
      if (newState === 'idle' || newState === 'active') await this.evaluateInner();
    });
  }

  async setPaused(paused: boolean): Promise<void> {
    return this.run(async () => {
      if (this.paused === paused) return;
      this.paused = paused;
      await this.d.savePaused(paused);
      if (paused) {
        this.status = { state: 'paused', reason: 'manual' };
        await this.transition(null, {});
        this.syncBadge();
      } else {
        await this.evaluateInner();
      }
    });
  }

  async setSettings(s: Settings): Promise<void> {
    return this.run(async () => {
      this.settings = s;
      await this.evaluateInner();
    });
  }

  async clearTimed(): Promise<void> {
    return this.run(async () => {
      await this.d.clearTimed();
      await this.transition(null, {});
      // Start counting again straight away rather than waiting for the next
      // heartbeat, so the status the user sees is accurate.
      await this.evaluateInner();
    });
  }

  async mergePending(): Promise<IntervalDelta> {
    const s = this.state;
    const now = this.d.now();
    if (!s?.site || now <= s.startedAt) return {};
    const deltas = accumulateInterval(s.startedAt, now, s.site);
    if (this.sessionCounted(s)) return deltas;
    return {};
  }

  async flushNow(): Promise<void> {
    return this.run(async () => {
      const now = this.d.now();
      await this.flush(now);
      const s = this.state;
      if (s?.site) {
        this.state = { ...s, startedAt: now };
        await this.d.saveSession(this.state);
      }
    });
  }
}