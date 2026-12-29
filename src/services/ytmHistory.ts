import { NativeYouTubeAuth } from './nativeV3';
import type { Track } from '../types';

export interface YouTubeAuthState {
  signedIn: boolean;
  cookieCount: number;
  cookieHeader: string;
  cookies: Record<string, string>;
}

/**
 * Pure-JS SHA-1 for computing Google's SAPISIDHASH authorization header
 * (zero native or third-party crypto dependencies required).
 */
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

export function buildSAPISIDHash(cookies: Record<string, string>, origin = 'https://music.youtube.com'): string {
  const sapisid =
    cookies['SAPISID'] ||
    cookies['__Secure-3PAPISID'] ||
    cookies['__Secure-1PAPISID'] ||
    '';
  if (!sapisid) return '';
  const ts = Math.floor(Date.now() / 1000);
  const digest = sha1Hex(`${ts} ${sapisid} ${origin}`);
  return `SAPISIDHASH ${ts}_${digest}`;
}

export async function getYouTubeMusicAuthState(): Promise<YouTubeAuthState | null> {
  if (!NativeYouTubeAuth?.getYouTubeMusicCookies) return null;
  try {
    const res = await NativeYouTubeAuth.getYouTubeMusicCookies();
    const cookies: Record<string, string> =
      res && res.cookies && typeof res.cookies === 'object' && !Array.isArray(res.cookies)
        ? res.cookies
        : {};
    const cookieHeader = typeof res?.cookieHeader === 'string' ? res.cookieHeader : '';
    const cookieCount = typeof res?.cookieCount === 'number' ? res.cookieCount : Object.keys(cookies).length;
    const signedIn = Boolean(
      res?.signedIn ||
        cookies['SAPISID'] ||
        cookies['__Secure-3PAPISID'] ||
        cookies['SID'],
    );
    return { signedIn, cookieCount, cookieHeader, cookies };
  } catch {
    return null;
  }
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

function extractTrackFromNode(node: any, seen: Set<string>): Track | null {
  if (!node || typeof node !== 'object') return null;

  // Case 1: musicResponsiveListItemRenderer (history & shelf rows)
  const listItem = node.musicResponsiveListItemRenderer;
  if (listItem) {
    const videoId: string =
      listItem?.playlistItemData?.videoId ||
      listItem?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
      listItem?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
      '';
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) return null;
    const title = getRunsText(listItem?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text);
    const subRuns = listItem?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;
    const artist = Array.isArray(subRuns)
      ? String(subRuns[0]?.text || '').trim()
      : getRunsText(listItem?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text);
    const art =
      pickBestThumb(listItem?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails) ||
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

  // Case 2: musicTwoRowItemRenderer (home cards & quick picks)
  const card = node.musicTwoRowItemRenderer;
  if (card) {
    const videoId: string =
      card?.navigationEndpoint?.watchEndpoint?.videoId ||
      card?.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
      '';
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) return null;
    const title = getRunsText(card?.title);
    const subRuns = card?.subtitle?.runs;
    const artist = Array.isArray(subRuns)
      ? String(subRuns[0]?.text || '').trim()
      : getRunsText(card?.subtitle);
    const art =
      pickBestThumb(card?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails) ||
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

async function fetchInnerTubeBrowse(
  browseId: string,
  authHeader: string,
  cookieHeader: string,
  limit = 27,
): Promise<Track[]> {
  try {
    const res = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
        'X-Origin': 'https://music.youtube.com',
        'X-YouTube-Client-Name': '67',
        'X-YouTube-Client-Version': '1.20250101.01.00',
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Authorization: authHeader,
        Cookie: cookieHeader,
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250101.01.00',
            hl: 'en',
            gl: 'US',
          },
        },
        browseId,
      }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const out: Track[] = [];
    const seen = new Set<string>();
    walkCollectTracks(data, out, seen, limit);
    return out;
  } catch {
    return [];
  }
}

export async function fetchYouTubeMusicPersonalTracks(limit = 27): Promise<{
  history: Track[];
  home: Track[];
  signedIn: boolean;
}> {
  const auth = await getYouTubeMusicAuthState();
  if (!auth || !auth.signedIn || !auth.cookieHeader) {
    return { history: [], home: [], signedIn: false };
  }
  const authHeader = buildSAPISIDHash(auth.cookies, 'https://music.youtube.com');
  if (!authHeader) {
    return { history: [], home: [], signedIn: false };
  }
  const [history, home] = await Promise.all([
    fetchInnerTubeBrowse('FEmusic_history', authHeader, auth.cookieHeader, limit),
    fetchInnerTubeBrowse('FEmusic_home', authHeader, auth.cookieHeader, limit),
  ]);
  return { history, home, signedIn: true };
}
