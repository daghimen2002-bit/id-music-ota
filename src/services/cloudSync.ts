import { NativeStorage } from './native';
import type { PersistedState, Track } from '../types';
import { loadCachedYouTubeMusicPersonalTracks } from './ytmHistory';

export const SYNC_BASE_URL = 'https://id-music-sync-624204247249.europe-west2.run.app';
const AUTH_KEY = 'idmusic_cloud_auth_v1';

export interface CloudSession {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  idToken: string;
  refreshToken: string;
  lastSyncedAt?: string;
}

export async function loadCloudSession(): Promise<CloudSession | null> {
  const raw = await NativeStorage.getItem(AUTH_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed?.uid && parsed?.refreshToken ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveCloudSession(session: CloudSession | null): Promise<void> {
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

export function isInternalSyncPlaylist(id?: string): boolean {
  return id === SYNC_OFFLINE_ID || id === SYNC_FOLDERS_ID || id === SYNC_YTM_PERSONAL_ID;
}

export async function pushLibraryToCloud(
  session: CloudSession,
  state: PersistedState,
  ytmPersonalTracks?: Track[],
): Promise<{ session: CloudSession; updatedAt: string } | null> {
  const cloudOffline = (state.offlineTracks || [])
    .filter((t) => {
      const u = (t.downloadURL || t.streamURL || '').trim();
      return /^https?:\/\//i.test(u);
    })
    .slice(0, 120)
    .map((t) => {
      const { localPath: _lp, localFileName: _lf, ...rest } = t;
      return rest;
    });

  // Safe cross-device YouTube Music personal track metadata (NO Google cookies uploaded!)
  const cachedYtm = loadCachedYouTubeMusicPersonalTracks();
  const rawYtmSource: Track[] =
    Array.isArray(ytmPersonalTracks) && ytmPersonalTracks.length > 0
      ? ytmPersonalTracks
      : [...cachedYtm.home, ...cachedYtm.history];
  const seenYtm = new Set<string>();
  const cleanYtmPersonal: Track[] = [];
  for (const t of rawYtmSource) {
    if (!t?.id || seenYtm.has(t.id)) continue;
    seenYtm.add(t.id);
    const { localPath: _lp, localFileName: _lf, ...rest } = t;
    cleanYtmPersonal.push({ ...rest, isOffline: false });
    if (cleanYtmPersonal.length >= 40) break;
  }

  const userPlaylists = (state.playlists || [])
    .filter((p) => !isInternalSyncPlaylist(p.id))
    .slice(0, 48);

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
    ...(cleanYtmPersonal.length > 0
      ? [
          {
            id: SYNC_YTM_PERSONAL_ID,
            name: '__sync_ytm_personal__',
            description: String(Date.now()),
            tracks: cleanYtmPersonal,
          },
        ]
      : []),
  ];

  const payload = {
    favorites: state.favorites.slice(0, 300),
    playlists: playlistsWithSync,
    fileFolders: (state.fileFolders || []).slice(0, 40),
    offlineTracks: cloudOffline,
    recentlyPlayed: state.recentlyPlayed.slice(0, 100),
    recentSearches: state.recentSearches.slice(0, 30),
    customLyrics: state.customLyrics,
    themeStyle: state.themeStyle,
    language: state.language,
    hapticsEnabled: state.hapticsEnabled,
    hapticsIntensity: state.hapticsIntensity,
  };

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
    if (!refreshed) return null;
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
  if (!res.ok) return null;
  const json = await res.json();
  const updated: CloudSession = { ...cur, lastSyncedAt: json.updatedAt };
  await saveCloudSession(updated);
  return { session: updated, updatedAt: json.updatedAt };
}

export async function pullLibraryFromCloud(
  session: CloudSession,
): Promise<{ session: CloudSession; state: Partial<PersistedState> | null; ytmPersonalTracks?: Track[] } | null> {
  let cur = session;
  let res = await fetch(`${SYNC_BASE_URL}/api/sync`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${cur.idToken}` },
  });
  if (res.status === 401) {
    const refreshed = await refreshSession(cur);
    if (!refreshed) return null;
    cur = refreshed;
    res = await fetch(`${SYNC_BASE_URL}/api/sync`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${cur.idToken}` },
    });
  }
  if (!res.ok) return null;
  const json = await res.json();
  const raw = json.state || null;
  if (!raw) return { session: cur, state: null, ytmPersonalTracks: [] };

  const rawPlaylists: any[] = Array.isArray(raw.playlists) ? raw.playlists : [];
  const offEntry = rawPlaylists.find((p) => p?.id === SYNC_OFFLINE_ID);
  const fldEntry = rawPlaylists.find((p) => p?.id === SYNC_FOLDERS_ID);
  const ytmEntry = rawPlaylists.find((p) => p?.id === SYNC_YTM_PERSONAL_ID);
  const cleanPlaylists = rawPlaylists.filter((p) => !isInternalSyncPlaylist(p?.id));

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

  const syncedYtmPersonal: Track[] = Array.isArray(ytmEntry?.tracks) ? ytmEntry.tracks : [];

  return {
    session: cur,
    ytmPersonalTracks: syncedYtmPersonal,
    state: {
      ...raw,
      playlists: cleanPlaylists,
      fileFolders: syncedFolders,
      offlineTracks: syncedOffline,
    },
  };
}
