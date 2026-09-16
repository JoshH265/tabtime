import { describe, expect, it } from 'vitest';
import { classifyTabUrl, normalizeSite } from '../utils/domain';

describe('normalizeSite', () => {
  it('lowercases and strips www', () => {
    expect(normalizeSite('WWW.Example.COM')).toBe('example.com');
    expect(normalizeSite('www2.example.com')).toBe('www2.example.com');
  });

  it('strips trailing dots', () => {
    expect(normalizeSite('example.com.')).toBe('example.com');
  });
});

describe('classifyTabUrl', () => {
  it('extracts plain sites', () => {
    expect(classifyTabUrl('https://example.com/')).toBe('example.com');
    expect(classifyTabUrl('https://sub.example.com/page?q=1')).toBe('sub.example.com');
    expect(classifyTabUrl('http://www.youtube.com/watch?v=abc')).toBe('youtube.com');
    expect(classifyTabUrl('https://mail.google.com')).toBe('mail.google.com');
  });

  it('rejects non-web schemes', () => {
    expect(classifyTabUrl('chrome://extensions/')).toBeNull();
    expect(classifyTabUrl('chrome://newtab/')).toBeNull();
    expect(classifyTabUrl('edge://settings')).toBeNull();
    expect(classifyTabUrl('about:blank')).toBeNull();
    expect(classifyTabUrl('view-source:https://example.com')).toBeNull();
    expect(classifyTabUrl('devtools://devtools')).toBeNull();
    expect(classifyTabUrl('file:///etc/hosts')).toBeNull();
  });

  it('handles empty and malformed input', () => {
    expect(classifyTabUrl(undefined)).toBeNull();
    expect(classifyTabUrl('')).toBeNull();
    expect(classifyTabUrl('not a url')).toBeNull();
  });
});