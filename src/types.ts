export enum Mode {
  AUTO = 'AUTO',
  PROXY = 'PROXY',
  DIRECT = 'DIRECT',
}

export enum Route {
  DIRECT = 'DIRECT',
  PROXY = 'PROXY',
}

export interface Bookmark {
  title: string;
  url: string;
  fav: boolean;
}

export interface Visit {
  title: string;
  url: string;
  time: number;
}

export interface DownloadItem {
  id: string;
  name: string;
  url: string;
  viaProxy: boolean;
  path?: string;
  status: 'queued' | 'downloading' | 'paused' | 'complete';
  downloaded: number;
  total: number;
}

export interface UserScript {
  id: string;
  name: string;
  match: string;
  code: string;
  enabled: boolean;
  atStart: boolean;
  builtin: boolean;
}

export interface BrowserProfile {
  id: string;
  name: string;
}

export interface RuleEntry {
  host: string;
  mode: Mode;
  learned: boolean;
}

export interface ReaderArticle {
  title: string;
  blocks: ReaderBlock[];
  url: string;
}

export type ReaderBlock =
  | { type: 'h2'; text: string }
  | { type: 'h3'; text: string }
  | { type: 'p'; text: string }
  | { type: 'li'; text: string }
  | { type: 'img'; src: string; alt: string };

export interface TabState {
  id: string;
  profileId: string | null;
  profileLabel: string | null;
  title: string;
  url: string;
  history: string[];
  historyIndex: number;
  isStart: boolean;
  loaded: boolean;
  loading: boolean;
  desktop: boolean;
  retried: boolean;
  errorUrl: string | null;
  errorMsg: string | null;
  html: string;
  rawHtml: string;
  readerMode: boolean;
  readerArticle: ReaderArticle | null;
  proxied: boolean;
  blockedInPage: number;
  reloadToken: number;
  previewHost: string;
}

export interface PrefsState {
  adBlock: boolean;
  httpsOnly: boolean;
  sendDnt: boolean;
  autoRoute: boolean;
  proxyAll: boolean;
  proxyUrl: string;
  searchEngine: number;
  textZoom: number;
  forceZoom: boolean;
  highContrast: boolean;
  looseText: boolean;
  ramSaver: boolean;
  clearOnExit: boolean;
  safeBrowsing: boolean;
  suPin: string;
  suProfiles: string;
  suProxyRestore: string;
  uaMode: number;
  debugWeb: boolean;
  noCache: boolean;
  systemAutofill: boolean;
}

export interface SearchEngine {
  name: string;
  urlPrefix: string;
}

export interface ExtHit {
  id: string;
  name: string;
  desc: string;
  installs: number;
  codeUrl: string;
}

export interface ParsedExtension {
  hit: ExtHit;
  name: string;
  hosts: string[];
  atStart: boolean;
  code: string;
  warnings: string[];
}

export interface RequestLogEntry {
  id: string;
  method: string;
  host: string;
  path: string;
  status: number | string;
  time: number;
}
