import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Layers,
  Lock,
  RotateCw,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { Mode, Route } from './types';
import type {
  Bookmark,
  BrowserProfile,
  ExtHit,
  ParsedExtension,
  PrefsState,
  RequestLogEntry,
  TabState,
  UserScript,
} from './types';
import {
  APP_VERSION,
  ENGINES,
  PROXY_PRESETS,
  UA_NAMES,
  loadPrefs,
  loadProfileList,
  savePrefs,
  serializeProfileList,
} from './lib/prefs';
import { defaultStore, formatBytes, storeForProfile, tileColorForHost } from './lib/store';
import { applyBlocklistUpdate, blocklistSize, isAdUrl } from './lib/adblocker';
import { BLOCK_STATUS, Router, modeLabel } from './lib/router';
import { ScriptManager, parseUserScriptMeta } from './lib/scripts';
import {
  buildSandboxedDocument,
  extractPlainText,
  extractReaderArticle,
} from './lib/pageBuilder';
import { generateId, hostFromUrl, isNewerTag, toUrl } from './lib/crypto';
import { RekaIcon } from './components/RekaIcon';
import { SheetItem, SheetModal, SheetNote, SheetSection, SheetToggle } from './components/SheetModal';
import { TabsModal } from './components/TabsModal';
import {
  ChoiceDialog,
  ConfirmDialog,
  PromptDialog,
  ScriptEditorDialog,
} from './components/DialogModals';
import { ReaderView } from './components/ReaderView';

type SheetKind =
  | null
  | 'aa'
  | 'library'
  | 'extensions'
  | 'greasyfork'
  | 'settings'
  | 'rules'
  | 'dev'
  | 'reqlog'
  | 'update';

type UpdateStatus = {
  checking: boolean;
  error: string | null;
  tag: string;
  name: string;
  htmlUrl: string;
  apkUrl: string | null;
  isNewer: boolean;
};

type PromptState = {
  title: string;
  hint: string;
  initial?: string;
  message?: string;
  inputType?: 'text' | 'password';
  onConfirm: (val: string) => void;
} | null;

type ChoiceState = {
  title: string;
  options: string[];
  checkedIndex?: number;
  message?: string;
  onPick: (index: number) => void;
} | null;

type ConfirmState = {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
} | null;

function createTab(profile: BrowserProfile | null, url = ''): TabState {
  const isStart = !url;
  return {
    id: generateId('tab'),
    profileId: profile?.id ?? null,
    profileLabel: profile?.name ?? null,
    title: '',
    url,
    history: url ? [url] : [],
    historyIndex: url ? 0 : -1,
    isStart,
    loaded: false,
    loading: false,
    desktop: false,
    retried: false,
    errorUrl: null,
    errorMsg: null,
    html: '',
    rawHtml: '',
    readerMode: false,
    readerArticle: null,
    proxied: false,
    blockedInPage: 0,
    reloadToken: 0,
    previewHost: url ? hostFromUrl(url) : '',
  };
}

function isValidProxyUrl(value: string): boolean {
  try {
    const u = new URL(value);
    const scheme = u.protocol.replace(':', '');
    const port = Number(u.port);
    return (
      ['socks5', 'socks4', 'http', 'https'].includes(scheme) &&
      Boolean(u.hostname) &&
      port >= 1 &&
      port <= 65535
    );
  } catch {
    return false;
  }
}

export default function App() {
  const [prefs, setPrefsState] = useState<PrefsState>(() => loadPrefs());
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const updatePrefs = useCallback((patch: Partial<PrefsState>) => {
    setPrefsState((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      prefsRef.current = next;
      return next;
    });
  }, []);

  const routerRef = useRef<Router | null>(null);
  if (!routerRef.current) {
    routerRef.current = new Router(defaultStore, () => prefsRef.current);
  }
  const scriptManagerRef = useRef<ScriptManager | null>(null);
  if (!scriptManagerRef.current) {
    scriptManagerRef.current = new ScriptManager(defaultStore);
  }

  const [tabs, setTabs] = useState<TabState[]>(() => {
    const saved = defaultStore.session();
    if (saved.urls.length === 0) return [createTab(null)];
    return saved.urls.map((u) => createTab(null, u));
  });
  const [currentTabId, setCurrentTabId] = useState<string>(() => {
    const saved = defaultStore.session();
    if (saved.urls.length === 0) return '';
    return String(Math.max(0, Math.min(saved.idx, saved.urls.length - 1)));
  });

  // Resolve initial currentTabId to a real tab id on first mount
  const activeTab = useMemo(() => {
    const byId = tabs.find((t) => t.id === currentTabId);
    if (byId) return byId;
    const byIndex = Number(currentTabId);
    if (!Number.isNaN(byIndex) && tabs[byIndex]) return tabs[byIndex];
    return tabs[0];
  }, [tabs, currentTabId]);

  useEffect(() => {
    if (activeTab && activeTab.id !== currentTabId) {
      setCurrentTabId(activeTab.id);
    }
  }, [activeTab, currentTabId]);

  // Persist regular session
  useEffect(() => {
    const regular = tabs.filter((t) => !t.profileId);
    if (!regular.length) return;
    const idx = Math.max(
      0,
      regular.findIndex((t) => t.id === activeTab?.id)
    );
    defaultStore.saveSession(
      regular.map((t) => (t.isStart ? '' : t.url)),
      idx
    );
  }, [tabs, activeTab?.id]);

  // UI state
  const [addressInput, setAddressInput] = useState('');
  const [addressFocused, setAddressFocused] = useState(false);
  const addressRef = useRef<HTMLInputElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [blockedTotal, setBlockedTotal] = useState(0);
  const [listCount, setListCount] = useState(() => blocklistSize());
  const [storeVersion, setStoreVersion] = useState(0);
  const bumpStore = useCallback(() => setStoreVersion((v) => v + 1), []);

  const [sheet, setSheet] = useState<SheetKind>(null);
  const [libSection, setLibSection] = useState<0 | 1 | 2>(0);
  const [tabsOpen, setTabsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findCount, setFindCount] = useState<{ current: number; total: number } | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const [snack, setSnack] = useState<string | null>(null);
  const snackTimerRef = useRef<number | null>(null);
  const showSnack = useCallback((msg: string) => {
    setSnack(msg);
    if (snackTimerRef.current) window.clearTimeout(snackTimerRef.current);
    snackTimerRef.current = window.setTimeout(() => setSnack(null), 3600);
  }, []);

  const [promptState, setPromptState] = useState<PromptState>(null);
  const [choiceState, setChoiceState] = useState<ChoiceState>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [editingScript, setEditingScript] = useState<{ open: boolean; script: UserScript | null }>({
    open: false,
    script: null,
  });

  const [extSearchTitle, setExtSearchTitle] = useState('');
  const [extHits, setExtHits] = useState<ExtHit[]>([]);
  const [extLoading, setExtLoading] = useState(false);
  const [pendingInstall, setPendingInstall] = useState<ParsedExtension | null>(null);

  const [suUnlocked, setSuUnlocked] = useState(false);
  const [proxyAllBeforeSU, setProxyAllBeforeSU] = useState<boolean | null>(null);
  const [reqLog, setReqLog] = useState<RequestLogEntry[]>([]);
  const [speaking, setSpeaking] = useState(false);

  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({
    checking: false,
    error: null,
    tag: '',
    name: '',
    htmlUrl: '',
    apkUrl: null,
    isNewer: false,
  });

  const iframeRefs = useRef<Record<string, HTMLIFrameElement | null>>({});
  const longPressTimerRef = useRef<number | null>(null);
  const tabsLongPressedRef = useRef(false);

  const currentStore = useMemo(
    () => storeForProfile(activeTab?.profileId ?? null),
    [activeTab?.profileId, storeVersion]
  );

  const favorites = useMemo(
    () => currentStore.bookmarks().filter((b) => b.fav),
    [currentStore, storeVersion]
  );

  const allBookmarks = useMemo(
    () => currentStore.bookmarks(),
    [currentStore, storeVersion]
  );

  const historyVisits = useMemo(
    () => currentStore.visits().slice(0, 100),
    [currentStore, storeVersion]
  );

  const downloadsList = useMemo(
    () => [...currentStore.downloads()].reverse(),
    [currentStore, storeVersion]
  );

  const profiles = useMemo(
    () => loadProfileList(prefs.suProfiles),
    [prefs.suProfiles]
  );

  const activeHost = useMemo(() => {
    if (!activeTab || activeTab.isStart || !activeTab.url) return null;
    try {
      return new URL(activeTab.url).hostname;
    } catch {
      return null;
    }
  }, [activeTab]);

  const contextTabs = useMemo(
    () => tabs.filter((t) => t.profileId === (activeTab?.profileId ?? null)),
    [tabs, activeTab?.profileId]
  );

  // Sync address bar display when unfocused
  useEffect(() => {
    if (addressFocused) return;
    if (!activeTab || activeTab.isStart || !activeTab.url) {
      setAddressInput('');
    } else {
      setAddressInput(hostFromUrl(activeTab.url));
    }
  }, [activeTab?.id, activeTab?.isStart, activeTab?.url, addressFocused]);

  // Clear on exit listener (matching MainActivity.onDestroy)
  useEffect(() => {
    const handler = () => {
      if (prefsRef.current.clearOnExit) {
        defaultStore.clearHistory();
        const list = loadProfileList(prefsRef.current.suProfiles);
        for (const p of list) {
          storeForProfile(p.id).clearHistory();
        }
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  // Stop speech on unmount
  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  // Listen to messages from sandboxed iframe (link clicks & find counts)
  const loadUrlRef = useRef<(tabId: string, rawUrl: string, pushHistory?: boolean, forceDesktop?: boolean) => void>(() => {});
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'modesl-nav' && typeof data.url === 'string' && activeTab) {
        const u = data.url;
        if (u.startsWith('http://') || u.startsWith('https://')) {
          loadUrlRef.current(activeTab.id, u, true);
        } else if (/^(tel|mailto|sms):/i.test(u)) {
          if (activeTab.profileId) {
            showSnack('Tautan aplikasi tidak dibuka dari Mode Super User.');
          } else {
            showSnack(`Tautan eksternal diblokir di pratinjau web: ${u.split(':')[0]}:`);
          }
        }
      } else if (data.type === 'modesl-find-count') {
        setFindCount({ current: Number(data.current || 0), total: Number(data.total || 0) });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [activeTab, showSnack]);

  const appendReqLog = useCallback((method: string, url: string, status: number | string) => {
    if (!prefsRef.current.debugWeb) return;
    try {
      const u = new URL(url);
      setReqLog((prev) => [
        {
          id: generateId('req'),
          method,
          host: u.hostname,
          path: u.pathname.slice(0, 60),
          status,
          time: Date.now(),
        },
        ...prev.slice(0, 79),
      ]);
    } catch {
      // Abaikan
    }
  }, []);

  const loadUrlInTab = useCallback(
    async (
      tabId: string,
      inputUrl: string,
      pushHistory = true,
      desktopOverride?: boolean
    ) => {
      const router = routerRef.current!;
      const sm = scriptManagerRef.current!;
      const currentPrefs = prefsRef.current;

      const parsedUrl = inputUrl.startsWith('http://') && currentPrefs.httpsOnly
        ? `https://${inputUrl.slice('http://'.length)}`
        : inputUrl;

      let host = '';
      let pathAndQuery = '';
      try {
        const u = new URL(parsedUrl);
        host = u.hostname;
        pathAndQuery = `${u.pathname}${u.search}`;
      } catch {
        showSnack('Alamat situs tidak valid.');
        return;
      }

      if (currentPrefs.adBlock && isAdUrl(host, pathAndQuery)) {
        setBlockedTotal((c) => c + 1);
        showSnack('Pengalihan iklan diblokir otomatis.');
        return;
      }

      const route = router.routeFor(host);
      const isProxied = route === Route.PROXY;
      const targetTab = tabs.find((t) => t.id === tabId);
      const useDesktop = desktopOverride ?? targetTab?.desktop ?? false;

      if (router.isBlockPage(host)) {
        if (router.canLearn(host)) {
          router.learn(host);
          bumpStore();
          showSnack('Situs diblokir. Ditandai otomatis untuk rute proxy.');
        }
      }

      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== tabId) return t;
          const nextHistory = pushHistory
            ? [...t.history.slice(0, t.historyIndex + 1), parsedUrl]
            : t.history;
          const nextIndex = pushHistory ? nextHistory.length - 1 : t.historyIndex;
          return {
            ...t,
            url: parsedUrl,
            history: nextHistory,
            historyIndex: nextIndex,
            isStart: false,
            loaded: true,
            loading: true,
            desktop: useDesktop,
            errorUrl: null,
            errorMsg: null,
            readerMode: false,
            readerArticle: null,
            proxied: isProxied,
            previewHost: hostFromUrl(parsedUrl),
          };
        })
      );

      setProgress(18);
      const progTimer = window.setInterval(() => {
        setProgress((p) => (p < 85 ? p + 9 : p));
      }, 280);

      try {
        const params = new URLSearchParams({
          url: parsedUrl,
          ua: String(currentPrefs.uaMode),
          desktop: useDesktop ? '1' : '0',
          dnt: currentPrefs.sendDnt ? '1' : '0',
          noCache: currentPrefs.noCache ? '1' : '0',
        });
        const res = await fetch(`/api/page?${params.toString()}`);
        window.clearInterval(progTimer);
        appendReqLog('GET', parsedUrl, res.status);

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          const msg =
            errData.error ||
            (isProxied
              ? 'Gagal memuat halaman. Pastikan koneksi jaringan tersedia.'
              : 'Periksa koneksi internet. Bila situs diblokir, atur aturan akses di Pengaturan.');
          if (route === Route.DIRECT && router.canLearn(host)) {
            router.learn(host);
            bumpStore();
          }
          setTabs((prev) =>
            prev.map((t) =>
              t.id === tabId
                ? { ...t, loading: false, errorUrl: parsedUrl, errorMsg: msg, html: '', rawHtml: '' }
                : t
            )
          );
          setProgress(100);
          window.setTimeout(() => setProgress(0), 250);
          return;
        }

        const data = (await res.json()) as {
          url: string;
          status: number;
          contentType: string;
          binary: boolean;
          title: string;
          html: string;
        };

        if (data.binary) {
          const fileName = data.url.split('/').pop()?.split('?')[0] || 'unduhan';
          const profStore = storeForProfile(targetTab?.profileId ?? null);
          profStore.saveDownload({
            id: generateId('dl'),
            name: fileName,
            url: data.url,
            viaProxy: isProxied,
            status: 'complete',
            downloaded: 0,
            total: 0,
          });
          bumpStore();
          showSnack(`Berkas dicatat di Unduhan: ${fileName}`);
          setTabs((prev) =>
            prev.map((t) =>
              t.id === tabId
                ? {
                    ...t,
                    loading: false,
                    errorUrl: data.url,
                    errorMsg: `Berkas non-HTML (${data.contentType}). Buka tautan asli untuk mengunduh langsung.`,
                  }
                : t
            )
          );
          setProgress(100);
          window.setTimeout(() => setProgress(0), 250);
          return;
        }

        const finalHost = hostFromUrl(data.url);
        if (BLOCK_STATUS.has(data.status) && router.canLearn(finalHost)) {
          router.learn(finalHost);
          bumpStore();
          showSnack(`Status HTTP ${data.status} terdeteksi. Situs ditandai untuk rute proxy.`);
        } else {
          const plain = extractPlainText(data.html);
          if (plain.length < 1200 && router.looksBlocked(`${data.title} ${plain}`)) {
            if (router.canLearn(finalHost)) {
              router.learn(finalHost);
              bumpStore();
              showSnack('Halaman blokir ISP terdeteksi. Ditandai otomatis untuk rute proxy.');
            }
          }
        }

        const built = buildSandboxedDocument(data.html, data.url, currentPrefs, sm, isProxied);
        if (built.blockedCount > 0) {
          setBlockedTotal((c) => c + built.blockedCount);
        }

        const profStore = storeForProfile(targetTab?.profileId ?? null);
        profStore.addVisit(data.title || finalHost, data.url);
        bumpStore();

        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  url: data.url,
                  title: data.title || finalHost,
                  loading: false,
                  html: built.srcDoc,
                  rawHtml: data.html,
                  errorUrl: null,
                  errorMsg: null,
                  blockedInPage: built.blockedCount,
                  reloadToken: t.reloadToken + 1,
                  previewHost: finalHost,
                }
              : t
          )
        );
        setProgress(100);
        window.setTimeout(() => setProgress(0), 250);
      } catch {
        window.clearInterval(progTimer);
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  loading: false,
                  errorUrl: parsedUrl,
                  errorMsg: 'Koneksi ke server pratinjau gagal. Periksa internet Anda.',
                }
              : t
          )
        );
        setProgress(0);
      }
    },
    [tabs, appendReqLog, bumpStore, showSnack]
  );

  loadUrlRef.current = loadUrlInTab;

  // Rebuild current active tab HTML when adBlock/accessibility settings change
  const rebuildActiveTab = useCallback(
    (overridePrefs?: PrefsState) => {
      const p = overridePrefs ?? prefsRef.current;
      const sm = scriptManagerRef.current!;
      setTabs((prev) =>
        prev.map((t) => {
          if (t.isStart || !t.rawHtml || t.errorUrl) return t;
          const built = buildSandboxedDocument(t.rawHtml, t.url, p, sm, t.proxied);
          return { ...t, html: built.srcDoc, reloadToken: t.reloadToken + 1 };
        })
      );
    },
    []
  );

  const navigate = useCallback(
    (rawInput: string) => {
      if (!activeTab) return;
      const engine = ENGINES[Math.max(0, Math.min(prefsRef.current.searchEngine, ENGINES.length - 1))];
      const url = toUrl(rawInput, prefsRef.current.httpsOnly, engine.urlPrefix);
      if (!url) return;
      loadUrlInTab(activeTab.id, url, true);
    },
    [activeTab, loadUrlInTab]
  );

  const canGoBack = Boolean(activeTab && !activeTab.isStart && activeTab.historyIndex > 0);
  const canGoForward = Boolean(
    activeTab && !activeTab.isStart && activeTab.historyIndex < activeTab.history.length - 1
  );

  const handleBack = () => {
    if (!activeTab || !canGoBack) return;
    const prevUrl = activeTab.history[activeTab.historyIndex - 1];
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id ? { ...t, historyIndex: t.historyIndex - 1 } : t
      )
    );
    loadUrlInTab(activeTab.id, prevUrl, false);
  };

  const handleForward = () => {
    if (!activeTab || !canGoForward) return;
    const nextUrl = activeTab.history[activeTab.historyIndex + 1];
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id ? { ...t, historyIndex: t.historyIndex + 1 } : t
      )
    );
    loadUrlInTab(activeTab.id, nextUrl, false);
  };

  const handleReloadOrStop = () => {
    if (!activeTab) return;
    if (activeTab.isStart) {
      bumpStore();
      return;
    }
    if (activeTab.loading) {
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTab.id ? { ...t, loading: false } : t))
      );
      setProgress(0);
      return;
    }
    loadUrlInTab(activeTab.id, activeTab.url, false);
  };

  const newTab = useCallback(
    (profileOverride?: BrowserProfile | null, focusInput = false) => {
      const profile =
        profileOverride !== undefined
          ? profileOverride
          : activeTab?.profileId
            ? { id: activeTab.profileId, name: activeTab.profileLabel || 'Profil' }
            : null;
      const tab = createTab(profile);
      setTabs((prev) => [...prev, tab]);
      setCurrentTabId(tab.id);
      if (focusInput) {
        window.setTimeout(() => {
          addressRef.current?.focus();
          addressRef.current?.select();
        }, 60);
      }
      return tab;
    },
    [activeTab?.profileId, activeTab?.profileLabel]
  );

  const closeTab = useCallback(
    (tabId: string) => {
      setTabs((prev) => {
        const target = prev.find((t) => t.id === tabId);
        if (!target) return prev;
        const remaining = prev.filter((t) => t.id !== tabId);
        if (!remaining.length) {
          const fresh = createTab(null);
          setCurrentTabId(fresh.id);
          return [fresh];
        }
        if (tabId === currentTabId) {
          const sameProf = remaining.filter((t) => t.profileId === target.profileId);
          if (sameProf.length) {
            setCurrentTabId(sameProf[sameProf.length - 1].id);
          } else if (target.profileId) {
            setSuUnlocked(false);
            const fallback = remaining.find((t) => !t.profileId) || remaining[0];
            setCurrentTabId(fallback.id);
          } else {
            setCurrentTabId(remaining[0].id);
          }
        }
        return remaining;
      });
    },
    [currentTabId]
  );

  const copyText = async (text: string, msg = 'Tautan disalin') => {
    try {
      await navigator.clipboard.writeText(text);
      showSnack(msg);
    } catch {
      showSnack('Tidak dapat menyalin ke papan klip.');
    }
  };

  const handleShare = async () => {
    if (!activeTab || activeTab.isStart || !activeTab.url) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: activeTab.title || activeTab.url, url: activeTab.url });
        return;
      } catch {
        // Fallback ke salin
      }
    }
    copyText(activeTab.url, 'Tautan disalin untuk dibagikan');
  };

  const handleToggleReader = () => {
    if (!activeTab || activeTab.isStart || !activeTab.rawHtml) return;
    if (activeTab.readerMode) {
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTab.id ? { ...t, readerMode: false } : t))
      );
      return;
    }
    const article = extractReaderArticle(activeTab.rawHtml, activeTab.url, activeTab.title);
    if (!article) {
      showSnack('Tidak ditemukan artikel di halaman ini');
      return;
    }
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id ? { ...t, readerMode: true, readerArticle: article } : t
      )
    );
  };

  const handleToggleSpeak = () => {
    if (!('speechSynthesis' in window)) {
      showSnack('Mesin suara (text-to-speech) tidak tersedia');
      return;
    }
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      showSnack('Berhenti membaca');
      return;
    }
    if (!activeTab || activeTab.isStart || !activeTab.rawHtml) {
      showSnack('Tidak ada teks untuk dibacakan');
      return;
    }
    const text = extractPlainText(activeTab.rawHtml).slice(0, 12000);
    if (!text) {
      showSnack('Tidak ada teks untuk dibacakan');
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = navigator.language || 'id-ID';
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
    showSnack('Membacakan halaman…');
  };

  // Find-in-page handlers
  const sendFindMessage = (payload: Record<string, unknown>) => {
    if (!activeTab) return;
    const frame = iframeRefs.current[activeTab.id];
    frame?.contentWindow?.postMessage(payload, '*');
  };

  const handleFindChange = (q: string) => {
    setFindQuery(q);
    if (!q) {
      setFindCount(null);
      sendFindMessage({ type: 'modesl-find-clear' });
    } else {
      sendFindMessage({ type: 'modesl-find', query: q });
    }
  };

  const closeFind = () => {
    setFindOpen(false);
    setFindQuery('');
    setFindCount(null);
    sendFindMessage({ type: 'modesl-find-clear' });
  };

  // Blocklist update
  const handleUpdateBlocklist = async () => {
    showSnack('Mengunduh daftar blokir…');
    try {
      const res = await fetch('/api/blocklist/update', { method: 'POST' });
      const data = (await res.json()) as { count?: number; domains?: string[]; error?: string };
      if (!res.ok || !data.domains) throw new Error(data.error || 'Gagal');
      const total = applyBlocklistUpdate(data.domains, data.count || data.domains.length);
      setListCount(total);
      showSnack(`Daftar diperbarui: ${total.toLocaleString('id-ID')} domain`);
    } catch {
      showSnack('Gagal memperbarui daftar. Periksa koneksi.');
    }
  };

  // Check GitHub release updates
  const handleCheckUpdate = async () => {
    setUpdateStatus({
      checking: true,
      error: null,
      tag: '',
      name: '',
      htmlUrl: '',
      apkUrl: null,
      isNewer: false,
    });
    setSheet('update');
    try {
      const res = await fetch('/api/releases/latest');
      const data = (await res.json()) as {
        tag?: string;
        name?: string;
        htmlUrl?: string;
        apkUrl?: string | null;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Gagal memeriksa rilis.');
      const tag = data.tag || '';
      setUpdateStatus({
        checking: false,
        error: null,
        tag,
        name: data.name || tag,
        htmlUrl: data.htmlUrl || '',
        apkUrl: data.apkUrl || null,
        isNewer: Boolean(tag && isNewerTag(tag, APP_VERSION)),
      });
    } catch (err) {
      setUpdateStatus({
        checking: false,
        error: err instanceof Error ? err.message : 'Pemeriksaan pembaruan gagal.',
        tag: '',
        name: '',
        htmlUrl: '',
        apkUrl: null,
        isNewer: false,
      });
    }
  };

  // Greasy Fork search
  const searchGreasyFork = async (query: string | null, site: string | null) => {
    setExtSearchTitle(site ? `Ekstensi untuk ${site}` : `Hasil: ${query}`);
    setExtHits([]);
    setExtLoading(true);
    setSheet('greasyfork');
    try {
      const params = new URLSearchParams();
      if (site) params.set('site', site);
      else if (query) params.set('q', query);
      const res = await fetch(`/api/greasyfork/search?${params.toString()}`);
      const data = (await res.json()) as { hits?: ExtHit[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Gagal mencari');
      setExtHits(data.hits || []);
    } catch {
      showSnack('Gagal mencari. Periksa koneksi atau proxy.');
    } finally {
      setExtLoading(false);
    }
  };

  const downloadGreasyForkScript = async (hit: ExtHit) => {
    showSnack('Mengunduh ekstensi…');
    try {
      const res = await fetch(`/api/greasyfork/script?url=${encodeURIComponent(hit.codeUrl)}`);
      const data = (await res.json()) as { code?: string; error?: string };
      if (!res.ok || !data.code) throw new Error(data.error || 'Gagal');
      const parsed = parseUserScriptMeta(hit, data.code);
      if ('error' in parsed) {
        showSnack(parsed.error);
        return;
      }
      setPendingInstall(parsed);
    } catch {
      showSnack('Gagal mengunduh ekstensi');
    }
  };

  // Super User / PIN Lock
  const enterSuperUserProfile = (profile: BrowserProfile) => {
    const existing = tabs.find((t) => t.profileId === profile.id);
    if (proxyAllBeforeSU === null) {
      setProxyAllBeforeSU(prefsRef.current.proxyAll);
    }
    updatePrefs({ proxyAll: true });
    if (existing) {
      setCurrentTabId(existing.id);
    } else {
      newTab(profile, false);
    }
    showSnack(`Profil ${profile.name} aktif (data penjelajahan terpisah).`);
    checkProxyEgress();
  };

  const exitSuperUser = () => {
    setSuUnlocked(false);
    setTabs((prev) => {
      const regular = prev.filter((t) => !t.profileId);
      if (!regular.length) {
        const fresh = createTab(null);
        setCurrentTabId(fresh.id);
        return [fresh];
      }
      setCurrentTabId(regular[0].id);
      return regular;
    });
    if (proxyAllBeforeSU !== null) {
      updatePrefs({ proxyAll: proxyAllBeforeSU });
      setProxyAllBeforeSU(null);
    }
    showSnack('Keluar dari Mode Super User.');
  };

  const checkProxyEgress = async () => {
    showSnack('Memeriksa IP keluar…');
    try {
      const res = await fetch('/api/proxy-egress');
      const data = (await res.json()) as {
        ip?: string;
        location?: string;
        isJakarta?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ip) throw new Error(data.error || 'gagal');
      showSnack(
        `IP keluar ${data.ip} · ${data.location} (${
          data.isJakarta ? 'terdeteksi Jakarta' : 'bukan Jakarta'
        })`
      );
    } catch (err) {
      showSnack(`Pemeriksaan IP gagal: ${err instanceof Error ? err.message : 'koneksi tidak tersedia'}`);
    }
  };

  const chooseSuperUserProfile = () => {
    const options = [...profiles.map((p) => p.name), '+ Tambah profil'];
    setChoiceState({
      title: 'Pilih profil browser',
      options,
      onPick: (index) => {
        setChoiceState(null);
        if (index < profiles.length) {
          enterSuperUserProfile(profiles[index]);
        } else {
          setPromptState({
            title: 'Tambah profil browser',
            hint: 'Nama profil',
            onConfirm: (name) => {
              setPromptState(null);
              if (!name) return;
              if (profiles.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
                showSnack('Nama profil sudah digunakan');
                return;
              }
              const profile: BrowserProfile = {
                id: `modesl-${generateId('p')}`,
                name,
              };
              updatePrefs({ suProfiles: serializeProfileList([...profiles, profile]) });
              enterSuperUserProfile(profile);
            },
          });
        }
      },
    });
  };

  const setPinFlow = (after: () => void) => {
    setPromptState({
      title: 'Buat PIN Super User',
      hint: 'Minimal 4 angka',
      inputType: 'password',
      message: 'PIN hanya disimpan di browser ini, dalam bentuk hash SHA-256.',
      onConfirm: async (val) => {
        setPromptState(null);
        if (val.length < 4 || !/^\d+$/.test(val)) {
          showSnack('PIN minimal 4 angka');
          return;
        }
        const { hashPin } = await import('./lib/crypto');
        const salt = generateId('salt');
        const digest = await hashPin(val, salt);
        updatePrefs({ suPin: `${salt}:${digest}` });
        setSuUnlocked(true);
        after();
      },
    });
  };

  const openDevMode = () => {
    if (suUnlocked) {
      setSheet('dev');
      return;
    }
    if (!prefs.suPin) {
      setPinFlow(() => chooseSuperUserProfile());
      return;
    }
    setPromptState({
      title: 'PIN Super User',
      hint: 'Masukkan PIN',
      inputType: 'password',
      onConfirm: async (val) => {
        setPromptState(null);
        const [salt, expected] = prefs.suPin.split(':');
        const { hashPin } = await import('./lib/crypto');
        const digest = await hashPin(val, salt);
        if (digest === expected) {
          setSuUnlocked(true);
          chooseSuperUserProfile();
        } else {
          showSnack('PIN salah');
        }
      },
    });
  };

  const editProxyDialog = (onDone?: () => void) => {
    setPromptState({
      title: 'Alamat proxy',
      hint: 'socks5://127.0.0.1:9050',
      initial: prefs.proxyUrl,
      message:
        'Contoh: Orbot socks5://127.0.0.1:9050 · Cloudflare WARP socks5://127.0.0.1:40000 · V2Ray/Clash socks5://127.0.0.1:10808. Skema: socks5, socks4, http, https.',
      onConfirm: (v) => {
        setPromptState(null);
        if (isValidProxyUrl(v)) {
          updatePrefs({ proxyUrl: v });
          showSnack('Tersimpan');
          onDone?.();
        } else {
          showSnack('Format tidak valid. Contoh: socks5://127.0.0.1:9050');
        }
      },
    });
  };

  const pickSiteRule = (host: string) => {
    const router = routerRef.current!;
    const currentMode = router.modeFor(host);
    const options = [
      'Otomatis (coba langsung, lalu proxy bila diblokir)',
      'Selalu lewat proxy',
      'Selalu langsung',
    ];
    const modeList = [Mode.AUTO, Mode.PROXY, Mode.DIRECT];
    setChoiceState({
      title: `Aturan untuk ${router.norm(host)}`,
      options,
      checkedIndex: modeList.indexOf(currentMode),
      onPick: (i) => {
        setChoiceState(null);
        router.setMode(host, modeList[i]);
        bumpStore();
        if (activeTab && !activeTab.isStart && activeTab.url) {
          loadUrlInTab(activeTab.id, activeTab.url, false);
        }
      },
    });
  };

  const handleClearAll = () => {
    defaultStore.clearHistory();
    profiles.forEach((p) => storeForProfile(p.id).clearHistory());
    bumpStore();
    showSnack('Data penelusuran dihapus');
  };

  const isSecure = Boolean(activeTab && !activeTab.isStart && activeTab.url.startsWith('https://'));
  const isProxied = Boolean(
    activeHost && routerRef.current!.routeFor(activeHost) === Route.PROXY
  );

  const favTextZoomStyle = { fontSize: `${Math.max(85, Math.min(130, prefs.textZoom))}%` };

  return (
    <div className="flex h-full w-full flex-col bg-[#1C1C1E] text-white select-none">
      {/* Main Viewport */}
      <main className="relative flex-1 min-h-0 overflow-hidden bg-black">
        {/* Start Page */}
        {activeTab?.isStart && (
          <div className="h-full w-full overflow-y-auto bg-black select-text">
            <div className="mx-auto max-w-3xl px-5 py-8 sm:py-12" style={favTextZoomStyle}>
              <div className="flex items-center gap-3.5 mb-7">
                <RekaIcon size={44} />
                <div className="min-w-0">
                  <h1 className="text-[24px] font-bold tracking-tight text-white leading-tight">
                    {activeTab.profileId ? 'Mode Super User' : 'Favorit'}
                  </h1>
                  {activeTab.profileId ? (
                    <p className="mt-0.5 text-[14px] text-[#8E8E93]">
                      Profil web dan data penjelajahan terpisah · {activeTab.profileLabel}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[13.5px] text-[#8E8E93]">ModeSL by Reka</p>
                  )}
                </div>
              </div>

              {favorites.length > 0 ? (
                <div className="grid grid-cols-4 gap-x-3 gap-y-5 sm:grid-cols-5 sm:gap-x-5">
                  {favorites.map((b: Bookmark) => {
                    const host = hostFromUrl(b.url);
                    const color = tileColorForHost(host);
                    const initial = (b.title.trim()[0] || '?').toUpperCase();
                    return (
                      <div key={b.url} className="group flex flex-col items-center">
                        <button
                          type="button"
                          onClick={() => navigate(b.url)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setChoiceState({
                              title: b.title,
                              options: ['Hapus dari Favorit', 'Hapus markah'],
                              onPick: (i) => {
                                setChoiceState(null);
                                if (i === 0) currentStore.addBookmark(b.title, b.url, false);
                                else currentStore.removeBookmark(b.url);
                                bumpStore();
                              },
                            });
                          }}
                          className="flex h-[60px] w-[60px] sm:h-[68px] sm:w-[68px] items-center justify-center rounded-[14px] text-[24px] font-bold text-white shadow-sm transition-transform active:scale-95 hover:brightness-110 cursor-pointer"
                          style={{ backgroundColor: color }}
                          title={b.url}
                        >
                          {initial}
                        </button>
                        <span className="mt-2 w-full max-w-[80px] truncate text-center text-[12px] text-[#8E8E93]">
                          {b.title}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-[14px] bg-[#1C1C1E] p-4 text-[14px] text-[#8E8E93]">
                  Belum ada favorit. Buka situs, ketuk aA, lalu Tambah ke Favorit.
                </p>
              )}

              {/* Privacy Report Card */}
              <button
                type="button"
                onClick={() => setSheet('settings')}
                className="mt-8 block w-full rounded-[14px] bg-[#1C1C1E] px-4 py-3.5 text-left transition-colors hover:bg-[#242426] active:bg-[#2C2C2E] cursor-pointer"
              >
                <div className="text-[17px] font-semibold text-white">Laporan privasi</div>
                <div className="mt-1.5 text-[14px] text-[#8E8E93] tabular-nums">
                  {blockedTotal} iklan dan pelacak diblokir sesi ini
                </div>
                <div className="mt-0.5 text-[14px] text-[#8E8E93] tabular-nums">
                  {routerRef.current!.learnedCount()} situs dialihkan otomatis lewat proxy
                </div>
              </button>
            </div>
          </div>
        )}

        {/* Keep loaded web tabs mounted so state & scroll survive tab switching */}
        {tabs.map((t) => {
          if (t.isStart || !t.loaded) return null;
          const visible = t.id === activeTab?.id;
          return (
            <div
              key={t.id}
              className={`h-full w-full ${visible ? 'block' : 'hidden'}`}
            >
              {t.errorUrl ? (
                <div className="flex h-full w-full flex-col justify-center bg-black px-7 py-12 text-[#EEEEEE] select-text">
                  <div className="mx-auto w-full max-w-md">
                    <h2 className="text-[22px] font-bold text-white">Tidak dapat membuka halaman</h2>
                    <p className="mt-3 text-[15px] leading-relaxed text-[#CCCCCC]">
                      {t.errorMsg}
                    </p>
                    <p className="mt-2 break-all text-[13px] text-[#8E8E93]">{t.errorUrl}</p>
                    <div className="mt-6 flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => loadUrlInTab(t.id, t.errorUrl!, false)}
                        className="rounded-[12px] bg-[#0A84FF] px-5 py-3 text-[15px] font-medium text-white hover:bg-[#0A84FF]/90 cursor-pointer"
                      >
                        Coba lagi
                      </button>
                      <a
                        href={t.errorUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-[12px] bg-[#2C2C2E] px-5 py-3 text-[15px] font-medium text-white hover:bg-[#3A3A3C]"
                      >
                        Buka di tab browser
                      </a>
                    </div>
                  </div>
                </div>
              ) : t.readerMode && t.readerArticle ? (
                <ReaderView
                  article={t.readerArticle}
                  textZoom={prefs.textZoom}
                  highContrast={prefs.highContrast}
                  looseText={prefs.looseText}
                  onExit={() =>
                    setTabs((prev) =>
                      prev.map((item) =>
                        item.id === t.id ? { ...item, readerMode: false } : item
                      )
                    )
                  }
                />
              ) : (
                <iframe
                  key={`${t.id}-${t.reloadToken}`}
                  ref={(el) => {
                    iframeRefs.current[t.id] = el;
                  }}
                  title={t.title || t.previewHost || 'Halaman web'}
                  srcDoc={t.html}
                  sandbox="allow-scripts allow-forms allow-modals"
                  referrerPolicy="no-referrer"
                  className="h-full w-full border-0 bg-black"
                />
              )}
            </div>
          );
        })}
      </main>

      {/* Progress indicator (2px) */}
      <div className="h-[2px] w-full bg-transparent overflow-hidden shrink-0">
        {progress > 0 && (
          <div
            className="h-full bg-[#0A84FF] transition-all duration-200 ease-out"
            style={{ width: `${progress}%` }}
          />
        )}
      </div>

      {/* Find in Page Bar */}
      {findOpen && (
        <div className="shrink-0 flex items-center gap-1.5 bg-[#1C1C1E] px-2.5 py-1.5 border-t border-[#38383A]/60">
          <div className="mx-auto flex w-full max-w-3xl items-center gap-1.5">
            <input
              ref={findInputRef}
              autoFocus
              type="text"
              value={findQuery}
              onChange={(e) => handleFindChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') sendFindMessage({ type: 'modesl-find-step', dir: 1 });
                if (e.key === 'Escape') closeFind();
              }}
              placeholder="Cari di halaman"
              className="h-10 flex-1 min-w-0 rounded-[12px] bg-[#2C2C2E] px-3.5 text-[15px] text-white placeholder-[#8E8E93] outline-none focus:ring-2 focus:ring-[#0A84FF]"
            />
            <span className="min-w-[40px] text-center text-[13px] text-[#8E8E93] tabular-nums">
              {findCount === null ? '' : findCount.total === 0 ? '0' : `${findCount.current}/${findCount.total}`}
            </span>
            <button
              type="button"
              onClick={() => sendFindMessage({ type: 'modesl-find-step', dir: -1 })}
              aria-label="Cocok sebelumnya"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#0A84FF] hover:bg-[#2C2C2E] cursor-pointer"
            >
              <ChevronUp className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => sendFindMessage({ type: 'modesl-find-step', dir: 1 })}
              aria-label="Cocok berikutnya"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#0A84FF] hover:bg-[#2C2C2E] cursor-pointer"
            >
              <ChevronDown className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={closeFind}
              className="h-10 px-2.5 text-[15px] font-semibold text-[#0A84FF] hover:opacity-80 cursor-pointer whitespace-nowrap shrink-0"
            >
              Selesai
            </button>
          </div>
        </div>
      )}

      {/* Bottom Safari-style Address Pill & Toolbar */}
      <footer className="shrink-0 bg-[#1C1C1E] safe-pb">
        <div className="mx-auto w-full max-w-3xl">
          {/* Address Pill */}
          <form
            className="mx-3 mt-1.5 flex h-[44px] items-center rounded-[12px] bg-[#2C2C2E]"
            onSubmit={(e) => {
              e.preventDefault();
              navigate(addressInput);
              addressRef.current?.blur();
            }}
          >
            <button
              type="button"
              onClick={() => setSheet('aa')}
              aria-label="Pengaturan halaman dan ukuran teks"
              className="flex h-full w-[52px] shrink-0 items-center justify-center text-white hover:opacity-75 cursor-pointer"
            >
              <span className="text-[13.5px] font-medium leading-none">A</span>
              <span className="text-[19px] font-medium leading-none">A</span>
            </button>

            <div className="flex flex-1 min-w-0 items-center justify-center gap-1.5">
              {!addressFocused && isSecure && (
                <Lock
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: isProxied ? '#0A84FF' : '#8E8E93' }}
                  aria-label="Koneksi aman"
                />
              )}
              <input
                ref={addressRef}
                type="text"
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                onFocus={() => {
                  setAddressFocused(true);
                  const raw = activeTab && !activeTab.isStart ? activeTab.url : '';
                  setAddressInput(raw);
                  window.setTimeout(() => addressRef.current?.select(), 0);
                }}
                onBlur={() => setAddressFocused(false)}
                placeholder="Cari atau ketik situs web"
                autoComplete={prefs.systemAutofill ? 'on' : 'off'}
                spellCheck={false}
                className={`h-full w-full min-w-0 bg-transparent px-1 text-[16px] text-white placeholder-[#8E8E93] outline-none ${
                  addressFocused ? 'text-left' : 'text-center'
                }`}
              />
            </div>

            <button
              type="button"
              onClick={handleReloadOrStop}
              aria-label="Muat ulang atau hentikan"
              className="flex h-full w-[48px] shrink-0 items-center justify-center text-white hover:opacity-75 cursor-pointer"
            >
              {activeTab?.loading ? (
                <X className="h-[19px] w-[19px]" />
              ) : (
                <RotateCw className="h-[18px] w-[18px]" />
              )}
            </button>
          </form>

          {/* Bottom Toolbar */}
          <nav
            aria-label="Navigasi browser"
            className="grid h-[50px] grid-cols-5 items-center"
          >
            <button
              type="button"
              onClick={handleBack}
              disabled={!canGoBack}
              aria-label="Kembali"
              className={`flex h-full items-center justify-center text-[#0A84FF] transition-opacity ${
                canGoBack ? 'opacity-100 hover:opacity-75 cursor-pointer' : 'opacity-35 cursor-default'
              }`}
            >
              <ChevronLeft className="h-6 w-6" />
            </button>

            <button
              type="button"
              onClick={handleForward}
              disabled={!canGoForward}
              aria-label="Maju"
              className={`flex h-full items-center justify-center text-[#0A84FF] transition-opacity ${
                canGoForward ? 'opacity-100 hover:opacity-75 cursor-pointer' : 'opacity-35 cursor-default'
              }`}
            >
              <ChevronRight className="h-6 w-6" />
            </button>

            <button
              type="button"
              onClick={handleShare}
              disabled={!activeTab || activeTab.isStart}
              aria-label="Bagikan"
              className={`flex h-full items-center justify-center text-[#0A84FF] transition-opacity ${
                activeTab && !activeTab.isStart
                  ? 'opacity-100 hover:opacity-75 cursor-pointer'
                  : 'opacity-35 cursor-default'
              }`}
            >
              <Share2 className="h-[21px] w-[21px]" />
            </button>

            <button
              type="button"
              onClick={() => setSheet('library')}
              aria-label="Markah dan riwayat"
              className="flex h-full items-center justify-center text-[#0A84FF] hover:opacity-75 cursor-pointer"
            >
              <BookOpen className="h-[21px] w-[21px]" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (tabsLongPressedRef.current) {
                  tabsLongPressedRef.current = false;
                  return;
                }
                setTabsOpen(true);
              }}
              onPointerDown={() => {
                tabsLongPressedRef.current = false;
                longPressTimerRef.current = window.setTimeout(() => {
                  tabsLongPressedRef.current = true;
                  newTab(undefined, true);
                  showSnack('Tab baru dibuka');
                }, 520);
              }}
              onPointerUp={() => {
                if (longPressTimerRef.current) {
                  window.clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = null;
                }
              }}
              onPointerLeave={() => {
                if (longPressTimerRef.current) {
                  window.clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = null;
                }
              }}
              aria-label="Tab"
              className="relative flex h-full items-center justify-center text-[#0A84FF] hover:opacity-75 cursor-pointer"
            >
              <Layers className="h-[21px] w-[21px]" />
            </button>
          </nav>
        </div>
      </footer>

      {/* Tabs Grid Overlay */}
      {tabsOpen && (
        <TabsModal
          tabs={contextTabs}
          currentTabId={activeTab?.id || ''}
          onSelect={(id) => {
            setCurrentTabId(id);
            setTabsOpen(false);
          }}
          onCloseTab={closeTab}
          onNewTab={() => {
            newTab(undefined, true);
            setTabsOpen(false);
          }}
          onDismiss={() => setTabsOpen(false)}
        />
      )}

      {/* aA Page Menu Sheet */}
      {sheet === 'aa' && (
        <SheetModal
          title={
            activeTab?.profileId
              ? 'Super User'
              : activeHost
                ? hostFromUrl(activeTab.url)
                : 'ModeSL'
          }
          onClose={() => setSheet(null)}
        >
          <SheetSection title="Ukuran teks" />
          <div className="flex items-center justify-between py-1">
            <button
              type="button"
              onClick={() => {
                const next = Math.max(50, prefs.textZoom - 10);
                updatePrefs({ textZoom: next });
                rebuildActiveTab({ ...prefs, textZoom: next });
              }}
              aria-label="Perkecil teks"
              className="flex h-12 min-w-[64px] items-center justify-center text-[15px] font-bold text-[#0A84FF] hover:opacity-75 cursor-pointer"
            >
              A
            </button>
            <span className="text-[16px] font-semibold text-white tabular-nums">
              {prefs.textZoom}%
            </span>
            <button
              type="button"
              onClick={() => {
                const next = Math.min(300, prefs.textZoom + 10);
                updatePrefs({ textZoom: next });
                rebuildActiveTab({ ...prefs, textZoom: next });
              }}
              aria-label="Perbesar teks"
              className="flex h-12 min-w-[64px] items-center justify-center text-[25px] font-bold text-[#0A84FF] hover:opacity-75 cursor-pointer"
            >
              A
            </button>
          </div>

          {activeHost && activeTab && (
            <>
              <SheetSection title="Halaman ini" />
              <SheetToggle
                title="Minta situs desktop"
                checked={activeTab.desktop}
                onChange={(on) => {
                  setSheet(null);
                  loadUrlInTab(activeTab.id, activeTab.url, false, on);
                }}
              />
              <SheetItem
                title="Aturan akses situs"
                value={modeLabel(routerRef.current!.modeFor(activeHost))}
                sub={`Rute saat ini: ${
                  routerRef.current!.routeFor(activeHost) === Route.PROXY
                    ? 'lewat proxy'
                    : 'langsung'
                }${
                  routerRef.current!.isLearned(activeHost) &&
                  routerRef.current!.modeFor(activeHost) === Mode.AUTO
                    ? ' (dipelajari otomatis)'
                    : ''
                }`}
                onClick={() => {
                  setSheet(null);
                  pickSiteRule(activeHost);
                }}
              />
              <SheetItem
                title={activeTab.readerMode ? 'Keluar tampilan pembaca' : 'Tampilan pembaca'}
                onClick={() => {
                  setSheet(null);
                  handleToggleReader();
                }}
              />
              <SheetItem
                title={speaking ? 'Berhenti membaca' : 'Bacakan halaman'}
                onClick={() => {
                  setSheet(null);
                  handleToggleSpeak();
                }}
              />
              <SheetItem
                title="Cari di halaman"
                onClick={() => {
                  setSheet(null);
                  setFindOpen(true);
                  window.setTimeout(() => findInputRef.current?.focus(), 60);
                }}
              />
              <SheetItem
                title="Tambah ke Favorit"
                onClick={() => {
                  currentStore.addBookmark(activeTab.title || activeHost, activeTab.url, true);
                  bumpStore();
                  setSheet(null);
                  showSnack('Ditambahkan ke Favorit');
                }}
              />
              <SheetItem
                title="Tambah markah"
                onClick={() => {
                  currentStore.addBookmark(activeTab.title || activeHost, activeTab.url, false);
                  bumpStore();
                  setSheet(null);
                  showSnack('Markah tersimpan');
                }}
              />
              <SheetItem
                title="Salin tautan"
                onClick={() => {
                  copyText(activeTab.url);
                  setSheet(null);
                }}
              />
            </>
          )}

          <SheetSection title="ModeSL" />
          {activeTab?.profileId && (
            <SheetItem
              title="Keluar Mode Super User"
              destructive
              onClick={() => {
                setSheet(null);
                exitSuperUser();
              }}
            />
          )}
          <SheetItem title="Ekstensi" onClick={() => setSheet('extensions')} />
          <SheetItem title="Pengaturan" onClick={() => setSheet('settings')} />
        </SheetModal>
      )}

      {/* Library Sheet (Markah / Riwayat / Unduhan) */}
      {sheet === 'library' && (
        <SheetModal
          title=""
          onClose={() => setSheet(null)}
          headerSlot={
            <div className="flex items-center gap-6">
              {(['Markah', 'Riwayat', 'Unduhan'] as const).map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setLibSection(idx as 0 | 1 | 2)}
                  className={`py-2 text-[17px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    libSection === idx ? 'text-[#0A84FF]' : 'text-[#8E8E93] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          }
        >
          {libSection === 0 && (
            <>
              {allBookmarks.length === 0 ? (
                <SheetNote>Belum ada markah.</SheetNote>
              ) : (
                allBookmarks.map((b) => (
                  <SheetItem
                    key={b.url}
                    title={b.title}
                    sub={b.url}
                    value={b.fav ? 'Favorit' : undefined}
                    onClick={() => {
                      setSheet(null);
                      navigate(b.url);
                    }}
                    rightAction={
                      <button
                        type="button"
                        onClick={() =>
                          setChoiceState({
                            title: b.title,
                            options: [
                              b.fav ? 'Keluarkan dari Favorit' : 'Jadikan Favorit',
                              'Hapus',
                            ],
                            onPick: (i) => {
                              setChoiceState(null);
                              if (i === 0) currentStore.addBookmark(b.title, b.url, !b.fav);
                              else currentStore.removeBookmark(b.url);
                              bumpStore();
                            },
                          })
                        }
                        className="px-2.5 py-1.5 text-[13px] text-[#8E8E93] hover:text-white cursor-pointer"
                      >
                        Opsi
                      </button>
                    }
                  />
                ))
              )}
            </>
          )}

          {libSection === 1 && (
            <>
              {historyVisits.length === 0 ? (
                <SheetNote>Riwayat kosong.</SheetNote>
              ) : (
                <>
                  {historyVisits.map((v) => (
                    <SheetItem
                      key={`${v.url}-${v.time}`}
                      title={v.title}
                      sub={v.url}
                      onClick={() => {
                        setSheet(null);
                        navigate(v.url);
                      }}
                      rightAction={
                        <button
                          type="button"
                          aria-label="Hapus riwayat"
                          onClick={() => {
                            currentStore.removeVisit(v.url);
                            bumpStore();
                          }}
                          className="p-2 text-[#8E8E93] hover:text-[#FF453A] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      }
                    />
                  ))}
                  <SheetItem
                    title="Hapus semua riwayat"
                    destructive
                    onClick={() => {
                      currentStore.clearHistory();
                      bumpStore();
                    }}
                  />
                </>
              )}
            </>
          )}

          {libSection === 2 && (
            <>
              <SheetNote>
                Unduhan dicatat per profil. Klik item untuk menyalin tautan unduhan atau membuka di tab baru.
              </SheetNote>
              {downloadsList.length === 0 ? (
                <SheetNote>Belum ada unduhan dari profil ini.</SheetNote>
              ) : (
                downloadsList.map((dl) => {
                  const pct =
                    dl.total > 0 ? `${Math.min(100, Math.round((dl.downloaded * 100) / dl.total))}%` : '';
                  const summary =
                    dl.status === 'complete'
                      ? `Selesai · ${formatBytes(dl.downloaded)}`
                      : dl.status === 'downloading'
                        ? `Mengunduh · ${pct} ${formatBytes(dl.downloaded)}`
                        : dl.status === 'paused'
                          ? `Dijeda · ${pct} ${formatBytes(dl.downloaded)}`
                          : 'Menunggu';
                  return (
                    <SheetItem
                      key={dl.id}
                      title={dl.name}
                      value={summary}
                      sub={dl.url}
                      onClick={() => copyText(dl.url, 'Tautan unduhan disalin')}
                      rightAction={
                        <button
                          type="button"
                          aria-label="Hapus catatan unduhan"
                          onClick={() => {
                            currentStore.removeDownload(dl.id);
                            bumpStore();
                          }}
                          className="p-2 text-[#8E8E93] hover:text-[#FF453A] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      }
                    />
                  );
                })
              )}
            </>
          )}
        </SheetModal>
      )}

      {/* Extensions Sheet */}
      {sheet === 'extensions' && (
        <SheetModal title="Ekstensi" onClose={() => setSheet(null)}>
          <SheetNote>
            Ekstensi ModeSL berupa skrip pengguna (JavaScript) yang berjalan otomatis di situs yang cocok. Muat ulang halaman setelah mengubah.
          </SheetNote>
          {scriptManagerRef.current!.all().map((s) => (
            <SheetToggle
              key={s.id}
              title={s.name}
              sub={`${s.match} · ${s.atStart ? 'dijalankan awal' : 'dijalankan akhir'}${
                s.builtin ? ' · bawaan' : ''
              }`}
              checked={s.enabled}
              onChange={(on) => {
                scriptManagerRef.current!.setEnabled(s, on);
                bumpStore();
                rebuildActiveTab();
              }}
              onEdit={
                s.builtin
                  ? undefined
                  : () =>
                      setChoiceState({
                        title: s.name,
                        options: ['Ubah', 'Hapus'],
                        onPick: (i) => {
                          setChoiceState(null);
                          if (i === 0) {
                            setEditingScript({ open: true, script: s });
                          } else {
                            scriptManagerRef.current!.delete(s.id);
                            bumpStore();
                            rebuildActiveTab();
                          }
                        },
                      })
              }
            />
          ))}
          <SheetItem
            title="+ Tambah ekstensi baru"
            onClick={() => setEditingScript({ open: true, script: null })}
          />
          <SheetSection title="Cari ekstensi (gratis, Greasy Fork)" />
          <SheetItem
            title="Cari berdasarkan kata kunci"
            onClick={() =>
              setPromptState({
                title: 'Cari ekstensi',
                hint: 'mis. dark mode, youtube, translate',
                onConfirm: (q) => {
                  setPromptState(null);
                  if (q) searchGreasyFork(q, null);
                },
              })
            }
          />
          {activeHost && (
            <SheetItem
              title="Ekstensi untuk situs ini"
              value={hostFromUrl(activeTab.url)}
              onClick={() => searchGreasyFork(null, hostFromUrl(activeTab.url))}
            />
          )}
        </SheetModal>
      )}

      {/* Greasy Fork Results Sheet */}
      {sheet === 'greasyfork' && (
        <SheetModal title={extSearchTitle} onClose={() => setSheet('extensions')}>
          <SheetNote>
            Skrip pengguna pihak ketiga dari greasyfork.org. Hanya skrip tanpa API GM_* yang pasti berfungsi di ModeSL.
          </SheetNote>
          {extLoading ? (
            <SheetNote>Mencari ekstensi…</SheetNote>
          ) : extHits.length === 0 ? (
            <SheetNote>Tidak ada hasil.</SheetNote>
          ) : (
            extHits.map((h) => (
              <SheetItem
                key={h.id}
                title={h.name}
                sub={`${h.installs.toLocaleString('id-ID')} pemasang · ${h.desc.slice(0, 90)}`}
                onClick={() => downloadGreasyForkScript(h)}
              />
            ))
          )}
        </SheetModal>
      )}

      {/* Site Rules Sheet */}
      {sheet === 'rules' && (
        <SheetModal title="Aturan situs" onClose={() => setSheet('settings')}>
          <SheetNote>
            Otomatis: langsung dulu, proxy bila diblokir. Ketuk untuk mengubah. Aturan bertanda dipelajari otomatis dibuat ModeSL sendiri.
          </SheetNote>
          {routerRef.current!.entries().length === 0 ? (
            <SheetNote>Belum ada aturan.</SheetNote>
          ) : (
            routerRef.current!.entries().map((e) => (
              <SheetItem
                key={e.host}
                title={e.host}
                value={modeLabel(e.mode)}
                sub={e.learned ? 'dipelajari otomatis' : undefined}
                onClick={() => pickSiteRule(e.host)}
              />
            ))
          )}
          <SheetItem
            title="+ Tambah aturan"
            onClick={() =>
              setPromptState({
                title: 'Situs',
                hint: 'contoh.com',
                onConfirm: (raw) => {
                  setPromptState(null);
                  if (!raw) return;
                  const host = hostFromUrl(raw.includes('://') ? raw : `https://${raw}`);
                  routerRef.current!.setMode(host, Mode.PROXY);
                  bumpStore();
                },
              })
            }
          />
        </SheetModal>
      )}

      {/* Super User / Developer Mode Sheet */}
      {sheet === 'dev' && (
        <SheetModal title="Super User" onClose={() => setSheet(null)}>
          <SheetNote>
            Mode Super User memakai profil penyimpanan terpisah di browser ini. Ketersediaan situs tetap bergantung pada jaringan dan kebijakan situs.
          </SheetNote>
          <SheetItem
            title="Pilih / tambah profil"
            value={`${profiles.length} profil`}
            onClick={() => {
              setSheet(null);
              chooseSuperUserProfile();
            }}
          />

          <SheetSection title="Identitas peramban" />
          <SheetItem
            title="User-Agent"
            value={UA_NAMES[Math.max(0, Math.min(2, prefs.uaMode))]}
            sub="Yang dikirim saat memuat halaman lewat server pratinjau."
            onClick={() =>
              setChoiceState({
                title: 'User-Agent',
                options: UA_NAMES,
                checkedIndex: prefs.uaMode,
                onPick: (i) => {
                  setChoiceState(null);
                  updatePrefs({ uaMode: i });
                },
              })
            }
          />

          <SheetSection title="Jaringan" />
          <SheetItem
            title="Preset proxy"
            value={prefs.proxyUrl}
            onClick={() =>
              setChoiceState({
                title: 'Preset proxy',
                options: PROXY_PRESETS.map((p) => p.label),
                checkedIndex: PROXY_PRESETS.findIndex((p) => p.url === prefs.proxyUrl),
                onPick: (i) => {
                  setChoiceState(null);
                  updatePrefs({ proxyUrl: PROXY_PRESETS[i].url });
                  if (activeTab?.profileId) checkProxyEgress();
                },
              })
            }
          />
          <SheetItem
            title="Alamat proxy kustom"
            onClick={() => editProxyDialog(() => { if (activeTab?.profileId) checkProxyEgress(); })}
          />
          <SheetItem
            title="Periksa IP keluar"
            sub="Memeriksa lokasi IP melalui ipapi.co."
            onClick={checkProxyEgress}
          />
          <SheetToggle
            title="Nonaktifkan cache"
            sub="Selalu ambil ulang dari jaringan"
            checked={prefs.noCache}
            onChange={(noCache) => updatePrefs({ noCache })}
          />

          <SheetSection title="Pemeriksaan" />
          <SheetToggle
            title="Catat permintaan halaman"
            sub="Disimpan hanya di memori sesi ini."
            checked={prefs.debugWeb}
            onChange={(debugWeb) => updatePrefs({ debugWeb })}
          />
          <SheetItem
            title="Catatan permintaan"
            value={`${reqLog.length}`}
            sub="Aktif saat pencatatan permintaan menyala."
            onClick={() => setSheet('reqlog')}
          />

          <SheetSection title="Keamanan" />
          <SheetItem
            title="Ubah PIN"
            onClick={() => {
              setSheet(null);
              setPinFlow(() => setSheet('dev'));
            }}
          />
          <SheetItem
            title="Kunci sekarang"
            destructive
            onClick={() => {
              setSheet(null);
              exitSuperUser();
            }}
          />
        </SheetModal>
      )}

      {/* Request Log Sheet */}
      {sheet === 'reqlog' && (
        <SheetModal title="Catatan permintaan" onClose={() => setSheet('dev')}>
          {reqLog.length === 0 ? (
            <SheetNote>Kosong. Nyalakan pencatatan permintaan lalu buka halaman.</SheetNote>
          ) : (
            reqLog.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-2 border-b border-[#38383A]/45 py-2.5 text-[12.5px] font-mono"
              >
                <span className="truncate text-[#E5E5EA]">
                  {entry.method} {entry.host}
                  {entry.path}
                </span>
                <span className="shrink-0 text-[#8E8E93] tabular-nums">{entry.status}</span>
              </div>
            ))
          )}
        </SheetModal>
      )}

      {/* Settings Sheet */}
      {sheet === 'settings' && (
        <SheetModal title="Pengaturan" onClose={() => setSheet(null)}>
          <SheetSection title="Umum" />
          <SheetItem
            title="Mesin pencari"
            value={ENGINES[Math.max(0, Math.min(prefs.searchEngine, ENGINES.length - 1))].name}
            onClick={() =>
              setChoiceState({
                title: 'Mesin pencari',
                options: ENGINES.map((e) => e.name),
                checkedIndex: prefs.searchEngine,
                onPick: (i) => {
                  setChoiceState(null);
                  updatePrefs({ searchEngine: i });
                },
              })
            }
          />

          <SheetSection title="Akses otomatis" />
          <SheetToggle
            title="Buka situs terblokir otomatis"
            sub="Tandai situs yang gagal dimuat atau menampilkan halaman blokir ISP."
            checked={prefs.autoRoute}
            onChange={(autoRoute) => updatePrefs({ autoRoute })}
          />
          <SheetItem
            title="Alamat proxy"
            value={prefs.proxyUrl}
            onClick={() => editProxyDialog()}
          />
          <SheetItem
            title="Tes koneksi proxy"
            onClick={() =>
              showSnack(
                'Browser web tidak dapat membuka soket SOCKS5 lokal secara langsung; alamat proxy disimpan untuk konfigurasi perangkat.'
              )
            }
          />
          <SheetItem
            title="Aturan situs"
            value={`${routerRef.current!.entries().length}`}
            onClick={() => setSheet('rules')}
          />
          <SheetToggle
            title="Semua situs lewat proxy"
            sub="Mode Samar IP (berlaku pada aturan rute ModeSL)."
            checked={prefs.proxyAll}
            onChange={(proxyAll) => {
              if (activeTab?.profileId && !proxyAll) {
                showSnack('Mode profil aktif memerlukan proxy.');
                return;
              }
              updatePrefs({ proxyAll });
            }}
          />

          <SheetSection title="Privasi" />
          <SheetToggle
            title="Blokir iklan dan pelacak"
            sub={`${blockedTotal} diblokir sesi ini · ${listCount.toLocaleString('id-ID')} domain`}
            checked={prefs.adBlock}
            onChange={(adBlock) => {
              updatePrefs({ adBlock });
              rebuildActiveTab({ ...prefs, adBlock });
            }}
          />
          <SheetItem title="Perbarui daftar blokir" onClick={handleUpdateBlocklist} />
          <SheetToggle
            title="Hanya HTTPS"
            sub="Naikkan http:// ke https:// otomatis"
            checked={prefs.httpsOnly}
            onChange={(httpsOnly) => updatePrefs({ httpsOnly })}
          />
          <SheetToggle
            title="Kirim sinyal Jangan Lacak"
            checked={prefs.sendDnt}
            onChange={(sendDnt) => updatePrefs({ sendDnt })}
          />
          <SheetToggle
            title="Autofill penyedia sandi browser"
            sub="Gunakan autofill sistem; ModeSL tidak menyimpan sandi."
            checked={prefs.systemAutofill}
            onChange={(systemAutofill) => updatePrefs({ systemAutofill })}
          />
          <SheetToggle
            title="Penelusuran Aman Google"
            sub="Mati secara bawaan agar tidak ada data keluar."
            checked={prefs.safeBrowsing}
            onChange={(safeBrowsing) => updatePrefs({ safeBrowsing })}
          />
          <SheetToggle
            title="Hapus data saat keluar"
            sub="Riwayat dihapus saat tab browser ditutup"
            checked={prefs.clearOnExit}
            onChange={(clearOnExit) => updatePrefs({ clearOnExit })}
          />
          <SheetItem
            title="Hapus data penelusuran"
            destructive
            onClick={() =>
              setConfirmState({
                title: 'Hapus data penelusuran?',
                message: 'Riwayat penelusuran pada semua profil akan dihapus.',
                confirmLabel: 'Hapus',
                destructive: true,
                onConfirm: () => {
                  setConfirmState(null);
                  handleClearAll();
                },
              })
            }
          />

          <SheetSection title="Performa" />
          <SheetToggle
            title="Hemat RAM"
            sub="Jaga beban pratinjau tetap ringan; tab yang sudah dimuat tetap tersedia."
            checked={prefs.ramSaver}
            onChange={(ramSaver) => updatePrefs({ ramSaver })}
          />

          <SheetSection title="Aksesibilitas" />
          <div className="flex items-center justify-between py-1 border-b border-[#38383A]/45">
            <button
              type="button"
              onClick={() => {
                const next = Math.max(50, prefs.textZoom - 10);
                updatePrefs({ textZoom: next });
                rebuildActiveTab({ ...prefs, textZoom: next });
              }}
              aria-label="Perkecil teks"
              className="flex h-11 min-w-[56px] items-center justify-center text-[15px] font-bold text-[#0A84FF] cursor-pointer"
            >
              A
            </button>
            <span className="text-[15px] font-semibold text-white tabular-nums">
              {prefs.textZoom}%
            </span>
            <button
              type="button"
              onClick={() => {
                const next = Math.min(300, prefs.textZoom + 10);
                updatePrefs({ textZoom: next });
                rebuildActiveTab({ ...prefs, textZoom: next });
              }}
              aria-label="Perbesar teks"
              className="flex h-11 min-w-[56px] items-center justify-center text-[23px] font-bold text-[#0A84FF] cursor-pointer"
            >
              A
            </button>
          </div>
          <SheetToggle
            title="Izinkan zoom di semua situs"
            sub="Mengabaikan situs yang mengunci zoom"
            checked={prefs.forceZoom}
            onChange={(forceZoom) => {
              updatePrefs({ forceZoom });
              rebuildActiveTab({ ...prefs, forceZoom });
            }}
          />
          <SheetToggle
            title="Kontras tinggi"
            sub="Teks lebih tajam, tautan bergaris bawah"
            checked={prefs.highContrast}
            onChange={(highContrast) => {
              updatePrefs({ highContrast });
              rebuildActiveTab({ ...prefs, highContrast });
            }}
          />
          <SheetToggle
            title="Jarak teks lega"
            sub="Spasi huruf, kata, dan baris lebih longgar"
            checked={prefs.looseText}
            onChange={(looseText) => {
              updatePrefs({ looseText });
              rebuildActiveTab({ ...prefs, looseText });
            }}
          />
          <SheetItem
            title="Bacakan halaman"
            sub="Teks halaman dibacakan oleh mesin suara perangkat"
            onClick={() => {
              setSheet(null);
              handleToggleSpeak();
            }}
          />

          <SheetSection title="Ekstensi" />
          <SheetItem title="Kelola ekstensi" onClick={() => setSheet('extensions')} />

          <SheetSection title="Pengembang" />
          <SheetItem
            title="Mode Pengembang (Super User)"
            sub="Dikunci PIN di perangkat ini"
            onClick={() => {
              setSheet(null);
              openDevMode();
            }}
          />

          <SheetSection title="Tentang" />
          <SheetItem
            title="Periksa pembaruan aplikasi"
            sub="Cek rilis ModeSL.apk terbaru & panduan update tanpa uninstall"
            onClick={handleCheckUpdate}
          />
          <SheetItem
            title="Panduan update tanpa uninstall"
            sub="Konfigurasi keystore tetap di GitHub Secrets"
            onClick={() => setSheet('update')}
          />
          <SheetItem
            title="ModeSL by Reka"
            value={APP_VERSION}
            onClick={() => copyText(`ModeSL by Reka ${APP_VERSION}`, 'Versi disalin')}
            rightAction={<Copy className="h-3.5 w-3.5 text-[#636366] mr-1" />}
          />
        </SheetModal>
      )}

      {/* Update & Signing Setup Sheet */}
      {sheet === 'update' && (
        <SheetModal title="Pembaruan Aplikasi" onClose={() => setSheet('settings')}>
          <SheetSection title="Status rilis GitHub" />
          {updateStatus.checking ? (
            <SheetNote>Memeriksa rilis terbaru di GitHub Releases…</SheetNote>
          ) : updateStatus.error ? (
            <div className="rounded-[12px] bg-[#2C2C2E] p-3.5 text-[13.5px] leading-relaxed text-[#E5E5EA]">
              <div className="font-semibold text-[#FF9F0A]">Belum ada rilis APK atau gagal memeriksa</div>
              <p className="mt-1 text-[#A1A1A6]">{updateStatus.error}</p>
            </div>
          ) : updateStatus.tag ? (
            <div className="rounded-[12px] bg-[#2C2C2E] p-3.5 text-[13.5px] leading-relaxed text-[#E5E5EA]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white">Rilis {updateStatus.tag}</span>
                <span className="text-[12px] text-[#8E8E93] tabular-nums">
                  {updateStatus.isNewer ? 'Versi baru' : 'Terbaru'}
                </span>
              </div>
              <p className="mt-1 text-[#A1A1A6]">
                {updateStatus.apkUrl
                  ? 'ModeSL.apk tersedia untuk diunduh.'
                  : 'Rilis ini belum memiliki aset ModeSL.apk.'}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {updateStatus.apkUrl && (
                  <a
                    href={updateStatus.apkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-[10px] bg-[#0A84FF] px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-[#0A84FF]/90"
                  >
                    Unduh ModeSL.apk
                  </a>
                )}
                {updateStatus.htmlUrl && (
                  <a
                    href={updateStatus.htmlUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-[10px] bg-[#3A3A3C] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[#48484A]"
                  >
                    Buka halaman rilis
                  </a>
                )}
              </div>
            </div>
          ) : (
            <SheetNote>Tekan tombol di bawah untuk memeriksa rilis terbaru di repositori GitHub Anda.</SheetNote>
          )}
          <div className="mt-2">
            <SheetItem title="Periksa ulang sekarang" onClick={handleCheckUpdate} />
          </div>

          <SheetSection title="Agar bisa update tanpa uninstall" />
          <SheetNote>
            Android menolak pembaruan di atas aplikasi lama jika sertifikat penandatangan (keystore) berbeda atau nomor versi tidak naik. Gunakan satu keystore tetap untuk semua rilis berikutnya:
          </SheetNote>

          <div className="space-y-3 pt-1 text-[13px] leading-relaxed text-[#E5E5EA]">
            <div className="rounded-[12px] bg-[#2C2C2E] p-3">
              <div className="font-semibold text-white">1. Buat keystore sekali saja</div>
              <code className="mt-1.5 block overflow-x-auto rounded-[8px] bg-black/60 p-2 font-mono text-[11.5px] text-[#64D2FF]">
                keytool -genkeypair -v -keystore modesl.jks -keyalg RSA -keysize 2048 -validity 10000 -alias modesl
              </code>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    'keytool -genkeypair -v -keystore modesl.jks -keyalg RSA -keysize 2048 -validity 10000 -alias modesl',
                    'Perintah keytool disalin'
                  )
                }
                className="mt-2 text-[12.5px] font-medium text-[#0A84FF] cursor-pointer"
              >
                Salin perintah
              </button>
            </div>

            <div className="rounded-[12px] bg-[#2C2C2E] p-3">
              <div className="font-semibold text-white">2. Ubah ke Base64</div>
              <code className="mt-1.5 block overflow-x-auto rounded-[8px] bg-black/60 p-2 font-mono text-[11.5px] text-[#64D2FF]">
                base64 -w 0 modesl.jks
              </code>
              <button
                type="button"
                onClick={() => copyText('base64 -w 0 modesl.jks', 'Perintah base64 disalin')}
                className="mt-2 text-[12.5px] font-medium text-[#0A84FF] cursor-pointer"
              >
                Salin perintah
              </button>
            </div>

            <div className="rounded-[12px] bg-[#2C2C2E] p-3">
              <div className="font-semibold text-white">3. Simpan 4 Secrets di GitHub</div>
              <p className="mt-1 text-[#A1A1A6]">
                Buka Settings → Secrets and variables → Actions, lalu tambahkan:
              </p>
              <ul className="mt-1.5 space-y-1 font-mono text-[11.5px] text-[#E5E5EA]">
                <li>• MODE_SL_KEYSTORE_BASE64</li>
                <li>• MODE_SL_KEYSTORE_PASSWORD</li>
                <li>• MODE_SL_KEY_ALIAS</li>
                <li>• MODE_SL_KEY_PASSWORD</li>
              </ul>
            </div>

            <div className="rounded-[12px] bg-[#2C2C2E] p-3">
              <div className="font-semibold text-white">4. Terbitkan tag versi baru</div>
              <code className="mt-1.5 block overflow-x-auto rounded-[8px] bg-black/60 p-2 font-mono text-[11.5px] text-[#64D2FF]">
                git tag v2.2.0 && git push origin v2.2.0
              </code>
              <button
                type="button"
                onClick={() => copyText('git tag v2.2.0 && git push origin v2.2.0', 'Perintah tag disalin')}
                className="mt-2 text-[12.5px] font-medium text-[#0A84FF] cursor-pointer"
              >
                Salin perintah
              </button>
              <p className="mt-2 text-[12px] text-[#8E8E93]">
                Simpan file modesl.jks dan sandinya dengan aman. Jika APK lama sebelumnya ditandatangani kunci debug berbeda, uninstall hanya diperlukan sekali saat berpindah ke APK bertanda tangan tetap.
              </p>
            </div>
          </div>
        </SheetModal>
      )}

      {/* Custom Dialogs */}
      {promptState && (
        <PromptDialog
          title={promptState.title}
          hint={promptState.hint}
          initial={promptState.initial}
          message={promptState.message}
          inputType={promptState.inputType}
          onConfirm={promptState.onConfirm}
          onCancel={() => setPromptState(null)}
        />
      )}

      {choiceState && (
        <ChoiceDialog
          title={choiceState.title}
          options={choiceState.options}
          checkedIndex={choiceState.checkedIndex}
          message={choiceState.message}
          onPick={choiceState.onPick}
          onCancel={() => setChoiceState(null)}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          destructive={confirmState.destructive}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}

      {editingScript.open && (
        <ScriptEditorDialog
          initial={editingScript.script}
          onSave={(s) => {
            scriptManagerRef.current!.save(s);
            setEditingScript({ open: false, script: null });
            bumpStore();
            rebuildActiveTab();
          }}
          onCancel={() => setEditingScript({ open: false, script: null })}
        />
      )}

      {pendingInstall && (
        <ConfirmDialog
          title={pendingInstall.name}
          message={`Berjalan di: ${pendingInstall.hosts.join(', ')}\n\nSkrip pihak ketiga akan berjalan di halaman situs tersebut. Pasang hanya yang Anda percayai.\n\n${
            pendingInstall.warnings.length
              ? `Peringatan:\n- ${pendingInstall.warnings.join('\n- ')}`
              : 'Tidak terdeteksi API yang tidak didukung.'
          }`}
          confirmLabel="Pasang"
          onConfirm={() => {
            scriptManagerRef.current!.save({
              id: `g_${pendingInstall.hit.id}`,
              name: pendingInstall.name,
              match: pendingInstall.hosts.join(','),
              code: pendingInstall.code,
              enabled: true,
              atStart: pendingInstall.atStart,
              builtin: false,
            });
            setPendingInstall(null);
            bumpStore();
            rebuildActiveTab();
            showSnack('Terpasang. Muat ulang halaman.');
          }}
          onCancel={() => setPendingInstall(null)}
        />
      )}

      {/* Snackbar Toast */}
      {snack && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 bottom-[112px] z-[70] -translate-x-1/2 max-w-[90vw] rounded-[12px] bg-[#2C2C2E] border border-[#38383A] px-4 py-2.5 text-[13.5px] text-white shadow-xl animate-fade-in"
        >
          {snack}
        </div>
      )}
    </div>
  );
}
