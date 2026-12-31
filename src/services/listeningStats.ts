import { cleanTrackTitle, type Track } from '../types';
import { NativeStorage } from './native';
import { FastKV } from './nativeV3';

export interface TrackStatEntry {
  id: string;
  title: string;
  artist: string;
  artworkURL?: string;
  plays: number;
  seconds: number;
  lastPlayedAt?: number;
}

export function isPreviewTrack(track?: Track | null): boolean {
  if (!track) return false;
  if (track.source === 'itunes') return true;
  if (track.id?.startsWith('itunes-')) return true;
  if (/30s\s*iTunes\s*Preview/i.test(track.notes || '')) return true;
  if (/audio-ssl\.itunes\.apple\.com/i.test(track.streamURL || '')) return true;
  return false;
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

const STATS_KEY_BASE = 'idmusic_local_stats_v1';
let activeStatsScope = 'guest';

function getStatsKey(): string {
  return `${STATS_KEY_BASE}_${activeStatsScope}`;
}

const EMPTY_STATS: ListeningStats = {
  totalSeconds: 0,
  totalPlays: 0,
  tracks: {},
  artists: {},
};

let memStats: ListeningStats | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

export function setStatsAccountScope(uid?: string | null): void {
  const nextScope = uid && uid.trim() ? uid.trim() : 'guest';
  if (nextScope === activeStatsScope) return;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
    if (memStats) {
      const prevKey = getStatsKey();
      const raw = JSON.stringify(memStats);
      try { FastKV.set(prevKey, raw); } catch {}
      NativeStorage.setItem(prevKey, raw).catch(() => {});
    }
  }
  activeStatsScope = nextScope;
  memStats = null;
}

function scheduleFlush() {
  if (!memStats) return;
  if (flushTimer) clearTimeout(flushTimer);
  const key = getStatsKey();
  flushTimer = setTimeout(() => {
    if (!memStats) return;
    const raw = JSON.stringify(memStats);
    FastKV.set(key, raw);
    NativeStorage.setItem(key, raw).catch(() => {});
  }, 1200);
}

export async function loadListeningStats(): Promise<ListeningStats> {
  if (memStats) return memStats;
  const key = getStatsKey();
  try {
    const raw = FastKV.getString(key) || (await NativeStorage.getItem(key));
    if (raw) {
      const parsed = JSON.parse(raw);
      memStats = {
        totalSeconds: Number(parsed?.totalSeconds || 0) || 0,
        totalPlays: Number(parsed?.totalPlays || 0) || 0,
        tracks: parsed?.tracks && typeof parsed.tracks === 'object' ? parsed.tracks : {},
        artists: parsed?.artists && typeof parsed.artists === 'object' ? parsed.artists : {},
      };
      FastKV.set(key, JSON.stringify(memStats));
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

export async function seedListeningStatsIfEmpty(recentTracks: Track[]): Promise<void> {
  const st = await loadListeningStats();
  if (Object.keys(st.tracks).length > 0 || !Array.isArray(recentTracks) || recentTracks.length === 0) return;
  const now = Date.now();
  let seeded = 0;
  for (let i = 0; i < recentTracks.length; i += 1) {
    const tr = recentTracks[i];
    if (!tr?.id || isPreviewTrack(tr) || st.tracks[tr.id]) continue;
    st.tracks[tr.id] = {
      id: tr.id,
      title: cleanTrackTitle(tr.title || 'Track'),
      artist: normalizeArtistName(tr.artist),
      artworkURL: tr.artworkURL,
      plays: 1,
      seconds: 0,
      lastPlayedAt: now - i * 1000,
    };
    seeded += 1;
  }
  if (seeded > 0) {
    st.totalPlays += seeded;
    scheduleFlush();
  }
}

export async function recordTrackPlay(track: Track): Promise<void> {
  if (!track?.id || isPreviewTrack(track)) return;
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
    lastPlayedAt: Date.now(),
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
  if (!track?.id || isPreviewTrack(track) || !Number.isFinite(deltaSec) || deltaSec <= 0) return;
  const clamped = Math.min(15, deltaSec);
  const st = await loadListeningStats();
  st.totalSeconds += clamped;

  const existing = st.tracks[track.id];
  if (existing) {
    existing.seconds += clamped;
    existing.lastPlayedAt = Date.now();
    if (track.artworkURL && !existing.artworkURL) existing.artworkURL = track.artworkURL;
  } else {
    st.tracks[track.id] = {
      id: track.id,
      title: cleanTrackTitle(track.title || 'Track'),
      artist: normalizeArtistName(track.artist),
      artworkURL: track.artworkURL,
      plays: 1,
      seconds: clamped,
      lastPlayedAt: Date.now(),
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
    .filter((entry) => !entry.id?.startsWith('itunes-'))
    .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds || (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0))
    .slice(0, limit);
}

export function getTopArtists(stats: ListeningStats, limit = 5): ArtistStatEntry[] {
  return Object.values(stats.artists || {})
    .filter((a) => Boolean(a.name))
    .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds)
    .slice(0, limit);
}

export async function resetListeningStats(): Promise<ListeningStats> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  const key = getStatsKey();
  memStats = { totalSeconds: 0, totalPlays: 0, tracks: {}, artists: {} };
  const raw = JSON.stringify(memStats);
  try { FastKV.set(key, raw); } catch {}
  await NativeStorage.setItem(key, raw).catch(() => {});
  return memStats;
}
