import { InteractionManager } from 'react-native';
import { cleanTrackTitle, isCleanArtworkURL, type Track } from '../types';
import { getArtworkFallbackChain, upgradeArtworkUrl } from '../utils/artworkUrl';
import { fetchCanonicalTrackMeta } from './metadata';
import { searchYouTubeMusicAPI } from './youtube';
import { NativeStorage } from './native';
import { FastKV, NativeAudioTools, NativeFileSystem } from './nativeV3';

const ART_CACHE_KEY = 'idmusic_art_cache_v1';
const HD_MIGRATED_KEY = 'idmusic_hd_covers_migrated_v2';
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

const B64_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHA[(n >> 18) & 63];
    out += B64_ALPHA[(n >> 12) & 63];
    out += i + 1 < len ? B64_ALPHA[(n >> 6) & 63] : '=';
    out += i + 2 < len ? B64_ALPHA[n & 63] : '=';
  }
  return out;
}

async function getDocsDir(): Promise<string> {
  if (currentDocumentsDir) return currentDocumentsDir;
  try {
    const dirs = await NativeFileSystem?.getDirectories?.();
    if (dirs?.documents) {
      currentDocumentsDir = String(dirs.documents).replace(/\/+$/, '');
      if (dirs.caches) currentCachesDir = String(dirs.caches).replace(/\/+$/, '');
      return currentDocumentsDir;
    }
  } catch {}
  return '';
}

/**
 * Downloads original full-resolution cover artwork directly to Documents/covers/
 * with ZERO downscaling or low-quality JPEG recompression.
 */
export async function saveOriginalArtworkToCovers(remoteUrl: string, fileKey: string): Promise<string | null> {
  const candidates = getArtworkFallbackChain(remoteUrl, 1200);
  if (!candidates.length) return null;

  const docsDir = await getDocsDir();
  const safeId = String(fileKey || 'cover').replace(/[^A-Za-z0-9_-]/g, '_');

  if (docsDir && NativeFileSystem?.writeFileBase64) {
    for (const candidate of candidates) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 8000);
      try {
        const res = await fetch(candidate, { signal: ac.signal });
        if (!res.ok) continue;
        const ct = String(res.headers.get('content-type') || '').toLowerCase();
        if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) continue;
        const buf = await res.arrayBuffer();
        if (!buf || buf.byteLength < 1024) continue;
        const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
        const destPath = `${docsDir}/covers/${safeId}.${ext}`;
        const b64 = bytesToBase64(new Uint8Array(buf));
        await NativeFileSystem.writeFileBase64(destPath, b64, false);
        return `file://${destPath}`;
      } catch {
        // Try next fallback candidate
      } finally {
        clearTimeout(timer);
      }
    }
  }

  // Fallback to native cacheArtworkToDisk only if NativeFileSystem is unavailable
  if (NativeAudioTools?.cacheArtworkToDisk) {
    for (const candidate of candidates) {
      try {
        const cached = await NativeAudioTools.cacheArtworkToDisk(candidate, safeId);
        if (cached?.path) {
          const p = String(cached.path);
          return p.startsWith('file://') ? p : `file://${p}`;
        }
      } catch {}
    }
  }

  return null;
}

function extractYouTubeIdForCover(track: Track): string {
  const cands = [
    track.youtubeVideoId || '',
    (track as any).videoId || '',
    String(track.id || '').replace(/^(?:ytm?|youtube)[:_-]/i, ''),
    track.externalURL || '',
  ];
  for (const raw of cands) {
    const s = String(raw || '').trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    const m = s.match(/(?:v=|youtu\.be\/|\/embed\/|\/shorts\/)([A-Za-z0-9_-]{11})/);
    if (m?.[1]) return m[1];
  }
  return '';
}

async function lookupITunesHdCover(title: string, artist?: string): Promise<string | null> {
  const cleanT = cleanTrackTitle(title || '').trim();
  const cleanA = (artist || '').replace(/^(?:offline|youtube(?:\s+music)?|local)$/i, '').trim();
  const term = `${cleanA} ${cleanT}`.trim();
  if (term.length < 3) return null;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 7000);
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=1`,
      { signal: ac.signal },
    );
    if (!res.ok) return null;
    const json = await res.json();
    const hit = Array.isArray(json?.results) ? json.results[0] : null;
    const raw = hit?.artworkUrl100 || hit?.artworkUrl60;
    return raw ? upgradeArtworkUrl(String(raw), 1200) || null : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function upgradeSingleTrackHdCover(track: Track): Promise<string | null> {
  if (!track) return null;
  const remoteCandidate =
    (track as any).originalArtwork ||
    (track as any).remoteArtwork ||
    (track.artworkURL && /^https?:\/\//i.test(track.artworkURL) ? track.artworkURL : '');

  const candidates: string[] = [];
  const pushUrl = (u?: string | null) => {
    const up = u ? upgradeArtworkUrl(u, 1200) : undefined;
    if (up && /^https?:\/\//i.test(up) && !candidates.includes(up)) {
      candidates.push(up);
    }
  };

  pushUrl(remoteCandidate);

  const ytId = extractYouTubeIdForCover(track);
  if (ytId) {
    pushUrl(`https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`);
  }

  // Try existing candidates first before hitting search APIs
  const fileKey = `${track.id}_hd_${Date.now()}`;
  for (const url of candidates) {
    const saved = await saveOriginalArtworkToCovers(url, fileKey);
    if (saved) return saved;
  }

  // Fallback to YouTube Music (square w1200-h1200) and canonical metadata lookup (iTunes / Deezer)
  if (track.title) {
    const cleanT = cleanTrackTitle(track.title || '').trim();
    const cleanA = (track.artist || '').replace(/^(?:offline|youtube(?:\s+music)?|local)$/i, '').trim();
    const ytmQuery = `${cleanA} ${cleanT}`.trim();
    if (ytmQuery.length >= 3) {
      try {
        const ytmRes = await searchYouTubeMusicAPI(ytmQuery, 3);
        const ytmHit = ytmRes.tracks.find((x) => Boolean(x.artworkURL && /^https?:\/\//i.test(x.artworkURL)));
        if (ytmHit?.artworkURL) {
          const saved = await saveOriginalArtworkToCovers(ytmHit.artworkURL, fileKey);
          if (saved) return saved;
        }
      } catch {}
    }

    try {
      const canon = await fetchCanonicalTrackMeta(track.title, track.artist, track.duration);
      if (canon?.artworkURL) {
        const saved = await saveOriginalArtworkToCovers(canon.artworkURL, fileKey);
        if (saved) return saved;
      }
    } catch {}

    const itunesUrl = await lookupITunesHdCover(track.title, track.artist);
    if (itunesUrl) {
      const saved = await saveOriginalArtworkToCovers(itunesUrl, fileKey);
      if (saved) return saved;
    }
  }

  return null;
}

let hdMigrationRunning = false;

export async function runBackgroundHdCoverMigration(
  tracks: Track[],
  opts: {
    isOffline: () => boolean;
    isManuallyEdited: (trackId: string) => Promise<boolean>;
    onTrackCoverUpgraded: (trackId: string, localCoverUri: string) => void;
  },
): Promise<void> {
  if (hdMigrationRunning || !tracks.length || opts.isOffline()) return;
  hdMigrationRunning = true;
  try {
    let migratedList: string[] = [];
    try {
      const raw = FastKV.getString(HD_MIGRATED_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) migratedList = parsed.map(String);
      }
    } catch {}
    const migratedSet = new Set<string>(migratedList);
    const persistMigrated = () => {
      try {
        FastKV.set(HD_MIGRATED_KEY, JSON.stringify(Array.from(migratedSet)));
      } catch {}
    };

    const queue = tracks.filter((t) => {
      if (!t?.id || migratedSet.has(t.id)) return false;
      // Skip video-only tracks that intentionally use real video frames without remote covers
      if ((t.genre === 'Video' || t.album === 'Downloaded Video') && !t.artworkURL) return false;
      return true;
    });

    const CONCURRENCY = 2;
    for (let i = 0; i < queue.length; i += CONCURRENCY) {
      if (opts.isOffline()) break;
      const batch = queue.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (track) => {
          try {
            if (await opts.isManuallyEdited(track.id)) {
              migratedSet.add(track.id);
              return;
            }
            const savedUri = await upgradeSingleTrackHdCover(track);
            if (savedUri) {
              opts.onTrackCoverUpgraded(track.id, savedUri);
              migratedSet.add(track.id);
            }
          } catch {}
        }),
      );
      persistMigrated();
      if (i + CONCURRENCY < queue.length) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
    persistMigrated();
  } finally {
    hdMigrationRunning = false;
  }
}

