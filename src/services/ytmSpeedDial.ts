import { cleanTrackTitle, type Playlist, type Track } from '../types';
import { getTopTracks, isPreviewTrack, loadListeningStats, seedListeningStatsIfEmpty } from './listeningStats';
import { hasMessyDownloadedTitle, isPlaceholderArtist } from './metadata';
import { NativeStorage } from './native';
import { fetchYouTubeRelatedTracks, searchYouTubeMusicAPI } from './youtube';

const PINNED_KEY_BASE = 'idmusic_speed_dial_pinned_v1';
const CACHE_KEY_BASE = 'idmusic_speed_dial_cache_v1';
const MAX_SPEED_DIAL = 27; // 3 pages (24 slots on iPad 4x2, 27 on iPhone 3x3)

function getScopedKey(base: string, scopeUid?: string | null): string {
  const uid = scopeUid && scopeUid.trim() ? scopeUid.trim() : 'guest';
  return `${base}_${uid}`;
}

export async function loadPinnedTracks(scopeUid?: string | null): Promise<Track[]> {
  try {
    const raw = await NativeStorage.getItem(getScopedKey(PINNED_KEY_BASE, scopeUid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.id && t.title && !isPreviewTrack(t)) : [];
  } catch {
    return [];
  }
}

export async function savePinnedTracks(tracks: Track[], scopeUid?: string | null): Promise<void> {
  try {
    await NativeStorage.setItem(
      getScopedKey(PINNED_KEY_BASE, scopeUid),
      JSON.stringify(tracks.slice(0, MAX_SPEED_DIAL)),
    );
  } catch {}
}

export function isTrackPinned(pinned: Track[], id?: string): boolean {
  if (!id) return false;
  return pinned.some((t) => t.id === id);
}

export async function loadCachedSpeedDial(scopeUid?: string | null): Promise<Track[]> {
  try {
    const raw = await NativeStorage.getItem(getScopedKey(CACHE_KEY_BASE, scopeUid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.id && t.title && !isPreviewTrack(t)) : [];
  } catch {
    return [];
  }
}

async function saveCachedSpeedDial(tracks: Track[], scopeUid?: string | null): Promise<void> {
  try {
    await NativeStorage.setItem(
      getScopedKey(CACHE_KEY_BASE, scopeUid),
      JSON.stringify(tracks.slice(0, MAX_SPEED_DIAL)),
    );
  } catch {}
}

function normStr(raw?: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[^\u0600-\u06FFa-z0-9]+/g, '')
    .trim();
}

function normWords(raw?: string): string[] {
  return (raw || '')
    .toLowerCase()
    .replace(/[^\u0600-\u06FFa-z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function normTitleKey(t: Track): string {
  return normStr(cleanTrackTitle(t.title || ''));
}

function normCoreWords(t: Track): string[] {
  const cleaned = cleanTrackTitle(t.title || '');
  const parts = cleaned.split(/\s+[-–—]\s+/).map((p) => p.trim()).filter(Boolean);
  const core = parts.length >= 2 ? parts.slice(1).join(' ') : cleaned;
  return normWords(core);
}

export interface BuildSpeedDialInput {
  pinned: Track[];
  recentlyPlayed: Track[];
  favorites: Track[];
  offlineTracks: Track[];
  playlists: Playlist[];
  trendingTracks: Track[];
  scopeUid?: string | null;
  fetchRemote?: boolean;
  previousTrackIds?: string[];
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function extractSeedYtId(t: Track): string {
  if (t.youtubeVideoId && /^[A-Za-z0-9_-]{11}$/.test(t.youtubeVideoId)) return t.youtubeVideoId;
  if (t.id?.startsWith('yt-')) {
    const sub = t.id.slice(3);
    if (/^[A-Za-z0-9_-]{11}$/.test(sub)) return sub;
  }
  const m = (t.externalURL || '').match(/(?:v=|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m?.[1] || '';
}

let seedRotationCursor = 0;

/**
 * Builds the 3-page Speed Dial list (24 slots on iPad 4x2, 27 on iPhone 3x3):
 * 1) Pinned tracks first (strictly preserved in exact order, never replaced or duplicated)
 * 2) When fetchRemote=true: diverse rotating seeds -> YouTube Music related/radio tracks
 *    excluding previously shown non-pinned tracks so every launch & pull-to-refresh feels fresh
 * 3) Offline / fallback backfill: rotated library tracks (Recent -> Top -> Favorites -> Offline -> Trending)
 */
export async function buildSpeedDialTracks(input: BuildSpeedDialInput): Promise<Track[]> {
  const {
    pinned,
    recentlyPlayed,
    favorites,
    offlineTracks,
    playlists,
    trendingTracks,
    scopeUid,
    fetchRemote = false,
    previousTrackIds = [],
  } = input;

  // Build quick lookup maps (preferring downloaded offline copies)
  const knownById = new Map<string, Track>();
  const offlineByVid = new Map<string, Track>();
  const offlineByTitle = new Map<string, Track>();

  for (const t of offlineTracks || []) {
    if (!t?.id || isPreviewTrack(t)) continue;
    if (!knownById.has(t.id)) knownById.set(t.id, t);
    if (t.youtubeVideoId && !offlineByVid.has(t.youtubeVideoId)) {
      offlineByVid.set(t.youtubeVideoId, t);
    }
    const tk = normTitleKey(t);
    if (tk.length >= 3 && !offlineByTitle.has(tk)) {
      offlineByTitle.set(tk, t);
    }
  }

  for (const list of [
    favorites,
    recentlyPlayed,
    ...playlists.map((p) => p.tracks || []),
    trendingTracks,
    pinned,
  ]) {
    for (const t of list || []) {
      if (t?.id && !isPreviewTrack(t) && !knownById.has(t.id)) knownById.set(t.id, t);
    }
  }

  const mergeCleanOffline = (off: Track, raw: Track): Track => {
    const offTitleClean = cleanTrackTitle(off.title || '');
    const rawTitleClean = cleanTrackTitle(raw.title || '');
    const offIsWeak =
      hasMessyDownloadedTitle(off.title) ||
      (rawTitleClean.length > offTitleClean.length + 2 && offTitleClean.length < 14);
    return {
      ...off,
      title: offIsWeak && rawTitleClean ? raw.title : off.title,
      artist: isPlaceholderArtist(off.artist) && !isPlaceholderArtist(raw.artist) ? raw.artist : off.artist,
      artworkURL: off.artworkURL || raw.artworkURL,
    };
  };

  const preferOffline = (t: Track): Track => {
    if (t.source === 'local' || t.localPath || t.localFileName) return t;
    if (t.youtubeVideoId && offlineByVid.has(t.youtubeVideoId)) {
      return mergeCleanOffline(offlineByVid.get(t.youtubeVideoId)!, t);
    }
    const tk = normTitleKey(t);
    if (tk.length >= 4 && offlineByTitle.has(tk)) {
      return mergeCleanOffline(offlineByTitle.get(tk)!, t);
    }
    return t;
  };

  // Seed initial counts from non-preview Recently Played if stats are empty, then load top-played
  await seedListeningStatsIfEmpty(recentlyPlayed);
  const stats = await loadListeningStats();
  const topStatTracks: Track[] = getTopTracks(stats, MAX_SPEED_DIAL)
    .map((entry) => {
      const known = knownById.get(entry.id);
      if (known) return known;
      if (entry.id.startsWith('yt-')) {
        const vid = entry.id.slice(3);
        if (/^[A-Za-z0-9_-]{11}$/.test(vid)) {
          return {
            id: entry.id,
            youtubeVideoId: vid,
            externalURL: `https://www.youtube.com/watch?v=${vid}`,
            title: entry.title,
            artist: entry.artist || 'YouTube',
            album: 'YouTube',
            duration: 0,
            genre: 'YouTube',
            artworkURL: entry.artworkURL || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            isDownloadable: false,
            source: 'youtube' as const,
          };
        }
      }
      return undefined;
    })
    .filter((t): t is Track => Boolean(t));

  const merged: Track[] = [];
  const seenIds = new Set<string>();
  const seenVids = new Set<string>();
  const seenPaths = new Set<string>();
  const seenFullTitles = new Set<string>();
  const seenMeta: Array<{ words: string[]; artistNorm: string; fullNorm: string }> = [];

  const areArtistsCompatible = (a1: string, a2: string, full1: string, full2: string): boolean => {
    if (!a1 || !a2) return true;
    if (a1 === a2 || a1.includes(a2) || a2.includes(a1)) return true;
    if (full1.includes(a2) || full2.includes(a1)) return true;
    return false;
  };

  const isFuzzyTitleDup = (words: string[], artistNorm: string, fullNorm: string): boolean => {
    const core = words.join('');
    if (core.length < 4) return false;
    for (const prev of seenMeta) {
      const prevCore = prev.words.join('');
      if (!areArtistsCompatible(artistNorm, prev.artistNorm, fullNorm, prev.fullNorm)) continue;
      if (prevCore === core) return true;
      const shorter = prev.words.length <= words.length ? prev.words : words;
      const longer = prev.words.length <= words.length ? words : prev.words;
      const shorterStr = shorter.join('');
      if (shorterStr.length >= 5 && longer.length > shorter.length) {
        const tail = longer.slice(longer.length - shorter.length).join(' ');
        if (tail === shorter.join(' ')) return true;
      }
    }
    return false;
  };

  const pushUnique = (raw: Track | undefined) => {
    if (!raw || !raw.id || !raw.title || isPreviewTrack(raw) || merged.length >= MAX_SPEED_DIAL) return;
    let t = preferOffline(raw);
    const ytVid = extractSeedYtId(t);
    if (ytVid && !t.artworkURL) {
      t = { ...t, artworkURL: `https://i.ytimg.com/vi/${ytVid}/hqdefault.jpg` };
    }
    if (seenIds.has(t.id)) return;
    if (t.youtubeVideoId && seenVids.has(t.youtubeVideoId)) return;
    const pathKey = t.localPath || t.localFileName || '';
    if (pathKey && seenPaths.has(pathKey)) return;

    const full = normTitleKey(t);
    const words = normCoreWords(t);
    const artistNorm = isPlaceholderArtist(t.artist) ? '' : normStr(t.artist);
    if (full.length >= 3 && seenFullTitles.has(full)) return;
    if (isFuzzyTitleDup(words, artistNorm, full)) return;

    seenIds.add(t.id);
    if (t.youtubeVideoId) seenVids.add(t.youtubeVideoId);
    if (pathKey) seenPaths.add(pathKey);
    if (full.length >= 3) seenFullTitles.add(full);
    if (words.join('').length >= 4) seenMeta.push({ words, artistNorm, fullNorm: full });
    merged.push(t);
  };

  // 1. Pinned tracks ALWAYS come first in exact pinned order and are strictly protected
  const sortedPinned = [...pinned].sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0));
  for (const t of sortedPinned) pushUnique(knownById.get(t.id) || t);

  const prevSet = new Set(previousTrackIds.filter(Boolean));
  const isPreviouslyShown = (t: Track): boolean => {
    if (prevSet.has(t.id)) return true;
    const vid = extractSeedYtId(t);
    return Boolean(vid && prevSet.has(vid));
  };

  // 2. Fetch fresh related tracks from YouTube Music when fetchRemote=true
  let relatedFresh: Track[] = [];
  if (fetchRemote && merged.length < MAX_SPEED_DIAL) {
    const seedPoolRaw = [
      ...sortedPinned,
      ...recentlyPlayed.slice(0, 12),
      ...favorites.slice(0, 12),
      ...offlineTracks.slice(0, 12),
      ...trendingTracks.slice(0, 8),
    ].filter((t) => t && t.title && !isPreviewTrack(t));

    // Deduplicate seed pool by normalized title so we pick genuinely diverse seeds
    const seedCandidates: Track[] = [];
    const seenSeedKeys = new Set<string>();
    for (const s of seedPoolRaw) {
      const k = extractSeedYtId(s) || normTitleKey(s) || s.id;
      if (!k || seenSeedKeys.has(k)) continue;
      seenSeedKeys.add(k);
      seedCandidates.push(s);
    }

    if (seedCandidates.length > 0) {
      seedRotationCursor = (seedRotationCursor + 1) % seedCandidates.length;
      const rotated = [
        ...seedCandidates.slice(seedRotationCursor),
        ...seedCandidates.slice(0, seedRotationCursor),
      ];
      const chosenSeeds = shuffleArray(rotated.slice(0, Math.min(10, rotated.length))).slice(0, 4);

      const batches = await Promise.all(
        chosenSeeds.map(async (seed) => {
          const vid = extractSeedYtId(seed);
          if (vid) {
            const rel = await fetchYouTubeRelatedTracks(vid, 14);
            if (rel.length > 0) return shuffleArray(rel);
          }
          const cleanT = cleanTrackTitle(seed.title || '').trim();
          const cleanA = isPlaceholderArtist(seed.artist) ? '' : String(seed.artist || '').trim();
          const q = `${cleanA} ${cleanT}`.trim();
          if (q.length >= 2) {
            const res = await searchYouTubeMusicAPI(q, 8).catch(() => ({ tracks: [] as Track[] }));
            return shuffleArray(res?.tracks || []);
          }
          return [] as Track[];
        }),
      );

      // Interleave batches round-robin so every seed contributes evenly across pages
      const maxLen = batches.reduce((m, b) => Math.max(m, b.length), 0);
      for (let i = 0; i < maxLen; i++) {
        for (const b of batches) {
          if (b[i]) relatedFresh.push(b[i]);
        }
      }
    }
  }

  // Push fresh related tracks (excluding previously shown non-pinned songs first)
  for (const t of relatedFresh) {
    if (!isPreviouslyShown(t)) pushUnique(t);
  }
  for (const t of relatedFresh) {
    pushUnique(t);
  }

  // 3. Offline / library backfill (rotated/shuffled when fetchRemote=true so offline refreshes also vary)
  const localPoolRaw: Track[] = [
    ...recentlyPlayed,
    ...topStatTracks,
    ...favorites,
    ...offlineTracks,
    ...trendingTracks,
  ];
  const localPool = fetchRemote ? shuffleArray(localPoolRaw) : localPoolRaw;

  // Prefer library tracks not in the previous Speed Dial batch first
  for (const t of localPool) {
    if (!isPreviouslyShown(t)) pushUnique(t);
  }
  // Fill any remaining slots so there are never blank tiles
  for (const t of localPool) {
    pushUnique(t);
  }

  if (merged.length > 0) {
    await saveCachedSpeedDial(merged, scopeUid);
  }
  return merged;
}
