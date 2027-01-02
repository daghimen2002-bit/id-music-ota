import type { Track } from '../types';
import { API_BASE_URL } from '../config/fetcherConfig';
import { NativeStorage } from './native';
import { NativeKeychain } from './nativeV3';
import { upgradeArtworkUrl } from '../utils/artworkUrl';

function pickBestYtmThumb(thumbs: any[], vid?: string): string {
  let bestUrl = '';
  let bestArea = -1;
  if (Array.isArray(thumbs)) {
    for (const th of thumbs) {
      const u = String(th?.url || '').trim();
      if (!u) continue;
      const area = (Number(th?.width) || 0) * (Number(th?.height) || 0);
      if (area >= bestArea) {
        bestArea = area;
        bestUrl = u;
      }
    }
  }
  const normalized = bestUrl.startsWith('//') ? `https:${bestUrl}` : bestUrl;
  const fallback = vid ? `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg` : '';
  return upgradeArtworkUrl(normalized || fallback, 1200) || fallback;
}

const YT_KEY_STORAGE = 'idmusic_yt_api_key_v1';
const JAMENDO_ID_STORAGE = 'idmusic_jamendo_client_id_v1';

export async function loadYouTubeAPIKey(): Promise<string> {
  try {
    if (NativeKeychain?.getSecret) {
      const sec = await NativeKeychain.getSecret(YT_KEY_STORAGE);
      if (typeof sec === 'string' && sec.trim()) return sec.trim();
    }
  } catch {}
  const legacy = ((await NativeStorage.getItem(YT_KEY_STORAGE)) || '').trim();
  if (legacy && NativeKeychain?.setSecret) {
    NativeKeychain.setSecret(YT_KEY_STORAGE, legacy).catch(() => {});
  }
  return legacy;
}

export async function saveYouTubeAPIKey(key: string): Promise<void> {
  const clean = key.trim();
  try {
    if (NativeKeychain?.setSecret) {
      if (clean) await NativeKeychain.setSecret(YT_KEY_STORAGE, clean);
      else await NativeKeychain.deleteSecret?.(YT_KEY_STORAGE);
    }
  } catch {}
  await NativeStorage.setItem(YT_KEY_STORAGE, clean);
}

export async function loadJamendoClientId(): Promise<string> {
  try {
    if (NativeKeychain?.getSecret) {
      const sec = await NativeKeychain.getSecret(JAMENDO_ID_STORAGE);
      if (typeof sec === 'string' && sec.trim()) return sec.trim();
    }
  } catch {}
  const legacy = ((await NativeStorage.getItem(JAMENDO_ID_STORAGE)) || '').trim();
  if (legacy && NativeKeychain?.setSecret) {
    NativeKeychain.setSecret(JAMENDO_ID_STORAGE, legacy).catch(() => {});
  }
  return legacy;
}

export async function saveJamendoClientId(cid: string): Promise<void> {
  const clean = cid.trim();
  try {
    if (NativeKeychain?.setSecret) {
      if (clean) await NativeKeychain.setSecret(JAMENDO_ID_STORAGE, clean);
      else await NativeKeychain.deleteSecret?.(JAMENDO_ID_STORAGE);
    }
  } catch {}
  await NativeStorage.setItem(JAMENDO_ID_STORAGE, clean);
}

function decodeHtml(s: string): string {
  return (s || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** Parses ISO 8601 duration (e.g. PT3M42S, PT1H02M05S) into seconds. */
function parseISODuration(iso: string): number {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso || '');
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

/** Parses "MM:SS" / "HH:MM:SS" string or numeric duration into seconds. */
function parseDurationString(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  const s = String(raw || '').trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return Number(s);
  const parts = s.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

/** Extracts an 11-char YouTube video ID from a plain ID or watch/youtu.be URL. */
function extractYouTubeId(idRaw: string, urlRaw: string): string {
  const idClean = (idRaw || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(idClean)) return idClean;
  const u = (urlRaw || '').trim();
  const m = /(?:youtu\.be\/|v=|\/embed\/|\/shorts\/)([A-Za-z0-9_-]{11})/.exec(u);
  return m ? m[1] : idClean;
}

export interface YouTubeSearchResponse {
  tracks: Track[];
  error?: string;
}

const YT_CACHE_TTL_MS = 5 * 60 * 1000;
const YT_CACHE_MAX = 40;
const ytSearchCache = new Map<string, { tracks: Track[]; ts: number }>();
let ytCooldownUntil = 0;

export function isYouTubeRateLimited(): boolean {
  return Date.now() < ytCooldownUntil;
}

async function searchYouTubeInnerTube(
  query: string,
  maxResults: number,
  signal?: AbortSignal,
): Promise<YouTubeSearchResponse> {
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20241126.01.00',
            hl: /[\u0600-\u06FF]/.test(query) ? 'ar' : 'en',
            gl: 'EG',
          },
        },
        query,
      }),
      signal,
    });
    if (!res.ok) {
      return { tracks: [], error: `YouTube InnerTube HTTP ${res.status}` };
    }
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      return { tracks: [], error: 'Invalid YouTube response' };
    }

    const tracks: Track[] = [];
    const seenIds = new Set<string>();
    const stack: unknown[] = [data];
    let visited = 0;

    while (stack.length > 0 && tracks.length < maxResults && visited < 6000) {
      const node = stack.pop();
      visited += 1;
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i -= 1) {
          stack.push(node[i]);
        }
        continue;
      }
      const obj = node as Record<string, any>;
      const vr = obj.videoRenderer;
      if (vr && typeof vr === 'object' && typeof vr.videoId === 'string') {
        const vid = extractYouTubeId(vr.videoId, '');
        if (vid && !seenIds.has(vid)) {
          seenIds.add(vid);
          const titleRuns = Array.isArray(vr.title?.runs)
            ? vr.title.runs.map((r: any) => String(r?.text || '')).join('')
            : '';
          const rawTitle = titleRuns || String(vr.title?.simpleText || 'YouTube Video');
          const rawArtist =
            vr.ownerText?.runs?.[0]?.text ||
            vr.longBylineText?.runs?.[0]?.text ||
            vr.shortBylineText?.runs?.[0]?.text ||
            'YouTube';
          const rawDur =
            vr.lengthText?.simpleText ||
            vr.lengthText?.runs?.[0]?.text ||
            '';
          const thumbs = Array.isArray(vr.thumbnail?.thumbnails) ? vr.thumbnail.thumbnails : [];
          const art = pickBestYtmThumb(thumbs, vid);

          tracks.push({
            id: `yt-${vid}`,
            youtubeVideoId: vid,
            externalURL: `https://www.youtube.com/watch?v=${vid}`,
            title: decodeHtml(rawTitle),
            artist: decodeHtml(String(rawArtist)),
            album: 'YouTube',
            duration: parseDurationString(rawDur),
            genre: 'YouTube',
            artworkURL: art,
            isDownloadable: false,
            source: 'youtube' as const,
            notes: '',
          });
        }
        continue;
      }
      const vals = Object.values(obj);
      for (let i = vals.length - 1; i >= 0; i -= 1) {
        if (vals[i] && typeof vals[i] === 'object') {
          stack.push(vals[i]);
        }
      }
    }

    return { tracks };
  } catch (e: any) {
    if (e?.name === 'AbortError') return { tracks: [] };
    return { tracks: [], error: e?.message || 'Network error' };
  }
}

const ytmSearchCache = new Map<string, { tracks: Track[]; ts: number }>();

function collectYTMusicCardShelves(obj: any, out: any[] = []): any[] {
  if (!obj) return out;
  if (Array.isArray(obj)) {
    for (const it of obj) collectYTMusicCardShelves(it, out);
    return out;
  }
  if (typeof obj !== 'object') return out;
  if (obj.musicCardShelfRenderer) {
    out.push(obj.musicCardShelfRenderer);
  }
  for (const k of Object.keys(obj)) {
    collectYTMusicCardShelves(obj[k], out);
  }
  return out;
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
  }
  for (const k of Object.keys(obj)) {
    collectYTMusicListItems(obj[k], out);
  }
  return out;
}

function extractYTMusicRuns(col: any): string[] {
  const runs = col?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;
  if (!Array.isArray(runs)) return [];
  return runs.map((r: any) => String(r?.text || '').trim()).filter(Boolean);
}

function extractPlainRuns(node: any): string[] {
  const runs = node?.runs;
  if (!Array.isArray(runs)) return [];
  return runs.map((r: any) => String(r?.text || '').trim()).filter(Boolean);
}

function isPlayOrViewCount(part: string, allowCompact = false): boolean {
  return (
    /\b\d+(?:[.,]\d+)?\s*[KMB]?\s*(?:plays?|views?)\b/i.test(part) ||
    /\d+(?:[.,]\d+)?\s*(?:مليون|ألف|الف|مليار)?\s*(?:مشاهدة|مشاهدات|تشغيل|مرة|استماع)/i.test(part) ||
    (allowCompact && /^\d+(?:[.,]\d+)?\s*[KMB]$/i.test(part))
  );
}

function extractCardShelfVideoId(card: any): string {
  const direct =
    card?.onTap?.watchEndpoint?.videoId ||
    card?.title?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
    card?.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
  if (typeof direct === 'string' && /^[A-Za-z0-9_-]{11}$/.test(direct)) return direct;
  const buttons: any[] = Array.isArray(card?.buttons) ? card.buttons : [];
  for (const btn of buttons) {
    const vid =
      btn?.buttonRenderer?.command?.watchEndpoint?.videoId ||
      btn?.buttonRenderer?.navigationEndpoint?.watchEndpoint?.videoId;
    if (typeof vid === 'string' && /^[A-Za-z0-9_-]{11}$/.test(vid)) return vid;
  }
  return '';
}

async function searchYouTubeMusicInnerTube(
  q: string,
  maxResults: number,
  signal?: AbortSignal,
  params?: string,
): Promise<{ tracks: Track[]; error?: string }> {
  try {
    const body: Record<string, any> = {
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20250101.01.00',
          hl: 'en',
          gl: 'EG',
        },
      },
      query: q,
    };
    if (params) body.params = params;

    const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
        'X-YouTube-Client-Name': '67',
        'X-YouTube-Client-Version': '1.20250101.01.00',
      },
      body: JSON.stringify(body),
      signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return { tracks: [], error: `HTTP ${res.status}` };
    }

    const seen = new Set<string>();
    const tracks: Track[] = [];

    // 1. Parse official Top Result (musicCardShelfRenderer) FIRST if playable
    const cards = collectYTMusicCardShelves(data);
    for (const card of cards) {
      const vid = extractCardShelfVideoId(card);
      if (!vid || seen.has(vid)) continue;
      seen.add(vid);

      const title = decodeHtml(extractPlainRuns(card?.title).join(' ').trim() || 'YouTube Music');
      const subRuns = extractPlainRuns(card?.subtitle);
      let duration = 0;
      let viewCountText: string | undefined;
      const artistParts: string[] = [];
      for (const part of subRuns) {
        if (!part || part === '•' || part === '·' || /^(song|video|single|ep|album)$/i.test(part)) continue;
        if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(part)) {
          if (!duration) duration = parseDurationString(part);
          continue;
        }
        if (isPlayOrViewCount(part, false)) {
          if (!viewCountText) viewCountText = part;
          continue;
        }
        artistParts.push(part);
      }
      const artist = decodeHtml(artistParts[0] || 'YouTube Music');

      const thumbs: any[] = card?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const artworkURL = pickBestYtmThumb(thumbs, vid);

      tracks.push({
        id: `yt-${vid}`,
        youtubeVideoId: vid,
        externalURL: `https://music.youtube.com/watch?v=${vid}`,
        title,
        artist,
        album: 'YouTube Music',
        duration,
        genre: 'YouTube Music',
        artworkURL,
        isDownloadable: false,
        source: 'youtube' as const,
        notes: '',
        ...(viewCountText ? { viewCountText } : {}),
      });
      if (tracks.length >= maxResults) break;
    }

    // 2. Parse Songs & Music Videos (musicResponsiveListItemRenderer) in exact native order
    const items = collectYTMusicListItems(data);
    for (const item of items) {
      if (tracks.length >= maxResults) break;
      const vid =
        item?.playlistItemData?.videoId ||
        item?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
      if (typeof vid !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(vid) || seen.has(vid)) continue;
      seen.add(vid);

      const cols = Array.isArray(item?.flexColumns) ? item.flexColumns : [];
      const titleRuns = extractYTMusicRuns(cols[0]);
      const title = decodeHtml(titleRuns.join(' ').trim() || 'YouTube Music');

      let duration = 0;
      let viewCountText: string | undefined;
      const artistParts: string[] = [];
      for (let ci = 1; ci < cols.length; ci++) {
        const metaRuns = extractYTMusicRuns(cols[ci]);
        for (const part of metaRuns) {
          if (!part || part === '•' || part === '·' || /^(song|video|single|ep|album)$/i.test(part)) continue;
          if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(part)) {
            if (!duration) duration = parseDurationString(part);
            continue;
          }
          if (isPlayOrViewCount(part, ci >= 2)) {
            if (!viewCountText) viewCountText = part;
            continue;
          }
          if (ci === 1) artistParts.push(part);
        }
      }
      const artist = decodeHtml(artistParts[0] || 'YouTube Music');

      const thumbs: any[] = item?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const artworkURL = pickBestYtmThumb(thumbs, vid);

      tracks.push({
        id: `yt-${vid}`,
        youtubeVideoId: vid,
        externalURL: `https://music.youtube.com/watch?v=${vid}`,
        title,
        artist,
        album: 'YouTube Music',
        duration,
        genre: 'YouTube Music',
        artworkURL,
        isDownloadable: false,
        source: 'youtube' as const,
        notes: '',
        ...(viewCountText ? { viewCountText } : {}),
      });
    }

    return { tracks };
  } catch (e: any) {
    if (e?.name === 'AbortError' || signal?.aborted) return { tracks: [] };
    return { tracks: [], error: e?.message || 'Network error' };
  }
}

/**
 * YouTube Music search via unfiltered WEB_REMIX InnerTube API so YouTube Music's
 * native ranking returns Top Result + Music Videos + Songs in exact official order.
 */
export async function searchYouTubeMusicAPI(
  query: string,
  maxResults = 20,
  options?: { signal?: AbortSignal },
): Promise<YouTubeSearchResponse> {
  const q = query.trim();
  if (!q) return { tracks: [] };

  const cacheKey = `${q.toLowerCase()}::${maxResults}`;
  const cached = ytmSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < YT_CACHE_TTL_MS) {
    return { tracks: cached.tracks.slice(0, maxResults) };
  }

  const ctrl = new AbortController();
  const onExternalAbort = () => ctrl.abort();
  if (options?.signal) {
    if (options.signal.aborted) return { tracks: [] };
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), 12000);

  try {
    const res = await searchYouTubeMusicInnerTube(q, maxResults, ctrl.signal);

    if (res.tracks.length > 0) {
      if (ytmSearchCache.size >= YT_CACHE_MAX) {
        const oldest = ytmSearchCache.keys().next().value;
        if (oldest !== undefined) ytmSearchCache.delete(oldest);
      }
      ytmSearchCache.set(cacheKey, { tracks: res.tracks, ts: Date.now() });
      return { tracks: res.tracks.slice(0, maxResults) };
    }

    if (ctrl.signal.aborted) return { tracks: [] };
    return { tracks: [], error: res.error };
  } finally {
    clearTimeout(timer);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function parseMMSSDuration(raw?: string): number {
  if (!raw) return 0;
  const parts = String(raw).trim().split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

/**
 * Fetches related / radio tracks from YouTube Music WEB_REMIX /next endpoint for a given videoId.
 * Never throws; returns [] on offline or network errors.
 */
export async function fetchYouTubeRelatedTracks(
  videoId: string,
  maxResults = 24,
): Promise<Track[]> {
  const seedVid = (videoId || '').trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(seedVid)) return [];

  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch {} }, 6000);
  try {
    const r = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
      method: 'POST',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'X-YouTube-Client-Name': '67',
        'X-YouTube-Client-Version': '1.20250101.01.00',
        Origin: 'https://music.youtube.com',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250101.01.00',
            hl: 'en',
            gl: 'US',
          },
        },
        videoId: seedVid,
        playlistId: `RDAMVM${seedVid}`,
        isAudioOnly: true,
      }),
      signal: ctrl.signal,
    });
    if (!r.ok) return [];
    const data = await r.json().catch(() => null);
    const tabs =
      data?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer
        ?.tabs || [];
    const contents =
      tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents || [];
    if (!Array.isArray(contents) || contents.length === 0) return [];

    const out: Track[] = [];
    const seen = new Set<string>([seedVid]);
    for (const item of contents) {
      if (out.length >= maxResults) break;
      const pvr = item?.playlistPanelVideoRenderer;
      const vid = String(pvr?.videoId || '').trim();
      if (!/^[A-Za-z0-9_-]{11}$/.test(vid) || seen.has(vid)) continue;
      const title = Array.isArray(pvr?.title?.runs)
        ? pvr.title.runs.map((x: any) => x?.text || '').join('').trim()
        : '';
      if (!title) continue;
      seen.add(vid);
      const artist =
        (Array.isArray(pvr?.longBylineText?.runs) ? pvr.longBylineText.runs[0]?.text : '') ||
        (Array.isArray(pvr?.shortBylineText?.runs) ? pvr.shortBylineText.runs[0]?.text : '') ||
        'YouTube Music';
      const durStr = Array.isArray(pvr?.lengthText?.runs) ? pvr.lengthText.runs[0]?.text : '';
      const duration = parseMMSSDuration(durStr);
      const thumbs = pvr?.thumbnail?.thumbnails || [];
      const artworkURL = pickBestYtmThumb(thumbs, vid);

      out.push({
        id: `yt-${vid}`,
        youtubeVideoId: vid,
        externalURL: `https://www.youtube.com/watch?v=${vid}`,
        title,
        artist: String(artist).trim() || 'YouTube Music',
        album: 'YouTube Music',
        duration,
        genre: 'Music',
        artworkURL,
        isDownloadable: false,
        source: 'youtube' as const,
      });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * YouTube search returning playable tracks for the built-in official YouTube IFrame Player API.
 * By default fetches metadata from `${API_BASE_URL}/search?q=...` and automatically falls back
 * to direct YouTube InnerTube search when the proxy is rate-limited (429) or unreachable.
 */
export async function searchYouTubeAPI(
  query: string,
  apiKey = '',
  maxResults = 16,
  options?: { signal?: AbortSignal; isBackground?: boolean },
): Promise<YouTubeSearchResponse> {
  const q = query.trim();
  const key = apiKey.trim();
  if (!q) return { tracks: [] };

  const cacheKey = `${key ? 'g' : 'p'}|${q.toLowerCase()}`;
  const cached = ytSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < YT_CACHE_TTL_MS) {
    return { tracks: cached.tracks.slice(0, maxResults) };
  }

  if (options?.isBackground && isYouTubeRateLimited()) {
    return { tracks: [], error: 'HTTP 429: Rate limit cooldown' };
  }

  const ctrl = new AbortController();
  const onExternalAbort = () => ctrl.abort();
  if (options?.signal) {
    if (options.signal.aborted) return { tracks: [] };
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    if (!key) {
      let proxyError: string | undefined;
      let tracks: Track[] = [];

      if (!isYouTubeRateLimited()) {
        try {
          const base = API_BASE_URL.replace(/\/+$/, '');
          const pRes = await fetch(
            `${base}/search?q=${encodeURIComponent(q)}`,
            { signal: ctrl.signal },
          );
          const pData = await pRes.json().catch(() => null);
          if (!pRes.ok) {
            const msg = String(pData?.detail || pData?.error || `HTTP ${pRes.status}`);
            if (pRes.status === 429 || /429|too many requests/i.test(msg)) {
              ytCooldownUntil = Date.now() + 90_000;
            }
            proxyError = msg;
          } else {
            const rawResults: any[] = Array.isArray(pData?.results) ? pData.results : [];
            for (const item of rawResults) {
              const rawUrl = String(item?.url || '').trim();
              const vid = extractYouTubeId(String(item?.id || ''), rawUrl);
              if (!vid) continue;
              const safeUrl = rawUrl || `https://www.youtube.com/watch?v=${vid}`;
              tracks.push({
                id: `yt-${vid}`,
                youtubeVideoId: vid,
                externalURL: safeUrl,
                title: decodeHtml(String(item?.title || 'YouTube Video')),
                artist: decodeHtml(String(item?.artist || 'YouTube')),
                album: 'YouTube',
                duration: parseDurationString(item?.duration),
                genre: 'YouTube',
                artworkURL: item?.thumbnail ? String(item.thumbnail) : undefined,
                isDownloadable: false,
                source: 'youtube' as const,
                notes: '',
              });
            }
          }
        } catch (err: any) {
          if (err?.name === 'AbortError' || ctrl.signal.aborted) {
            return { tracks: [] };
          }
          proxyError = err?.message || 'Network error';
        }
      } else {
        proxyError = 'HTTP 429: Rate limit cooldown';
      }

      if (tracks.length === 0 && !ctrl.signal.aborted) {
        const direct = await searchYouTubeInnerTube(q, maxResults, ctrl.signal);
        if (direct.tracks.length > 0) {
          tracks = direct.tracks;
          proxyError = undefined;
        } else if (!proxyError && direct.error) {
          proxyError = direct.error;
        }
      }

      if (tracks.length > 0) {
        if (ytSearchCache.size >= YT_CACHE_MAX) {
          const oldest = ytSearchCache.keys().next().value;
          if (oldest !== undefined) ytSearchCache.delete(oldest);
        }
        ytSearchCache.set(cacheKey, { tracks, ts: Date.now() });
        return { tracks: tracks.slice(0, maxResults) };
      }

      return { tracks: [], error: proxyError };
    }

    const searchURL =
      `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video` +
      `&videoEmbeddable=true&maxResults=${maxResults}` +
      `&q=${encodeURIComponent(q)}&key=${encodeURIComponent(key)}`;
    const res = await fetch(searchURL, { signal: ctrl.signal });
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      if (res.status === 429) ytCooldownUntil = Date.now() + 90_000;
      return { tracks: [], error: msg };
    }
    const items: any[] = Array.isArray(data?.items) ? data.items : [];
    const ids = items.map((x) => x?.id?.videoId).filter(Boolean);
    const durMap: Record<string, number> = {};

    if (ids.length > 0) {
      try {
        const dRes = await fetch(
          `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${encodeURIComponent(ids.join(','))}&key=${encodeURIComponent(key)}`,
          { signal: ctrl.signal },
        );
        if (dRes.ok) {
          const dJson = await dRes.json();
          for (const v of dJson?.items || []) {
            if (v?.id && v?.contentDetails?.duration) {
              durMap[v.id] = parseISODuration(v.contentDetails.duration);
            }
          }
        }
      } catch {}
    }

    const tracks: Track[] = items
      .filter((x) => x?.id?.videoId)
      .map((x) => {
        const vid = String(x.id.videoId);
        const sn = x.snippet || {};
        const art = upgradeArtworkUrl(
          sn.thumbnails?.maxres?.url ||
            sn.thumbnails?.standard?.url ||
            sn.thumbnails?.high?.url ||
            sn.thumbnails?.medium?.url ||
            sn.thumbnails?.default?.url,
          1200,
        );
        return {
          id: `yt-${vid}`,
          youtubeVideoId: vid,
          externalURL: `https://www.youtube.com/watch?v=${vid}`,
          title: decodeHtml(String(sn.title || 'YouTube Video')),
          artist: decodeHtml(String(sn.channelTitle || 'YouTube')),
          album: 'YouTube',
          duration: durMap[vid] || 0,
          genre: 'YouTube',
          artworkURL: art,
          isDownloadable: false,
          source: 'youtube' as const,
          notes: '',
        };
      });

    if (tracks.length > 0) {
      if (ytSearchCache.size >= YT_CACHE_MAX) {
        const oldest = ytSearchCache.keys().next().value;
        if (oldest !== undefined) ytSearchCache.delete(oldest);
      }
      ytSearchCache.set(cacheKey, { tracks, ts: Date.now() });
    }
    return { tracks };
  } catch (e: any) {
    if (e?.name === 'AbortError') return { tracks: [] };
    return { tracks: [], error: e?.message || 'Network error' };
  } finally {
    clearTimeout(timer);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Official Jamendo API v3 search (free licensed Creative Commons full-length music streaming).
 * Requires a free Client ID from https://devportal.jamendo.com
 */
export async function searchJamendoAPI(query: string, clientId: string, limit = 16): Promise<{ tracks: Track[]; error?: string }> {
  const q = query.trim();
  const cid = clientId.trim();
  if (!q) return { tracks: [] };
  if (!cid) return { tracks: [], error: 'missing_key' };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7500);
  try {
    const url =
      `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(cid)}` +
      `&format=json&limit=${limit}&audioformat=mp32&search=${encodeURIComponent(q)}`;
    const res = await fetch(url, { signal: ctrl.signal });
    const data = await res.json();
    if (data?.headers?.status === 'failed') {
      return { tracks: [], error: data?.headers?.error_message || 'Jamendo error' };
    }
    const tracks: Track[] = (data?.results || [])
      .filter((x: any) => x?.audio)
      .map((x: any) => ({
        id: `jamendo-${x.id}`,
        title: String(x.name || 'Track'),
        artist: String(x.artist_name || 'Jamendo Artist'),
        album: String(x.album_name || 'Jamendo'),
        duration: Number(x.duration || 0),
        genre: 'Jamendo',
        artworkURL: x.album_image || x.image,
        streamURL: String(x.audio),
        downloadURL: x.audiodownload_allowed && x.audiodownload ? String(x.audiodownload) : undefined,
        isDownloadable: Boolean(x.audiodownload_allowed && x.audiodownload),
        source: 'jamendo' as const,
        notes: '',
      }));
    return { tracks };
  } catch (e: any) {
    return { tracks: [], error: e?.message || 'Network error' };
  } finally {
    clearTimeout(timer);
  }
}
