import { API_BASE_URL } from '../config/fetcherConfig';
import { cleanTrackTitle, type Track } from '../types';
import { cleanFilenameForLookup, extractArtistAndTitle, fetchCanonicalTrackMeta } from './metadata';
import { NativeStorage } from './native';
import { NativeAudioTools, NativeFileSystem, NativeShazam, FastKV } from './nativeV3';

export interface LyricWord {
  timeSec: number;
  text: string;
}

export interface LyricOccurrence {
  startMs: number;
  endMs: number;
  words?: Array<{ word: string; startMs: number; endMs: number }>;
}

export interface LyricLine {
  timeSec: number;
  text: string;
  words?: LyricWord[];
  occurrences?: LyricOccurrence[];
}

export interface LyricsResult {
  synced: LyricLine[];
  plain: string;
  offsetSec?: number;
  source:
    | 'lrclib'
    | 'kugou'
    | 'lyricsovh'
    | 'custom'
    | 'shazam-lrclib'
    | 'shazam-plain'
    | 'recognized-lrclib'
    | 'ai-transcribed'
    | 'none';
}

const CACHE_KEY = 'idmusic_lrc_cache_v6';
const OFFSET_CACHE_KEY = 'idmusic_lyrics_offsets_v1';
const OFFSET_TS_KEY = 'idmusic_lyrics_offset_ts_v1';
const MAX_CACHE = 250;

export interface CloudLrcEntry {
  rawSynced?: string;
  plain?: string;
  src?: LyricsResult['source'];
  sig?: string;
  title?: string;
  artist?: string;
  youtubeVideoId?: string;
  driveAudioFileId?: string;
  titleNorm?: string;
  artistNorm?: string;
  ts: number;
}

export interface CloudOffsetEntry {
  offsetSec: number;
  updatedAt: number;
}

let memCache: Record<string, CloudLrcEntry> | null = null;
let memOffsets: Record<string, number> | null = null;
let memOffsetTs: Record<string, number> | null = null;
const lyricsChangedListeners = new Set<() => void>();

export function subscribeLyricsChanged(cb: () => void): () => void {
  lyricsChangedListeners.add(cb);
  return () => {
    lyricsChangedListeners.delete(cb);
  };
}

function emitLyricsChanged() {
  lyricsChangedListeners.forEach((fn) => {
    try { fn(); } catch {}
  });
}

export function getCanonicalLyricsKeys(
  track: Pick<Track, 'id' | 'youtubeVideoId' | 'driveAudioFileId' | 'externalURL' | 'title' | 'artist'>,
): string[] {
  const keys: string[] = [];
  if (track.id) keys.push(track.id);
  const ytId =
    track.youtubeVideoId ||
    (track.externalURL && track.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
    '';
  if (ytId) keys.push(`yt:${ytId}`);
  if (track.driveAudioFileId) keys.push(`drv:${track.driveAudioFileId}`);
  const cleanA = normText(cleanChannelArtist(track.artist || ''));
  const cleanT = normText(cleanFilenameForLookup(track.title || ''));
  if (cleanA && cleanT) keys.push(`meta:${cleanA}|${cleanT}`);
  if (cleanT) keys.push(`title:${cleanT}`);
  return keys;
}

function getLyricsCacheKeys(
  track: Pick<Track, 'id' | 'youtubeVideoId' | 'driveAudioFileId' | 'externalURL' | 'title' | 'artist'>,
): string[] {
  const keys: string[] = [];
  if (track.id) keys.push(track.id);
  const ytId =
    track.youtubeVideoId ||
    (track.externalURL && track.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
    (track.id && track.id.match(/^(?:offline|yt)[_-]([0-9A-Za-z_-]{11})(?:$|[._-])/)?.[1]) ||
    '';
  if (ytId) {
    keys.push(`yt:${ytId}`);
    if (!keys.includes(ytId)) keys.push(ytId);
  }
  if (track.driveAudioFileId) keys.push(`drv:${track.driveAudioFileId}`);
  const cleanA = normText(cleanChannelArtist(track.artist || ''));
  const cleanT = normText(cleanFilenameForLookup(track.title || ''));
  if (cleanA && cleanT) keys.push(`meta:${cleanA}|${cleanT}`);
  return keys;
}

async function ensureOffsetsLoaded() {
  if (!memOffsets) {
    try {
      const raw = FastKV.getString(OFFSET_CACHE_KEY) || (await NativeStorage.getItem(OFFSET_CACHE_KEY));
      memOffsets = raw ? JSON.parse(raw) : {};
      if (raw) FastKV.set(OFFSET_CACHE_KEY, raw);
    } catch {
      memOffsets = {};
    }
  }
  if (!memOffsetTs) {
    try {
      const rawTs = FastKV.getString(OFFSET_TS_KEY) || (await NativeStorage.getItem(OFFSET_TS_KEY));
      memOffsetTs = rawTs ? JSON.parse(rawTs) : {};
      if (rawTs) FastKV.set(OFFSET_TS_KEY, rawTs);
    } catch {
      memOffsetTs = {};
    }
  }
}

export async function getSavedLyricOffset(
  track: Pick<Track, 'id' | 'youtubeVideoId' | 'driveAudioFileId' | 'externalURL' | 'title' | 'artist'>,
): Promise<number> {
  await ensureOffsetsLoaded();
  for (const k of getLyricsCacheKeys(track)) {
    if (typeof memOffsets?.[k] === 'number' && Number.isFinite(memOffsets[k])) {
      return memOffsets[k];
    }
  }
  return 0;
}

export async function saveLyricOffset(
  track: Pick<Track, 'id' | 'youtubeVideoId' | 'driveAudioFileId' | 'externalURL' | 'title' | 'artist'>,
  offsetSec: number,
): Promise<void> {
  await ensureOffsetsLoaded();
  if (!memOffsets) memOffsets = {};
  if (!memOffsetTs) memOffsetTs = {};
  const val = Number(offsetSec.toFixed(3));
  const now = Date.now();
  for (const k of getLyricsCacheKeys(track)) {
    memOffsets[k] = val;
    memOffsetTs[k] = now;
  }
  try {
    const raw = JSON.stringify(memOffsets);
    const rawTs = JSON.stringify(memOffsetTs);
    FastKV.set(OFFSET_CACHE_KEY, raw);
    FastKV.set(OFFSET_TS_KEY, rawTs);
    await NativeStorage.setItem(OFFSET_CACHE_KEY, raw);
    await NativeStorage.setItem(OFFSET_TS_KEY, rawTs);
  } catch {}
  emitLyricsChanged();
}

function decodeBase64UTF8(b64: string): string {
  if (!b64) return '';
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const bytes: number[] = [];
  let i = 0;
  while (i < clean.length) {
    const e1 = alphabet.indexOf(clean[i++]);
    const e2 = alphabet.indexOf(clean[i++]);
    const e3 = clean[i] === '=' ? -1 : alphabet.indexOf(clean[i]); i++;
    const e4 = clean[i] === '=' ? -1 : alphabet.indexOf(clean[i]); i++;
    if (e1 < 0 || e2 < 0) break;
    bytes.push((e1 << 2) | (e2 >> 4));
    if (e3 >= 0) bytes.push(((e2 & 15) << 4) | (e3 >> 2));
    if (e4 >= 0) bytes.push(((e3 & 3) << 6) | e4);
  }
  // Decode UTF-8 byte sequence safely in Hermes without relying on atob/TextDecoder
  let out = '';
  let j = 0;
  while (j < bytes.length) {
    const b1 = bytes[j++];
    if (b1 < 0x80) {
      out += String.fromCharCode(b1);
    } else if (b1 >= 0xc0 && b1 < 0xe0 && j < bytes.length) {
      const b2 = bytes[j++];
      out += String.fromCharCode(((b1 & 0x1f) << 6) | (b2 & 0x3f));
    } else if (b1 >= 0xe0 && b1 < 0xf0 && j + 1 < bytes.length) {
      const b2 = bytes[j++];
      const b3 = bytes[j++];
      out += String.fromCharCode(((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
    } else if (b1 >= 0xf0 && j + 2 < bytes.length) {
      const b2 = bytes[j++];
      const b3 = bytes[j++];
      const b4 = bytes[j++];
      let cp = ((b1 & 0x07) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out.replace(/^\uFEFF/, '');
}

async function loadCache() {
  if (memCache) return memCache;
  try {
    const raw = FastKV.getString(CACHE_KEY) || (await NativeStorage.getItem(CACHE_KEY));
    if (raw) {
      memCache = JSON.parse(raw);
      if (memCache && typeof memCache === 'object') {
        FastKV.set(CACHE_KEY, raw);
        return memCache;
      }
    }
  } catch {}
  memCache = {};
  return memCache;
}

async function saveCacheEntry(
  idOrKeys: string | string[],
  entry: {
    rawSynced?: string;
    plain?: string;
    src?: LyricsResult['source'];
    sig?: string;
    title?: string;
    artist?: string;
    youtubeVideoId?: string;
    driveAudioFileId?: string;
    titleNorm?: string;
    artistNorm?: string;
  },
) {
  const hasSynced = Boolean(entry.rawSynced && entry.rawSynced.trim().length > 20);
  const hasListenedPlain =
    Boolean(entry.plain && entry.plain.trim().length > 15) &&
    (entry.src === 'shazam-lrclib' ||
      entry.src === 'shazam-plain' ||
      entry.src === 'recognized-lrclib' ||
      entry.src === 'ai-transcribed' ||
      entry.src === 'custom');
  if (!hasSynced && !hasListenedPlain) return;
  const cache = await loadCache();
  const keys = Array.isArray(idOrKeys) ? idOrKeys : [idOrKeys];
  for (const k of keys) {
    if (!k) continue;
    cache[k] = { ...entry, ts: Date.now() };
  }
  const allKeys = Object.keys(cache);
  if (allKeys.length > MAX_CACHE) {
    allKeys
      .sort((a, b) => (cache[a]?.ts || 0) - (cache[b]?.ts || 0))
      .slice(0, allKeys.length - MAX_CACHE)
      .forEach((k) => delete cache[k]);
  }
  try {
    const raw = JSON.stringify(cache);
    FastKV.set(CACHE_KEY, raw);
    await NativeStorage.setItem(CACHE_KEY, raw);
  } catch {}
  emitLyricsChanged();
}

export async function saveSyncedOrCustomLyricsToCache(
  track: Pick<Track, 'id' | 'youtubeVideoId' | 'driveAudioFileId' | 'externalURL' | 'title' | 'artist'>,
  text: string,
  src: LyricsResult['source'] = 'custom',
): Promise<void> {
  const cleaned = cleanLyricsText(text);
  if (!cleaned || cleaned.trim().length <= 15) return;
  const hasTimestamps = /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(cleaned);
  const ytId =
    track.youtubeVideoId ||
    (track.externalURL && track.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
    undefined;
  const titleNorm = normalizeTrackKey(track.title || '');
  const artistNorm = normText(cleanChannelArtist(track.artist || ''));
  const sig = `${normText(track.title || '')}|${normText(track.artist || '')}`;
  const keys = getCanonicalLyricsKeys(track);
  await saveCacheEntry(keys, {
    ...(hasTimestamps ? { rawSynced: cleaned } : { plain: cleaned }),
    src,
    sig,
    ...(track.title ? { title: track.title } : {}),
    ...(track.artist ? { artist: track.artist } : {}),
    ...(ytId ? { youtubeVideoId: ytId } : {}),
    ...(track.driveAudioFileId ? { driveAudioFileId: track.driveAudioFileId } : {}),
    ...(titleNorm ? { titleNorm } : {}),
    ...(artistNorm ? { artistNorm } : {}),
  });
}

export async function clearCachedLyricsForTrack(
  track: Pick<Track, 'id' | 'youtubeVideoId' | 'driveAudioFileId' | 'externalURL' | 'title' | 'artist'>,
): Promise<void> {
  const cache = await loadCache();
  const keys = Array.from(new Set([...getCanonicalLyricsKeys(track), ...getLyricsCacheKeys(track)]));
  let changed = false;
  for (const k of keys) {
    if (k && k in cache) {
      delete cache[k];
      changed = true;
    }
  }
  if (!changed) return;
  try {
    const raw = JSON.stringify(cache);
    FastKV.set(CACHE_KEY, raw);
    await NativeStorage.setItem(CACHE_KEY, raw);
  } catch {}
  emitLyricsChanged();
}

export async function exportLyricsCloudSnapshot(): Promise<{
  lrcEntries: Record<string, CloudLrcEntry>;
  offsets: Record<string, CloudOffsetEntry>;
}> {
  const cache = await loadCache();
  await ensureOffsetsLoaded();

  const lrcEntries: Record<string, CloudLrcEntry> = {};
  const entries = Object.entries(cache).filter(([, v]) => Boolean(v && (v.rawSynced || v.plain)));
  // Prioritize custom & ai-transcribed lyrics, then newest
  entries.sort((a, b) => {
    const pa = a[1].src === 'custom' || a[1].src === 'ai-transcribed' ? 1 : 0;
    const pb = b[1].src === 'custom' || b[1].src === 'ai-transcribed' ? 1 : 0;
    if (pa !== pb) return pb - pa;
    return (b[1].ts || 0) - (a[1].ts || 0);
  });
  for (const [k, v] of entries.slice(0, 220)) {
    lrcEntries[k] = {
      ...(v.rawSynced ? { rawSynced: v.rawSynced } : {}),
      ...(v.plain ? { plain: v.plain } : {}),
      ...(v.src ? { src: v.src } : {}),
      ...(v.sig ? { sig: v.sig } : {}),
      ...(v.title ? { title: v.title } : {}),
      ...(v.artist ? { artist: v.artist } : {}),
      ...(v.youtubeVideoId ? { youtubeVideoId: v.youtubeVideoId } : {}),
      ...(v.driveAudioFileId ? { driveAudioFileId: v.driveAudioFileId } : {}),
      ...(v.titleNorm ? { titleNorm: v.titleNorm } : {}),
      ...(v.artistNorm ? { artistNorm: v.artistNorm } : {}),
      ts: v.ts || Date.now(),
    };
  }

  const offsets: Record<string, CloudOffsetEntry> = {};
  const now = Date.now();
  let tsUpdated = false;
  for (const [k, val] of Object.entries(memOffsets || {})) {
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    if (!memOffsetTs![k]) {
      memOffsetTs![k] = now;
      tsUpdated = true;
    }
    offsets[k] = { offsetSec: val, updatedAt: memOffsetTs![k] };
  }
  if (tsUpdated) {
    try {
      const rawTs = JSON.stringify(memOffsetTs);
      FastKV.set(OFFSET_TS_KEY, rawTs);
      await NativeStorage.setItem(OFFSET_TS_KEY, rawTs);
    } catch {}
  }

  return { lrcEntries, offsets };
}

export async function mergeLyricsCloudSnapshot(
  remoteLrcEntries?: Record<string, CloudLrcEntry>,
  remoteOffsets?: Record<string, CloudOffsetEntry>,
): Promise<{ lrcMergedCount: number; offsetMergedCount: number }> {
  let lrcMergedCount = 0;
  let offsetMergedCount = 0;

  if (remoteLrcEntries && typeof remoteLrcEntries === 'object') {
    const cache = await loadCache();
    let changed = false;
    for (const [k, rEntry] of Object.entries(remoteLrcEntries)) {
      if (!k || !rEntry || (!rEntry.rawSynced && !rEntry.plain)) continue;
      const local = cache[k];
      if (!local) {
        cache[k] = { ...rEntry, ts: rEntry.ts || Date.now() };
        changed = true;
        lrcMergedCount += 1;
      } else if ((rEntry.ts || 0) > (local.ts || 0)) {
        cache[k] = {
          rawSynced: rEntry.rawSynced || local.rawSynced,
          plain: rEntry.plain || local.plain,
          src: rEntry.src || local.src,
          sig: rEntry.sig || local.sig,
          title: rEntry.title || local.title,
          artist: rEntry.artist || local.artist,
          youtubeVideoId: rEntry.youtubeVideoId || local.youtubeVideoId,
          driveAudioFileId: rEntry.driveAudioFileId || local.driveAudioFileId,
          titleNorm: rEntry.titleNorm || local.titleNorm,
          artistNorm: rEntry.artistNorm || local.artistNorm,
          ts: rEntry.ts || Date.now(),
        };
        changed = true;
        lrcMergedCount += 1;
      }
    }
    if (changed) {
      try {
        const raw = JSON.stringify(cache);
        FastKV.set(CACHE_KEY, raw);
        await NativeStorage.setItem(CACHE_KEY, raw);
      } catch {}
    }
  }

  if (remoteOffsets && typeof remoteOffsets === 'object') {
    await ensureOffsetsLoaded();
    if (!memOffsets) memOffsets = {};
    if (!memOffsetTs) memOffsetTs = {};
    let changed = false;
    for (const [k, rOff] of Object.entries(remoteOffsets)) {
      if (!k || !rOff || typeof rOff.offsetSec !== 'number' || !Number.isFinite(rOff.offsetSec)) continue;
      const localTs = memOffsetTs[k] || 0;
      const remoteTs = rOff.updatedAt || 0;
      if (memOffsets[k] === undefined || remoteTs > localTs) {
        memOffsets[k] = Number(rOff.offsetSec.toFixed(3));
        memOffsetTs[k] = remoteTs || Date.now();
        changed = true;
        offsetMergedCount += 1;
      }
    }
    if (changed) {
      try {
        const raw = JSON.stringify(memOffsets);
        const rawTs = JSON.stringify(memOffsetTs);
        FastKV.set(OFFSET_CACHE_KEY, raw);
        FastKV.set(OFFSET_TS_KEY, rawTs);
        await NativeStorage.setItem(OFFSET_CACHE_KEY, raw);
        await NativeStorage.setItem(OFFSET_TS_KEY, rawTs);
      } catch {}
    }
  }

  return { lrcMergedCount, offsetMergedCount };
}

function parseTimeParts(minStr?: string, secStr?: string, fracStr?: string): number {
  const min = Number(minStr || 0);
  const sec = Number(secStr || 0);
  const f = fracStr || '0';
  const frac = f.length === 1 ? Number(f) / 10 : f.length === 2 ? Number(f) / 100 : Number(f) / 1000;
  return min * 60 + sec + frac;
}

/** Parses standard [mm:ss.xx] LRC AND Enhanced LRC <mm:ss.xx>word-by-word timestamps. */
export function parseLRC(raw: string): LyricLine[] {
  if (!raw || !raw.trim()) return [];
  const lines: LyricLine[] = [];
  const tagRe = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const wordTagRe = /<(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?>/g;

  for (const rawLine of raw.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(tagRe)];
    if (!matches.length) continue;
    const body = rawLine.replace(tagRe, '').trim();
    if (!body) continue;

    // Parse optional Enhanced LRC word timestamps (<mm:ss.xx>word)
    let words: LyricWord[] | undefined;
    const wMatches = [...body.matchAll(wordTagRe)];
    if (wMatches.length >= 2) {
      const parsedWords: LyricWord[] = [];
      for (let k = 0; k < wMatches.length; k++) {
        const wm = wMatches[k];
        const start = (wm.index ?? 0) + wm[0].length;
        const end = k + 1 < wMatches.length ? (wMatches[k + 1].index ?? body.length) : body.length;
        const wText = body.slice(start, end).trim();
        const wTime = parseTimeParts(wm[1], wm[2], wm[3]);
        if (wText && Number.isFinite(wTime) && wTime >= 0) {
          parsedWords.push({ timeSec: wTime, text: wText });
        }
      }
      if (parsedWords.length >= 2) words = parsedWords;
    }

    const text = body.replace(wordTagRe, '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    for (const m of matches) {
      const timeSec = parseTimeParts(m[1], m[2], m[3]);
      if (Number.isFinite(timeSec) && timeSec >= 0) {
        lines.push(words && matches.length === 1 ? { timeSec, text, words } : { timeSec, text });
      }
    }
  }
  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

/** Returns the index of the currently active synced lyric line for `currentTime`. */
export function findActiveLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (!lines.length) return -1;
  const nowMs = Math.max(0, currentTime * 1000);
  const hasOccurrences = lines.some((l) => Array.isArray(l.occurrences) && l.occurrences.length > 0);
  if (hasOccurrences) {
    const flattened: Array<{ lineIndex: number; startMs: number; endMs: number }> = [];
    for (let i = 0; i < lines.length; i++) {
      const occs = lines[i].occurrences;
      if (Array.isArray(occs) && occs.length > 0) {
        for (const occ of occs) {
          if (Number.isFinite(occ.startMs) && Number.isFinite(occ.endMs)) {
            flattened.push({ lineIndex: i, startMs: occ.startMs, endMs: Math.max(occ.startMs, occ.endMs) });
          }
        }
      } else {
        const startMs = Math.max(0, lines[i].timeSec * 1000);
        const nextSec = i + 1 < lines.length ? lines[i + 1].timeSec : lines[i].timeSec + 4;
        const endMs = Math.max(startMs, nextSec * 1000);
        flattened.push({ lineIndex: i, startMs, endMs });
      }
    }
    flattened.sort((a, b) => a.startMs - b.startMs);
    for (let k = 0; k < flattened.length; k++) {
      const item = flattened[k];
      if (nowMs >= item.startMs - 150 && nowMs <= item.endMs + 150) {
        return item.lineIndex;
      }
    }
    let best = -1;
    for (let k = 0; k < flattened.length; k++) {
      if (flattened[k].startMs <= nowMs) best = flattened[k].lineIndex;
      else break;
    }
    return best;
  }

  const t = currentTime;
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].timeSec <= t) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

function cleanHomoglyphs(s: string): string {
  return (s || '')
    .replace(/а/g, 'a').replace(/А/g, 'A')
    .replace(/е/g, 'e').replace(/Е/g, 'E')
    .replace(/о/g, 'o').replace(/О/g, 'O')
    .replace(/р/g, 'p').replace(/Р/g, 'P')
    .replace(/с/g, 'c').replace(/С/g, 'C')
    .replace(/х/g, 'x').replace(/Х/g, 'X')
    .replace(/і/g, 'i').replace(/І/g, 'I');
}

const LYRICS_CHROME_LINE_RE =
  /^(?:source\s*:\s*.{1,60}|المصدر\s*:\s*.{1,60}|نبذة باستخدام الذكاء الاصطناعي|عرض المزيد|عرض أقل|وضع\s*AI|بإمكانك طرح أي سؤال|AI\s*Overview|Show\s+more|Show\s+less|Translate\s+to\s+.+|ترجمة\s+إلى\s+.+|Listen|استماع|Lyrics\s+provided\s+by\s+.+|Embed|Copy|Share|Print)$/i;

/** Cleans pasted/grabbed lyrics by stripping attribution & Google UI chrome while keeping exact spelling and repeated lines intact. */
export function cleanLyricsText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleanedLines = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      return !LYRICS_CHROME_LINE_RE.test(trimmed);
    });
  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Turns "@AmrDiab" -> "Amr Diab" cleanly without mangling normal names like "McCartney". */
function expandHandle(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (s.startsWith('@') || /\s@/.test(s)) {
    return s
      .replace(/(^|\s)@+([^\s]+)/g, (_, pre, tok) => `${pre}${tok.replace(/([a-z])([A-Z])/g, '$1 $2')}`)
      .replace(/[._]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return s.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function stripNoise(raw: string): string {
  return cleanTrackTitle(expandHandle(raw))
    .replace(/\([^)]*(?:official|audio|video|lyric|lyrics|remix|hd|4k|hq|live|cover|clip|music|version|feat\.?|ft\.?|extended|translation|subtitled|offline|online|full\s*song|exclusive|كليب|كلمات|حصري)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(?:official|audio|video|lyric|lyrics|hd|4k|hq|clip|music|extended|offline|online|mp3|m4a|كليب|كلمات|حصري)[^\]]*\]/gi, '')
    .replace(/\b(?:offline|online|full\s+song|full\s+audio|official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|music\s+video|exclusive|mp3|m4a)\b/gi, ' ')
    .replace(/(?:^|\s)(?:حصرياً|حصريا|فيديو\s*كليب|بالكلمات|كلمات|كاملة|أغنية|اغنية)(?=\s|$)/g, ' ')
    .replace(/\s+\|\s+.*$/g, '')
    .replace(/\s+[•·]\s+.*$/g, '')
    .replace(/\s*[-–—]\s*$/, '')
    .replace(/^\s*[-–—]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripRemixSuffix(s: string): string {
  return cleanHomoglyphs(s)
    .replace(/\b(?:deep\s+house|afro\s+house|tech\s+house|tropical\s+house|house\s+remix|remix|bootleg|extended(?:\s+mix)?|radio\s+edit|club\s+mix|original\s+mix|slowed(?:\s*\+\s*reverb)?|reverb|sped\s+up|speed\s+up|nightcore|acoustic|live|instrumental|karaoke|lyrics?\s+video|official\s+(?:music\s+)?video|music\s+video|hd\s+version|with\s+arabic.*|english\s+translation|offline|online)\b/gi, ' ')
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normText(s: string): string {
  return cleanHomoglyphs(expandHandle(s || ''))
    .replace(/[İIı]/g, 'i')
    .replace(/[Şş]/g, 's')
    .replace(/[Ğğ]/g, 'g')
    .replace(/[Öö]/g, 'o')
    .replace(/[Üü]/g, 'u')
    .replace(/[Çç]/g, 'c')
    .toLowerCase()
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\b(el|al|the|feat|ft|official|lyrics|lyric|video|audio|music|version|hd|4k|hq|extended|with|and|arabic|english|translation|offline|online|mp3|m4a|اغنيه|اغنية|كلمات|حصريا|موسيقى|فيديو|كليب)\b/g, ' ')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/[^\u0600-\u06FFa-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeTrackKey(s: string): string {
  return normText(cleanFilenameForLookup(s || ''));
}

export interface FuzzyMatchMeta {
  title?: string;
  artist?: string;
  youtubeVideoId?: string;
  driveAudioFileId?: string;
  titleNorm?: string;
  artistNorm?: string;
  sig?: string;
  updatedAt?: number;
}

function fuzzyTokenMatch(a: string, b: string): boolean {
  if (tokensEqual(a, b)) return true;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  return false;
}

function calcTokenOverlap(aStr: string, bStr: string): number {
  const aToks = aStr.split(' ').filter((w) => w.length >= 2);
  const bToks = bStr.split(' ').filter((w) => w.length >= 2);
  if (!aToks.length || !bToks.length) return 0;
  let hits = 0;
  for (const at of aToks) {
    if (bToks.some((bt) => fuzzyTokenMatch(at, bt))) hits += 1;
  }
  const minLen = Math.min(aToks.length, bToks.length);
  return hits / Math.max(1, minLen);
}

export function findFuzzyLyricsInRecord<T>(
  track: Pick<Track, 'id' | 'youtubeVideoId' | 'driveAudioFileId' | 'externalURL' | 'title' | 'artist'>,
  records: Record<string, T> | undefined | null,
  getMeta: (key: string, val: T) => FuzzyMatchMeta | null | undefined,
  isValidValue?: (val: T) => boolean,
): { key: string; value: T; meta?: FuzzyMatchMeta } | null {
  if (!records || typeof records !== 'object') return null;

  const ytId =
    track.youtubeVideoId ||
    (track.externalURL && track.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
    '';
  const driveId = track.driveAudioFileId || '';
  const trackId = track.id || '';

  const qTitleRaw = normalizeTrackKey(track.title || '');
  const qArtistRaw = normText(cleanChannelArtist(track.artist || ''));
  const ext = extractArtistAndTitle(expandHandle(track.title || ''), cleanChannelArtist(track.artist || ''));
  const qTitleExt = normalizeTrackKey(ext.title || '');
  const qArtistExt = normText(cleanChannelArtist(ext.artist || ''));

  const qPairs: Array<{ tNorm: string; aNorm: string }> = [];
  if (qTitleRaw) qPairs.push({ tNorm: qTitleRaw, aNorm: qArtistRaw });
  if (qTitleExt && (qTitleExt !== qTitleRaw || qArtistExt !== qArtistRaw)) {
    qPairs.push({ tNorm: qTitleExt, aNorm: qArtistExt });
  }

  const parsedEntries: Array<{
    key: string;
    value: T;
    meta?: FuzzyMatchMeta;
    ytId: string;
    driveId: string;
    tNorm: string;
    aNorm: string;
  }> = [];

  for (const [key, value] of Object.entries(records)) {
    if (isValidValue && !isValidValue(value)) continue;
    const meta = getMeta(key, value) || undefined;
    let mYtId = meta?.youtubeVideoId || '';
    if (!mYtId && key.startsWith('yt:')) mYtId = key.slice(3);
    let mDriveId = meta?.driveAudioFileId || '';
    if (!mDriveId && key.startsWith('drv:')) mDriveId = key.slice(4);

    let tNorm = meta?.titleNorm || (meta?.title ? normalizeTrackKey(meta.title) : '');
    let aNorm = meta?.artistNorm || (meta?.artist ? normText(cleanChannelArtist(meta.artist)) : '');
    if ((!tNorm || !aNorm) && meta?.sig && meta.sig.includes('|')) {
      const [st, sa] = meta.sig.split('|');
      if (!tNorm && st) tNorm = normText(st);
      if (!aNorm && sa) aNorm = normText(sa);
    }
    if (key.startsWith('meta:')) {
      const rest = key.slice(5);
      const sep = rest.indexOf('|');
      if (sep !== -1) {
        if (!aNorm) aNorm = normText(rest.slice(0, sep));
        if (!tNorm) tNorm = normText(rest.slice(sep + 1));
      }
    } else if (key.startsWith('title:') && !tNorm) {
      tNorm = normText(key.slice(6));
    }

    parsedEntries.push({ key, value, meta, ytId: mYtId, driveId: mDriveId, tNorm, aNorm });
  }

  // Priority 1: Exact youtubeVideoId
  if (ytId) {
    const exactYt = parsedEntries.find((e) => e.ytId === ytId || e.key === `yt:${ytId}`);
    if (exactYt) return { key: exactYt.key, value: exactYt.value, meta: exactYt.meta };
  }

  // Priority 2: Exact driveAudioFileId
  if (driveId) {
    const exactDrive = parsedEntries.find((e) => e.driveId === driveId || e.key === `drv:${driveId}`);
    if (exactDrive) return { key: exactDrive.key, value: exactDrive.value, meta: exactDrive.meta };
  }

  // Priority 3: Exact trackId
  if (trackId) {
    const exactId = parsedEntries.find((e) => e.key === trackId);
    if (exactId) return { key: exactId.key, value: exactId.value, meta: exactId.meta };
  }

  // Priority 3: Exact normalized title::artist
  for (const qp of qPairs) {
    if (!qp.tNorm || !qp.aNorm) continue;
    const exactMetaKey = `meta:${qp.aNorm}|${qp.tNorm}`;
    const exactMeta = parsedEntries.find(
      (e) => e.key === exactMetaKey || (e.tNorm === qp.tNorm && e.aNorm === qp.aNorm),
    );
    if (exactMeta) return { key: exactMeta.key, value: exactMeta.value, meta: exactMeta.meta };
  }

  // Priority 4: Fuzzy Arabic/English token-overlap & prefix/substring match
  let best: { entry: (typeof parsedEntries)[number]; score: number } | null = null;
  for (const e of parsedEntries) {
    if (!e.tNorm || e.tNorm.length < 3) continue;
    for (const qp of qPairs) {
      if (!qp.tNorm || qp.tNorm.length < 3) continue;

      let artistOk = false;
      let artistScore = 0;
      if (qp.aNorm && e.aNorm) {
        if (qp.aNorm === e.aNorm) {
          artistOk = true;
          artistScore = 1;
        } else {
          const aOv = calcTokenOverlap(qp.aNorm, e.aNorm);
          if (aOv >= 0.5 || qp.aNorm.includes(e.aNorm) || e.aNorm.includes(qp.aNorm)) {
            artistOk = true;
            artistScore = Math.max(aOv, 0.7);
          } else if (calcTokenOverlap(qp.tNorm, e.aNorm) >= 0.5 || calcTokenOverlap(e.tNorm, qp.aNorm) >= 0.5) {
            artistOk = true;
            artistScore = 0.5;
          }
        }
      } else {
        const eToks = e.tNorm.split(' ').filter((w) => w.length >= 2);
        if (eToks.length >= 2 || e.tNorm.length >= 6) {
          artistOk = true;
          artistScore = 0.3;
        }
      }
      if (!artistOk) continue;

      const tOv = calcTokenOverlap(qp.tNorm, e.tNorm);
      const isPrefixOrSub =
        qp.tNorm.length >= 6 &&
        e.tNorm.length >= 6 &&
        (qp.tNorm.includes(e.tNorm) || e.tNorm.includes(qp.tNorm));
      if (tOv >= 0.6 || isPrefixOrSub) {
        const titleScore = isPrefixOrSub ? Math.max(tOv, 0.85) : tOv;
        const score = titleScore * 2 + artistScore + ((e.meta?.updatedAt || 0) / 1e15);
        if (!best || score > best.score) {
          best = { entry: e, score };
        }
      }
    }
  }

  return best ? { key: best.entry.key, value: best.entry.value, meta: best.entry.meta } : null;
}

/** Phonetic skeleton so Arabic transliterations ("Maktooba" / "Maktoba" / "Maktouba", "Leek" / "Lik", "Tamly" / "Tamally") match reliably. */
function skelToken(tok: string): string {
  return tok
    .replace(/ou|oo|ow/g, 'u')
    .replace(/ee|ei|ie|ey/g, 'i')
    .replace(/aa/g, 'a')
    .replace(/y$/g, 'i')
    .replace(/ph/g, 'f')
    .replace(/kh/g, 'k')
    .replace(/(.)\1+/g, '$1');
}

function consonantSkel(tok: string): string {
  if (!/^[a-z]+$/.test(tok)) return '';
  return tok
    .replace(/ph/g, 'f')
    .replace(/kh/g, 'k')
    .replace(/[aeiouy]+/g, '')
    .replace(/(.)\1+/g, '$1');
}

const VERIFIED_ALIAS_PAIRS: Array<[string, string]> = [
  ['bosny', 'بوسني'],
  ['sultan', 'سلطان'],
  ['omani', 'عماني'],
  ['aalouch', 'علوش'],
  ['alouch', 'علوش'],
  ['elissa', 'اليسا'],
  ['amr', 'عمرو'],
  ['diab', 'دياب'],
  ['sherine', 'شيرين'],
  ['tamer', 'تامر'],
  ['hosny', 'حسني'],
  ['nancy', 'نانسي'],
  ['ajram', 'عجرم'],
  ['kazem', 'كاظم'],
  ['majid', 'ماجد'],
  ['mohandes', 'مهندس'],
  ['nassif', 'ناصيف'],
  ['zeytoun', 'زيتون'],
  ['asala', 'اصالة'],
  ['wael', 'وائل'],
  ['kfoury', 'كفوري'],
  ['hussain', 'حسين'],
  ['jassmi', 'جسمي'],
  ['maktooba', 'مكتوبة'],
  ['leek', 'ليك'],
];

function tokensEqual(a: string, b: string): boolean {
  if (a === b) return true;
  if (
    VERIFIED_ALIAS_PAIRS.some(
      ([x, y]) => (a === x && b === y) || (a === y && b === x),
    )
  ) {
    return true;
  }
  if (a.length >= 3 && b.length >= 3 && skelToken(a) === skelToken(b)) return true;
  if (a.length >= 5 && b.length >= 5 && a[0] === b[0]) {
    const ca = consonantSkel(a);
    const cb = consonantSkel(b);
    if (ca.length >= 3 && ca === cb) return true;
  }
  return false;
}

const CHANNEL_LABEL_RE =
  /^(?:rotana|mazzika|free\s*music|star\s*casablanca|platinum\s*records|nogoum\s*fm|melody|alarab|arab|music|official|lyrics|vevo|youtube|records|sound|channel|tv|media|productions|studio|audio|video|mix|dj\s*mix|various\s*artists|pure\s*love|leyali\s*music|thirty[\s-]*first\s*music|local\s*file|imported|unknown\s*artist|direct\s*audio|downloaded|offline|ملف\s*محلي|غير\s*معروف|فنان\s*غير\s*معروف)$/i;

function cleanChannelArtist(raw: string): string {
  let a = cleanHomoglyphs(expandHandle(raw || ''))
    .replace(/\b(?:offline|online)\b/gi, ' ')
    .replace(/\s*[-–—]\s*topic$/i, '')
    .replace(/\s*vevo$/i, '')
    .replace(/\s*[-–—]\s*[\u0600-\u06FF\s]+$/g, (m) => {
      // e.g. "Mazzika - مزيكا" -> drop label side if Latin prefix is a label
      return /mazzika|rotana|melody|nogoum|music|records|tv/i.test(raw) ? '' : m;
    })
    .replace(/\s*(?:official(?:\s*channel|\s*music|\s*video)?|music\s*channel)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!a || CHANNEL_LABEL_RE.test(a) || /\b(?:vevo|records|mazzika|rotana|productions|official\s+channel)\b/i.test(a)) {
    return '';
  }
  return a;
}

/**
 * Splits bilingual titles such as "إليسا - ولا بعد سنين Elissa - Wala Baad Senin"
 * into separate clean Arabic and English (artist, title) pairs.
 */
function extractBilingualPairs(rawTitle: string, fallbackArtist: string): Array<{ title: string; artist: string }> {
  const cleaned = cleanHomoglyphs(stripNoise(cleanFilenameForLookup(expandHandle(rawTitle || ''))));
  const hasArabic = /[\u0600-\u06FF]/.test(cleaned);
  const hasLatin = /[a-zA-Z]/.test(cleaned);
  if (!hasArabic || !hasLatin) return [];

  const out: Array<{ title: string; artist: string }> = [];
  const cleanScript = (part: string) =>
    part
      .replace(/^[\s\-–—|/•·]+|[\s\-–—|/•·]+$/g, '')
      .replace(/\s*[-–—]\s*[-–—]\s*/g, ' - ')
      .replace(/\s+/g, ' ')
      .trim();

  const arabicSide = cleanScript(cleaned.replace(/[a-zA-Z0-9]+/g, ' '));
  const latinSide = cleanScript(cleaned.replace(/[\u0600-\u06FF]+/g, ' '));
  const cleanFallback = cleanChannelArtist(fallbackArtist);

  const parseSide = (side: string, isArabic: boolean) => {
    if (normText(side).length < 2) return;
    const parts = side.split(/\s+[-–—]\s+|\s*[-–—]\s+/).map((x) => x.trim()).filter((x) => normText(x).length >= 2);
    if (parts.length >= 2) {
      out.push({ artist: parts[0], title: parts.slice(1).join(' - ') });
      out.push({ artist: parts.slice(1).join(' - '), title: parts[0] });
    } else {
      // Only attach fallbackArtist if it shares script (or is empty)
      const fbMatchesScript =
        cleanFallback &&
        (isArabic ? /[\u0600-\u06FF]/.test(cleanFallback) : /[a-zA-Z]/.test(cleanFallback));
      out.push({ title: side, artist: fbMatchesScript ? cleanFallback : '' });
    }
  };

  // Prefer Latin pair first (LRCLIB has high coverage for transliterated Arabic), then Arabic pair
  parseSide(latinSide, false);
  parseSide(arabicSide, true);
  return out;
}

function splitSegments(s: string): string[] {
  const parts = s.split(/\s*[\/|]\s*|\s+[-–—]\s+/).map((x) => x.trim()).filter((x) => x.length >= 2);
  return parts.length ? [s, ...parts] : [s];
}

function titleSimilarity(candidateTitle: string, targetTitle: string): number {
  const tClean = normText(stripRemixSuffix(targetTitle) || targetTitle);
  if (!tClean) return 0;
  const tTokens = tClean.split(' ').filter((w) => w.length >= 2);
  if (!tTokens.length) return 0;
  const tCompact = tTokens.join('');
  const tSkelCompact = tTokens.map(skelToken).join('');

  let best = 0;
  for (const seg of splitSegments(candidateTitle)) {
    const cClean = normText(stripRemixSuffix(seg) || seg);
    if (!cClean) continue;
    const cTokens = cClean.split(' ').filter((w) => w.length >= 2);
    if (!cTokens.length) continue;
    const cCompact = cTokens.join('');
    const cSkelCompact = cTokens.map(skelToken).join('');

    if (cCompact === tCompact) return 1.0;
    if (tSkelCompact.length >= 4 && cSkelCompact === tSkelCompact) {
      best = Math.max(best, 0.96);
      continue;
    }

    if (tCompact.length >= 4 && cCompact.length >= 4) {
      const minLen = Math.min(tCompact.length, cCompact.length);
      const maxLen = Math.max(tCompact.length, cCompact.length);
      const ratio = minLen / maxLen;
      if (ratio >= 0.65 && (cCompact.includes(tCompact) || tCompact.includes(cCompact))) {
        best = Math.max(best, 0.78 + 0.18 * ratio);
      } else if (ratio >= 0.68 && (cSkelCompact.includes(tSkelCompact) || tSkelCompact.includes(cSkelCompact))) {
        best = Math.max(best, 0.75 + 0.15 * ratio);
      }
    }

    const matchedT = tTokens.filter((tw) => cTokens.some((cw) => tokensEqual(tw, cw))).length;
    const matchedC = cTokens.filter((cw) => tTokens.some((tw) => tokensEqual(tw, cw))).length;
    if (matchedT > 0 && matchedC > 0) {
      const recall = matchedT / tTokens.length;
      const precision = matchedC / cTokens.length;
      const f1 = (2 * precision * recall) / (precision + recall);
      if (tTokens.length === 1 && matchedT === 1 && cTokens.length <= 2) {
        best = Math.max(best, Math.max(f1, 0.8));
      } else if (tTokens.length === 2 && matchedT === 2 && precision >= 0.5) {
        best = Math.max(best, Math.max(f1, 0.85));
      } else if (recall >= 0.66 && precision >= 0.5) {
        best = Math.max(best, f1);
      }
    }
  }
  return best;
}

function titleMatches(candidateTitle: string, targetTitle: string, minSim = 0.72): boolean {
  return titleSimilarity(candidateTitle, targetTitle) >= minSim;
}

function artistSimilarity(candidateArtist: string, candidateTitle: string, targetArtist: string): number {
  const ta = normText(targetArtist);
  if (!ta) return 1.0;
  const ca = normText(candidateArtist);
  const hay = `${ca} ${normText(candidateTitle)}`.trim();
  const caTokens = ca.split(' ').filter((w) => w.length >= 2);
  const hayTokens = hay.split(' ').filter((w) => w.length >= 2);
  const caCompact = caTokens.join('');
  const hayCompact = hayTokens.join('');
  const taCompact = ta.replace(/\s+/g, '');

  if (caCompact && caCompact === taCompact) return 1.0;
  if (taCompact.length >= 3 && caCompact.includes(taCompact)) return 0.95;
  if (taCompact.length >= 4 && hayCompact.includes(taCompact)) return 0.85;

  const tokens = ta.split(' ').filter((w) => w.length >= 2);
  if (!tokens.length) return 1.0;
  const matched = tokens.filter(
    (tw) => hayTokens.some((hw) => tokensEqual(tw, hw)) || (tw.length >= 4 && hayCompact.includes(tw)),
  ).length;
  const ratio = matched / tokens.length;
  if (tokens.length === 1) return matched === 1 ? 0.9 : 0;
  return matched >= Math.min(2, tokens.length) ? 0.65 + 0.35 * ratio : 0;
}

function artistMatches(candidateArtist: string, candidateTitle: string, targetArtist: string): boolean {
  return artistSimilarity(candidateArtist, candidateTitle, targetArtist) >= 0.7;
}

const STRICT_DUR_TOLERANCE_SEC = 14;
const TITLE_ONLY_DUR_TOLERANCE_SEC = 6;

function scoreLRCLIBItem(
  item: any,
  targetDur: number | undefined,
  targetArtist: string,
  targetTitle: string,
): number {
  const ct = String(item?.trackName || '');
  const ca = String(item?.artistName || '');
  const tSim = titleSimilarity(ct, targetTitle);
  const aSim = targetArtist ? artistSimilarity(ca, ct, targetArtist) : 0.75;
  let score = (item?.syncedLyrics ? 45 : 0) + tSim * 45 + aSim * 35;
  if (targetDur && targetDur > 30 && targetDur < 900) {
    const cd = Number(item?.duration) || 0;
    if (cd > 0) score -= Math.abs(cd - targetDur) * 3;
  }
  return score;
}

function pickBestLRCLIBItem(
  items: any[],
  targetDur?: number,
  targetArtist = '',
  targetTitle = '',
  maxDurDiff = STRICT_DUR_TOLERANCE_SEC,
  ignoreDuration = false,
): any | null {
  if (!Array.isArray(items) || !items.length) return null;
  const hasTitle = normText(targetTitle).length >= 2;
  const hasArtist = normText(targetArtist).length >= 2;
  if (!hasTitle) return null;
  // Without artist AND without known duration, refuse guessing short titles to avoid wrong songs
  if (!hasArtist && (!targetDur || targetDur <= 30) && normText(targetTitle).length < 6) return null;

  const minTitleSim = hasArtist ? 0.72 : 0.85;

  const filtered = items.filter((x) => {
    const hasText =
      (typeof x?.syncedLyrics === 'string' && x.syncedLyrics.trim().length > 20) ||
      (typeof x?.plainLyrics === 'string' && x.plainLyrics.trim().length > 20);
    if (!hasText) return false;
    const ct = String(x?.trackName || '');
    const ca = String(x?.artistName || '');
    if (!titleMatches(ct, targetTitle, minTitleSim)) return false;
    if (hasArtist && !artistMatches(ca, ct, targetArtist)) return false;
    if (!ignoreDuration && targetDur && targetDur > 30 && targetDur < 900) {
      const cd = Number(x?.duration) || 0;
      if (cd > 0 && Math.abs(cd - targetDur) > maxDurDiff) return false;
    }
    return true;
  });
  if (!filtered.length) return null;
  filtered.sort(
    (a, b) =>
      scoreLRCLIBItem(b, targetDur, targetArtist, targetTitle) -
      scoreLRCLIBItem(a, targetDur, targetArtist, targetTitle),
  );
  return filtered[0];
}

async function fetchJSON(url: string, timeoutMs = 6500): Promise<any | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'iDMusic/2.5 (iOS)' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function queryLRCLIBGet(title: string, artist: string, duration?: number): Promise<any | null> {
  if (!title) return null;
  let qs = `track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist || '')}`;
  if (duration && duration > 45 && duration < 900) {
    qs += `&duration=${encodeURIComponent(String(Math.round(duration)))}`;
  }
  const d = await fetchJSON(`https://lrclib.net/api/get?${qs}`);
  if (d && (d.syncedLyrics || d.plainLyrics)) return d;
  return null;
}

function isJunkSavedLyrics(text?: string): boolean {
  if (!text) return true;
  const t = text.trim();
  if (!t) return true;
  if (/^Internet Archive\s*[•·\-]/i.test(t)) return true;
  if (/^Official 30s (?:Deezer|iTunes) Preview/i.test(t)) return true;
  if (t.length < 180 && /(?:internet archive|y\s*2\s*mate\.com|yt2mp3)/i.test(t)) return true;
  return false;
}

function cleanKugouLRC(raw: string): { rawSynced: string; plain: string } {
  const syncedLines: string[] = [];
  const plainLines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^\[(?:id|ar|ti|al|by|hash|sign|qq|total|offset|language|kana):/i.test(trimmed)) continue;
    const textOnly = trimmed.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, '').trim();
    if (!textOnly) continue;
    if (/^(?:written\s+by|composed\s+by|produced\s+by|lyricist|composer)\s*[:：]/i.test(textOnly)) continue;
    if (/^\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(trimmed)) {
      syncedLines.push(trimmed);
    }
    plainLines.push(textOnly);
  }
  return {
    rawSynced: syncedLines.join('\n').trim(),
    plain: plainLines.join('\n').trim(),
  };
}

async function fetchKugouSyncedLyrics(
  title: string,
  artist: string,
  duration?: number,
): Promise<{ rawSynced: string; plain: string } | null> {
  const hasTitle = normText(title).length >= 2;
  const hasArtist = normText(artist).length >= 2;
  if (!hasTitle || !hasArtist) return null;
  const query = `${title} ${artist}`.trim();

  const searchData = await fetchJSON(
    `https://songsearch.kugou.com/song_search_v2?keyword=${encodeURIComponent(query)}&page=1&pagesize=6&platform=WebFilter`,
    3500,
  );
  const songs: any[] = Array.isArray(searchData?.data?.lists) ? searchData.data.lists : [];
  if (!songs.length) return null;

  const matched = songs.filter((x) => {
    const sn = String(x?.SongName || '');
    const ar = String(x?.SingerName || '');
    if (!titleMatches(sn, title)) return false;
    if (!artistMatches(ar, sn, artist)) return false;
    if (duration && duration > 30 && duration < 900) {
      const sd = Number(x?.Duration) || 0;
      if (sd > 0 && Math.abs(sd - duration) > STRICT_DUR_TOLERANCE_SEC) return false;
    }
    return true;
  });
  if (!matched.length) return null;

  if (duration && duration > 30 && duration < 900) {
    matched.sort(
      (a, b) => Math.abs((Number(a?.Duration) || 0) - duration) - Math.abs((Number(b?.Duration) || 0) - duration),
    );
  }

  for (const song of matched.slice(0, 2)) {
    const hash = typeof song?.FileHash === 'string' ? song.FileHash.trim() : '';
    if (!hash) continue;
    const candData = await fetchJSON(
      `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(query)}&hash=${encodeURIComponent(hash)}`,
      3200,
    );
    const cands: any[] = Array.isArray(candData?.candidates) ? candData.candidates : [];
    const best = cands.find((c) => {
      if (!c?.id || !c?.accesskey) return false;
      const cSong = String(c?.song || '');
      if (cSong && !titleMatches(cSong, title)) return false;
      if (duration && duration > 30 && duration < 900) {
        const cdSec = (Number(c?.duration) || 0) / 1000;
        if (cdSec > 0 && Math.abs(cdSec - duration) > STRICT_DUR_TOLERANCE_SEC) return false;
      }
      return true;
    });
    if (!best) continue;
    const dl = await fetchJSON(
      `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(String(best.id))}&accesskey=${encodeURIComponent(String(best.accesskey))}&fmt=lrc&charset=utf8`,
      3500,
    );
    const content = typeof dl?.content === 'string' ? dl.content : '';
    if (!content) continue;
    const decoded = decodeBase64UTF8(content);
    const cleaned = cleanKugouLRC(decoded);
    if (cleaned.rawSynced.length > 30 || cleaned.plain.length > 30) {
      return cleaned;
    }
  }
  return null;
}

/**
 * Fetches time-synced LRC lyrics from multiple free, legal sources:
 * 1) LRCLIB (synced + plain)
 * 2) Kugou Synced LRC (English + Arabic songs)
 * 3) api.lyrics.ovh (plain fallback)
 * Bilingual + phonetic-skeleton matching keeps local/Arabic/YouTube songs working accurately
 * while rejecting unrelated songs.
 */
export interface LyricsCascadeOptions {
  customText?: string;
  forceRetry?: boolean;
  isRTL?: boolean;
  onProgress?: (statusText: string) => void;
  isCancelled?: () => boolean;
}

export interface LyricsCascadeResult extends LyricsResult {
  status: 'cached' | 'synced' | 'plain' | 'no_match' | 'retryable_error';
}

export async function findCachedLyricsForTrack(track: Track): Promise<LyricsResult | null> {
  if (!track) return null;
  const sig = `${normText(track.title || '')}|${normText(track.artist || '')}`;
  const cache = await loadCache();
  const savedOffset = await getSavedLyricOffset(track);
  const cacheKeys = getLyricsCacheKeys(track);
  for (const ck of cacheKeys) {
    const hit = cache[ck];
    if (
      hit &&
      (ck !== track.id || !hit.sig || hit.sig === sig || hit.src === 'custom' || hit.src === 'ai-transcribed') &&
      ((hit.rawSynced && hit.rawSynced.trim().length > 20) ||
        ((hit.src === 'shazam-lrclib' ||
          hit.src === 'shazam-plain' ||
          hit.src === 'ai-transcribed' ||
          hit.src === 'recognized-lrclib' ||
          hit.src === 'custom') &&
          hit.plain &&
          hit.plain.trim().length > 15))
    ) {
      return {
        synced: hit.rawSynced ? parseLRC(hit.rawSynced) : [],
        plain: hit.plain || '',
        offsetSec: savedOffset,
        source: hit.src || 'lrclib',
      };
    }
  }

  // Fuzzy cross-device / cross-player cache fallback (handles Arabic variants & truncated offline titles)
  const fuzzyHit = findFuzzyLyricsInRecord(
    track,
    cache,
    (_k, v) => ({
      title: v.title,
      artist: v.artist,
      youtubeVideoId: v.youtubeVideoId,
      driveAudioFileId: v.driveAudioFileId,
      titleNorm: v.titleNorm,
      artistNorm: v.artistNorm,
      sig: v.sig,
      updatedAt: v.ts,
    }),
    (v) =>
      Boolean(
        v &&
          ((v.rawSynced && v.rawSynced.trim().length > 20) ||
            ((v.src === 'shazam-lrclib' ||
              v.src === 'shazam-plain' ||
              v.src === 'ai-transcribed' ||
              v.src === 'recognized-lrclib' ||
              v.src === 'custom') &&
              v.plain &&
              v.plain.trim().length > 15)),
      ),
  );
  if (fuzzyHit?.value) {
    const hit = fuzzyHit.value;
    let resolvedOffset = savedOffset;
    if (!resolvedOffset) {
      resolvedOffset = await getSavedLyricOffset({
        id: fuzzyHit.key,
        youtubeVideoId: hit.youtubeVideoId,
        title: hit.title || '',
        artist: hit.artist || '',
      });
    }
    return {
      synced: hit.rawSynced ? parseLRC(hit.rawSynced) : [],
      plain: hit.plain || '',
      offsetSec: resolvedOffset,
      source: hit.src || 'lrclib',
    };
  }
  return null;
}

export async function fetchSyncedLyrics(
  track: Track,
  customText?: string,
  cascadeOpts?: {
    isRTL?: boolean;
    onProgress?: (statusText: string) => void;
    isCancelled?: () => boolean;
    onTransientError?: () => void;
  },
): Promise<LyricsResult> {
  if (customText && !isJunkSavedLyrics(customText)) {
    const cleanedCustom = cleanLyricsText(customText);
    const parsed = parseLRC(cleanedCustom);
    return { synced: parsed, plain: cleanedCustom, source: 'custom' };
  }

  const recoveredYt =
    !track.youtubeVideoId && track.id
      ? track.id.match(/^(?:offline|yt)[_-]([0-9A-Za-z_-]{11})(?:$|[._-])/)?.[1]
      : undefined;
  if (recoveredYt) {
    track = { ...track, youtubeVideoId: recoveredYt };
  }

  const cached = await findCachedLyricsForTrack(track);
  if (cached) {
    return cached;
  }

  const sig = `${normText(track.title || '')}|${normText(track.artist || '')}`;
  const savedOffset = await getSavedLyricOffset(track);
  const cacheKeys = getLyricsCacheKeys(track);

  if (cascadeOpts?.isCancelled?.()) return { synced: [], plain: '', source: 'none' };
  cascadeOpts?.onProgress?.(
    cascadeOpts.isRTL ? 'جاري البحث في LRCLIB...' : 'Searching LRCLIB...',
  );

  const dur = track.duration && track.duration > 30 ? track.duration : undefined;

  // Build clean (title, artist) candidate pairs to handle:
  // - Bilingual titles like "إليسا - ولا بعد سنين Elissa - Wala Baad Senin"
  // - Normal local/streamed tracks
  // - YouTube tracks where track.artist is a label/fan channel ("Rotana", "Mazzika", "Pure Love")
  // - Titles formatted as "Artist - Song" OR reversed "Song - Artist"
  // - Handles like "@AmrDiab - Tamally Maak | Official Music Video"
  const rawArtistClean = cleanChannelArtist(track.artist || '');
  const primaryExt = extractArtistAndTitle(expandHandle(track.title), rawArtistClean);
  const titleFromRaw = cleanHomoglyphs(stripNoise(cleanFilenameForLookup(primaryExt.title)));
  const artistFromRaw = cleanChannelArtist(primaryExt.artist);

  const pairs: Array<{ title: string; artist: string }> = [];
  const addPairEntry = (ct: string, ca: string) => {
    if (!ct) return;
    if (!pairs.some((p) => normText(p.title) === normText(ct) && normText(p.artist) === normText(ca))) {
      pairs.push({ title: ct, artist: ca });
    }
  };
  const pushPair = (t: string, a: string) => {
    const ct = cleanHomoglyphs(stripNoise(cleanFilenameForLookup(t))).trim();
    const ca = cleanChannelArtist(a);
    if (!ct) return;
    addPairEntry(ct, ca);
    const stripped = stripRemixSuffix(ct);
    if (stripped && stripped.length >= 2 && normText(stripped) !== normText(ct)) {
      addPairEntry(stripped, ca);
    }
    if (/[\u0600-\u06FF]/.test(ct + ca)) {
      const arT = ct.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/\s+/g, ' ').trim();
      const arA = ca.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/\s+/g, ' ').trim();
      if (arT !== ct || arA !== ca) addPairEntry(arT, arA);
    }
  };

  // First: split bilingual mixed-script titles into clean separate Arabic & English (artist, title) pairs!
  for (const bp of extractBilingualPairs(track.title, rawArtistClean)) {
    pushPair(bp.title, bp.artist);
  }

  // For YouTube or titles containing " - ", also parse Artist - Title directly from track.title!
  const titleSplit = extractArtistAndTitle(expandHandle(track.title), '');
  if (titleSplit.artist && titleSplit.title) {
    pushPair(titleSplit.title, titleSplit.artist);
    pushPair(titleSplit.artist, titleSplit.title); // Reversed "Song - Artist"
  }
  pushPair(titleFromRaw, artistFromRaw);
  // Also try canonical iTunes/Deezer metadata (with artist AND title-only to defeat fan YouTube channels!)
  const canonCandidates: Array<{ title: string; artist: string }> = [];
  const tryMeta = async (mt: string, ma: string): Promise<Array<{ title: string; artist: string }>> => {
    const added: Array<{ title: string; artist: string }> = [];
    const canon = await fetchCanonicalTrackMeta(mt, ma, dur);
    if (!canon) return added;
    const ct = cleanHomoglyphs(stripNoise(canon.title));
    const ca = cleanChannelArtist(canon.artist);
    if (ct && ca) {
      if (!canonCandidates.some((c) => normText(c.title) === normText(ct) && normText(c.artist) === normText(ca))) {
        const entry = { title: ct, artist: ca };
        canonCandidates.push(entry);
        added.push(entry);
      }
      pushPair(ct, ca);
    }
    return added;
  };

  const hasSynced = (x: any): boolean =>
    typeof x?.syncedLyrics === 'string' && x.syncedLyrics.trim().length > 20;

  let plainFallback: LyricsResult | null = null;
  const notePlain = (item: any, src: LyricsResult['source'] = 'lrclib') => {
    const p = typeof item?.plainLyrics === 'string' ? item.plainLyrics.trim() : '';
    if (!plainFallback && p.length > 20 && !isJunkSavedLyrics(p)) {
      plainFallback = { synced: [], plain: p, source: src };
    }
  };

  const matchesExact = (cand: any, expectTitle: string, expectArtist: string): boolean => {
    if (!cand || (!cand.syncedLyrics && !cand.plainLyrics)) return false;
    const ct = String(cand.trackName || '');
    const ca = String(cand.artistName || '');
    if (!titleMatches(ct, expectTitle, expectArtist ? 0.72 : 0.85)) return false;
    if (expectArtist && !artistMatches(ca, ct, expectArtist)) return false;
    if (dur && dur < 900) {
      const cd = Number(cand.duration) || 0;
      if (cd > 0 && Math.abs(cd - dur) > STRICT_DUR_TOLERANCE_SEC) return false;
    }
    return true;
  };

  const minTitleOnlyLen = dur ? 3 : 6;
  const tryLRCLIBPair = async (t: string, a: string, allowTitleOnly = false): Promise<any | null> => {
    if (!t) return null;
    if (a) {
      let direct = await queryLRCLIBGet(t, a, dur);
      if (!direct && dur) {
        direct = await queryLRCLIBGet(t, a, undefined);
      }
      if (direct && matchesExact(direct, t, a)) {
        if (hasSynced(direct)) return direct;
        notePlain(direct);
      }
      const list = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(`${t} ${a}`)}`);
      const hit1 =
        pickBestLRCLIBItem(list, dur, a, t, STRICT_DUR_TOLERANCE_SEC) ||
        pickBestLRCLIBItem(list, dur, a, t, STRICT_DUR_TOLERANCE_SEC, true);
      if (hit1) {
        if (hasSynced(hit1)) return hit1;
        notePlain(hit1);
      }
      const list2 = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(t)}`);
      const hit2 =
        pickBestLRCLIBItem(list2, dur, a, t, STRICT_DUR_TOLERANCE_SEC) ||
        pickBestLRCLIBItem(list2, dur, a, t, STRICT_DUR_TOLERANCE_SEC, true);
      if (hit2) {
        if (hasSynced(hit2)) return hit2;
        notePlain(hit2);
      }
    } else if (allowTitleOnly && normText(t).length >= minTitleOnlyLen) {
      const list = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(t)}`);
      const hit = pickBestLRCLIBItem(list, dur, '', t, TITLE_ONLY_DUR_TOLERANCE_SEC);
      if (hit) {
        if (hasSynced(hit)) return hit;
        notePlain(hit);
      }
    }
    return null;
  };

  // Pass 1: Direct LRCLIB lookups on all strong (title, artist) pairs (plus swapped fallback if needed)
  if (titleFromRaw && artistFromRaw) {
    pushPair(artistFromRaw, titleFromRaw);
  }
  let found: any | null = null;
  for (const p of pairs) {
    if (!p.artist) continue;
    found = await tryLRCLIBPair(p.title, p.artist);
    if (found) break;
  }

  // Pass 2: Mixed Arabic + English script split (with artist when known, plus Latin title-only ±25s for Arabic artists)
  if (!found) {
    const artistIsArabic = /[\u0600-\u06FF]/.test(artistFromRaw);
    for (const baseTitle of [titleFromRaw, titleSplit.title, titleSplit.artist].filter(Boolean)) {
      const latinOnly = baseTitle.replace(/[\u0600-\u06FF]+/g, ' ').replace(/\s+/g, ' ').trim();
      const arabicOnly = baseTitle.replace(/[a-zA-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (latinOnly.length >= 2 && normText(latinOnly) !== normText(baseTitle)) {
        if (artistFromRaw) {
          found = await tryLRCLIBPair(latinOnly, artistFromRaw, false);
          if (found) break;
        }
        if (!artistFromRaw || (artistIsArabic && dur)) {
          found = await tryLRCLIBPair(latinOnly, '', true);
          if (found) break;
        }
      }
      if (arabicOnly.length >= 3 && normText(arabicOnly) !== normText(baseTitle)) {
        found = await tryLRCLIBPair(arabicOnly, artistFromRaw, !artistFromRaw);
        if (found) break;
      }
    }
  }

  // Pass 3: Canonical iTunes / Deezer lookup (fixes noisy YouTube titles, fan channels, and local filenames!)
  if (!found) {
    await tryMeta(titleFromRaw || track.title, artistFromRaw);
    for (const cc of canonCandidates) {
      found = await tryLRCLIBPair(cc.title, cc.artist);
      if (found) break;
      const stripped = stripRemixSuffix(cc.title);
      if (stripped && normText(stripped) !== normText(cc.title)) {
        found = await tryLRCLIBPair(stripped, cc.artist);
        if (found) break;
      }
    }
    // Retry canonical lookup without artist if no synced hit yet (even if artist-scoped call returned a weak candidate)
    if (!found) {
      const noArtistQueries = [titleFromRaw, cleanFilenameForLookup(expandHandle(track.title))]
        .map((q) => (q || '').trim())
        .filter((q, idx, arr) => q.length >= 2 && arr.findIndex((x) => normText(x) === normText(q)) === idx);
      for (const nq of noArtistQueries) {
        if (!artistFromRaw && normText(nq) === normText(titleFromRaw || track.title)) continue;
        const added = await tryMeta(nq, '');
        for (const cc of added) {
          found = await tryLRCLIBPair(cc.title, cc.artist);
          if (found) break;
          const stripped = stripRemixSuffix(cc.title);
          if (stripped && normText(stripped) !== normText(cc.title)) {
            found = await tryLRCLIBPair(stripped, cc.artist);
            if (found) break;
          }
        }
        if (found) break;
      }
    }
  }

  // Pass 4: Safe title-only fallback for local downloaded tracks missing artist tags (strict title + ±25s duration)
  if (!found && pairs.length > 0) {
    for (const p of pairs.slice(0, 3)) {
      if (p.artist) continue;
      found = await tryLRCLIBPair(p.title, '', true);
      if (found) break;
    }
  }

  if (found && hasSynced(found)) {
    const rawSynced = typeof found.syncedLyrics === 'string' ? found.syncedLyrics.trim() : '';
    const plain = typeof found.plainLyrics === 'string' ? found.plainLyrics.trim() : '';
    await saveCacheEntry(cacheKeys, { rawSynced, plain, src: 'lrclib', sig });
    return {
      synced: parseLRC(rawSynced),
      plain,
      offsetSec: savedOffset,
      source: 'lrclib',
    };
  }

  // Helper: script consistency guard prevents Latin/Turkish tracks from getting Uyghur/CJK/Arabic mismatches
  const queryHasArabic = /[\u0600-\u06FF]/.test(`${track.title || ''} ${track.artist || ''}`);
  const passesScriptGuard = (text: string): boolean => {
    const sample = text.replace(/\s+/g, '');
    if (sample.length < 16) return false;
    const arChars = (sample.match(/[\u0600-\u06FF]/g) || []).length;
    const cjkChars = (sample.match(/[\u4E00-\u9FFF]/g) || []).length;
    if (cjkChars / sample.length > 0.25) return false;
    if (!queryHasArabic && arChars / sample.length > 0.35) return false;
    return true;
  };

  // Helper: Tier 1 parallel NetEase synced LRC (strict title + script check)
  const fetchNetEaseSynced = async (tTitle: string, tArtist: string): Promise<{ rawSynced: string; plain: string } | null> => {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2800);
      let sd: any = null;
      try {
        const q = `${tTitle} ${tArtist}`.trim();
        const sr = await fetch(`https://music.163.com/api/search/get?s=${encodeURIComponent(q)}&type=1&limit=5`, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: ctrl.signal,
        });
        sd = await sr.json().catch(() => null);
      } finally {
        clearTimeout(timer);
      }
      const songs: any[] = Array.isArray(sd?.result?.songs) ? sd.result.songs : [];
      const hasArtist = normText(tArtist).length >= 2;
      const bestSong = songs.find((s) => {
        const sTitle = String(s?.name || '');
        if (!titleMatches(sTitle, tTitle, 0.72)) return false;
        if (hasArtist) {
          const sArtists = Array.isArray(s?.artists)
            ? s.artists.map((a: any) => String(a?.name || '')).filter(Boolean).join(' ')
            : String(s?.ar?.[0]?.name || '');
          if (!artistMatches(sArtists, sTitle, tArtist)) return false;
        }
        return true;
      });
      if (!bestSong?.id) return null;
      const ctrl2 = new AbortController();
      const timer2 = setTimeout(() => ctrl2.abort(), 2500);
      let ld: any = null;
      try {
        const lr = await fetch(`https://music.163.com/api/song/lyric?id=${bestSong.id}&lv=1&tv=-1`, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: ctrl2.signal,
        });
        ld = await lr.json().catch(() => null);
      } finally {
        clearTimeout(timer2);
      }
      const rawLrc = typeof ld?.lrc?.lyric === 'string' ? ld.lrc.lyric.trim() : '';
      if (!rawLrc || !passesScriptGuard(rawLrc)) return null;
      const lines = parseLRC(rawLrc);
      if (lines.length < 4) return null;
      const plain = lines.map((l) => l.text).join('\n');
      return { rawSynced: rawLrc, plain };
    } catch {
      return null;
    }
  };

  // Helper: Tier 2 YouTube Captions / TimedText (real synced timestamps when lyrics are in subtitles)
  const fetchYouTubeCaptionsLyrics = async (vid: string): Promise<{ rawSynced: string; plain: string } | null> => {
    if (!vid || !/^[A-Za-z0-9_-]{11}$/.test(vid)) return null;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const pr = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14; en_US) gzip',
        },
        body: JSON.stringify({
          context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', hl: 'en', gl: 'US' } },
          videoId: vid,
        }),
        signal: ctrl.signal,
      });
      const pd = await pr.json().catch(() => null);
      clearTimeout(timer);
      const tracks: any[] = Array.isArray(pd?.captions?.playerCaptionsTracklistRenderer?.captionTracks)
        ? pd.captions.playerCaptionsTracklistRenderer.captionTracks
        : [];
      if (tracks.length === 0) return null;
      const picked =
        tracks.find((c) => queryHasArabic && String(c.languageCode || '').startsWith('ar')) ||
        tracks.find((c) => c.kind !== 'asr' && String(c.baseUrl || '').startsWith('https://')) ||
        tracks[0];
      if (!picked?.baseUrl) return null;
      const sep = String(picked.baseUrl).includes('?') ? '&' : '?';
      const ctrl2 = new AbortController();
      const timer2 = setTimeout(() => ctrl2.abort(), 3500);
      const cr = await fetch(`${picked.baseUrl}${sep}fmt=json3`, { signal: ctrl2.signal });
      const cd = await cr.json().catch(() => null);
      clearTimeout(timer2);
      const events: any[] = Array.isArray(cd?.events) ? cd.events : [];
      const lrcLines: string[] = [];
      const plainLines: string[] = [];
      for (const ev of events) {
        if (!Array.isArray(ev?.segs)) continue;
        const txt = ev.segs
          .map((s: any) => String(s?.utf8 || ''))
          .join('')
          .replace(/&amp;/g, '&')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/\s+/g, ' ')
          .trim();
        if (!txt || /^\[.*\]$/.test(txt)) continue;
        const ms = Number(ev.tStartMs || 0);
        const mm = String(Math.floor(ms / 60000)).padStart(2, '0');
        const ss = ((ms % 60000) / 1000).toFixed(2).padStart(5, '0');
        lrcLines.push(`[${mm}:${ss}] ${txt}`);
        plainLines.push(txt);
      }
      if (plainLines.length < 4) return null;
      const joinedPlain = plainLines.join('\n');
      if (!passesScriptGuard(joinedPlain) || isJunkSavedLyrics(joinedPlain)) return null;
      return { rawSynced: lrcLines.join('\n'), plain: joinedPlain };
    } catch {
      return null;
    }
  };

  if (cascadeOpts?.isCancelled?.()) return { synced: [], plain: '', source: 'none' };
  cascadeOpts?.onProgress?.(
    cascadeOpts.isRTL
      ? 'جاري البحث في Kugou وNetEase وYouTube Music...'
      : 'Searching Kugou, NetEase, YouTube Music...',
  );

  // Tier 1 Parallel Race: Kugou, YTM MPLYt_, NetEase (script-guarded), lyrics.ovh (tight 4s timeouts!)
  const kugouPairs: Array<{ title: string; artist: string }> = [];
  for (const cand of [...canonCandidates, ...pairs.filter((p) => Boolean(p.artist))]) {
    if (
      !kugouPairs.some(
        (x) => normText(x.title) === normText(cand.title) && normText(x.artist) === normText(cand.artist),
      )
    ) {
      kugouPairs.push(cand);
    }
  }
  const ytTitle = (titleFromRaw || cleanTrackTitle(track.title || '')).trim();
  const ytArtist = (artistFromRaw || (isPlaceholderFallbackArtistEarly(track.artist || '') ? '' : (track.artist || ''))).trim();
  const ytVid = track.youtubeVideoId || '';

  const FALLBACK_PLACEHOLDER_ARTIST_RE =
    /^(?:bad|unknown|various|various\s*artists|artist|none|null|n\/a|na|test|sample|demo|track|song|audio|music|mp3|m4a|wav|untitled|no\s*artist|default|user|admin|me|imported|local|downloaded|offline|online|saved\s*video|غير\s*معروف|مجهول|فنان|متنوع)$/i;
  const isPlaceholderFallbackArtist = (rawArtist: string): boolean => {
    const clean = normText(cleanChannelArtist(rawArtist || '') || rawArtist || '');
    return !clean || clean.length < 2 || FALLBACK_PLACEHOLDER_ARTIST_RE.test(clean);
  };

  const racePromises: Array<Promise<{ synced?: LyricLine[]; rawSynced?: string; plain: string; source: LyricsResult['source'] } | null>> = [];

  // Kugou top 2 candidate pairs (canonical + cleaned/swapped)
  if (kugouPairs.length > 0) {
    const topKugou = kugouPairs.slice(0, 2);
    racePromises.push(
      (async () => {
        for (const kp of topKugou) {
          if (cascadeOpts?.isCancelled?.()) return null;
          try {
            const kg = await fetchKugouSyncedLyrics(kp.title, kp.artist, dur);
            if (kg && kg.rawSynced.trim().length > 20 && passesScriptGuard(kg.plain || kg.rawSynced)) {
              return { synced: parseLRC(kg.rawSynced), rawSynced: kg.rawSynced, plain: kg.plain, source: 'kugou' as const };
            }
            if (kg && kg.plain.trim().length > 20 && !isJunkSavedLyrics(kg.plain) && passesScriptGuard(kg.plain)) {
              return { plain: kg.plain.trim(), source: 'kugou' as const };
            }
          } catch {
            cascadeOpts?.onTransientError?.();
          }
        }
        return null;
      })(),
    );
  }

  // YouTube Music native InnerTube lyrics (MPLYt_...)
  if (ytTitle.length >= 2) {
    racePromises.push(
      fetchYouTubeMusicLyrics(ytTitle, ytArtist, ytVid)
        .then((ytmText) => {
          if (ytmText && ytmText.length > 40 && !isJunkSavedLyrics(ytmText) && passesScriptGuard(ytmText)) {
            return { plain: ytmText, source: 'kugou' as const };
          }
          return null;
        })
        .catch(() => {
          cascadeOpts?.onTransientError?.();
          return null;
        }),
    );
  }

  // NetEase Cloud Music synced LRC (strict title + script guard)
  if (ytTitle.length >= 3) {
    racePromises.push(
      fetchNetEaseSynced(ytTitle, ytArtist)
        .then((ne) => (ne ? { synced: parseLRC(ne.rawSynced), rawSynced: ne.rawSynced, plain: ne.plain, source: 'kugou' as const } : null))
        .catch(() => {
          cascadeOpts?.onTransientError?.();
          return null;
        }),
    );
  }

  // lyrics.ovh (requires non-placeholder artist; tries primary + canonical/cleaned fallback)
  if (!isPlaceholderFallbackArtist(track.artist || '') && !isPlaceholderFallbackArtist(artistFromRaw)) {
    const expectedTitle = titleFromRaw || cleanTrackTitle(track.title);
    const ovhCandidates = kugouPairs
      .filter(
        (c) =>
          Boolean(c.artist && c.title) &&
          !isPlaceholderFallbackArtist(c.artist) &&
          titleMatches(c.title, expectedTitle, 0.78) &&
          (!artistFromRaw || artistMatches(c.artist, c.title, artistFromRaw)),
      )
      .slice(0, 2);
    if (ovhCandidates.length > 0) {
      racePromises.push(
        (async () => {
          for (const op of ovhCandidates) {
            if (cascadeOpts?.isCancelled?.()) return null;
            try {
              const ovh = await fetchJSON(
                `https://api.lyrics.ovh/v1/${encodeURIComponent(op.artist)}/${encodeURIComponent(op.title)}`,
                4000,
              );
              const ovhText = typeof ovh?.lyrics === 'string' ? ovh.lyrics.trim() : '';
              const ovhLines = ovhText.split(/\r?\n/).filter((l: string) => l.trim().length > 0);
              if (
                ovhText.length > 50 &&
                ovhLines.length >= 4 &&
                !/lyrics?\s+not\s+found/i.test(ovhText) &&
                !isJunkSavedLyrics(ovhText) &&
                passesScriptGuard(ovhText)
              ) {
                return { plain: cleanLyricsText(ovhText), source: 'lyricsovh' as const };
              }
            } catch {
              cascadeOpts?.onTransientError?.();
            }
          }
          return null;
        })(),
      );
    }
  }

  const settled = await Promise.allSettled(racePromises);
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value?.synced && s.value.synced.length >= 4) {
      await saveCacheEntry(cacheKeys, { rawSynced: s.value.rawSynced || '', plain: s.value.plain, src: s.value.source, sig });
      return { synced: s.value.synced, plain: s.value.plain, offsetSec: savedOffset, source: s.value.source };
    }
  }
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value?.plain && !plainFallback) {
      plainFallback = { synced: [], plain: s.value.plain, source: s.value.source };
    }
  }

  // Tier 2 Fallback: YouTube Captions / TimedText (if known videoId has subtitles!)
  if (ytVid && !cascadeOpts?.isCancelled?.()) {
    const cap = await fetchYouTubeCaptionsLyrics(ytVid);
    if (cap) {
      await saveCacheEntry(cacheKeys, { rawSynced: cap.rawSynced, plain: cap.plain, src: 'kugou', sig });
      return { synced: parseLRC(cap.rawSynced), plain: cap.plain, offsetSec: savedOffset, source: 'kugou' };
    }
  }

  if (plainFallback) {
    await saveCacheEntry(cacheKeys, { rawSynced: '', plain: plainFallback.plain, src: plainFallback.source, sig });
    return plainFallback;
  }

  return { synced: [], plain: '', source: 'none' };
}

const CASCADE_MISS_COOLDOWN_MS = 12 * 60 * 60 * 1000;

/**
 * Persistent non-blocking multi-source background lyrics cascade:
 * 1) Custom / cached lyrics
 * 2) Synced LRC across LRCLIB, Kugou, NetEase, YouTube Captions with cleaned/swapped/Arabic variants
 * 3) Plain lyrics across LRCLIB, Kugou, YTM, lyrics.ovh
 * 4) Bounded 1-time retry on transient error + 12h soft cooldown on clean no-match
 */
export async function autoFetchLyricsCascade(
  track: Track,
  opts?: LyricsCascadeOptions,
): Promise<LyricsCascadeResult> {
  if (opts?.customText && !isJunkSavedLyrics(opts.customText)) {
    const cleanedCustom = cleanLyricsText(opts.customText);
    return {
      synced: parseLRC(cleanedCustom),
      plain: cleanedCustom,
      source: 'custom',
      status: 'cached',
    };
  }

  const cachedHit = await findCachedLyricsForTrack(track);
  if (cachedHit) {
    clearTrackNotFound(track.id);
    return {
      ...cachedHit,
      status: cachedHit.synced.length > 0 ? 'synced' : 'plain',
    };
  }

  const sig = `${normText(track.title || '')}|${normText(track.artist || '')}`;

  if (!opts?.forceRetry && isTrackMarkedNotFound(track)) {
    return { synced: [], plain: '', source: 'none', status: 'no_match' };
  }

  const flightKey = `${track.id}|${sig}`;
  const existing = !opts?.forceRetry ? inFlightCascadeMap.get(flightKey) : undefined;
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<LyricsCascadeResult> => {
    let sawTransientError = false;
    const runOnce = () =>
      fetchSyncedLyrics(track, undefined, {
        isRTL: opts?.isRTL,
        onProgress: opts?.onProgress,
        isCancelled: opts?.isCancelled,
        onTransientError: () => {
          sawTransientError = true;
        },
      });

    let res = await runOnce();
    if (opts?.isCancelled?.()) {
      return { synced: [], plain: '', source: 'none', status: 'no_match' };
    }

    if (res.source === 'none' && sawTransientError) {
      opts?.onProgress?.(
        opts?.isRTL ? 'إعادة محاولة البحث عن الكلمات...' : 'Retrying lyrics search...',
      );
      await new Promise((r) => setTimeout(r, 1800));
      if (opts?.isCancelled?.()) {
        return { synced: [], plain: '', source: 'none', status: 'no_match' };
      }
      sawTransientError = false;
      res = await runOnce();
    }

    if (res.synced.length > 0) {
      clearTrackNotFound(track.id);
      return { ...res, status: 'synced' };
    }
    if (res.plain && res.plain.trim().length > 0) {
      clearTrackNotFound(track.id);
      return { ...res, status: 'plain' };
    }

    if (sawTransientError) {
      return { ...res, status: 'retryable_error' };
    }

    markTrackNotFound(track);
    return { ...res, status: 'no_match' };
  })();

  inFlightCascadeMap.set(flightKey, run);
  try {
    return await run;
  } finally {
    if (inFlightCascadeMap.get(flightKey) === run) {
      inFlightCascadeMap.delete(flightKey);
    }
  }
}

const NOT_FOUND_MAP_KEY = 'idmusic_lrc_not_found_v1';
type NotFoundEntry = string | { sig: string; ts: number };
let memNotFoundMap: Record<string, NotFoundEntry> | null = null;
const inFlightCascadeMap = new Map<string, Promise<LyricsCascadeResult>>();

function loadNotFoundMap(): Record<string, NotFoundEntry> {
  if (memNotFoundMap) return memNotFoundMap;
  try {
    const raw = FastKV.getString(NOT_FOUND_MAP_KEY);
    memNotFoundMap = raw ? JSON.parse(raw) : {};
  } catch {
    memNotFoundMap = {};
  }
  return memNotFoundMap || {};
}

function saveNotFoundMap(map: Record<string, NotFoundEntry>): void {
  memNotFoundMap = map;
  try {
    const entries = Object.entries(map);
    const trimmed = entries.length > 800 ? Object.fromEntries(entries.slice(-800)) : map;
    memNotFoundMap = trimmed;
    FastKV.set(NOT_FOUND_MAP_KEY, JSON.stringify(trimmed));
  } catch {}
}

export function isTrackMarkedNotFound(track: Pick<Track, 'id' | 'title' | 'artist'>): boolean {
  if (!track?.id) return false;
  const sig = `${normText(track.title || '')}|${normText(track.artist || '')}`;
  if (sig === '|') return false;
  const map = loadNotFoundMap();
  const entry = map[track.id];
  if (!entry) return false;
  if (typeof entry === 'string') {
    return entry === sig;
  }
  if (entry.sig !== sig) return false;
  if (typeof entry.ts === 'number' && Date.now() - entry.ts > CASCADE_MISS_COOLDOWN_MS) {
    return false;
  }
  return true;
}

export function markTrackNotFound(track: Pick<Track, 'id' | 'title' | 'artist'>): void {
  if (!track?.id) return;
  const sig = `${normText(track.title || '')}|${normText(track.artist || '')}`;
  if (sig === '|') return;
  const map = loadNotFoundMap();
  const existing = map[track.id];
  if (
    existing &&
    typeof existing === 'object' &&
    existing.sig === sig &&
    Date.now() - existing.ts <= CASCADE_MISS_COOLDOWN_MS
  ) {
    return;
  }
  saveNotFoundMap({ ...map, [track.id]: { sig, ts: Date.now() } });
}

export function clearTrackNotFound(trackId: string): void {
  if (!trackId) return;
  const map = loadNotFoundMap();
  if (!(trackId in map)) return;
  const next = { ...map };
  delete next[trackId];
  saveNotFoundMap(next);
}

export interface BackgroundIndexerOptions {
  customLyrics?: Record<string, string>;
  isOffline?: () => boolean;
  onTrackLyricsFound?: (trackId: string, result: LyricsCascadeResult) => void;
}

let bgIndexerRunId = 0;

/**
 * Sequentially pre-indexes lyrics for all downloaded (offline) tracks using FREE providers only.
 * Never calls Gemini. Pauses cleanly when offline and skips tracks that already have saved lyrics
 * or are marked `not_found` for their current `(title, artist)` signature.
 */
export function startBackgroundLyricsIndexer(
  tracks: Track[],
  opts: BackgroundIndexerOptions = {},
): () => void {
  const runId = ++bgIndexerRunId;
  let cancelled = false;
  const timer = setTimeout(async () => {
    if (cancelled || bgIndexerRunId !== runId) return;
    const cache = await loadCache();
    for (const t of tracks) {
      if (cancelled || bgIndexerRunId !== runId) break;
      if (opts.isOffline?.()) break;
      if (!t.localPath && !t.localFileName) continue;

      const existingCustom = opts.customLyrics?.[t.id];
      if (existingCustom && !isJunkSavedLyrics(existingCustom)) continue;

      const sig = `${normText(t.title || '')}|${normText(t.artist || '')}`;
      const cacheKeys = getLyricsCacheKeys(t);
      const alreadyCached = cacheKeys.some((ck) => {
        const hit = cache[ck];
        return Boolean(
          hit &&
            (ck !== t.id || hit.sig === sig) &&
            ((hit.rawSynced && hit.rawSynced.trim().length > 20) ||
              (hit.plain && hit.plain.trim().length > 15)),
        );
      });
      if (alreadyCached) continue;
      if (isTrackMarkedNotFound(t)) continue;

      try {
        const res = await autoFetchLyricsCascade(t, {
          isCancelled: () => cancelled || bgIndexerRunId !== runId || Boolean(opts.isOffline?.()),
        });
        if (!cancelled && bgIndexerRunId === runId && (res.synced.length > 0 || res.plain.trim().length > 0)) {
          opts.onTrackLyricsFound?.(t.id, res);
        }
      } catch {}

      if (cancelled || bgIndexerRunId !== runId) break;
      await new Promise((r) => setTimeout(r, 650));
    }
  }, 2600);

  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}

export async function enqueueSingleDownloadedLyricsIndex(
  track: Track,
  opts: BackgroundIndexerOptions = {},
): Promise<void> {
  if (!track || (!track.localPath && !track.localFileName)) return;
  if (opts.isOffline?.()) return;
  const existingCustom = opts.customLyrics?.[track.id];
  if (existingCustom && !isJunkSavedLyrics(existingCustom)) return;
  if (isTrackMarkedNotFound(track)) return;
  try {
    const res = await autoFetchLyricsCascade(track, {
      isCancelled: () => Boolean(opts.isOffline?.()),
    });
    if (res.synced.length > 0 || res.plain.trim().length > 0) {
      opts.onTrackLyricsFound?.(track.id, res);
    }
  } catch {}
}

function isPlaceholderFallbackArtistEarly(rawArtist: string): boolean {
  const clean = normText(cleanChannelArtist(rawArtist || '') || rawArtist || '');
  return !clean || clean.length < 2 || /^(?:unknown|various|artist|imported|local|downloaded|offline|online|غير\s*معروف|مجهول)$/i.test(clean);
}

function collectYTMusicListItems(obj: any, out: any[] = []): any[] {
  if (!obj) return out;
  if (Array.isArray(obj)) {
    for (const it of obj) collectYTMusicListItems(it, out);
    return out;
  }
  if (typeof obj !== 'object') return out;
  if (obj.musicResponsiveListItemRenderer) {
    out.push(obj.musicResponsiveListItemRenderer);
    return out;
  }
  for (const k of Object.keys(obj)) {
    collectYTMusicListItems(obj[k], out);
  }
  return out;
}

function extractRendererColText(col: any): string {
  const runs = col?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;
  if (!Array.isArray(runs)) return '';
  return runs.map((r: any) => String(r?.text || '')).join('').trim();
}

function findVerifiedYTMusicVideoId(obj: any, targetTitle: string, targetArtist: string): string {
  const items = collectYTMusicListItems(obj);
  const hasArtist = normText(targetArtist).length >= 2;
  for (const item of items) {
    const vid =
      item?.playlistItemData?.videoId ||
      item?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
    if (typeof vid !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(vid)) continue;
    const cols = Array.isArray(item?.flexColumns) ? item.flexColumns : [];
    const candTitle = extractRendererColText(cols[0]);
    const candArtist = extractRendererColText(cols[1]);
    if (!candTitle || !titleMatches(candTitle, targetTitle, 0.72)) continue;
    if (hasArtist && !artistMatches(candArtist, candTitle, targetArtist)) continue;
    return vid;
  }
  return '';
}

function findLyricsBrowseId(obj: any): string {
  if (!obj) return '';
  if (Array.isArray(obj)) {
    for (const it of obj) {
      const hit = findLyricsBrowseId(it);
      if (hit) return hit;
    }
    return '';
  }
  if (typeof obj !== 'object') return '';
  const bid = obj?.browseEndpoint?.browseId || obj?.browseId;
  if (typeof bid === 'string' && bid.startsWith('MPLYt_')) return bid;
  for (const k of Object.keys(obj)) {
    const hit = findLyricsBrowseId(obj[k]);
    if (hit) return hit;
  }
  return '';
}

function extractDescriptionLyrics(obj: any): string {
  if (!obj) return '';
  if (Array.isArray(obj)) {
    for (const it of obj) {
      const hit = extractDescriptionLyrics(it);
      if (hit) return hit;
    }
    return '';
  }
  if (typeof obj !== 'object') return '';
  const descRuns = obj?.musicDescriptionShelfRenderer?.description?.runs;
  if (Array.isArray(descRuns)) {
    const txt = descRuns.map((r: any) => String(r?.text || '')).join('').trim();
    if (txt.length > 30) return txt;
  }
  for (const k of Object.keys(obj)) {
    const hit = extractDescriptionLyrics(obj[k]);
    if (hit) return hit;
  }
  return '';
}

async function fetchYouTubeMusicLyrics(title: string, artist: string, knownVideoId = ''): Promise<string> {
  const ctx = {
    context: {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: '1.20250101.01.00',
        hl: 'en',
        gl: 'EG',
      },
    },
  };
  const hdrs = {
    'Content-Type': 'application/json',
    Origin: 'https://music.youtube.com',
    Referer: 'https://music.youtube.com/',
    'X-YouTube-Client-Name': '67',
    'X-YouTube-Client-Version': '1.20250101.01.00',
  };

  let videoId = knownVideoId && /^[A-Za-z0-9_-]{11}$/.test(knownVideoId) ? knownVideoId : '';
  if (!videoId) {
    const cleanQTitle = title
      .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
      .replace(/\b(?:feat|ft)\.?\s+[^-|]+/gi, ' ')
      .replace(/\s+\d{4,}$/, '')
      .replace(/\s+/g, ' ')
      .trim() || title;
    const query = artist ? `${cleanQTitle} ${artist}` : cleanQTitle;
    const sRes = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({
        ...ctx,
        query,
        params: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D',
      }),
    });
    if (!sRes.ok) return '';
    const sData = await sRes.json();
    videoId = findVerifiedYTMusicVideoId(sData, title, artist);
  }
  if (!videoId) return '';

  const nRes = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({ ...ctx, videoId }),
  });
  if (!nRes.ok) return '';
  const nData = await nRes.json();
  const browseId = findLyricsBrowseId(nData);
  if (!browseId) return '';

  const bRes = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({ ...ctx, browseId }),
  });
  if (!bRes.ok) return '';
  const bData = await bRes.json();
  return extractDescriptionLyrics(bData);
}

export interface LRCLIBSearchCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration: number;
  syncedLyrics: string;
  plainLyrics: string;
  isSynced: boolean;
}

/** Manual LRCLIB search for the lyrics Edit modal (user-triggered, no strict auto-filtering). */
export async function searchLRCLIBManual(titleQuery: string, artistQuery = ''): Promise<LRCLIBSearchCandidate[]> {
  const t = titleQuery.trim();
  const a = artistQuery.trim();
  if (!t && !a) return [];
  const params: string[] = [];
  if (t && a) {
    params.push(`track_name=${encodeURIComponent(t)}`, `artist_name=${encodeURIComponent(a)}`);
  } else {
    params.push(`q=${encodeURIComponent(`${t} ${a}`.trim())}`);
  }
  let list = await fetchJSON(`https://lrclib.net/api/search?${params.join('&')}`, 7000);
  if ((!Array.isArray(list) || !list.length) && t && a) {
    list = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(`${t} ${a}`)}`, 7000);
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter(
      (x) =>
        (typeof x?.syncedLyrics === 'string' && x.syncedLyrics.trim().length > 20) ||
        (typeof x?.plainLyrics === 'string' && x.plainLyrics.trim().length > 20),
    )
    .slice(0, 15)
    .map((x, idx) => {
      const syncedLyrics = typeof x?.syncedLyrics === 'string' ? x.syncedLyrics.trim() : '';
      const plainLyrics = typeof x?.plainLyrics === 'string' ? x.plainLyrics.trim() : '';
      return {
        id: Number(x?.id) || idx + 1,
        trackName: String(x?.trackName || ''),
        artistName: String(x?.artistName || ''),
        albumName: typeof x?.albumName === 'string' ? x.albumName : undefined,
        duration: Number(x?.duration) || 0,
        syncedLyrics,
        plainLyrics,
        isSynced: syncedLyrics.length > 20,
      };
    });
}

export interface ListenLyricsResponse {
  ok: boolean;
  noLyrics?: boolean;
  lowConfidence?: boolean;
  result?: LyricsResult;
  identified?: { title: string; artist: string; coverUrl?: string | null } | null;
  error?: string;
  detail?: string;
}

const VERCEL_SAFE_UPLOAD_BYTES = 3_800_000;
const CLIP_SLICE_BYTES = 900_000; // ~900 KB (~22-38s of MP3 audio, well under 3.8 MB limit)

function findMp3FrameSyncOffset(bytes: Uint8Array, maxScan = 65536): number {
  const limit = Math.min(bytes.length - 4, maxScan);
  const bitratesV1L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const sampleRatesV1 = [44100, 48000, 32000, 0];

  for (let i = 0; i < limit; i += 1) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1];
    if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) continue;
    const versionBits = (b1 >> 3) & 0x03; // 01 reserved
    const layerBits = (b1 >> 1) & 0x03; // 00 reserved
    if (versionBits === 0x01 || layerBits === 0x00) continue;

    const b2 = bytes[i + 2];
    const brIdx = (b2 >> 4) & 0x0f;
    const srIdx = (b2 >> 2) & 0x03;
    if (brIdx === 0 || brIdx === 0x0f || srIdx === 0x03) continue;

    // Verify next frame sync if MPEG-1 Layer III (most common)
    if (versionBits === 0x03 && layerBits === 0x01) {
      const br = bitratesV1L3[brIdx] * 1000;
      const sr = sampleRatesV1[srIdx];
      const pad = (b2 >> 1) & 0x01;
      const frameLen = Math.floor((144 * br) / sr) + pad;
      if (frameLen >= 24 && i + frameLen + 1 < bytes.length) {
        if (bytes[i + frameLen] === 0xff && (bytes[i + frameLen + 1] & 0xe0) === 0xe0) {
          return i;
        }
        continue;
      }
    }
    return i;
  }
  return 0;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += chars[(n >> 18) & 63];
    out += chars[(n >> 12) & 63];
    out += i + 1 < len ? chars[(n >> 6) & 63] : '=';
    out += i + 2 < len ? chars[n & 63] : '=';
  }
  return out;
}

function blobSliceToBytes(blob: Blob, start: number, end: number): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    try {
      const sliced = blob.slice(start, end);
      const reader = new FileReader();
      reader.onloadend = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(new Uint8Array(reader.result));
        } else {
          resolve(null);
        }
      };
      reader.onerror = () => resolve(null);
      reader.readAsArrayBuffer(sliced);
    } catch {
      resolve(null);
    }
  });
}

function getId3v2HeaderSize(head: Uint8Array): number {
  if (head.length < 10) return 0;
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
    const sz =
      ((head[6] & 0x7f) << 21) |
      ((head[7] & 0x7f) << 14) |
      ((head[8] & 0x7f) << 7) |
      (head[9] & 0x7f);
    return 10 + sz;
  }
  return 0;
}

/**
 * Recognizes a local or online track and fetches synced lyrics:
 * 1. Local files: tries on-device ShazamKit (`IDShazamModule.recognizeFile`) at ~35% into the track first.
 * 2. If ShazamKit fails (e.g. free-sideload entitlement) or finds no match:
 *    - Uses native `IDAudioToolsModule.trimAudioClip` to export a clean decodable `.m4a` clip (25s / 15s, <1.5MB)
 *      for ANY large M4A/MP3/WAV/FLAC file and uploads it to media-api POST /lyrics/listen (cleaning up temp files).
 *    - Falls back to frame-aligned MP3 byte-slice or direct upload if native trimmer is unavailable.
 */
// Serialized Shazam mutex: IDShazamModule.m holds a single self.activeHelper,
// so concurrent recognizeFile() calls would overwrite and drop the first callback.
let shazamChain: Promise<any> = Promise.resolve();
function recognizeFileSerialized(rawPath: string, offsetSec: number, durationSec: number, timeoutMs = 12000): Promise<any> {
  const run = async () => {
    if (!NativeShazam?.recognizeFile) return null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        NativeShazam.recognizeFile(rawPath, offsetSec, durationSec),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve({ matched: false, errorCode: 'TIMEOUT' }), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  const next = shazamChain.then(run, run);
  shazamChain = next.catch(() => null);
  return next;
}

export async function listenAndGetLyrics(
  track: Track,
  currentTimeSec = 0,
  options?: { skipLyricsFetch?: boolean; fastMode?: boolean },
): Promise<ListenLyricsResponse> {
  const sig = `${normText(track.title || '')}|${normText(track.artist || '')}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 24000);
  const tempClipsToClean: string[] = [];

  try {
    const localUriRaw = track.localPath || (track.streamURL?.startsWith('file://') ? track.streamURL : '');
    let res: Response | null = null;

    if (localUriRaw) {
      const uri = localUriRaw.startsWith('file://') ? localUriRaw : `file://${localUriRaw}`;
      const rawPath = uri.replace(/^file:\/\//i, '');
      const extMatch = uri.match(/\.([a-z0-9]{2,5})(?:\?|$)/i);
      const ext = (extMatch?.[1] || 'm4a').toLowerCase();
      const mime =
        ext === 'mp3' ? 'audio/mpeg' : ext === 'aac' ? 'audio/aac' : ext === 'wav' ? 'audio/wav' : ext === 'webm' ? 'audio/webm' : 'audio/mp4';

      const dur = Number(track.duration || 0);
      const primaryOffset =
        dur > 20
          ? Math.max(0, Math.min(Math.max(0, dur - 12), Math.floor(dur * 0.30)))
          : currentTimeSec > 10
          ? Math.max(0, Math.floor(currentTimeSec - 2))
          : 0;
      const hasMidPause = dur > 60 && currentTimeSec >= 25 && currentTimeSec <= dur - 30;
      const secondaryOffset =
        dur > 40
          ? hasMidPause
            ? Math.max(0, Math.min(dur - 15, Math.floor(currentTimeSec)))
            : Math.max(0, Math.min(dur - 15, Math.floor(dur * 0.55)))
          : primaryOffset;

      // 1) On-device ShazamKit (serialized mutex, 10s clip, 12s timeout per offset)
      if (NativeShazam?.recognizeFile) {
        try {
          const offsetA = dur > 20 ? Math.max(0, Math.min(Math.max(0, dur - 12), Math.floor(dur * 0.30))) : primaryOffset;
          const offsetB = dur > 45 ? Math.max(0, Math.min(Math.max(0, dur - 12), Math.floor(dur * 0.55))) : -1;
          const shA = await recognizeFileSerialized(rawPath, offsetA, 10, 12000);
          let shBest: any = shA?.matched && typeof shA.title === 'string' && shA.title.trim() ? shA : null;
          let confirmedDual = false;

          // Only run second offset (55%) if first returned no match, OR when not in fastMode for dual-check
          const needSecondOffset = offsetB > offsetA + 10 && (!shBest || !options?.fastMode);
          if (needSecondOffset) {
            try {
              const shB = await recognizeFileSerialized(rawPath, offsetB, 10, 12000);
              const bMatched = Boolean(shB?.matched && typeof shB.title === 'string' && shB.title.trim());
              if (shBest && bMatched) {
                confirmedDual = normText(shBest.title) === normText(shB.title);
              } else if (!shBest && bMatched) {
                shBest = shB;
              }
            } catch {}
          } else if (shBest && options?.fastMode) {
            // Fast mode trusts clean first match with valid title & artist
            confirmedDual = Boolean(typeof shBest.artist === 'string' && shBest.artist.trim().length > 0);
          }

          if (shBest) {
            const idTitle = shBest.title.trim();
            const idArtist = typeof shBest.artist === 'string' ? shBest.artist.trim() : '';
            const identified = {
              title: idTitle,
              artist: idArtist,
              coverUrl: typeof shBest.artworkUrl === 'string' && shBest.artworkUrl ? shBest.artworkUrl : null,
            };
            const isLowConf = !confirmedDual && offsetB > offsetA + 10 && !options?.fastMode;

            // Progressive mode: return title/artist/cover immediately without blocking on lyrics fetch!
            if (options?.skipLyricsFetch) {
              return { ok: true, noLyrics: true, lowConfidence: isLowConf, identified };
            }

            const lyr = await fetchSyncedLyrics({
              ...track,
              title: idTitle,
              artist: idArtist,
            });
            const hasFoundLyrics = Boolean(lyr.synced.length > 0 || (lyr.plain && lyr.plain.trim().length > 0));
            if (hasFoundLyrics) {
              const rawSynced = lyr.synced
                .map((l) => {
                  const mm = String(Math.floor(l.timeSec / 60)).padStart(2, '0');
                  const ss = (l.timeSec % 60).toFixed(2).padStart(5, '0');
                  return `[${mm}:${ss}] ${l.text}`;
                })
                .join('\n');
              const src: LyricsResult['source'] = lyr.synced.length > 0 ? 'shazam-lrclib' : 'shazam-plain';
              if (!isLowConf) {
                await saveCacheEntry(track.id, { rawSynced, plain: lyr.plain, src, sig });
                const idSig = `${normText(idTitle)}|${normText(idArtist)}`;
                await saveCacheEntry(`meta:${normText(idArtist)}|${normText(idTitle)}`, {
                  rawSynced,
                  plain: lyr.plain,
                  src,
                  sig: idSig,
                });
              }
              return {
                ok: true,
                lowConfidence: isLowConf,
                result: { synced: lyr.synced, plain: lyr.plain, source: src },
                identified,
              };
            }
            return { ok: true, noLyrics: true, lowConfidence: isLowConf, identified };
          }
        } catch {
          // Entitlement/signing error or unavailable on free sideload -> fall through to native trimmer
        }
      }

      let fileSize = 0;
      let blobRef: Blob | null = null;
      try {
        const probe = await fetch(uri);
        blobRef = await probe.blob();
        fileSize = blobRef?.size || 0;
      } catch {
        fileSize = 0;
      }

      // 2) If file exceeds serverless upload limit (or ShazamKit didn't match), use fast 10s trimmed clip
      const hasNativeTrimmer = Boolean(NativeAudioTools?.trimAudioClip);
      if (fileSize > VERCEL_SAFE_UPLOAD_BYTES) {
        if (hasNativeTrimmer) {
          const offsets = secondaryOffset !== primaryOffset ? [primaryOffset, secondaryOffset] : [primaryOffset];
          for (let attempt = 0; attempt < offsets.length; attempt += 1) {
            if (ctrl.signal.aborted) break;
            let trimmed: any = null;
            try {
              trimmed = await NativeAudioTools.trimAudioClip(rawPath, offsets[attempt], 10);
              if (trimmed?.size && Number(trimmed.size) > 3_500_000) {
                if (trimmed.path) tempClipsToClean.push(String(trimmed.path));
                trimmed = await NativeAudioTools.trimAudioClip(rawPath, offsets[attempt], 8);
              }
            } catch {
              try {
                trimmed = await NativeAudioTools.trimAudioClip(rawPath, offsets[attempt], 12);
              } catch {
                trimmed = null;
              }
            }
            const clipPath = trimmed?.path ? String(trimmed.path) : '';
            const clipUri = trimmed?.uri ? String(trimmed.uri) : clipPath ? `file://${clipPath}` : '';
            if (clipPath) tempClipsToClean.push(clipPath);
            if (!clipUri) continue;

            const form = new FormData();
            form.append('file', { uri: clipUri, name: 'clip.m4a', type: 'audio/mp4' } as any);
            form.append('track_id', track.id);
            if (track.duration) form.append('duration', String(Math.round(track.duration)));

            res = await fetch(`${API_BASE_URL}/lyrics/listen`, {
              method: 'POST',
              body: form,
              signal: ctrl.signal,
            });
            if (res.status === 413) continue;
            const attemptData = await res.clone().json().catch(() => null);
            if (attemptData?.ok) break;
          }
          if (!res) {
            return {
              ok: false,
              error: 'trim_failed',
              detail: 'Could not create trimmed audio clip for recognition.',
            };
          }
        } else if ((ext === 'mp3' || ext === 'aac') && blobRef && typeof blobRef.slice === 'function') {
          const headBytes = await blobSliceToBytes(blobRef, 0, Math.min(fileSize, 64));
          const id3Skip = headBytes ? getId3v2HeaderSize(headBytes) : 0;
          const audioStart = Math.min(fileSize - 1, Math.max(0, id3Skip));
          const audioLen = Math.max(0, fileSize - audioStart);

          const fallbackRatio = hasMidPause
            ? Math.max(0.20, Math.min(0.75, currentTimeSec / dur))
            : 0.55;
          const ratios = [0.32, fallbackRatio];

          for (let attempt = 0; attempt < ratios.length; attempt += 1) {
            if (ctrl.signal.aborted) break;
            const rawStart = audioStart + Math.floor(audioLen * ratios[attempt]);
            const clampedStart = Math.max(audioStart, Math.min(Math.max(audioStart, fileSize - CLIP_SLICE_BYTES), rawStart));
            const end = Math.min(fileSize, clampedStart + CLIP_SLICE_BYTES);
            const rawSlice = await blobSliceToBytes(blobRef, clampedStart, end);
            if (!rawSlice || rawSlice.length < 4096) continue;

            const syncOffset = ext === 'mp3' ? findMp3FrameSyncOffset(rawSlice) : 0;
            const aligned = syncOffset > 0 && rawSlice.length - syncOffset > 4096 ? rawSlice.subarray(syncOffset) : rawSlice;
            const b64 = uint8ToBase64(aligned);
            const dataUri = `data:${mime};base64,${b64}`;

            const form = new FormData();
            form.append('file', { uri: dataUri, name: `clip.${ext}`, type: mime } as any);
            form.append('track_id', track.id);
            if (track.duration) form.append('duration', String(Math.round(track.duration)));

            res = await fetch(`${API_BASE_URL}/lyrics/listen`, {
              method: 'POST',
              body: form,
              signal: ctrl.signal,
            });
            if (res.status === 413) break;
            const attemptData = await res.clone().json().catch(() => null);
            if (attemptData?.ok) break;
            if (attempt === 0 && ratios[1] === ratios[0]) break;
          }
        } else if (track.youtubeVideoId || (track.externalURL && /^https?:\/\//i.test(track.externalURL))) {
          res = await fetch(`${API_BASE_URL}/lyrics/listen`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              url: track.externalURL || '',
              track_id: track.youtubeVideoId || track.id,
              duration: track.duration || 0,
            }),
            signal: ctrl.signal,
          });
        } else {
          return {
            ok: false,
            error: ext === 'm4a' || ext === 'mp4' ? 'm4a_too_large' : 'file_too_large',
            detail: 'Large M4A/AAC file exceeds 3.8MB serverless upload limit.',
          };
        }
      }

      if (!res) {
        const form = new FormData();
        form.append('file', { uri, name: `sample.${ext}`, type: mime } as any);
        form.append('track_id', track.id);
        if (track.duration) form.append('duration', String(Math.round(track.duration)));

        res = await fetch(`${API_BASE_URL}/lyrics/listen`, {
          method: 'POST',
          body: form,
          signal: ctrl.signal,
        });
      }
    } else {
      res = await fetch(`${API_BASE_URL}/lyrics/listen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          url: track.streamURL || track.externalURL || '',
          track_id: track.youtubeVideoId || track.id,
          duration: track.duration || 0,
        }),
        signal: ctrl.signal,
      });
    }

    if (res.status === 413) {
      return { ok: false, error: 'file_too_large', detail: 'Audio sample exceeds 4.2MB server limit.' };
    }

    const data = await res.json().catch(() => null);
    if (!data || !data.ok) {
      if (track.title?.trim() && !/^[0-9a-f-]{20,}$/i.test(track.title.trim())) {
        try {
          const metaHit = await fetchSyncedLyrics(track);
          if (metaHit && (metaHit.synced.length > 0 || metaHit.plain.trim().length > 0)) {
            return {
              ok: true,
              result: metaHit,
              identified: data?.identified || null,
            };
          }
        } catch {}
      }
      return {
        ok: false,
        error: data?.error || 'not_recognized',
        identified: data?.identified || null,
        detail: data?.detail || data?.message,
      };
    }

    if (data.source === 'shazam-no-lyrics') {
      return {
        ok: true,
        noLyrics: true,
        identified: data.identified || null,
      };
    }

    const rawSynced = typeof data.syncedLyrics === 'string' ? data.syncedLyrics.trim() : '';
    const plain = typeof data.plainLyrics === 'string' ? data.plainLyrics.trim() : '';
    const src: LyricsResult['source'] =
      data.source === 'shazam-lrclib'
        ? 'shazam-lrclib'
        : data.source === 'shazam-plain'
        ? 'shazam-plain'
        : data.source === 'ai-transcribed'
        ? 'ai-transcribed'
        : 'recognized-lrclib';

    await saveCacheEntry(track.id, { rawSynced, plain, src, sig });
    if (data.identified?.title) {
      const idSig = `${normText(String(data.identified.title))}|${normText(String(data.identified.artist || ''))}`;
      const idKey = `meta:${normText(String(data.identified.artist || ''))}|${normText(String(data.identified.title))}`;
      await saveCacheEntry(idKey, { rawSynced, plain, src, sig: idSig });
    }
    return {
      ok: true,
      result: {
        synced: rawSynced ? parseLRC(rawSynced) : [],
        plain,
        source: src,
      },
      identified: data.identified || null,
    };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      error: isAbort ? 'timeout' : 'network_error',
      detail: isAbort ? 'Recognition request timed out.' : String(err?.message || 'Network error'),
    };
  } finally {
    clearTimeout(timer);
    if (tempClipsToClean.length > 0) {
      for (const p of tempClipsToClean) {
        NativeFileSystem?.deleteFile?.(p)?.catch?.(() => {});
      }
      NativeAudioTools?.cleanupTempClips?.()?.catch?.(() => {});
    }
  }
}


