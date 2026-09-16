const SKIPPED_PROTOCOLS = new Set([
  'about',
  'chrome',
  'edge',
  'devtools',
  'view-source',
  'chrome-extension',
  'moz-extension',
  'data',
  'javascript',
  'file',
]);

const SKIPPED_HOSTS = new Set(['newtab', '']);

export function normalizeSite(hostname: string): string {
  let h = hostname.trim().toLowerCase();
  while (h.startsWith('www.')) h = h.slice(4);
  while (h.endsWith('.')) h = h.slice(0, -1);
  return h;
}

export function classifyTabUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const protocol = parsed.protocol.replace(':', '');
  if (SKIPPED_PROTOCOLS.has(protocol)) return null;
  if (SKIPPED_HOSTS.has(parsed.hostname)) return null;
  return normalizeSite(parsed.hostname);
}