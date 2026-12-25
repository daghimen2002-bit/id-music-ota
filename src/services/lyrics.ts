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
  source: 'lrclib' | 'kugou' | 'lyricsovh' | 'custom' | 'none';
}

const CACHE_KEY = 'idmusic_lrc_cache_v4';
const MAX_CACHE = 100;

let memCache: Record<string, { rawSynced?: string; plain?: string; src?: LyricsResult['source']; ts: number }> | null = null;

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
    const raw = await NativeStorage.getItem(CACHE_KEY);
    if (raw) {
      memCache = JSON.parse(raw);
      if (memCache && typeof memCache === 'object') return memCache;
    }
  } catch {}
  memCache = {};
  return memCache;
}

async function saveCacheEntry(id: string, entry: { rawSynced?: string; plain?: string; src?: LyricsResult['source'] }) {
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

const CHANNEL_LABEL_RE =
  /^(?:rotana|mazzika|free\s*music|star\s*casablanca|platinum\s*records|nogoum\s*fm|melody|alarab|arab|music|official|lyrics|vevo|youtube|records|sound|channel|tv|media|productions|studio|audio|video|mix|dj\s*mix|various\s*artists)$/i;

function cleanChannelArtist(raw: string): string {
  let a = cleanHomoglyphs(raw || '')
    .replace(/\s*[-–—]\s*topic$/i, '')
    .replace(/\s*vevo$/i, '')
    .replace(/\s*(?:official(?:\s*channel|\s*music|\s*video)?|music\s*channel)$/i, '')
    .trim();
  if (!a || CHANNEL_LABEL_RE.test(a) || /\b(?:vevo|records|mazzika|rotana|productions|official\s+channel)\b/i.test(a)) {
    return '';
  }
  return a;
}

function titleMatches(candidateTitle: string, targetTitle: string): boolean {
  const tt = normText(stripRemixSuffix(targetTitle) || targetTitle);
  const ct = normText(stripRemixSuffix(candidateTitle) || candidateTitle);
  if (!tt || !ct) return false;
  if (ct === tt) return true;
  const ttCompact = tt.replace(/\s+/g, '');
  const ctCompact = ct.replace(/\s+/g, '');
  if (ttCompact.length >= 4 && ctCompact.length >= 4) {
    if (ctCompact === ttCompact) return true;
    const minLen = Math.min(ttCompact.length, ctCompact.length);
    const maxLen = Math.max(ttCompact.length, ctCompact.length);
    if (minLen / maxLen >= 0.55 && (ctCompact.includes(ttCompact) || ttCompact.includes(ctCompact))) {
      return true;
    }
  }
  const tTokens = tt.split(' ').filter((w) => w.length >= 2);
  const cTokens = ct.split(' ').filter((w) => w.length >= 2);
  if (!tTokens.length || !cTokens.length) return false;
  const matched = tTokens.filter((w) => cTokens.includes(w) || (w.length >= 4 && ctCompact.includes(w)));
  if (tTokens.length === 1) return matched.length === 1 && cTokens.length <= 3;
  if (tTokens.length === 2) return matched.length === 2;
  return matched.length >= Math.max(2, Math.ceil(tTokens.length * 0.65));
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

function pickBestLRCLIBItem(
  items: any[],
  targetDur?: number,
  targetArtist = '',
  targetTitle = '',
): any | null {
  if (!Array.isArray(items) || !items.length) return null;
  const hasTitle = normText(targetTitle).length >= 2;
  const hasArtist = normText(targetArtist).length >= 3;
  // NEVER blindly pick an unrelated song! Require title match (and artist match if known).
  if (!hasTitle && !hasArtist) return null;

  let filtered = items.filter((x) => {
    const ct = String(x?.trackName || '');
    const ca = String(x?.artistName || '');
    if (hasTitle && !titleMatches(ct, targetTitle)) return false;
    if (hasArtist && !artistMatches(ca, ct, targetArtist)) return false;
    if (targetDur && targetDur > 45 && targetDur < 900) {
      const cd = Number(x?.duration) || 0;
      if (cd > 0 && Math.abs(cd - targetDur) > 35) return false;
    }
    return true;
  });
  if (!filtered.length) return null;
  const withSynced = filtered.filter((x) => typeof x?.syncedLyrics === 'string' && x.syncedLyrics.trim().length > 20);
  const pool = withSynced.length ? withSynced : filtered.filter((x) => typeof x?.plainLyrics === 'string' && x.plainLyrics.trim().length > 20);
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

function cleanKugouLRC(raw: string): { rawSynced: string; plain: string } {
  const syncedLines: string[] = [];
  const plainLines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Skip LRC metadata headers like [ar:...], [ti:...], [id:...], [hash:...], [offset:...]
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
  duration?: number
): Promise<{ rawSynced: string; plain: string } | null> {
  const hasTitle = normText(title).length >= 2;
  const hasArtist = normText(artist).length >= 3;
  // Require BOTH real title and real artist on Kugou to prevent random unrelated lyrics!
  if (!hasTitle || !hasArtist) return null;
  const query = `${title} ${artist}`.trim();

  const searchData = await fetchJSON(
    `https://songsearch.kugou.com/song_search_v2?keyword=${encodeURIComponent(query)}&page=1&pagesize=6&platform=WebFilter`,
    5500
  );
  const songs: any[] = Array.isArray(searchData?.data?.lists) ? searchData.data.lists : [];
  if (!songs.length) return null;

  const matched = songs.filter((x) => {
    const sn = String(x?.SongName || '');
    const ar = String(x?.SingerName || '');
    if (!titleMatches(sn, title)) return false;
    if (!artistMatches(ar, sn, artist)) return false;
    if (duration && duration > 45 && duration < 900) {
      const sd = Number(x?.Duration) || 0;
      if (sd > 0 && Math.abs(sd - duration) > 35) return false;
    }
    return true;
  });
  if (!matched.length) return null;

  if (duration && duration > 45 && duration < 900) {
    matched.sort(
      (a, b) => Math.abs((Number(a?.Duration) || 0) - duration) - Math.abs((Number(b?.Duration) || 0) - duration)
    );
  }

  for (const song of matched.slice(0, 2)) {
    const hash = typeof song?.FileHash === 'string' ? song.FileHash.trim() : '';
    if (!hash) continue;
    const candData = await fetchJSON(
      `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(query)}&hash=${encodeURIComponent(hash)}`,
      5000
    );
    const cands: any[] = Array.isArray(candData?.candidates) ? candData.candidates : [];
    const best = cands.find((c) => {
      if (!c?.id || !c?.accesskey) return false;
      const cSong = String(c?.song || '');
      if (cSong && !titleMatches(cSong, title)) return false;
      if (duration && duration > 45 && duration < 900) {
        const cdSec = (Number(c?.duration) || 0) / 1000;
        if (cdSec > 0 && Math.abs(cdSec - duration) > 35) return false;
      }
      return true;
    });
    if (!best) continue;
    const dl = await fetchJSON(
      `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(String(best.id))}&accesskey=${encodeURIComponent(String(best.accesskey))}&fmt=lrc&charset=utf8`,
      5500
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
 * 2) Kugou Synced LRC (great coverage for English & transliterated Arabic songs)
 * 3) api.lyrics.ovh (plain fallback)
 * Strict artist matching prevents unrelated songs from ever appearing.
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
      source: hit.src || 'lrclib',
    };
  }

  // Clean YouTube channel / Topic / VEVO names; if channel is a label/generic, parse Artist - Title from track.title!
  const cleanedRawArtist = cleanChannelArtist(track.artist || '');
  const extracted = extractArtistAndTitle(track.title, cleanedRawArtist);
  let artist = cleanChannelArtist(extracted.artist);
  let title = cleanHomoglyphs(stripNoise(cleanFilenameForLookup(extracted.title)));
  // For YouTube videos whose channel name isn't the singer (e.g. "Artist - Song | Official Video" on a label/fan channel)
  const ytParsed = track.source === 'youtube' ? extractArtistAndTitle(track.title, '') : null;
  if (ytParsed && ytParsed.artist && ytParsed.title && cleanChannelArtist(ytParsed.artist)) {
    const ytArt = cleanChannelArtist(ytParsed.artist);
    const ytTit = cleanHomoglyphs(stripNoise(cleanFilenameForLookup(ytParsed.title)));
    if (ytArt && ytTit && (!artist || /\s[-–—]\s/.test(cleanTrackTitle(track.title)))) {
      artist = ytArt;
      title = ytTit;
    }
  }
  const isPlaceholder = !artist;
  const strippedRemixTitle = stripRemixSuffix(title);
  const dur = track.duration && track.duration > 45 ? track.duration : undefined;

  const matchesExact = (cand: any, expectTitle: string, expectArtist: string): boolean => {
    if (!cand || (!cand.syncedLyrics && !cand.plainLyrics)) return false;
    const ct = String(cand.trackName || '');
    const ca = String(cand.artistName || '');
    if (!titleMatches(ct, expectTitle)) return false;
    if (expectArtist && !artistMatches(ca, ct, expectArtist)) return false;
    if (dur && dur < 900) {
      const cd = Number(cand.duration) || 0;
      if (cd > 0 && Math.abs(cd - dur) > 35) return false;
    }
    return true;
  };

  let found = artist ? await queryLRCLIBGet(title, artist, dur) : null;
  if (found && !matchesExact(found, title, artist)) {
    found = null;
  }

  if (!found && title && artist) {
    const q = `${title} ${artist}`.trim();
    const list = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`);
    found = pickBestLRCLIBItem(list, dur, artist, title);
  }

  // Try remix/genre-stripped title with the same artist (fixes "Bad Times Deep House", "Remix", "Slowed", etc.)
  if (!found && strippedRemixTitle && strippedRemixTitle.length >= 2 && strippedRemixTitle !== title && artist) {
    found = await queryLRCLIBGet(strippedRemixTitle, artist, dur);
    if (found && !matchesExact(found, strippedRemixTitle, artist)) {
      found = null;
    }
    if (!found) {
      const listRemix = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(`${strippedRemixTitle} ${artist}`.trim())}`);
      found = pickBestLRCLIBItem(listRemix, dur, artist, strippedRemixTitle);
    }
  }

  // Try reversed Artist/Title order in case title was "Song - Artist" instead of "Artist - Song"
  if (!found && isPlaceholder && extracted.artist && title) {
    const rawArt = cleanChannelArtist(extracted.artist);
    if (rawArt) {
      const rev = await queryLRCLIBGet(rawArt, title, dur);
      if (rev && matchesExact(rev, rawArt, title)) {
        found = rev;
      } else {
        const revList = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(`${rawArt} ${title}`)}`);
        found = pickBestLRCLIBItem(revList, dur, title, rawArt);
      }
    }
  }

  // Try title-only search ONLY if candidate strictly matches BOTH title AND artist (never random songs!)
  if (!found && title && artist) {
    const list = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(title)}`);
    found = pickBestLRCLIBItem(list, dur, artist, title);
  }

  // Mixed Arabic + English titles (e.g. "Elissa Maktooba Leek إليسا مكتوبة ليك") -> try each script separately with strict title+artist!
  if (!found && title && artist) {
    const latinOnly = title.replace(/[\u0600-\u06FF]+/g, ' ').replace(/\s+/g, ' ').trim();
    const arabicOnly = title.replace(/[a-zA-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
    for (const part of [latinOnly, arabicOnly]) {
      if (part.length >= 3 && part !== title) {
        const list = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(part)}`);
        found = pickBestLRCLIBItem(list, dur, artist, part);
        if (found) break;
      }
    }
  }

  // Canonical iTunes / Deezer lookup fallback (fixes noisy YouTube, Arabic & English titles!)
  let canonArtist = artist;
  let canonTitle = strippedRemixTitle || title;
  if (!found && (title || artist)) {
    const lookupArtist = artist || '';
    const canon = await fetchCanonicalTrackMeta(title || track.title, lookupArtist, dur);
    if (canon) {
      const ct = cleanHomoglyphs(stripNoise(canon.title));
      const ctBase = stripRemixSuffix(ct) || ct;
      const ca = cleanChannelArtist(canon.artist);
      if (ct && ca) {
        canonArtist = ca;
        canonTitle = ctBase;
        for (const candidateTitle of (ctBase !== ct ? [ct, ctBase] : [ct])) {
          found = await queryLRCLIBGet(candidateTitle, ca, dur);
          if (found && !matchesExact(found, candidateTitle, ca)) {
            found = null;
          }
          if (!found) {
            const list = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(`${candidateTitle} ${ca}`)}`);
            found = pickBestLRCLIBItem(list, dur, ca, candidateTitle);
          }
          if (!found) {
            const list2 = await fetchJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(candidateTitle)}`);
            found = pickBestLRCLIBItem(list2, dur, ca, candidateTitle);
          }
          if (found) break;
        }
      }
    }
  }

  if (found) {
    const rawSynced = typeof found.syncedLyrics === 'string' ? found.syncedLyrics.trim() : '';
    const plain = typeof found.plainLyrics === 'string' ? found.plainLyrics.trim() : '';
    await saveCacheEntry(track.id, { rawSynced, plain, src: 'lrclib' });
    return {
      synced: rawSynced ? parseLRC(rawSynced) : [],
      plain,
      source: 'lrclib',
    };
  }

  // Source #2: Kugou HTTPS Synced LRC (ONLY when both real title AND real artist match strictly!)
  const kugouAttempts: Array<[string, string]> = [];
  if (canonTitle && canonArtist) kugouAttempts.push([canonTitle, canonArtist]);
  if (title && artist && (title !== canonTitle || artist !== canonArtist)) {
    kugouAttempts.push([title, artist]);
  }
  for (const [kt, ka] of kugouAttempts) {
    const kg = await fetchKugouSyncedLyrics(kt, ka, dur);
    if (kg) {
      await saveCacheEntry(track.id, { rawSynced: kg.rawSynced, plain: kg.plain, src: 'kugou' });
      return {
        synced: kg.rawSynced ? parseLRC(kg.rawSynced) : [],
        plain: kg.plain,
        source: 'kugou',
      };
    }
  }

  // Source #3: free legal plain-lyrics fallback api.lyrics.ovh (requires exact artist + title!)
  if (canonArtist && canonTitle) {
    const ovh = await fetchJSON(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(canonArtist)}/${encodeURIComponent(canonTitle)}`,
      5000
    );
    const ovhText = typeof ovh?.lyrics === 'string' ? ovh.lyrics.trim() : '';
    if (ovhText.length > 30) {
      await saveCacheEntry(track.id, { rawSynced: '', plain: ovhText, src: 'lyricsovh' });
      return { synced: [], plain: ovhText, source: 'lyricsovh' };
    }
  }

  return { synced: [], plain: '', source: 'none' };
}
