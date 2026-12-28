import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { AUTO_PROXY, createAutoProxyResolver } from './autoProxy';
import { NetworkDetectResult } from '../components/NetworkDetectSheet';
import { APP_VERSION, ExtHit, Route } from '../types';
import { escapeHtml, patchHtmlDocument } from './htmlBridge';

interface CapacitorHttpRequestOptions {
  url: string;
  method: string;
  headers?: Record<string, string>;
  data?: unknown;
  connectTimeout?: number;
  readTimeout?: number;
  responseType?: 'text' | 'json' | 'blob' | 'arraybuffer';
}

interface CapacitorHttpPluginResponse {
  data: unknown;
  status: number;
  headers: Record<string, unknown>;
  url?: string;
}

interface CapacitorHttpPlugin {
  request: (options: CapacitorHttpRequestOptions) => Promise<CapacitorHttpPluginResponse>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    CapacitorHttp?: CapacitorHttpPlugin;
  };
}

export function isNativeCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // lanjut ke pemeriksaan global di bawah
  }
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

/**
 * Memakai plugin CapacitorHttp resmi (diimpor dari @capacitor/core). Sebelumnya kode mencari
 * window.Capacitor.Plugins.CapacitorHttp, yang tidak pernah terisi karena bundel tidak
 * mengimpor @capacitor/core. Akibatnya semua permintaan jatuh ke fetch() yang ditambal
 * Capacitor, yang untuk GET memakai URL perantara _capacitor_http_interceptor_.
 */
function getCapacitorHttpPlugin(): CapacitorHttpPlugin | null {
  if (!isNativeCapacitor()) return null;
  return CapacitorHttp as unknown as CapacitorHttpPlugin;
}

interface ProxyHttpPlugin {
  request: (
    options: CapacitorHttpRequestOptions & { proxyUrl: string }
  ) => Promise<CapacitorHttpPluginResponse>;
  probe: (options: { proxyUrl: string; timeoutMs: number }) => Promise<{ reachable: boolean }>;
  setProxy: (options: { proxyUrl: string }) => Promise<void>;
  clearProxy: () => Promise<void>;
}

// Plugin native lokal (native/android/ProxyHttpPlugin.java). Didaftarkan lewat registerPlugin
// resmi; window.Capacitor.Plugins tidak terisi bila bundel tidak mengimpor @capacitor/core.
const ProxyHttp = registerPlugin<ProxyHttpPlugin>('ProxyHttp');

function getProxyHttpPlugin(): ProxyHttpPlugin | null {
  if (!isNativeCapacitor()) return null;
  try {
    return Capacitor.isPluginAvailable('ProxyHttp') ? ProxyHttp : null;
  } catch {
    return null;
  }
}

const PROXY_PLUGIN_TIMEOUT_MS = 2500;
// Override proxy WebView hanya dibersihkan bila kita sendiri yang memasangnya.
let proxyOverrideActive = false;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/** Membersihkan override proxy WebView tanpa pernah memblokir navigasi. */
async function clearProxyOverrideSafe(): Promise<void> {
  if (!proxyOverrideActive) return;
  const plugin = getProxyHttpPlugin();
  proxyOverrideActive = false;
  if (!plugin) return;
  try {
    await withTimeout(plugin.clearProxy(), PROXY_PLUGIN_TIMEOUT_MS, 'clearProxy timeout');
  } catch {
    // galat/timeout tidak boleh menggagalkan permintaan
  }
}

const WEB_DEFAULT_PROXY = 'socks5://127.0.0.1:9050';
const AUTO_PROXY_STORAGE_KEY = 'modesl_auto_proxy';

function ipFromJson(res: { status: number; text: string }): string | null {
  if (res.status !== 200) return null;
  try {
    const ip = String((JSON.parse(res.text) as { ip?: unknown }).ip ?? '').trim();
    return /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) || /^[0-9a-f:]{3,45}$/i.test(ip) ? ip : null;
  } catch {
    return null;
  }
}

const autoProxy = createAutoProxyResolver({
  fetchText: async (url, timeoutMs) => {
    const res = await nativeHttpRequest({ url, timeoutMs, headers: { Accept: 'text/plain,*/*' } });
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    return res.text;
  },
  probe: async (proxyUrl, timeoutMs) => {
    const plugin = getProxyHttpPlugin();
    if (!plugin) return false;
    try {
      const result = await withTimeout(
        plugin.probe({ proxyUrl, timeoutMs }),
        timeoutMs + 1500,
        'probe timeout'
      );
      return Boolean(result.reachable);
    } catch {
      return false;
    }
  },
  verify: async (proxyUrl, timeoutMs) =>
    ipFromJson(
      await nativeHttpRequest({
        url: 'https://api.ipify.org?format=json',
        proxyUrl,
        timeoutMs,
        headers: { Accept: 'application/json' },
      })
    ),
  directIp: async () =>
    ipFromJson(
      await nativeHttpRequest({
        url: 'https://api.ipify.org?format=json',
        timeoutMs: 6000,
        headers: { Accept: 'application/json' },
      })
    ),
  now: () => Date.now(),
  load: () => {
    try {
      const raw = localStorage.getItem(AUTO_PROXY_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  save: (value) => {
    try {
      if (value) localStorage.setItem(AUTO_PROXY_STORAGE_KEY, JSON.stringify(value));
      else localStorage.removeItem(AUTO_PROXY_STORAGE_KEY);
    } catch {
      // abaikan galat penyimpanan
    }
  },
  random: Math.random,
});

/**
 * Menyelesaikan nilai pengaturan proxy menjadi URL proxy nyata. Nilai "auto" dicari dan diverifikasi
 * otomatis (proxy lokal, lalu proxy gratis publik hanya untuk tujuan HTTPS). Hasil kosong berarti
 * tidak ada proxy yang berfungsi, dan pemanggil memakai koneksi langsung.
 */
export async function resolveProxyUrl(
  proxyUrl: string,
  options: { allowFree: boolean; signal?: AbortSignal } = { allowFree: true }
): Promise<string> {
  if (proxyUrl !== AUTO_PROXY) return proxyUrl;
  if (!isNativeCapacitor() || !getProxyHttpPlugin()) return '';
  return autoProxy.resolve(options);
}

/** Menandai proxy otomatis yang gagal dipakai agar tidak dipilih lagi. */
export function reportProxyFailure(proxyUrl: string | undefined): void {
  if (proxyUrl && autoProxy.peek()?.url === proxyUrl) autoProxy.markBad(proxyUrl);
}

/** Proxy otomatis sudah pernah ditemukan dan terverifikasi (dipakai untuk pesan status UI). */
export function hasAutoProxy(): boolean {
  return autoProxy.peek() !== null;
}

/** Server web (mode pengembangan) tidak mengenal "auto"; pakai proxy lokal bawaan lama. */
function webProxy(proxyUrl: string): string {
  return proxyUrl === AUTO_PROXY ? WEB_DEFAULT_PROXY : proxyUrl;
}

function normalizeHeaders(raw: Record<string, unknown> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!k) continue;
    const key = k.toLowerCase();
    if (Array.isArray(v)) {
      out[key] = v.map(String).join(', ');
    } else if (v !== undefined && v !== null) {
      out[key] = String(v);
    }
  }
  return out;
}

function raceWithAbortAndTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<T> {
  if (externalSignal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Waktu koneksi habis (timeout).'));
    }, timeoutMs);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    const cleanup = () => {
      window.clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onAbort);
      }
    };

    if (externalSignal) {
      externalSignal.addEventListener('abort', onAbort, { once: true });
    }

    promise.then(
      (val) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      }
    );
  });
}

/** Bila Capacitor mengarahkan fetch lewat URL perantara lokal, kembalikan URL tujuan aslinya. */
function unwrapInterceptorUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.pathname.includes('_capacitor_http_interceptor_')) {
      const target = u.searchParams.get('u');
      if (target) return target;
    }
  } catch {
    // abaikan
  }
  return url;
}

export interface UnifiedHttpResponse {
  status: number;
  url: string;
  headers: Record<string, string>;
  text: string;
  base64?: string;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      window.clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export async function nativeHttpRequest(options: {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  binary?: boolean;
  proxyUrl?: string;
}): Promise<UnifiedHttpResponse> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const method = options.method ?? 'GET';
  const proxyHttp = options.proxyUrl ? getProxyHttpPlugin() : null;

  if (options.proxyUrl && !isNativeCapacitor()) {
    throw new Error('Permintaan proxy harus dijalankan melalui aplikasi native.');
  }

  if (options.proxyUrl && isNativeCapacitor()) {
    if (!proxyHttp) {
      throw new Error('Dukungan proxy native tidak tersedia. Perbarui aplikasi untuk memakai proxy.');
    }

    const res = await raceWithAbortAndTimeout(
      proxyHttp.request({
        url: options.url,
        method,
        headers: options.headers,
        data: options.body,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        responseType: options.binary ? 'blob' : 'text',
        proxyUrl: options.proxyUrl,
      }),
      timeoutMs + 1500,
      options.signal
    );
    const status = typeof res.status === 'number' ? res.status : 0;
    if (status === 0 && (res.data === undefined || res.data === null || res.data === '')) {
      throw new Error('Tidak ada respons dari server tujuan melalui proxy.');
    }
    const headers = normalizeHeaders(res.headers);
    const url = res.url && res.url.startsWith('http') ? res.url : options.url;
    if (options.binary) {
      let base64 = typeof res.data === 'string' ? res.data : '';
      if (base64.startsWith('data:')) {
        const comma = base64.indexOf(',');
        base64 = comma >= 0 ? base64.slice(comma + 1) : base64;
      }
      return { status: status || 200, url, headers, text: '', base64 };
    }
    const text =
      typeof res.data === 'string'
        ? res.data
        : res.data === undefined || res.data === null
          ? ''
          : JSON.stringify(res.data);
    return { status: status || 200, url, headers, text };
  }

  const capHttp = getCapacitorHttpPlugin();

  if (capHttp) {
    const execCap = async (hdrs?: Record<string, string>): Promise<UnifiedHttpResponse> => {
      const reqPromise = capHttp.request({
        url: options.url,
        method,
        headers: hdrs,
        data: options.body,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        responseType: options.binary ? 'blob' : 'text',
      });
      const res = await raceWithAbortAndTimeout(reqPromise, timeoutMs + 1500, options.signal);
      const status = typeof res.status === 'number' ? res.status : 0;
      const headers = normalizeHeaders(res.headers);
      const url = res.url && res.url.startsWith('http') ? res.url : options.url;

      if (status === 0 && (res.data === undefined || res.data === null || res.data === '')) {
        throw new Error('Tidak ada respons dari server tujuan.');
      }

      if (options.binary) {
        let base64 = typeof res.data === 'string' ? res.data : '';
        if (base64.startsWith('data:')) {
          const comma = base64.indexOf(',');
          base64 = comma >= 0 ? base64.slice(comma + 1) : base64;
        }
        return { status: status || 200, url, headers, text: '', base64 };
      }

      const text =
        typeof res.data === 'string'
          ? res.data
          : res.data === undefined || res.data === null
            ? ''
            : JSON.stringify(res.data);

      return { status: status || 200, url, headers, text };
    };

    try {
      return await execCap(options.headers);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      // Retry once with minimal headers in case custom User-Agent/DNT was rejected
      if (options.headers && Object.keys(options.headers).length > 1) {
        const minimal: Record<string, string> = {};
        if (options.headers['Content-Type']) minimal['Content-Type'] = options.headers['Content-Type'];
        if (options.headers['Authorization']) minimal['Authorization'] = options.headers['Authorization'];
        minimal['Accept'] = options.headers['Accept'] || '*/*';
        return await execCap(minimal);
      }
      throw err;
    }
  }

  // Standard WebView / browser fetch fallback (strip forbidden headers like User-Agent)
  const safeHeaders: Record<string, string> = {};
  if (options.headers) {
    for (const [k, v] of Object.entries(options.headers)) {
      const lower = k.toLowerCase();
      if (lower === 'user-agent' || lower === 'accept-encoding') continue;
      safeHeaders[k] = v;
    }
  }

  const resp = await fetchWithTimeout(
    options.url,
    {
      method,
      headers: safeHeaders,
      body: options.body,
      redirect: 'follow',
    },
    timeoutMs,
    options.signal
  );

  const headers: Record<string, string> = {};
  resp.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v;
  });
  const url = unwrapInterceptorUrl(resp.url && resp.url.startsWith('http') ? resp.url : options.url);

  if (options.binary) {
    const buf = await resp.arrayBuffer();
    return {
      status: resp.status || 200,
      url,
      headers,
      text: '',
      base64: arrayBufferToBase64(buf),
    };
  }

  const text = await resp.text();
  return {
    status: resp.status || 200,
    url,
    headers,
    text,
  };
}

async function readJsonSafe<T>(resp: Response): Promise<{ ok: true; data: T } | { ok: false; isHtml: boolean }> {
  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  const text = await resp.text();
  const trimmed = text.trim();
  const looksHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<');
  if (looksHtml) {
    return { ok: false, isHtml: true };
  }
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, isHtml: false };
  }
}

export interface BrowseRequestPayload {
  url: string;
  userAgent: string;
  sendDnt: boolean;
  noCache: boolean;
  route: Route;
  proxyUrl: string;
  strictProxy: boolean;
  textZoom: number;
  highContrast: boolean;
  looseText: boolean;
  cosmeticScript: string;
  miniPlayerScript: string;
  miniPlayerEnabled: boolean;
  rtcScript: string;
  earlyScripts: string[];
  lateScripts: string[];
}

export interface BrowseResponsePayload {
  finalUrl?: string;
  originalHost?: string;
  finalHost?: string;
  status?: number;
  contentType?: string;
  title?: string;
  html?: string;
  textSample?: string;
  rawTextLength?: number;
  usedRoute?: Route;
  proxyFallback?: boolean;
  code?: string;
  error?: string;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|ico)(\?.*)?$/i;

async function requestForRoute(
  options: Parameters<typeof nativeHttpRequest>[0]
): Promise<UnifiedHttpResponse> {
  try {
    return await nativeHttpRequest(options);
  } catch (error) {
    if (options.proxyUrl && isNativeCapacitor()) {
      reportProxyFailure(options.proxyUrl);
      await clearProxyOverrideSafe();
    }
    throw error;
  }
}

async function nativeDirectBrowse(
  payload: BrowseRequestPayload,
  signal?: AbortSignal
): Promise<BrowseResponsePayload> {
  let parsed: URL;
  try {
    parsed = new URL(payload.url);
  } catch {
    throw new Error('URL tidak valid.');
  }

  const originalHost = parsed.hostname.toLowerCase().replace(/^www\./, '');
  let usedRoute: Route = payload.route === 'PROXY' ? 'PROXY' : 'DIRECT';
  let proxyFallback = false;

  let routeProxyUrl = payload.proxyUrl;
  if (usedRoute === 'PROXY') {
    // "auto" dicari dan diverifikasi sungguhan; proxy gratis hanya untuk tujuan HTTPS.
    routeProxyUrl = await resolveProxyUrl(payload.proxyUrl, {
      allowFree: parsed.protocol === 'https:',
      signal,
    });
    const reachable = routeProxyUrl
      ? payload.proxyUrl === AUTO_PROXY || (await checkProxyReachableApi(routeProxyUrl))
      : false;
    if (!reachable) {
      if (payload.strictProxy) {
        const err = new Error(
          payload.proxyUrl === AUTO_PROXY
            ? 'Mode wajib proxy aktif, tetapi tidak ada proxy yang berfungsi saat ini. Matikan mode wajib proxy untuk memakai koneksi langsung.'
            : 'Proxy wajib aktif tetapi tidak terjangkau. Di Android, aktifkan aplikasi proxy/VPN (Orbot/WARP) atau matikan mode wajib proxy.'
        ) as Error & { code?: string };
        err.code = 'PROXY_UNREACHABLE';
        throw err;
      }
      usedRoute = 'DIRECT';
      proxyFallback = true;
    }
  }

  if (isNativeCapacitor()) {
    const proxyHttp = getProxyHttpPlugin();
    if (usedRoute === 'PROXY') {
      if (!proxyHttp) {
        throw new Error('Dukungan proxy native tidak tersedia. Perbarui aplikasi untuk memakai proxy.');
      }
      try {
        await withTimeout(
          proxyHttp.setProxy({ proxyUrl: routeProxyUrl }),
          PROXY_PLUGIN_TIMEOUT_MS,
          'Proxy WebView tidak merespons.'
        );
        proxyOverrideActive = true;
      } catch (error) {
        proxyOverrideActive = true; // pastikan dibersihkan
        reportProxyFailure(routeProxyUrl);
        await clearProxyOverrideSafe();
        throw error;
      }
    } else {
      await clearProxyOverrideSafe();
    }
  }

  const headers: Record<string, string> = {
    'User-Agent': payload.userAgent,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/*,*/*;q=0.8',
    'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
  };
  if (payload.sendDnt) {
    headers['DNT'] = '1';
  }
  if (payload.noCache) {
    headers['Cache-Control'] = 'no-cache';
    headers['Pragma'] = 'no-cache';
  }

  const looksBinaryImage = IMAGE_EXT_RE.test(parsed.pathname);
  let upstream = await requestForRoute({
    url: parsed.toString(),
    method: 'GET',
    headers,
    timeoutMs: 18000,
    signal,
    binary: looksBinaryImage,
    proxyUrl: usedRoute === 'PROXY' ? routeProxyUrl : undefined,
  });

  const finalUrl = upstream.url || parsed.toString();
  let finalHost = originalHost;
  try {
    finalHost = new URL(finalUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    // keep originalHost
  }

  const contentType = (upstream.headers['content-type'] || 'text/html').toLowerCase();
  const status = upstream.status || 200;

  if (contentType.startsWith('image/') && !contentType.includes('svg')) {
    if (!upstream.base64) {
      upstream = await requestForRoute({
        url: finalUrl,
        method: 'GET',
        headers,
        timeoutMs: 18000,
        signal,
        binary: true,
        proxyUrl: usedRoute === 'PROXY' ? routeProxyUrl : undefined,
      });
    }
    const b64 = upstream.base64 || '';
    const imgHtml = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#000;display:flex;align-items:center;justify-content:center;min-height:100vh}img{max-width:100%;max-height:100vh;object-fit:contain}</style></head><body><img src="data:${escapeHtml(contentType)};base64,${b64}" alt="" /></body></html>`;
    const fileName = finalUrl.split('/').pop()?.split('?')[0] || 'Gambar';
    return {
      finalUrl,
      originalHost,
      finalHost,
      status,
      contentType,
      title: fileName,
      html: imgHtml,
      textSample: '',
      rawTextLength: 0,
      usedRoute,
      proxyFallback,
    };
  }

  const rawText = upstream.text;
  if (!contentType.includes('html') && !contentType.includes('xml') && !/<html|<body|<!doctype/i.test(rawText.slice(0, 500))) {
    const plainHtml = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:16px;background:#111;color:#e5e5ea;font:13px/1.5 ui-monospace,monospace;white-space:pre-wrap;word-break:break-word}</style></head><body>${escapeHtml(rawText.slice(0, 100000))}</body></html>`;
    return {
      finalUrl,
      originalHost,
      finalHost,
      status,
      contentType,
      title: finalUrl,
      html: plainHtml,
      textSample: rawText.slice(0, 1200),
      rawTextLength: rawText.length,
      usedRoute,
      proxyFallback,
    };
  }

  const patched = patchHtmlDocument({
    rawHtml: rawText,
    finalUrl,
    finalHost,
    textZoom: payload.textZoom,
    highContrast: payload.highContrast,
    looseText: payload.looseText,
    cosmeticScript: payload.cosmeticScript,
    miniPlayerScript: payload.miniPlayerScript,
    miniPlayerEnabled: payload.miniPlayerEnabled,
    rtcScript: payload.rtcScript,
    earlyScripts: payload.earlyScripts,
    lateScripts: payload.lateScripts,
  });

  return {
    finalUrl,
    originalHost,
    finalHost,
    status,
    contentType,
    title: patched.title,
    html: patched.html,
    textSample: patched.textSample,
    rawTextLength: patched.rawTextLength,
    usedRoute,
    proxyFallback,
  };
}

export async function browsePageApi(
  payload: BrowseRequestPayload,
  signal?: AbortSignal
): Promise<BrowseResponsePayload> {
  if (!isNativeCapacitor()) {
    try {
      const resp = await fetch('/api/browse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({ ...payload, proxyUrl: webProxy(payload.proxyUrl) }),
      });
      const parsed = await readJsonSafe<BrowseResponsePayload>(resp);
      if (parsed.ok) {
        if (!resp.ok || !parsed.data.html) {
          const err = new Error(parsed.data.error || `HTTP ${resp.status}`) as Error & {
            code?: string;
          };
          err.code = parsed.data.code;
          throw err;
        }
        return parsed.data;
      }
      if (!parsed.isHtml) {
        throw new Error(`HTTP ${resp.status}`);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      if (err instanceof Error && (err as { code?: string }).code) throw err;
    }
  }

  return nativeDirectBrowse(payload, signal);
}

export async function checkProxyReachableApi(proxyUrlInput: string): Promise<boolean> {
  if (proxyUrlInput === AUTO_PROXY && isNativeCapacitor()) {
    return Boolean(await resolveProxyUrl(AUTO_PROXY, { allowFree: true }));
  }
  const proxyUrl = webProxy(proxyUrlInput);
  if (!isNativeCapacitor()) {
    try {
      const resp = await fetch('/api/proxy/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proxyUrl }),
      });
      const parsed = await readJsonSafe<{ reachable?: boolean }>(resp);
      if (parsed.ok) return Boolean(parsed.data.reachable);
    } catch {
      return false;
    }
  }

  try {
    const u = new URL(proxyUrl);
    const port = Number(u.port);
    if (!u.hostname || !port || port < 1 || port > 65535) return false;
    const plugin = isNativeCapacitor() ? getProxyHttpPlugin() : null;
    if (plugin) {
      try {
        const result = await plugin.probe({ proxyUrl, timeoutMs: 1500 });
        return Boolean(result.reachable);
      } catch {
        // plugin gagal dipanggil: lanjut ke pemeriksaan cadangan di bawah
      }
    }
    // Cadangan: WebView tidak punya soket mentah. Kita kirim satu permintaan HTTP ke host:port proxy.
    // Proxy HTTP menjawab; proxy SOCKS menutup koneksi (tanda ada yang mendengarkan).
    // Hanya galat sambung (ditolak/habis waktu/tidak terjangkau) yang dianggap tidak aktif.
    try {
      await nativeHttpRequest({
        url: `http://${u.hostname}:${port}/`,
        method: 'GET',
        timeoutMs: 1500,
      });
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return !/failed to connect|connection refused|econnrefused|timed? ?out|timeout|waktu koneksi habis|unreachable|no route|unknownhost|unable to resolve|network is|tidak ada respons/i.test(
        msg
      );
    }
  } catch {
    return false;
  }
}

export async function checkEgressApi(proxyUrlInput: string): Promise<{
  ip?: string;
  location?: string;
  isJakarta?: boolean;
  error?: string;
}> {
  let proxyUrl = webProxy(proxyUrlInput);
  if (proxyUrlInput === AUTO_PROXY && isNativeCapacitor()) {
    proxyUrl = await resolveProxyUrl(AUTO_PROXY, { allowFree: true });
    if (!proxyUrl) return { error: 'Tidak ada proxy yang berfungsi saat ini.' };
  }
  if (!isNativeCapacitor()) {
    try {
      const resp = await fetch('/api/egress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proxyUrl }),
      });
      const parsed = await readJsonSafe<{
        ip?: string;
        location?: string;
        isJakarta?: boolean;
        error?: string;
      }>(resp);
      if (parsed.ok) return parsed.data;
    } catch {
      // fall through
    }
  }

  const providers: Array<{
    url: string;
    parse: (json: Record<string, unknown>) => { ip?: string; city?: string; region?: string; country?: string };
  }> = [
    {
      url: 'https://ipapi.co/json/',
      parse: (j) => ({
        ip: typeof j.ip === 'string' ? j.ip : '',
        city: typeof j.city === 'string' ? j.city : '',
        region: typeof j.region === 'string' ? j.region : '',
        country: typeof j.country_name === 'string' ? j.country_name : '',
      }),
    },
    {
      url: 'https://ipwho.is/',
      parse: (j) => ({
        ip: typeof j.ip === 'string' ? j.ip : '',
        city: typeof j.city === 'string' ? j.city : '',
        region: typeof j.region === 'string' ? j.region : '',
        country: typeof j.country === 'string' ? j.country : '',
      }),
    },
    {
      url: 'https://api.ipify.org?format=json',
      parse: (j) => ({
        ip: typeof j.ip === 'string' ? j.ip : '',
      }),
    },
  ];

  let lastError = 'koneksi tidak tersedia';
  for (const p of providers) {
    try {
      const res = await nativeHttpRequest({
        url: p.url,
        method: 'GET',
        headers: {
          'User-Agent': `ModeSL-Android/${APP_VERSION}`,
          Accept: 'application/json',
        },
        timeoutMs: 6500,
        proxyUrl,
      });
      if (res.status < 200 || res.status >= 400) {
        lastError = `HTTP ${res.status}`;
        continue;
      }
      const json = JSON.parse(res.text) as Record<string, unknown>;
      const info = p.parse(json);
      if (!info.ip) continue;

      const location = [info.city, info.region, info.country]
        .filter((v): v is string => Boolean(v && v.trim()))
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .join(', ');
      const isJakarta =
        (info.city || '').toLowerCase().includes('jakarta') ||
        (info.region || '').toLowerCase().includes('jakarta');

      return {
        ip: info.ip,
        location: location || 'lokasi tidak diketahui',
        isJakarta,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'koneksi gagal';
    }
  }

  return {
    error: `Pemeriksaan IP gagal: ${lastError}`,
  };
}

export async function detectNetworkApi(proxyUrlInput: string): Promise<NetworkDetectResult> {
  const proxyUrl = webProxy(proxyUrlInput);
  if (!isNativeCapacitor()) {
    try {
      const resp = await fetch('/api/network/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proxyUrl }),
      });
      const parsed = await readJsonSafe<NetworkDetectResult>(resp);
      if (parsed.ok && resp.ok) return parsed.data;
    } catch {
      // fall through
    }
  }

  // Status "online" harus dari koneksi langsung. Sebelumnya dihitung lewat proxy, sehingga proxy
  // yang mati (mis. Orbot belum jalan) membuat aplikasi tampak tidak punya internet sama sekali.
  const effectiveProxy =
    proxyUrlInput === AUTO_PROXY
      ? await resolveProxyUrl(AUTO_PROXY, { allowFree: true })
      : proxyUrlInput;
  const [proxyReachable, direct] = await Promise.all([
    effectiveProxy
      ? proxyUrlInput === AUTO_PROXY
        ? Promise.resolve(true)
        : checkProxyReachableApi(effectiveProxy)
      : Promise.resolve(false),
    checkEgressApi(''),
  ]);
  const viaProxy = proxyReachable && effectiveProxy ? await checkEgressApi(effectiveProxy) : null;
  const shown = viaProxy?.ip ? viaProxy : direct;
  const internet = {
    online: Boolean(direct.ip || viaProxy?.ip),
    ip: shown.ip,
    location: shown.location,
    isJakarta: shown.isJakarta,
  };

  return {
    proxy: { url: effectiveProxy || proxyUrlInput, reachable: proxyReachable },
    internet,
    interfaces: [],
    recommendedRoute: proxyReachable ? 'PROXY' : 'DIRECT',
    detectedAt: Date.now(),
  };
}

export async function searchExtensionsApi(
  query: string | null,
  site: string | null
): Promise<{ hits?: ExtHit[]; error?: string }> {
  if (!isNativeCapacitor()) {
    try {
      const qs = site
        ? `site=${encodeURIComponent(site)}`
        : `q=${encodeURIComponent(query || '')}`;
      const resp = await fetch(`/api/extensions/search?${qs}`);
      const parsed = await readJsonSafe<{ hits?: ExtHit[]; error?: string }>(resp);
      if (parsed.ok) return parsed.data;
    } catch {
      // fall through
    }
  }

  const targetUrl = site
    ? `https://greasyfork.org/en/scripts/by-site/${encodeURIComponent(site)}.json`
    : `https://greasyfork.org/en/scripts.json?sort=total_installs&q=${encodeURIComponent(
        query || ''
      )}`;

  try {
    const res = await nativeHttpRequest({
      url: targetUrl,
      method: 'GET',
      headers: { 'User-Agent': `ModeSL-Android/${APP_VERSION}`, Accept: 'application/json' },
      timeoutMs: 15000,
    });
    if (res.status < 200 || res.status >= 400) throw new Error(`HTTP ${res.status}`);
    const arr = JSON.parse(res.text) as Array<{
      id?: number | string;
      name?: string;
      description?: string;
      total_installs?: number;
      code_url?: string;
    }>;
    const hits: ExtHit[] = (Array.isArray(arr) ? arr : [])
      .filter(
        (item) =>
          typeof item.code_url === 'string' &&
          (item.code_url.startsWith('https://greasyfork.org/') ||
            item.code_url.startsWith('https://update.greasyfork.org/'))
      )
      .slice(0, 25)
      .map((item) => ({
        id: String(item.id ?? ''),
        name: String(item.name ?? 'Tanpa nama'),
        desc: String(item.description ?? ''),
        installs: Number(item.total_installs ?? 0),
        codeUrl: String(item.code_url ?? ''),
      }));
    return { hits };
  } catch {
    return { error: 'Gagal mencari. Periksa koneksi internet.' };
  }
}

export async function fetchExtensionCodeApi(
  codeUrl: string
): Promise<{ code?: string; error?: string }> {
  if (!isNativeCapacitor()) {
    try {
      const resp = await fetch(`/api/extensions/fetch?url=${encodeURIComponent(codeUrl)}`);
      const parsed = await readJsonSafe<{ code?: string; error?: string }>(resp);
      if (parsed.ok) return parsed.data;
    } catch {
      // fall through
    }
  }

  if (
    !codeUrl.startsWith('https://greasyfork.org/') &&
    !codeUrl.startsWith('https://update.greasyfork.org/')
  ) {
    return { error: 'Sumber skrip tidak diizinkan.' };
  }

  try {
    const res = await nativeHttpRequest({
      url: codeUrl,
      method: 'GET',
      headers: { 'User-Agent': `ModeSL-Android/${APP_VERSION}` },
      timeoutMs: 15000,
    });
    if (res.status < 200 || res.status >= 400) throw new Error(`HTTP ${res.status}`);
    if (res.text.length > 600_000) throw new Error('Terlalu besar');
    return { code: res.text };
  } catch {
    return { error: 'Gagal mengunduh ekstensi.' };
  }
}

export async function updateBlocklistApi(): Promise<{
  count?: number;
  domains?: string[];
  error?: string;
}> {
  if (!isNativeCapacitor()) {
    try {
      const resp = await fetch('/api/blocklist/update', { method: 'POST' });
      const parsed = await readJsonSafe<{ count?: number; domains?: string[]; error?: string }>(
        resp
      );
      if (parsed.ok) return parsed.data;
    } catch {
      // fall through
    }
  }

  try {
    const res = await nativeHttpRequest({
      url: 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
      method: 'GET',
      timeoutMs: 25000,
    });
    if (res.status < 200 || res.status >= 400) throw new Error(`HTTP ${res.status}`);
    const domains = new Set<string>();
    for (const raw of res.text.split(/\r?\n/)) {
      const line = raw.split('#')[0].trim();
      if (!line) continue;
      const parts = line.split(/\s+/);
      const host = (parts.length >= 2 ? parts[1] : parts[0]).toLowerCase();
      if (host === 'localhost' || !host.includes('.') || /^\d/.test(host)) continue;
      domains.add(host);
    }
    return { count: domains.size, domains: Array.from(domains).slice(0, 25000) };
  } catch {
    return { error: 'Gagal memperbarui daftar. Periksa koneksi internet.' };
  }
}

export async function checkForAppUpdateApi(): Promise<{
  currentVersion?: string;
  latestTag?: string;
  releaseUrl?: string;
  error?: string;
}> {
  if (!isNativeCapacitor()) {
    try {
      const resp = await fetch('/api/updates/check');
      const parsed = await readJsonSafe<{
        currentVersion?: string;
        latestTag?: string;
        releaseUrl?: string;
        error?: string;
      }>(resp);
      if (parsed.ok) return parsed.data;
    } catch {
      // fall through
    }
  }

  try {
    const res = await nativeHttpRequest({
      url: 'https://api.github.com/repos/developmentrewind-arch/MySL-by-Rekaulang/releases/latest',
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `ModeSL-Android/${APP_VERSION}`,
      },
      timeoutMs: 15000,
    });
    if (res.status < 200 || res.status >= 400) {
      return { error: `GitHub tidak dapat memberikan informasi rilis (HTTP ${res.status}).` };
    }
    const release = JSON.parse(res.text) as { tag_name?: string; html_url?: string };
    return {
      currentVersion: APP_VERSION,
      latestTag: String(release.tag_name || '').trim(),
      releaseUrl: release.html_url || '',
    };
  } catch {
    return { error: 'Pemeriksaan pembaruan gagal.' };
  }
}

export async function triggerDownloadApi(url: string, fileName: string): Promise<void> {
  if (!isNativeCapacitor()) {
    const a = document.createElement('a');
    a.href = `/api/download?url=${encodeURIComponent(url)}`;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }

  try {
    const res = await nativeHttpRequest({
      url,
      method: 'GET',
      timeoutMs: 30000,
      binary: true,
    });
    if (res.status < 200 || res.status >= 400 || !res.base64) {
      throw new Error(`HTTP ${res.status}`);
    }
    const contentType = res.headers['content-type'] || 'application/octet-stream';
    const dataUrl = `data:${contentType};base64,${res.base64}`;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}
