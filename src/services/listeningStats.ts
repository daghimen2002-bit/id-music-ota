import { cleanTrackTitle, type Track } from '../types';
import { NativeStorage } from './native';

export interface TrackStatEntry {
  id: string;
  title: string;
  artist: string;
  artworkURL?: string;
  plays: number;
  seconds: number;
}

export interface ArtistStatEntry {
  name: string;
  plays: number;
  seconds: number;
}

export interface ListeningStats {
  totalSeconds: number;
  totalPlays: number;
  tracks: Record<string, TrackStatEntry>;
  artists: Record<string, ArtistStatEntry>;
}

const STATS_KEY = 'idmusic_local_stats_v1';

const EMPTY_STATS: ListeningStats = {
  totalSeconds: 0,
  totalPlays: 0,
  tracks: {},
  artists: {},
};

let memStats: ListeningStats | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleFlush() {
  if (!memStats) return;
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    if (!memStats) return;
    NativeStorage.setItem(STATS_KEY, JSON.stringify(memStats)).catch(() => {});
  }, 1500);
}

export async function loadListeningStats(): Promise<ListeningStats> {
  if (memStats) return memStats;
  try {
    const raw = await NativeStorage.getItem(STATS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      memStats = {
        totalSeconds: Number(parsed?.totalSeconds || 0) || 0,
        totalPlays: Number(parsed?.totalPlays || 0) || 0,
        tracks: parsed?.tracks && typeof parsed.tracks === 'object' ? parsed.tracks : {},
        artists: parsed?.artists && typeof parsed.artists === 'object' ? parsed.artists : {},
      };
      return memStats;
    }
  } catch {}
  memStats = { ...EMPTY_STATS, tracks: {}, artists: {} };
  return memStats;
}

function normalizeArtistName(raw?: string): string {
  const a = (raw || '').trim();
  if (!a) return '';
  if (/^(?:local\s*file|unknown|ملف\s*محلي|غير\s*معروف)/i.test(a)) return '';
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(a)) return '';
  return a;
}

export async function recordTrackPlay(track: Track): Promise<void> {
  if (!track?.id) return;
  const st = await loadListeningStats();
  st.totalPlays += 1;

  const existing = st.tracks[track.id];
  st.tracks[track.id] = {
    id: track.id,
    title: cleanTrackTitle(track.title || existing?.title || 'Track'),
    artist: normalizeArtistName(track.artist) || existing?.artist || '',
    artworkURL: track.artworkURL || existing?.artworkURL,
    plays: (existing?.plays || 0) + 1,
    seconds: existing?.seconds || 0,
  };

  const artistName = normalizeArtistName(track.artist);
  if (artistName) {
    const ak = artistName.toLowerCase();
    const prevA = st.artists[ak];
    st.artists[ak] = {
      name: prevA?.name || artistName,
      plays: (prevA?.plays || 0) + 1,
      seconds: prevA?.seconds || 0,
    };
  }
  scheduleFlush();
}

export async function recordListeningTick(track: Track | null, deltaSec: number): Promise<void> {
  if (!track?.id || !Number.isFinite(deltaSec) || deltaSec <= 0) return;
  const clamped = Math.min(15, deltaSec);
  const st = await loadListeningStats();
  st.totalSeconds += clamped;

  const existing = st.tracks[track.id];
  if (existing) {
    existing.seconds += clamped;
    if (track.artworkURL && !existing.artworkURL) existing.artworkURL = track.artworkURL;
  } else {
    st.tracks[track.id] = {
      id: track.id,
      title: cleanTrackTitle(track.title || 'Track'),
      artist: normalizeArtistName(track.artist),
      artworkURL: track.artworkURL,
      plays: 1,
      seconds: clamped,
    };
  }

  const artistName = normalizeArtistName(track.artist);
  if (artistName) {
    const ak = artistName.toLowerCase();
    const prevA = st.artists[ak];
    if (prevA) {
      prevA.seconds += clamped;
    } else {
      st.artists[ak] = { name: artistName, plays: 1, seconds: clamped };
    }
  }
  scheduleFlush();
}

export function getTopTracks(stats: ListeningStats, limit = 5): TrackStatEntry[] {
  return Object.values(stats.tracks || {})
    .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds)
    .slice(0, limit);
}

export function getTopArtists(stats: ListeningStats, limit = 5): ArtistStatEntry[] {
  return Object.values(stats.artists || {})
    .filter((a) => Boolean(a.name))
    .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds)
    .slice(0, limit);
}

export async function resetListeningStats(): Promise<ListeningStats> {
  memStats = { totalSeconds: 0, totalPlays: 0, tracks: {}, artists: {} };
  await NativeStorage.setItem(STATS_KEY, JSON.stringify(memStats)).catch(() => {});
  return memStats;
}
