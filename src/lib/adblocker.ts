// Daftar awal ModeSL (dari app/src/main/assets/blocklist.txt)
const DEFAULT_BLOCKLIST_DOMAINS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.com',
  'google-analytics.com',
  'adnxs.com',
  'adsrvr.org',
  'criteo.com',
  'criteo.net',
  'taboola.com',
  'outbrain.com',
  'scorecardresearch.com',
  'quantserve.com',
  'moatads.com',
  'rubiconproject.com',
  'pubmatic.com',
  'openx.net',
  'casalemedia.com',
  'advertising.com',
  'adcolony.com',
  'applovin.com',
  'mopub.com',
  'inmobi.com',
  'smaato.net',
  'amazon-adsystem.com',
  'media.net',
  'revcontent.com',
  'mgid.com',
  'popads.net',
  'popcash.net',
  'propellerads.com',
  'exoclick.com',
  'juicyads.com',
  'trafficjunky.net',
  'adsterra.com',
  'adform.net',
  'bidswitch.net',
  '2mdn.net',
  'serving-sys.com',
  'yieldmo.com',
  'teads.tv',
  'smartadserver.com',
  'sharethrough.com',
  'tapad.com',
  'bluekai.com',
  'krxd.net',
  'demdex.net',
  'everesttech.net',
  'hotjar.com',
  'mixpanel.com',
  'umeng.com',
  'cnzz.com',
  'adsafeprotected.com',
  'doubleverify.com',
  'zedo.com',
  'an.yandex.ru',
  'mc.yandex.ru',
];

const AD_URL_PATTERN =
  /(?:^|[/._?&=-])(?:ads|advert|advertising|advertisement|adserver|adservice|pagead|sponsor(?:ed)?|promoted)(?:[/._?&=-]|$)/i;

const VERIFICATION_PROVIDERS = [
  'recaptcha.net',
  'hcaptcha.com',
  'challenges.cloudflare.com',
  'arkoselabs.com',
  'funcaptcha.com',
  'geetest.com',
];

const EXTRA_DOMAINS_KEY = 'modesl_blocklist_extra';
const BLOCKLIST_COUNT_KEY = 'modesl_blocklist_total';

let activeDomains = new Set<string>(DEFAULT_BLOCKLIST_DOMAINS);
let knownTotalCount = DEFAULT_BLOCKLIST_DOMAINS.length;

try {
  const savedExtra = localStorage.getItem(EXTRA_DOMAINS_KEY);
  if (savedExtra) {
    const parsed = JSON.parse(savedExtra) as string[];
    if (Array.isArray(parsed)) {
      for (const d of parsed) activeDomains.add(d);
    }
  }
  const savedTotal = Number(localStorage.getItem(BLOCKLIST_COUNT_KEY) || 0);
  if (savedTotal > activeDomains.size) knownTotalCount = savedTotal;
  else knownTotalCount = activeDomains.size;
} catch {
  // Abaikan
}

export const COSMETIC_ADBLOCK_SCRIPT = `(() => {
  if (window.__modeslAdBlockInstalled) return;
  window.__modeslAdBlockInstalled = true;
  const adToken = /(^|[-_\\s])(ad|ads|advert|advertisement|sponsor|sponsored|promoted)([-_\\s]|$)/i;
  const selector = [
    'iframe[src*="doubleclick.net"]',
    'iframe[src*="googlesyndication.com"]',
    'iframe[src*="googleadservices.com"]',
    '[id^="google_ads_"]',
    '[id^="div-gpt-ad"]',
    '[data-ad-slot]',
    '[data-ad-client]',
    '[data-ad-unit]',
    '[class~="ad"]',
    '[class~="ads"]',
    '[class*="advertisement"]',
    '[class*="sponsored"]'
  ].join(',');
  const hideElement = el => {
    const label = [
      el.id,
      typeof el.className === 'string' ? el.className : '',
      el.getAttribute('aria-label') || '',
      el.getAttribute('data-ad') || ''
    ].join(' ');
    if (el.matches(selector) || (adToken.test(label) && !el.querySelector('video'))) {
      el.style.setProperty('display', 'none', 'important');
    }
  };
  const hide = root => {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll(selector).forEach(hideElement);
    root.querySelectorAll('iframe,div,aside,section').forEach(hideElement);
  };
  hide(document);
  new MutationObserver(records => records.forEach(record =>
    record.addedNodes.forEach(node => {
      if (node.nodeType === 1) {
        hideElement(node);
        hide(node);
      }
    })
  )).observe(document, { childList: true, subtree: true });
})();`;

export function isVerificationUrl(host: string | null | undefined, pathAndQuery: string): boolean {
  const h = (host || '').toLowerCase();
  if (!h) return false;
  if (VERIFICATION_PROVIDERS.some((p) => h === p || h.endsWith(`.${p}`))) return true;
  return (
    (h === 'google.com' || h.endsWith('.google.com') || h === 'gstatic.com' || h.endsWith('.gstatic.com')) &&
    pathAndQuery.toLowerCase().includes('recaptcha')
  );
}

export function isBlockedHost(host: string | null | undefined): boolean {
  let h = (host || '').toLowerCase();
  while (h.includes('.')) {
    if (activeDomains.has(h)) return true;
    h = h.substring(h.indexOf('.') + 1);
  }
  return false;
}

export function shouldBlockRequest(
  host: string | null | undefined,
  pathAndQuery: string,
  isMainFrame: boolean
): boolean {
  if (isVerificationUrl(host, pathAndQuery)) return false;
  if (isBlockedHost(host)) return true;
  return !isMainFrame && AD_URL_PATTERN.test(pathAndQuery);
}

export function isAdUrl(host: string | null | undefined, pathAndQuery: string): boolean {
  return (
    !isVerificationUrl(host, pathAndQuery) &&
    (isBlockedHost(host) || AD_URL_PATTERN.test(pathAndQuery))
  );
}

export function blocklistSize(): number {
  return knownTotalCount;
}

export function applyBlocklistUpdate(domains: string[], totalCount: number): number {
  activeDomains = new Set([...DEFAULT_BLOCKLIST_DOMAINS, ...domains]);
  knownTotalCount = Math.max(totalCount, activeDomains.size);
  try {
    localStorage.setItem(EXTRA_DOMAINS_KEY, JSON.stringify(domains.slice(0, 5000)));
    localStorage.setItem(BLOCKLIST_COUNT_KEY, String(knownTotalCount));
  } catch {
    // Abaikan
  }
  return knownTotalCount;
}
