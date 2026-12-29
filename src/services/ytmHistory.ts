import { FastKV, NativeKeychain, NativeYouTubeAuth } from './nativeV3';
import { NativeStorage } from './native';
import type { Track } from '../types';

const YTM_CACHE_KEY = 'idmusic_ytm_personal_v1';
const YTM_COOKIES_KEY = 'idmusic_ytm_cookies_v1';

export interface YouTubeAuthState {
  signedIn: boolean;
  cookieCount: number;
  cookieHeader: string;
  cookies: Record<string, string>;
  hasSAPISID: boolean;
  has1P: boolean;
  has3P: boolean;
  source: 'native' | 'mmkv' | 'keychain' | 'storage' | 'none';
}

export interface YouTubePersonalResult {
  history: Track[];
  home: Track[];
  signedIn: boolean;
  status: 'ok' | 'expired' | 'signed_out' | 'error';
  httpStatus?: number;
  loggedOut?: boolean;
  reason: string;
  historyCount: number;
  homeCount: number;
}

function sha1Hex(input: string): string {
  const utf8 = unescape(encodeURIComponent(input));
  const msgLen = utf8.length;
  const wordArray: number[] = [];
  for (let i = 0; i < msgLen - 3; i += 4) {
    wordArray.push(
      (utf8.charCodeAt(i) << 24) |
        (utf8.charCodeAt(i + 1) << 16) |
        (utf8.charCodeAt(i + 2) << 8) |
        utf8.charCodeAt(i + 3),
    );
  }
  let rem = 0;
  switch (msgLen % 4) {
    case 0:
      rem = 0x080000000;
      break;
    case 1:
      rem = (utf8.charCodeAt(msgLen - 1) << 24) | 0x0800000;
      break;
    case 2:
      rem = (utf8.charCodeAt(msgLen - 2) << 24) | (utf8.charCodeAt(msgLen - 1) << 16) | 0x08000;
      break;
    case 3:
      rem =
        (utf8.charCodeAt(msgLen - 3) << 24) |
        (utf8.charCodeAt(msgLen - 2) << 16) |
        (utf8.charCodeAt(msgLen - 1) << 8) |
        0x80;
      break;
  }
  wordArray.push(rem);
  while (wordArray.length % 16 !== 14) wordArray.push(0);
  wordArray.push(msgLen >>> 29);
  wordArray.push((msgLen << 3) & 0xffffffff);

  const rol = (v: number, s: number) => (v << s) | (v >>> (32 - s));
  const w = new Array<number>(80);
  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  for (let b = 0; b < wordArray.length; b += 16) {
    for (let i = 0; i < 16; i++) w[i] = wordArray[b + i];
    for (let i = 16; i < 80; i++) w[i] = rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);

    let a = h0;
    let bv = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i++) {
      let f = 0;
      let k = 0;
      if (i < 20) {
        f = (bv & c) | (~bv & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = bv ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (bv & c) | (bv & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = bv ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rol(a, 5) + f + e + k + w[i]) & 0xffffffff;
      e = d;
      d = c;
      c = rol(bv, 30);
      bv = a;
      a = temp;
    }

    h0 = (h0 + a) & 0xffffffff;
    h1 = (h1 + bv) & 0xffffffff;
    h2 = (h2 + c) & 0xffffffff;
    h3 = (h3 + d) & 0xffffffff;
    h4 = (h4 + e) & 0xffffffff;
  }

  return [h0, h1, h2, h3, h4].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

function parseCookieHeaderMap(cookieHeader: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k && v) map[k] = v;
  }
  return map;
}

function buildCleanCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .filter(([k, v]) => Boolean(k && v))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

/**
 * Builds full Google InnerTube Authorization header supporting all 3 schemes:
 * SAPISIDHASH, SAPISID1PHASH, and SAPISID3PHASH (space-separated).
 */
export function buildSAPISIDHash(
  cookies: Record<string, string>,
  cookieHeader = '',
  origin = 'https://music.youtube.com',
): string {
  const parsed = cookieHeader ? { ...parseCookieHeaderMap(cookieHeader), ...cookies } : cookies;
  const ts = Math.floor(Date.now() / 1000);
  const parts: string[] = [];

  const sapisid = parsed['SAPISID'] || '';
  const sapisid1P = parsed['__Secure-1PAPISID'] || '';
  const sapisid3P = parsed['__Secure-3PAPISID'] || '';

  const primary = sapisid || sapisid3P || sapisid1P;
  if (primary) {
    parts.push(`SAPISIDHASH ${ts}_${sha1Hex(`${ts} ${primary} ${origin}`)}`);
  }
  if (sapisid1P) {
    parts.push(`SAPISID1PHASH ${ts}_${sha1Hex(`${ts} ${sapisid1P} ${origin}`)}`);
  }
  if (sapisid3P) {
    parts.push(`SAPISID3PHASH ${ts}_${sha1Hex(`${ts} ${sapisid3P} ${origin}`)}`);
  }
  return parts.join(' ');
}

function normalizeCookieBlob(rawObj: any, source: YouTubeAuthState['source']): YouTubeAuthState | null {
  if (!rawObj) return null;
  const rawCookies: Record<string, string> =
    rawObj.cookies && typeof rawObj.cookies === 'object' && !Array.isArray(rawObj.cookies)
      ? rawObj.cookies
      : {};
  const rawHeader = typeof rawObj.cookieHeader === 'string' ? rawObj.cookieHeader : '';
  const cookies = rawHeader ? { ...parseCookieHeaderMap(rawHeader), ...rawCookies } : rawCookies;
  const cookieHeader = buildCleanCookieHeader(cookies) || rawHeader;
  const cookieCount = Object.keys(cookies).length || (typeof rawObj.cookieCount === 'number' ? rawObj.cookieCount : 0);
  const hasSAPISID = Boolean(cookies['SAPISID']);
  const has1P = Boolean(cookies['__Secure-1PAPISID']);
  const has3P = Boolean(cookies['__Secure-3PAPISID']);
  const signedIn = Boolean(rawObj.signedIn || hasSAPISID || has1P || has3P || cookies['SID']);
  if (!signedIn && cookieCount === 0) return null;
  return { signedIn, cookieCount, cookieHeader, cookies, hasSAPISID, has1P, has3P, source };
}

/**
 * Persist YouTube Music cookies reliably across MMKV + AsyncStorage (NativeStorage) + Keychain.
 */
export async function savePersistedYouTubeMusicCookies(res: any): Promise<void> {
  const norm = normalizeCookieBlob(res, 'native');
  if (!norm || !norm.cookieHeader) return;
  const payload = JSON.stringify({
    signedIn: norm.signedIn,
    cookieCount: norm.cookieCount,
    cookieHeader: norm.cookieHeader,
    cookies: norm.cookies,
    savedAt: Date.now(),
  });
  try { FastKV.set(YTM_COOKIES_KEY, payload); } catch {}
  try { await NativeStorage.setItem(YTM_COOKIES_KEY, payload); } catch {}
  try {
    if (NativeKeychain?.setSecret) {
      await NativeKeychain.setSecret(YTM_COOKIES_KEY, payload);
    }
  } catch {}
}

export async function clearPersistedYouTubeMusicCookies(): Promise<void> {
  try { FastKV.delete(YTM_COOKIES_KEY); } catch {}
  try { await NativeStorage.setItem(YTM_COOKIES_KEY, ''); } catch {}
  try {
    if (NativeKeychain?.deleteSecret) {
      await NativeKeychain.deleteSecret(YTM_COOKIES_KEY);
    }
  } catch {}
}

export async function getYouTubeMusicAuthCandidates(): Promise<YouTubeAuthState[]> {
  const out: YouTubeAuthState[] = [];
  const seenHeaders = new Set<string>();
  const push = (state: YouTubeAuthState | null) => {
    if (!state || !state.signedIn || !state.cookieHeader) return;
    if (!(state.hasSAPISID || state.has1P || state.has3P)) return;
    if (seenHeaders.has(state.cookieHeader)) return;
    seenHeaders.add(state.cookieHeader);
    out.push(state);
  };

  // 1) Known-good verified cookies saved in MMKV first (prevents stale WKWebView rotations from breaking sync)
  try {
    const raw = FastKV.getString(YTM_COOKIES_KEY);
    if (raw) push(normalizeCookieBlob(JSON.parse(raw), 'mmkv'));
  } catch {}

  // 2) Live WKWebView cookie store
  if (NativeYouTubeAuth?.getYouTubeMusicCookies) {
    try {
      const res = await NativeYouTubeAuth.getYouTubeMusicCookies();
      push(normalizeCookieBlob(res, 'native'));
    } catch {}
  }

  // 3) iOS Keychain fallback
  if (NativeKeychain?.getSecret) {
    try {
      const raw = await NativeKeychain.getSecret(YTM_COOKIES_KEY);
      if (raw && typeof raw === 'string') push(normalizeCookieBlob(JSON.parse(raw), 'keychain'));
    } catch {}
  }

  // 4) NativeStorage fallback
  try {
    const raw = await NativeStorage.getItem(YTM_COOKIES_KEY);
    if (raw) push(normalizeCookieBlob(JSON.parse(raw), 'storage'));
  } catch {}

  return out;
}

export async function getYouTubeMusicAuthState(): Promise<YouTubeAuthState | null> {
  const list = await getYouTubeMusicAuthCandidates();
  return list[0] || null;
}

export function loadCachedYouTubeMusicPersonalTracks(): { history: Track[]; home: Track[] } {
  try {
    const raw = FastKV.getString(YTM_CACHE_KEY);
    if (!raw) return { history: [], home: [] };
    const parsed = JSON.parse(raw);
    return {
      history: Array.isArray(parsed?.history) ? parsed.history : [],
      home: Array.isArray(parsed?.home) ? parsed.home : [],
    };
  } catch {
    return { history: [], home: [] };
  }
}

export function saveCachedYouTubeMusicPersonalTracks(history: Track[], home: Track[]): void {
  try {
    FastKV.set(YTM_CACHE_KEY, JSON.stringify({ history: history.slice(0, 27), home: home.slice(0, 27), ts: Date.now() }));
  } catch {}
}

export function clearCachedYouTubeMusicPersonalTracks(): void {
  try {
    FastKV.delete(YTM_CACHE_KEY);
  } catch {}
}

function getRunsText(node: any): string {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText.trim();
  if (Array.isArray(node.runs)) {
    return node.runs.map((r: any) => String(r?.text || '')).join('').trim();
  }
  return '';
}

function pickBestThumb(thumbs: any): string {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  let best = thumbs[thumbs.length - 1];
  for (const t of thumbs) {
    if ((t?.width || 0) >= (best?.width || 0) && typeof t?.url === 'string') {
      best = t;
    }
  }
  return typeof best?.url === 'string' ? best.url : '';
}

function findFirstVideoId(obj: any, depth = 0): string {
  if (!obj || typeof obj !== 'object' || depth > 8) return '';
  if (typeof obj.videoId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(obj.videoId)) {
    return obj.videoId;
  }
  if (obj.watchEndpoint?.videoId && /^[A-Za-z0-9_-]{11}$/.test(obj.watchEndpoint.videoId)) {
    return obj.watchEndpoint.videoId;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const hit = findFirstVideoId(item, depth + 1);
      if (hit) return hit;
    }
    return '';
  }
  for (const key of Object.keys(obj)) {
    if (key === 'thumbnail' || key === 'thumbnails' || key === 'trackingParams') continue;
    const hit = findFirstVideoId(obj[key], depth + 1);
    if (hit) return hit;
  }
  return '';
}

function extractTrackFromNode(node: any, seen: Set<string>): Track | null {
  if (!node || typeof node !== 'object') return null;

  const listItem = node.musicResponsiveListItemRenderer;
  if (listItem) {
    const videoId: string =
      listItem?.playlistItemData?.videoId ||
      listItem?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
      listItem?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
      listItem?.navigationEndpoint?.watchEndpoint?.videoId ||
      listItem?.doubleTapCommand?.watchEndpoint?.videoId ||
      findFirstVideoId(listItem?.flexColumns?.[0]) ||
      findFirstVideoId(listItem?.overlay) ||
      '';
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) return null;
    const title = getRunsText(listItem?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text);
    const subRuns = listItem?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;
    const artist = Array.isArray(subRuns)
      ? String(subRuns[0]?.text || '').trim()
      : getRunsText(listItem?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text);
    const art =
      pickBestThumb(listItem?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails) ||
      pickBestThumb(listItem?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails) ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    if (!title) return null;
    seen.add(videoId);
    return {
      id: `yt-${videoId}`,
      youtubeVideoId: videoId,
      externalURL: `https://music.youtube.com/watch?v=${videoId}`,
      title,
      artist: artist || 'YouTube Music',
      album: 'YouTube Music',
      duration: 0,
      genre: 'YouTube Music',
      artworkURL: art,
      isDownloadable: false,
      source: 'youtube',
    };
  }

  const card = node.musicTwoRowItemRenderer;
  if (card) {
    const videoId: string =
      card?.navigationEndpoint?.watchEndpoint?.videoId ||
      card?.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
      card?.onTap?.watchEndpoint?.videoId ||
      card?.title?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
      '';
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) return null;
    const title = getRunsText(card?.title);
    const subRuns = card?.subtitle?.runs;
    const artist = Array.isArray(subRuns)
      ? String(subRuns[0]?.text || '').trim()
      : getRunsText(card?.subtitle);
    const art =
      pickBestThumb(card?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails) ||
      pickBestThumb(card?.thumbnailRenderer?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails) ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    if (!title) return null;
    seen.add(videoId);
    return {
      id: `yt-${videoId}`,
      youtubeVideoId: videoId,
      externalURL: `https://music.youtube.com/watch?v=${videoId}`,
      title,
      artist: artist || 'YouTube Music',
      album: 'YouTube Music',
      duration: 0,
      genre: 'YouTube Music',
      artworkURL: art,
      isDownloadable: false,
      source: 'youtube',
    };
  }

  const compactVideo = node.videoRenderer || node.compactVideoRenderer;
  if (compactVideo && typeof compactVideo.videoId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(compactVideo.videoId)) {
    const videoId = compactVideo.videoId;
    if (seen.has(videoId)) return null;
    const title = getRunsText(compactVideo.title);
    const artist =
      getRunsText(compactVideo.ownerText) ||
      getRunsText(compactVideo.shortBylineText) ||
      getRunsText(compactVideo.longBylineText) ||
      'YouTube';
    const art =
      pickBestThumb(compactVideo?.thumbnail?.thumbnails) ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    if (!title) return null;
    seen.add(videoId);
    return {
      id: `yt-${videoId}`,
      youtubeVideoId: videoId,
      externalURL: `https://music.youtube.com/watch?v=${videoId}`,
      title,
      artist,
      album: 'YouTube History',
      duration: 0,
      genre: 'YouTube Music',
      artworkURL: art,
      isDownloadable: false,
      source: 'youtube',
    };
  }

  return null;
}

function walkCollectTracks(obj: any, out: Track[], seen: Set<string>, limit: number): void {
  if (!obj || out.length >= limit) return;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      if (out.length >= limit) return;
      walkCollectTracks(item, out, seen, limit);
    }
    return;
  }
  if (typeof obj !== 'object') return;
  const hit = extractTrackFromNode(obj, seen);
  if (hit) {
    out.push(hit);
    return;
  }
  for (const key of Object.keys(obj)) {
    if (out.length >= limit) return;
    walkCollectTracks(obj[key], out, seen, limit);
  }
}

function detectWebRemixLoggedIn(data: any): boolean | undefined {
  const mainFlag = data?.responseContext?.mainAppWebResponseContext?.loggedOut;
  if (mainFlag === true) return false;
  if (mainFlag === false) return true;
  const services = data?.responseContext?.serviceTrackingParams;
  if (Array.isArray(services)) {
    for (const s of services) {
      if (!Array.isArray(s?.params)) continue;
      for (const p of s.params) {
        if (p?.key === 'logged_in' || p?.key === 'yt_li') {
          if (p.value === '1') return true;
          if (p.value === '0') return false;
        }
      }
    }
  }
  return undefined;
}

async function fetchInnerTubeBrowse(
  browseId: string,
  authHeader: string,
  cookieHeader: string,
  limit = 27,
  useMainYouTube = false,
): Promise<{
  tracks: Track[];
  httpStatus: number;
  ok: boolean;
  loggedOut?: boolean;
  loggedInFlag?: boolean;
  rawLen?: number;
  errMsg?: string;
}> {
  const host = useMainYouTube ? 'https://www.youtube.com' : 'https://music.youtube.com';
  const clientName = useMainYouTube ? 'WEB' : 'WEB_REMIX';
  const clientNum = useMainYouTube ? '1' : '67';
  const clientVersion = useMainYouTube ? '2.20250301.01.00' : '1.20250301.01.00';
  try {
    const res = await fetch(`${host}/youtubei/v1/browse?prettyPrint=false`, {
      method: 'POST',
      credentials: 'omit', // CRITICAL on React Native iOS: prevent NSURLSession from overriding manual Cookie header
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache, no-store',
        Pragma: 'no-cache',
        Origin: host,
        Referer: `${host}/`,
        'X-Origin': host,
        'X-Goog-AuthUser': '0',
        'X-Youtube-Bootstrap-Logged-In': 'true',
        'X-YouTube-Client-Name': clientNum,
        'X-YouTube-Client-Version': clientVersion,
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
        Authorization: authHeader,
        Cookie: cookieHeader,
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName,
            clientVersion,
            hl: 'en',
            gl: 'EG',
          },
        },
        browseId,
      }),
    });
    if (!res.ok) {
      return { tracks: [], httpStatus: res.status, ok: false, errMsg: `HTTP ${res.status}` };
    }
    const text = await res.text();
    const data = JSON.parse(text);
    const loggedInFlag = detectWebRemixLoggedIn(data);
    const loggedOut = loggedInFlag === false;
    const out: Track[] = [];
    const seen = new Set<string>();
    walkCollectTracks(data, out, seen, limit);
    return {
      tracks: out,
      httpStatus: res.status,
      ok: true,
      loggedOut,
      loggedInFlag,
      rawLen: text.length,
      errMsg: out.length === 0 ? `0 tracks (len=${text.length})` : undefined,
    };
  } catch (e: any) {
    return { tracks: [], httpStatus: 0, ok: false, errMsg: String(e?.message || 'network error').slice(0, 60) };
  }
}

export async function fetchYouTubeMusicPersonalTracks(limit = 27): Promise<YouTubePersonalResult> {
  const candidates = await getYouTubeMusicAuthCandidates();
  if (candidates.length === 0) {
    return {
      history: [],
      home: [],
      signedIn: false,
      status: 'signed_out',
      reason: 'not signed in',
      historyCount: 0,
      homeCount: 0,
    };
  }

  let lastFail: YouTubePersonalResult | null = null;
  for (const auth of candidates) {
    const flagStr = `src=${auth.source}, c=${auth.cookieCount}`;
    const ytmAuthHeader = buildSAPISIDHash(auth.cookies, auth.cookieHeader, 'https://music.youtube.com');
    if (!ytmAuthHeader) {
      lastFail = {
        history: [],
        home: [],
        signedIn: true,
        status: 'expired',
        reason: `missing SAPISID (${flagStr})`,
        historyCount: 0,
        homeCount: 0,
      };
      continue;
    }

    const [histRes, homeRes] = await Promise.all([
      fetchInnerTubeBrowse('FEmusic_history', ytmAuthHeader, auth.cookieHeader, limit, false),
      fetchInnerTubeBrowse('FEmusic_home', ytmAuthHeader, auth.cookieHeader, limit, false),
    ]);

    const histAuthed = histRes.ok && histRes.loggedOut !== true;
    const homeAuthed = homeRes.ok && homeRes.loggedOut !== true;

    // If BOTH calls failed auth (yt_li=0 or 401/403), try the next saved cookie candidate before giving up!
    if (!histAuthed && !homeAuthed) {
      const li = histRes.loggedInFlag ?? homeRes.loggedInFlag;
      lastFail = {
        history: [],
        home: [],
        signedIn: true,
        status: 'expired',
        httpStatus: histRes.httpStatus || homeRes.httpStatus,
        loggedOut: true,
        reason: `yt_li=${li === false ? '0' : li === true ? '1' : '?'}, HTTP ${histRes.httpStatus || homeRes.httpStatus || '?'} (${flagStr})`,
        historyCount: 0,
        homeCount: 0,
      };
      continue;
    }

    const validHistory = histAuthed ? histRes.tracks : [];
    const validHome = homeAuthed ? homeRes.tracks : [];

    // Fallback chain when FEmusic_history is empty on a genuinely logged-in account (logged_in=1)
    let fallbackTracks: Track[] = [];
    let fallbackTag = '';
    if (validHistory.length === 0) {
      const ytAuthHeader = buildSAPISIDHash(auth.cookies, auth.cookieHeader, 'https://www.youtube.com');
      const [likedRes, ytHistRes] = await Promise.all([
        fetchInnerTubeBrowse('FEmusic_liked_videos', ytmAuthHeader, auth.cookieHeader, limit, false),
        ytAuthHeader
          ? fetchInnerTubeBrowse('FEhistory', ytAuthHeader, auth.cookieHeader, limit, true)
          : Promise.resolve({ tracks: [] as Track[], httpStatus: 0, ok: false, loggedOut: false }),
      ]);
      if (ytHistRes.ok && ytHistRes.loggedOut !== true && ytHistRes.tracks.length > 0) {
        fallbackTracks = ytHistRes.tracks;
        fallbackTag = `${ytHistRes.tracks.length} yt-history`;
      } else if (likedRes.ok && likedRes.loggedOut !== true && likedRes.tracks.length > 0) {
        fallbackTracks = likedRes.tracks;
        fallbackTag = `${likedRes.tracks.length} liked`;
      }
    }

    const effectiveHistory = validHistory.length > 0 ? validHistory : fallbackTracks;
    if (effectiveHistory.length > 0 || validHome.length > 0) {
      saveCachedYouTubeMusicPersonalTracks(effectiveHistory, validHome);
      // Persist this VERIFIED working cookie candidate so future cold starts stay logged in reliably!
      savePersistedYouTubeMusicCookies({
        signedIn: true,
        cookieCount: auth.cookieCount,
        cookieHeader: auth.cookieHeader,
        cookies: auth.cookies,
      }).catch(() => {});
    }
    const histLabel = validHistory.length > 0 ? `${validHistory.length} history` : fallbackTag || '0 history';
    const liVal = histRes.loggedInFlag === true || homeRes.loggedInFlag === true ? '1' : '?';
    return {
      history: effectiveHistory,
      home: validHome,
      signedIn: true,
      status: 'ok',
      httpStatus: histRes.httpStatus || homeRes.httpStatus,
      loggedOut: false,
      reason: `${histLabel}, ${validHome.length} home (li=${liVal}, ${flagStr})`,
      historyCount: effectiveHistory.length,
      homeCount: validHome.length,
    };
  }

  // If every candidate returned yt_li=0, keep any cached tracks visible so Home never flashes empty!
  return (
    lastFail || {
      history: [],
      home: [],
      signedIn: true,
      status: 'expired',
      reason: 'all cookie candidates rejected',
      historyCount: 0,
      homeCount: 0,
    }
  );
}
