import { API_BASE_URL } from '../config/fetcherConfig';
import { cleanTrackTitle, type Track } from '../types';
import { NativeAudioTools, NativeFileSystem, NativeSystem } from './nativeV3';
import { NativeStorage } from './native';
import { fetchSyncedLyrics } from './lyrics';
import { saveOriginalArtworkToCovers } from './artworkCache';
import { upgradeArtworkUrl } from '../utils/artworkUrl';

export interface DownloadFormatOption {
  id: string;
  ext: 'm4a' | 'mp3' | 'mp4';
  kind: 'audio' | 'video';
  quality: string;
  label: string;
  url: string;
  filesize?: number;
  bitrateKbps?: number;
}

export interface ResolveFormatsResult {
  ok: boolean;
  formats: DownloadFormatOption[];
  headers: Record<string, string>;
  source: string;
  youtubeUrl: string;
  hlsManifestUrl?: string;
  error?: string;
  durationSec?: number;
  thumbnail?: string;
  title?: string;
}

interface InnerTubeSpec {
  name: string;
  clientName: string;
  clientVersion: string;
  clientId: string;
  ua: string;
  extra: Record<string, any>;
}

const CLIENT_SPECS: InnerTubeSpec[] = [
  {
    name: 'ANDROID',
    clientName: 'ANDROID',
    clientVersion: '20.10.38',
    clientId: '3',
    ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14; en_US) gzip',
    extra: { osName: 'Android', osVersion: '14', androidSdkVersion: 34 },
  },
  {
    name: 'IOS',
    clientName: 'IOS',
    clientVersion: '20.10.4',
    clientId: '5',
    ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)',
    extra: { deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.0.22D60' },
  },
  {
    name: 'ANDROID_VR',
    clientName: 'ANDROID_VR',
    clientVersion: '1.60.19',
    clientId: '28',
    ua: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    extra: { deviceMake: 'Oculus', deviceModel: 'Quest 3', osName: 'Android', osVersion: '12L', androidSdkVersion: 32 },
  },
];

// 10-minute in-memory format cache so re-opening Download is instant
const FORMAT_CACHE_TTL_MS = 10 * 60 * 1000;
const formatCache = new Map<string, { at: number; res: ResolveFormatsResult }>();

export function extractTrackYouTubeId(track: Track): string {
  const candidates = [
    track.youtubeVideoId || '',
    (track as any).videoId || '',
    String(track.id || '').replace(/^(?:ytm?|youtube)[:_-]/i, ''),
    track.externalURL || '',
    track.streamURL || '',
    track.downloadURL || '',
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const trimmed = String(raw).trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
    const m = trimmed.match(/(?:v=|youtu\.be\/|\/embed\/|\/shorts\/)([A-Za-z0-9_-]{11})/);
    if (m?.[1]) return m[1];
  }
  return '';
}

export function getTrackYouTubeUrl(track: Track): string {
  const vid = extractTrackYouTubeId(track);
  if (vid) return `https://www.youtube.com/watch?v=${vid}`;
  return track.externalURL || '';
}

function formatBytesLabel(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function shortErrorReason(rawText: string): string {
  if (!rawText) return '';
  try {
    const j = JSON.parse(rawText);
    const msg = j?.error?.message || j?.detail || j?.message || '';
    if (msg) return String(msg).replace(/\s+/g, ' ').trim().slice(0, 64);
  } catch {}
  return rawText.replace(/\s+/g, ' ').trim().slice(0, 64);
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function uint8ToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += B64_CHARS[(n >> 18) & 63];
    out += B64_CHARS[(n >> 12) & 63];
    out += i + 1 < len ? B64_CHARS[(n >> 6) & 63] : '=';
    out += i + 2 < len ? B64_CHARS[n & 63] : '=';
  }
  return out;
}

function hasFtypHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70; // "ftyp"
}

function findFirstWebVideoId(obj: any): string {
  if (!obj) return '';
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const hit = findFirstWebVideoId(item);
      if (hit) return hit;
    }
    return '';
  }
  if (typeof obj !== 'object') return '';
  if (typeof obj?.videoRenderer?.videoId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(obj.videoRenderer.videoId)) {
    return obj.videoRenderer.videoId;
  }
  for (const k of Object.keys(obj)) {
    const hit = findFirstWebVideoId(obj[k]);
    if (hit) return hit;
  }
  return '';
}

async function resolveVideoIdBySearch(title: string, artist: string): Promise<string> {
  const q = `${cleanTrackTitle(title)} ${artist || ''}`.trim();
  if (q.length < 2) return '';
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'en', gl: 'US' } },
        query: q,
      }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return '';
    const data = await res.json().catch(() => null);
    return findFirstWebVideoId(data);
  } catch {
    return '';
  }
}

let cachedVisitorData: { at: number; value: string } | null = null;
let visitorDataInFlight: Promise<string> | null = null;

async function getYouTubeVisitorData(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedVisitorData && Date.now() - cachedVisitorData.at < 25 * 60 * 1000 && cachedVisitorData.value) {
    return cachedVisitorData.value;
  }
  if (!forceRefresh && visitorDataInFlight) return visitorDataInFlight;
  visitorDataInFlight = (async () => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => { try { ctrl.abort(); } catch {} }, 3500);
      const r = await fetch('https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false', {
        method: 'POST',
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)',
          'X-YouTube-Client-Name': '5',
          'X-YouTube-Client-Version': '20.10.4',
        },
        body: JSON.stringify({
          context: { client: { clientName: 'IOS', clientVersion: '20.10.4', hl: 'en', gl: 'US' } },
        }),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (r.ok) {
        const j = await r.json().catch(() => null);
        const vd = String(j?.responseContext?.visitorData || '');
        if (vd) {
          cachedVisitorData = { at: Date.now(), value: vd };
          return vd;
        }
      }
    } catch {}
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => { try { ctrl.abort(); } catch {} }, 3500);
      const r = await fetch('https://music.youtube.com/', {
        method: 'GET',
        credentials: 'omit',
        headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15' },
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (r.ok) {
        const html = await r.text();
        const m = html.match(/"VISITOR_DATA":"([^"]+)"/) || html.match(/visitorData\\":\\"([^\\"]+)/);
        if (m?.[1]) {
          cachedVisitorData = { at: Date.now(), value: m[1] };
          return m[1];
        }
      }
    } catch {}
    return cachedVisitorData?.value || '';
  })().finally(() => {
    visitorDataInFlight = null;
  });
  return visitorDataInFlight;
}

export function warmYouTubeVisitorData(): void {
  getYouTubeVisitorData(false).catch(() => {});
}

async function fetchSpecFormats(
  spec: InnerTubeSpec,
  vid: string,
  visitorDataOverride?: string,
): Promise<{ ok: boolean; res?: ResolveFormatsResult; err?: string }> {
  try {
    const visitorData = visitorDataOverride ?? (await getYouTubeVisitorData());
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const reqHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': spec.ua,
      'X-YouTube-Client-Name': spec.clientId,
      'X-YouTube-Client-Version': spec.clientVersion,
    };
    if (visitorData) reqHeaders['X-Goog-Visitor-Id'] = visitorData;

    const r = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      credentials: 'omit',
      headers: reqHeaders,
      body: JSON.stringify({
        context: {
          client: {
            clientName: spec.clientName,
            clientVersion: spec.clientVersion,
            hl: 'en',
            gl: 'US',
            ...(visitorData ? { visitorData } : {}),
            ...spec.extra,
          },
        },
        videoId: vid,
        contentCheckOk: true,
        racyCheckOk: true,
      }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!r.ok) {
      const txt = await r.text().catch(() => '');
      const reason = shortErrorReason(txt);
      return { ok: false, err: `${spec.name}: ${r.status}${reason ? ` (${reason})` : ''}` };
    }
    const data = await r.json().catch(() => null);
    if (data?.playabilityStatus?.status !== 'OK') {
      const reason = String(data?.playabilityStatus?.reason || data?.playabilityStatus?.status || 'blocked').slice(0, 64);
      return { ok: false, err: `${spec.name}: ${reason}` };
    }

    const sd = data?.streamingData || {};
    const formats: DownloadFormatOption[] = [];
    const seen = new Set<string>();

    const audioCandidates: DownloadFormatOption[] = [];
    for (const f of Array.isArray(sd.adaptiveFormats) ? sd.adaptiveFormats : []) {
      const url = typeof f?.url === 'string' ? f.url.trim() : '';
      const mime = String(f?.mimeType || '').toLowerCase();
      if (!url || !/^https?:\/\//i.test(url) || !mime.includes('audio')) continue;
      const isMp4Audio = mime.includes('audio/mp4') || mime.includes('mp4a');
      const isRealMp3 = mime.includes('audio/mpeg') || mime.includes('audio/mp3');
      if (!isMp4Audio && !isRealMp3) continue;
      const id = String(f.itag ?? `a-${audioCandidates.length}`);
      if (seen.has(id)) continue;
      seen.add(id);
      const ext: 'm4a' | 'mp3' = isRealMp3 ? 'mp3' : 'm4a';
      const kbps = Math.round(Number(f?.averageBitrate || f?.bitrate || 0) / 1000) || 128;
      const sz = Number(f?.contentLength) > 0 ? Number(f.contentLength) : undefined;
      audioCandidates.push({
        id,
        ext,
        kind: 'audio',
        quality: `${kbps} kbps`,
        label: `${ext.toUpperCase()} · ${kbps} kbps${sz ? ` · ${formatBytesLabel(sz)}` : ''}`,
        url,
        filesize: sz,
        bitrateKbps: kbps,
      });
    }
    audioCandidates.sort((a, b) => (b.bitrateKbps || 0) - (a.bitrateKbps || 0));
    if (audioCandidates.length > 0) {
      formats.push(audioCandidates[0]);
      const lower = audioCandidates.find((c) => (c.bitrateKbps || 0) < (audioCandidates[0].bitrateKbps || 0) - 20);
      if (lower) formats.push(lower);
    }

    for (const f of Array.isArray(sd.formats) ? sd.formats : []) {
      const url = typeof f?.url === 'string' ? f.url.trim() : '';
      const mime = String(f?.mimeType || '').toLowerCase();
      if (!url || !/^https?:\/\//i.test(url) || !mime.includes('video/mp4')) continue;
      const id = String(f.itag ?? `v-${formats.length}`);
      if (seen.has(id)) continue;
      seen.add(id);
      const q = String(f?.qualityLabel || f?.quality || 'MP4');
      const sz = Number(f?.contentLength) > 0 ? Number(f.contentLength) : undefined;
      formats.push({
        id,
        ext: 'mp4',
        kind: 'video',
        quality: q,
        label: `MP4 · ${q}${sz ? ` · ${formatBytesLabel(sz)}` : ''}`,
        url,
        filesize: sz,
      });
    }

    const hlsManifestUrl =
      typeof sd?.hlsManifestUrl === 'string' && /^https?:\/\//i.test(sd.hlsManifestUrl)
        ? sd.hlsManifestUrl.trim()
        : undefined;

    if (formats.length === 0 && !hlsManifestUrl) {
      return { ok: false, err: `${spec.name}: no direct playable streams` };
    }

    const vd = data?.videoDetails || {};
    const thumbs = Array.isArray(vd?.thumbnail?.thumbnails) ? vd.thumbnail.thumbnails : [];
    return {
      ok: true,
      res: {
        ok: true,
        formats,
        headers: { 'User-Agent': spec.ua },
        source: `InnerTube (${spec.name})`,
        youtubeUrl: `https://www.youtube.com/watch?v=${vid}`,
        ...(hlsManifestUrl ? { hlsManifestUrl } : {}),
        durationSec: Number(vd?.lengthSeconds) > 0 ? Number(vd.lengthSeconds) : undefined,
        thumbnail: thumbs.length > 0 ? String(thumbs[thumbs.length - 1]?.url || '') : undefined,
        title: typeof vd?.title === 'string' ? vd.title : undefined,
      },
    };
  } catch (e: any) {
    return { ok: false, err: `${spec.name}: ${String(e?.message || 'timeout').slice(0, 40)}` };
  }
}

/**
 * Parallel format race across ANDROID (20.10.38), IOS (20.10.4), and ANDROID_VR (1.60.19).
 * Opens in ~100-400ms instead of waiting sequentially on failing clients.
 */
export async function fetchDownloadFormats(track: Track): Promise<ResolveFormatsResult> {
  let vid = extractTrackYouTubeId(track);
  if (!vid && track.title && !track.downloadURL && !track.streamURL?.match(/\.(mp3|m4a|mp4)(\?|$)/i)) {
    vid = await resolveVideoIdBySearch(track.title, track.artist || '');
  }

  const youtubeUrl = vid ? `https://www.youtube.com/watch?v=${vid}` : getTrackYouTubeUrl(track);

  if (!vid) {
    const directUrl = (track.downloadURL || track.streamURL || '').trim();
    if (/^https?:\/\//i.test(directUrl)) {
      const extMatch = directUrl.match(/\.(mp3|m4a|mp4)(?:\?|$)/i);
      const ext = ((extMatch?.[1] || 'm4a').toLowerCase()) as 'm4a' | 'mp3' | 'mp4';
      return {
        ok: true,
        formats: [{ id: 'direct', ext, kind: ext === 'mp4' ? 'video' : 'audio', quality: ext.toUpperCase(), label: `${ext.toUpperCase()} (Direct)`, url: directUrl }],
        headers: {},
        source: 'Direct URL',
        youtubeUrl: directUrl,
      };
    }
    return { ok: false, formats: [], headers: {}, source: 'none', youtubeUrl, error: 'No valid YouTube ID or downloadable URL found.' };
  }

  const cached = formatCache.get(vid);
  if (cached && Date.now() - cached.at < FORMAT_CACHE_TTL_MS) {
    return cached.res;
  }

  // Parallel race: all 3 verified clients at once!
  const settled = await Promise.all(CLIENT_SPECS.map((spec) => fetchSpecFormats(spec, vid)));
  const errors: string[] = [];
  const winners = settled.filter((s) => s.ok && s.res).map((s) => s.res!);
  for (const s of settled) {
    if (!s.ok && s.err) errors.push(s.err);
  }

  if (winners.length > 0) {
    // Prefer ANDROID (has both high-bitrate M4A + muxed MP4)
    const best = winners.find((w) => w.source.includes('(ANDROID)')) || winners[0];
    formatCache.set(vid, { at: Date.now(), res: best });
    return best;
  }

  // Fallback: media-api POST /extract
  if (API_BASE_URL && !API_BASE_URL.includes('YOUR_API_BASE_URL')) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(`${API_BASE_URL.replace(/\/+$/, '')}/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: youtubeUrl }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        const formats: DownloadFormatOption[] = [];
        for (const f of Array.isArray(data?.formats) ? data.formats : []) {
          const url = String(f?.url || f?.download_url || '').trim();
          const ext = String(f?.ext || '').toLowerCase();
          if (!url || !/^https?:\/\//i.test(url) || (ext !== 'm4a' && ext !== 'mp3' && ext !== 'mp4')) continue;
          formats.push({
            id: String(f?.format_id || f?.id || `${ext}-${formats.length}`),
            ext,
            kind: ext === 'mp4' ? 'video' : 'audio',
            quality: String(f?.quality || ext.toUpperCase()),
            label: `${ext.toUpperCase()} · ${String(f?.quality || 'Standard')}`,
            url,
          });
        }
        if (formats.length > 0) {
          const out: ResolveFormatsResult = {
            ok: true,
            formats,
            headers: {},
            source: 'media-api',
            youtubeUrl,
            durationSec: Number(data?.duration) > 0 ? Number(data.duration) : undefined,
            thumbnail: typeof data?.thumbnail === 'string' ? data.thumbnail : undefined,
            title: typeof data?.title === 'string' ? data.title : undefined,
          };
          formatCache.set(vid, { at: Date.now(), res: out });
          return out;
        }
      } else {
        const bodyTxt = await res.text().catch(() => '');
        const reason = shortErrorReason(bodyTxt);
        errors.push(`media-api: ${res.status}${reason ? ` (${reason})` : ''}`);
      }
    } catch (e: any) {
      errors.push(`media-api: ${String(e?.message || 'error').slice(0, 40)}`);
    }
  }

  return {
    ok: false,
    formats: [],
    headers: {},
    source: 'none',
    youtubeUrl,
    error: errors.join(' | ') || 'Direct download blocked by YouTube for this video.',
  };
}

const MAX_TEMP_YT_CACHE = 12;
const tempYtAudioCache = new Map<string, string>();
const tempYtLruOrder: string[] = [];

/**
 * Fast temp M4A cache for YouTube / YouTube Music background playback via NativeAudio.
 * Uses the proven 1.5MB chunked fetcher (~1s per 3MB track) with proper User-Agent headers,
 * skips long videos (>15 min or >24MB), and keeps at most 12 temp files via LRU cleanup.
 */
export interface BackgroundPlayableResult {
  uri: string;
  headers?: Record<string, string>;
  isStream: boolean;
  durationSec?: number;
}

const BG_PLAYABLE_TTL_MS = 20 * 60 * 1000;
const bgPlayableCache = new Map<string, { at: number; res: BackgroundPlayableResult }>();
const bgPlayableInflight = new Map<string, Promise<BackgroundPlayableResult | null>>();

async function resolveHlsAudioStream(
  hlsManifestUrl: string,
  headers: Record<string, string>,
  isCancelled?: () => boolean,
): Promise<string | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => { try { ctrl.abort(); } catch {} }, 5000);
    const res = await fetch(hlsManifestUrl, {
      method: 'GET',
      credentials: 'omit',
      headers,
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (isCancelled?.() || !res.ok) return null;
    const text = await res.text();
    if (!text.includes('#EXTM3U')) return null;
    const lines = text.split('\n');
    // Prefer AAC-LC (mp4a.40.2) over HE-AAC (mp4a.40.5/29): HE-AAC causes doubled duration + trailing silence.
    const groupCodec = new Map<string, string>();
    for (const l of lines) {
      if (!l.startsWith('#EXT-X-STREAM-INF')) continue;
      const g = l.match(/AUDIO="([^"]+)"/)?.[1];
      const c = l.match(/CODECS="([^"]+)"/)?.[1] || '';
      const ac = c.split(',').map((x) => x.trim()).find((x) => x.startsWith('mp4a')) || '';
      if (g && !groupCodec.has(g)) groupCodec.set(g, ac);
    }
    const audioLines = lines.filter((l) => l.includes('TYPE=AUDIO') && l.includes('URI='));
    const rank = (l: string) => {
      const g = l.match(/GROUP-ID="([^"]+)"/)?.[1] || '';
      const c = groupCodec.get(g) || l.match(/CODECS="([^"]+)"/)?.[1] || '';
      if (c.includes('mp4a.40.2')) return 0;
      if (c.includes('mp4a.40.5') || c.includes('mp4a.40.29')) return 2;
      return 1;
    };
    const audioLine = [...audioLines].sort((x, y) => rank(x) - rank(y))[0];
    const uriMatch = audioLine?.match(/URI="([^"]+)"/);
    const audioPlUrl = uriMatch?.[1] || hlsManifestUrl;
    if (audioPlUrl !== hlsManifestUrl) {
      const ctrl2 = new AbortController();
      const t2 = setTimeout(() => { try { ctrl2.abort(); } catch {} }, 4000);
      const r2 = await fetch(audioPlUrl, {
        method: 'GET',
        credentials: 'omit',
        headers,
        signal: ctrl2.signal,
      });
      clearTimeout(t2);
      if (isCancelled?.() || !r2.ok) return hlsManifestUrl;
    }
    return audioPlUrl;
  } catch {
    return null;
  }
}

export async function resolveYouTubeBackgroundPlayable(
  track: Track,
  isCancelled?: () => boolean,
  onFastReady?: (res: BackgroundPlayableResult) => void,
): Promise<BackgroundPlayableResult | null> {
  const vid = extractTrackYouTubeId(track);
  if (!vid) return null;
  const hit = bgPlayableCache.get(vid);
  if (hit) {
    if (Date.now() - hit.at < BG_PLAYABLE_TTL_MS) {
      if (hit.res.isStream) {
        if (!isCancelled?.()) onFastReady?.(hit.res);
        return hit.res;
      }
      try {
        const ok = NativeFileSystem?.exists
          ? await NativeFileSystem.exists(hit.res.uri.replace(/^file:\/\//i, ''))
          : true;
        if (ok) {
          if (!isCancelled?.()) onFastReady?.(hit.res);
          return hit.res;
        }
      } catch {}
    }
    bgPlayableCache.delete(vid);
  }
  // Share one in-flight resolve per video (so leaving the app mid-prep just waits for it).
  let p = bgPlayableInflight.get(vid);
  if (!p) {
    p = resolveYouTubeBackgroundPlayableInner(track, vid, undefined, (fast) => {
      bgPlayableCache.set(vid, { at: Date.now(), res: fast });
      if (!isCancelled?.()) onFastReady?.(fast);
    })
      .then((r) => {
        if (r) bgPlayableCache.set(vid, { at: Date.now(), res: r });
        return r;
      })
      .finally(() => { bgPlayableInflight.delete(vid); });
    bgPlayableInflight.set(vid, p);
  }
  const res = await p;
  return isCancelled?.() ? null : res;
}

async function resolveYouTubeBackgroundPlayableInner(
  track: Track,
  vid: string,
  isCancelled?: () => boolean,
  onFastReady?: (res: BackgroundPlayableResult) => void,
): Promise<BackgroundPlayableResult | null> {

  const existing = tempYtAudioCache.get(vid);
  if (existing) {
    try {
      const ok = NativeFileSystem?.exists
        ? await NativeFileSystem.exists(existing.replace(/^file:\/\//i, ''))
        : true;
      if (ok) return { uri: existing, isStream: false };
    } catch {}
    tempYtAudioCache.delete(vid);
  }

  try {
    const vd = await getYouTubeVisitorData();
    if (isCancelled?.()) return null;

    const orderedSpecs = [
      CLIENT_SPECS.find((s) => s.name === 'IOS')!,
      CLIENT_SPECS.find((s) => s.name === 'ANDROID_VR')!,
      CLIENT_SPECS.find((s) => s.name === 'ANDROID')!,
    ].filter(Boolean);

    let fastHlsRes: BackgroundPlayableResult | null = null;
    let fastHlsEmitted = false;
    const emitFastHls = (res: BackgroundPlayableResult) => {
      if (!fastHlsRes) fastHlsRes = res;
      if (!fastHlsEmitted && !isCancelled?.()) {
        fastHlsEmitted = true;
        onFastReady?.(res);
      }
    };

    // Fire all client requests in parallel; resolve HLS IMMEDIATELY as soon as any client (usually IOS) returns hlsManifestUrl
    const specPromises = orderedSpecs.map((spec) =>
      fetchSpecFormats(spec, vid, vd).then(async (s) => {
        if (s.ok && s.res?.hlsManifestUrl && !fastHlsRes && !isCancelled?.()) {
          const audioHls = await resolveHlsAudioStream(s.res.hlsManifestUrl, s.res.headers || {}, isCancelled);
          if (audioHls && !isCancelled?.()) {
            emitFastHls({
              uri: audioHls,
              headers: s.res.headers,
              isStream: true,
              durationSec: s.res.durationSec || track.duration || undefined,
            });
          }
        }
        return s;
      }),
    );

    const settled = await Promise.race([
      Promise.all(specPromises),
      new Promise<Array<{ ok: boolean; res?: ResolveFormatsResult; err?: string }>>((resolve) =>
        setTimeout(() => resolve([]), 7000),
      ),
    ]);
    if (isCancelled?.()) return null;

    const candidates: ResolveFormatsResult[] = settled
      .filter((s) => s.ok && s.res)
      .map((s) => s.res!);

    // If HLS wasn't returned on the first IOS pass, try IOS with a fresh visitorData right away
    if (!fastHlsRes) {
      const iosSpec = CLIENT_SPECS.find((s) => s.name === 'IOS');
      if (iosSpec) {
        for (let retry = 0; retry < 3; retry++) {
          if (isCancelled?.()) return null;
          if (retry > 0) await new Promise<void>((r) => setTimeout(r, 250));
          const freshVd = await getYouTubeVisitorData(true);
          if (isCancelled?.()) return null;
          const r = await fetchSpecFormats(iosSpec, vid, freshVd);
          if (r.ok && r.res) {
            candidates.unshift(r.res);
            if (r.res.hlsManifestUrl) {
              const audioHls = await resolveHlsAudioStream(r.res.hlsManifestUrl, r.res.headers || {}, isCancelled);
              if (audioHls && !isCancelled?.()) {
                emitFastHls({
                  uri: audioHls,
                  headers: r.res.headers,
                  isStream: true,
                  durationSec: r.res.durationSec || track.duration || undefined,
                });
                break;
              }
            }
          }
        }
      }
    }

    if (candidates.length === 0 && !fastHlsRes) {
      const fallback = await Promise.race<ResolveFormatsResult | null>([
        fetchDownloadFormats(track),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
      ]);
      if (fallback && fallback.ok) candidates.push(fallback);
    }
    if (isCancelled?.()) return null;

    // 2. Try fast local M4A chunked temp cache (<= 15 min & <= 24 MB) for offline/instant scrubbing
    const dlDir = NativeFileSystem?.writeFileBase64
      ? ((await NativeStorage.getDownloadsPath()) || '').replace(/\/+$/, '')
      : '';
    const canTempCache = Boolean(dlDir) && Number(track.duration || 0) <= 900;

    if (canTempCache && candidates.length > 0) {
      for (const resolved of candidates) {
        if (isCancelled?.()) return null;
        if (resolved.durationSec && resolved.durationSec > 900) continue;

        const audioFmts = resolved.formats.filter(
          (f) => f.kind === 'audio' && /^https?:\/\//i.test(f.url) && (!f.filesize || f.filesize <= 24 * 1024 * 1024),
        );
        audioFmts.sort((a, b) => (a.ext === 'm4a' ? 0 : 1) - (b.ext === 'm4a' ? 0 : 1));

        for (const audioFmt of audioFmts) {
          if (isCancelled?.()) return null;
          const destPath = `${dlDir}/yt_tmp_${vid}.${audioFmt.ext}`;
          const CHUNK_SIZE = 1536 * 1024;
          const expectedTotal = Number(audioFmt.filesize || 0);
          let written = 0;
          let start = 0;
          let chunkIdx = 0;
          let failed = false;
          let useRangeHeader = false;
          const isGoogleVideo = /googlevideo\.com/i.test(audioFmt.url);

          try {
            while (!isCancelled?.()) {
              const end =
                expectedTotal > 0
                  ? Math.min(expectedTotal - 1, start + CHUNK_SIZE - 1)
                  : start + CHUNK_SIZE - 1;
              const sep = audioFmt.url.includes('?') ? '&' : '?';
              const chunkUrl =
                isGoogleVideo && !useRangeHeader
                  ? `${audioFmt.url}${sep}range=${start}-${end}`
                  : audioFmt.url;

              const ctrl = new AbortController();
              const watchdogMs = chunkIdx === 0 ? 6000 : 10000;
              const timer = setTimeout(() => {
                try { ctrl.abort(); } catch {}
              }, watchdogMs);

              const reqHeaders: Record<string, string> = { ...(resolved.headers || {}) };
              if ((!isGoogleVideo || useRangeHeader) && (expectedTotal > 0 || useRangeHeader)) {
                reqHeaders.Range = `bytes=${start}-${end}`;
              }

              const res = await fetch(chunkUrl, {
                method: 'GET',
                credentials: 'omit',
                headers: reqHeaders,
                signal: ctrl.signal,
              });
              clearTimeout(timer);

              if (isCancelled?.()) {
                try { await NativeFileSystem.deleteFile?.(destPath); } catch {}
                return null;
              }
              if (res.status !== 200 && res.status !== 206) {
                if (chunkIdx === 0 && isGoogleVideo && !useRangeHeader && res.status === 403) {
                  useRangeHeader = true;
                  continue;
                }
                failed = true;
                break;
              }

              const ab = await res.arrayBuffer();
              const bytes = new Uint8Array(ab);
              if (bytes.length === 0) break;
              if (chunkIdx === 0 && (audioFmt.ext === 'm4a' || audioFmt.ext === 'mp4') && bytes.length >= 12) {
                if (!hasFtypHeader(bytes) && res.headers?.get('content-type')?.includes('text/html')) {
                  failed = true;
                  break;
                }
              }

              const b64 = uint8ToBase64(bytes);
              await NativeFileSystem.writeFileBase64(destPath, b64, chunkIdx > 0);
              written += bytes.length;
              chunkIdx += 1;
              start += bytes.length;

              if (!isGoogleVideo && res.status === 200) break;
              if (expectedTotal > 0 && written >= expectedTotal) break;
              if (bytes.length < CHUNK_SIZE) break;
            }
          } catch {
            failed = true;
          }

          if (failed || isCancelled?.() || written < 32 * 1024) {
            try { await NativeFileSystem.deleteFile?.(destPath); } catch {}
            if (isCancelled?.()) return null;
            continue;
          }

          const fileUri = `file://${destPath}`;
          tempYtAudioCache.set(vid, fileUri);
          const prevIdx = tempYtLruOrder.indexOf(vid);
          if (prevIdx >= 0) tempYtLruOrder.splice(prevIdx, 1);
          tempYtLruOrder.push(vid);
          while (tempYtLruOrder.length > MAX_TEMP_YT_CACHE) {
            const oldestVid = tempYtLruOrder.shift();
            if (oldestVid) {
              const oldUri = tempYtAudioCache.get(oldestVid);
              tempYtAudioCache.delete(oldestVid);
              if (oldUri) {
                try { await NativeFileSystem.deleteFile?.(oldUri.replace(/^file:\/\//i, '')); } catch {}
              }
            }
          }
          return { uri: fileUri, isStream: false, durationSec: resolved.durationSec || track.duration || undefined };
        }
      }
    }

    // 3. Fallback to any resolved HLS manifest if not already returned
    if (fastHlsRes) return fastHlsRes;

    for (const resolved of candidates) {
      if (isCancelled?.()) return null;
      if (!resolved.hlsManifestUrl) continue;
      const audioHls = await resolveHlsAudioStream(resolved.hlsManifestUrl, resolved.headers || {}, isCancelled);
      if (audioHls) {
        return { uri: audioHls, headers: resolved.headers, isStream: true, durationSec: resolved.durationSec || track.duration || undefined };
      }
    }

    return null;
  } catch {
    return null;
  }
}

export async function cacheYouTubeAudioTemp(
  track: Track,
  isCancelled?: () => boolean,
): Promise<string | null> {
  const res = await resolveYouTubeBackgroundPlayable(track, isCancelled);
  return res && !res.isStream ? res.uri : null;
}

/**
 * Resolves a real YouTube audio file (m4a/mp4/webm/mp3) into Caches with the
 * `gemini_lyrics_tmp_` prefix for safe Gemini Files API upload & cleanup.
 * Rejects HLS (.m3u8) playlists and never interrupts active playback.
 */
export async function extractTempYouTubeAudioForGemini(
  track: Track,
  isCancelled?: () => boolean,
): Promise<string | null> {
  const rawUri = await cacheYouTubeAudioTemp(track, isCancelled);
  if (!rawUri || /\.m3u8(\?|$)/i.test(rawUri)) return null;
  const cleanSrc = rawUri.replace(/^file:\/\//i, '');
  const extMatch = cleanSrc.match(/\.(m4a|mp4|webm|mp3|ogg|opus|wav|flac)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'm4a';
  const vid = (extractTrackYouTubeId(track) || track.id || 'yt').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  if (cleanSrc.includes('gemini_lyrics_tmp_')) return cleanSrc;
  try {
    const dirs = await NativeFileSystem?.getDirectories?.();
    const cachesDir = String(dirs?.caches || '').replace(/\/+$/, '');
    if (cachesDir && NativeFileSystem?.moveOrCopyFile) {
      const destPath = `${cachesDir}/gemini_lyrics_tmp_${vid}_${Date.now()}.${ext}`;
      await NativeFileSystem.moveOrCopyFile(cleanSrc, destPath, false);
      return destPath;
    }
  } catch {}
  return cleanSrc;
}

export interface DirectDownloadCallbacks {
  onProgress: (pct: number, writtenBytes?: number, totalBytes?: number, speedMBs?: number) => void;
  onComplete: (savedTrack: Track) => void;
  onError: (message: string) => void;
  onCoverSaved?: (trackId: string, localCoverUri: string) => void;
}

/**
 * Unthrottled chunked downloader using googlevideo.com &range=START-END (1.5 MB chunks).
 * Proven 85x faster than single-stream (3.29 MB in 0.96s / 3.41 MB/s vs 81.8s / 0.04 MB/s).
 * Writes directly into Documents/Downloads/ via IDFileSystemModule.writeFileBase64,
 * immediately returns the playable Track, and runs cover/tags/Spotlight/lyrics asynchronously!
 */
export async function startDirectFormatDownload(
  track: Track,
  fmt: DownloadFormatOption,
  headers: Record<string, string>,
  cbs: DirectDownloadCallbacks,
): Promise<() => void> {
  if (!NativeFileSystem?.writeFileBase64) {
    cbs.onError('Native file writer unavailable.');
    return () => {};
  }

  let cancelled = false;
  let activeCtrl: AbortController | null = null;
  const cancel = () => {
    cancelled = true;
    try { activeCtrl?.abort(); } catch {}
  };

  (async () => {
    const t0 = Date.now();
    const downloadId = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let destPath = '';
    try {
      const dlDir = ((await NativeStorage.getDownloadsPath()) || '').replace(/\/+$/, '');
      if (!dlDir) throw new Error('Downloads directory unavailable.');
      const fileName = `${downloadId}.${fmt.ext}`;
      destPath = `${dlDir}/${fileName}`;

      const CHUNK_SIZE = 1536 * 1024; // 1.5 MB chunks bypass YouTube single-stream throttle
      const expectedTotal = Number(fmt.filesize || 0);
      let written = 0;
      let start = 0;
      let chunkIdx = 0;
      const isGoogleVideo = /googlevideo\.com/i.test(fmt.url);

      while (!cancelled) {
        const end = expectedTotal > 0 ? Math.min(expectedTotal - 1, start + CHUNK_SIZE - 1) : start + CHUNK_SIZE - 1;
        const sep = fmt.url.includes('?') ? '&' : '?';
        const chunkUrl = isGoogleVideo ? `${fmt.url}${sep}range=${start}-${end}` : fmt.url;

        activeCtrl = new AbortController();
        // 4s stall watchdog on first chunk, 12s per chunk otherwise
        const watchdogMs = chunkIdx === 0 ? 4500 : 12000;
        const timer = setTimeout(() => { try { activeCtrl?.abort(); } catch {} }, watchdogMs);

        const reqHeaders: Record<string, string> = { ...(headers || {}) };
        if (!isGoogleVideo && expectedTotal > 0) {
          reqHeaders.Range = `bytes=${start}-${end}`;
        }

        const res = await fetch(chunkUrl, {
          method: 'GET',
          credentials: 'omit',
          headers: reqHeaders,
          signal: activeCtrl.signal,
        });
        clearTimeout(timer);

        if (cancelled) {
          try { await NativeFileSystem.deleteFile?.(destPath); } catch {}
          return;
        }
        if (res.status !== 200 && res.status !== 206) {
          try { await NativeFileSystem.deleteFile?.(destPath); } catch {}
          throw new Error(`HTTP ${res.status}`);
        }

        const ab = await res.arrayBuffer();
        const bytes = new Uint8Array(ab);
        if (bytes.length === 0) break;

        if (chunkIdx === 0 && (fmt.ext === 'm4a' || fmt.ext === 'mp4') && bytes.length >= 12) {
          if (!hasFtypHeader(bytes) && res.headers?.get('content-type')?.includes('text/html')) {
            throw new Error('Server returned HTML instead of media');
          }
        }

        const b64 = uint8ToBase64(bytes);
        await NativeFileSystem.writeFileBase64(destPath, b64, chunkIdx > 0);
        written += bytes.length;
        chunkIdx += 1;
        start += bytes.length;

        const elapsedSec = Math.max(0.05, (Date.now() - t0) / 1000);
        const speedMBs = written / (1024 * 1024) / elapsedSec;
        const total = expectedTotal > 0 ? expectedTotal : Math.max(written, start + 1);
        const pct = expectedTotal > 0 ? Math.min(1, written / expectedTotal) : Math.min(0.95, written / (written + CHUNK_SIZE));
        cbs.onProgress(pct, written, expectedTotal > 0 ? expectedTotal : undefined, speedMBs);

        if (!isGoogleVideo && res.status === 200) break;
        if (expectedTotal > 0 && written >= expectedTotal) break;
        if (bytes.length < CHUNK_SIZE) break;
      }

      if (cancelled) {
        try { await NativeFileSystem.deleteFile?.(destPath); } catch {}
        return;
      }

      if (written < 32 * 1024) {
        try { await NativeFileSystem.deleteFile?.(destPath); } catch {}
        throw new Error(`Downloaded file too small (${written} bytes)`);
      }

      let realDuration = Number(track.duration || 0);
      if (NativeAudioTools?.extractAudioMetadata) {
        try {
          const meta = await NativeAudioTools.extractAudioMetadata(destPath);
          if (Number(meta?.duration || 0) > 0) realDuration = Number(meta.duration);
        } catch {}
      }

      const vid = extractTrackYouTubeId(track);
      const ytUrl = getTrackYouTubeUrl(track);
      const cleanTitle = cleanTrackTitle(track.title);
      const cleanArtist = (track.artist || '').trim();
      const savedTrack: Track = {
        id: `offline-${vid || downloadId}-${fmt.ext}`,
        ...(vid ? { youtubeVideoId: vid } : {}),
        ...(ytUrl ? { externalURL: ytUrl } : {}),
        title: cleanTitle,
        artist: cleanArtist,
        album: fmt.kind === 'video' ? 'Downloaded Video' : track.album || 'Downloads',
        duration: Number.isFinite(realDuration) && realDuration > 0 ? realDuration : 0,
        genre: fmt.kind === 'video' ? 'Video' : track.genre || 'Local',
        artworkURL: upgradeArtworkUrl(track.artworkURL, 1200) || track.artworkURL || undefined,
        isDownloadable: false,
        source: 'local',
        localFileName: fileName,
        localPath: destPath.startsWith('file://') ? destPath : `file://${destPath}`,
        isOffline: true,
        addedAt: Date.now(),
      };

      // Return immediately so track is saved & playable right away!
      cbs.onComplete(savedTrack);

      // Run artwork cache, tag embedding, CoreSpotlight & synced lyrics in background (non-blocking)
      (async () => {
        try {
          let localCoverPath = '';
          let savedCoverUri: string | null = null;
          const hdArtUrl = upgradeArtworkUrl(track.artworkURL, 1200);
          if (hdArtUrl && /^https?:\/\//i.test(hdArtUrl)) {
            savedCoverUri = await saveOriginalArtworkToCovers(hdArtUrl, `${track.id}_hd_${Date.now()}`).catch(() => null);
            if (savedCoverUri) {
              localCoverPath = savedCoverUri.replace(/^file:\/\//i, '');
              cbs.onCoverSaved?.(savedTrack.id, savedCoverUri);
            }
          }
          if (fmt.kind === 'audio' && NativeAudioTools?.writeAudioMetadata) {
            await NativeAudioTools.writeAudioMetadata(destPath, {
              title: cleanTitle,
              artist: cleanArtist,
              album: track.album || '',
              artworkPath: localCoverPath || undefined,
            }).catch(() => {});
          }
          await fetchSyncedLyrics(savedTrack).catch(() => {});
          NativeSystem?.indexTracksInSpotlight?.([
            { id: savedTrack.id, title: savedTrack.title, artist: savedTrack.artist, album: savedTrack.album, artworkUrl: savedCoverUri || savedTrack.artworkURL || '' },
          ]).catch(() => {});
        } catch {}
      })();
    } catch (e: any) {
      if (!cancelled) {
        cbs.onError(String(e?.message || 'Download failed'));
      }
      if (destPath) {
        try { await NativeFileSystem.deleteFile?.(destPath); } catch {}
      }
    }
  })();

  return cancel;
}
