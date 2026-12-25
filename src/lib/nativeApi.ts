import { NetworkDetectResult, DetectedRouter } from '../components/NetworkDetectSheet';
import { APP_VERSION, ExtHit, Route } from '../types';
import { escapeHtml, patchHtmlDocument } from './htmlBridge';

export function isNativeCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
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

  if (usedRoute === 'PROXY') {
    const reachable = await checkProxyReachableApi(payload.proxyUrl);
    if (!reachable) {
      if (payload.strictProxy) {
        const err = new Error(
          'Proxy wajib aktif tetapi tidak terjangkau. Di Android, aktifkan aplikasi proxy/VPN (Orbot/WARP) atau matikan mode wajib proxy.'
        ) as Error & { code?: string };
        err.code = 'PROXY_UNREACHABLE';
        throw err;
      }
      usedRoute = 'DIRECT';
      proxyFallback = true;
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

  const upstream = await fetchWithTimeout(
    parsed.toString(),
    { method: 'GET', headers, redirect: 'follow' },
    15000,
    signal
  );

  const finalUrl = upstream.url || parsed.toString();
  let finalHost = originalHost;
  try {
    finalHost = new URL(finalUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    // keep originalHost
  }
  const contentType = (upstream.headers.get('content-type') || 'text/html').toLowerCase();
  const status = upstream.status || 200;

  if (contentType.startsWith('image/')) {
    const buf = await upstream.arrayBuffer();
    const b64 = arrayBufferToBase64(buf);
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

  if (!contentType.includes('html') && !contentType.includes('xml')) {
    const text = await upstream.text();
    const plainHtml = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:16px;background:#111;color:#e5e5ea;font:13px/1.5 ui-monospace,monospace;white-space:pre-wrap;word-break:break-word}</style></head><body>${escapeHtml(text.slice(0, 100000))}</body></html>`;
    return {
      finalUrl,
      originalHost,
      finalHost,
      status,
      contentType,
      title: finalUrl,
      html: plainHtml,
      textSample: text.slice(0, 1200),
      rawTextLength: text.length,
      usedRoute,
      proxyFallback,
    };
  }

  const rawHtml = await upstream.text();
  const patched = patchHtmlDocument({
    rawHtml,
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
        body: JSON.stringify(payload),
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
      // Fall through to native/direct fetch only if backend returned static HTML (no Express)
      if (err instanceof Error && (err as { code?: string }).code) throw err;
    }
  }

  return nativeDirectBrowse(payload, signal);
}

export async function checkProxyReachableApi(proxyUrl: string): Promise<boolean> {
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

  // In Capacitor Android, probe HTTP proxy endpoint if configured; SOCKS5 ports cannot be opened via WebView fetch
  try {
    const u = new URL(proxyUrl);
    const port = Number(u.port);
    if (!u.hostname || !port || port < 1 || port > 65535) return false;
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      await fetchWithTimeout(`http://${u.hostname}:${port}/`, { method: 'GET' }, 1200);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function checkEgressApi(proxyUrl: string): Promise<{
  ip?: string;
  location?: string;
  isJakarta?: boolean;
  error?: string;
}> {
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

  try {
    const resp = await fetchWithTimeout(
      'https://ipapi.co/json/',
      { headers: { 'User-Agent': `ModeSL-Android/${APP_VERSION}` } },
      8000
    );
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = (await resp.json()) as {
      ip?: string;
      city?: string;
      region?: string;
      country_name?: string;
    };
    const location = [json.city, json.region, json.country_name]
      .filter((v): v is string => Boolean(v && v.trim()))
      .filter((v, idx, arr) => arr.indexOf(v) === idx)
      .join(', ');
    const isJakarta =
      (json.city || '').toLowerCase().includes('jakarta') ||
      (json.region || '').toLowerCase().includes('jakarta');
    return {
      ip: json.ip || '',
      location: location || 'lokasi tidak diketahui',
      isJakarta,
    };
  } catch (err) {
    return {
      error: `Pemeriksaan IP gagal: ${err instanceof Error ? err.message : 'koneksi tidak tersedia'}`,
    };
  }
}

async function probeRouterDirect(host: string): Promise<DetectedRouter | null> {
  const started = Date.now();
  try {
    const resp = await fetchWithTimeout(
      `http://${host}/himiapi/json`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json, text/plain, */*',
          'Content-Type': 'application/json;charset=UTF-8',
        },
        body: JSON.stringify({ cmdid: 'getallstatus', sessionId: '' }),
      },
      1400
    );
    const text = await resp.text();
    const isMiFiApi =
      text.includes('"reply"') || text.includes('SessionOut') || text.includes('cmdid');
    return {
      host,
      reachable: true,
      isMiFiApi,
      label: isMiFiApi ? 'Router MiFi M6 (API terdeteksi)' : 'Server / Gateway HTTP aktif',
      latencyMs: Date.now() - started,
    };
  } catch {
    try {
      await fetchWithTimeout(`http://${host}/`, { method: 'GET' }, 1100);
      return {
        host,
        reachable: true,
        isMiFiApi: false,
        label: 'Server / Gateway HTTP aktif',
        latencyMs: Date.now() - started,
      };
    } catch {
      return null;
    }
  }
}

export async function detectNetworkApi(
  proxyUrl: string,
  customRouterHost: string
): Promise<NetworkDetectResult> {
  if (!isNativeCapacitor()) {
    try {
      const resp = await fetch('/api/network/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proxyUrl, customRouterHost }),
      });
      const parsed = await readJsonSafe<NetworkDetectResult>(resp);
      if (parsed.ok && resp.ok) return parsed.data;
    } catch {
      // fall through
    }
  }

  const candidateSet = new Set<string>();
  const cleanCustom = customRouterHost
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/[/#?].*$/, '');
  if (cleanCustom) candidateSet.add(cleanCustom);
  ['192.168.100.1', '192.168.8.1', '192.168.1.1', '192.168.0.1', '192.168.43.1', '10.0.0.1'].forEach(
    (h) => candidateSet.add(h)
  );

  const [proxyReachable, internet, probed] = await Promise.all([
    proxyUrl ? checkProxyReachableApi(proxyUrl) : Promise.resolve(false),
    checkEgressApi(proxyUrl).then((res) =>
      res.ip
        ? {
            online: true,
            ip: res.ip,
            location: res.location,
            isJakarta: res.isJakarta,
          }
        : { online: false }
    ),
    Promise.all(Array.from(candidateSet).map((h) => probeRouterDirect(h))),
  ]);

  const routers = probed
    .filter((r): r is DetectedRouter => Boolean(r))
    .sort((a, b) => Number(b.isMiFiApi) - Number(a.isMiFiApi) || a.latencyMs - b.latencyMs);

  return {
    proxy: { url: proxyUrl, reachable: proxyReachable },
    internet,
    interfaces: [],
    routers,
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
    const resp = await fetchWithTimeout(
      targetUrl,
      { headers: { 'User-Agent': `ModeSL-Android/${APP_VERSION}`, Accept: 'application/json' } },
      15000
    );
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const arr = (await resp.json()) as Array<{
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
    const resp = await fetchWithTimeout(
      codeUrl,
      { headers: { 'User-Agent': `ModeSL-Android/${APP_VERSION}` } },
      15000
    );
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const code = await resp.text();
    if (code.length > 600_000) throw new Error('Terlalu besar');
    return { code };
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
    const resp = await fetchWithTimeout(
      'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
      {},
      25000
    );
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const text = await resp.text();
    const domains = new Set<string>();
    for (const raw of text.split(/\r?\n/)) {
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
    const resp = await fetchWithTimeout(
      'https://api.github.com/repos/developmentrewind-arch/MySL-by-Rekaulang/releases/latest',
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `ModeSL-Android/${APP_VERSION}`,
        },
      },
      15000
    );
    if (!resp.ok) {
      return { error: `GitHub tidak dapat memberikan informasi rilis (HTTP ${resp.status}).` };
    }
    const release = (await resp.json()) as { tag_name?: string; html_url?: string };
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
    const resp = await fetchWithTimeout(url, {}, 30000);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const blob = await resp.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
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
