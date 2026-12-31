import { NativeStorage } from './native';
import { NativeKeychain } from './nativeV3';
import type { PersistedState, Track } from '../types';
import type { CloudLrcEntry, CloudOffsetEntry } from './lyrics';

export const SYNC_BASE_URL = 'https://id-music-sync-624204247249.europe-west2.run.app';
const AUTH_KEY = 'idmusic_cloud_auth_v1';
const KEYCHAIN_DRIVE_TOKENS_KEY = 'idmusic_drive_oauth_tokens_v1';

export interface CloudSession {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  idToken: string;
  refreshToken: string;
  lastSyncedAt?: string;
  driveAccessToken?: string;
  driveRefreshToken?: string;
  driveTokenExpiresAt?: number;
  driveScopeGranted?: boolean;
  driveClientId?: string;
  driveFolderId?: string;
  driveTracksFolderId?: string;
  driveCoversFolderId?: string;
}

export interface CustomLyricsMetaEntry {
  text: string;
  updatedAt: number;
  deleted?: boolean;
  title?: string;
  artist?: string;
  youtubeVideoId?: string;
  driveAudioFileId?: string;
  titleNorm?: string;
  artistNorm?: string;
}

export interface CloudSyncV2Extras {
  syncSchemaVersion?: number;
  customLyricsMeta?: Record<string, CustomLyricsMetaEntry>;
  lrcCacheEntries?: Record<string, CloudLrcEntry>;
  lyricOffsets?: Record<string, CloudOffsetEntry>;
  pinnedSpeedDial?: { tracks: Track[]; updatedAt: number };
  libraryTabOrder?: { order: string[]; updatedAt: number };
  favoritesUpdatedAt?: number;
  playlistsUpdatedAt?: number;
  removedRecentlyPlayed?: Record<string, number>;
}

export type CloudPulledState = Partial<PersistedState> & CloudSyncV2Extras;

export function stripDeviceLocalTrackForCloud(t: Track): Track {
  const { localPath: _lp, localFileName: _lf, filePath: _fp, ...rest } = t as Track & { filePath?: string };
  const ytId =
    rest.youtubeVideoId ||
    (rest.externalURL && rest.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
    '';
  let art = rest.artworkURL;
  if (!art || /^file:\/\//i.test(art) || art.startsWith('/')) {
    const remoteArt = rest.remoteArtworkURL || (rest as any).remoteArtwork || (rest as any).originalArtwork;
    art =
      typeof remoteArt === 'string' && /^https?:\/\//i.test(remoteArt)
        ? remoteArt
        : ytId
          ? `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`
          : undefined;
  }
  const remoteArtworkURL =
    rest.remoteArtworkURL && /^https?:\/\//i.test(rest.remoteArtworkURL)
      ? rest.remoteArtworkURL
      : art && /^https?:\/\//i.test(art)
        ? art
        : undefined;
  return {
    ...rest,
    ...(art ? { artworkURL: art } : { artworkURL: undefined }),
    ...(remoteArtworkURL ? { remoteArtworkURL } : {}),
    isOffline: false,
  };
}

export async function loadCloudSession(): Promise<CloudSession | null> {
  const raw = await NativeStorage.getItem(AUTH_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CloudSession;
    if (NativeKeychain?.getSecret) {
      try {
        const kcRaw = await NativeKeychain.getSecret(KEYCHAIN_DRIVE_TOKENS_KEY);
        if (kcRaw) {
          const kc = JSON.parse(kcRaw);
          if (kc?.driveAccessToken && !parsed.driveAccessToken) parsed.driveAccessToken = kc.driveAccessToken;
          if (kc?.driveRefreshToken && !parsed.driveRefreshToken) parsed.driveRefreshToken = kc.driveRefreshToken;
          if (kc?.driveTokenExpiresAt && !parsed.driveTokenExpiresAt) parsed.driveTokenExpiresAt = kc.driveTokenExpiresAt;
        }
      } catch {}
    }
    return parsed?.uid && (parsed?.refreshToken || parsed?.driveAccessToken || parsed?.driveRefreshToken)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

export async function saveCloudSession(session: CloudSession | null): Promise<void> {
  if (NativeKeychain?.setSecret) {
    try {
      const tokenPayload =
        session && (session.driveAccessToken || session.driveRefreshToken)
          ? JSON.stringify({
              driveAccessToken: session.driveAccessToken || '',
              driveRefreshToken: session.driveRefreshToken || '',
              driveTokenExpiresAt: session.driveTokenExpiresAt || 0,
            })
          : '';
      await NativeKeychain.setSecret(KEYCHAIN_DRIVE_TOKENS_KEY, tokenPayload);
    } catch {}
  }
  await NativeStorage.setItem(AUTH_KEY, session ? JSON.stringify(session) : '');
}

export async function exchangePairingCode(code: string): Promise<CloudSession> {
  const clean = code.replace(/\D/g, '');
  if (clean.length !== 6) throw new Error('Enter the 6-digit code');
  const res = await fetch(`${SYNC_BASE_URL}/api/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: clean }),
  });
  const json = await res.json();
  if (!res.ok || !json.idToken) {
    throw new Error(json.error || 'Invalid or expired code');
  }
  const session: CloudSession = {
    uid: json.uid,
    email: json.email || '',
    displayName: json.displayName || json.email || 'Google User',
    photoURL: json.photoURL || '',
    idToken: json.idToken,
    refreshToken: json.refreshToken || '',
    ...(json.driveAccessToken ? { driveAccessToken: json.driveAccessToken } : {}),
    ...(json.driveRefreshToken ? { driveRefreshToken: json.driveRefreshToken } : {}),
    ...(typeof json.driveExpiresIn === 'number'
      ? { driveTokenExpiresAt: Date.now() + json.driveExpiresIn * 1000 }
      : {}),
    ...(typeof json.driveScopeGranted === 'boolean' ? { driveScopeGranted: json.driveScopeGranted } : {}),
    ...(json.driveClientId ? { driveClientId: json.driveClientId } : {}),
  };
  await saveCloudSession(session);
  return session;
}

export async function refreshSession(session: CloudSession): Promise<CloudSession | null> {
  if (!session.refreshToken) return null;
  try {
    const res = await fetch(`${SYNC_BASE_URL}/api/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json.idToken) return null;
    const updated: CloudSession = {
      ...session,
      idToken: json.idToken,
      refreshToken: json.refreshToken || session.refreshToken,
      ...(json.driveAccessToken ? { driveAccessToken: json.driveAccessToken } : {}),
      ...(json.driveRefreshToken ? { driveRefreshToken: json.driveRefreshToken } : {}),
      ...(typeof json.driveExpiresIn === 'number'
        ? { driveTokenExpiresAt: Date.now() + json.driveExpiresIn * 1000 }
        : {}),
      ...(typeof json.driveScopeGranted === 'boolean' ? { driveScopeGranted: json.driveScopeGranted } : {}),
    };
    await saveCloudSession(updated);
    return updated;
  } catch {
    return null;
  }
}

const SYNC_OFFLINE_ID = '__idmusic_sync_offline_v1__';
const SYNC_FOLDERS_ID = '__idmusic_sync_folders_v1__';
const SYNC_YTM_PERSONAL_ID = '__idmusic_sync_ytm_personal_v1__';
const SYNC_V2_META_ID = '__idmusic_sync_v2_meta__';

export function isInternalSyncPlaylist(id?: string): boolean {
  return (
    id === SYNC_OFFLINE_ID ||
    id === SYNC_FOLDERS_ID ||
    id === SYNC_YTM_PERSONAL_ID ||
    id === SYNC_V2_META_ID
  );
}

export async function pushLibraryToCloud(
  session: CloudSession,
  state: PersistedState,
  v2Extras?: CloudSyncV2Extras,
): Promise<{ session: CloudSession; updatedAt: string; error?: string; authExpired?: boolean } | null> {
  const cloudOffline = (state.offlineTracks || [])
    .filter((t) => {
      const u = (t.downloadURL || t.streamURL || '').trim();
      return /^https?:\/\//i.test(u);
    })
    .slice(0, 120)
    .map(stripDeviceLocalTrackForCloud);

  const userPlaylists = (state.playlists || [])
    .filter((p) => !isInternalSyncPlaylist(p.id))
    .slice(0, 48)
    .map((p) => ({
      ...p,
      tracks: Array.isArray(p.tracks) ? p.tracks.map(stripDeviceLocalTrackForCloud) : [],
    }));

  const normalizedExtras: CloudSyncV2Extras | undefined = v2Extras
    ? {
        ...v2Extras,
        ...(v2Extras.pinnedSpeedDial
          ? {
              pinnedSpeedDial: {
                updatedAt: v2Extras.pinnedSpeedDial.updatedAt,
                tracks: (v2Extras.pinnedSpeedDial.tracks || []).slice(0, 27).map(stripDeviceLocalTrackForCloud),
              },
            }
          : {}),
      }
    : undefined;

  const playlistsWithSync = [
    ...userPlaylists,
    {
      id: SYNC_OFFLINE_ID,
      name: '__sync_offline__',
      description: '',
      tracks: cloudOffline,
    },
    {
      id: SYNC_FOLDERS_ID,
      name: '__sync_folders__',
      description: JSON.stringify((state.fileFolders || []).slice(0, 40)),
      tracks: [],
    },
    ...(normalizedExtras
      ? [
          {
            id: SYNC_V2_META_ID,
            name: '__sync_v2_meta__',
            description: JSON.stringify(normalizedExtras),
            tracks: [],
          },
        ]
      : []),
  ];

  const payload: Record<string, any> = {
    syncSchemaVersion: 2,
    favorites: (state.favorites || []).slice(0, 300).map(stripDeviceLocalTrackForCloud),
    playlists: playlistsWithSync,
    fileFolders: (state.fileFolders || []).slice(0, 40),
    offlineTracks: cloudOffline,
    recentlyPlayed: (state.recentlyPlayed || []).slice(0, 100).map(stripDeviceLocalTrackForCloud),
    recentSearches: (state.recentSearches || []).slice(0, 30),
    customLyrics: state.customLyrics || {},
    themeStyle: state.themeStyle,
    language: state.language,
    hapticsEnabled: state.hapticsEnabled,
    hapticsIntensity: state.hapticsIntensity,
  };

  if (v2Extras) {
    if (v2Extras.customLyricsMeta) payload.customLyricsMeta = v2Extras.customLyricsMeta;
    if (v2Extras.lrcCacheEntries) payload.lrcCacheEntries = v2Extras.lrcCacheEntries;
    if (v2Extras.lyricOffsets) payload.lyricOffsets = v2Extras.lyricOffsets;
    if (v2Extras.pinnedSpeedDial) {
      payload.pinnedSpeedDial = {
        updatedAt: v2Extras.pinnedSpeedDial.updatedAt,
        tracks: (v2Extras.pinnedSpeedDial.tracks || []).slice(0, 27).map(stripDeviceLocalTrackForCloud),
      };
    }
    if (v2Extras.libraryTabOrder) payload.libraryTabOrder = v2Extras.libraryTabOrder;
    if (typeof v2Extras.favoritesUpdatedAt === 'number') payload.favoritesUpdatedAt = v2Extras.favoritesUpdatedAt;
    if (typeof v2Extras.playlistsUpdatedAt === 'number') payload.playlistsUpdatedAt = v2Extras.playlistsUpdatedAt;
    if (v2Extras.removedRecentlyPlayed) payload.removedRecentlyPlayed = v2Extras.removedRecentlyPlayed;
  }

  let cur = session;
  let res = await fetch(`${SYNC_BASE_URL}/api/sync`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cur.idToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (res.status === 401) {
    const refreshed = await refreshSession(cur);
    if (!refreshed) {
      return { session: cur, updatedAt: '', error: 'Google session expired. Please sign in again.', authExpired: true };
    }
    cur = refreshed;
    res = await fetch(`${SYNC_BASE_URL}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cur.idToken}`,
      },
      body: JSON.stringify(payload),
    });
  }
  if (!res.ok) {
    const msg = `HTTP ${res.status}`;
    return { session: cur, updatedAt: '', error: msg, authExpired: res.status === 401 };
  }
  const json = await res.json();
  const updated: CloudSession = { ...cur, lastSyncedAt: json.updatedAt };
  await saveCloudSession(updated);
  return { session: updated, updatedAt: json.updatedAt };
}

export async function pullLibraryFromCloud(
  session: CloudSession,
): Promise<{ session: CloudSession; state: CloudPulledState | null; error?: string; authExpired?: boolean } | null> {
  let cur = session;
  let res = await fetch(`${SYNC_BASE_URL}/api/sync`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${cur.idToken}` },
  });
  if (res.status === 401) {
    const refreshed = await refreshSession(cur);
    if (!refreshed) {
      return { session: cur, state: null, error: 'Google session expired. Please sign in again.', authExpired: true };
    }
    cur = refreshed;
    res = await fetch(`${SYNC_BASE_URL}/api/sync`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${cur.idToken}` },
    });
  }
  if (!res.ok) {
    return { session: cur, state: null, error: `HTTP ${res.status}`, authExpired: res.status === 401 };
  }
  const json = await res.json();
  const raw = json.state || null;
  if (!raw) return { session: cur, state: null };

  const rawPlaylists: any[] = Array.isArray(raw.playlists) ? raw.playlists : [];
  const offEntry = rawPlaylists.find((p) => p?.id === SYNC_OFFLINE_ID);
  const fldEntry = rawPlaylists.find((p) => p?.id === SYNC_FOLDERS_ID);
  const v2MetaEntry = rawPlaylists.find((p) => p?.id === SYNC_V2_META_ID);
  const cleanPlaylists = rawPlaylists.filter((p) => !isInternalSyncPlaylist(p?.id));

  let unpackedV2: CloudSyncV2Extras = {};
  if (typeof v2MetaEntry?.description === 'string' && v2MetaEntry.description) {
    try {
      const parsed = JSON.parse(v2MetaEntry.description);
      if (parsed && typeof parsed === 'object') unpackedV2 = parsed;
    } catch {}
  }

  let syncedFolders = Array.isArray(raw.fileFolders) ? raw.fileFolders : [];
  if (syncedFolders.length === 0 && typeof fldEntry?.description === 'string' && fldEntry.description) {
    try {
      const parsed = JSON.parse(fldEntry.description);
      if (Array.isArray(parsed)) syncedFolders = parsed;
    } catch {}
  }

  const syncedOffline = Array.isArray(raw.offlineTracks) && raw.offlineTracks.length > 0
    ? raw.offlineTracks
    : Array.isArray(offEntry?.tracks)
    ? offEntry.tracks
    : [];

  return {
    session: cur,
    state: {
      ...unpackedV2,
      ...raw,
      pinnedSpeedDial: raw.pinnedSpeedDial || unpackedV2.pinnedSpeedDial,
      customLyricsMeta: raw.customLyricsMeta || unpackedV2.customLyricsMeta,
      lrcCacheEntries: raw.lrcCacheEntries || unpackedV2.lrcCacheEntries,
      lyricOffsets: raw.lyricOffsets || unpackedV2.lyricOffsets,
      libraryTabOrder: raw.libraryTabOrder || unpackedV2.libraryTabOrder,
      removedRecentlyPlayed: raw.removedRecentlyPlayed || unpackedV2.removedRecentlyPlayed,
      playlists: cleanPlaylists,
      fileFolders: syncedFolders,
      offlineTracks: syncedOffline,
    },
  };
}
