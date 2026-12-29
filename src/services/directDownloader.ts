import { API_BASE_URL } from '../config/fetcherConfig';
import { cleanTrackTitle, type Track } from '../types';
import { BgDownloadEvents, NativeAudioTools, NativeBackgroundDownload, NativeFileSystem, NativeSystem } from './nativeV3';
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

const CLIENT_SPECS = [
  {
    name: 'ANDROID',
    clientName: 'ANDROID',
    clientVersion: '19.45.38',
    clientId: '3',
    ua: 'com.google.android.youtube/19.45.38 (Linux; U; Android 14; en_US) gzip',
  },
  {
    name: 'IOS',
    clientName: 'IOS',
    clientVersion: '19.45.4',
    clientId: '5',
    ua: 'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1 like Mac OS X)',
  },
  {
    name: 'TV_EMBEDDED',
    clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
    clientVersion: '2.0',
    clientId: '85',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
];

export function extractTrackYouTubeId(track: Track): string {
  if (track.youtubeVideoId && /^[A-Za-z0-9_-]{11}$/.test(track.youtubeVideoId)) {
    return track.youtubeVideoId;
  }
  const fromId = track.id?.startsWith('yt-') ? track.id.slice(3) : '';
  if (/^[A-Za-z0-9_-]{11}$/.test(fromId)) return fromId;
  const raw = `${track.externalURL || ''} ${track.streamURL || ''} ${track.downloadURL || ''}`;
  const m = raw.match(/(?:v=|youtu\.be\/|\/embed\/)([A-Za-z0-9_-]{11})/);
  return m?.[1] || '';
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
  const vid = extractTrackYouTubeId(track);
  const youtubeUrl = getTrackYouTubeUrl(track);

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
      error: 'No downloadable URL available for this track.',
    };
  }

  const errors: string[] = [];

  // 1) Try on-device YouTube InnerTube (ANDROID -> IOS -> TV_EMBEDDED)
  for (const spec of CLIENT_SPECS) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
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
              ...(spec.name === 'ANDROID' ? { androidSdkVersion: 34 } : {}),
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
        errors.push(`${spec.name}: HTTP ${res.status}`);
        continue;
      }
      const data = await res.json().catch(() => null);
      if (data?.playabilityStatus?.status !== 'OK') {
        errors.push(`${spec.name}: ${data?.playabilityStatus?.reason || data?.playabilityStatus?.status || 'blocked'}`);
        continue;
      }

      const sd = data?.streamingData || {};
      const formats: DownloadFormatOption[] = [];
      const seen = new Set<string>();

      // Audio adaptive formats (strictly genuine m4a or real mp3; skip webm/opus since AVPlayer/iOS doesn't play natively)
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
      // Keep top 2 unique audio tiers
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

      const headers: Record<string, string> = {
        'User-Agent': spec.ua,
        ...(spec.name === 'TV_EMBEDDED' ? { Origin: 'https://www.youtube.com', Referer: 'https://www.youtube.com/' } : {}),
      };

      const reachable = await probeUrlOk(formats[0].url, headers);
      if (!reachable) {
        errors.push(`${spec.name}: stream 403/unreachable`);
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

  // 2) Fallback: media-api POST /extract (no fake .mp3 — only genuinely returned m4a/mp3/mp4!)
  if (API_BASE_URL && !API_BASE_URL.includes('YOUR_API_BASE_URL')) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 14000);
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
        errors.push(`media-api: HTTP ${res.status}`);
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

/**
 * Starts a background download via IDBackgroundDownloadModule, then automatically:
 * 1) Reads real duration via extractAudioMetadata
 * 2) Caches cover locally via cacheArtworkToDisk
 * 3) Embeds title/artist/cover inside audio file via writeAudioMetadata
 * 4) Fetches & caches synced lyrics (LRCLIB -> YT Music MPLYt_ using known videoId -> lyrics.ovh)
 * 5) Indexes in CoreSpotlight
 */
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

        // Read real duration via extractAudioMetadata
        if (finalPath && NativeAudioTools?.extractAudioMetadata) {
          try {
            const meta = await NativeAudioTools.extractAudioMetadata(finalPath);
            if (Number(meta?.duration || 0) > 0) realDuration = Number(meta.duration);
          } catch {}
        }

        // Cache artwork locally on disk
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

        // Embed metadata inside downloaded audio file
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

        // Zero-guessing auto lyrics (uses exact known title, artist & youtubeVideoId -> MPLYt_)
        let lyricsFound = false;
        try {
          const lyr = await fetchSyncedLyrics(savedTrack);
          lyricsFound = Boolean(lyr.synced.length > 0 || (lyr.plain && lyr.plain.trim().length > 0));
        } catch {}

        // Index in iOS CoreSpotlight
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
