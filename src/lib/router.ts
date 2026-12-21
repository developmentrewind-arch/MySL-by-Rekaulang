import { Mode, Route } from '../types';
import type { PrefsState, RuleEntry } from '../types';
import { Store } from './store';

const BLOCK_HOSTS = [
  'internetpositif',
  'internet-positif',
  'trustpositif',
  'blockpage',
  'uzone.id',
  'nawala',
  'aduankonten',
];

const BLOCK_PREFIXES = ['block.', 'blocked.', 'blokir.', 'positif.'];

const BLOCK_PHRASES = [
  'internet positif',
  'internetpositif',
  'trustpositif',
  'konten negatif',
  'situs ini diblokir',
  'situs yang anda akses',
  'diblokir oleh',
  'telah diblokir',
  'komdigi',
  'kominfo',
  'nawala',
  'this site is blocked',
  'has been blocked',
  'you have been blocked',
  'not available in your country',
  'not available in your region',
  'unavailable for legal reasons',
  'access denied',
  'restricted in your',
];

export const BLOCK_STATUS = new Set([403, 406, 451]);

export class Router {
  private readonly store: Store;
  private rules: Record<string, Mode>;
  private learned: Set<string>;
  private getPrefs: () => PrefsState;

  constructor(store: Store, getPrefs: () => PrefsState) {
    this.store = store;
    this.getPrefs = getPrefs;
    this.rules = store.loadRules();
    this.learned = store.loadLearned();
  }

  norm(host: string | null | undefined): string {
    return (host || '').toLowerCase().replace(/^www\./, '');
  }

  private chain(host: string): string[] {
    const out: string[] = [];
    let current = host;
    while (current) {
      out.push(current);
      if (!current.includes('.')) break;
      current = current.substring(current.indexOf('.') + 1);
    }
    return out;
  }

  modeFor(host: string | null | undefined): Mode {
    for (const h of this.chain(this.norm(host))) {
      if (this.rules[h]) return this.rules[h];
    }
    return Mode.AUTO;
  }

  isLearned(host: string | null | undefined): boolean {
    return this.chain(this.norm(host)).some((h) => this.learned.has(h));
  }

  routeFor(host: string | null | undefined): Route {
    const prefs = this.getPrefs();
    if (prefs.proxyAll) return Route.PROXY;
    const mode = this.modeFor(host);
    if (mode === Mode.PROXY) return Route.PROXY;
    if (mode === Mode.DIRECT) return Route.DIRECT;
    return prefs.autoRoute && this.isLearned(host) ? Route.PROXY : Route.DIRECT;
  }

  canLearn(host: string | null | undefined): boolean {
    const prefs = this.getPrefs();
    return prefs.autoRoute && !prefs.proxyAll && this.modeFor(host) === Mode.AUTO && !this.isLearned(host);
  }

  learn(host: string | null | undefined): void {
    const h = this.norm(host);
    if (!h) return;
    this.learned.add(h);
    this.store.saveLearned(this.learned);
  }

  forget(host: string | null | undefined): void {
    const h = this.norm(host);
    let changed = false;
    for (const item of Array.from(this.learned)) {
      if (h === item || h.endsWith(`.${item}`)) {
        this.learned.delete(item);
        changed = true;
      }
    }
    if (changed) this.store.saveLearned(this.learned);
  }

  setMode(host: string | null | undefined, mode: Mode): void {
    const h = this.norm(host);
    if (!h) return;
    if (mode === Mode.AUTO) {
      delete this.rules[h];
      this.learned.delete(h);
      this.store.saveLearned(this.learned);
    } else {
      this.rules[h] = mode;
    }
    this.store.saveRules(this.rules);
  }

  learnedCount(): number {
    return this.learned.size;
  }

  entries(): RuleEntry[] {
    const out: RuleEntry[] = [];
    for (const [host, mode] of Object.entries(this.rules)) {
      out.push({ host, mode, learned: false });
    }
    for (const host of this.learned) {
      if (!this.rules[host]) {
        out.push({ host, mode: Mode.PROXY, learned: true });
      }
    }
    return out.sort((a, b) => a.host.localeCompare(b.host));
  }

  isBlockPage(host: string | null | undefined): boolean {
    const h = (host || '').toLowerCase();
    return BLOCK_HOSTS.some((b) => h.includes(b)) || BLOCK_PREFIXES.some((p) => h.startsWith(p));
  }

  looksBlocked(text: string | null | undefined): boolean {
    const t = (text || '').toLowerCase().trim();
    if (!t || t.length > 1400) return false;
    return BLOCK_PHRASES.some((p) => t.includes(p));
  }
}

export function modeLabel(mode: Mode): string {
  switch (mode) {
    case Mode.AUTO:
      return 'Otomatis';
    case Mode.PROXY:
      return 'Proxy';
    case Mode.DIRECT:
      return 'Langsung';
  }
}
