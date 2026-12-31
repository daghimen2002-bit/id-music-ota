import { type Track } from '../types';
import { FastKV, NativeAudioTools, NativeFileSystem, NativeSystem } from './nativeV3';
import { NativeStorage } from './native';
import { fetchSyncedLyrics, listenAndGetLyrics } from './lyrics';
import { saveOriginalArtworkToCovers } from './artworkCache';
import { upgradeArtworkUrl } from '../utils/artworkUrl';

export type LyricsType = 'synced' | 'plain' | 'none';

export interface TrackAuditState {
  manuallyEdited?: boolean;
  lastAuditAt?: number;
  auditAttempts?: number;
  hasLocalCover?: boolean;
  lyricsType?: LyricsType;
  lowConfidence?: boolean;
}

const AUDIT_STORAGE_KEY = 'idmusic_library_audit_v1';
const COOLDOWN_STEPS_MS = [
  10 * 60 * 1000,      // 10m
  30 * 60 * 1000,      // 30m
  2 * 60 * 60 * 1000,  // 2h
  24 * 60 * 60 * 1000, // 24h
];

let auditCache: Record<string, TrackAuditState> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function withTimeout<T>(promise: Promise<any>, ms: number, fallback: T): Promise<any> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return Promise.race([
    promise.finally(() => { if (timer) clearTimeout(timer); }),
    new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), ms); }),
  ]);
}

async function ensureAuditCache(): Promise<Record<string, TrackAuditState>> {
  if (auditCache) return auditCache;
  try {
    const raw = FastKV.getString(AUDIT_STORAGE_KEY) || (await NativeStorage.getItem(AUDIT_STORAGE_KEY));
    auditCache = raw ? JSON.parse(raw) : {};
    if (raw) FastKV.set(AUDIT_STORAGE_KEY, raw);
  } catch {
    auditCache = {};
  }
  return auditCache || {};
}

function schedulePersistAudit(): void {
  if (!auditCache) return;
  try {
    FastKV.set(AUDIT_STORAGE_KEY, JSON.stringify(auditCache));
  } catch {}
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!auditCache) return;
    NativeStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(auditCache)).catch(() => {});
  }, 500);
}

export async function getTrackAuditState(trackId: string): Promise<TrackAuditState> {
  const map = await ensureAuditCache();
  return map[trackId] || {};
}

export async function updateTrackAuditState(trackId: string, patch: Partial<TrackAuditState>): Promise<void> {
  const map = await ensureAuditCache();
  map[trackId] = { ...(map[trackId] || {}), ...patch };
  schedulePersistAudit();
}

export async function markTrackManuallyEdited(trackId: string): Promise<void> {
  if (!trackId) return;
  await updateTrackAuditState(trackId, { manuallyEdited: true, lowConfidence: false });
}

export async function isTrackManuallyEdited(trackId: string): Promise<boolean> {
  if (!trackId) return false;
  const map = await ensureAuditCache();
  return Boolean(map[trackId]?.manuallyEdited);
}

export async function resetAuditCooldowns(): Promise<void> {
  const map = await ensureAuditCache();
  let changed = false;
  for (const k of Object.keys(map)) {
    if (map[k]?.lastAuditAt) {
      map[k] = { ...map[k], lastAuditAt: 0 };
      changed = true;
    }
  }
  if (changed) schedulePersistAudit();
}

export function isUnnamedTrack(track: Track): boolean {
  const raw = String(track.title || '').trim();
  if (!raw || raw.length < 2) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) return true;
  if (/^(web|local|audio|import|imported|track|voice|recording|dl)[-_ ]?\d+/i.test(raw)) return true;
  if (/^local[-_ ][0-9a-f]{6,}/i.test(raw)) return true;
  if (/^[0-9a-f-]{14,}$/i.test(raw)) return true;
  if (/^\d{5,}$/.test(raw)) return true;
  return false;
}

export function parseCleanFilenameMeta(fileName?: string): { title: string; artist: string } | null {
  if (!fileName) return null;
  const base = fileName.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').trim();
  if (!base || base.length < 4) return null;
  if (/^(web|local|audio|import|imported|track|voice|recording|dl)[-_ ]?\d+/i.test(base)) return null;
  if (/^local[-_ ][0-9a-f]{6,}/i.test(base)) return null;
  if (/^[0-9a-f-]{14,}$/i.test(base)) return null;
  const parts = base.split(/\s+[-–—]\s+/);
  if (parts.length >= 2 && parts[0].trim().length >= 2 && parts[1].trim().length >= 2) {
    return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
  }
  return null;
}

function getCooldownMs(attempts: number): number {
  const idx = Math.max(0, Math.min(COOLDOWN_STEPS_MS.length - 1, attempts - 1));
  return COOLDOWN_STEPS_MS[idx];
}

export async function shouldAuditTrack(track: Track, now: number, force = false): Promise<{
  needed: boolean;
  needsName: boolean;
  needsCover: boolean;
  needsLyricsOrSync: boolean;
  st: TrackAuditState;
}> {
  const st = await getTrackAuditState(track.id);
  const isVideoFile =
    track.genre === 'Video' ||
    Boolean(track.sourceVideoPath) ||
    /\.(mp4|mov|m4v)(\?|$)/i.test(String(track.localPath || track.localFileName || ''));
  if (isVideoFile) {
    return { needed: false, needsName: false, needsCover: false, needsLyricsOrSync: false, st };
  }
  const needsName = !st.manuallyEdited && isUnnamedTrack(track);

  let coverExists = Boolean(track.artworkURL && /^https?:\/\//i.test(track.artworkURL));
  if (track.artworkURL && /^file:\/\//i.test(track.artworkURL)) {
    const rawArt = track.artworkURL.replace(/^file:\/\//i, '');
    try {
      const info: any = await withTimeout(NativeFileSystem?.statFile?.(rawArt) ?? Promise.resolve(null), 1500, null);
      coverExists = Boolean(info?.exists && Number(info?.size || 0) > 512);
    } catch {
      coverExists = false;
    }
  }
  const needsCover = !st.manuallyEdited && !coverExists;
  const needsLyricsOrSync = st.lyricsType !== 'synced';

  if (!needsName && !needsCover && !needsLyricsOrSync) {
    return { needed: false, needsName, needsCover, needsLyricsOrSync, st };
  }

  if (!force && st.lastAuditAt && (st.auditAttempts || 0) > 0) {
    const cooldown = getCooldownMs(st.auditAttempts || 1);
    if (now - st.lastAuditAt < cooldown) {
      return { needed: false, needsName, needsCover, needsLyricsOrSync, st };
    }
  }

  return { needed: true, needsName, needsCover, needsLyricsOrSync, st };
}

// Per-file writeAudioMetadata serializer to prevent atomic replace races
const tagWriteChains = new Map<string, Promise<void>>();
function serializeWriteMetadata(rawPath: string, meta: { title?: string; artist?: string; album?: string; artworkPath?: string }): Promise<void> {
  if (!NativeAudioTools?.writeAudioMetadata || !rawPath) return Promise.resolve();
  const prev = tagWriteChains.get(rawPath) || Promise.resolve();
  const next = prev
    .then(() => withTimeout(NativeAudioTools.writeAudioMetadata!(rawPath, meta).then(() => undefined), 8000, undefined))
    .catch(() => undefined);
  tagWriteChains.set(rawPath, next);
  return next;
}

export interface AuditRunOptions {
  tracks: Track[];
  concurrency?: number;
  force?: boolean;
  onMetaConfirmed: (trackId: string, patch: { title?: string; artist?: string; artworkURL?: string; duration?: number }) => void;
  onLowConfidence?: (track: Track, identified: { title: string; artist: string; coverUrl: string | null }) => void;
  onBatchComplete?: (updatedCount: number, totalCount: number) => void;
}

export async function runLibraryAuditPool(opts: AuditRunOptions): Promise<number> {
  const { tracks, concurrency = 3, force = false, onMetaConfirmed, onLowConfidence, onBatchComplete } = opts;
  if (!Array.isArray(tracks) || tracks.length === 0) return 0;

  const now = Date.now();
  const work: Array<{ track: Track; needsName: boolean; needsCover: boolean; needsLyricsOrSync: boolean; st: TrackAuditState }> = [];
  for (const t of tracks) {
    if (!t?.id) continue;
    const plan = await shouldAuditTrack(t, now, force);
    if (plan.needed) {
      work.push({ track: t, ...plan });
    }
  }
  if (work.length === 0) return 0;

  let cursor = 0;
  let updatedCount = 0;

  const worker = async () => {
    while (cursor < work.length) {
      const idx = cursor++;
      const item = work[idx];
      const track = item.track;
      const rawPath = (track.localPath || '').replace(/^file:\/\//i, '');
      let activeTitle = track.title;
      let activeArtist = track.artist || '';
      let activeArtwork = track.artworkURL || '';
      let activeDuration = Number(track.duration || 0);
      let didUpdate = false;
      let foundCoverUrl = '';

      try {
        // Step 1: Skip Shazam if embedded tags or clean filename already provide valid title/artist
        if (item.needsName) {
          if (rawPath && NativeAudioTools?.extractAudioMetadata) {
            try {
              const meta = await withTimeout(NativeAudioTools.extractAudioMetadata(rawPath), 3000, null);
              if (meta?.duration && Number(meta.duration) > 0) activeDuration = Number(meta.duration);
              const mt = String(meta?.title || '').trim();
              const ma = String(meta?.artist || '').trim();
              if (mt && !isUnnamedTrack({ ...track, title: mt })) {
                activeTitle = mt;
                if (ma) activeArtist = ma;
                didUpdate = true;
              }
            } catch {}
          }

          if (!didUpdate) {
            const parsed = parseCleanFilenameMeta(track.localFileName);
            if (parsed) {
              activeTitle = parsed.title;
              activeArtist = parsed.artist || activeArtist;
              didUpdate = true;
            }
          }

          // Only invoke serialized Shazam when still unnamed!
          if (!didUpdate && rawPath) {
            const resp = await withTimeout(
              listenAndGetLyrics(
                { ...track, duration: activeDuration },
                0,
                { skipLyricsFetch: true, fastMode: true },
              ),
              26000,
              null,
            );
            if (resp?.identified?.title) {
              const idTitle = String(resp.identified.title).trim();
              const idArtist = String(resp.identified.artist || '').trim();
              foundCoverUrl = typeof resp.identified.coverUrl === 'string' ? resp.identified.coverUrl : '';

              if (resp.lowConfidence) {
                await updateTrackAuditState(track.id, {
                  lastAuditAt: Date.now(),
                  auditAttempts: (item.st.auditAttempts || 0) + 1,
                  lowConfidence: true,
                });
                if (onLowConfidence) {
                  onLowConfidence(track, { title: idTitle, artist: idArtist, coverUrl: foundCoverUrl || null });
                }
                continue;
              }

              activeTitle = idTitle;
              if (idArtist) activeArtist = idArtist;
              if (foundCoverUrl && !activeArtwork) activeArtwork = foundCoverUrl;
              didUpdate = true;
            }
          }

          // Progressive save: immediately update UI card as soon as title/artist are confirmed!
          if (didUpdate) {
            onMetaConfirmed(track.id, {
              title: activeTitle,
              artist: activeArtist,
              artworkURL: activeArtwork || undefined,
              duration: activeDuration > 0 ? activeDuration : undefined,
            });
            updatedCount += 1;
          }
        }

        // Step 2: Cache original full-HD artwork to Documents/covers & embed metadata safely in background
        let localCoverPath = '';
        const rawCoverSrc = foundCoverUrl || (activeArtwork && /^https?:\/\//i.test(activeArtwork) ? activeArtwork : '');
        const coverSrc = rawCoverSrc ? upgradeArtworkUrl(rawCoverSrc, 1200) || rawCoverSrc : '';
        if (coverSrc) {
          try {
            const fileUri = await withTimeout(saveOriginalArtworkToCovers(coverSrc, `${track.id}_hd`), 9000, null);
            if (fileUri) {
              localCoverPath = fileUri.replace(/^file:\/\//i, '');
              if (fileUri !== activeArtwork) {
                activeArtwork = fileUri;
                onMetaConfirmed(track.id, { artworkURL: fileUri });
              }
            }
          } catch {}
        }

        if ((didUpdate || localCoverPath) && rawPath) {
          await serializeWriteMetadata(rawPath, {
            title: activeTitle,
            artist: activeArtist,
            album: track.album || '',
            artworkPath: localCoverPath || undefined,
          });
          NativeSystem?.indexTracksInSpotlight?.([
            {
              id: track.id,
              title: activeTitle,
              artist: activeArtist,
              album: track.album || '',
              artworkUrl: activeArtwork || '',
            },
          ]).catch(() => {});
        }

        // Step 3: Fetch / upgrade lyrics (never downgrade synced -> plain, never reset lyricsOffsetMs)
        let nextLyricsType: LyricsType = item.st.lyricsType || 'none';
        if (item.needsLyricsOrSync && !isUnnamedTrack({ ...track, title: activeTitle })) {
          const lyr = await withTimeout(
            fetchSyncedLyrics({ ...track, title: activeTitle, artist: activeArtist, duration: activeDuration }),
            9000,
            null,
          );
          if (lyr?.synced && lyr.synced.length > 0) {
            nextLyricsType = 'synced';
            if (item.st.lyricsType !== 'synced') updatedCount += didUpdate ? 0 : 1;
          } else if (lyr?.plain && lyr.plain.trim().length > 0 && nextLyricsType === 'none') {
            nextLyricsType = 'plain';
          }
        }

        const isComplete =
          !isUnnamedTrack({ ...track, title: activeTitle }) &&
          Boolean(localCoverPath || activeArtwork) &&
          nextLyricsType === 'synced';

        await updateTrackAuditState(track.id, {
          lastAuditAt: Date.now(),
          auditAttempts: isComplete ? 0 : (item.st.auditAttempts || 0) + 1,
          hasLocalCover: Boolean(localCoverPath || (activeArtwork && /^file:\/\//i.test(activeArtwork))),
          lyricsType: nextLyricsType,
          lowConfidence: false,
        });
      } catch {
        await updateTrackAuditState(track.id, {
          lastAuditAt: Date.now(),
          auditAttempts: (item.st.auditAttempts || 0) + 1,
        });
      }
    }
  };

  const poolCount = Math.max(1, Math.min(concurrency, work.length));
  await Promise.all(Array.from({ length: poolCount }, () => worker()));
  if (onBatchComplete) onBatchComplete(updatedCount, work.length);
  return updatedCount;
}
