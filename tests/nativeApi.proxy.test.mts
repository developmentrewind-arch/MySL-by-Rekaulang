import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

// Simulasi minimal jembatan native Capacitor (Android): @capacitor/core hanya memerlukan
// androidBridge (deteksi platform), PluginHeaders, dan nativePromise.
type Handler = (options: Record<string, unknown>) => Promise<unknown> | unknown;
const handlers: Record<string, Record<string, Handler>> = {};
const g = globalThis as unknown as Record<string, unknown>;

let proxyRequestCalls: Array<Record<string, unknown>>;
let directRequestCalls: Array<Record<string, unknown>>;
let probeResult = true;
let setProxyCalls: string[];
let clearProxyCalls: number;
let proxyRequestError: Error | null;

g.window = globalThis;
g.androidBridge = {};
g.Capacitor = {
  PluginHeaders: [
    { name: 'CapacitorHttp', methods: [{ name: 'request', rtype: 'promise' }] },
    {
      name: 'ProxyHttp',
      methods: ['request', 'probe', 'setProxy', 'clearProxy'].map((name) => ({
        name,
        rtype: 'promise',
      })),
    },
  ],
  nativePromise: async (plugin: string, method: string, options: Record<string, unknown>) => {
    const handler = handlers[plugin]?.[method];
    if (!handler) throw new Error(`${plugin}.${method} is not implemented`);
    return handler(options);
  },
};

const { browsePageApi, checkProxyReachableApi, detectNetworkApi, nativeHttpRequest } = await import(
  '../src/lib/nativeApi.ts'
);

const html = (title: string) =>
  `<html><head><title>${title}</title></head><body>${title}</body></html>`;

function installHandlers() {
  proxyRequestCalls = [];
  directRequestCalls = [];
  setProxyCalls = [];
  clearProxyCalls = 0;
  probeResult = true;
  proxyRequestError = null;
  g.androidBridge = {};
  handlers.CapacitorHttp = {
    request: (options) => {
      directRequestCalls.push(options);
      return {
        data: html('direct'),
        status: 200,
        url: 'https://example.com/final',
        headers: { 'content-type': 'text/html' },
      };
    },
  };
  handlers.ProxyHttp = {
    request: (options) => {
      proxyRequestCalls.push(options);
      if (proxyRequestError) throw proxyRequestError;
      return { data: html('proxied'), status: 200, headers: { 'content-type': 'text/html' } };
    },
    probe: () => ({ reachable: probeResult }),
    setProxy: ({ proxyUrl }) => {
      setProxyCalls.push(String(proxyUrl));
    },
    clearProxy: () => {
      clearProxyCalls += 1;
    },
  };
}

beforeEach(installHandlers);
afterEach(() => {
  g.androidBridge = {};
});

const payload = (overrides: Record<string, unknown> = {}) => ({
  url: 'https://example.com/',
  userAgent: 'ModeSL test',
  sendDnt: true,
  noCache: false,
  route: 'DIRECT' as const,
  proxyUrl: 'socks5://127.0.0.1:9050',
  strictProxy: false,
  textZoom: 100,
  highContrast: false,
  looseText: false,
  cosmeticScript: '',
  miniPlayerScript: '',
  miniPlayerEnabled: false,
  rtcScript: '',
  earlyScripts: [],
  lateScripts: [],
  ...overrides,
});

test('permintaan langsung memakai CapacitorHttp resmi dan mengembalikan URL akhir asli', async () => {
  const response = await browsePageApi(payload());
  assert.equal(response.finalUrl, 'https://example.com/final');
  assert.equal(response.usedRoute, 'DIRECT');
  assert.equal(directRequestCalls.length, 1);
  assert.equal((directRequestCalls[0].headers as Record<string, string>)['User-Agent'], 'ModeSL test');
  assert.equal(proxyRequestCalls.length, 0);
  // Tidak ada override proxy yang dipasang aplikasi, jadi tidak ada yang perlu dibersihkan.
  assert.equal(clearProxyCalls, 0);
});

test('permintaan lewat SOCKS memakai proxy native yang dikonfigurasi', async () => {
  const response = await nativeHttpRequest({
    url: 'https://example.com',
    proxyUrl: 'socks5://127.0.0.1:9050',
    headers: { Accept: 'text/html' },
  });
  assert.equal(response.status, 200);
  assert.equal(response.text.includes('proxied'), true);
  assert.equal(proxyRequestCalls.length, 1);
  assert.equal(proxyRequestCalls[0].proxyUrl, 'socks5://127.0.0.1:9050');
  assert.equal(directRequestCalls.length, 0);
});

test('permintaan proxy tidak pernah jatuh diam-diam ke fetch browser pada build non-native', async () => {
  g.androidBridge = undefined;
  await assert.rejects(
    nativeHttpRequest({ url: 'https://example.com/', proxyUrl: 'socks5://127.0.0.1:9050' }),
    /aplikasi native/i
  );
});

test('pemeriksaan proxy memakai probe TCP di perangkat', async () => {
  assert.equal(await checkProxyReachableApi('socks5://127.0.0.1:9050'), true);
  probeResult = false;
  assert.equal(await checkProxyReachableApi('socks5://127.0.0.1:9050'), false);
});

test('pemeriksaan proxy tetap berfungsi bila pemanggilan probe plugin gagal (cadangan HTTP)', async () => {
  handlers.ProxyHttp.probe = () => {
    throw new Error('ProxyHttp.probe is not implemented');
  };
  handlers.CapacitorHttp.request = (options) => {
    const url = String(options.url);
    if (url.includes(':9050')) throw new Error('Failed to connect to localhost/127.0.0.1:9050');
    throw new Error('unexpected end of stream');
  };
  assert.equal(await checkProxyReachableApi('socks5://127.0.0.1:9050'), false);
  assert.equal(await checkProxyReachableApi('socks5://127.0.0.1:9051'), true);
});

test('browsing native menerapkan proxy WebView dan mengambil halaman lewat proxy', async () => {
  const response = await browsePageApi(payload({ route: 'PROXY', strictProxy: true }));
  assert.equal(response.usedRoute, 'PROXY');
  assert.deepEqual(setProxyCalls, ['socks5://127.0.0.1:9050']);
  assert.equal(proxyRequestCalls[0].proxyUrl, 'socks5://127.0.0.1:9050');
  assert.equal(directRequestCalls.length, 0);
});

test('mode wajib proxy menolak navigasi bila endpoint SOCKS tidak terjangkau', async () => {
  probeResult = false;
  await assert.rejects(
    browsePageApi(payload({ route: 'PROXY', strictProxy: true })),
    (error: unknown) => (error as Error & { code?: string }).code === 'PROXY_UNREACHABLE'
  );
  assert.equal(proxyRequestCalls.length, 0);
  assert.equal(setProxyCalls.length, 0);
});

test('tanpa mode wajib proxy, proxy mati otomatis beralih ke koneksi langsung', async () => {
  probeResult = false;
  const response = await browsePageApi(payload({ route: 'PROXY', strictProxy: false }));
  assert.equal(response.usedRoute, 'DIRECT');
  assert.equal(response.proxyFallback, true);
  assert.equal(directRequestCalls.length, 1);
  assert.equal(proxyRequestCalls.length, 0);
});

test('kegagalan permintaan proxy membersihkan override WebView sebelum galat dilempar', async () => {
  proxyRequestError = new Error('proxy connection failed');
  await assert.rejects(browsePageApi(payload({ route: 'PROXY', strictProxy: true })), /proxy connection failed/);
  assert.equal(clearProxyCalls >= 1, true);
});

test('navigasi langsung tidak pernah menunggu clearProxy yang menggantung', async () => {
  await browsePageApi(payload({ route: 'PROXY', strictProxy: true })); // memasang override
  handlers.ProxyHttp.clearProxy = () => new Promise(() => undefined); // listener WebView tidak pernah terpanggil
  const started = Date.now();
  const response = await browsePageApi(payload({ route: 'DIRECT' }));
  assert.equal(response.usedRoute, 'DIRECT');
  assert.equal(response.html.includes('direct'), true);
  assert.equal(Date.now() - started < 4000, true);
});

test('status online dihitung dari koneksi langsung walau proxy mati', async () => {
  probeResult = false; // Orbot tidak berjalan
  handlers.CapacitorHttp.request = (options) => {
    directRequestCalls.push(options);
    return {
      status: 200,
      url: String(options.url),
      headers: { 'content-type': 'application/json' },
      data: JSON.stringify({ ip: '36.1.2.3', city: 'Banjarmasin', region: 'South Kalimantan', country_name: 'Indonesia' }),
    };
  };
  const result = await detectNetworkApi('socks5://127.0.0.1:9050');
  assert.equal(result.proxy.reachable, false);
  assert.equal(result.internet.online, true);
  assert.equal(result.internet.ip, '36.1.2.3');
  assert.equal(result.recommendedRoute, 'DIRECT');
  assert.equal(proxyRequestCalls.length, 0);
});

test('bila proxy aktif, IP yang ditampilkan adalah IP keluar proxy dan online tetap benar', async () => {
  probeResult = true;
  const json = (ip: string, city: string) =>
    JSON.stringify({ ip, city, region: 'Jakarta', country_name: 'Indonesia' });
  handlers.CapacitorHttp.request = (options) => ({
    status: 200, url: String(options.url), headers: {}, data: json('36.1.2.3', 'Banjarmasin'),
  });
  handlers.ProxyHttp.request = (options) => {
    proxyRequestCalls.push(options);
    return { status: 200, headers: {}, data: json('103.9.9.9', 'Jakarta') };
  };
  const result = await detectNetworkApi('socks5://127.0.0.1:9050');
  assert.equal(result.internet.online, true);
  assert.equal(result.internet.ip, '103.9.9.9');
  assert.equal(result.internet.isJakarta, true);
  assert.equal(result.recommendedRoute, 'PROXY');
});
