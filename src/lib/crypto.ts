export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(salt + pin);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function toUrl(input: string, httpsOnly: boolean, searchPrefix: string): string | null {
  const s = input.trim();
  if (!s) return null;
  if (s.startsWith('https://')) return s;
  if (s.startsWith('http://')) {
    return httpsOnly ? `https://${s.slice('http://'.length)}` : s;
  }
  if (s.includes(' ') || (!s.includes('.') && !s.startsWith('localhost'))) {
    return `${searchPrefix}${encodeURIComponent(s)}`;
  }
  return `https://${s}`;
}

export function hostFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function isNewerTag(tag: string, installedVersion: string): boolean {
  const parse = (val: string): number[] | null => {
    const normalized = val.trim().replace(/^v/, '');
    if (!/^\d+(\.\d+)*$/.test(normalized)) return null;
    return normalized.split('.').map(Number);
  };
  const tagParts = parse(tag);
  const instParts = parse(installedVersion);
  if (!tagParts || !instParts) return true;
  const max = Math.max(tagParts.length, instParts.length);
  for (let i = 0; i < max; i++) {
    const a = tagParts[i] ?? 0;
    const b = instParts[i] ?? 0;
    if (a !== b) return a > b;
  }
  return false;
}
