import { cleanTrackTitle, type Playlist, type Track } from '../types';
import { getTopTracks, loadListeningStats } from './listeningStats';
import { NativeStorage } from './native';

const PINNED_KEY = 'idmusic_speed_dial_pinned_v1';
const CACHE_KEY = 'idmusic_speed_dial_cache_v1';
const MAX_SPEED_DIAL = 27; // 3 pages x 9 tiles

export async function loadPinnedTracks(): Promise<Track[]> {
  try {
    const raw = await NativeStorage.getItem(PINNED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.id && t.title) : [];
  } catch {
    return [];
  }
}

export async function savePinnedTracks(tracks: Track[]): Promise<void> {
  try {
    await NativeStorage.setItem(PINNED_KEY, JSON.stringify(tracks.slice(0, MAX_SPEED_DIAL)));
  } catch {}
}

export function isTrackPinned(pinned: Track[], id?: string): boolean {
  if (!id) return false;
  return pinned.some((t) => t.id === id);
}

export async function loadCachedSpeedDial(): Promise<Track[]> {
  try {
    const raw = await NativeStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.id && t.title) : [];
  } catch {
    return [];
  }
}

async function saveCachedSpeedDial(tracks: Track[]): Promise<void> {
  try {
    await NativeStorage.setItem(CACHE_KEY, JSON.stringify(tracks.slice(0, MAX_SPEED_DIAL)));
  } catch {}
}

function normTitleKey(t: Track): string {
  return cleanTrackTitle(t.title || '')
    .toLowerCase()
    .replace(/[^\u0600-\u06FFa-z0-9]+/g, '')
    .trim();
}

/** Recursively collects YouTube Music track renderers from a browse JSON payload. */
function extractYTMTracksFromBrowse(node: any, out: Track[], seenVid: Set<string>, limit = 27): void {
  if (!node || typeof node !== 'object' || out.length >= limit) return;

  if (Array.isArray(node)) {
    for (const item of node) {
      if (out.length >= limit) break;
      extractYTMTracksFromBrowse(item, out, seenVid, limit);
    }
    return;
  }

  // Case 1: musicTwoRowItemRenderer (Speed Dial / Quick Picks cards)
  if (node.musicTwoRowItemRenderer) {
    const r = node.musicTwoRowItemRenderer;
    const vid = r?.navigationEndpoint?.watchEndpoint?.videoId;
    if (typeof vid === 'string' && /^[A-Za-z0-9_-]{11}$/.test(vid) && !seenVid.has(vid)) {
      const title =
        r?.title?.runs?.map((x: any) => x?.text || '').join('').trim() || '';
      const artist =
        r?.subtitle?.runs
          ?.map((x: any) => x?.text || '')
          .filter((s: string) => s.trim() && s.trim() !== '•' && !/views|plays/i.test(s))
          .slice(0, 2)
          .join(' ')
          .trim() || 'YouTube Music';
      const thumbs = r?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const art =
        thumbs.length > 0
          ? String(thumbs[thumbs.length - 1]?.url || '')
          : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
      if (title) {
        seenVid.add(vid);
        out.push({
          id: `yt-${vid}`,
          youtubeVideoId: vid,
          externalURL: `https://music.youtube.com/watch?v=${vid}`,
          title,
          artist,
          album: 'YouTube Music',
          duration: 0,
          genre: 'YouTube',
          artworkURL: art,
          isDownloadable: false,
          source: 'youtube',
        });
      }
    }
  }

  // Case 2: musicResponsiveListItemRenderer (History / Quick Picks / Liked rows)
  if (node.musicResponsiveListItemRenderer) {
    const r = node.musicResponsiveListItemRenderer;
    const vid =
      r?.playlistItemData?.videoId ||
      r?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
    if (typeof vid === 'string' && /^[A-Za-z0-9_-]{11}$/.test(vid) && !seenVid.has(vid)) {
      const cols = Array.isArray(r?.flexColumns) ? r.flexColumns : [];
      const title =
        cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
          ?.map((x: any) => x?.text || '')
          .join('')
          .trim() || '';
      const artist =
        cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
          ?.map((x: any) => x?.text || '')
          .filter((s: string) => s.trim() && s.trim() !== '•')
          .slice(0, 1)
          .join('')
          .trim() || 'YouTube Music';
      const thumbs = r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const art =
        thumbs.length > 0
          ? String(thumbs[thumbs.length - 1]?.url || '')
          : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
      if (title) {
        seenVid.add(vid);
        out.push({
          id: `yt-${vid}`,
          youtubeVideoId: vid,
          externalURL: `https://music.youtube.com/watch?v=${vid}`,
          title,
          artist,
          album: 'YouTube Music',
          duration: 0,
          genre: 'YouTube',
          artworkURL: art,
          isDownloadable: false,
          source: 'youtube',
        });
      }
    }
  }

  for (const key of Object.keys(node)) {
    if (out.length >= limit) break;
    const val = node[key];
    if (val && typeof val === 'object') {
      extractYTMTracksFromBrowse(val, out, seenVid, limit);
    }
  }
}

async function fetchYouTubeMusicBrowse(browseId: 'FEmusic_home' | 'FEmusic_history'): Promise<Track[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
      },
      body: JSON.stringify({
        browseId,
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250115.01.00',
            hl: 'ar',
            gl: 'EG',
          },
        },
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return [];
    const json = await res.json().catch(() => null);
    if (!json) return [];
    const out: Track[] = [];
    extractYTMTracksFromBrowse(json, out, new Set<string>(), MAX_SPEED_DIAL);
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export interface BuildSpeedDialInput {
  pinned: Track[];
  recentlyPlayed: Track[];
  favorites: Track[];
  offlineTracks: Track[];
  playlists: Playlist[];
  trendingTracks: Track[];
  fetchRemote?: boolean;
}

/**
 * Builds the 27-track (3 pages x 9) Speed Dial list:
 * 1) Pinned tracks first (always top-left of Page 1)
 * 2) Local top-played tracks from listeningStats.ts
 * 3) Personalized YouTube Music FEmusic_home / FEmusic_history tracks (when available)
 * 4) Recent, Favorite, Offline, and Trending tracks fallback so the grid never renders empty
 */
export async function buildSpeedDialTracks(input: BuildSpeedDialInput): Promise<Track[]> {
  const {
    pinned,
    recentlyPlayed,
    favorites,
    offlineTracks,
    playlists,
    trendingTracks,
    fetchRemote = true,
  } = input;

  // Build quick lookup map of all known playable Track objects
  const knownById = new Map<string, Track>();
  for (const list of [
    offlineTracks,
    favorites,
    recentlyPlayed,
    ...playlists.map((p) => p.tracks || []),
    trendingTracks,
    pinned,
  ]) {
    for (const t of list || []) {
      if (t?.id && !knownById.has(t.id)) knownById.set(t.id, t);
    }
  }

  // 1. Local top-played tracks from listeningStats
  const stats = await loadListeningStats();
  const topStatTracks: Track[] = getTopTracks(stats, 18)
    .map((entry) => knownById.get(entry.id))
    .filter((t): t is Track => Boolean(t));

  // 2. Remote YouTube Music Speed Dial / History (best-effort, non-blocking fallback)
  let remoteYTM: Track[] = [];
  if (fetchRemote) {
    const [homeRes, histRes] = await Promise.all([
      fetchYouTubeMusicBrowse('FEmusic_home'),
      fetchYouTubeMusicBrowse('FEmusic_history'),
    ]);
    remoteYTM = [...histRes, ...homeRes];
  }

  const merged: Track[] = [];
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();

  const pushUnique = (t: Track | undefined) => {
    if (!t || !t.id || !t.title || merged.length >= MAX_SPEED_DIAL) return;
    if (seenIds.has(t.id)) return;
    const tk = normTitleKey(t);
    if (tk.length >= 3 && seenTitles.has(tk)) return;
    seenIds.add(t.id);
    if (tk.length >= 3) seenTitles.add(tk);
    merged.push(t);
  };

  // Priority order: Pinned -> Top-Played -> YTM Personalized -> Favorites -> Recently Played -> Offline -> Trending
  for (const t of pinned) pushUnique(knownById.get(t.id) || t);
  for (const t of topStatTracks) pushUnique(t);
  for (const t of remoteYTM) pushUnique(t);
  for (const t of favorites) pushUnique(t);
  for (const t of recentlyPlayed) pushUnique(t);
  for (const t of offlineTracks) pushUnique(t);
  for (const t of trendingTracks) pushUnique(t);

  if (merged.length > 0) {
    await saveCachedSpeedDial(merged);
  }
  return merged;
}
