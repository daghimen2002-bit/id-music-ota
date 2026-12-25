import { NativeStorage } from './native';
import type { PersistedState } from '../types';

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

async function refreshSession(session: CloudSession): Promise<CloudSession | null> {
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

export async function pushLibraryToCloud(
  session: CloudSession,
  state: PersistedState,
): Promise<{ session: CloudSession; updatedAt: string } | null> {
  const payload = {
    favorites: state.favorites.slice(0, 300),
    playlists: state.playlists.slice(0, 50),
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
): Promise<{ session: CloudSession; state: Partial<PersistedState> | null } | null> {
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
  return { session: cur, state: json.state || null };
}
