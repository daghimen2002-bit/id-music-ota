import { InteractionManager } from 'react-native';
import { isCleanArtworkURL } from '../types';
import { NativeStorage } from './native';
import { FastKV, NativeAudioTools } from './nativeV3';

const ART_CACHE_KEY = 'idmusic_art_cache_v1';
const MAX_ART_CACHE = 120;
const MAX_CONCURRENT = 2;

export interface ArtCacheEntry {
  fileName: string;
  ts: number;
  directUri?: string;
}

let downloadsDir = '';
let currentDocumentsDir = '';
let currentCachesDir = '';
const sandboxListeners = new Set<() => void>();
let memMap: Record<string, ArtCacheEntry> = {};
let initialized = false;
let cacheEnabled = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function updateSandboxDirsFromDownloads(dlDir: string) {
  const clean = (dlDir || '').replace(/\/+$/, '');
  if (!clean) return;
  const docsMarker = '/Documents';
  const idx = clean.indexOf(docsMarker);
  if (idx !== -1) {
    const nextDocs = clean.slice(0, idx + docsMarker.length);
    const containerRoot = clean.slice(0, idx);
    const nextCaches = containerRoot ? `${containerRoot}/Library/Caches` : '';
    const changed = nextDocs !== currentDocumentsDir || (nextCaches && nextCaches !== currentCachesDir);
    currentDocumentsDir = nextDocs;
    if (nextCaches) currentCachesDir = nextCaches;
    if (changed) {
      sandboxListeners.forEach((fn) => fn());
    }
  }
}

export function subscribeSandboxDirs(cb: () => void): () => void {
  sandboxListeners.add(cb);
  return () => {
    sandboxListeners.delete(cb);
  };
}

export function resolveLocalSandboxUri(uri?: string): string | undefined {
  if (!uri || typeof uri !== 'string') return uri;
  if (
    uri.startsWith('http://') ||
    uri.startsWith('https://') ||
    uri.startsWith('data:') ||
    uri.startsWith('ph://') ||
    uri.startsWith('assets-library://')
  ) {
    return uri;
  }
  const hadFileScheme = uri.startsWith('file://');
  const rawPath = hadFileScheme ? uri.slice('file://'.length) : uri;
  if (!rawPath.startsWith('/')) return uri;

  if (currentDocumentsDir) {
    const docsIdx = rawPath.indexOf('/Documents/');
    if (docsIdx !== -1) {
      const rel = rawPath.slice(docsIdx + '/Documents/'.length);
      const healed = `${currentDocumentsDir}/${rel}`;
      return hadFileScheme ? `file://${healed}` : healed;
    }
    if (rawPath.endsWith('/Documents')) {
      return hadFileScheme ? `file://${currentDocumentsDir}` : currentDocumentsDir;
    }
  }

  if (currentCachesDir) {
    const cachesIdx = rawPath.indexOf('/Library/Caches/');
    if (cachesIdx !== -1) {
      const rel = rawPath.slice(cachesIdx + '/Library/Caches/'.length);
      const healed = `${currentCachesDir}/${rel}`;
      return hadFileScheme ? `file://${healed}` : healed;
    }
    if (rawPath.endsWith('/Library/Caches')) {
      return hadFileScheme ? `file://${currentCachesDir}` : currentCachesDir;
    }
  }

  return uri;
}

const inFlightByUrl = new Map<string, string>(); // remoteUrl -> artId
const urlByArtId = new Map<string, string>(); // artId -> remoteUrl
const pendingQueue: string[] = [];
const listenersByUrl = new Map<string, Set<(localUri: string) => void>>();

function hashUrl(url: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < url.length; i++) {
    const c = url.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const raw = JSON.stringify(memMap);
    FastKV.set(ART_CACHE_KEY, raw);
    NativeStorage.setItem(ART_CACHE_KEY, raw).catch(() => {});
  }, 600);
}

function pruneOldestIfNeeded() {
  const keys = Object.keys(memMap);
  if (keys.length <= MAX_ART_CACHE) return;
  keys.sort((a, b) => (memMap[a]?.ts || 0) - (memMap[b]?.ts || 0));
  const toDrop = keys.slice(0, keys.length - MAX_ART_CACHE);
  for (const k of toDrop) {
    const fn = memMap[k]?.fileName;
    delete memMap[k];
    if (fn) NativeStorage.deleteFile(fn).catch(() => {});
  }
}

export function initArtworkCacheSync(dlDir: string, snapshotMap?: Record<string, ArtCacheEntry>) {
  downloadsDir = (dlDir || '').replace(/\/+$/, '');
  updateSandboxDirsFromDownloads(downloadsDir);
  try {
    const kvRaw = FastKV.getString(ART_CACHE_KEY);
    if (kvRaw) {
      const parsed = JSON.parse(kvRaw);
      if (parsed && typeof parsed === 'object') memMap = { ...parsed, ...memMap };
    }
  } catch {}
  if (snapshotMap && typeof snapshotMap === 'object') {
    memMap = { ...snapshotMap, ...memMap };
  }
  initialized = true;
}

export async function hydrateArtworkCacheFromStorage(dlDir: string) {
  downloadsDir = (dlDir || '').replace(/\/+$/, '');
  updateSandboxDirsFromDownloads(downloadsDir);
  if (!initialized) {
    try {
      const raw = FastKV.getString(ART_CACHE_KEY) || (await NativeStorage.getItem(ART_CACHE_KEY));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          memMap = { ...parsed, ...memMap };
          FastKV.set(ART_CACHE_KEY, JSON.stringify(memMap));
        }
      }
    } catch {}
    initialized = true;
  }
}

export function enableArtworkCachingAfterBoot() {
  if (cacheEnabled) return;
  cacheEnabled = true;
  InteractionManager.runAfterInteractions(() => {
    pumpQueue();
  });
}

export function exportArtworkCacheSnapshot(): Record<string, ArtCacheEntry> {
  return memMap;
}

export function getCachedArtworkUri(remoteUri?: string): string | undefined {
  if (!remoteUri || !isCleanArtworkURL(remoteUri)) return resolveLocalSandboxUri(remoteUri);
  if (!remoteUri.startsWith('http://') && !remoteUri.startsWith('https://')) {
    return resolveLocalSandboxUri(remoteUri);
  }
  const hit = memMap[remoteUri];
  if (hit?.directUri) return resolveLocalSandboxUri(hit.directUri);
  if (hit?.fileName && downloadsDir) {
    return `file://${downloadsDir}/${hit.fileName}`;
  }
  return remoteUri;
}

export async function cacheArtworkNatively(remoteUri?: string): Promise<string | undefined> {
  if (!remoteUri || !isCleanArtworkURL(remoteUri)) return remoteUri;
  if (!remoteUri.startsWith('http://') && !remoteUri.startsWith('https://')) return remoteUri;
  if (memMap[remoteUri]?.directUri) return memMap[remoteUri].directUri;
  if (!NativeAudioTools?.cacheArtworkToDisk) return getCachedArtworkUri(remoteUri);
  try {
    const res = await NativeAudioTools.cacheArtworkToDisk(remoteUri, hashUrl(remoteUri));
    const localUri = res?.uri || (res?.path ? `file://${res.path}` : '');
    if (localUri) {
      memMap[remoteUri] = { fileName: '', directUri: localUri, ts: Date.now() };
      pruneOldestIfNeeded();
      scheduleSave();
      const cbs = listenersByUrl.get(remoteUri);
      if (cbs) cbs.forEach((fn) => fn(localUri));
      return localUri;
    }
  } catch {}
  return getCachedArtworkUri(remoteUri);
}

export function invalidateCachedArtwork(remoteUri?: string) {
  if (!remoteUri) return;
  const hit = memMap[remoteUri];
  if (!hit) return;
  delete memMap[remoteUri];
  if (hit.fileName) NativeStorage.deleteFile(hit.fileName).catch(() => {});
  scheduleSave();
}

export function subscribeArtworkCached(remoteUri: string, cb: (localUri: string) => void): () => void {
  let set = listenersByUrl.get(remoteUri);
  if (!set) {
    set = new Set();
    listenersByUrl.set(remoteUri, set);
  }
  set.add(cb);
  return () => {
    const cur = listenersByUrl.get(remoteUri);
    if (!cur) return;
    cur.delete(cb);
    if (cur.size === 0) listenersByUrl.delete(remoteUri);
  };
}

function pumpQueue() {
  if (!cacheEnabled || !downloadsDir) return;
  while (inFlightByUrl.size < MAX_CONCURRENT && pendingQueue.length > 0) {
    const url = pendingQueue.shift();
    if (!url || memMap[url] || inFlightByUrl.has(url)) continue;
    const artId = `artcache_${hashUrl(url)}`;
    inFlightByUrl.set(url, artId);
    urlByArtId.set(artId, url);
    try {
      NativeStorage.downloadTrack(artId, url, 'jpg');
    } catch {
      inFlightByUrl.delete(url);
      urlByArtId.delete(artId);
    }
  }
}

export function queueArtworkCache(remoteUri?: string) {
  if (!remoteUri || !isCleanArtworkURL(remoteUri)) return;
  if (!remoteUri.startsWith('http://') && !remoteUri.startsWith('https://')) return;
  if (memMap[remoteUri] || inFlightByUrl.has(remoteUri)) return;
  if (!pendingQueue.includes(remoteUri)) {
    pendingQueue.push(remoteUri);
  }
  if (cacheEnabled) pumpQueue();
}

export function isArtworkCacheDownloadId(id?: string): boolean {
  return typeof id === 'string' && id.startsWith('artcache_');
}

export function handleArtworkDownloadComplete(artId: string, localFileName?: string) {
  const url = urlByArtId.get(artId);
  if (url) {
    inFlightByUrl.delete(url);
    urlByArtId.delete(artId);
    if (localFileName) {
      memMap[url] = { fileName: localFileName, ts: Date.now() };
      pruneOldestIfNeeded();
      scheduleSave();
      if (downloadsDir) {
        const localUri = `file://${downloadsDir}/${localFileName}`;
        const cbs = listenersByUrl.get(url);
        if (cbs) {
          cbs.forEach((fn) => fn(localUri));
        }
      }
    }
  }
  pumpQueue();
}

export function handleArtworkDownloadError(artId: string) {
  const url = urlByArtId.get(artId);
  if (url) {
    inFlightByUrl.delete(url);
    urlByArtId.delete(artId);
  }
  pumpQueue();
}
