import { cleanTrackTitle, type Track } from '../types';
import { NativeStorage } from './native';
import { isYouTubeRateLimited, searchYouTubeAPI } from './youtube';
import { upgradeArtworkUrl } from '../utils/artworkUrl';

export interface CanonicalTrackMeta {
  title: string;
  artist: string;
  album?: string;
  artworkURL?: string;
}

const PLACEHOLDER_ARTIST_RE =
  /^(?:local\s*file|imported|downloaded(?:\s*\([^)]*\))?|direct(?:\s*audio|\s*\([^)]*\))?|unknown(?:\s*artist)?|archive|internet\s*archive|youtube|web|ملف\s*محلي(?:\s*\([^)]*\))?|رابط\s*مباشر(?:\s*\([^)]*\))?|غير\s*معروف|فنان\s*غير\s*معروف|تم\s*التنزيل)?$/i;

const DOMAIN_ARTIST_RE =
  /^(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\/?$/i;

export function isPlaceholderArtist(artist?: string): boolean {
  const a = (artist || '').trim();
  if (!a) return true;
  if (PLACEHOLDER_ARTIST_RE.test(a)) return true;
  if (DOMAIN_ARTIST_RE.test(a)) return true;
  if (/(?:workercdn|ytsave|googlevideo|y2mate|savefrom|ytmp3|snappea|ssyoutube)\./i.test(a)) return true;
  return false;
}

export function hasMessyDownloadedTitle(raw?: string): boolean {
  const s = (raw || '').trim();
  if (!s) return false;
  if (/^(?:local|web|dl)-[0-9a-f-]{8,}$/i.test(s)) return true;
  if (/\b(?:ytsave(?:\.to)?|youtube\s*media|y2mate|savefrom|workercdn|ytmp3)\b/i.test(s)) return true;
  if (/\b(?:1080|720|480|360|240|144)p?\b/i.test(s)) return true;
  if (/(?:^|[\s\-_])[A-Za-z0-9_-]{11}(?:$|[\s\-_])/.test(s) && /[A-Z]/.test(s) && /[a-z0-9]/.test(s)) return true;
  if (/[-_]p$/i.test(s)) return true;
  return false;
}

/** Strips YouTube 11-char IDs, downloader tags (YTSave.to, YouTube Media, y2mate, savefrom), resolutions, bitrates, stray -p, duplicate (1) suffixes, and numeric padding. */
function stripDownloaderJunk(raw: string): string {
  let s = cleanTrackTitle(raw || '');
  s = s
    // URLs and domain names
    .replace(/\bhttps?:\/\/\S+/gi, ' ')
    .replace(/\b(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|to|io|app|cc|me|xyz|info|tv)\b/gi, ' ')
    // Downloader brand names
    .replace(/\b(?:ytsave(?:\.to)?|youtube\s*media|y2mate|ytmp3(?:free)?|yt2mp3|savefrom|snappea|ssyoutube|snapinsta|snaptik|spotdl|workercdn|soundcloud|audiomack|anghami|albumaty|nogomi|dandanh|arabseed|melody4arab|mp3quran|matb3aa|sm3na|panet)\b/gi, ' ')
    // Bracketed or parenthesized 11-char YouTube IDs like [IEPSOLO-iJ4] or (KLD2qe3p5EA)
    .replace(/[\[\(][A-Za-z0-9_-]{11}[\]\)]/g, ' ')
    // Trailing duplicate copy suffixes like "(1)", "( 2 )", "- Copy", or readable-filename dedupe "--k9x2"
    .replace(/--[0-9a-z]{4}$/i, ' ')
    .replace(/\s*\(\s*\d{1,2}\s*\)\s*$/g, ' ')
    .replace(/\s*[-–—]\s*copy(?:\s*\d+)?\s*$/gi, ' ')
    // Bitrates & resolutions (including standalone 480, 720, 1080, 360, 240, 144 and trailing -p)
    .replace(/\b(?:128|160|192|256|320|48|64|96)\s*k(?:bps)?\b/gi, ' ')
    .replace(/\b(?:2160|1440|1080|720|480|360|240|144)\s*p?\b/gi, ' ')
    // Standalone 11-char YouTube video IDs (must have mixed case or digits/dash so normal words aren't stripped)
    .replace(/(?:^|[\s\-_])([A-Za-z0-9_-]{11})(?=$|[\s\-_])/g, (full, tok) => {
      const hasUpper = /[A-Z]/.test(tok);
      const hasLower = /[a-z]/.test(tok);
      const hasDigitOrDash = /[0-9\-_]/.test(tok);
      return (hasUpper && (hasLower || hasDigitOrDash)) || (hasLower && hasDigitOrDash && /[0-9]/.test(tok)) ? ' ' : full;
    })
    // Trailing stray single-letter resolution suffix like "-p", "_p", or " p"
    .replace(/[\s\-_]+p(?=$|[\s\-_])/gi, ' ')
    // Numeric padding like "003", "001", "01" at start/end or isolated
    .replace(/(?:^|[\s\-_])0\d{1,3}(?=$|[\s\-_])/g, ' ')
    .replace(/\b(?:mp3|m4a|flac|wav|aac|ogg|opus|webm|mp4|kbps|hq|hd|uhd|4k|8k|audio|video|official|lyric(?:s)?|visualizer|music|clip|prod\.?|remix|cover|live|version|extended|radio\s*edit|full\s*song|free\s*download|download|mp3\s*free|tiktok|viral|ddd|slowed|reverb|sped\s*up|speed\s*up|bass\s*boosted)\b/gi, ' ')
    .replace(/(?:حصرياً|حصريا|فيديو\s*كليب|كليب|بالكلمات|مترجمة|مترجم|كلمات|أغنية|اغنية|الأغنية|الاغنية|الاصليه|الأصلية|جديد|نسخة\s*أصلية|صوت\s*فقط|تحميل|مجاناً|مجانا|رسمي|الرسمية|بدون\s*حقوق|بدون\s*موسيقى)/g, ' ')
    .replace(/\((?:\s*|\d{4}|[^)]{0,3})\)/g, ' ')
    .replace(/\[(?:\s*|\d{4}|[^\]]{0,3})\]/g, ' ')
    .replace(/[\(\[\{]\s*[\)\]\}]/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/[_•·]+/g, ' ')
    .replace(/\s*[-–—]+\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .replace(/^[-–—|\s]+|[-–—|\s]+$/g, '')
    .trim();
  return s;
}

/** Strips file extensions, download-site tags, bitrates, and Arabic/English noise from imported filenames. */
export function cleanFilenameForLookup(raw: string): string {
  const s = stripDownloaderJunk(raw || '');
  return s || cleanTrackTitle(raw || '');
}

/**
 * Cleans a browser-downloaded filename & artist for display and storage.
 * Never returns a domain name as artist; replaces stray hyphens/underscores with clean spaces.
 */
export function sanitizeDownloadedFilename(rawTitle: string, rawArtist?: string): { title: string; artist: string } {
  const cleanArtist = isPlaceholderArtist(rawArtist) ? '' : (rawArtist || '').trim();
  const stripped = stripDownloaderJunk(rawTitle || '');

  // If formatted cleanly as "Artist - Title" with exactly 2 meaningful segments, split them
  const hyphenParts = stripped.split(/\s+-\s+/).map((x) => x.trim()).filter((x) => x.length >= 2);
  if (!cleanArtist && hyphenParts.length === 2) {
    return {
      artist: hyphenParts[0].replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim(),
      title: hyphenParts[1].replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim(),
    };
  }

  const finalTitle = (stripped || cleanTrackTitle(rawTitle || ''))
    .replace(/[-–—_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    title: finalTitle || 'Audio',
    artist: cleanArtist,
  };
}

/** Extracts likely { artist, title } from a track whose artist may be a placeholder. */
export function extractArtistAndTitle(rawTitle: string, rawArtist?: string): { artist: string; title: string } {
  const placeholder = isPlaceholderArtist(rawArtist);
  let artist = placeholder ? '' : (rawArtist || '').trim();
  let title = cleanFilenameForLookup(rawTitle || '');

  if (!artist && title) {
    const firstPipe = title.split(/\s*\|\s*/)[0].trim();
    const parts = firstPipe.split(/\s+[-–—]\s+/);
    if (parts.length >= 2 && parts[0].trim().length >= 2 && parts[1].trim().length >= 2) {
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    } else {
      title = firstPipe || title;
    }
  }
  return { artist, title };
}

function normTokens(s: string): string[] {
  return (s || '')
    .toLowerCase()
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/\b(el|al|the|feat|ft|and|with)\b/g, ' ')
    .replace(/[^\u0600-\u06FFa-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function relevanceScore(qTokens: string[], candTitle: string, candArtist: string, targetDur?: number, candDur?: number): number {
  if (!qTokens.length) return 0;
  const hay = `${candTitle} ${candArtist}`
    .toLowerCase()
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F]/g, '');
  const hayCompact = hay.replace(/\s+/g, '');
  let hits = 0;
  for (const tok of qTokens) {
    if (hay.includes(tok) || hayCompact.includes(tok)) hits += 1;
  }
  const ratio = hits / qTokens.length;
  if (hits === 0) return -1;
  if (qTokens.length >= 2 && ratio < 0.45) return -1;
  let score = ratio * 100 + hits * 10;
  if (targetDur && candDur && targetDur > 30 && candDur > 30) {
    const diff = Math.abs(targetDur - candDur);
    if (diff <= 5) score += 30;
    else if (diff <= 15) score += 15;
    else if (diff > 60) score -= 25;
  }
  return score;
}

async function fetchJSON(url: string, timeoutMs = 6000): Promise<any | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function upgradeITunesArtwork(url?: string): string | undefined {
  if (!url) return undefined;
  return upgradeArtworkUrl(url, 1200);
}

/**
 * Looks up official song metadata & high-res original cover artwork from public iTunes / Deezer catalogs.
 * Works for both Arabic and English imported local files!
 */
export async function fetchCanonicalTrackMeta(
  rawTitle: string,
  rawArtist?: string,
  durationSec?: number,
): Promise<CanonicalTrackMeta | null> {
  const { artist, title } = extractArtistAndTitle(rawTitle, rawArtist);
  const query = `${artist} ${title}`.trim();
  if (!query || query.length < 3) return null;

  // Reject meaningless camera/voice-memo filenames like "IMG 1234", "AUD 001", "Recording 2"
  if (/^(?:img|aud|vid|rec|recording|audio|voice|track|song|file|clip|sound)\s*\d*$/i.test(query)) {
    return null;
  }

  const qTokens = normTokens(query);
  if (!qTokens.length) return null;

  // 1. iTunes Search API (best official high-res 600x600 cover art + canonical titles)
  const itData = await fetchJSON(
    `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=6`,
  );
  const itResults: any[] = Array.isArray(itData?.results) ? itData.results : [];
  let best: { score: number; meta: CanonicalTrackMeta } | null = null;
  for (const r of itResults) {
    if (!r?.trackName || !r?.artistName) continue;
    const candDurSec = r.trackTimeMillis ? Number(r.trackTimeMillis) / 1000 : undefined;
    let sc = relevanceScore(
      qTokens,
      String(r.trackName),
      String(r.artistName),
      durationSec,
      candDurSec,
    );
    if (sc > 0 && candDurSec && candDurSec < 130 && (!durationSec || durationSec > 150)) {
      sc -= 45;
    }
    // Penalize cover/compilation uploads like artist="Melo'Dine", title="عمرو دياب – تملي معاك"
    if (sc > 0 && /\s[-–—]\s/.test(String(r.trackName || ''))) {
      const caNorm = String(r.artistName || '').toLowerCase();
      const artistHit = qTokens.some((tok) => caNorm.includes(tok));
      if (!artistHit) sc -= 100;
    }
    if (sc > 0 && (!best || sc > best.score)) {
      best = {
        score: sc,
        meta: {
          title: String(r.trackName),
          artist: String(r.artistName),
          album: r.collectionName ? String(r.collectionName) : undefined,
          artworkURL: upgradeITunesArtwork(r.artworkUrl100 || r.artworkUrl60),
        },
      };
    }
  }
  // Cross-script Arabic -> English fallback: Apple iTunes Search natively maps Arabic queries
  // (e.g. "محمد حماقي يا ستار", "عمرو دياب تملي معاك") to official transliterated entries ("Mohamed Hamaki - Ya Sattar").
  if ((!best || best.score < 55) && /[\u0600-\u06FF]/.test(query) && itResults.length > 0) {
    const latinHits = itResults.filter((r) => {
      if (!r?.trackName || !r?.artistName) return false;
      const combined = `${r.trackName} ${r.artistName}`;
      return /[a-zA-Z]{2,}/.test(combined) && !/[\u0600-\u06FF]/.test(combined);
    });
    if (latinHits.length > 0) {
      let chosen = latinHits[0];
      if (durationSec && durationSec > 30) {
        const durClose = latinHits
          .map((r) => ({ r, diff: Math.abs((Number(r.trackTimeMillis) || 0) / 1000 - durationSec) }))
          .filter((x) => x.diff <= 35)
          .sort((a, b) => a.diff - b.diff);
        if (durClose.length > 0) chosen = durClose[0].r;
      }
      best = {
        score: 65,
        meta: {
          title: String(chosen.trackName),
          artist: String(chosen.artistName),
          album: chosen.collectionName ? String(chosen.collectionName) : undefined,
          artworkURL: upgradeITunesArtwork(chosen.artworkUrl100 || chosen.artworkUrl60),
        },
      };
    }
  }
  if (best && best.score >= 55) return best.meta;

  // 2. Fallback: Deezer public search API (great coverage for Arabic releases!)
  const dzData = await fetchJSON(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=6`);
  for (const r of dzData?.data || []) {
    if (!r?.title || !r?.artist?.name) continue;
    const sc = relevanceScore(
      qTokens,
      String(r.title),
      String(r.artist.name),
      durationSec,
      r.duration ? Number(r.duration) : undefined,
    );
    if (sc > 0 && (!best || sc > best.score)) {
      const art = r.album?.cover_xl || r.album?.cover_big || r.album?.cover_medium;
      best = {
        score: sc,
        meta: {
          title: String(r.title),
          artist: String(r.artist.name),
          album: r.album?.title ? String(r.album.title) : undefined,
          artworkURL: art ? String(art) : undefined,
        },
      };
    }
  }
  return best && best.score >= 50 ? best.meta : null;
}

export function isTaglessUUIDTrack(track: Pick<Track, 'title' | 'artist'>): boolean {
  const t = (track.title || '').trim();
  const isUuid =
    /^(?:local|web|dl|file)[-\s][0-9a-f-\s]{6,}$/i.test(t) ||
    /^[0-9a-f]{8}[-\s][0-9a-f-\s]{12,}$/i.test(t) ||
    /^(?:web[\s_-]*)?\d{8,}(?:\s+\d+)?$/i.test(t);
  return isUuid && isPlaceholderArtist(track.artist);
}

const ENRICH_ATTEMPTED_KEY = 'idmusic_enrich_attempted_v1';
const BG_YT_SESSION_CAP = 4;
const BG_YT_MIN_INTERVAL_MS = 1800;
let bgYoutubeCallsUsed = 0;
let lastBgYoutubeCallAt = 0;

export async function loadEnrichAttemptedIds(): Promise<Set<string>> {
  try {
    const raw = await NativeStorage.getItem(ENRICH_ATTEMPTED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export async function saveEnrichAttemptedIds(ids: Set<string>): Promise<void> {
  try {
    const arr = Array.from(ids).slice(-500);
    await NativeStorage.setItem(ENRICH_ATTEMPTED_KEY, JSON.stringify(arr));
  } catch {}
}

export async function clearEnrichAttemptedId(trackId: string): Promise<void> {
  try {
    const set = await loadEnrichAttemptedIds();
    if (set.delete(trackId)) {
      await saveEnrichAttemptedIds(set);
    }
  } catch {}
}

/**
 * Enriches an imported/downloaded local track with cleaned title/artist and high-res cover art
 * when artwork is missing, artist is a placeholder/domain, or filename has downloader junk.
 */
export async function enrichLocalTrack(
  track: Track,
  onTransientFailure?: () => void,
): Promise<Partial<Track> | null> {
  if (isTaglessUUIDTrack(track)) return null;
  const needsArt = !track.artworkURL;
  const needsArtist = isPlaceholderArtist(track.artist);
  const needsTitle = hasMessyDownloadedTitle(track.title);
  if (!needsArt && !needsArtist && !needsTitle) return null;

  const sanitized = sanitizeDownloadedFilename(track.title, track.artist);
  if (isTaglessUUIDTrack({ title: sanitized.title || track.title, artist: sanitized.artist || track.artist })) {
    return null;
  }
  const patch: Partial<Track> = {};
  if (needsTitle && sanitized.title && sanitized.title !== track.title) {
    patch.title = sanitized.title;
  }
  if (needsArtist && sanitized.artist) {
    patch.artist = sanitized.artist;
  } else if (needsArtist && track.artist && DOMAIN_ARTIST_RE.test(track.artist.trim())) {
    // Never keep a domain name (e.g. files.workercdn.com) as artist
    patch.artist = '';
  }

  const lookupTitle = sanitized.title || track.title;
  const lookupArtist = sanitized.artist || (needsArtist ? '' : track.artist);

  // 1. Primary: Canonical iTunes / Deezer catalog lookup (zero YouTube quota impact)
  let meta = await fetchCanonicalTrackMeta(lookupTitle, lookupArtist, track.duration);

  // If mixed Arabic + English filename didn't match, try each script independently
  if (!meta) {
    const cleaned = cleanFilenameForLookup(lookupTitle);
    const latin = cleaned.replace(/[\u0600-\u06FF]+/g, ' ').replace(/\s+/g, ' ').trim();
    const arabic = cleaned.replace(/[a-zA-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
    for (const part of [arabic, latin]) {
      if (part.length >= 3 && part !== cleaned) {
        meta = await fetchCanonicalTrackMeta(part, '', track.duration);
        if (meta) break;
      }
    }
  }

  if (meta) {
    if (needsArt && meta.artworkURL) patch.artworkURL = meta.artworkURL;
    if (needsArtist && meta.artist) patch.artist = meta.artist;
    if ((needsTitle || needsArtist) && meta.title) patch.title = meta.title;
    if (needsArtist && meta.album) patch.album = meta.album;
    return Object.keys(patch).length > 0 ? patch : null;
  }

  // 2. Secondary fallback (severely throttled): YouTube search only when iTunes/Deezer found nothing
  const q = `${lookupArtist} ${lookupTitle}`.trim();
  if (q.length >= 3) {
    if (isYouTubeRateLimited() || bgYoutubeCallsUsed >= BG_YT_SESSION_CAP) {
      onTransientFailure?.();
    } else {
      const waitMs = BG_YT_MIN_INTERVAL_MS - (Date.now() - lastBgYoutubeCallAt);
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      if (isYouTubeRateLimited() || bgYoutubeCallsUsed >= BG_YT_SESSION_CAP) {
        onTransientFailure?.();
      } else {
        bgYoutubeCallsUsed += 1;
        lastBgYoutubeCallAt = Date.now();
        try {
          const yt = await searchYouTubeAPI(q, '', 3, { isBackground: true });
          if (yt.error) {
            onTransientFailure?.();
          }
          const hit = yt.tracks.find((x) => Boolean(x.artworkURL)) || yt.tracks[0];
          if (hit) {
            if (needsArt && hit.artworkURL) patch.artworkURL = hit.artworkURL;
            if (needsArtist && hit.artist && !isPlaceholderArtist(hit.artist)) patch.artist = hit.artist;
            if (needsTitle && hit.title) {
              const cleanYt = sanitizeDownloadedFilename(hit.title, hit.artist);
              if (cleanYt.title) patch.title = cleanYt.title;
            }
            if (hit.youtubeVideoId && !track.youtubeVideoId) {
              patch.youtubeVideoId = hit.youtubeVideoId;
            }
          }
        } catch {
          onTransientFailure?.();
        }
      }
    }
  }

  return Object.keys(patch).length > 0 ? patch : null;
}
