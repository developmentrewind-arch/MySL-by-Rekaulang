/**
 * Proxy otomatis ("auto"): memilih proxy yang benar-benar berfungsi tanpa konfigurasi manual.
 *
 * Urutan:
 *  1. Proxy lokal yang sedang berjalan (Orbot, WARP mode proxy, Clash/V2Ray), diverifikasi dengan
 *     permintaan sungguhan.
 *  2. Proxy gratis publik (daftar Indonesia lebih dulu), disaring dengan probe TCP lalu diverifikasi
 *     dengan permintaan HTTPS sungguhan. Hasil yang lolos disimpan sementara.
 *  3. Tidak ada yang lolos: mengembalikan '' (pemanggil memakai koneksi langsung, tanpa galat).
 *
 * Proxy gratis publik tidak dipercaya: hanya dipakai untuk tujuan HTTPS (isi tetap terenkripsi
 * ujung-ke-ujung) dan tidak pernah untuk HTTP biasa.
 *
 * Seluruh akses jaringan disuntikkan lewat `deps`, sehingga logika ini dapat diuji tanpa jaringan.
 */

export const AUTO_PROXY = 'auto';

export const LOCAL_PROXY_CANDIDATES = [
  'socks5://127.0.0.1:9050', // Orbot (Tor)
  'socks5://127.0.0.1:40000', // Cloudflare WARP (mode proxy)
  'socks5://127.0.0.1:7890', // Clash
  'socks5://127.0.0.1:10808', // V2Ray
];

export interface ProxySource {
  url: string;
  /** Skema bawaan untuk baris tanpa skema ("ip:port"). */
  defaultScheme: 'socks5' | 'socks4' | 'http';
}

export const FREE_PROXY_SOURCES: ProxySource[] = [
  {
    url: 'https://raw.githubusercontent.com/proxifly/free-proxy-list/main/proxies/countries/ID/data.txt',
    defaultScheme: 'socks5',
  },
  {
    url: 'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/socks5.txt',
    defaultScheme: 'socks5',
  },
  {
    url: 'https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/socks5.txt',
    defaultScheme: 'socks5',
  },
  {
    url: 'https://raw.githubusercontent.com/proxifly/free-proxy-list/main/proxies/protocols/socks5/data.txt',
    defaultScheme: 'socks5',
  },
];

export interface CachedProxy {
  url: string;
  ip: string;
  source: 'local' | 'free';
  verifiedAt: number;
}

export interface AutoProxyDeps {
  /** Mengambil teks lewat koneksi langsung. */
  fetchText(url: string, timeoutMs: number): Promise<string>;
  /** Probe TCP ke host:port proxy. */
  probe(proxyUrl: string, timeoutMs: number): Promise<boolean>;
  /** Permintaan HTTPS sungguhan lewat proxy; mengembalikan IP keluar atau null. */
  verify(proxyUrl: string, timeoutMs: number): Promise<string | null>;
  /** IP keluar tanpa proxy (untuk memastikan proxy benar-benar dipakai). */
  directIp(): Promise<string | null>;
  now(): number;
  load(): CachedProxy | null;
  save(value: CachedProxy | null): void;
  random(): number;
}

export interface AutoProxyOptions {
  /** Izinkan proxy gratis publik (hanya untuk tujuan HTTPS). */
  allowFree: boolean;
  signal?: AbortSignal;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const NEGATIVE_TTL_MS = 90 * 1000;
const BAD_TTL_MS = 30 * 60 * 1000;
const DISCOVERY_BUDGET_MS = 30 * 1000;
const PROBE_CONCURRENCY = 30;
const PROBE_TIMEOUT_MS = 1200;
const VERIFY_CONCURRENCY = 5;
const VERIFY_TIMEOUT_MS = 7000;
const MAX_CANDIDATES_PER_SOURCE = 150;
const STOP_AFTER_ALIVE = 12;

const PROXY_LINE = /^(?:(socks5|socks4|http):\/\/)?(\d{1,3}(?:\.\d{1,3}){3}):(\d{2,5})$/i;

function isPublicIpv4(ip: string): boolean {
  const o = ip.split('.').map(Number);
  if (o.length !== 4 || o.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = o;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  return true;
}

/** Mengubah isi daftar proxy menjadi URL proxy yang valid, publik, dan unik. */
export function parseProxyList(text: string, defaultScheme: ProxySource['defaultScheme']): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = PROXY_LINE.exec(line);
    if (!m) continue;
    const scheme = (m[1] ?? defaultScheme).toLowerCase();
    const ip = m[2];
    const port = Number(m[3]);
    if (!isPublicIpv4(ip) || port < 1 || port > 65535) continue;
    const url = `${scheme}://${ip}:${port}`;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  shouldStop: () => boolean
): Promise<R[]> {
  const results: R[] = [];
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!shouldStop()) {
      const i = index++;
      if (i >= items.length) return;
      results.push(await fn(items[i]));
    }
  });
  await Promise.all(workers);
  return results;
}

export function createAutoProxyResolver(deps: AutoProxyDeps) {
  let current: CachedProxy | null = deps.load();
  const inflight = new Map<boolean, Promise<string>>();
  let negativeUntil = 0;
  const bad = new Map<string, number>();
  let directIpCache: { ip: string | null; at: number } | null = null;

  const isBad = (url: string) => {
    const until = bad.get(url);
    if (!until) return false;
    if (until < deps.now()) {
      bad.delete(url);
      return false;
    }
    return true;
  };

  async function getDirectIp(): Promise<string | null> {
    if (directIpCache && deps.now() - directIpCache.at < CACHE_TTL_MS) return directIpCache.ip;
    let ip: string | null = null;
    try {
      ip = await deps.directIp();
    } catch {
      ip = null;
    }
    directIpCache = { ip, at: deps.now() };
    return ip;
  }

  async function verified(url: string): Promise<string | null> {
    try {
      const ip = await deps.verify(url, VERIFY_TIMEOUT_MS);
      if (!ip) return null;
      const direct = await getDirectIp();
      // Bila IP sama dengan IP langsung, proxy tidak benar-benar dipakai atau transparan.
      if (direct && ip === direct) return null;
      return ip;
    } catch {
      return null;
    }
  }

  async function tryLocal(signal?: AbortSignal): Promise<CachedProxy | null> {
    for (const url of LOCAL_PROXY_CANDIDATES) {
      if (signal?.aborted) return null;
      if (isBad(url)) continue;
      let alive = false;
      try {
        alive = await deps.probe(url, 500);
      } catch {
        alive = false;
      }
      if (!alive) continue;
      const ip = await verified(url);
      if (ip) return { url, ip, source: 'local', verifiedAt: deps.now() };
    }
    return null;
  }

  async function discoverFree(signal?: AbortSignal): Promise<CachedProxy | null> {
    const startedAt = deps.now();
    const expired = () => Boolean(signal?.aborted) || deps.now() - startedAt > DISCOVERY_BUDGET_MS;

    for (const source of FREE_PROXY_SOURCES) {
      if (expired()) return null;

      let text: string;
      try {
        text = await deps.fetchText(source.url, 8000);
      } catch {
        continue;
      }

      const parsed = parseProxyList(text, source.defaultScheme).filter((u) => !isBad(u));
      // Utamakan SOCKS5 (bersih untuk HTTPS), lalu SOCKS4, lalu HTTP; acak di dalam kelompok.
      const rank = (u: string) => (u.startsWith('socks5') ? 0 : u.startsWith('socks4') ? 1 : 2);
      const candidates = parsed
        .map((u) => ({ u, k: rank(u) + deps.random() * 0.99 }))
        .sort((a, b) => a.k - b.k)
        .slice(0, MAX_CANDIDATES_PER_SOURCE)
        .map((x) => x.u);
      if (candidates.length === 0) continue;

      const alive: string[] = [];
      await mapLimit(
        candidates,
        PROBE_CONCURRENCY,
        async (url) => {
          try {
            if (await deps.probe(url, PROBE_TIMEOUT_MS)) alive.push(url);
          } catch {
            // dianggap mati
          }
        },
        () => expired() || alive.length >= STOP_AFTER_ALIVE
      );
      if (alive.length === 0) continue;

      let winner: CachedProxy | null = null;
      await mapLimit(
        alive,
        VERIFY_CONCURRENCY,
        async (url) => {
          const ip = await verified(url);
          if (ip && !winner) winner = { url, ip, source: 'free', verifiedAt: deps.now() };
        },
        () => expired() || winner !== null
      );
      if (winner) return winner;
    }
    return null;
  }

  async function resolveUncached(opts: AutoProxyOptions): Promise<string> {
    const local = await tryLocal(opts.signal);
    if (local) {
      current = local;
      deps.save(local);
      return local.url;
    }
    if (!opts.allowFree) return '';
    if (deps.now() < negativeUntil) return '';

    const free = await discoverFree(opts.signal);
    if (free) {
      current = free;
      deps.save(free);
      return free.url;
    }
    negativeUntil = deps.now() + NEGATIVE_TTL_MS;
    return '';
  }

  async function resolve(opts: AutoProxyOptions): Promise<string> {
    // 1) Hasil terverifikasi sebelumnya, dicek ulang dengan probe TCP cepat.
    if (
      current &&
      deps.now() - current.verifiedAt < CACHE_TTL_MS &&
      !isBad(current.url) &&
      (current.source === 'local' || opts.allowFree)
    ) {
      let alive = false;
      try {
        alive = await deps.probe(current.url, 800);
      } catch {
        alive = false;
      }
      if (alive) return current.url;
      bad.set(current.url, deps.now() + BAD_TTL_MS);
      current = null;
      deps.save(null);
    }

    // 2) Pencarian baru; satu pencarian pada satu waktu untuk setiap kebijakan (dengan/tanpa proxy gratis).
    let pending = inflight.get(opts.allowFree);
    if (!pending) {
      pending = resolveUncached(opts).finally(() => {
        inflight.delete(opts.allowFree);
      });
      inflight.set(opts.allowFree, pending);
    }
    return pending;
  }

  return {
    resolve,
    /** Dipanggil saat proxy yang dipilih gagal dipakai. */
    markBad(url: string) {
      if (!url) return;
      bad.set(url, deps.now() + BAD_TTL_MS);
      if (current?.url === url) {
        current = null;
        deps.save(null);
      }
      negativeUntil = 0;
    },
    reset() {
      current = null;
      inflight.clear();
      negativeUntil = 0;
      bad.clear();
      directIpCache = null;
      deps.save(null);
    },
    peek(): CachedProxy | null {
      return current;
    },
  };
}
