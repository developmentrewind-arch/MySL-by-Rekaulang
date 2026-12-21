import type { PrefsState, ReaderArticle, ReaderBlock } from '../types';
import { COSMETIC_ADBLOCK_SCRIPT, shouldBlockRequest } from './adblocker';
import { RTC_DISABLE_JS, ScriptManager, VIDEO_MINI_PLAYER_JS } from './scripts';

function safeHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export function extractPlainText(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,svg').forEach((el) => el.remove());
  return (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
}

export function extractReaderArticle(html: string, url: string, fallbackTitle: string): ReaderArticle | null {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const candidates = Array.from(doc.querySelectorAll('article, main, section, div'));
  let best: Element | null = null;
  let maxLen = 0;

  for (const el of candidates) {
    let len = 0;
    for (const child of Array.from(el.children)) {
      if (child.tagName === 'P') {
        len += (child.textContent || '').trim().length;
      }
    }
    if (len > maxLen) {
      maxLen = len;
      best = el;
    }
  }

  if (!best || maxLen < 120) {
    // Fallback: collect all substantial <p> tags
    const paragraphs = Array.from(doc.querySelectorAll('p'))
      .map((p) => (p.textContent || '').trim())
      .filter((t) => t.length >= 40);
    if (paragraphs.length < 2) return null;
    return {
      title: (doc.title || fallbackTitle || safeHost(url)).trim(),
      url,
      blocks: paragraphs.slice(0, 60).map((text) => ({ type: 'p', text })),
    };
  }

  const clone = best.cloneNode(true) as Element;
  clone
    .querySelectorAll('script,style,iframe,nav,aside,form,button,noscript,svg,footer')
    .forEach((el) => el.remove());

  const blocks: ReaderBlock[] = [];
  const walker = clone.querySelectorAll('h1, h2, h3, p, li, img');
  for (const node of Array.from(walker)) {
    const tag = node.tagName.toLowerCase();
    if (tag === 'img') {
      const rawSrc = node.getAttribute('src') || '';
      if (!rawSrc) continue;
      try {
        const resolved = new URL(rawSrc, url);
        if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
          blocks.push({
            type: 'img',
            src: resolved.toString(),
            alt: node.getAttribute('alt') || '',
          });
        }
      } catch {
        // Abaikan gambar tidak valid
      }
      continue;
    }
    const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (tag === 'h1' || tag === 'h2') blocks.push({ type: 'h2', text });
    else if (tag === 'h3') blocks.push({ type: 'h3', text });
    else if (tag === 'li') blocks.push({ type: 'li', text });
    else if (text.length > 2) blocks.push({ type: 'p', text });
  }

  if (!blocks.length) return null;
  return {
    title: (doc.title || fallbackTitle || safeHost(url)).trim(),
    url,
    blocks: blocks.slice(0, 200),
  };
}

export interface BuildFrameResult {
  srcDoc: string;
  blockedCount: number;
}

export function buildSandboxedDocument(
  rawHtml: string,
  pageUrl: string,
  prefs: PrefsState,
  scriptManager: ScriptManager,
  proxied: boolean
): BuildFrameResult {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const host = safeHost(pageUrl);
  let blockedCount = 0;

  // Strip potentially conflicting CSP meta tags inside our sandboxed preview
  doc.querySelectorAll('meta[http-equiv="Content-Security-Policy"]').forEach((m) => m.remove());

  // Strip ad/tracker scripts & iframes statically before rendering
  if (prefs.adBlock) {
    doc.querySelectorAll('script[src], iframe[src], img[src], link[href]').forEach((el) => {
      const attr = el.hasAttribute('src') ? 'src' : 'href';
      const val = el.getAttribute(attr);
      if (!val) return;
      try {
        const resolved = new URL(val, pageUrl);
        if (
          shouldBlockRequest(
            resolved.hostname,
            `${resolved.pathname}${resolved.search}`,
            false
          )
        ) {
          blockedCount += 1;
          el.remove();
        }
      } catch {
        // Abaikan URL tidak valid
      }
    });
  }

  const head = doc.head || doc.documentElement;

  // Base tag so relative assets resolve properly
  let base = doc.querySelector('base');
  if (!base) {
    base = doc.createElement('base');
    head.insertBefore(base, head.firstChild);
  }
  base.setAttribute('href', pageUrl);

  // Viewport / force zoom
  let viewport = doc.querySelector('meta[name="viewport"]');
  if (prefs.forceZoom) {
    if (!viewport) {
      viewport = doc.createElement('meta');
      viewport.setAttribute('name', 'viewport');
      head.appendChild(viewport);
    }
    viewport.setAttribute(
      'content',
      'width=device-width,initial-scale=1,maximum-scale=10,user-scalable=yes'
    );
  }

  // Always-dark styling + accessibility styles
  const a11yCss: string[] = [
    `html { color-scheme: dark; background-color: #0b0b0c; font-size: ${Math.max(50, Math.min(300, prefs.textZoom))}% !important; }`,
  ];
  if (prefs.highContrast) {
    a11yCss.push('html { filter: contrast(1.3) !important; } a { text-decoration: underline !important; }');
  }
  if (prefs.looseText) {
    a11yCss.push(
      'body, body * { line-height: 1.6 !important; letter-spacing: .03em !important; word-spacing: .1em !important; }'
    );
  }
  const styleEl = doc.createElement('style');
  styleEl.setAttribute('data-modesl', 'a11y');
  styleEl.textContent = a11yCss.join('\n');
  head.appendChild(styleEl);

  // Build bridge + feature scripts (early & late)
  const earlyScripts: string[] = [];
  if (proxied) earlyScripts.push(RTC_DISABLE_JS);
  if (prefs.adBlock) earlyScripts.push(COSMETIC_ADBLOCK_SCRIPT);
  for (const s of scriptManager.forPage(host, true)) {
    earlyScripts.push(scriptManager.wrap(s));
  }

  const lateScripts: string[] = [VIDEO_MINI_PLAYER_JS];
  for (const s of scriptManager.forPage(host, false)) {
    lateScripts.push(scriptManager.wrap(s));
  }

  // Bridge script for in-app navigation, find-in-page, and TTS text extraction
  const bridgeScript = `(() => {
    const baseUrl = ${JSON.stringify(pageUrl)};
    document.addEventListener('click', (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
      try {
        const resolved = new URL(href, baseUrl).toString();
        e.preventDefault();
        window.parent.postMessage({ type: 'modesl-nav', url: resolved }, '*');
      } catch (err) {}
    }, true);

    let matches = [];
    let matchIdx = -1;
    function clearHighlights() {
      document.querySelectorAll('mark[data-modesl-find]').forEach(m => {
        const p = m.parentNode;
        if (p) {
          p.replaceChild(document.createTextNode(m.textContent || ''), m);
          p.normalize();
        }
      });
      matches = [];
      matchIdx = -1;
    }
    function highlightTerm(query) {
      clearHighlights();
      if (!query || !document.body) {
        window.parent.postMessage({ type: 'modesl-find-count', current: 0, total: 0 }, '*');
        return;
      }
      const q = query.toLowerCase();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const nodes = [];
      let n;
      while ((n = walker.nextNode())) {
        const p = n.parentElement;
        if (!p || /^(SCRIPT|STYLE|NOSCRIPT|MARK)$/i.test(p.tagName)) continue;
        if ((n.nodeValue || '').toLowerCase().includes(q)) nodes.push(n);
      }
      for (const tn of nodes.slice(0, 150)) {
        const val = tn.nodeValue || '';
        const lower = val.toLowerCase();
        const frag = document.createDocumentFragment();
        let pos = 0;
        let idx;
        while ((idx = lower.indexOf(q, pos)) !== -1) {
          if (idx > pos) frag.appendChild(document.createTextNode(val.slice(pos, idx)));
          const mark = document.createElement('mark');
          mark.setAttribute('data-modesl-find', '1');
          mark.style.cssText = 'background:#ffd60a;color:#000;border-radius:2px;padding:0 1px;';
          mark.textContent = val.slice(idx, idx + query.length);
          frag.appendChild(mark);
          matches.push(mark);
          pos = idx + query.length;
        }
        if (pos < val.length) frag.appendChild(document.createTextNode(val.slice(pos)));
        if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
      }
      if (matches.length > 0) {
        matchIdx = 0;
        focusMatch();
      } else {
        window.parent.postMessage({ type: 'modesl-find-count', current: 0, total: 0 }, '*');
      }
    }
    function focusMatch() {
      matches.forEach((m, i) => {
        m.style.background = i === matchIdx ? '#ff9f0a' : '#ffd60a';
      });
      if (matches[matchIdx]) {
        matches[matchIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      window.parent.postMessage({
        type: 'modesl-find-count',
        current: matches.length ? matchIdx + 1 : 0,
        total: matches.length
      }, '*');
    }
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'modesl-find') highlightTerm(String(d.query || ''));
      if (d.type === 'modesl-find-step' && matches.length) {
        matchIdx = (matchIdx + (d.dir || 1) + matches.length) % matches.length;
        focusMatch();
      }
      if (d.type === 'modesl-find-clear') clearHighlights();
    });
  })();`;

  if (earlyScripts.length) {
    const s = doc.createElement('script');
    s.setAttribute('data-modesl', 'early');
    s.textContent = earlyScripts.join('\n');
    head.appendChild(s);
  }

  const body = doc.body || doc.documentElement;
  const lateEl = doc.createElement('script');
  lateEl.setAttribute('data-modesl', 'late');
  lateEl.textContent = [...lateScripts, bridgeScript].join('\n');
  body.appendChild(lateEl);

  return {
    srcDoc: `<!doctype html>${doc.documentElement.outerHTML}`,
    blockedCount,
  };
}
