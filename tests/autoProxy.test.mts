import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutoProxyDeps, CachedProxy, createAutoProxyResolver, parseProxyList } from '../src/lib/autoProxy.ts';

function fakeDeps(overrides: Partial<AutoProxyDeps> = {}): AutoProxyDeps & { time: { t: number } } {
  const time = { t: 1_000_000 };
  let stored: CachedProxy | null = null;
  const base: AutoProxyDeps = {
    fetchText: async () => '',
    probe: async () => false,
    verify: async () => null,
    directIp: async () => '36.1.1.1',
    now: () => time.t,
    load: () => stored,
    save: (v) => {
      stored = v;
    },
    random: () => 0.5,
  };
  return Object.assign({}, base, overrides, { time });
}

test('parseProxyList: menerima ip:port tanpa skema, dengan skema, menolak IP privat/loopback', () => {
  const text = [
    '103.103.146.149:7080',
    'socks5://69.61.200.104:36181',
    'http://45.9.9.9:8080',
    '127.0.0.1:9050', // loopback, ditolak
    '10.0.0.5:1080', // privat, ditolak
    '192.168.1.1:1080', // privat, ditolak
    'bukan-baris-valid',
    '',
    'socks5://103.103.146.149:7080', // duplikat ip:port tetapi skema beda -> dua URL berbeda tetap diizinkan
  ].join('\n');
  const result = parseProxyList(text, 'socks5');
  assert.deepEqual(result, [
    'socks5://103.103.146.149:7080',
    'socks5://69.61.200.104:36181',
    'http://45.9.9.9:8080',
  ]);
});

test('proxy lokal (Orbot) dipakai bila aktif dan terverifikasi, tanpa menyentuh proxy gratis', async () => {
  const fetchCalls: string[] = [];
  const deps = fakeDeps({
    probe: async (url) => url === 'socks5://127.0.0.1:9050',
    verify: async (url) => (url === 'socks5://127.0.0.1:9050' ? '103.9.9.9' : null),
    fetchText: async (url) => {
      fetchCalls.push(url);
      return '';
    },
  });
  const resolver = createAutoProxyResolver(deps);
  const url = await resolver.resolve({ allowFree: true });
  assert.equal(url, 'socks5://127.0.0.1:9050');
  assert.equal(fetchCalls.length, 0);
  assert.equal(resolver.peek()?.source, 'local');
});

test('tanpa proxy lokal: mengambil daftar gratis, memakai kandidat pertama yang hidup dan terverifikasi', async () => {
  const alive = new Set(['socks5://1.2.3.4:1080', 'socks5://5.6.7.8:1080']);
  const deps = fakeDeps({
    fetchText: async () => '1.2.3.4:1080\n5.6.7.8:1080\n9.9.9.9:1080',
    probe: async (url) => alive.has(url),
    verify: async (url) => (url === 'socks5://5.6.7.8:1080' ? '77.1.1.1' : null),
  });
  const resolver = createAutoProxyResolver(deps);
  const url = await resolver.resolve({ allowFree: true });
  assert.equal(url, 'socks5://5.6.7.8:1080');
  assert.equal(resolver.peek()?.ip, '77.1.1.1');
  assert.equal(resolver.peek()?.source, 'free');
});

test('allowFree=false (konten HTTP) tidak pernah mengambil daftar proxy gratis', async () => {
  let fetched = false;
  const deps = fakeDeps({
    fetchText: async () => {
      fetched = true;
      return '1.2.3.4:1080';
    },
  });
  const resolver = createAutoProxyResolver(deps);
  const url = await resolver.resolve({ allowFree: false });
  assert.equal(url, '');
  assert.equal(fetched, false);
});

test('bila tidak ada proxy yang hidup, mengembalikan string kosong (bukan galat)', async () => {
  const deps = fakeDeps({ fetchText: async () => '1.2.3.4:1080\n5.6.7.8:1080' });
  const resolver = createAutoProxyResolver(deps);
  const url = await resolver.resolve({ allowFree: true });
  assert.equal(url, '');
});

test('IP keluar proxy sama dengan IP langsung -> proxy ditolak (transparan/tidak berfungsi)', async () => {
  const deps = fakeDeps({
    probe: async (url) => url === 'socks5://127.0.0.1:9050',
    verify: async () => '36.1.1.1', // sama dengan directIp
  });
  const resolver = createAutoProxyResolver(deps);
  const url = await resolver.resolve({ allowFree: true });
  assert.equal(url, '');
});

test('proxy yang sudah tersimpan dan masih hidup dipakai lagi tanpa pencarian baru', async () => {
  let discovered = 0;
  const deps = fakeDeps({
    load: () => ({ url: 'socks5://9.9.9.9:1080', ip: '9.9.9.9', source: 'free', verifiedAt: 1_000_000 }),
    probe: async () => true,
    fetchText: async () => {
      discovered++;
      return '';
    },
  });
  const resolver = createAutoProxyResolver(deps);
  const url = await resolver.resolve({ allowFree: true });
  assert.equal(url, 'socks5://9.9.9.9:1080');
  assert.equal(discovered, 0);
});

test('markBad membersihkan cache dan proxy itu tidak dipilih lagi pada pencarian berikutnya', async () => {
  const deps = fakeDeps({
    load: () => ({ url: 'socks5://9.9.9.9:1080', ip: '9.9.9.9', source: 'free', verifiedAt: 1_000_000 }),
    probe: async (url) => url === 'socks5://9.9.9.9:1080' || url === 'socks5://8.8.8.8:1080',
    fetchText: async () => '9.9.9.9:1080\n8.8.8.8:1080',
    verify: async (url) => (url === 'socks5://8.8.8.8:1080' ? '88.8.8.8' : null),
  });
  const resolver = createAutoProxyResolver(deps);
  assert.equal(await resolver.resolve({ allowFree: true }), 'socks5://9.9.9.9:1080');
  resolver.markBad('socks5://9.9.9.9:1080');
  const next = await resolver.resolve({ allowFree: true });
  assert.equal(next, 'socks5://8.8.8.8:1080');
});

test('cache kedaluwarsa (TTL lewat) memicu probe ulang, bukan dipakai buta', async () => {
  const deps = fakeDeps({
    load: () => ({ url: 'socks5://9.9.9.9:1080', ip: '9.9.9.9', source: 'free', verifiedAt: 1_000_000 - 20 * 60 * 1000 }),
    probe: async () => false,
    fetchText: async () => '',
  });
  const resolver = createAutoProxyResolver(deps);
  const url = await resolver.resolve({ allowFree: true });
  assert.equal(url, '');
});
