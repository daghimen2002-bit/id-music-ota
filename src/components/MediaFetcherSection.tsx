import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { API_BASE_URL } from '../config/fetcherConfig';
import { NativeBrowser } from '../services/native';
import { cleanTrackTitle, fmtTime, type FileFolder, type Track } from '../types';
import { Artwork } from './Artwork';
import { InAppBrowserModal } from './InAppBrowserModal';
import { MoreDotsIcon } from './PlayerIcons';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';

export interface ExtractFormat {
  id: string;
  ext: string;
  quality: string;
  download_url: string;
  filesize?: number;
}

export interface ExtractResponse {
  title: string;
  artist?: string;
  thumbnail?: string;
  duration?: number;
  formats: ExtractFormat[];
  source?: string;
  fallbackNote?: string;
  headers?: Record<string, string>;
  userAgent?: string;
}

export interface ActiveDownloadMeta {
  id: string;
  title: string;
  ext: string;
  quality: string;
  thumbnail?: string;
  speedText?: string;
  source?: string;
  fallbackNote?: string;
  headers?: Record<string, string>;
}

interface Props {
  offlineTracks: Track[];
  folders: FileFolder[];
  storageBytes: number;
  dlProgress: Record<string, number>;
  activeDownloadsMeta: Record<string, ActiveDownloadMeta>;
  accent: string;
  cardBg: string;
  borderColor: string;
  isRTL: boolean;
  onStartDownload: (track: Track, url: string, ext: string, meta: ActiveDownloadMeta) => void;
  onCancelDownload: (id: string) => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onLongPressTrack?: (track: Track) => void;
  selectMode?: boolean;
  selectedIds?: string[];
  onToggleSelectTrack?: (trackId: string) => void;
  onSelectAllVisible?: (visibleIds: string[]) => void;
  onCancelSelectMode?: () => void;
  onEnterSelectMode?: () => void;
  onRenameTrack: (id: string, newTitle: string) => void;
  onDeleteTrack: (track: Track) => void;
  onImportFiles: () => void;
  onCreateFolder: (name: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onMoveTrackToFolder: (trackId: string, folderId: string | undefined) => void;
  onRemoveDuplicates: (ids: string[]) => void;
}

type SortKey = 'newest' | 'name' | 'duration';

const AUDIO_EXTS = new Set(['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus', 'weba']);
const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'mkv', 'm4v']);

function normalizeBase(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function isPlaceholderBase(base: string): boolean {
  return !base || base.includes('YOUR_API_BASE_URL');
}

function formatSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function directFileExt(url: string): string | null {
  try {
    const clean = url.split('?')[0].split('#')[0];
    const m = /\.([a-zA-Z0-9]{2,5})$/.exec(clean);
    if (!m) return null;
    const ext = m[1].toLowerCase();
    return AUDIO_EXTS.has(ext) || VIDEO_EXTS.has(ext) ? ext : null;
  } catch {
    return null;
  }
}

function normalizeDupKey(t: Track): string {
  return cleanTrackTitle(t.title).toLowerCase().replace(/\s+/g, ' ').trim();
}

function extractYouTubeVideoId(url: string): string | null {
  try {
    const m =
      /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:.*&)?v=)([0-9A-Za-z_-]{11})/i.exec(
        url,
      );
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

interface InnerTubeClientSpec {
  name: string;
  clientId: string;
  ua: string;
  client: Record<string, any>;
}

const INNERTUBE_CLIENTS: InnerTubeClientSpec[] = [
  {
    name: 'ANDROID_VR',
    clientId: '28',
    ua: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    client: {
      clientName: 'ANDROID_VR',
      clientVersion: '1.60.19',
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      osName: 'Android',
      osVersion: '12L',
      androidSdkVersion: 32,
      hl: 'en',
      gl: 'US',
    },
  },
  {
    name: 'TV_EMBEDDED',
    clientId: '85',
    ua: 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version',
    client: {
      clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
      clientVersion: '2.0',
      hl: 'en',
      gl: 'US',
    },
  },
  {
    name: 'ANDROID',
    clientId: '3',
    ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
    client: {
      clientName: 'ANDROID',
      clientVersion: '20.10.38',
      androidSdkVersion: 34,
      osName: 'Android',
      osVersion: '14',
      hl: 'en',
      gl: 'US',
    },
  },
];

function parseTotalBytesFromHeaders(res: Response): number | undefined {
  const cr = res.headers.get('content-range') || '';
  const m = /\/(\d+)$/.exec(cr);
  if (m && Number(m[1]) > 0) return Number(m[1]);
  const cl = Number(res.headers.get('content-length') || 0);
  return Number.isFinite(cl) && cl > 0 ? cl : undefined;
}

async function probeStreamReachable(
  url: string,
  headers?: Record<string, string>,
  expectedBytes?: number,
): Promise<{ ok: boolean; status?: number; totalBytes?: number; err?: string }> {
  const baseHeaders: Record<string, string> =
    headers && Object.keys(headers).length > 0 ? { ...headers } : { 'User-Agent': 'iDMusic/2.0 iOS' };

  let totalBytes = expectedBytes && Number.isFinite(expectedBytes) && expectedBytes > 0 ? Math.floor(expectedBytes) : undefined;

  // If filesize is unknown, fetch just 2 bytes to read total length from Content-Range: bytes 0-1/<total>
  if (!totalBytes) {
    const sizeCtrl = new AbortController();
    const sizeTimer = setTimeout(() => sizeCtrl.abort(), 5000);
    try {
      const sRes = await fetch(url, {
        method: 'GET',
        credentials: 'omit',
        headers: { ...baseHeaders, Range: 'bytes=0-1' },
        signal: sizeCtrl.signal,
      });
      const sStatus = sRes.status;
      totalBytes = parseTotalBytesFromHeaders(sRes);
      clearTimeout(sizeTimer);
      try { sizeCtrl.abort(); } catch {}
      if (sStatus !== 200 && sStatus !== 206) {
        return { ok: false, status: sStatus };
      }
    } catch (e: any) {
      clearTimeout(sizeTimer);
      return { ok: false, err: e?.name === 'AbortError' ? 'timeout' : String(e?.message || 'net') };
    }
  }

  // Now verify with the EXACT bounded Range header that downloadTrackWithHeaders will send
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6500);
  try {
    const reqHeaders: Record<string, string> = {
      ...baseHeaders,
      ...(totalBytes && totalBytes > 0 ? { Range: `bytes=0-${totalBytes - 1}` } : {}),
    };
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      headers: reqHeaders,
      signal: ctrl.signal,
    });
    const status = res.status;
    if (!totalBytes) totalBytes = parseTotalBytesFromHeaders(res);
    clearTimeout(timer);
    // Abort immediately after receiving response headers so no body is buffered
    try { ctrl.abort(); } catch {}
    return { ok: status === 200 || status === 206, status, totalBytes };
  } catch (e: any) {
    clearTimeout(timer);
    return { ok: false, err: e?.name === 'AbortError' ? 'timeout' : String(e?.message || 'net') };
  }
}

async function extractYouTubeDirectOnDevice(
  videoId: string,
): Promise<{ response?: ExtractResponse; errors: string[] }> {
  const errors: string[] = [];

  for (const spec of INNERTUBE_CLIENTS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const payload: Record<string, any> = {
        videoId,
        context: {
          client: spec.client,
          ...(spec.name === 'TV_EMBEDDED'
            ? { thirdParty: { embedUrl: 'https://www.youtube.com/' } }
            : {}),
        },
        contentCheckOk: true,
        racyCheckOk: true,
      };
      const playerHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': spec.ua,
        'X-YouTube-Client-Name': spec.clientId,
        'X-YouTube-Client-Version': String(spec.client.clientVersion || '1.0'),
        ...(spec.name === 'TV_EMBEDDED'
          ? { Origin: 'https://www.youtube.com', Referer: 'https://www.youtube.com/' }
          : {}),
      };
      const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        credentials: 'omit',
        headers: playerHeaders,
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        errors.push(`${spec.name}: player HTTP ${res.status}`);
        continue;
      }
      const data = await res.json().catch(() => null);
      const status = data?.playabilityStatus?.status;
      if (status !== 'OK') {
        const reason = data?.playabilityStatus?.reason || status || 'unplayable';
        errors.push(`${spec.name}: ${reason}`);
        continue;
      }

      const sd = data?.streamingData || {};
      const formats: ExtractFormat[] = [];
      const seenIds = new Set<string>();

      for (const f of Array.isArray(sd.adaptiveFormats) ? sd.adaptiveFormats : []) {
        const rawUrl = typeof f?.url === 'string' ? f.url.trim() : '';
        const mime = String(f?.mimeType || '').toLowerCase();
        if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || !mime.includes('audio')) continue;
        const id = String(f.itag ?? `a-${formats.length}`);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        const ext = mime.includes('mp4') ? 'm4a' : mime.includes('webm') ? 'webm' : 'm4a';
        const kbps = f?.averageBitrate || f?.bitrate ? `${Math.round(Number(f.averageBitrate || f.bitrate) / 1000)} kbps` : 'Audio';
        formats.push({
          id,
          ext,
          quality: `${kbps} · ${ext.toUpperCase()}`,
          download_url: rawUrl,
          filesize: Number(f?.contentLength) > 0 ? Number(f.contentLength) : undefined,
        });
      }

      for (const f of Array.isArray(sd.formats) ? sd.formats : []) {
        const rawUrl = typeof f?.url === 'string' ? f.url.trim() : '';
        const mime = String(f?.mimeType || '').toLowerCase();
        if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) continue;
        const id = String(f.itag ?? `v-${formats.length}`);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        const ext = mime.includes('mp4') ? 'mp4' : mime.includes('webm') ? 'webm' : 'mp4';
        formats.push({
          id,
          ext,
          quality: String(f?.qualityLabel || f?.quality || 'MP4'),
          download_url: rawUrl,
          filesize: Number(f?.contentLength) > 0 ? Number(f.contentLength) : undefined,
        });
      }

      if (formats.length === 0) {
        errors.push(`${spec.name}: no direct stream URLs`);
        continue;
      }

      const downloadHeaders: Record<string, string> = {
        'User-Agent': spec.ua,
        ...(spec.name === 'TV_EMBEDDED'
          ? { Origin: 'https://www.youtube.com', Referer: 'https://www.youtube.com/' }
          : {}),
      };

      // Verify that the best audio stream URL actually responds 200/206 with the exact matching headers
      const candidate =
        formats.find((x) => x.ext === 'm4a' && x.id === '140') ||
        formats.find((x) => x.ext === 'm4a') ||
        formats.find((x) => AUDIO_EXTS.has(x.ext)) ||
        formats.find((x) => x.ext === 'mp4') ||
        formats[0];
      const probe = await probeStreamReachable(candidate.download_url, downloadHeaders, candidate.filesize);
      if (!probe.ok) {
        errors.push(`${spec.name}: HTTP ${probe.status ?? probe.err ?? 'err'}`);
        continue;
      }
      if (!candidate.filesize && probe.totalBytes) {
        candidate.filesize = probe.totalBytes;
      }

      const vd = data?.videoDetails || {};
      const thumbs = Array.isArray(vd?.thumbnail?.thumbnails) ? vd.thumbnail.thumbnails : [];
      const bestThumb = thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      const dur = Number(vd?.lengthSeconds);

      return {
        response: {
          title: String(vd?.title || `YouTube (${videoId})`),
          thumbnail: typeof bestThumb === 'string' ? bestThumb : undefined,
          duration: Number.isFinite(dur) && dur > 0 ? dur : undefined,
          formats,
          source: `InnerTube(${spec.name})`,
          headers: downloadHeaders,
        },
        errors,
      };
    } catch (e: any) {
      clearTimeout(timer);
      const msg = e?.name === 'AbortError' ? 'timeout' : String(e?.message || 'network error');
      errors.push(`${spec.name}: ${msg}`);
    }
  }

  return { errors };
}

const ytStreamCache = new Map<string, string>();

export async function resolveYouTubeDirectStream(videoId: string): Promise<string | null> {
  const cached = ytStreamCache.get(videoId);
  if (cached) return cached;
  try {
    // 1. Try on-device InnerTube extraction and verify it is playable WITHOUT custom headers (since IDAudioModule AVURLAsset uses options:nil)
    const { response } = await extractYouTubeDirectOnDevice(videoId);
    const fmts = response?.formats || [];
    const pick =
      fmts.find((f) => f.ext === 'm4a' && f.id === '140') ||
      fmts.find((f) => f.ext === 'm4a') ||
      fmts.find((f) => f.ext === 'mp4');
    if (pick?.download_url) {
      const headerlessProbe = await probeStreamReachable(pick.download_url, undefined, pick.filesize);
      if (headerlessProbe.ok) {
        ytStreamCache.set(videoId, pick.download_url);
        return pick.download_url;
      }
    }

    // 2. Fallback to backend /extract (if configured) and verify headerless AVPlayer reachability
    const base = normalizeBase(API_BASE_URL);
    if (!isPlaceholderBase(base)) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
      try {
        const res = await fetch(`${base}/extract`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ url: `https://www.youtube.com/watch?v=${videoId}` }),
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          const data: ExtractResponse = await res.json();
          const apiFmts = Array.isArray(data?.formats) ? data.formats : [];
          const apiPick =
            apiFmts.find((f) => f.ext === 'm4a') ||
            apiFmts.find((f) => f.ext === 'mp3') ||
            apiFmts.find((f) => f.ext === 'mp4');
          if (apiPick?.download_url) {
            const probe = await probeStreamReachable(apiPick.download_url, undefined, apiPick.filesize);
            if (probe.ok) {
              ytStreamCache.set(videoId, apiPick.download_url);
              return apiPick.download_url;
            }
          }
        }
      } catch {
        clearTimeout(timer);
      }
    }
  } catch {}
  return null;
}

export const MediaFetcherSection: React.FC<Props> = ({
  offlineTracks,
  folders,
  storageBytes,
  dlProgress,
  activeDownloadsMeta,
  accent,
  cardBg,
  borderColor,
  isRTL,
  onStartDownload,
  onCancelDownload,
  onPlayTrack,
  onLongPressTrack,
  selectMode = false,
  selectedIds = [],
  onToggleSelectTrack,
  onSelectAllVisible,
  onCancelSelectMode,
  onEnterSelectMode,
  onRenameTrack,
  onDeleteTrack,
  onImportFiles,
  onCreateFolder,
  onDeleteFolder,
  onMoveTrackToFolder,
  onRemoveDuplicates,
}) => {
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [urlInput, setUrlInput] = useState('');
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [ytLoginRequired, setYtLoginRequired] = useState(false);
  const [extracted, setExtracted] = useState<ExtractResponse | null>(null);
  const [showQualitySheet, setShowQualitySheet] = useState(false);

  // File manager controls
  const [selectedFolder, setSelectedFolder] = useState<string>('__all__');
  const [fileQuery, setFileQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('newest');
  const [renderLimit, setRenderLimit] = useState(14);

  // Modals
  const [renameTarget, setRenameTarget] = useState<Track | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [moveTarget, setMoveTarget] = useState<Track | null>(null);
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderDraft, setNewFolderDraft] = useState('');

  const makeReadableDownloadId = (title: string, artist: string, fallbackPrefix: string) => {
    const cleanA = (artist || '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const cleanT = (title || '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const slug = (cleanA && cleanT ? `${cleanA}_-_${cleanT}` : cleanT || cleanA).slice(0, 52).replace(/_+$/g, '');
    if (slug.replace(/_/g, '').length >= 3) {
      const hash = Date.now().toString(36).slice(-4).padStart(4, '0');
      return `${slug}--${hash}`;
    }
    return `${fallbackPrefix}-${Date.now()}`;
  };

  const handleFetch = async () => {
    const target = urlInput.trim();
    if (!target || !/^https?:\/\//i.test(target)) {
      setFetchError(isRTL ? 'أدخل رابطاً صالحاً يبدأ بـ https://' : 'Enter a valid URL starting with https://');
      return;
    }

    // Fast path for direct public audio/video URLs (.mp3, .m4a, .wav, .mp4, ...)
    const directExt = directFileExt(target);
    if (directExt) {
      const nameGuess = decodeURIComponent(target.split('?')[0].split('/').pop() || `Media.${directExt}`);
      const cleanName = cleanTrackTitle(nameGuess);
      const dlId = makeReadableDownloadId(cleanName, '', 'direct');
      const track: Track = {
        id: dlId,
        title: cleanName,
        artist: isRTL ? `رابط مباشر (${directExt.toUpperCase()})` : `Direct (${directExt.toUpperCase()})`,
        album: isRTL ? 'ملفاتي' : 'My Files',
        duration: 0,
        genre: VIDEO_EXTS.has(directExt) ? 'Video' : 'Audio',
        downloadURL: target,
        isDownloadable: true,
        source: 'local',
        addedAt: Date.now(),
      };
      setFetchError(null);
      setYtLoginRequired(false);
      setUrlInput('');
      onStartDownload(track, target, directExt, {
        id: dlId,
        title: track.title,
        ext: directExt,
        quality: isRTL ? 'تنزيل مباشر' : 'Direct',
      });
      return;
    }

    setFetching(true);
    setFetchError(null);
    setYtLoginRequired(false);
    setExtracted(null);

    // Primary path for YouTube / YouTube Music: resolve via hidden WKWebView (shared persistent cookies + real WebKit)
    const ytVid = extractYouTubeVideoId(target);
    let directErrors: string[] = [];
    if (ytVid) {
      if (NativeBrowser.isAvailable) {
        const bRes = await NativeBrowser.extractURLFormats(`https://m.youtube.com/watch?v=${ytVid}`);
        if (bRes.formats.length > 0) {
          setExtracted({
            title: bRes.title || `YouTube (${ytVid})`,
            artist: bRes.artist,
            thumbnail: bRes.thumbnail || `https://i.ytimg.com/vi/${ytVid}/hqdefault.jpg`,
            duration: bRes.duration,
            formats: bRes.formats,
            source: 'WKWebView',
            userAgent: bRes.userAgent,
          });
          setShowQualitySheet(true);
          setFetching(false);
          return;
        }
        if (bRes.loginRequired) {
          setYtLoginRequired(true);
          setFetchError(
            isRTL
              ? 'يطلب YouTube تسجيل الدخول في المتصفح المدمج لتأكيد الحساب.'
              : 'YouTube requires signing in via the In-App Browser.',
          );
          setFetching(false);
          return;
        }
        if (bRes.error || bRes.reason) {
          directErrors.push(`WKWebView: ${bRes.reason || bRes.error}`);
        }
      }

      // Secondary fallback: on-device InnerTube clients
      const direct = await extractYouTubeDirectOnDevice(ytVid);
      directErrors = [...directErrors, ...direct.errors];
      if (direct.response && direct.response.formats.length > 0) {
        setExtracted(direct.response);
        setShowQualitySheet(true);
        setFetching(false);
        return;
      }
      const needsLogin = directErrors.some((e) => /sign in|bot|login/i.test(e));
      if (needsLogin) setYtLoginRequired(true);
      const diag = directErrors.length > 0 ? directErrors.join('\n') : 'Extraction failed';
      const errLine = isRTL
        ? `تعذّر استخراج رابط YouTube مباشرة:\n${diag}`
        : `Direct YouTube extraction failed:\n${diag}`;
      setFetchError(errLine);
      setFetching(false);
      return;
    }

    // Fallback: remote extraction service (for non-YouTube URLs or if all on-device InnerTube clients failed)
    const base = normalizeBase(API_BASE_URL);
    if (isPlaceholderBase(base)) {
      setFetchError(
        directErrors.length > 0
          ? `[extract] ${directErrors[directErrors.length - 1]}`
          : isRTL
          ? 'خدمة الجلب غير مفعّلة حالياً في إعداد التطبيق.'
          : 'The extraction service endpoint is not configured yet.',
      );
      setFetching(false);
      return;
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch(`${base}/extract`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ url: target }),
        signal: ctrl.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const detail = typeof json?.detail === 'string'
          ? json.detail
          : Array.isArray(json?.detail)
          ? json.detail.map((d: any) => d?.msg || '').filter(Boolean).join(', ')
          : '';
        const msg = detail || json?.error || json?.message || `HTTP ${res.status}`;
        throw new Error(`[remote-extract] ${msg}`);
      }
      if (!json || !Array.isArray(json.formats) || json.formats.length === 0) {
        throw new Error(
          isRTL
            ? '[remote-extract] لم يتم العثور على صيغ قابلة للتنزيل.'
            : '[remote-extract] No downloadable formats returned.',
        );
      }
      const validFormats: ExtractFormat[] = json.formats
        .map((f: any, idx: number) => {
          const rawUrl = typeof f?.url === 'string' && f.url.trim()
            ? f.url.trim()
            : typeof f?.download_url === 'string' && f.download_url.trim()
            ? f.download_url.trim()
            : '';
          if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return null;
          return {
            id: String(f.format_id ?? f.id ?? `fmt-${idx}`),
            ext: String(f.ext || 'mp3').toLowerCase().replace(/^\./, ''),
            quality: String(f.quality || f.ext || 'Standard'),
            download_url: rawUrl,
            filesize: typeof f.filesize === 'number' ? f.filesize : undefined,
          };
        })
        .filter(Boolean) as ExtractFormat[];
      if (validFormats.length === 0) {
        throw new Error(
          isRTL
            ? '[remote-extract] الاستجابة لا تحتوي على روابط تنزيل صالحة.'
            : '[remote-extract] No valid url / download_url entries found.',
        );
      }
      setExtracted({
        title: String(json.title || 'Media'),
        thumbnail: typeof json.thumbnail === 'string' ? json.thumbnail : undefined,
        duration: typeof json.duration === 'number' && Number.isFinite(json.duration) ? json.duration : undefined,
        formats: validFormats,
        source: 'remote-extract',
        fallbackNote: directErrors.length > 0 ? directErrors.slice(0, 2).join('; ') : undefined,
      });
      setShowQualitySheet(true);
    } catch (e: any) {
      const errMsg = e?.name === 'AbortError'
        ? (isRTL ? '[remote-extract] انتهت مهلة الاتصال بالخادم.' : '[remote-extract] Request timed out.')
        : String(e?.message || '[remote-extract] Fetch error');
      const combined = directErrors.length > 0 ? `${errMsg} (${directErrors[0]})` : errMsg;
      setFetchError(combined);
    } finally {
      clearTimeout(timer);
      setFetching(false);
    }
  };

  const IOS_UNSUPPORTED = new Set(['webm', 'opus', 'ogg', 'mkv', 'weba']);

  const splitArtistTitle = (raw: string): { artist: string; title: string } => {
    const cleaned = cleanTrackTitle(raw);
    const firstPart = cleaned.split(/\s+\|\s+/)[0].trim();
    const parts = firstPart.split(/\s+[-–—]\s+/);
    if (parts.length >= 2 && parts[0].trim().length >= 2 && parts[1].trim().length >= 2) {
      return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
    }
    return { artist: '', title: firstPart || cleaned };
  };

  const { audioFormats, videoFormats } = useMemo(() => {
    const audio: ExtractFormat[] = [];
    const video: ExtractFormat[] = [];
    for (const f of extracted?.formats || []) {
      const ext = f.ext.toLowerCase();
      if (AUDIO_EXTS.has(ext) && !video.some((v) => v.id === f.id)) {
        audio.push(f);
      } else if (VIDEO_EXTS.has(ext)) {
        video.push(f);
      } else if (f.quality.toLowerCase().includes('kbps') || f.quality.toLowerCase().includes('audio')) {
        audio.push(f);
      } else {
        video.push(f);
      }
    }
    const rank = (f: ExtractFormat) => {
      const e = f.ext.toLowerCase();
      if (e === 'm4a' || e === 'mp3' || e === 'mp4') return 0;
      if (e === 'aac' || e === 'wav' || e === 'flac' || e === 'mov' || e === 'm4v') return 1;
      if (IOS_UNSUPPORTED.has(e)) return 3;
      return 2;
    };
    audio.sort((a, b) => rank(a) - rank(b));
    video.sort((a, b) => rank(a) - rank(b));
    return { audioFormats: audio, videoFormats: video };
  }, [extracted]);

  const startFormatDownload = async (fmt: ExtractFormat) => {
    if (!extracted) return;
    setShowQualitySheet(false);

    let totalBytes = fmt.filesize && Number.isFinite(fmt.filesize) && fmt.filesize > 0 ? Math.floor(fmt.filesize) : undefined;
    if (extracted.headers) {
      const probe = await probeStreamReachable(fmt.download_url, extracted.headers, totalBytes);
      if (!probe.ok) {
        const srcTag = extracted.source ? ` [${extracted.source}]` : '';
        const detail = probe.status ? `HTTP ${probe.status}` : probe.err || 'unreachable';
        Alert.alert(
          'iD Music',
          isRTL
            ? `تعذّر التحقق من رابط الصيغة المختارة${srcTag}: ${detail}. جرّب صيغة أخرى.`
            : `Selected format stream failed verification${srcTag}: ${detail}. Please try another format.`,
        );
        return;
      }
      if (!totalBytes && probe.totalBytes) {
        totalBytes = probe.totalBytes;
      }
    }

    const downloadHeaders: Record<string, string> | undefined = extracted.headers
      ? {
          ...extracted.headers,
          ...(totalBytes && totalBytes > 0 ? { Range: `bytes=0-${totalBytes - 1}` } : {}),
        }
      : undefined;

    const ext = (fmt.ext || 'mp3').toLowerCase();
    const parsed = splitArtistTitle(extracted.title);
    const trackTitle = parsed.title || cleanTrackTitle(extracted.title);
    const trackArtist =
      parsed.artist ||
      extracted.artist ||
      (isRTL ? `ملف محلي (${ext.toUpperCase()})` : `Downloaded (${ext.toUpperCase()})`);
    const dlId = makeReadableDownloadId(trackTitle, parsed.artist || extracted.artist || '', 'fetch');

    // Full-speed direct download using WKWebView's exact cookies + User-Agent + bounded Range
    if (extracted.source === 'WKWebView' && NativeBrowser.isAvailable) {
      NativeBrowser.downloadWithBrowserSession(
        dlId,
        fmt.download_url,
        ext,
        trackTitle,
        trackArtist,
        extracted.thumbnail || '',
        extracted.duration || 0,
        totalBytes || fmt.filesize || 0,
        extracted.userAgent || '',
      );
      return;
    }

    const track: Track = {
      id: dlId,
      title: trackTitle,
      artist: trackArtist,
      album: isRTL ? 'ملفاتي' : 'My Files',
      duration: extracted.duration || 0,
      genre: VIDEO_EXTS.has(ext) ? 'Video' : 'Audio',
      artworkURL: extracted.thumbnail,
      downloadURL: fmt.download_url,
      isDownloadable: true,
      source: 'local',
      folderId: selectedFolder !== '__all__' && selectedFolder !== '__none__' ? selectedFolder : undefined,
      addedAt: Date.now(),
      notes: `${fmt.quality} • ${ext.toUpperCase()}`,
    };
    onStartDownload(track, fmt.download_url, ext, {
      id: dlId,
      title: track.title,
      ext,
      quality: extracted.source ? `${fmt.quality} · ${extracted.source}` : fmt.quality,
      thumbnail: extracted.thumbnail,
      source: extracted.source,
      fallbackNote: extracted.fallbackNote,
      headers: downloadHeaders,
    });
  };

  const handleSelectFormat = (fmt: ExtractFormat) => {
    const ext = (fmt.ext || '').toLowerCase();
    if (IOS_UNSUPPORTED.has(ext)) {
      Alert.alert(
        isRTL ? 'صيغة غير مدعومة على iOS' : 'Unsupported Format on iOS',
        isRTL
          ? `صيغة ${ext.toUpperCase()} لا يدعمها مشغّل Apple (AVPlayer). اختر M4A أو MP3 أو MP4 ليعمل الصوت والكلمات والاهتزاز.`
          : `iOS AVPlayer cannot play ${ext.toUpperCase()} files. Please pick M4A, MP3, or MP4 for playback, lyrics, and haptics.`,
        [
          { text: isRTL ? 'اختيار صيغة أخرى' : 'Pick Another', style: 'cancel' },
          { text: isRTL ? 'تنزيل على أي حال' : 'Download Anyway', onPress: () => startFormatDownload(fmt) },
        ],
      );
      return;
    }
    startFormatDownload(fmt);
  };

  // Duplicate detection
  const duplicateIds = useMemo(() => {
    const seen = new Set<string>();
    const dups: string[] = [];
    for (const t of offlineTracks) {
      const k = normalizeDupKey(t);
      if (!k) continue;
      if (seen.has(k)) dups.push(t.id);
      else seen.add(k);
    }
    return dups;
  }, [offlineTracks]);

  const totalDurationSec = useMemo(
    () => offlineTracks.reduce((sum, t) => sum + (Number.isFinite(t.duration) ? t.duration : 0), 0),
    [offlineTracks],
  );

  const folderNameMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const f of folders) m[f.id] = f.name;
    return m;
  }, [folders]);

  const filteredTracks = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    let list = offlineTracks.filter((t) => {
      if (selectedFolder === '__none__' && t.folderId) return false;
      if (selectedFolder !== '__all__' && selectedFolder !== '__none__' && t.folderId !== selectedFolder) return false;
      if (q) {
        const hay = `${t.title} ${t.artist} ${t.album}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortKey === 'name') {
      list = [...list].sort((a, b) => cleanTrackTitle(a.title).localeCompare(cleanTrackTitle(b.title)));
    } else if (sortKey === 'duration') {
      list = [...list].sort((a, b) => (b.duration || 0) - (a.duration || 0));
    } else {
      list = [...list].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    }
    return list;
  }, [fileQuery, offlineTracks, selectedFolder, sortKey]);

  useEffect(() => {
    if (renderLimit >= filteredTracks.length) return;
    let raf = 0;
    raf = requestAnimationFrame(() => {
      setRenderLimit((prev) => Math.min(filteredTracks.length, prev + 16));
    });
    return () => cancelAnimationFrame(raf);
  }, [renderLimit, filteredTracks.length]);

  const activeIds = Object.keys(dlProgress);

  const confirmDelete = (track: Track) => {
    Alert.alert(
      isRTL ? 'حذف الملف' : 'Delete File',
      isRTL
        ? `هل تريد حذف «${cleanTrackTitle(track.title)}» من الجهاز؟`
        : `Delete "${cleanTrackTitle(track.title)}" from local storage?`,
      [
        { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
        { text: isRTL ? 'حذف' : 'Delete', style: 'destructive', onPress: () => onDeleteTrack(track) },
      ],
    );
  };

  const confirmCleanDuplicates = () => {
    if (duplicateIds.length === 0) {
      Alert.alert('iD Music', isRTL ? 'لا توجد ملفات مكررة حالياً.' : 'No duplicate files found.');
      return;
    }
    Alert.alert(
      isRTL ? 'تنظيف الملفات المكررة' : 'Clean Duplicates',
      isRTL
        ? `تم العثور على ${duplicateIds.length} ملف مكرر. سيتم حذف النسخ الزائدة مع الاحتفاظ بنسخة واحدة من كل ملف.`
        : `Found ${duplicateIds.length} duplicate file(s). Extra copies will be removed while keeping one copy of each.`,
      [
        { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
        {
          text: isRTL ? 'حذف المكررات' : 'Remove Duplicates',
          style: 'destructive',
          onPress: () => onRemoveDuplicates(duplicateIds),
        },
      ],
    );
  };

  const confirmDeleteFolder = (folder: FileFolder) => {
    Alert.alert(
      isRTL ? 'حذف المجلد' : 'Delete Folder',
      isRTL
        ? `حذف مجلد «${folder.name}»؟ ستبقى جميع الملفات محفوظة في قسم «الكل».`
        : `Delete folder "${folder.name}"? All files remain safe under "All".`,
      [
        { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
        {
          text: isRTL ? 'حذف المجلد' : 'Delete',
          style: 'destructive',
          onPress: () => {
            if (selectedFolder === folder.id) setSelectedFolder('__all__');
            onDeleteFolder(folder.id);
          },
        },
      ],
    );
  };

  const glassCard = [styles.card, { backgroundColor: cardBg, borderColor, borderTopColor: colors.borderStrong }];

  return (
    <View style={styles.wrap}>
      {/* 1. Liquid Glass Overview & Quick File Manager Toolbar */}
      <View style={glassCard}>
        <View style={[styles.statsRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{offlineTracks.length}</Text>
            <Text style={styles.statLbl}>{isRTL ? 'ملف محفوظ' : 'Files'}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{formatSize(storageBytes) || '0 KB'}</Text>
            <Text style={styles.statLbl}>{isRTL ? 'المساحة' : 'Storage'}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{fmtTime(totalDurationSec)}</Text>
            <Text style={styles.statLbl}>{isRTL ? 'المدة الكلية' : 'Total Time'}</Text>
          </View>
        </View>

        <View style={[styles.toolRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <TouchableOpacity onPress={onImportFiles} style={[styles.toolPill, { borderColor }]}>
            <Text style={styles.toolTxt}>{isRTL ? '↓ استيراد' : '↓ Import'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { setNewFolderDraft(''); setShowNewFolder(true); }} style={[styles.toolPill, { borderColor }]}>
            <Text style={styles.toolTxt}>{isRTL ? '＋ مجلد' : '＋ Folder'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={confirmCleanDuplicates}
            style={[
              styles.toolPill,
              { borderColor: duplicateIds.length > 0 ? '#FF9F0A88' : borderColor },
              duplicateIds.length > 0 && { backgroundColor: 'rgba(255,159,10,0.16)' },
            ]}>
            <Text style={[styles.toolTxt, duplicateIds.length > 0 && { color: '#FFB340' }]}>
              {isRTL
                ? `المكررات${duplicateIds.length > 0 ? ` (${duplicateIds.length})` : ''}`
                : `Dupes${duplicateIds.length > 0 ? ` (${duplicateIds.length})` : ''}`}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 2. External Link Music Downloader (Shazam-style Capsule Button) */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => {
          if (NativeBrowser.isAvailable) {
            NativeBrowser.openBrowser('https://app.ytsave.to/en4/');
          } else {
            Alert.alert(
              'iD Music',
              isRTL
                ? 'يتطلب المتصفح المدمج تثبيت نسخة التطبيق v3.0.0.'
                : 'The built-in browser requires app version v3.0.0.',
            );
          }
        }}
        style={{
          height: 52,
          borderRadius: 999,
          borderCurve: 'continuous',
          backgroundColor: accent,
          flexDirection: isRTL ? 'row-reverse' : 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          marginHorizontal: 2,
          shadowColor: accent,
          shadowOpacity: 0.28,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 5 },
          elevation: 3,
        }}>
        <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '800', letterSpacing: -0.2 }}>
          {isRTL ? '↓ تحميل' : '↓ Download'}
        </Text>
      </TouchableOpacity>

      {/* 3. Active Download Manager (Live Progress Bars + Speed) */}
      {activeIds.length > 0 && (
        <View style={glassCard}>
          <Text style={[styles.cardTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
            {isRTL ? `التنزيلات الجارية (${activeIds.length})` : `Active Downloads (${activeIds.length})`}
          </Text>
          {activeIds.map((id) => {
            const p = Math.min(1, Math.max(0, dlProgress[id] || 0));
            const meta = activeDownloadsMeta[id];
            return (
              <View key={id} style={styles.dlItem}>
                <View style={[styles.dlTop, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                    <Text numberOfLines={1} style={styles.dlTitle}>
                      {meta?.title || id}
                    </Text>
                    <Text numberOfLines={1} style={styles.dlMeta}>
                      {meta ? `${meta.ext.toUpperCase()} · ${meta.quality}${meta.speedText ? ` · ${meta.speedText}` : ''}` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.dlPct, { color: accent }]}>{Math.round(p * 100)}%</Text>
                  <TouchableOpacity onPress={() => onCancelDownload(id)} style={[styles.smallAction, { borderColor }]}>
                    <Text style={{ color: '#FF5C67', fontSize: 13, fontWeight: '800' }}>✕</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${Math.max(4, p * 100)}%`, backgroundColor: accent }]} />
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* 4. Offline 'My Files' Manager (Folders + Search + Sort + Move/Rename/Delete) */}
      <View style={glassCard}>
        <View style={[styles.listHead, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <Text style={styles.cardTitle}>
            {isRTL ? `ملفاتي بدون إنترنت (${filteredTracks.length})` : `My Files (${filteredTracks.length})`}
          </Text>
        </View>

        {/* Folder Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 7, paddingVertical: 2, flexDirection: isRTL ? 'row-reverse' : 'row' }}>
          <TouchableOpacity
            onPress={() => setSelectedFolder('__all__')}
            style={[
              styles.chip,
              { borderColor },
              selectedFolder === '__all__' && { backgroundColor: accent, borderColor: accent },
            ]}>
            <Text style={styles.chipTxt}>{isRTL ? `الكل (${offlineTracks.length})` : `All (${offlineTracks.length})`}</Text>
          </TouchableOpacity>
          {folders.map((f) => {
            const count = offlineTracks.filter((x) => x.folderId === f.id).length;
            const active = selectedFolder === f.id;
            return (
              <TouchableOpacity
                key={f.id}
                onPress={() => setSelectedFolder(f.id)}
                onLongPress={() => confirmDeleteFolder(f)}
                style={[
                  styles.chip,
                  { borderColor },
                  active && { backgroundColor: accent, borderColor: accent },
                ]}>
                <Text style={styles.chipTxt}>{`${f.name} (${count})`}</Text>
              </TouchableOpacity>
            );
          })}
          {folders.length > 0 && (
            <TouchableOpacity
              onPress={() => setSelectedFolder('__none__')}
              style={[
                styles.chip,
                { borderColor },
                selectedFolder === '__none__' && { backgroundColor: accent, borderColor: accent },
              ]}>
              <Text style={styles.chipTxt}>
                {isRTL ? 'غير مصنّف' : 'Unfiled'}
              </Text>
            </TouchableOpacity>
          )}
        </ScrollView>

        {/* Internal Search + Sort */}
        {offlineTracks.length > 0 && (
          <View style={{ gap: 8 }}>
            <TextInput
              value={fileQuery}
              onChangeText={setFileQuery}
              placeholder={isRTL ? 'ابحث داخل ملفاتك...' : 'Search inside your files...'}
              placeholderTextColor={colors.placeholder}
              style={[styles.miniSearch, { textAlign: isRTL ? 'right' : 'left', borderColor }]}
            />
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', gap: 6, flexWrap: 'wrap' }}>
              {([
                ['newest', isRTL ? 'الأحدث' : 'Newest'],
                ['name', isRTL ? 'الاسم' : 'Name'],
                ['duration', isRTL ? 'المدة' : 'Duration'],
              ] as [SortKey, string][]).map(([k, lbl]) => (
                <TouchableOpacity
                  key={k}
                  onPress={() => setSortKey(k)}
                  style={[
                    styles.sortPill,
                    { borderColor },
                    sortKey === k && { backgroundColor: accent + '22', borderColor: accent },
                  ]}>
                  <Text style={[styles.sortTxt, sortKey === k && { color: accent, fontWeight: '800' }]}>{lbl}</Text>
                </TouchableOpacity>
              ))}
              {!selectMode && filteredTracks.length > 0 && onEnterSelectMode && (
                <TouchableOpacity
                  onPress={onEnterSelectMode}
                  style={[
                    styles.sortPill,
                    {
                      borderColor: 'rgba(34,197,94,0.45)',
                      backgroundColor: isDark ? 'rgba(34,197,94,0.12)' : 'rgba(34,197,94,0.10)',
                      marginLeft: isRTL ? 0 : 'auto',
                      marginRight: isRTL ? 'auto' : 0,
                    },
                  ]}>
                  <Text style={[styles.sortTxt, { color: '#22C55E', fontWeight: '800' }]}>
                    {isRTL ? '✓ تحديد' : '✓ Select'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {selectMode && (
          <View
            style={{
              flexDirection: isRTL ? 'row-reverse' : 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingVertical: 8,
              paddingHorizontal: 10,
              borderRadius: 12,
              backgroundColor: isDark ? 'rgba(34,197,94,0.12)' : 'rgba(34,197,94,0.10)',
              borderWidth: 1,
              borderColor: 'rgba(34,197,94,0.35)',
              gap: 8,
            }}>
            <Text style={{ color: '#22C55E', fontSize: 13.5, fontWeight: '800' }}>
              {isRTL ? `${selectedIds.length} محدد` : `${selectedIds.length} selected`}
            </Text>
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
              {filteredTracks.length > 0 && (() => {
                const selectedSet = new Set(selectedIds);
                const allVisibleSelected = filteredTracks.every((t) => selectedSet.has(t.id));
                return (
                  <TouchableOpacity
                    onPress={() => onSelectAllVisible?.(filteredTracks.map((t) => t.id))}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                    <Text style={{ color: accent, fontSize: 13, fontWeight: '700' }}>
                      {allVisibleSelected
                        ? isRTL ? 'إلغاء تحديد الكل' : 'Deselect All'
                        : isRTL ? 'تحديد الكل' : 'Select All'}
                    </Text>
                  </TouchableOpacity>
                );
              })()}
              <TouchableOpacity
                onPress={() => onCancelSelectMode?.()}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                <Text style={{ color: colors.textSecondary, fontSize: 13, fontWeight: '700' }}>
                  {isRTL ? 'إلغاء' : 'Cancel'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {filteredTracks.length === 0 ? (
          <Text style={[styles.emptyTxt, { textAlign: isRTL ? 'right' : 'left' }]}>
            {offlineTracks.length === 0
              ? isRTL
                ? 'لا توجد ملفات منزّلة بعد. استخدم شريط الجلب أعلاه أو زر «استيراد» لحفظ المقاطع وتشغيلها بدون إنترنت.'
                : 'No downloaded files yet. Use the fetcher above or tap Import to save tracks offline.'
              : isRTL
              ? 'لا توجد ملفات مطابقة لهذا المجلد أو البحث.'
              : 'No files match this folder or filter.'}
          </Text>
        ) : (
          filteredTracks.slice(0, renderLimit).map((t) => {
            const isSelected = selectMode && selectedIds.includes(t.id);
            return (
              <View key={t.id} style={[styles.fileRow, { borderTopColor: borderColor, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => (selectMode ? onToggleSelectTrack?.(t.id) : onPlayTrack(t, filteredTracks))}
                  style={[styles.fileMain, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  {selectMode && (
                    <View
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 11,
                        borderWidth: isSelected ? 0 : 1.8,
                        borderColor: isSelected ? '#22C55E' : colors.textSecondary,
                        backgroundColor: isSelected ? '#22C55E' : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}>
                      {isSelected && (
                        <View
                          style={{
                            width: 10,
                            height: 5.5,
                            borderLeftWidth: 2.2,
                            borderBottomWidth: 2.2,
                            borderColor: '#FFFFFF',
                            transform: [{ rotate: '-45deg' }, { translateY: -1 }],
                          }}
                        />
                      )}
                    </View>
                  )}
                  <Artwork uri={t.artworkURL} size={46} radius={10} accent={accent} iconSize={18} />
                  <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                    <Text numberOfLines={1} style={[styles.fileTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
                      {cleanTrackTitle(t.title)}
                    </Text>
                    <Text numberOfLines={1} style={styles.fileSub}>
                      {t.artist}
                      {t.duration > 0 ? ` · ${fmtTime(t.duration)}` : ''}
                      {t.folderId && folderNameMap[t.folderId] ? ` · ${folderNameMap[t.folderId]}` : ''}
                    </Text>
                  </View>
                </TouchableOpacity>
                {!selectMode && folders.length > 0 && (
                  <TouchableOpacity onPress={() => setMoveTarget(t)} style={[styles.smallAction, { borderColor }]}>
                    <Text style={{ color: '#E5E5EA', fontSize: 12.5, fontWeight: '700' }}>▤</Text>
                  </TouchableOpacity>
                )}
                {!selectMode && onLongPressTrack && (
                  <TouchableOpacity
                    onPress={(e) => {
                      e?.stopPropagation?.();
                      onLongPressTrack(t);
                    }}
                    hitSlop={{ top: 10, bottom: 10, left: 8, right: 10 }}
                    accessibilityLabel={isRTL ? 'خيارات الأغنية' : 'Track options'}
                    style={{ width: 30, height: 34, alignItems: 'center', justifyContent: 'center' }}>
                    <MoreDotsIcon size={18} color={colors.textSecondary} />
                  </TouchableOpacity>
                )}
              </View>
            );
          })
        )}
        {selectMode && <View style={{ height: 84 }} />}
      </View>

      {/* Quality Picker Sheet */}
      <Modal
        visible={showQualitySheet}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowQualitySheet(false)}>
        <View style={styles.sheetRoot}>
          <View style={[styles.sheetHeader, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <Text style={styles.sheetTitle}>{isRTL ? 'اختيار الجودة والصيغة' : 'Choose Format & Quality'}</Text>
            <TouchableOpacity onPress={() => setShowQualitySheet(false)}>
              <Text style={{ color: accent, fontWeight: '700', fontSize: 15 }}>{isRTL ? 'إغلاق' : 'Close'}</Text>
            </TouchableOpacity>
          </View>

          {extracted && (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
              <View style={[styles.previewRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                {extracted.thumbnail ? (
                  <Image source={{ uri: extracted.thumbnail }} style={styles.previewThumb} resizeMode="cover" />
                ) : (
                  <Artwork uri={undefined} size={68} radius={12} accent={accent} iconSize={26} />
                )}
                <Text numberOfLines={2} style={[styles.previewTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
                  {extracted.title}
                </Text>
              </View>

              {audioFormats.length > 0 && (
                <View style={styles.group}>
                  <Text style={[styles.groupTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
                    {isRTL ? 'الصوت (Audio — MP3 / M4A)' : 'Audio (MP3 / M4A)'}
                  </Text>
                  {audioFormats.map((f) => {
                    const unsupported = IOS_UNSUPPORTED.has(f.ext.toLowerCase());
                    return (
                      <TouchableOpacity
                        key={`aud-${f.id}`}
                        onPress={() => handleSelectFormat(f)}
                        style={[
                          styles.fmtRow,
                          {
                            backgroundColor: unsupported ? 'rgba(255,69,58,0.10)' : colors.card,
                            borderColor: unsupported ? 'rgba(255,69,58,0.35)' : borderColor,
                            flexDirection: isRTL ? 'row-reverse' : 'row',
                          },
                        ]}>
                        <View style={[styles.fmtBadge, { backgroundColor: unsupported ? '#FF453A33' : accent + '33' }]}>
                          <Text style={[styles.fmtBadgeTxt, { color: unsupported ? '#FF6B6B' : accent }]}>{f.ext.toUpperCase()}</Text>
                        </View>
                        <Text style={[styles.fmtQuality, { textAlign: isRTL ? 'right' : 'left' }]}>
                          {f.quality}
                          {unsupported ? (isRTL ? ' · غير مدعوم على iOS' : ' · Not iOS') : ''}
                        </Text>
                        {f.filesize ? <Text style={styles.fmtSize}>{formatSize(f.filesize)}</Text> : null}
                        <Text style={{ color: unsupported ? '#FF6B6B' : colors.text, fontWeight: '800', fontSize: 16 }}>
                          {unsupported ? '!' : '↓'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {videoFormats.length > 0 && (
                <View style={styles.group}>
                  <Text style={[styles.groupTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
                    {isRTL ? 'الفيديو (Video — MP4)' : 'Video (MP4 Qualities)'}
                  </Text>
                  {videoFormats.map((f) => (
                    <TouchableOpacity
                      key={`vid-${f.id}`}
                      onPress={() => handleSelectFormat(f)}
                      style={[styles.fmtRow, { backgroundColor: colors.card, borderColor, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                      <View style={[styles.fmtBadge, { backgroundColor: '#0A84FF33' }]}>
                        <Text style={[styles.fmtBadgeTxt, { color: '#5AC8FA' }]}>{f.ext.toUpperCase()}</Text>
                      </View>
                      <Text style={[styles.fmtQuality, { textAlign: isRTL ? 'right' : 'left' }]}>{f.quality}</Text>
                      {f.filesize ? <Text style={styles.fmtSize}>{formatSize(f.filesize)}</Text> : null}
                      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>↓</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </ScrollView>
          )}
        </View>
      </Modal>

      {/* New Folder Modal */}
      <Modal
        visible={showNewFolder}
        transparent
        animationType="fade"
        onRequestClose={() => setShowNewFolder(false)}>
        <View style={styles.overlayBg}>
          <View style={[styles.renameBox, { borderColor }]}>
            <Text style={[styles.cardTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
              {isRTL ? 'إنشاء مجلد جديد' : 'New Folder'}
            </Text>
            <TextInput
              value={newFolderDraft}
              onChangeText={setNewFolderDraft}
              autoFocus
              style={[styles.input, { textAlign: isRTL ? 'right' : 'left', borderColor }]}
              placeholder={isRTL ? 'مثال: موسيقى السيارة، دراسة...' : 'e.g. Workout, Study...'}
              placeholderTextColor={colors.placeholder}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setShowNewFolder(false)}
                style={[styles.btn, { flex: 1, backgroundColor: colors.chipBg }]}>
                <Text style={[styles.btnTxt, { color: colors.text }]}>{isRTL ? 'إلغاء' : 'Cancel'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  const n = newFolderDraft.trim();
                  if (n) onCreateFolder(n);
                  setShowNewFolder(false);
                }}
                style={[styles.btn, { flex: 1, backgroundColor: accent }]}>
                <Text style={styles.btnTxt}>{isRTL ? 'إنشاء' : 'Create'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Move to Folder Picker Modal */}
      <Modal
        visible={Boolean(moveTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setMoveTarget(null)}>
        <View style={styles.overlayBg}>
          <View style={[styles.renameBox, { borderColor }]}>
            <Text style={[styles.cardTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
              {isRTL ? 'نقل الملف إلى مجلد' : 'Move File to Folder'}
            </Text>
            <TouchableOpacity
              onPress={() => {
                if (moveTarget) onMoveTrackToFolder(moveTarget.id, undefined);
                setMoveTarget(null);
              }}
              style={[styles.moveRow, { borderColor }]}>
              <Text style={[styles.moveTxt, { textAlign: isRTL ? 'right' : 'left' }]}>
                {isRTL ? 'بدون مجلد (الكل)' : 'Unfiled (All)'}
              </Text>
            </TouchableOpacity>
            {folders.map((f) => (
              <TouchableOpacity
                key={f.id}
                onPress={() => {
                  if (moveTarget) onMoveTrackToFolder(moveTarget.id, f.id);
                  setMoveTarget(null);
                }}
                style={[
                  styles.moveRow,
                  { borderColor },
                  moveTarget?.folderId === f.id && { backgroundColor: accent + '33', borderColor: accent },
                ]}>
                <Text style={[styles.moveTxt, { textAlign: isRTL ? 'right' : 'left' }]}>{f.name}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              onPress={() => setMoveTarget(null)}
              style={[styles.btn, { backgroundColor: colors.chipBg, marginTop: 4 }]}>
              <Text style={[styles.btnTxt, { color: colors.text }]}>{isRTL ? 'إغلاق' : 'Close'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Rename Modal */}
      <Modal
        visible={Boolean(renameTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameTarget(null)}>
        <View style={styles.overlayBg}>
          <View style={[styles.renameBox, { borderColor }]}>
            <Text style={[styles.cardTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
              {isRTL ? 'إعادة تسمية الملف' : 'Rename File'}
            </Text>
            <TextInput
              value={renameDraft}
              onChangeText={setRenameDraft}
              autoFocus
              style={[styles.input, { textAlign: isRTL ? 'right' : 'left', borderColor }]}
              placeholder={isRTL ? 'الاسم الجديد' : 'New title'}
              placeholderTextColor={colors.placeholder}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setRenameTarget(null)}
                style={[styles.btn, { flex: 1, backgroundColor: colors.chipBg }]}>
                <Text style={[styles.btnTxt, { color: colors.text }]}>{isRTL ? 'إلغاء' : 'Cancel'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  const n = renameDraft.trim();
                  if (renameTarget && n) onRenameTrack(renameTarget.id, n);
                  setRenameTarget(null);
                }}
                style={[styles.btn, { flex: 1, backgroundColor: accent }]}>
                <Text style={styles.btnTxt}>{isRTL ? 'حفظ' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) => StyleSheet.create({
  wrap: { paddingHorizontal: 16, gap: 14, paddingTop: 4 },
  card: {
    borderRadius: 22,
    padding: 15,
    gap: 11,
    borderWidth: 1,
  },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  listHead: { alignItems: 'center', justifyContent: 'space-between' },
  statsRow: { alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2 },
  statBox: { flex: 1, alignItems: 'center', gap: 2 },
  statVal: { color: colors.text, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statLbl: { color: colors.textSecondary, fontSize: 11.5, fontWeight: '600' },
  statDivider: { width: 0.7, height: 26, backgroundColor: colors.border },
  toolRow: { gap: 8 },
  toolPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 0.9,
    backgroundColor: isDark ? 'rgba(255,255,255,0.09)' : '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolTxt: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
  inputRow: { gap: 8, alignItems: 'center' },
  input: {
    backgroundColor: colors.inputBg,
    borderWidth: 0.8,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
  },
  miniSearch: {
    backgroundColor: colors.inputBg,
    borderWidth: 0.8,
    color: colors.text,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 16,
    borderWidth: 0.8,
    backgroundColor: colors.chipBg,
  },
  chipTxt: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
  sortPill: {
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 12,
    borderWidth: 0.7,
    backgroundColor: colors.chipBg,
  },
  sortTxt: { color: colors.textSecondary, fontSize: 11.5, fontWeight: '600' },
  btn: { paddingHorizontal: 16, paddingVertical: 11, borderRadius: 14, alignItems: 'center', justifyContent: 'center', minWidth: 72 },
  btnTxt: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  errorTxt: { color: isDark ? '#FF7D8E' : '#D92D20', fontSize: 12.5, lineHeight: 18 },
  lastResult: { padding: 10, borderRadius: 12, borderWidth: 0.9, backgroundColor: colors.cardAlt },
  lastResultTxt: { color: colors.text, fontSize: 13, fontWeight: '600' },
  dlItem: { gap: 6, paddingVertical: 4 },
  dlTop: { alignItems: 'center', gap: 8 },
  dlTitle: { color: colors.text, fontSize: 13.5, fontWeight: '700' },
  dlMeta: { color: colors.textSecondary, fontSize: 11.5 },
  dlPct: { fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3 },
  emptyTxt: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  fileRow: { alignItems: 'center', gap: 8, paddingTop: 10, borderTopWidth: 0.6 },
  fileMain: { flex: 1, alignItems: 'center', gap: 10 },
  fileTitle: { color: colors.text, fontSize: 14.5, fontWeight: '700' },
  fileSub: { color: colors.textSecondary, fontSize: 12, marginTop: 1 },
  smallAction: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 0.8,
    backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetRoot: { flex: 1, backgroundColor: colors.modalBg },
  sheetHeader: { alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 0.8, borderBottomColor: colors.border },
  sheetTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  previewRow: { alignItems: 'center', gap: 12 },
  previewThumb: { width: 68, height: 68, borderRadius: 12, backgroundColor: colors.card },
  previewTitle: { flex: 1, color: colors.text, fontSize: 15.5, fontWeight: '700', lineHeight: 22 },
  group: { gap: 8 },
  groupTitle: { color: colors.textSecondary, fontSize: 13.5, fontWeight: '700', marginBottom: 2 },
  fmtRow: { alignItems: 'center', gap: 10, padding: 13, borderRadius: 14, borderWidth: 0.8 },
  fmtBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
  fmtBadgeTxt: { fontSize: 11.5, fontWeight: '800' },
  fmtQuality: { flex: 1, color: colors.text, fontSize: 14.5, fontWeight: '700' },
  fmtSize: { color: colors.textSecondary, fontSize: 12 },
  overlayBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.62)', justifyContent: 'center', padding: 24 },
  renameBox: {
    backgroundColor: colors.sheetBg,
    borderWidth: 1,
    borderTopColor: colors.borderStrong,
    borderRadius: 22,
    padding: 18,
    gap: 12,
  },
  moveRow: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 0.8,
    backgroundColor: colors.card,
  },
  moveTxt: { color: colors.text, fontSize: 14.5, fontWeight: '700' },
});
