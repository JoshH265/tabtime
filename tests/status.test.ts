import { describe, expect, it } from 'vitest';
import { describeStatus } from '../utils/status';

describe('describeStatus', () => {
  it('says it is tracking a site that is being counted', () => {
    const view = describeStatus({ state: 'counting', site: 'github.com' });
    expect(view.pill).toBe('Tracking');
    expect(view.dot).toBe('live');
    expect(view.now).toContain('github.com');
  });

  it('says a site is not being counted when it is not in the tracked list', () => {
    const view = describeStatus({ state: 'not-tracked', site: 'youtube.com', mode: 'whitelist' });
    expect(view.pill).toBe('Not counting');
    expect(view.dot).toBe('muted-dot');
    expect(view.now).toContain('youtube.com');
    expect(view.now).toContain('not in your tracked list');
  });

  it('says a site is on the exclude list when that is why', () => {
    const view = describeStatus({ state: 'not-tracked', site: 'reddit.com', mode: 'exclude' });
    expect(view.now).toContain('exclude list');
  });

  it('gives the reason for each kind of pause', () => {
    expect(describeStatus({ state: 'paused', reason: 'manual' }).now).toContain('paused');
    expect(describeStatus({ state: 'paused', reason: 'locked' }).now).toContain('locked');
    expect(describeStatus({ state: 'paused', reason: 'idle' }).now).toContain('no keyboard or mouse');
    expect(describeStatus({ state: 'paused', reason: 'locked' }).dot).toBe('paused-dot');
  });

  it('explains each kind of idle', () => {
    expect(describeStatus({ state: 'idle', reason: 'no-window' }).now).toContain('No Chrome window');
    expect(describeStatus({ state: 'idle', reason: 'no-site' }).now).toContain('No trackable site');
  });

  it('never claims to be tracking a site it is not counting', () => {
    const notTracked = describeStatus({ state: 'not-tracked', site: 'youtube.com', mode: 'whitelist' });
    expect(notTracked.pill).not.toBe('Tracking');
    expect(notTracked.now).not.toMatch(/^Tracking /);
  });
});
