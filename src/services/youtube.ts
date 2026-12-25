import type { Track } from '../types';
import { NativeStorage } from './native';
import { SYNC_BASE_URL } from './cloudSync';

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

export interface YouTubeSearchResponse {
  tracks: Track[];
  error?: string;
}

/**
 * Official YouTube Data API v3 search (`videoEmbeddable=true`).
 * By default routes securely through the user's `id-music-sync` Cloud Run proxy so ZERO API key is pasted into the app!
 * Falls back to a local on-device key only if provided in Settings.
 */
export async function searchYouTubeAPI(query: string, apiKey = '', maxResults = 16): Promise<YouTubeSearchResponse> {
  const q = query.trim();
  const key = apiKey.trim();
  if (!q) return { tracks: [] };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8500);
  try {
    if (!key) {
      const pRes = await fetch(
        `${SYNC_BASE_URL}/api/yt-search?q=${encodeURIComponent(q)}&max=${maxResults}`,
        { signal: ctrl.signal },
      );
      const pData = await pRes.json();
      if (!pRes.ok) {
        return { tracks: [], error: pData?.error || `HTTP ${pRes.status}` };
      }
      return { tracks: Array.isArray(pData?.tracks) ? pData.tracks : [] };
    }

    const searchURL =
      `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video` +
      `&videoEmbeddable=true&maxResults=${maxResults}` +
      `&q=${encodeURIComponent(q)}&key=${encodeURIComponent(key)}`;
    const res = await fetch(searchURL, { signal: ctrl.signal });
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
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

    return { tracks };
  } catch (e: any) {
    return { tracks: [], error: e?.message || 'Network error' };
  } finally {
    clearTimeout(timer);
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
