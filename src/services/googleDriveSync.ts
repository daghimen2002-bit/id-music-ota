import type { PersistedState, Playlist, Track } from '../types';
import {
  refreshSession,
  saveCloudSession,
  stripDeviceLocalTrackForCloud,
  type CloudSession,
  type CustomLyricsMetaEntry,
} from './cloudSync';
import {
  getCanonicalLyricsKeys,
  normalizeTrackKey,
  type CloudLrcEntry,
  type CloudOffsetEntry,
} from './lyrics';
import type { ListeningStats } from './listeningStats';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GOOGLE_DRIVE_CLIENT_ID = '126148816930-0juniq9sv050hqa1bsf71hlcvamictpg.apps.googleusercontent.com';
export const GOOGLE_DRIVE_REDIRECT_URI = 'https://daghimen2002-bit.github.io/id-music-updates/ota/v3/drive-callback.html';
export const DRIVE_ROOT_FOLDER_NAME = 'ID Music Cloud';
export const SYNC_STATE_FILENAME = 'sync-state.json';
export const LYRICS_DB_FILENAME = 'lyrics-db.json';

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export type DriveSyncStatusCode =
  | 'ok'
  | 'needs_drive_auth'
  | 'auth_expired'
  | 'drive_api_disabled'
  | 'insufficient_scope'
  | 'quota_exceeded'
  | 'network_error'
  | 'error';

export interface DriveApiErrorInfo {
  status: DriveSyncStatusCode;
  httpStatus?: number;
  messageEn: string;
  messageAr: string;
}

export interface SyncStateV3 {
  schemaVersion: 3;
  updatedAt: number;
  pinnedSpeedDial: { tracks: Track[]; updatedAt: number };
  speedDialOrder?: { tracks: Track[]; updatedAt: number };
  recentlyPlayed: { tracks: Track[]; updatedAt: number };
  trackCatalog: Record<string, Track & { updatedAt: number }>;
  libraryTabOrder: { order: string[]; updatedAt: number };
  favorites: { tracks: Track[]; updatedAt: number };
  playlists: { items: Playlist[]; updatedAt: number };
  searchHistory?: { queries: string[]; tracks: Track[]; updatedAt: number };
  listeningStats?: { stats: ListeningStats; updatedAt: number };
  removedRecentlyPlayed?: Record<string, number>;
  deletedTracks?: Record<string, number>;
  hiddenHomeIds?: string[];
}

export interface LyricsDbEntry {
  text: string;
  rawSynced?: string;
  plain?: string;
  src?: string;
  title?: string;
  artist?: string;
  youtubeVideoId?: string;
  driveAudioFileId?: string;
  titleNorm?: string;
  artistNorm?: string;
  offsetSec?: number;
  updatedAt: number;
  deleted?: boolean;
}

export interface LyricsDbV3 {
  schemaVersion: 3;
  updatedAt: number;
  entries: Record<string, LyricsDbEntry>;
  offsets?: Record<string, CloudOffsetEntry>;
}

export function parseDriveError(httpStatus: number, bodyText: string): DriveApiErrorInfo {
  const low = (bodyText || '').toLowerCase();
  if (httpStatus === 401) {
    return {
      status: 'auth_expired',
      httpStatus,
      messageEn: 'Google Drive session expired. Tap Grant Drive Access to reconnect.',
      messageAr: 'انتهت صلاحية جلسة Google Drive — اضغط «تفعيل صلاحية Google Drive» لإعادة الربط.',
    };
  }
  if (
    httpStatus === 403 &&
    (low.includes('accessnotconfigured') ||
      low.includes('has not been used in project') ||
      low.includes('api has not been used') ||
      low.includes('it is disabled'))
  ) {
    return {
      status: 'drive_api_disabled',
      httpStatus,
      messageEn: 'Google Drive API is disabled in Google Cloud Console. Enable drive.googleapis.com and retry.',
      messageAr: 'واجهة Google Drive API غير مفعّلة في Google Cloud Console — يرجى تفعيلها والمحاولة مجدداً.',
    };
  }
  if (
    httpStatus === 403 &&
    (low.includes('insufficientpermissions') ||
      low.includes('insufficient_scope') ||
      low.includes('insufficient authentication scopes') ||
      low.includes('request had insufficient authentication scopes'))
  ) {
    return {
      status: 'insufficient_scope',
      httpStatus,
      messageEn: 'Missing Google Drive (drive.file) permission. Tap Grant Drive Access.',
      messageAr: 'صلاحية Google Drive (drive.file) غير مفعّلة — اضغط «تفعيل صلاحية Google Drive».',
    };
  }
  if (
    httpStatus === 429 ||
    (httpStatus === 403 && (low.includes('quota') || low.includes('ratelimit') || low.includes('storagequotaexceeded')))
  ) {
    return {
      status: 'quota_exceeded',
      httpStatus,
      messageEn: 'Google Drive quota or rate limit reached. Please try again shortly.',
      messageAr: 'تم الوصول إلى حد المساحة أو الطلبات في Google Drive — حاول مجدداً بعد قليل.',
    };
  }
  return {
    status: 'error',
    httpStatus,
    messageEn: `Google Drive error (HTTP ${httpStatus})`,
    messageAr: `خطأ في Google Drive (HTTP ${httpStatus})`,
  };
}

export function buildDriveOAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state?: string;
  loginHint?: string;
  useTokenFlow?: boolean;
}): string {
  const combinedScopes = `openid email profile ${DRIVE_SCOPE}`;
  const qs = [
    `client_id=${encodeURIComponent(params.clientId)}`,
    `redirect_uri=${encodeURIComponent(params.redirectUri)}`,
    `response_type=${params.useTokenFlow ? 'token' : 'code'}`,
    `scope=${encodeURIComponent(combinedScopes)}`,
    `include_granted_scopes=true`,
    ...(params.useTokenFlow ? ['prompt=select_account consent'] : ['access_type=offline', 'prompt=consent']),
    ...(params.loginHint ? [`login_hint=${encodeURIComponent(params.loginHint)}`] : []),
    ...(params.state ? [`state=${encodeURIComponent(params.state)}`] : []),
  ];
  return `https://accounts.google.com/o/oauth2/v2/auth?${qs.join('&')}`;
}

export async function fetchGoogleUserInfo(accessToken: string): Promise<{
  sub?: string;
  email?: string;
  name?: string;
  picture?: string;
} | null> {
  if (!accessToken) return null;
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json && typeof json === 'object' ? json : null;
  } catch {
    return null;
  }
}

export async function exchangeDriveOAuthCode(params: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier?: string;
  clientSecret?: string;
}): Promise<{ accessToken: string; refreshToken?: string; expiresIn: number }> {
  const pairs: string[] = [
    `code=${encodeURIComponent(params.code)}`,
    `client_id=${encodeURIComponent(params.clientId)}`,
    `redirect_uri=${encodeURIComponent(params.redirectUri)}`,
    `grant_type=authorization_code`,
  ];
  if (params.codeVerifier) pairs.push(`code_verifier=${encodeURIComponent(params.codeVerifier)}`);
  if (params.clientSecret) pairs.push(`client_secret=${encodeURIComponent(params.clientSecret)}`);

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: pairs.join('&'),
  });
  const json = await res.json();
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || `OAuth code exchange failed (${res.status})`);
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresIn: typeof json.expires_in === 'number' ? json.expires_in : 3600,
  };
}

export async function refreshDriveTokenIfNeeded(
  session: CloudSession,
  forceRefresh = false,
): Promise<{ session: CloudSession; accessToken: string | null; error?: DriveApiErrorInfo }> {
  if (!session.driveAccessToken && !session.driveRefreshToken && !session.refreshToken) {
    return {
      session,
      accessToken: null,
      error: {
        status: 'needs_drive_auth',
        messageEn: 'Google Drive permission is not connected yet.',
        messageAr: 'صلاحية Google Drive غير مفعّلة بعد — اضغط «تفعيل صلاحية Google Drive».',
      },
    };
  }

  const expiresAt = session.driveTokenExpiresAt || 0;
  const stillValid =
    !forceRefresh &&
    Boolean(session.driveAccessToken) &&
    (expiresAt === 0 || expiresAt > Date.now() + 60_000);
  if (stillValid && session.driveAccessToken) {
    return { session, accessToken: session.driveAccessToken };
  }

  // 1. Try Google OAuth refresh_token directly if clientId + driveRefreshToken are available
  if (session.driveRefreshToken && session.driveClientId) {
    try {
      const body = [
        `client_id=${encodeURIComponent(session.driveClientId)}`,
        `refresh_token=${encodeURIComponent(session.driveRefreshToken)}`,
        `grant_type=refresh_token`,
      ].join('&');
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      if (res.ok) {
        const json = await res.json();
        if (json.access_token) {
          const updated: CloudSession = {
            ...session,
            driveAccessToken: json.access_token,
            driveTokenExpiresAt: Date.now() + (Number(json.expires_in) || 3600) * 1000,
            driveScopeGranted: true,
          };
          await saveCloudSession(updated);
          return { session: updated, accessToken: updated.driveAccessToken || null };
        }
      }
    } catch {}
  }

  // 2. Try backend refreshSession in case id-music-sync returns a fresh driveAccessToken
  if (session.refreshToken) {
    const refreshed = await refreshSession(session);
    if (refreshed?.driveAccessToken) {
      return { session: refreshed, accessToken: refreshed.driveAccessToken };
    }
  }

  if (session.driveAccessToken && !forceRefresh) {
    return { session, accessToken: session.driveAccessToken };
  }

  return {
    session,
    accessToken: null,
    error: {
      status: session.driveAccessToken ? 'auth_expired' : 'needs_drive_auth',
      messageEn: session.driveAccessToken
        ? 'Google Drive token expired. Tap Grant Drive Access to reconnect.'
        : 'Google Drive permission required. Tap Grant Drive Access.',
      messageAr: session.driveAccessToken
        ? 'انتهت صلاحية رمز Google Drive — اضغط «تفعيل صلاحية Google Drive».'
        : 'يجب تفعيل صلاحية Google Drive لحفظ ملفاتك ومزامنتها.',
    },
  };
}

async function driveFetch(
  session: CloudSession,
  url: string,
  init: RequestInit = {},
): Promise<{ session: CloudSession; res?: Response; error?: DriveApiErrorInfo }> {
  const tokRes = await refreshDriveTokenIfNeeded(session, false);
  let cur = tokRes.session;
  if (!tokRes.accessToken) {
    return { session: cur, error: tokRes.error };
  }

  const doCall = (token: string) =>
    fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });

  try {
    let res = await doCall(tokRes.accessToken);
    if (res.status === 401) {
      const refRes = await refreshDriveTokenIfNeeded(cur, true);
      cur = refRes.session;
      if (!refRes.accessToken) {
        return { session: cur, error: refRes.error || parseDriveError(401, '') };
      }
      res = await doCall(refRes.accessToken);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { session: cur, res, error: parseDriveError(res.status, text) };
    }
    return { session: cur, res };
  } catch (e: any) {
    return {
      session: cur,
      error: {
        status: 'network_error',
        messageEn: e?.message || 'Network error reaching Google Drive',
        messageAr: e?.message || 'تعذّر الاتصال بـ Google Drive — تحقّق من الإنترنت',
      },
    };
  }
}

async function findDriveItem(
  session: CloudSession,
  name: string,
  mimeType: string | null,
  parentId?: string,
): Promise<{ session: CloudSession; fileId?: string; error?: DriveApiErrorInfo }> {
  const clauses = [`name = '${name.replace(/'/g, "\\'")}'`, 'trashed = false'];
  if (mimeType) clauses.push(`mimeType = '${mimeType}'`);
  if (parentId) clauses.push(`'${parentId}' in parents`);
  const q = encodeURIComponent(clauses.join(' and '));
  const url = `${DRIVE_FILES_API}?q=${q}&fields=files(id,name,modifiedTime)&pageSize=5&spaces=drive`;
  const r = await driveFetch(session, url, { method: 'GET' });
  if (r.error || !r.res) return { session: r.session, error: r.error };
  const json = await r.res.json().catch(() => ({}));
  const first = Array.isArray(json.files) ? json.files[0] : null;
  return { session: r.session, fileId: first?.id };
}

async function createDriveFolder(
  session: CloudSession,
  name: string,
  parentId?: string,
): Promise<{ session: CloudSession; folderId?: string; error?: DriveApiErrorInfo }> {
  const meta: Record<string, any> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) meta.parents = [parentId];
  const r = await driveFetch(session, `${DRIVE_FILES_API}?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(meta),
  });
  if (r.error || !r.res) return { session: r.session, error: r.error };
  const json = await r.res.json().catch(() => ({}));
  return { session: r.session, folderId: json.id };
}

export async function ensureDriveFolderStructure(
  session: CloudSession,
): Promise<{
  session: CloudSession;
  rootId?: string;
  error?: DriveApiErrorInfo;
}> {
  let cur = session;
  let rootId = cur.driveFolderId;

  if (rootId) {
    const chk = await driveFetch(cur, `${DRIVE_FILES_API}/${rootId}?fields=id,trashed`, { method: 'GET' });
    cur = chk.session;
    if (chk.error) {
      if (chk.error.httpStatus === 404) {
        rootId = undefined;
      } else {
        return { session: cur, error: chk.error };
      }
    } else if (chk.res) {
      const j = await chk.res.json().catch(() => ({}));
      if (j.trashed) rootId = undefined;
    }
  }

  if (!rootId) {
    const found = await findDriveItem(cur, DRIVE_ROOT_FOLDER_NAME, 'application/vnd.google-apps.folder');
    cur = found.session;
    if (found.error) return { session: cur, error: found.error };
    rootId = found.fileId;
  }

  if (!rootId) {
    const created = await createDriveFolder(cur, DRIVE_ROOT_FOLDER_NAME);
    cur = created.session;
    if (created.error || !created.folderId) return { session: cur, error: created.error };
    rootId = created.folderId;
  }

  if (cur.driveFolderId !== rootId || !cur.driveScopeGranted) {
    cur = {
      ...cur,
      driveFolderId: rootId,
      driveScopeGranted: true,
    };
    await saveCloudSession(cur);
  }

  return { session: cur, rootId };
}

async function readDriveJsonFile<T>(
  session: CloudSession,
  filename: string,
  parentId: string,
): Promise<{ session: CloudSession; fileId?: string; data: T | null; error?: DriveApiErrorInfo }> {
  const found = await findDriveItem(session, filename, null, parentId);
  let cur = found.session;
  if (found.error) return { session: cur, data: null, error: found.error };
  if (!found.fileId) return { session: cur, data: null };

  const dl = await driveFetch(cur, `${DRIVE_FILES_API}/${found.fileId}?alt=media`, { method: 'GET' });
  cur = dl.session;
  if (dl.error || !dl.res) return { session: cur, fileId: found.fileId, data: null, error: dl.error };
  try {
    const json = (await dl.res.json()) as T;
    return { session: cur, fileId: found.fileId, data: json };
  } catch {
    return { session: cur, fileId: found.fileId, data: null };
  }
}

async function writeDriveJsonFile(
  session: CloudSession,
  filename: string,
  parentId: string,
  payload: unknown,
  existingFileId?: string,
): Promise<{ session: CloudSession; fileId?: string; error?: DriveApiErrorInfo }> {
  let cur = session;
  let fileId = existingFileId;
  if (!fileId) {
    const found = await findDriveItem(cur, filename, null, parentId);
    cur = found.session;
    if (found.error) return { session: cur, error: found.error };
    fileId = found.fileId;
  }

  const jsonBody = JSON.stringify(payload);
  if (fileId) {
    const r = await driveFetch(cur, `${DRIVE_UPLOAD_API}/${fileId}?uploadType=media`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: jsonBody,
    });
    if (r.error || !r.res) return { session: r.session, fileId, error: r.error };
    return { session: r.session, fileId };
  }

  const boundary = `idmusic_boundary_${Date.now()}`;
  const metadata = JSON.stringify({
    name: filename,
    parents: [parentId],
    mimeType: 'application/json',
  });
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${jsonBody}\r\n` +
    `--${boundary}--`;

  const r = await driveFetch(cur, `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: multipartBody,
  });
  if (r.error || !r.res) return { session: r.session, error: r.error };
  const created = await r.res.json().catch(() => ({}));
  return { session: r.session, fileId: created.id };
}

let lastDrivePullCache: {
  at: number;
  uid?: string;
  syncState: SyncStateV3 | null;
  lyricsDb: LyricsDbV3 | null;
  syncStateFileId?: string;
  lyricsDbFileId?: string;
} | null = null;

export async function pullDriveSyncFiles(session: CloudSession): Promise<{
  session: CloudSession;
  syncState: SyncStateV3 | null;
  lyricsDb: LyricsDbV3 | null;
  syncStateFileId?: string;
  lyricsDbFileId?: string;
  error?: DriveApiErrorInfo;
}> {
  const folder = await ensureDriveFolderStructure(session);
  let cur = folder.session;
  if (folder.error || !folder.rootId) {
    return { session: cur, syncState: null, lyricsDb: null, error: folder.error };
  }

  const ss = await readDriveJsonFile<SyncStateV3>(cur, SYNC_STATE_FILENAME, folder.rootId);
  cur = ss.session;
  if (ss.error) {
    return { session: cur, syncState: null, lyricsDb: null, error: ss.error };
  }

  const ld = await readDriveJsonFile<LyricsDbV3>(cur, LYRICS_DB_FILENAME, folder.rootId);
  cur = ld.session;
  if (ld.error) {
    return { session: cur, syncState: ss.data, lyricsDb: null, syncStateFileId: ss.fileId, error: ld.error };
  }

  lastDrivePullCache = {
    at: Date.now(),
    uid: cur.uid,
    syncState: ss.data,
    lyricsDb: ld.data,
    syncStateFileId: ss.fileId,
    lyricsDbFileId: ld.fileId,
  };

  return {
    session: cur,
    syncState: ss.data,
    lyricsDb: ld.data,
    syncStateFileId: ss.fileId,
    lyricsDbFileId: ld.fileId,
  };
}

export async function pushDriveSyncFiles(
  session: CloudSession,
  syncState: SyncStateV3,
  lyricsDb: LyricsDbV3,
  ids?: { syncStateFileId?: string; lyricsDbFileId?: string },
): Promise<{
  session: CloudSession;
  syncStateFileId?: string;
  lyricsDbFileId?: string;
  error?: DriveApiErrorInfo;
}> {
  const folder = await ensureDriveFolderStructure(session);
  let cur = folder.session;
  if (folder.error || !folder.rootId) {
    return { session: cur, error: folder.error };
  }

  // STRICT DATA SAFETY: Never overwrite non-empty remote lyrics-db.json or sync-state.json with empty local data
  const canReusePull =
    lastDrivePullCache &&
    lastDrivePullCache.uid === cur.uid &&
    Date.now() - lastDrivePullCache.at < 60_000;
  const remoteCheck = canReusePull
    ? {
        session: cur,
        syncState: lastDrivePullCache!.syncState,
        lyricsDb: lastDrivePullCache!.lyricsDb,
        syncStateFileId: lastDrivePullCache!.syncStateFileId,
        lyricsDbFileId: lastDrivePullCache!.lyricsDbFileId,
        error: undefined,
      }
    : await pullDriveSyncFiles(cur);
  cur = remoteCheck.session;
  if (remoteCheck.error) {
    return { session: cur, error: remoteCheck.error };
  }

  let finalSyncState = syncState;
  if (remoteCheck.syncState) {
    const r = remoteCheck.syncState;
    const localHasPins = (syncState.pinnedSpeedDial?.tracks?.length || 0) > 0;
    const remoteHasPins = (r.pinnedSpeedDial?.tracks?.length || 0) > 0;
    const mergedCatalog: Record<string, Track & { updatedAt: number }> = { ...(r.trackCatalog || {}) };
    for (const [k, v] of Object.entries(syncState.trackCatalog || {})) {
      const prev = mergedCatalog[k];
      if (!prev || (v.updatedAt || 0) >= (prev.updatedAt || 0)) {
        mergedCatalog[k] = {
          ...(prev || {}),
          ...v,
          driveAudioFileId: v.driveAudioFileId || prev?.driveAudioFileId,
          driveCoverFileId: v.driveCoverFileId || prev?.driveCoverFileId,
        };
      }
    }
    const mergedDeleted: Record<string, number> = { ...(r.deletedTracks || {}) };
    for (const [dk, dts] of Object.entries(syncState.deletedTracks || {})) {
      if (typeof dts === 'number' && dts > (mergedDeleted[dk] || 0)) mergedDeleted[dk] = dts;
    }
    const mergedRemovedRecent: Record<string, number> = { ...(r.removedRecentlyPlayed || {}) };
    for (const [rk, rts] of Object.entries(syncState.removedRecentlyPlayed || {})) {
      if (typeof rts === 'number' && rts > (mergedRemovedRecent[rk] || 0)) mergedRemovedRecent[rk] = rts;
    }
    const mergedHiddenHome = Array.from(new Set([...(r.hiddenHomeIds || []), ...(syncState.hiddenHomeIds || [])]));
    finalSyncState = {
      ...syncState,
      pinnedSpeedDial:
        !localHasPins && remoteHasPins
          ? r.pinnedSpeedDial
          : (r.pinnedSpeedDial?.updatedAt || 0) > (syncState.pinnedSpeedDial?.updatedAt || 0) && remoteHasPins
            ? r.pinnedSpeedDial
            : syncState.pinnedSpeedDial,
      trackCatalog: mergedCatalog,
      deletedTracks: mergedDeleted,
      removedRecentlyPlayed: mergedRemovedRecent,
      hiddenHomeIds: mergedHiddenHome,
    };
  }

  let finalLyricsDb = lyricsDb;
  if (remoteCheck.lyricsDb?.entries) {
    const mergedEntries: Record<string, LyricsDbEntry> = { ...remoteCheck.lyricsDb.entries };
    for (const [k, v] of Object.entries(lyricsDb.entries || {})) {
      const prev = mergedEntries[k];
      if (!prev || (v.updatedAt || 0) >= (prev.updatedAt || 0)) {
        mergedEntries[k] = v;
      }
    }
    finalLyricsDb = {
      ...lyricsDb,
      entries: mergedEntries,
      offsets: { ...(remoteCheck.lyricsDb.offsets || {}), ...(lyricsDb.offsets || {}) },
    };
  }

  const w1 = await writeDriveJsonFile(
    cur,
    SYNC_STATE_FILENAME,
    folder.rootId,
    finalSyncState,
    ids?.syncStateFileId || remoteCheck.syncStateFileId,
  );
  cur = w1.session;
  if (w1.error) return { session: cur, error: w1.error };

  const w2 = await writeDriveJsonFile(
    cur,
    LYRICS_DB_FILENAME,
    folder.rootId,
    finalLyricsDb,
    ids?.lyricsDbFileId || remoteCheck.lyricsDbFileId,
  );
  cur = w2.session;
  if (w2.error) return { session: cur, syncStateFileId: w1.fileId, error: w2.error };

  lastDrivePullCache = {
    at: Date.now(),
    uid: cur.uid,
    syncState: finalSyncState,
    lyricsDb: finalLyricsDb,
    syncStateFileId: w1.fileId,
    lyricsDbFileId: w2.fileId,
  };

  return {
    session: cur,
    syncStateFileId: w1.fileId,
    lyricsDbFileId: w2.fileId,
  };
}


export function buildSyncStateV3(params: {
  state: PersistedState;
  pinnedTracks: Track[];
  pinnedUpdatedAt: number;
  speedDialTracks?: Track[];
  speedDialUpdatedAt?: number;
  listeningStats?: ListeningStats;
  listeningStatsUpdatedAt?: number;
  libraryTabOrder: string[];
  libraryTabOrderUpdatedAt: number;
  recentlyPlayedUpdatedAt: number;
  favoritesUpdatedAt: number;
  playlistsUpdatedAt: number;
}): SyncStateV3 {
  const now = Date.now();
  const trackCatalog: Record<string, Track & { updatedAt: number }> = {};
  const addCatalog = (t: Track, fromOfflineLibrary: boolean) => {
    if (!t?.id) return;
    const clean = stripDeviceLocalTrackForCloud(t);
    const prev = trackCatalog[t.id];
    const isSyncedOffline = fromOfflineLibrary || Boolean(t.syncedFromOtherDevice) || Boolean(prev?.syncedFromOtherDevice);
    trackCatalog[t.id] = {
      ...(prev || {}),
      ...clean,
      ...(isSyncedOffline ? { syncedFromOtherDevice: true } : {}),
      updatedAt: Math.max(prev?.updatedAt || 0, t.addedAt || t.playedAt || t.pinnedAt || now),
    };
  };

  (params.state.offlineTracks || []).forEach((t) => addCatalog(t, true));
  (params.state.syncedLibraryTracks || []).forEach((t) => addCatalog(t, true));
  (params.pinnedTracks || []).forEach((t) => addCatalog(t, false));
  (params.state.recentlyPlayed || []).forEach((t) => addCatalog(t, false));
  (params.state.favorites || []).forEach((t) => addCatalog(t, false));

  return {
    schemaVersion: 3,
    updatedAt: now,
    pinnedSpeedDial: {
      tracks: (params.pinnedTracks || []).slice(0, 27).map(stripDeviceLocalTrackForCloud),
      updatedAt: params.pinnedUpdatedAt || now,
    },
    ...(params.speedDialTracks && params.speedDialTracks.length > 0
      ? {
          speedDialOrder: {
            tracks: params.speedDialTracks.slice(0, 27).map(stripDeviceLocalTrackForCloud),
            updatedAt: params.speedDialUpdatedAt || now,
          },
        }
      : {}),
    recentlyPlayed: {
      tracks: (params.state.recentlyPlayed || []).slice(0, 100).map(stripDeviceLocalTrackForCloud),
      updatedAt: params.recentlyPlayedUpdatedAt || now,
    },
    trackCatalog,
    libraryTabOrder: {
      order: params.libraryTabOrder,
      updatedAt: params.libraryTabOrderUpdatedAt || now,
    },
    favorites: {
      tracks: (params.state.favorites || []).slice(0, 300).map(stripDeviceLocalTrackForCloud),
      updatedAt: params.favoritesUpdatedAt || now,
    },
    playlists: {
      items: (params.state.playlists || []).slice(0, 48).map((p) => ({
        ...p,
        tracks: Array.isArray(p.tracks) ? p.tracks.map(stripDeviceLocalTrackForCloud) : [],
      })),
      updatedAt: params.playlistsUpdatedAt || now,
    },
    searchHistory: {
      queries: (params.state.recentSearches || []).slice(0, 30),
      tracks: (params.state.recentSearchTracks || []).slice(0, 30).map(stripDeviceLocalTrackForCloud),
      updatedAt: now,
    },
    ...(params.listeningStats
      ? {
          listeningStats: {
            stats: params.listeningStats,
            updatedAt: params.listeningStatsUpdatedAt || now,
          },
        }
      : {}),
  };
}

export function buildLyricsDbV3(params: {
  customLyrics: Record<string, string>;
  customLyricsMeta: Record<string, CustomLyricsMetaEntry>;
  lrcEntries: Record<string, CloudLrcEntry>;
  offsets: Record<string, CloudOffsetEntry>;
  tracks?: Track[];
}): LyricsDbV3 {
  const entries: Record<string, LyricsDbEntry> = {};
  const now = Date.now();

  const keyToTrack = new Map<string, Track>();
  for (const t of params.tracks || []) {
    if (!t) continue;
    const keys = new Set<string>([t.id, ...getCanonicalLyricsKeys(t)]);
    const ytId =
      t.youtubeVideoId ||
      (t.externalURL && t.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
      '';
    if (ytId) {
      keys.add(`yt:${ytId}`);
      keys.add(`yt-${ytId}`);
    }
    for (const key of keys) {
      if (!key) continue;
      const existing = keyToTrack.get(key);
      if (!existing || (!existing.youtubeVideoId && ytId)) {
        keyToTrack.set(key, t);
      }
    }
  }

  const resolveIdentityForKey = (
    k: string,
    ...sources: Array<
      | {
          title?: string;
          artist?: string;
          youtubeVideoId?: string;
          driveAudioFileId?: string;
          titleNorm?: string;
          artistNorm?: string;
        }
      | undefined
    >
  ) => {
    const tr = keyToTrack.get(k);
    const fallbackYt =
      k.startsWith('yt:')
        ? k.slice(3)
        : k.startsWith('yt-') && k.length === 14
        ? k.slice(3)
        : undefined;
    const pick = <T,>(getter: (s: any) => T | undefined): T | undefined => {
      for (const s of sources) {
        if (!s) continue;
        const v = getter(s);
        if (v) return v;
      }
      return undefined;
    };
    const title = pick((s) => s.title) || tr?.title;
    const artist = pick((s) => s.artist) || tr?.artist;
    const youtubeVideoId =
      pick((s) => s.youtubeVideoId) ||
      tr?.youtubeVideoId ||
      (tr?.externalURL && tr.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
      fallbackYt;
    const driveAudioFileId = pick((s) => s.driveAudioFileId) || tr?.driveAudioFileId;
    const titleNorm = pick((s) => s.titleNorm) || (title ? normalizeTrackKey(title) : undefined);
    const artistNorm = pick((s) => s.artistNorm) || (artist ? normalizeTrackKey(artist) : undefined);
    return {
      ...(title ? { title } : {}),
      ...(artist ? { artist } : {}),
      ...(youtubeVideoId ? { youtubeVideoId } : {}),
      ...(driveAudioFileId ? { driveAudioFileId } : {}),
      ...(titleNorm ? { titleNorm } : {}),
      ...(artistNorm ? { artistNorm } : {}),
    };
  };

  for (const [k, txt] of Object.entries(params.customLyrics || {})) {
    const m = params.customLyricsMeta?.[k];
    if (m?.deleted) continue;
    if (!txt || !txt.trim()) continue;
    entries[k] = {
      text: txt,
      ...resolveIdentityForKey(k, m),
      src: 'custom',
      updatedAt: m?.updatedAt || now,
    };
  }

  for (const [k, e] of Object.entries(params.lrcEntries || {})) {
    const txt = e.rawSynced || e.plain || '';
    if (!txt) continue;
    const prev = entries[k];
    if (!prev || (e.ts || 0) >= (prev.updatedAt || 0)) {
      entries[k] = {
        text: txt,
        ...(e.rawSynced ? { rawSynced: e.rawSynced } : {}),
        ...(e.plain ? { plain: e.plain } : {}),
        ...(e.src ? { src: e.src } : {}),
        ...resolveIdentityForKey(k, e, prev, params.customLyricsMeta?.[k]),
        updatedAt: Math.max(e.ts || 0, prev?.updatedAt || 0) || now,
      };
    }
  }

  return {
    schemaVersion: 3,
    updatedAt: now,
    entries,
    offsets: params.offsets,
  };
}
