import type { BrowserProfile, PrefsState, SearchEngine } from '../types';

export const DEFAULT_PROXY = 'socks5://127.0.0.1:9050';
export const DEFAULT_SUPER_USER_PROFILE = 'modesl-superuser';
export const APP_VERSION = '2.1.0';

export const ENGINES: SearchEngine[] = [
  { name: 'DuckDuckGo', urlPrefix: 'https://duckduckgo.com/?q=' },
  { name: 'Google', urlPrefix: 'https://www.google.com/search?q=' },
  { name: 'Bing', urlPrefix: 'https://www.bing.com/search?q=' },
  { name: 'Brave', urlPrefix: 'https://search.brave.com/search?q=' },
  { name: 'Ecosia', urlPrefix: 'https://www.ecosia.org/search?q=' },
];

export const PROXY_PRESETS = [
  { label: 'Orbot (Tor)', url: 'socks5://127.0.0.1:9050' },
  { label: 'Cloudflare WARP (mode proxy)', url: 'socks5://127.0.0.1:40000' },
  { label: 'Clash / V2Ray lokal', url: 'socks5://127.0.0.1:7890' },
];

export const UA_NAMES = [
  'Bawaan (Android)',
  'Desktop Windows (Chrome)',
  'iPhone (Safari)',
];

const PREFS_KEY = 'modesl_prefs_v1';

export const DEFAULT_PREFS: PrefsState = {
  adBlock: true,
  httpsOnly: true,
  sendDnt: true,
  autoRoute: true,
  proxyAll: false,
  proxyUrl: DEFAULT_PROXY,
  searchEngine: 0,
  textZoom: 100,
  forceZoom: false,
  highContrast: false,
  looseText: false,
  ramSaver: true,
  clearOnExit: false,
  safeBrowsing: false,
  suPin: '',
  suProfiles: '',
  suProxyRestore: '',
  uaMode: 0,
  debugWeb: false,
  noCache: false,
  systemAutofill: true,
};

export function loadPrefs(): PrefsState {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<PrefsState>;
    const merged: PrefsState = { ...DEFAULT_PREFS, ...parsed };
    if (merged.suProxyRestore) {
      merged.proxyAll = merged.suProxyRestore === '1';
      merged.suProxyRestore = '';
      savePrefs(merged);
    }
    return merged;
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(prefs: PrefsState): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Abaikan jika penyimpanan penuh
  }
}

export function loadProfileList(suProfilesRaw: string): BrowserProfile[] {
  try {
    if (suProfilesRaw) {
      const parsed = JSON.parse(suProfilesRaw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string')
          .map((item) => ({ id: item.id, name: item.name }));
      }
    }
  } catch {
    // Abaikan
  }
  return [{ id: DEFAULT_SUPER_USER_PROFILE, name: 'Super User' }];
}

export function serializeProfileList(profiles: BrowserProfile[]): string {
  return JSON.stringify(profiles);
}
