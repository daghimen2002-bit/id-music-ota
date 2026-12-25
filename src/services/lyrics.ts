import { cleanTrackTitle, type Track } from '../types';
import { cleanFilenameForLookup, extractArtistAndTitle, fetchCanonicalTrackMeta } from './metadata';
import { NativeStorage } from './native';

export interface LyricLine {
  timeSec: number;
  text: string;
}

export interface LyricsResult {
  synced: LyricLine[];
  plain: string;
  source: 'lrclib' | 'custom' | 'none';
}

const CACHE_KEY = 'idmusic_lrc_cache_v2';
const MAX_CACHE = 80;

let memCache: Record<string, { rawSynced?: string; plain?: string; ts: number }> | null = null;

async function loadCache() {
  if (memCache) return memCache;
  try {
    const raw = await NativeStorage.getItem(CACHE_KEY);
    if (raw) {
      memCache = JSON.parse(raw);
      if (memCache && typeof memCache === 'object') return memCache;
    }
  } catch {}
  memCache = {};
  return memCache;
}

async function saveCacheEntry(id: string, entry: { rawSynced?: string; plain?: string }) {
  const cache = await loadCache();
  cache[id] = { ...entry, ts: Date.now() };
  const keys = Object.keys(cache);
  if (keys.length > MAX_CACHE) {
    keys
      .sort((a, b) => (cache[a]?.ts || 0) - (cache[b]?.ts || 0))
      .slice(0, keys.length - MAX_CACHE)
      .forEach((k) => delete cache[k]);
  }
  try {
    await NativeStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {}
}

/** Parses standard [mm:ss.xx] / [mm:ss.xxx] LRC timestamps into sorted lyric lines. */
export function parseLRC(raw: string): LyricLine[] {
  if (!raw || !raw.trim()) return [];
  const lines: LyricLine[] = [];
  const tagRe = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const rawLine of raw.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(tagRe)];
    if (!matches.length) continue;
    const text = rawLine.replace(tagRe, '').trim();
    if (!text) continue;
    for (const m of matches) {
      const min = Number(m[1] || 0);
      const sec = Number(m[2] || 0);
      const fracStr = m[3] || '0';
      const frac = fracStr.length === 1 ? Number(fracStr) / 10 : fracStr.length === 2 ? Number(fracStr) / 100 : Number(fracStr) / 1000;
      const timeSec = min * 60 + sec + frac;
      if (Number.isFinite(timeSec) && timeSec >= 0) {
        lines.push({ timeSec, text });
      }
    }
  }
  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

/** Returns the index of the currently active synced lyric line for `currentTime`. */
export function findActiveLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (!lines.length) return -1;
  // Tiny 0.08s anticipation so the white glow lights up right as the word is sung!
  const t = currentTime + 0.08;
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

function stripNoise(raw: string): string {
  return cleanTrackTitle(raw)
    .replace(/\([^)]*(?:official|audio|video|lyric|lyrics|remix|hd|4k|hq|live|cover|clip|music|version|feat\.?|ft\.?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(?:official|audio|video|lyric|lyrics|hd|4k|hq|clip|music)[^\]]*\]/gi, '')
    .replace(/\s[-–—|•]\s.*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

async function fetchJSON(url: string, timeoutMs = 6500): Promise<any | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'iDMusic/2.1 (iOS)' },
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

function stripRemixSuffix(s: string): string {
  return cleanHomoglyphs(s)
    .replace(/\b(?:deep\s+house|afro\s+house|tech\s+house|tropical\s+house|house\s+remix|remix|bootleg|extended(?:\s+mix)?|radio\s+edit|club\s+mix|original\s+mix|slowed(?:\s*\+\s*reverb)?|reverb|sped\s+up|speed\s+up|nightcore|acoustic|live|instrumental|karaoke)\b/gi, ' ')
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normText(s: string): string {
  return cleanHomoglyphs(s || '')
    .toLowerCase()
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/\b(el|al|the|feat|ft|official|lyrics|video|audio)\b/g, ' ')
    .replace(/[^\u0600-\u06FFa-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function artistMatches(candidateArtist: string, candidateTitle: string, targetArtist: string): boolean {
  const ta = normText(targetArtist);
  if (!ta) return true;
  const hay = `${normText(candidateArtist)} ${normText(candidateTitle)}`;
  const hayCompact = hay.replace(/\s+/g, '');
  const tokens = ta.split(' ').filter((w) => w.length >= 3);
  if (!tokens.length) return true;
  // Require strong overlap (handles "Ali El Deek" vs "Ali Aldeek" -> "alideek" matches!)
  if (hayCompact.includes(ta.replace(/\s+/g, ''))) return true;
  const matched = tokens.filter((w) => hay.includes(w) || hayCompact.includes(w));
  if (tokens.length === 1) return matched.length === 1;
  return matched.length >= Math.min(2, tokens.length);
}

function pickBestLRCLIBItem(items: any[], targetDur?: number, targetArtist = ''): any | null {
  if (!Array.isArray(items) || !items.length) return null;
  const hasArtist = normText(targetArtist).length >= 3;
  const artistFiltered = hasArtist
    ? items.filter((x) => artistMatches(String(x?.artistName || ''), String(x?.trackName || ''), targetArtist))
    : items;
  if (hasArtist && artistFiltered.length === 0) return null;
  const withSynced = artistFiltered.filter((x) => typeof x?.syncedLyrics === 'string' && x.syncedLyrics.trim().length > 20);
  const pool = withSynced.length ? withSynced : artistFiltered.filter((x) => typeof x?.plainLyrics === 'string' && x.plainLyrics.trim().length > 20);
  if (!pool.length) return null;
  if (targetDur && targetDur > 45 && targetDur < 900) {
    pool.sort((a, b) => Math.abs((Number(a.duration) || 0) - targetDur) - Math.abs((Number(b.duration) || 0) - targetDur));
  }
  return pool[0];
}

async function resolveEnglishCanonical(title: string, artist: string): Promise<{ title: string; artist: string } | null> {
  const q = `${title} ${artist}`.trim();
  const data = await fetchJSON(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=3`, 4500);
  const item = data?.results?.[0];
  if (item?.trackName && item?.artistName) {
    return { title: String(item.trackName), artist: String(item.artistName) };
  }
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

/**
 * Fetches time-synced LRC lyrics from LRCLIB (free & legal community database).
 * Supports both Arabic and English tracks, with strict artist matching so unrelated songs never appear!
 */
export async function fetchSyncedLyrics(track: Track, customText?: string): Promise<LyricsResult> {
  if (customText && !isJunkSavedLyrics(customText)) {
    const parsed = parseLRC(customText);
    return { synced: parsed, plain: customText.trim(), source: 'custom' };
  }

  const cache = await loadCache();
  const hit = cache[track.id];
  if (hit && (hit.rawSynced || (hit.plain && !isJunkSavedLyrics(hit.plain)))) {
    return {
      synced: hit.rawSynced ? parseLRC(hit.rawSynced) : [],
      plain: hit.plain || '',
      source: 'lrclib',
    };
  }

  const extracted = extractArtistAndTitle(track.title, track.artist);
  let artist = cleanHomoglyphs(extracted.artist);
  const isPlaceholder = !artist;
  let title = cleanHomoglyphs(stripNoise(cleanFilenameForLookup(extracted.title)));
  const strippedRemixTitle = stripRemixSuffix(title);
  const dur = track.duration && track.duration > 45 ? track.duration : undefined;

  let found = await queryLRCLIBGet(title, artist, dur);
  if (found && artist && !artistMatches(String(found.artistName || ''), String(found.trackName || ''), artist)) {
    found = null;
  }

  if (!found && title) {
    const q = `${title} ${artist}`.trim();
    const list = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`);
    found = pickBestLRCLIBItem(list, dur, artist);
  }

  // Try remix/genre-stripped title with the same artist (fixes "Bad Times Deep House", "Remix", "Slowed", etc.)
  if (!found && strippedRemixTitle && strippedRemixTitle.length >= 2 && strippedRemixTitle !== title) {
    found = await queryLRCLIBGet(strippedRemixTitle, artist, dur);
    if (found && artist && !artistMatches(String(found.artistName || ''), String(found.trackName || ''), artist)) {
      found = null;
    }
    if (!found) {
      const listRemix = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(`${strippedRemixTitle} ${artist}`.trim())}`);
      found = pickBestLRCLIBItem(listRemix, dur, artist);
    }
  }

  // Try reversed Artist/Title order in case filename was "Song - Artist" instead of "Artist - Song"
  if (!found && isPlaceholder && artist && title) {
    const rev = await queryLRCLIBGet(artist, title, dur);
    if (rev && artistMatches(String(rev.artistName || ''), String(rev.trackName || ''), title)) {
      found = rev;
    } else {
      const revList = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(`${artist} ${title}`)}`);
      found = pickBestLRCLIBItem(revList, dur, title);
    }
  }

  // Try title-only search ONLY if candidate strictly matches the artist (prevents wrong English songs like "Butter" by "Aloosh"!)
  if (!found && title && artist) {
    const list = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(title)}`);
    found = pickBestLRCLIBItem(list, dur, artist);
  }

  // Mixed Arabic + English titles (e.g. "Elissa Maktooba Leek إليسا مكتوبة ليك") -> try each script separately!
  if (!found && title) {
    const latinOnly = title.replace(/[\u0600-\u06FF]+/g, ' ').replace(/\s+/g, ' ').trim();
    const arabicOnly = title.replace(/[a-zA-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
    for (const part of [latinOnly, arabicOnly]) {
      if (part.length >= 3 && part !== title) {
        const list = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(part)}`);
        found = pickBestLRCLIBItem(list, dur, artist);
        if (!found && !artist && part.split(' ').length >= 3) {
          found = pickBestLRCLIBItem(list, dur, part.split(' ')[0]);
        }
        if (found) break;
      }
    }
  }

  // Canonical iTunes / Deezer lookup fallback (fixes BOTH noisy Arabic & English imported filenames!)
  let canonArtist = artist;
  let canonTitle = strippedRemixTitle || title;
  if (!found && (title || artist)) {
    const canon = await fetchCanonicalTrackMeta(track.title, track.artist, dur);
    if (canon) {
      const ct = cleanHomoglyphs(stripNoise(canon.title));
      const ctBase = stripRemixSuffix(ct) || ct;
      const ca = cleanHomoglyphs(canon.artist);
      canonArtist = ca;
      canonTitle = ctBase;
      for (const candidateTitle of (ctBase !== ct ? [ct, ctBase] : [ct])) {
        found = await queryLRCLIBGet(candidateTitle, ca, dur);
        if (found && !artistMatches(String(found.artistName || ''), String(found.trackName || ''), ca)) {
          found = null;
        }
        if (!found) {
          const list = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(`${candidateTitle} ${ca}`)}`);
          found = pickBestLRCLIBItem(list, dur, ca);
        }
        if (!found) {
          const list2 = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(candidateTitle)}`);
          found = pickBestLRCLIBItem(list2, dur, ca);
        }
        if (found) break;
      }
    }
  }

  if (found) {
    const rawSynced = typeof found.syncedLyrics === 'string' ? found.syncedLyrics.trim() : '';
    const plain = typeof found.plainLyrics === 'string' ? found.plainLyrics.trim() : '';
    await saveCacheEntry(track.id, { rawSynced, plain });
    return {
      synced: rawSynced ? parseLRC(rawSynced) : [],
      plain,
      source: 'lrclib',
    };
  }

  // Secondary free legal plain-lyrics fallback: api.lyrics.ovh (requires exact artist + title!)
  if (canonArtist && canonTitle) {
    const ovh = await fetchJSON(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(canonArtist)}/${encodeURIComponent(canonTitle)}`,
      5000
    );
    const ovhText = typeof ovh?.lyrics === 'string' ? ovh.lyrics.trim() : '';
    if (ovhText.length > 30) {
      await saveCacheEntry(track.id, { rawSynced: '', plain: ovhText });
      return { synced: [], plain: ovhText, source: 'lrclib' };
    }
  }

  return { synced: [], plain: '', source: 'none' };
}
