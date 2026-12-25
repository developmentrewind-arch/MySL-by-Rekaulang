export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildInjectedHeadHtml(options: {
  finalUrl: string;
  textZoom: number;
  highContrast: boolean;
  looseText: boolean;
}): string {
  let a11yCss = `html { color-scheme: dark; }`;
  if (options.textZoom !== 100) {
    a11yCss += ` body { zoom: ${(options.textZoom / 100).toFixed(2)}; }`;
  }
  if (options.highContrast) {
    a11yCss += ` html { filter: contrast(1.3) !important; } a { text-decoration: underline !important; }`;
  }
  if (options.looseText) {
    a11yCss += ` body, body * { line-height: 1.6 !important; letter-spacing: .03em !important; word-spacing: .1em !important; }`;
  }
  return (
    `<base href="${escapeHtml(options.finalUrl)}" target="_self" />` +
    `<style id="modesl-a11y-style">${a11yCss}</style>`
  );
}

export function buildBridgeScript(options: {
  finalUrl: string;
  cosmeticScript: string;
  miniPlayerScript: string;
  miniPlayerEnabled: boolean;
  rtcScript: string;
  earlyScripts: string[];
  lateScripts: string[];
}): string {
  const payload = JSON.stringify(options);
  return `<script>
(function(){
  const cfg = ${payload};
  window.__modeslMiniPlayerEnabled = Boolean(cfg.miniPlayerEnabled);
  const post = (msg) => {
    try { window.parent.postMessage(msg, '*'); } catch (_) {}
  };

  const runCode = (code) => {
    if (!code) return;
    try { (new Function(code))(); } catch (e) { console.log('ModeSL script error:', e); }
  };

  if (cfg.rtcScript) runCode(cfg.rtcScript);
  if (cfg.cosmeticScript) runCode(cfg.cosmeticScript);
  (cfg.earlyScripts || []).forEach(runCode);

  document.addEventListener('DOMContentLoaded', () => {
    if (cfg.cosmeticScript) runCode(cfg.cosmeticScript);
    if (cfg.miniPlayerScript) runCode(cfg.miniPlayerScript);
    (cfg.lateScripts || []).forEach(runCode);
    post({ type: 'modesl:title', title: document.title || '' });
  });

  // Intercept link clicks so browsing stays inside ModeSL viewport
  document.addEventListener('click', (e) => {
    const anchor = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!anchor) return;
    const rawHref = anchor.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) return;
    e.preventDefault();
    try {
      const resolved = new URL(rawHref, cfg.finalUrl).toString();
      if (resolved.startsWith('http://') || resolved.startsWith('https://')) {
        post({ type: 'modesl:navigate', url: resolved, newTab: e.metaKey || e.ctrlKey || anchor.target === '_blank' });
      }
    } catch (_) {}
  }, true);

  // Context menu / long press on link or image
  document.addEventListener('contextmenu', (e) => {
    const anchor = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    const img = e.target && e.target.closest ? e.target.closest('img[src]') : null;
    if (!anchor && !img) return;
    e.preventDefault();
    let link = null;
    let image = null;
    try { if (anchor) link = new URL(anchor.getAttribute('href'), cfg.finalUrl).toString(); } catch (_) {}
    try { if (img) image = new URL(img.getAttribute('src'), cfg.finalUrl).toString(); } catch (_) {}
    if (link || image) post({ type: 'modesl:context', link, image });
  }, true);

  // Intercept GET form submissions (search engines, forms)
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!form || !(form instanceof HTMLFormElement)) return;
    const method = (form.method || 'GET').toUpperCase();
    if (method !== 'GET') return;
    e.preventDefault();
    try {
      const actionUrl = new URL(form.getAttribute('action') || cfg.finalUrl, cfg.finalUrl);
      const fd = new FormData(form);
      for (const [k, v] of fd.entries()) {
        if (typeof v === 'string') actionUrl.searchParams.set(k, v);
      }
      post({ type: 'modesl:navigate', url: actionUrl.toString(), newTab: false });
    } catch (_) {}
  }, true);

  // Find in page + Reader Mode + TTS text extraction
  let findMarks = [];
  let findIndex = -1;

  const clearFind = () => {
    findMarks.forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
      parent.normalize();
    });
    findMarks = [];
    findIndex = -1;
  };

  const highlightActive = () => {
    findMarks.forEach((m, i) => {
      m.style.background = i === findIndex ? '#FF9F0A' : '#FFD60A';
      m.style.color = '#000';
    });
    if (findIndex >= 0 && findMarks[findIndex]) {
      findMarks[findIndex].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    post({
      type: 'modesl:find-count',
      current: findMarks.length === 0 ? 0 : findIndex + 1,
      total: findMarks.length
    });
  };

  const performFind = (query) => {
    clearFind();
    const q = (query || '').trim();
    if (!q || !document.body) {
      post({ type: 'modesl:find-count', current: 0, total: 0 });
      return;
    }
    const lowerQ = q.toLowerCase();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const tag = node.parentElement && node.parentElement.tagName;
        if (!tag || tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return NodeFilter.FILTER_REJECT;
        if (!node.nodeValue || !node.nodeValue.toLowerCase().includes(lowerQ)) return NodeFilter.FILTER_SKIP;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    let current;
    while ((current = walker.nextNode())) nodes.push(current);
    nodes.forEach((textNode) => {
      const text = textNode.nodeValue || '';
      const frag = document.createDocumentFragment();
      let pos = 0;
      let idx;
      const lower = text.toLowerCase();
      while ((idx = lower.indexOf(lowerQ, pos)) !== -1) {
        if (idx > pos) frag.appendChild(document.createTextNode(text.slice(pos, idx)));
        const mark = document.createElement('mark');
        mark.textContent = text.slice(idx, idx + q.length);
        mark.style.cssText = 'background:#FFD60A;color:#000;border-radius:2px;padding:0 1px;';
        frag.appendChild(mark);
        findMarks.push(mark);
        pos = idx + q.length;
      }
      if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
      if (textNode.parentNode) textNode.parentNode.replaceChild(frag, textNode);
    });
    findIndex = findMarks.length > 0 ? 0 : -1;
    highlightActive();
  };

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'modesl:find') {
      performFind(data.query);
    } else if (data.type === 'modesl:find-step') {
      if (findMarks.length === 0) return;
      findIndex = (findIndex + (data.forward ? 1 : -1) + findMarks.length) % findMarks.length;
      highlightActive();
    } else if (data.type === 'modesl:get-text') {
      const txt = (document.body && document.body.innerText || '').slice(0, 30000);
      post({ type: 'modesl:text-result', text: txt });
    } else if (data.type === 'modesl:reader') {
      let best = null;
      let max = 0;
      const els = document.querySelectorAll('article,main,section,div');
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        let n = 0;
        const ch = el.children;
        for (let j = 0; j < ch.length; j++) {
          if (ch[j].tagName === 'P') n += (ch[j].innerText || '').length;
        }
        if (n > max) { max = n; best = el; }
      }
      if (!best || max < 200) {
        post({ type: 'modesl:reader-result', ok: false });
        return;
      }
      const c = best.cloneNode(true);
      ['script','style','iframe','nav','aside','form','button','noscript','svg','footer'].forEach((t) => {
        c.querySelectorAll(t).forEach((x) => x.remove());
      });
      post({
        type: 'modesl:reader-result',
        ok: true,
        title: document.title || '',
        html: c.innerHTML
      });
    } else if (data.type === 'modesl:mini-player') {
      const enabled = Boolean(data.enabled);
      window.__modeslMiniPlayerEnabled = enabled;
      if (typeof window.__modeslSetMiniPlayerEnabled === 'function') {
        window.__modeslSetMiniPlayerEnabled(enabled);
      }
    }
  });
})();
</script>`;
}

export function patchHtmlDocument(options: {
  rawHtml: string;
  finalUrl: string;
  finalHost: string;
  textZoom: number;
  highContrast: boolean;
  looseText: boolean;
  cosmeticScript: string;
  miniPlayerScript: string;
  miniPlayerEnabled: boolean;
  rtcScript: string;
  earlyScripts: string[];
  lateScripts: string[];
}): {
  title: string;
  html: string;
  textSample: string;
  rawTextLength: number;
} {
  let rawHtml = options.rawHtml.replace(
    /<meta[^>]+http-equiv=["']?(?:Content-Security-Policy|X-Frame-Options)["']?[^>]*>/gi,
    ''
  );

  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawHtml);
  const title = titleMatch
    ? titleMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    : options.finalHost;

  const fullVisibleText = rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const rawTextLength = fullVisibleText.length;
  const textSample = rawTextLength <= 1200 ? fullVisibleText : fullVisibleText.slice(0, 1200);

  const headInject = buildInjectedHeadHtml({
    finalUrl: options.finalUrl,
    textZoom: options.textZoom,
    highContrast: options.highContrast,
    looseText: options.looseText,
  });

  const bridgeInject = buildBridgeScript({
    finalUrl: options.finalUrl,
    cosmeticScript: options.cosmeticScript,
    miniPlayerScript: options.miniPlayerScript,
    miniPlayerEnabled: options.miniPlayerEnabled,
    rtcScript: options.rtcScript,
    earlyScripts: options.earlyScripts,
    lateScripts: options.lateScripts,
  });

  let patchedHtml = rawHtml;
  if (/<head[^>]*>/i.test(patchedHtml)) {
    patchedHtml = patchedHtml.replace(/<head[^>]*>/i, (m) => `${m}\n${headInject}`);
  } else {
    patchedHtml = `<head>${headInject}</head>\n${patchedHtml}`;
  }

  if (/<\/body>/i.test(patchedHtml)) {
    patchedHtml = patchedHtml.replace(/<\/body>/i, `${bridgeInject}\n</body>`);
  } else {
    patchedHtml += `\n${bridgeInject}`;
  }

  return { title, html: patchedHtml, textSample, rawTextLength };
}
