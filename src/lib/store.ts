import { Mode } from '../types';
import type { Bookmark, DownloadItem, UserScript, Visit } from '../types';

export const DEFAULT_BOOKMARKS: Bookmark[] = [
  { title: 'DuckDuckGo', url: 'https://duckduckgo.com', fav: true },
  { title: 'Wikipedia', url: 'https://id.wikipedia.org', fav: true },
  { title: 'YouTube', url: 'https://m.youtube.com', fav: true },
  { title: 'GitHub', url: 'https://github.com', fav: true },
  { title: 'Google', url: 'https://www.google.com', fav: true },
];

export const TILE_COLORS = [
  '#5856D6',
  '#FF9500',
  '#34C759',
  '#FF2D55',
  '#007AFF',
  '#AF52DE',
  '#5AC8FA',
  '#FF3B30',
];

export function tileColorForHost(host: string): string {
  let hash = 0;
  for (let i = 0; i < host.length; i++) {
    hash = (hash * 31 + host.charCodeAt(i)) | 0;
  }
  return TILE_COLORS[(hash & 0x7fffffff) % TILE_COLORS.length];
}

export class Store {
  private readonly prefix: string;

  constructor(name = 'modesl_data') {
    this.prefix = `${name}:`;
  }

  private key(name: string): string {
    return `${this.prefix}${name}`;
  }

  private readJson<T>(name: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(this.key(name));
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson(name: string, value: unknown): void {
    try {
      localStorage.setItem(this.key(name), JSON.stringify(value));
    } catch {
      // Abaikan jika penyimpanan penuh
    }
  }

  private hasKey(name: string): boolean {
    return localStorage.getItem(this.key(name)) !== null;
  }

  // ------------------------------------------------------------ Markah
  bookmarks(): Bookmark[] {
    if (!this.hasKey('bookmarks')) {
      this.saveBookmarks(DEFAULT_BOOKMARKS);
      return [...DEFAULT_BOOKMARKS];
    }
    return this.readJson<Bookmark[]>('bookmarks', []);
  }

  saveBookmarks(list: Bookmark[]): void {
    this.writeJson('bookmarks', list);
  }

  addBookmark(title: string, url: string, fav: boolean): Bookmark[] {
    const list = this.bookmarks().filter((b) => b.url !== url);
    list.unshift({ title: title.trim() || url, url, fav });
    this.saveBookmarks(list);
    return list;
  }

  removeBookmark(url: string): Bookmark[] {
    const list = this.bookmarks().filter((b) => b.url !== url);
    this.saveBookmarks(list);
    return list;
  }

  // ------------------------------------------------------------ Riwayat
  visits(): Visit[] {
    return this.readJson<Visit[]>('history', []);
  }

  addVisit(title: string, url: string): void {
    const list = this.visits().filter((v) => v.url !== url);
    list.unshift({ title: title || url, url, time: Date.now() });
    this.writeJson('history', list.slice(0, 300));
  }

  removeVisit(url: string): Visit[] {
    const list = this.visits().filter((v) => v.url !== url);
    this.writeJson('history', list);
    return list;
  }

  clearHistory(): void {
    localStorage.removeItem(this.key('history'));
  }

  // ------------------------------------------------------------ Unduhan
  downloads(): DownloadItem[] {
    return this.readJson<DownloadItem[]>('downloads', []);
  }

  saveDownload(item: DownloadItem): DownloadItem[] {
    const list = this.downloads();
    const idx = list.findIndex((d) => d.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.unshift(item);
    this.writeJson('downloads', list);
    return list;
  }

  removeDownload(id: string): DownloadItem[] {
    const list = this.downloads().filter((d) => d.id !== id);
    this.writeJson('downloads', list);
    return list;
  }

  // ------------------------------------------------------------ Sesi tab
  saveSession(urls: string[], index: number): void {
    this.writeJson('session', { urls, idx: index });
  }

  session(): { urls: string[]; idx: number } {
    return this.readJson<{ urls: string[]; idx: number }>('session', {
      urls: [],
      idx: 0,
    });
  }

  // ------------------------------------------------------------ Aturan situs
  loadRules(): Record<string, Mode> {
    const raw = this.readJson<Record<string, string>>('rules', {});
    const out: Record<string, Mode> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v === Mode.AUTO || v === Mode.PROXY || v === Mode.DIRECT) {
        out[k] = v;
      }
    }
    return out;
  }

  saveRules(rules: Record<string, Mode>): void {
    this.writeJson('rules', rules);
  }

  loadLearned(): Set<string> {
    return new Set(this.readJson<string[]>('learned', []));
  }

  saveLearned(learned: Set<string>): void {
    this.writeJson('learned', Array.from(learned));
  }

  // ------------------------------------------------------------ Ekstensi
  builtinEnabled(id: string, def: boolean): boolean {
    const map = this.readJson<Record<string, boolean>>('bi', {});
    return typeof map[id] === 'boolean' ? map[id] : def;
  }

  setBuiltinEnabled(id: string, enabled: boolean): void {
    const map = this.readJson<Record<string, boolean>>('bi', {});
    map[id] = enabled;
    this.writeJson('bi', map);
  }

  userScripts(): UserScript[] {
    return this.readJson<UserScript[]>('scripts', []);
  }

  saveUserScripts(list: UserScript[]): void {
    this.writeJson('scripts', list);
  }
}

export const defaultStore = new Store('modesl_data');

const profileStoreCache = new Map<string, Store>();

export function storeForProfile(profileId: string | null): Store {
  if (!profileId) return defaultStore;
  let cached = profileStoreCache.get(profileId);
  if (!cached) {
    cached = new Store(`modesl_profile_${profileId}`);
    profileStoreCache.set(profileId, cached);
  }
  return cached;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
