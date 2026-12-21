import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const MAX_RESPONSE_BYTES = 2_000_000;
const DEFAULT_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const WIN_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const IOS_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const DESKTOP_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const GREASY_FORK_ALLOWED_HOSTS = new Set([
  'greasyfork.org',
  'update.greasyfork.org',
]);

function isPrivateIp(address: string): boolean {
  if (net.isIPv4(address)) {
    const parts = address.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(address)) {
    const lower = address.toLowerCase();
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:192.168.') ||
      lower.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL tidak valid.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Hanya protokol http dan https yang diizinkan.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Alamat lokal tidak diizinkan.');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('Alamat IP privat tidak diizinkan.');
    }
    return parsed;
  }
  const records = await dns.lookup(hostname, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new Error('Alamat host mengarah ke jaringan privat.');
  }
  return parsed;
}

async function readLimitedText(res: globalThis.Response, maxBytes = MAX_RESPONSE_BYTES): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return await res.text();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        reader.cancel().catch(() => {});
        throw new Error('Ukuran respons terlalu besar.');
      }
      chunks.push(value);
    }
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

function userAgentFor(mode: string, desktop: boolean): string {
  if (desktop) {
    return mode === '1' ? WIN_UA : DESKTOP_UA;
  }
  if (mode === '1') return WIN_UA;
  if (mode === '2') return IOS_UA;
  return DEFAULT_UA;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, app: 'ModeSL by Reka', version: '2.1.0' });
  });

  // Safe page fetch proxy for in-browser preview, reader mode, block detection, and find-in-page.
  app.get('/api/page', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '');
    const uaMode = String(req.query.ua || '0');
    const desktop = req.query.desktop === '1';
    const dnt = req.query.dnt === '1';
    const noCache = req.query.noCache === '1';

    if (!rawUrl) {
      res.status(400).json({ error: 'Parameter url diperlukan.' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const target = await assertSafePublicUrl(rawUrl);
      const headers: Record<string, string> = {
        'User-Agent': userAgentFor(uaMode, desktop),
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
      };
      if (dnt) {
        headers['DNT'] = '1';
        headers['Sec-GPC'] = '1';
      }
      if (noCache) {
        headers['Cache-Control'] = 'no-cache';
        headers['Pragma'] = 'no-cache';
      }

      const upstream = await fetch(target.toString(), {
        method: 'GET',
        headers,
        redirect: 'follow',
        signal: controller.signal,
      });

      const finalUrl = upstream.url || target.toString();
      const contentType = upstream.headers.get('content-type') || 'text/html; charset=utf-8';
      const isHtml =
        contentType.includes('text/html') || contentType.includes('application/xhtml+xml');
      const isText = isHtml || contentType.startsWith('text/') || contentType.includes('json');

      if (!isText) {
        res.status(200).json({
          url: finalUrl,
          status: upstream.status,
          contentType,
          binary: true,
          html: '',
          title: new URL(finalUrl).hostname,
        });
        return;
      }

      const body = await readLimitedText(upstream);
      const titleMatch = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = titleMatch
        ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 180)
        : new URL(finalUrl).hostname;

      res.status(200).json({
        url: finalUrl,
        status: upstream.status,
        contentType,
        binary: false,
        title,
        html: body,
      });
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.name === 'AbortError'
            ? 'Koneksi habis waktu (15 detik).'
            : error.message
          : 'Gagal mengambil halaman.';
      res.status(502).json({ error: msg });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Greasy Fork search proxy (avoids CORS in browser).
  app.get('/api/greasyfork/search', async (req: Request, res: Response) => {
    const query = String(req.query.q || '').trim();
    const site = String(req.query.site || '').trim();
    if (!query && !site) {
      res.status(400).json({ error: 'Masukkan kata kunci atau nama situs.' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const safeSite = site.replace(/[^a-zA-Z0-9.-]/g, '');
      const url = safeSite
        ? `https://greasyfork.org/en/scripts/by-site/${encodeURIComponent(safeSite)}.json`
        : `https://greasyfork.org/en/scripts.json?sort=total_installs&q=${encodeURIComponent(query)}`;

      const upstream = await fetch(url, {
        headers: { 'User-Agent': DEFAULT_UA, Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!upstream.ok) {
        throw new Error(`HTTP ${upstream.status}`);
      }
      const raw = await readLimitedText(upstream, 1_000_000);
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) {
        res.json({ hits: [] });
        return;
      }
      const hits = arr
        .slice(0, 25)
        .filter(
          (o: Record<string, unknown>) =>
            typeof o.code_url === 'string' &&
            (o.code_url.startsWith('https://greasyfork.org/') ||
              o.code_url.startsWith('https://update.greasyfork.org/'))
        )
        .map((o: Record<string, unknown>) => ({
          id: String(o.id ?? ''),
          name: String(o.name ?? 'Tanpa nama'),
          desc: String(o.description ?? ''),
          installs: Number(o.total_installs ?? 0),
          codeUrl: String(o.code_url),
        }));
      res.json({ hits });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal mencari ekstensi.';
      res.status(502).json({ error: msg });
    } finally {
      clearTimeout(timeout);
    }
  });

  app.get('/api/greasyfork/script', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '');
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'URL skrip tidak valid.' });
      return;
    }
    if (
      parsed.protocol !== 'https:' ||
      !GREASY_FORK_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())
    ) {
      res.status(403).json({ error: 'Sumber skrip tidak diizinkan.' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const upstream = await fetch(parsed.toString(), {
        headers: { 'User-Agent': DEFAULT_UA },
        signal: controller.signal,
      });
      if (!upstream.ok) {
        throw new Error(`HTTP ${upstream.status}`);
      }
      const code = await readLimitedText(upstream, 600_000);
      res.json({ code });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal mengunduh ekstensi.';
      res.status(502).json({ error: msg });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Blocklist update from StevenBlack hosts (returns domain subset count + sample list).
  app.post('/api/blocklist/update', async (_req: Request, res: Response) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const upstream = await fetch(
        'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
        { signal: controller.signal }
      );
      if (!upstream.ok) {
        throw new Error(`HTTP ${upstream.status}`);
      }
      const text = await readLimitedText(upstream, 6_000_000);
      const domains: string[] = [];
      const seen = new Set<string>();
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.split('#')[0].trim();
        if (!line) continue;
        const parts = line.split(/\s+/);
        const host = (parts.length >= 2 ? parts[1] : parts[0]).toLowerCase();
        if (!host || host === 'localhost' || !host.includes('.') || /^\d/.test(host)) continue;
        if (!seen.has(host)) {
          seen.add(host);
          domains.push(host);
        }
      }
      res.json({ count: domains.length, domains: domains.slice(0, 5000) });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memperbarui daftar blokir.';
      res.status(502).json({ error: msg });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Check egress IP via ipapi.co (ported from MainActivity.checkProxyEgress).
  app.get('/api/proxy-egress', async (_req: Request, res: Response) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const upstream = await fetch('https://ipapi.co/json/', {
        headers: { 'User-Agent': 'ModeSL-Web/2.1.0', Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!upstream.ok) {
        throw new Error(`HTTP ${upstream.status}`);
      }
      const json = (await upstream.json()) as Record<string, unknown>;
      const ip = String(json.ip || '');
      if (!ip) throw new Error('Layanan tidak mengembalikan IP');
      const city = String(json.city || '');
      const region = String(json.region || '');
      const country = String(json.country_name || '');
      const location = Array.from(new Set([city, region, country].filter(Boolean))).join(', ');
      const isJakarta =
        city.toLowerCase().includes('jakarta') || region.toLowerCase().includes('jakarta');
      res.json({ ip, location: location || 'lokasi tidak diketahui', isJakarta });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'koneksi tidak tersedia';
      res.status(502).json({ error: msg });
    } finally {
      clearTimeout(timeout);
    }
  });

  // GitHub Releases check (ported from AppUpdater.kt).
  app.get('/api/releases/latest', async (_req: Request, res: Response) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const upstream = await fetch(
        'https://api.github.com/repos/developmentrewind-arch/MySL-by-Rekaulang/releases/latest',
        {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'ModeSL-Web',
          },
          signal: controller.signal,
        }
      );
      if (!upstream.ok) {
        throw new Error(`GitHub tidak dapat memberikan informasi rilis (HTTP ${upstream.status}).`);
      }
      const release = (await upstream.json()) as Record<string, unknown>;
      const assets = Array.isArray(release.assets)
        ? (release.assets as Array<Record<string, unknown>>)
        : [];
      const apk = assets.find(
        (a) => typeof a.name === 'string' && a.name.toLowerCase() === 'modesl.apk'
      );
      res.json({
        tag: String(release.tag_name || ''),
        name: String(release.name || release.tag_name || ''),
        htmlUrl: String(release.html_url || ''),
        apkUrl: apk ? String(apk.browser_download_url || '') : null,
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Pemeriksaan pembaruan gagal.';
      res.status(502).json({ error: msg });
    } finally {
      clearTimeout(timeout);
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`ModeSL by Reka server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
