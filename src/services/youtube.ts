import type { Track } from '../types';
import { API_BASE_URL } from '../config/fetcherConfig';
import { NativeStorage } from './native';

const YT_KEY_STORAGE = 'idmusic_yt_api_key_v1';
const JAMENDO_ID_STORAGE = 'idmusic_jamendo_client_id_v1';

export async function loadYouTubeAPIKey(): Promise<string> {
  return ((await NativeStorage.getItem(YT_KEY_STORAGE)) || '').trim();
}

export async function saveYouTubeAPIKey(key: string): Promise<void> {
  await NativeStorage.setItem(YT_KEY_STORAGE, key.trim());
}

export async function loadJamendoClientId(): Promise<string> {
  return ((await NativeStorage.getItem(JAMENDO_ID_STORAGE)) || '').trim();
}

export async function saveJamendoClientId(cid: string): Promise<void> {
  await NativeStorage.setItem(JAMENDO_ID_STORAGE, cid.trim());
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

/**
 * YouTube search returning playable tracks for the built-in official YouTube IFrame Player API.
 * By default fetches metadata from `${API_BASE_URL}/search?q=...` (and preserves `item.url` for copy-link).
 * Never extracts direct YouTube audio streams; tapping a result opens the built-in official player.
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
        return { tracks: [], error: msg };
      }
      const rawResults: any[] = Array.isArray(pData?.results) ? pData.results : [];
      const tracks: Track[] = [];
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
      if (tracks.length > 0) {
        if (ytSearchCache.size >= YT_CACHE_MAX) {
          const oldest = ytSearchCache.keys().next().value;
          if (oldest !== undefined) ytSearchCache.delete(oldest);
        }
        ytSearchCache.set(cacheKey, { tracks, ts: Date.now() });
      }
      return { tracks: tracks.slice(0, maxResults) };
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
        const art =
          sn.thumbnails?.high?.url ||
          sn.thumbnails?.medium?.url ||
          sn.thumbnails?.default?.url;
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
