import { API_BASE_URL } from '../config/fetcherConfig';
import { cleanTrackTitle, type Track } from '../types';
import { BgDownloadEvents, NativeAudioTools, NativeBackgroundDownload, NativeSystem } from './nativeV3';
import { fetchSyncedLyrics } from './lyrics';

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

// Live-verified YouTube InnerTube player specs (20.10.x / ANDROID_VR 1.60.19 / VISIONOS 0.1)
// Note: Older 19.45.x clients return HTTP 400 "Precondition check failed."
const CLIENT_SPECS: InnerTubeSpec[] = [
  {
    name: 'ANDROID_VR',
    clientName: 'ANDROID_VR',
    clientVersion: '1.60.19',
    clientId: '28',
    ua: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    extra: {
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      osName: 'Android',
      osVersion: '12L',
      androidSdkVersion: 32,
    },
  },
  {
    name: 'ANDROID',
    clientName: 'ANDROID',
    clientVersion: '20.10.38',
    clientId: '3',
    ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14; en_US) gzip',
    extra: {
      osName: 'Android',
      osVersion: '14',
      androidSdkVersion: 34,
    },
  },
  {
    name: 'IOS',
    clientName: 'IOS',
    clientVersion: '20.10.4',
    clientId: '5',
    ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)',
    extra: {
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '18.3.0.22D60',
    },
  },
  {
    name: 'VISIONOS',
    clientName: 'VISIONOS',
    clientVersion: '0.1',
    clientId: '101',
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
    extra: {},
  },
];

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

function findFirstVideoId(obj: any): string {
  if (!obj) return '';
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const hit = findFirstVideoId(item);
      if (hit) return hit;
    }
    return '';
  }
  if (typeof obj !== 'object') return '';
  const cand =
    obj?.videoRenderer?.videoId ||
    obj?.musicResponsiveListItemRenderer?.playlistItemData?.videoId ||
    obj?.watchEndpoint?.videoId;
  if (typeof cand === 'string' && /^[A-Za-z0-9_-]{11}$/.test(cand)) return cand;
  for (const k of Object.keys(obj)) {
    const hit = findFirstVideoId(obj[k]);
    if (hit) return hit;
  }
  return '';
}

async function resolveVideoIdBySearch(title: string, artist: string): Promise<string> {
  const q = `${cleanTrackTitle(title)} ${artist || ''}`.trim();
  if (q.length < 2) return '';
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
        'X-YouTube-Client-Name': '67',
        'X-YouTube-Client-Version': '1.20250101.01.00',
      },
      body: JSON.stringify({
        context: {
          client: { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', hl: 'en', gl: 'US' },
        },
        query: q,
        params: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D',
      }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return '';
    const data = await res.json().catch(() => null);
    return findFirstVideoId(data);
  } catch {
    return '';
  }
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

async function probeUrlOk(url: string, headers: Record<string, string>): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    return res.status === 200 || res.status === 206;
  } catch {
    return false;
  }
}

/**
 * Resolves genuinely available, playable download formats for a track:
 * - Audio: M4A (best native iOS audio), MP3 ONLY if a genuine MP3 stream is returned (never fake .mp3!)
 * - Video: Muxed MP4 with audio ONLY (360p / 720p / etc.)
 */
export async function fetchDownloadFormats(track: Track): Promise<ResolveFormatsResult> {
  let vid = extractTrackYouTubeId(track);

  // If no valid 11-char videoId is present, try resolving via YouTube Music search once
  if (!vid && track.title && !track.downloadURL && !track.streamURL?.match(/\.(mp3|m4a|mp4)(\?|$)/i)) {
    vid = await resolveVideoIdBySearch(track.title, track.artist || '');
  }

  const youtubeUrl = vid ? `https://www.youtube.com/watch?v=${vid}` : getTrackYouTubeUrl(track);

  // Non-YouTube direct audio/video tracks
  if (!vid) {
    const directUrl = (track.downloadURL || track.streamURL || '').trim();
    if (/^https?:\/\//i.test(directUrl)) {
      const extMatch = directUrl.match(/\.(mp3|m4a|mp4)(?:\?|$)/i);
      const ext = ((extMatch?.[1] || 'm4a').toLowerCase()) as 'm4a' | 'mp3' | 'mp4';
      return {
        ok: true,
        formats: [
          {
            id: 'direct',
            ext,
            kind: ext === 'mp4' ? 'video' : 'audio',
            quality: ext.toUpperCase(),
            label: `${ext.toUpperCase()} (Direct)`,
            url: directUrl,
          },
        ],
        headers: {},
        source: 'Direct URL',
        youtubeUrl: directUrl,
      };
    }
    return {
      ok: false,
      formats: [],
      headers: {},
      source: 'none',
      youtubeUrl,
      error: 'No valid YouTube ID or downloadable URL found.',
    };
  }

  const errors: string[] = [];

  // 1) Try on-device YouTube InnerTube with live-verified 20.10.x / ANDROID_VR / VISIONOS specs
  //    (intentionally NO web Cookie / SAPISIDHASH sent to mobile clients)
  for (const spec of CLIENT_SPECS) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': spec.ua,
          'X-YouTube-Client-Name': spec.clientId,
          'X-YouTube-Client-Version': spec.clientVersion,
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: spec.clientName,
              clientVersion: spec.clientVersion,
              hl: 'en',
              gl: 'US',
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
      if (!res.ok) {
        const bodyTxt = await res.text().catch(() => '');
        const reason = shortErrorReason(bodyTxt);
        errors.push(`${spec.name}: ${res.status}${reason ? ` (${reason})` : ''}`);
        continue;
      }
      const data = await res.json().catch(() => null);
      if (data?.playabilityStatus?.status !== 'OK') {
        const reason = String(data?.playabilityStatus?.reason || data?.playabilityStatus?.status || 'blocked').slice(0, 64);
        errors.push(`${spec.name}: ${reason}`);
        continue;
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

      // Muxed MP4 video+audio ONLY (never video-only silent adaptive tracks)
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

      if (formats.length === 0) {
        errors.push(`${spec.name}: no direct playable streams`);
        continue;
      }

      const headers: Record<string, string> = { 'User-Agent': spec.ua };
      const reachable = await probeUrlOk(formats[0].url, headers);
      if (!reachable) {
        errors.push(`${spec.name}: stream unreachable (403)`);
        continue;
      }

      const vd = data?.videoDetails || {};
      const thumbs = Array.isArray(vd?.thumbnail?.thumbnails) ? vd.thumbnail.thumbnails : [];
      return {
        ok: true,
        formats,
        headers,
        source: `InnerTube (${spec.name})`,
        youtubeUrl,
        durationSec: Number(vd?.lengthSeconds) > 0 ? Number(vd.lengthSeconds) : undefined,
        thumbnail: thumbs.length > 0 ? String(thumbs[thumbs.length - 1]?.url || '') : undefined,
        title: typeof vd?.title === 'string' ? vd.title : undefined,
      };
    } catch (e: any) {
      errors.push(`${spec.name}: ${String(e?.message || 'error').slice(0, 40)}`);
    }
  }

  // 2) Fallback: media-api POST /extract (shows actual short reason e.g. 429 Too Many Requests)
  if (API_BASE_URL && !API_BASE_URL.includes('YOUR_API_BASE_URL')) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10000);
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
          if (!url || !/^https?:\/\//i.test(url)) continue;
          if (ext !== 'm4a' && ext !== 'mp3' && ext !== 'mp4') continue;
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
          return {
            ok: true,
            formats,
            headers: {},
            source: 'media-api',
            youtubeUrl,
            durationSec: Number(data?.duration) > 0 ? Number(data.duration) : undefined,
            thumbnail: typeof data?.thumbnail === 'string' ? data.thumbnail : undefined,
            title: typeof data?.title === 'string' ? data.title : undefined,
          };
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

export interface DirectDownloadCallbacks {
  onProgress: (pct: number) => void;
  onComplete: (savedTrack: Track, lyricsFound: boolean) => void;
  onError: (message: string) => void;
}

export async function startDirectFormatDownload(
  track: Track,
  fmt: DownloadFormatOption,
  headers: Record<string, string>,
  cbs: DirectDownloadCallbacks,
): Promise<() => void> {
  if (!NativeBackgroundDownload?.startDownload || !BgDownloadEvents) {
    cbs.onError('Background download module unavailable.');
    return () => {};
  }

  const downloadId = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const subs: any[] = [];
  let finished = false;

  const cleanup = () => {
    subs.forEach((s) => s?.remove?.());
    subs.length = 0;
  };

  subs.push(
    BgDownloadEvents.addListener('onBgDownloadProgress', (ev: any) => {
      if (ev?.id !== downloadId || finished) return;
      cbs.onProgress(Math.max(0, Math.min(1, Number(ev?.progress || 0))));
    }),
    BgDownloadEvents.addListener('onBgDownloadError', (ev: any) => {
      if (ev?.id !== downloadId || finished) return;
      finished = true;
      cleanup();
      cbs.onError(String(ev?.error || 'Download failed'));
    }),
    BgDownloadEvents.addListener('onBgDownloadComplete', async (ev: any) => {
      if (ev?.id !== downloadId || finished) return;
      finished = true;
      cleanup();
      try {
        let finalPath = String(ev?.path || '').replace(/^file:\/\//i, '');
        let finalFileName = String(ev?.fileName || finalPath.split('/').pop() || `${downloadId}.${fmt.ext}`);
        let realDuration = Number(track.duration || 0);

        if (finalPath && NativeAudioTools?.extractAudioMetadata) {
          try {
            const meta = await NativeAudioTools.extractAudioMetadata(finalPath);
            if (Number(meta?.duration || 0) > 0) realDuration = Number(meta.duration);
          } catch {}
        }

        let localCoverPath = '';
        let finalArtwork = track.artworkURL || '';
        if (track.artworkURL && /^https?:\/\//i.test(track.artworkURL) && NativeAudioTools?.cacheArtworkToDisk) {
          try {
            const cached = await NativeAudioTools.cacheArtworkToDisk(track.artworkURL, track.id);
            if (cached?.path) {
              localCoverPath = String(cached.path).replace(/^file:\/\//i, '');
              finalArtwork = `file://${localCoverPath}`;
            }
          } catch {}
        }

        const cleanTitle = cleanTrackTitle(track.title);
        const cleanArtist = (track.artist || '').trim();
        if (fmt.kind === 'audio' && finalPath && NativeAudioTools?.writeAudioMetadata) {
          try {
            await NativeAudioTools.writeAudioMetadata(finalPath, {
              title: cleanTitle,
              artist: cleanArtist,
              album: track.album || '',
              artworkPath: localCoverPath || undefined,
            });
          } catch {}
        }

        const vid = extractTrackYouTubeId(track);
        const savedTrack: Track = {
          id: `offline-${vid || downloadId}-${fmt.ext}`,
          youtubeVideoId: vid || undefined,
          externalURL: getTrackYouTubeUrl(track) || undefined,
          title: cleanTitle,
          artist: cleanArtist,
          album: fmt.kind === 'video' ? 'Downloaded Video' : track.album || 'Downloads',
          duration: Number.isFinite(realDuration) && realDuration > 0 ? realDuration : 0,
          genre: fmt.kind === 'video' ? 'Video' : track.genre || 'Local',
          artworkURL: finalArtwork || undefined,
          isDownloadable: false,
          source: 'local',
          localFileName: finalFileName,
          localPath: finalPath.startsWith('file://') ? finalPath : `file://${finalPath}`,
          isOffline: true,
          addedAt: Date.now(),
        };

        let lyricsFound = false;
        try {
          const lyr = await fetchSyncedLyrics(savedTrack);
          lyricsFound = Boolean(lyr.synced.length > 0 || (lyr.plain && lyr.plain.trim().length > 0));
        } catch {}

        try {
          NativeSystem?.indexTracksInSpotlight?.([
            {
              id: savedTrack.id,
              title: savedTrack.title,
              artist: savedTrack.artist,
              album: savedTrack.album,
              artworkUrl: savedTrack.artworkURL || '',
            },
          ]).catch(() => {});
        } catch {}

        cbs.onComplete(savedTrack, lyricsFound);
      } catch (e: any) {
        cbs.onError(String(e?.message || 'Post-processing failed'));
      }
    }),
  );

  try {
    await NativeBackgroundDownload.startDownload(downloadId, fmt.url, fmt.ext, headers || {});
  } catch (e: any) {
    finished = true;
    cleanup();
    cbs.onError(String(e?.message || 'Failed to start download'));
  }

  return () => {
    if (!finished) {
      finished = true;
      cleanup();
      NativeBackgroundDownload.cancelDownload?.(downloadId).catch(() => {});
    }
  };
}
