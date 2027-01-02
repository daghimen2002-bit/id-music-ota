import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Clipboard,
  Easing,
  FlatList,
  Image,
  InteractionManager,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Linking,
  Modal,
  PanResponder,
  Platform,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Artwork } from './src/components/Artwork';
import { LiquidGlassLayer, SpringPressable } from './src/components/LiquidGlass';
import { MarqueeText } from './src/components/MarqueeText';
import { MiniShazamBars } from './src/components/MiniShazamBars';
import { triggerTapHaptic } from './src/utils/tapHaptics';
import { IOS_EASE_OUT, IOS_PILL_SPRING, IOS_SCREEN_SPRING, IOS_SHEET_SPRING, iosSpring } from './src/utils/iosPhysics';
import { getCachedDominantColors, peekCachedDominantColors } from './src/utils/dominantColorCache';
import { LiquidTabBar } from './src/components/LiquidTabBar';
import { VirtualizedTrackList } from './src/components/VirtualizedTrackList';
import { DraggableLibraryPillBar } from './src/components/DraggableLibraryPillBar';
import {
  ChevronIcon,
  DownloadArrowIcon,
  GlobeSvgIcon,
  SettingsIconBadge,
  SparklesSvgIcon,
  TrashSvgIcon,
  WifiSvgIcon,
} from './src/components/SettingsIcons';
import {
  clearGeminiApiKey,
  loadGeminiApiKey,
  saveGeminiApiKey,
} from './src/services/geminiLyrics';
import { BackChevronIcon, CopyLinkIcon, DiagonalFillArrowIcon, DownloadedCheckBadge, EditPencilIcon, HeartVectorIcon, HistoryClockIcon, MoreDotsIcon, NextIcon, NotificationBellIcon, PauseIcon, PinVectorIcon, PlayIcon, SelectCheckIcon, ShareTrayIcon, TabHomeIcon, TabLibraryIcon, TabSearchIcon, TabSettingsIcon, TabVideosIcon, TrashIcon, WhatsAppIcon } from './src/components/PlayerIcons';
import { SFSymbol } from './src/components/SFSymbol';
import { TrackRow } from './src/components/TrackRow';
import { NowPlayingModal } from './src/components/NowPlayingModal';
import { YouTubePlayerModal } from './src/components/YouTubePlayerModal';
import { AcrylicBackdrop } from './src/components/AcrylicBackdrop';
import { MediaFetcherSection, type ActiveDownloadMeta } from './src/components/MediaFetcherSection';
import { getStrings } from './src/i18n';

const MemoDraggableLibraryPillBar = React.memo(DraggableLibraryPillBar);
const MemoMediaFetcherSection = React.memo(MediaFetcherSection);
import {
  fetchArchiveAlbumTracks,
  fetchAudiusPlaylistTracks,
  fetchTrendingPlaylists,
  fetchTrendingTracks,
  searchAudius,
} from './src/services/api';
import {
  loadJamendoClientId,
  loadYouTubeAPIKey,
  saveJamendoClientId,
  saveYouTubeAPIKey,
  searchYouTubeAPI,
  searchYouTubeMusicAPI,
} from './src/services/youtube';
import { clearEnrichAttemptedId, enrichLocalTrack, fetchCanonicalTrackMeta, hasMessyDownloadedTitle, isPlaceholderArtist, isTaglessUUIDTrack, loadEnrichAttemptedIds, sanitizeDownloadedFilename, saveEnrichAttemptedIds } from './src/services/metadata';
import { AudioEvents, BrowserEvents, DownloadEvents, NativeAudio, NativeBrowser, NativeOTA, NativeStorage } from './src/services/native';
import NetInfo from '@react-native-community/netinfo';
import {
  AudioEngineEvents,
  BgDownloadEvents,
  FastKV,
  IDBlurView,
  IncomingMediaEvents,
  NativeAudioEngine,
  NativeAudioTools,
  NativeBackgroundDownload,
  NativeDevice,
  NativeFileSystem,
  NativeHaptics,
  prepareMusicHaptics,
  NativeIncomingMedia,
  NativeMediaPicker,
  NativeShare,
  NativeSystem,
  NativeVideoCover,
  NativeWifiTransfer,
  NativeYouTubeControl,
  WifiTransferEvents,
  runNativeDiagnosticsAndConfirmHealth,
  signInWithAppleNative,
  signInWithGoogleNative,
} from './src/services/nativeV3';
import { SafeAreaProvider } from 'react-native-safe-area-context';

// Warm up the CoreHaptics music engine (no-op if unsupported).
prepareMusicHaptics();
import LinearGradient from 'react-native-linear-gradient';
import FastImage from 'react-native-fast-image';
import { FormatDownloadModal } from './src/components/FormatDownloadModal';
import { VideosTab, type GalleryVideoItem } from './src/components/VideosTab';
import { LocalVideoPlayerOverlay } from './src/components/LocalVideoPlayerOverlay';
import { isTrackManuallyEdited, markTrackManuallyEdited, resetAuditCooldowns, runLibraryAuditPool } from './src/services/libraryAuditor';
import {
  enableArtworkCachingAfterBoot,
  exportArtworkCacheSnapshot,
  handleArtworkDownloadComplete,
  handleArtworkDownloadError,
  hydrateArtworkCacheFromStorage,
  initArtworkCacheSync,
  isArtworkCacheDownloadId,
  resolveLocalSandboxUri,
  runBackgroundHdCoverMigration,
  saveOriginalArtworkToCovers,
  upgradeSingleTrackHdCover,
} from './src/services/artworkCache';
import { upgradeArtworkUrl } from './src/utils/artworkUrl';
import {
  clearCachedLyricsForTrack,
  clearTrackNotFound,
  exportLyricsCloudSnapshot,
  fetchSyncedLyrics,
  findCachedLyricsForTrack,
  findFuzzyLyricsInRecord,
  getCanonicalLyricsKeys,
  markTrackNotFound,
  mergeLyricsCloudSnapshot,
  normalizeTrackKey,
  saveSyncedOrCustomLyricsToCache,
  startBackgroundLyricsIndexer,
  subscribeLyricsChanged,
} from './src/services/lyrics';
import { emitPlaybackTime, getPlaybackTime, subscribePlaybackTime } from './src/services/playbackProgress';
import {
  exchangePairingCode,
  loadCloudSession,
  pullLibraryFromCloud,
  pushLibraryToCloud,
  refreshSession,
  saveCloudSession,
  stripDeviceLocalTrackForCloud,
  SYNC_BASE_URL,
  type CloudSession,
  type CloudSyncV2Extras,
  type CustomLyricsMetaEntry,
} from './src/services/cloudSync';
import { SyncedTrackActionModal } from './src/components/SyncedTrackActionModal';
import {
  exportListeningStatsSnapshot,
  isPreviewTrack,
  mergeListeningStatsSnapshot,
  recordListeningTick,
  recordTrackPlay,
  setStatsAccountScope,
} from './src/services/listeningStats';
import { StatsModal } from './src/components/StatsModal';
import { SpeedDialGrid } from './src/components/SpeedDialGrid';
import {
  buildSpeedDialTracks,
  isTrackPinned,
  loadCachedSpeedDial,
  loadPinnedTracks,
  savePinnedTracks,
} from './src/services/ytmSpeedDial';
import { ThemeProvider, useAppTheme, type ThemeColors } from './src/theme/ThemeContext';
import {
  cleanTrackTitle,
  THEMES,
  type AppLang,
  type HapticsIntensity,
  type OTAInfo,
  type OTAManifest,
  type PersistedState,
  type Playlist,
  type RepeatMode,
  type SearchFilter,
  type ThemeStyle,
  type Track,
  getTrackVideoThumbUri,
  isVideoOrExtractedTrack,
} from './src/types';

const STORE_KEY = 'idmusic_state_v2';
const CUSTOM_LYRICS_KEY = 'idmusic_custom_lyrics_v1';

function normalizeRepeatMode(raw: unknown): RepeatMode {
  return raw === 'one' || raw === 'all' ? raw : 'off';
}

const DEFAULT_STATE: PersistedState = {
  favorites: [],
  playlists: [],
  recentlyPlayed: [],
  recentSearches: [],
  recentSearchTracks: [],
  offlineTracks: [],
  customLyrics: {},
  themeStyle: 'appleMusic',
  language: 'ar',
  hapticsEnabled: true,
  hapticsIntensity: 'strong',
  repeatMode: 'off',
};

const INTENSITY_VAL: Record<HapticsIntensity, number> = {
  light: 0.60,
  medium: 0.85,
  strong: 1.0,
};

const FAST_SPEED_DIAL_KEY = 'idmusic_sd_fast_v1';

function readInitialStateSync(): { state: PersistedState; hasSyncState: boolean } {
  try {
    const raw = FastKV.getString(STORE_KEY);
    const lyricsRaw = FastKV.getString(CUSTOM_LYRICS_KEY);
    let parsedLyrics: Record<string, string> = {};
    if (lyricsRaw) {
      try {
        const lp = JSON.parse(lyricsRaw);
        if (lp && typeof lp === 'object') parsedLyrics = lp;
      } catch {}
    }
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          state: {
            ...DEFAULT_STATE,
            ...parsed,
            repeatMode: normalizeRepeatMode(parsed.repeatMode),
            customLyrics: {
              ...(parsed?.customLyrics && typeof parsed.customLyrics === 'object' ? parsed.customLyrics : {}),
              ...parsedLyrics,
            },
          },
          hasSyncState: true,
        };
      }
    }
  } catch {}
  return { state: DEFAULT_STATE, hasSyncState: false };
}

function readInitialSpeedDialSync(): Track[] {
  try {
    const raw = FastKV.getString(FAST_SPEED_DIAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

function preloadTopArtworks(tracks: Track[], maxCount = 12): void {
  try {
    const sources: Array<{ uri: string; priority?: any; cache?: any }> = [];
    const seen = new Set<string>();
    for (const t of tracks) {
      const u = t?.artworkURL;
      if (!u || !/^(https?|file):\/\//i.test(u) || seen.has(u)) continue;
      seen.add(u);
      sources.push({
        uri: u,
        priority: FastImage.priority?.high,
        cache: FastImage.cacheControl?.immutable,
      });
      if (sources.length >= maxCount) break;
    }
    if (sources.length > 0 && FastImage?.preload) {
      FastImage.preload(sources);
    }
  } catch {}
}

function extractYTIdFromTrack(t: Track): string | null {
  if (!t) return null;
  const anyT = t as any;
  const candidates = [
    t.youtubeVideoId,
    anyT.youtubeId,
    anyT.videoId,
    anyT.ytId,
    anyT.mediaId,
    anyT.sourceUrl,
    anyT.originalUrl,
    t.externalURL,
    t.streamURL,
    t.downloadURL,
    t.artworkURL,
    t.remoteArtworkURL,
    t.id,
    t.localFileName,
    t.localPath,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const s = String(raw).trim();
    if (!s) continue;
    if (/^[0-9A-Za-z_-]{11}$/.test(s)) return s;
    const prefixed = /^(?:offline|ytm?|youtube)[:_-]([0-9A-Za-z_-]{11})(?:$|[._-])/.exec(s);
    if (prefixed) return prefixed[1];
    const urlMatch =
      /[?&]v=([0-9A-Za-z_-]{11})(?:$|[&?/])/.exec(s) ||
      /youtu\.be\/([0-9A-Za-z_-]{11})(?:$|[&?/])/.exec(s) ||
      /youtube\.com\/(?:embed|shorts|live|v)\/([0-9A-Za-z_-]{11})(?:$|[&?/])/.exec(s) ||
      /ytimg\.com\/vi(?:_webp)?\/([0-9A-Za-z_-]{11})\//.exec(s);
    if (urlMatch) return urlMatch[1];
  }
  return null;
}

function getCopyableSourceUrl(t: Track): string {
  const ytId = extractYTIdFromTrack(t);
  if (ytId) return `https://www.youtube.com/watch?v=${ytId}`;
  const isBadUrl = (u: string) =>
    !u ||
    !/^https?:\/\//i.test(u) ||
    /(?:googlevideo\.com|workercdn\.com|ytsave\.|\/extract(?:\?|$))/i.test(u);
  const candidates = [t.externalURL, t.downloadURL, t.streamURL];
  for (const raw of candidates) {
    const u = (raw || '').trim();
    if (!isBadUrl(u)) return u;
  }
  return '';
}

const HIDDEN_HOME_KEY_BASE = 'idmusic_hidden_home_v1';
const OTA_FALLBACK_MANIFEST_URL = 'https://raw.githubusercontent.com/daghimen2002-bit/id-music-updates/main/ota/v3/ota-manifest.json';

const CURRENT_OTA_RELEASE_NOTES_AR: string[] = [
  'سجل تحديثات مرقّم داخل نافذة الإشعارات يعرض تفاصيل كل تحديث متاح والحالي.',
  'خيار "إزالة من الرئيسية" في قائمة (⋯) لبطاقات الصفحة الرئيسية مع زر تراجع فوري وحركة طي سلسة.',
  'تسع تحسينات حركية جديدة: إطار مضيء للأغنية الحالية، سحب سريع في المكتبة، تموج زجاجي ±10ث، ارتفاع صفوف القائمة، وخلفية متدرجة حية.',
];

const CURRENT_OTA_RELEASE_NOTES_EN: string[] = [
  'Numbered OTA release notes inside the Notifications modal for both new and installed updates.',
  'New "Remove from Home" action in Home tile (⋯) menus with smooth collapse animation and an Undo toast.',
  'Nine iOS 26 motion upgrades: active playing rim, swipe actions in Library, tab icon micro-motion, ±10s glass ripple, queue lift & reflow, and living mesh backdrop.',
];

async function loadHiddenHomeIds(uid?: string | null): Promise<string[]> {
  try {
    const key = `${HIDDEN_HOME_KEY_BASE}_${uid && uid.trim() ? uid.trim() : 'guest'}`;
    const raw = (await NativeStorage.getItem(key)) || '';
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x.length > 0) : [];
  } catch {
    return [];
  }
}

async function saveHiddenHomeIds(ids: string[], uid?: string | null): Promise<void> {
  try {
    const key = `${HIDDEN_HOME_KEY_BASE}_${uid && uid.trim() ? uid.trim() : 'guest'}`;
    await NativeStorage.setItem(key, JSON.stringify(ids.slice(0, 200)));
  } catch {}
}

type LibraryCatKey = 'downloaded' | 'favorites' | 'songs' | 'fetcher' | 'stats';
const DEFAULT_LIB_CAT_ORDER: LibraryCatKey[] = ['downloaded', 'favorites', 'songs', 'fetcher', 'stats'];
const LIB_CAT_ORDER_KEY = 'idmusic_lib_cat_order_v1';
const LIB_CAT_ORDER_TS_KEY = 'idmusic_lib_cat_order_ts_v1';
const PINNED_TS_KEY = 'idmusic_speed_dial_pinned_ts_v1';
const CUSTOM_LYRICS_META_KEY = 'idmusic_custom_lyrics_meta_v1';
const V2_FIRST_PUSH_KEY = 'idmusic_cloud_v2_first_push_v1';

function getTrackIdentityKey(t: Track): string {
  const yt =
    t.youtubeVideoId ||
    (t as any).videoId ||
    (t.externalURL && t.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
    '';
  if (yt) return `yt:${yt}`;
  const titleNorm = cleanTrackTitle(t.title || '')
    .toLowerCase()
    .replace(/[^\u0600-\u06FFa-z0-9]+/g, '');
  const artistNorm = (t.artist || '')
    .toLowerCase()
    .replace(/^(?:offline|youtube(?:\s+music)?|local)$/i, '')
    .replace(/[^\u0600-\u06FFa-z0-9]+/g, '');
  if (titleNorm && artistNorm) return `meta:${artistNorm}|${titleNorm}`;
  if (titleNorm) return `title:${titleNorm}`;
  return t.id || '';
}

function getTrackCanonicalKeys(t: Track | null | undefined): string[] {
  if (!t) return [];
  const keys: string[] = [];
  if (t.id) keys.push(`id:${t.id}`);
  const yt =
    t.youtubeVideoId ||
    (t as any).videoId ||
    (t.externalURL && t.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
    '';
  if (yt) keys.push(`yt:${yt}`);
  if (t.driveAudioFileId) keys.push(`drv:${t.driveAudioFileId}`);
  const titleNorm = normalizeTrackKey(cleanTrackTitle(t.title || ''));
  const artistRaw = (t.artist || '').replace(/^(?:offline|youtube(?:\s+music)?|local)$/i, '');
  const artistNorm = normalizeTrackKey(artistRaw);
  if (titleNorm && artistNorm) keys.push(`meta:${artistNorm}|${titleNorm}`);
  else if (titleNorm) keys.push(`title:${titleNorm}`);
  return keys;
}

function tracksMatchByIdentity(a: Track | null | undefined, b: Track | null | undefined): boolean {
  if (!a || !b) return false;
  if (a.id && b.id && a.id === b.id) return true;
  const ytA =
    a.youtubeVideoId ||
    (a as any).videoId ||
    (a.externalURL && a.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
    '';
  const ytB =
    b.youtubeVideoId ||
    (b as any).videoId ||
    (b.externalURL && b.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
    '';
  if (ytA && ytB && ytA === ytB) return true;
  if (a.driveAudioFileId && b.driveAudioFileId && a.driveAudioFileId === b.driveAudioFileId) return true;

  const titleA = normalizeTrackKey(cleanTrackTitle(a.title || ''));
  const titleB = normalizeTrackKey(cleanTrackTitle(b.title || ''));
  const artA = normalizeTrackKey((a.artist || '').replace(/^(?:offline|youtube(?:\s+music)?|local)$/i, ''));
  const artB = normalizeTrackKey((b.artist || '').replace(/^(?:offline|youtube(?:\s+music)?|local)$/i, ''));

  if (titleA && titleB && titleA === titleB) {
    if (!artA || !artB) return true;
    return artA === artB || artA.includes(artB) || artB.includes(artA);
  }
  const combinedA = normalizeTrackKey(`${cleanTrackTitle(a.title || '')} ${artA}`);
  const combinedB = normalizeTrackKey(`${cleanTrackTitle(b.title || '')} ${artB}`);
  if (combinedA && combinedB && combinedA === combinedB && combinedA.split(' ').length >= 2) {
    return true;
  }
  return false;
}

function dedupeTracksByIdentity(list: Track[], sortByRecent = false): Track[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  const ordered = sortByRecent
    ? [...list].sort((a, b) => (b.playedAt || b.addedAt || 0) - (a.playedAt || a.addedAt || 0))
    : list;
  const out: Track[] = [];
  for (const item of ordered) {
    if (!item || (!item.id && !item.title)) continue;
    const idx = out.findIndex((existing) => tracksMatchByIdentity(existing, item));
    if (idx === -1) {
      out.push(item);
    } else {
      const ex = out[idx];
      const exTime = ex.playedAt || ex.addedAt || 0;
      const itTime = item.playedAt || item.addedAt || 0;
      const newer = itTime > exTime ? item : ex;
      const older = itTime > exTime ? ex : item;
      const bestArtwork =
        (newer.artworkURL && /^file:\/\//i.test(newer.artworkURL) ? newer.artworkURL : undefined) ||
        (older.artworkURL && /^file:\/\//i.test(older.artworkURL) ? older.artworkURL : undefined) ||
        newer.artworkURL ||
        older.artworkURL;
      const localDonor = newer.localPath ? newer : older.localPath ? older : newer;
      out[idx] = {
        ...older,
        ...newer,
        ...(localDonor.localPath
          ? { localPath: localDonor.localPath, localFileName: localDonor.localFileName, isOffline: true }
          : {}),
        youtubeVideoId: newer.youtubeVideoId || older.youtubeVideoId,
        driveAudioFileId: newer.driveAudioFileId || older.driveAudioFileId,
        driveCoverFileId: newer.driveCoverFileId || older.driveCoverFileId,
        remoteArtworkURL: newer.remoteArtworkURL || older.remoteArtworkURL,
        ...(bestArtwork ? { artworkURL: bestArtwork } : {}),
        playedAt: Math.max(ex.playedAt || 0, item.playedAt || 0) || undefined,
      };
    }
  }
  return out;
}

function findCustomLyricsForTrack(
  track: Track | null | undefined,
  customLyrics: Record<string, string>,
  customLyricsMeta?: Record<string, CustomLyricsMetaEntry>,
): string {
  if (!track || !customLyrics) return '';
  if (customLyrics[track.id] && !customLyricsMeta?.[track.id]?.deleted) return customLyrics[track.id];
  for (const k of getCanonicalLyricsKeys(track)) {
    if (customLyrics[k] && !customLyricsMeta?.[k]?.deleted) return customLyrics[k];
  }
  const fuzzy = findFuzzyLyricsInRecord(
    track,
    customLyrics,
    (k) => {
      const m = customLyricsMeta?.[k];
      return m
        ? {
            title: m.title,
            artist: m.artist,
            youtubeVideoId: m.youtubeVideoId,
            titleNorm: m.titleNorm,
            artistNorm: m.artistNorm,
            updatedAt: m.updatedAt,
          }
        : undefined;
    },
    (val) => Boolean(val && typeof val === 'string' && val.trim().length > 0),
  );
  if (fuzzy?.value && !customLyricsMeta?.[fuzzy.key]?.deleted) {
    return fuzzy.value;
  }
  return '';
}

function normalizeLibraryCatOrder(raw: unknown): LibraryCatKey[] {
  const valid = new Set<LibraryCatKey>(DEFAULT_LIB_CAT_ORDER);
  const out: LibraryCatKey[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && valid.has(item as LibraryCatKey) && !out.includes(item as LibraryCatKey)) {
        out.push(item as LibraryCatKey);
      }
    }
  }
  for (const k of DEFAULT_LIB_CAT_ORDER) {
    if (!out.includes(k)) out.push(k);
  }
  return out;
}

function loadLibraryCatOrderSync(): LibraryCatKey[] {
  try {
    const raw = FastKV?.getString?.(LIB_CAT_ORDER_KEY);
    if (raw) return normalizeLibraryCatOrder(JSON.parse(raw));
  } catch {}
  return [...DEFAULT_LIB_CAT_ORDER];
}

function saveLibraryCatOrder(order: LibraryCatKey[], updatedAt?: number): void {
  const normalized = normalizeLibraryCatOrder(order);
  const json = JSON.stringify(normalized);
  const ts = String(updatedAt || Date.now());
  try { FastKV?.set?.(LIB_CAT_ORDER_KEY, json); } catch {}
  try { FastKV?.set?.(LIB_CAT_ORDER_TS_KEY, ts); } catch {}
  NativeStorage.setItem(LIB_CAT_ORDER_KEY, json).catch(() => {});
}

async function fetchLiveOTAManifestMeta(manifestUrl?: string): Promise<Partial<OTAManifest> | null> {
  const baseUrl = manifestUrl && /^https?:\/\//i.test(manifestUrl) ? manifestUrl : OTA_FALLBACK_MANIFEST_URL;
  const sep = baseUrl.includes('?') ? '&' : '?';
  try {
    const res = await fetch(`${baseUrl}${sep}t=${Date.now()}`, {
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || typeof json !== 'object') return null;
    return {
      otaVersion: typeof json.otaVersion === 'number' ? json.otaVersion : undefined,
      label: typeof json.label === 'string' ? json.label : undefined,
      notesAr: typeof json.notesAr === 'string' ? json.notesAr : undefined,
      notesEn: typeof json.notesEn === 'string' ? json.notesEn : undefined,
      releaseNotesAr: Array.isArray(json.releaseNotesAr) ? json.releaseNotesAr.map(String) : undefined,
      releaseNotesEn: Array.isArray(json.releaseNotesEn) ? json.releaseNotesEn.map(String) : undefined,
      releaseNotes: Array.isArray(json.releaseNotes) ? json.releaseNotes.map(String) : undefined,
    };
  } catch {
    return null;
  }
}

function getNumberedReleaseNotes(
  manifest: Partial<OTAManifest> | null | undefined,
  isRTL: boolean,
  fallbackIfCurrent = false,
): string[] {
  if (manifest) {
    const localized = isRTL ? manifest.releaseNotesAr : manifest.releaseNotesEn;
    if (Array.isArray(localized) && localized.length > 0) {
      return localized.map((s) => s.trim()).filter(Boolean);
    }
    if (Array.isArray(manifest.releaseNotes) && manifest.releaseNotes.length > 0) {
      return manifest.releaseNotes.map((s) => s.trim()).filter(Boolean);
    }
    const rawStr = (isRTL ? manifest.notesAr : manifest.notesEn) || manifest.notesEn || manifest.notesAr || '';
    const split = rawStr
      .split(/\r?\n|(?:\s*[•·]\s*)/)
      .map((s) => s.replace(/^\d+[.)]\s*/, '').trim())
      .filter(Boolean);
    if (split.length > 0) return split;
  }
  if (fallbackIfCurrent) {
    return isRTL ? CURRENT_OTA_RELEASE_NOTES_AR : CURRENT_OTA_RELEASE_NOTES_EN;
  }
  return [];
}

const OFFLINE_ALIAS_MAP: Record<string, string> = {
  bosny: 'بوسني',
  sultan: 'سلطان',
  omani: 'عماني',
  aalouch: 'علوش',
  alouch: 'علوش',
  maktooba: 'مكتوبه',
  leek: 'ليك',
  elissa: 'اليسا',
  amr: 'عمرو',
  diab: 'دياب',
  sherine: 'شيرين',
  tamer: 'تامر',
  hosny: 'حسني',
};

function normMatchStr(s: string): string {
  const base = (s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/\([^)]*(?:official|audio|video|lyric|lyrics|hd|4k|hq|live|offline|online)[^)]*\)/gi, ' ')
    .replace(/[^\u0600-\u06FFa-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return '';
  return base
    .split(' ')
    .filter((w) => w !== 'al' && w !== 'el' && w !== 'the')
    .map((w) => {
      const strippedAr = w.startsWith('ال') && w.length >= 4 ? w.slice(2) : w;
      return OFFLINE_ALIAS_MAP[w] || OFFLINE_ALIAS_MAP[strippedAr] || strippedAr;
    })
    .join(' ');
}

function isGenericArtistName(normArtist: string): boolean {
  return (
    !normArtist ||
    normArtist.length < 2 ||
    normArtist === 'unknown' ||
    normArtist === 'unknown artist' ||
    normArtist === 'audio' ||
    normArtist === 'music' ||
    normArtist === 'song' ||
    normArtist === 'saved video' ||
    normArtist === 'youtube' ||
    normArtist === 'فنان غير معروف' ||
    normArtist === 'غير معروف'
  );
}

function findMatchingOfflineTrack(t: Track, offlineTracks: Track[]): Track | undefined {
  if (!offlineTracks.length) return undefined;
  const valid = offlineTracks.filter((x) => Boolean(x.localFileName || x.localPath));
  if (!valid.length) return undefined;

  // 1. Exact ID or local file path/name
  const byExact = valid.find(
    (x) =>
      x.id === t.id ||
      (t.localPath && x.localPath === t.localPath) ||
      (t.localFileName && x.localFileName === t.localFileName),
  );
  if (byExact) return byExact;

  // 2. Shared YouTube ID or original external/download URL
  const tYt = extractYTIdFromTrack(t);
  const tExt = (t.externalURL || t.downloadURL || '').trim();
  const bySource = valid.find((x) => {
    const xYt = extractYTIdFromTrack(x);
    if (tYt && xYt && tYt === xYt) return true;
    const xExt = (x.externalURL || x.downloadURL || '').trim();
    if (tExt && xExt && tExt === xExt) return true;
    return false;
  });
  if (bySource) return bySource;

  // 3. Normalized title + artist (case-insensitive, trimmed, diacritics/punctuation/alias normalized)
  //    with optional duration tolerance when both durations exist
  const tt = normMatchStr(cleanTrackTitle(t.title));
  const ta = normMatchStr(t.artist).replace(/\s*\btopic\b$/i, '').trim();
  const taGeneric = isGenericArtistName(ta);
  const tCombined = normMatchStr(`${cleanTrackTitle(t.title)} ${taGeneric ? '' : ta}`);
  const tAllTokens = new Set(tCombined.split(' ').filter((w) => w.length >= 2));

  return valid.find((x) => {
    const xt = normMatchStr(cleanTrackTitle(x.title));
    const xa = normMatchStr(x.artist).replace(/\s*\btopic\b$/i, '').trim();
    const xaGeneric = isGenericArtistName(xa);

    const bothDur = t.duration > 20 && x.duration > 20;
    const durWithin3s = !bothDur || Math.abs(t.duration - x.duration) <= 3;
    const durPlausible = !bothDur || Math.abs(t.duration - x.duration) <= 15;

    const artistMatch =
      !taGeneric &&
      !xaGeneric &&
      (xa === ta || (xa.length >= 4 && ta.length >= 4 && (xa.includes(ta) || ta.includes(xa))));

    const titleMatch =
      Boolean(tt && xt) &&
      (tt === xt || (tt.length >= 4 && xt.length >= 4 && (xt.includes(tt) || tt.includes(xt))));

    if (artistMatch && titleMatch && durPlausible) return true;

    // Cross-script title fallback when artist + exact ±3s duration match
    if (artistMatch && bothDur && Math.abs(t.duration - x.duration) <= 3) return true;

    // Combined "title artist" match (handles "Artist - Title" in YouTube titles & swapped order)
    const xCombined = normMatchStr(`${cleanTrackTitle(x.title)} ${xaGeneric ? '' : xa}`);
    if (tCombined.length >= 6 && xCombined.length >= 6 && tCombined === xCombined && durWithin3s) {
      return true;
    }

    // Token-set match: all title+artist tokens of the offline track appear in the tile's title+artist
    if (!xaGeneric && xt.length >= 3 && xa.length >= 3 && durPlausible) {
      const xTokens = xCombined.split(' ').filter((w) => w.length >= 2);
      if (xTokens.length >= 2 && xTokens.every((tok) => tAllTokens.has(tok))) {
        return true;
      }
    }

    // Exact normalized title match when one side has a generic/missing artist tag
    if (tt.length >= 4 && xt.length >= 4 && tt === xt && (taGeneric || xaGeneric) && durWithin3s) {
      return true;
    }

    return false;
  });
}

function isEphemeralYtTempPath(p?: string): boolean {
  return typeof p === 'string' && /\/yt_tmp_[^/]+$/i.test(p);
}

function prependRecentlyPlayedFast(prevList: Track[], item: Track): Track[] {
  const hasTempPath = isEphemeralYtTempPath(item.localPath);
  const hasEphemeralStream = typeof item.streamURL === 'string' && /googlevideo\.com/i.test(item.streamURL);
  const cleanItem = (hasTempPath || hasEphemeralStream)
    ? {
        ...item,
        ...(hasTempPath ? { localPath: undefined, isOffline: false } : {}),
        ...(hasEphemeralStream ? { streamURL: undefined } : {}),
      }
    : item;
  const entry: Track = { ...cleanItem, playedAt: Date.now() } as Track;
  const itemId = item.id;
  const itemYtId = item.youtubeVideoId;
  const filtered = prevList.filter((x) => {
    if (!x) return false;
    if (itemId && x.id === itemId) return false;
    if (itemYtId && x.youtubeVideoId === itemYtId) return false;
    return true;
  });
  return [entry, ...filtered].slice(0, 60);
}

const BOOT_SNAPSHOT_KEY = 'idmusic_boot_snapshot_v1';
const STARTUP_SNAPSHOT_KEY = 'idmusic_startup_snapshot_v1';
const PLAYBACK_RESUME_KEY = 'idmusic_playback_resume_v1';

function compactTrackForSnapshot(t: Track): Track {
  const safeArt = t.artworkURL && !/^data:/i.test(t.artworkURL) ? t.artworkURL : undefined;
  const safeLocalPath = isEphemeralYtTempPath(t.localPath) ? undefined : t.localPath;
  return {
    id: t.id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    duration: t.duration,
    genre: t.genre,
    artworkURL: safeArt,
    isDownloadable: t.isDownloadable,
    source: t.source,
    youtubeVideoId: t.youtubeVideoId,
    externalURL: t.externalURL,
    localFileName: t.localFileName,
    localPath: safeLocalPath,
    folderId: t.folderId,
    addedAt: t.addedAt,
    isOffline: safeLocalPath ? t.isOffline : false,
  };
}

function sameIdList<T extends { id: string }>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.id !== b[i]?.id) return false;
  }
  return true;
}

const MiniProgressBar: React.FC<{ duration: number; accent: string }> = React.memo(({ duration, accent }) => {
  const progressAnim = useRef(
    new Animated.Value(duration > 0 ? Math.max(0, Math.min(1, getPlaybackTime() / duration)) : 0),
  ).current;
  const trackWRef = useRef(0);
  const [trackW, setTrackW] = useState(0);
  const durRef = useRef(duration);
  durRef.current = duration;

  useEffect(() => {
    const init = durRef.current > 0 ? Math.max(0, Math.min(1, getPlaybackTime() / durRef.current)) : 0;
    progressAnim.setValue(init);
    return subscribePlaybackTime((t) => {
      const d = durRef.current;
      progressAnim.setValue(d > 0 ? Math.max(0, Math.min(1, t / d)) : 0);
    });
  }, [duration, progressAnim]);

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - trackWRef.current) > 1) {
          trackWRef.current = w;
          setTrackW(w);
        }
      }}
      style={{ width: '100%', height: 2.5, overflow: 'hidden' }}>
      <Animated.View
        style={{
          width: '100%',
          height: 2.5,
          backgroundColor: accent,
          transform: [
            {
              translateX: progressAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [-trackW / 2, 0],
              }),
            },
            { scaleX: progressAnim },
          ],
        }}
      />
    </View>
  );
});

const MemoTabPane: React.FC<{ active: boolean; mounted?: boolean; children: React.ReactNode }> = React.memo(
  ({ active, mounted = true, children }) => {
    if (!active && !mounted) return null;
    return <View style={{ flex: 1, display: active ? 'flex' : 'none' }}>{children}</View>;
  },
  (prev, next) => {
    // Never re-render inactive tabs when state changes elsewhere in AppInner
    if (!prev.active && !next.active && Boolean(prev.mounted) === Boolean(next.mounted)) return true;
    return false;
  },
);

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppInner />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function AppInner() {
  const syncBootRef = useRef<{ state: PersistedState; hasSyncState: boolean } | null>(null);
  if (!syncBootRef.current) {
    syncBootRef.current = readInitialStateSync();
  }
  const [state, setState] = useState<PersistedState>(syncBootRef.current.state);
  const [hydrated, setHydrated] = useState(false);
  const [bootSplashReady, setBootSplashReady] = useState(syncBootRef.current.hasSyncState);
  useEffect(() => {
    if (bootSplashReady) return;
    const t = setTimeout(() => setBootSplashReady(true), 1200);
    return () => clearTimeout(t);
  }, [bootSplashReady]);
  const [tab, setTab] = useState<'home' | 'browse' | 'library' | 'search' | 'settings'>('home');
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const [visitedTabs, setVisitedTabs] = useState<Record<string, boolean>>(() => ({ home: true }));
  const visitedTabsRef = useRef(visitedTabs);
  visitedTabsRef.current = visitedTabs;
  const tabCleanupTaskRef = useRef<ReturnType<typeof InteractionManager.runAfterInteractions> | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    const order = ['library', 'search', 'browse', 'settings'] as const;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const task = InteractionManager.runAfterInteractions(() => {
      order.forEach((k, idx) => {
        timers.push(
          setTimeout(() => {
            if (!visitedTabsRef.current[k]) {
              setVisitedTabs((prev) => (prev[k] ? prev : { ...prev, [k]: true }));
            }
          }, (idx + 1) * 450),
        );
      });
    });
    return () => {
      task.cancel();
      timers.forEach(clearTimeout);
    };
  }, [hydrated]);

  // Playback state
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [duration, setDuration] = useState(0);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(() =>
    normalizeRepeatMode(syncBootRef.current?.state.repeatMode),
  );
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [sleepMinLeft, setSleepMinLeft] = useState(0);
  const sleepSecLeftRef = useRef(0);
  const sleepTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [wifiRunning, setWifiRunning] = useState(false);
  const [wifiUrl, setWifiUrl] = useState('');
  const nativeSleepActiveRef = useRef(false);
  const [supportsHaptics, setSupportsHaptics] = useState(false);
  const [hapticsState, setHapticsState] = useState<'idle' | 'analyzing' | 'synced' | 'apple'>('idle');
  const [outputLatency, setOutputLatency] = useState(0);
  const [audioDebug, setAudioDebug] = useState('');

  // Remote catalog data
  const [trendingTracks, setTrendingTracks] = useState<Track[]>([]);
  const [trendingPlaylists, setTrendingPlaylists] = useState<Playlist[]>([]);
  const [focusTracks, setFocusTracks] = useState<Track[]>([]);
  const homeScrollRef = useRef<ScrollView>(null);
  const browseScrollRef = useRef<ScrollView>(null);
  const libraryScrollRef = useRef<ScrollView>(null);
  const libraryFlatListRef = useRef<any>(null);
  const searchScrollRef = useRef<ScrollView>(null);
  const searchFlatListRef = useRef<any>(null);
  const settingsScrollRef = useRef<ScrollView>(null);
  const [loadingHome, setLoadingHome] = useState(false);

  // Search state
  const [query, setQuery] = useState('');
  const queryRef = useRef(query);
  queryRef.current = query;
  const [searchFilter, setSearchFilter] = useState<SearchFilter>('all');
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const searchTokenRef = useRef(0);
  const searchDebounceRef = useRef<any>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const [ytApiKey, setYtApiKey] = useState('');
  const [jamendoClientId, setJamendoClientId] = useState('');
  const [ytSearchErr, setYtSearchErr] = useState<string | null>(null);
  const [activeYTTrack, setActiveYTTrack] = useState<Track | null>(null);
  const activeYTTrackRef = useRef<Track | null>(null);
  useEffect(() => {
    activeYTTrackRef.current = activeYTTrack;
  }, [activeYTTrack]);
  const ytPlaybackPosRef = useRef<{ videoId: string; timeSec: number; isPlaying: boolean }>({
    videoId: '',
    timeSec: 0,
    isPlaying: false,
  });
  const [ytUpNextQueue, setYtUpNextQueue] = useState<Track[]>([]);
  const [ytExpanded, setYtExpanded] = useState(false);
  const [activeLocalVideo, setActiveLocalVideo] = useState<GalleryVideoItem | null>(null);
  const [localVideoExpanded, setLocalVideoExpanded] = useState(false);
  const activeLocalVideoRef = useRef<GalleryVideoItem | null>(null);
  useEffect(() => {
    activeLocalVideoRef.current = activeLocalVideo;
  }, [activeLocalVideo]);

  const openLocalVideoTrack = useCallback((t: Track) => {
    const raw = String(t.localPath || t.streamURL || '');
    if (!raw) return;
    const isFile = raw.startsWith('/') || raw.startsWith('file://');
    const path = isFile ? raw.replace(/^file:\/\//i, '') : raw;
    const uri = isFile ? (raw.startsWith('file://') ? raw : `file://${path}`) : raw;
    const fileName = String(t.localFileName || path.split('/').pop() || `${t.title || 'video'}.mp4`);
    if (playCountTimerRef.current) {
      clearTimeout(playCountTimerRef.current);
      playCountTimerRef.current = null;
    }
    try { NativeAudio.pause(); } catch {}
    isPlayingRef.current = false;
    setIsPlaying(false);
    setActiveYTTrack(null);
    setYtExpanded(false);
    setShowNowPlaying(false);
    const safeArt =
      t.artworkURL && /^file:\/\//i.test(t.artworkURL) ? t.artworkURL : undefined;
    setActiveLocalVideo({
      id: t.id || `vid-${Date.now()}`,
      fileName,
      title: cleanTrackTitle(t.title || fileName),
      path,
      uri,
      duration: Number(t.duration || 0),
      addedAt: Number(t.addedAt || Date.now()),
      artworkURL: safeArt,
    });
    setLocalVideoExpanded(true);
  }, []);

  // Downloads & Storage
  const [dlProgress, setDlProgress] = useState<Record<string, number>>({});
  const [activeDownloadsMeta, setActiveDownloadsMeta] = useState<Record<string, ActiveDownloadMeta>>({});
  const [storageBytes, setStorageBytes] = useState(0);
  const pendingDlMetaRef = useRef<Record<string, Track>>({});
  const pendingDlSourceRef = useRef<Record<string, { source?: string; fallbackNote?: string }>>({});
  const dlSpeedRef = useRef<Record<string, { startAt: number; totalBytes: number; lastAt: number; lastPct: number; emaBps: number }>>({});

  // Modals
  const [showNowPlaying, setShowNowPlaying] = useState(false);
  const [activePlaylist, setActivePlaylist] = useState<Playlist | null>(null);
  const [activePlaylistTracks, setActivePlaylistTracks] = useState<Track[]>([]);
  const [loadingPlaylist, setLoadingPlaylist] = useState(false);
  const [libraryCategoryOrder, setLibraryCategoryOrder] = useState<LibraryCatKey[]>(() => loadLibraryCatOrderSync());
  const libOrderRef = useRef<LibraryCatKey[]>(libraryCategoryOrder);
  libOrderRef.current = libraryCategoryOrder;
  const getDefaultLibraryTab = useCallback((order?: LibraryCatKey[]) => {
    const list = normalizeLibraryCatOrder(order || libOrderRef.current);
    return (list.find((k) => k !== 'stats') as 'downloaded' | 'favorites' | 'songs' | 'fetcher' | undefined) || 'songs';
  }, []);
  const [librarySection, setLibrarySection] = useState<'menu' | 'playlists' | 'downloaded' | 'favorites' | 'songs' | 'fetcher'>(() => {
    const initialOrder = loadLibraryCatOrderSync();
    const firstTab = initialOrder.find((k) => k !== 'stats') as 'downloaded' | 'favorites' | 'songs' | 'fetcher' | undefined;
    return firstTab || 'songs';
  });
  const librarySectionUserPickedRef = useRef(false);
  useEffect(() => {
    let alive = true;
    NativeStorage.getItem(LIB_CAT_ORDER_KEY)
      .then((raw) => {
        if (!alive || !raw) return;
        const parsed = normalizeLibraryCatOrder(JSON.parse(raw));
        libOrderRef.current = parsed;
        setLibraryCategoryOrder(parsed);
        try { FastKV?.set?.(LIB_CAT_ORDER_KEY, JSON.stringify(parsed)); } catch {}
        if (!librarySectionUserPickedRef.current) {
          setLibrarySection(getDefaultLibraryTab(parsed));
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [getDefaultLibraryTab]);
  const prevTabRef = useRef<'home' | 'browse' | 'library' | 'search' | 'settings'>('home');
  const searchInputRef = useRef<TextInput>(null);
  const shouldFocusSearchRef = useRef(false);

  useEffect(() => {
    if (tab === 'search' && shouldFocusSearchRef.current) {
      shouldFocusSearchRef.current = false;
      const t = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 90);
      return () => clearTimeout(t);
    }
  }, [tab]);

  const tabFadeAnim = useRef(new Animated.Value(1)).current;
  const tabSlideAnim = useRef(new Animated.Value(0)).current;
  const keyboardVisibleRef = useRef(false);

  useEffect(() => {
    const s1 = Keyboard.addListener('keyboardWillShow', () => { keyboardVisibleRef.current = true; });
    const s2 = Keyboard.addListener('keyboardDidShow', () => { keyboardVisibleRef.current = true; });
    const h1 = Keyboard.addListener('keyboardWillHide', () => { keyboardVisibleRef.current = false; });
    const h2 = Keyboard.addListener('keyboardDidHide', () => { keyboardVisibleRef.current = false; });
    return () => {
      s1.remove();
      s2.remove();
      h1.remove();
      h2.remove();
    };
  }, []);

  const dismissAllInputs = useCallback(() => {
    try { searchInputRef.current?.blur(); } catch {}
    try { Keyboard.dismiss(); } catch {}
  }, []);

  const tabBarCollapsedRef = useRef(false);
  const collapseAnim = useRef(new Animated.Value(0)).current;
  const miniPlayerWrapRef = useRef<any>(null);
  const tabBarWrapRef = useRef<any>(null);
  const collapsedDockWrapRef = useRef<any>(null);
  const lastScrollYRef = useRef(0);

  const setBottomBarCollapsed = useCallback(
    (next: boolean) => {
      if (tabBarCollapsedRef.current === next) return;
      tabBarCollapsedRef.current = next;
      try {
        miniPlayerWrapRef.current?.setNativeProps?.({ pointerEvents: next ? 'none' : 'auto' });
        tabBarWrapRef.current?.setNativeProps?.({ pointerEvents: next ? 'none' : 'box-none' });
        collapsedDockWrapRef.current?.setNativeProps?.({ pointerEvents: next ? 'box-none' : 'none' });
      } catch {}
      iosSpring(collapseAnim, next ? 1 : 0, IOS_SHEET_SPRING).start();
    },
    [collapseAnim],
  );

  const headerCollapsedAnim = useRef(new Animated.Value(0)).current;
  const headerCollapsedRef = useRef(false);
  const setHeaderCollapsed = useCallback(
    (collapsed: boolean) => {
      if (headerCollapsedRef.current === collapsed) return;
      headerCollapsedRef.current = collapsed;
      Animated.timing(headerCollapsedAnim, {
        toValue: collapsed ? 1 : 0,
        duration: 210,
        easing: IOS_EASE_OUT,
        useNativeDriver: true,
      }).start();
    },
    [headerCollapsedAnim],
  );

  const [searchFocused, setSearchFocused] = useState(false);
  const searchCancelAnim = useRef(new Animated.Value(0)).current;
  const setSearchBarFocused = useCallback(
    (focused: boolean) => {
      setSearchFocused(focused);
      iosSpring(searchCancelAnim, focused ? 1 : 0, IOS_PILL_SPRING).start();
    },
    [searchCancelAnim],
  );

  const handleMainScroll = useCallback(
    (e: any) => {
      const y = Number(e?.nativeEvent?.contentOffset?.y ?? 0);
      if (!Number.isFinite(y)) return;
      const prevY = lastScrollYRef.current;
      lastScrollYRef.current = y;
      if (y > 42) {
        setHeaderCollapsed(true);
      } else if (y <= 20) {
        setHeaderCollapsed(false);
      }
      if (y <= 16) {
        setBottomBarCollapsed(false);
      } else if (y > 42 && y - prevY > 8) {
        setBottomBarCollapsed(true);
      } else if (prevY - y > 10) {
        setBottomBarCollapsed(false);
      }
    },
    [setBottomBarCollapsed, setHeaderCollapsed],
  );
  const scrollYAnim = useRef(new Animated.Value(0)).current;
  const onNativeMainScroll = useMemo(
    () =>
      Animated.event(
        [{ nativeEvent: { contentOffset: { y: scrollYAnim } } }],
        { useNativeDriver: true, listener: handleMainScroll },
      ),
    [scrollYAnim, handleMainScroll],
  );

  const handleTabPress = useCallback(
    (targetTab: 'home' | 'browse' | 'library' | 'search' | 'settings') => {
      const curTab = tabRef.current;
      const sameTab = curTab === targetTab;
      if (!sameTab) {
        if (targetTab === 'search' || targetTab === 'settings') {
          prevTabRef.current = curTab;
        }
        const order = ['home', 'browse', 'library', 'search', 'settings'] as const;
        const fromIdx = order.indexOf(curTab);
        const toIdx = order.indexOf(targetTab);
        const rtlNow = stateRef.current?.language === 'ar';
        const dir = (toIdx >= fromIdx ? 1 : -1) * (rtlNow ? -1 : 1);
        tabFadeAnim.setValue(0.92);
        tabSlideAnim.setValue(dir * 12);
        if (!visitedTabsRef.current[targetTab]) {
          setVisitedTabs((prev) => (prev[targetTab] ? prev : { ...prev, [targetTab]: true }));
        }
        setTab(targetTab);
        Animated.parallel([
          iosSpring(tabFadeAnim, 1, IOS_SCREEN_SPRING),
          iosSpring(tabSlideAnim, 0, IOS_SCREEN_SPRING),
        ]).start();

        if (tabCleanupTaskRef.current) {
          tabCleanupTaskRef.current.cancel();
          tabCleanupTaskRef.current = null;
        }
        tabCleanupTaskRef.current = InteractionManager.runAfterInteractions(() => {
          tabCleanupTaskRef.current = null;
          lastScrollYRef.current = 0;
          if (tabBarCollapsedRef.current) setBottomBarCollapsed(false);
          if (headerCollapsedRef.current) setHeaderCollapsed(false);
          dismissAllInputs();
          setActivePlaylist(null);
          setShowStats(false);
          if (targetTab === 'home') {
            homeScrollRef.current?.scrollTo({ y: 0, animated: false });
          } else if (targetTab === 'browse') {
            browseScrollRef.current?.scrollTo({ y: 0, animated: false });
          } else if (targetTab === 'library') {
            if (!librarySectionUserPickedRef.current) {
              librarySectionUserPickedRef.current = false;
              setLibrarySection(getDefaultLibraryTab());
            }
            libraryScrollRef.current?.scrollTo({ y: 0, animated: false });
            libraryFlatListRef.current?.scrollToOffset({ offset: 0, animated: false });
          } else if (targetTab === 'search') {
            if (searchDebounceRef.current) {
              clearTimeout(searchDebounceRef.current);
              searchDebounceRef.current = null;
            }
            setQuery('');
            setHasSearched(false);
            setSearchResults([]);
            setSearching(false);
            setYtSearchErr(null);
            searchScrollRef.current?.scrollTo({ y: 0, animated: false });
            searchFlatListRef.current?.scrollToOffset({ offset: 0, animated: false });
          } else if (targetTab === 'settings') {
            settingsScrollRef.current?.scrollTo({ y: 0, animated: false });
          }
        });
        return;
      }

      lastScrollYRef.current = 0;
      if (tabBarCollapsedRef.current) setBottomBarCollapsed(false);
      if (headerCollapsedRef.current) setHeaderCollapsed(false);
      setActivePlaylist(null);
      setShowStats(false);
      if (targetTab === 'home') {
        homeScrollRef.current?.scrollTo({ y: 0, animated: true });
      } else if (targetTab === 'browse') {
        browseScrollRef.current?.scrollTo({ y: 0, animated: true });
      } else if (targetTab === 'library') {
        if (!librarySectionUserPickedRef.current) {
          librarySectionUserPickedRef.current = false;
          setLibrarySection(getDefaultLibraryTab());
        }
        libraryScrollRef.current?.scrollTo({ y: 0, animated: true });
        libraryFlatListRef.current?.scrollToOffset({ offset: 0, animated: true });
      } else if (targetTab === 'search') {
        if (searchDebounceRef.current) {
          clearTimeout(searchDebounceRef.current);
          searchDebounceRef.current = null;
        }
        setQuery('');
        setHasSearched(false);
        setSearchResults([]);
        setSearching(false);
        setYtSearchErr(null);
        searchScrollRef.current?.scrollTo({ y: 0, animated: true });
        searchFlatListRef.current?.scrollToOffset({ offset: 0, animated: true });
      } else if (targetTab === 'settings') {
        settingsScrollRef.current?.scrollTo({ y: 0, animated: true });
      }
    },
    [tabFadeAnim, tabSlideAnim, dismissAllInputs, getDefaultLibraryTab, setBottomBarCollapsed, setHeaderCollapsed],
  );
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<Track | null>(null);
  const [contextMenuTrack, setContextMenuTrack] = useState<Track | null>(null);
  const [downloadSheetTrack, setDownloadSheetTrack] = useState<Track | null>(null);
  const [contextMenuMode, setContextMenuMode] = useState<'menu' | 'edit'>('menu');
  const [editTitleDraft, setEditTitleDraft] = useState('');
  const [editArtistDraft, setEditArtistDraft] = useState('');
  const [editArtworkDraft, setEditArtworkDraft] = useState('');
  const [editSearchingCover, setEditSearchingCover] = useState(false);
  const editTitleInputRef = useRef<TextInput | null>(null);
  const editFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [filesSelectMode, setFilesSelectMode] = useState(false);
  const filesSelectModeRef = useRef(filesSelectMode);
  filesSelectModeRef.current = filesSelectMode;
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
  const selectedFileIdsRef = useRef(selectedFileIds);
  selectedFileIdsRef.current = selectedFileIds;
  const [fetcherMounted, setFetcherMounted] = useState(() => librarySection === 'fetcher');
  const [librarySortKey, setLibrarySortKey] = useState<'newest' | 'name' | 'duration'>('newest');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playCountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedulePlayCount = useCallback((tr: Track) => {
    if (playCountTimerRef.current) clearTimeout(playCountTimerRef.current);
    if (!tr?.id || isPreviewTrack(tr)) return;
    playCountTimerRef.current = setTimeout(() => {
      recordTrackPlay(tr).catch(() => {});
    }, 5000);
  }, []);
  const pendingDeleteTrackRef = useRef<Track | null>(null);
  const pendingDeleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmDeleteRef = useRef<((tr: Track) => void) | null>(null);
  const pendingBrowserURLRef = useRef<string | null>(null);
  const pendingBrowserTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingShareTrackRef = useRef<Track | null>(null);
  const pendingShareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareTrackFnRef = useRef<((tr: Track) => void) | null>(null);
  const flushPendingDeleteConfirm = useCallback(() => {
    if (pendingDeleteTimerRef.current) {
      clearTimeout(pendingDeleteTimerRef.current);
      pendingDeleteTimerRef.current = null;
    }
    const tr = pendingDeleteTrackRef.current;
    if (tr) {
      pendingDeleteTrackRef.current = null;
      confirmDeleteRef.current?.(tr);
    }
    if (pendingShareTimerRef.current) {
      clearTimeout(pendingShareTimerRef.current);
      pendingShareTimerRef.current = null;
    }
    const shareTr = pendingShareTrackRef.current;
    if (shareTr) {
      pendingShareTrackRef.current = null;
      setTimeout(() => {
        shareTrackFnRef.current?.(shareTr);
      }, 90);
    }
    if (pendingBrowserTimerRef.current) {
      clearTimeout(pendingBrowserTimerRef.current);
      pendingBrowserTimerRef.current = null;
    }
    const bUrl = pendingBrowserURLRef.current;
    if (bUrl) {
      pendingBrowserURLRef.current = null;
      // Give UIKit one extra frame after onDismiss so win.isKeyWindow is guaranteed active
      setTimeout(() => {
        try {
          if (NativeBrowser?.isAvailable) {
            NativeBrowser.openBrowser(bUrl);
          } else {
            NativeStorage.openInAppBrowser(bUrl);
          }
        } catch {
          Linking.openURL(bUrl).catch(() => {});
        }
      }, 120);
    }
  }, []);
  const closeContextMenu = useCallback(() => {
    triggerTapHaptic();
    if (editFocusTimerRef.current) {
      clearTimeout(editFocusTimerRef.current);
      editFocusTimerRef.current = null;
    }
    setContextMenuMode('menu');
    setContextMenuTrack(null);
  }, []);
  const closeContextMenuRef = useRef(closeContextMenu);
  closeContextMenuRef.current = closeContextMenu;

  const ctxSheetY = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!contextMenuTrack) {
      ctxSheetY.setValue(0);
      return;
    }
    ctxSheetY.setValue(120);
    iosSpring(ctxSheetY, 0, IOS_SHEET_SPRING).start();
  }, [contextMenuTrack, ctxSheetY]);

  const ctxSheetPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.15,
      onPanResponderMove: (_evt, g) => {
        ctxSheetY.setValue(Math.max(0, g.dy));
      },
      onPanResponderRelease: (_evt, g) => {
        if (g.dy > 75 || g.vy > 0.55) {
          Animated.timing(ctxSheetY, {
            toValue: 380,
            duration: 165,
            easing: IOS_EASE_OUT,
            useNativeDriver: true,
          }).start(() => {
            closeContextMenuRef.current();
            ctxSheetY.setValue(0);
          });
        } else {
          iosSpring(ctxSheetY, 0, IOS_SHEET_SPRING).start();
        }
      },
      onPanResponderTerminate: () => {
        iosSpring(ctxSheetY, 0, IOS_SHEET_SPRING).start();
      },
    }),
  ).current;

  // Apple Music Push/Pop Library Navigation + Parallax + Dimming + Edge Swipe-Back
  const libSlideAnim = useRef(new Animated.Value(0)).current;
  const libFadeAnim = useRef(new Animated.Value(1)).current;
  const libDimAnim = useRef(new Animated.Value(0)).current;
  const librarySectionRef = useRef(librarySection);
  librarySectionRef.current = librarySection;
  const libEdgeWidthRef = useRef(390);

  const navigateLibrarySection = useCallback(
    (next: 'menu' | 'downloaded' | 'songs' | 'favorites' | 'playlists' | 'fetcher') => {
      librarySectionUserPickedRef.current = true;
      const prev = librarySectionRef.current;
      if (next === prev) return;
      if (next === 'fetcher') setFetcherMounted(true);
      libSlideAnim.stopAnimation();
      libFadeAnim.stopAnimation();
      libDimAnim.stopAnimation();

      const rtlNow = stateRef.current?.language === 'ar';
      const w = libEdgeWidthRef.current || 390;
      const defaultTab = getDefaultLibraryTab();
      const isPop = next === defaultTab || next === 'menu';
      const isPush = !isPop && (next === 'playlists' || prev === defaultTab || prev === 'menu');
      const startX = isPush
        ? (rtlNow ? -w * 0.28 : w * 0.28)
        : isPop
          ? (rtlNow ? w * 0.25 : -w * 0.25)
          : (rtlNow ? -w * 0.14 : w * 0.14);

      libSlideAnim.setValue(startX);
      libFadeAnim.setValue(0.94);
      libDimAnim.setValue(isPush || isPop ? 0.14 : 0.06);
      setLibrarySection(next);

      Animated.parallel([
        iosSpring(libSlideAnim, 0, IOS_SCREEN_SPRING),
        iosSpring(libFadeAnim, 1, IOS_SCREEN_SPRING),
        Animated.timing(libDimAnim, {
          toValue: 0,
          duration: 220,
          easing: IOS_EASE_OUT,
          useNativeDriver: true,
        }),
      ]).start();

      InteractionManager.runAfterInteractions(() => {
        if (filesSelectModeRef.current) setFilesSelectMode(false);
        if (selectedFileIdsRef.current.length > 0) setSelectedFileIds([]);
      });
    },
    [libSlideAnim, libFadeAnim, libDimAnim, getDefaultLibraryTab],
  );
  const navigateLibrarySectionRef = useRef(navigateLibrarySection);
  navigateLibrarySectionRef.current = navigateLibrarySection;

  const libEdgePan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, g) => {
        const cur = librarySectionRef.current;
        const defaultTab = getDefaultLibraryTab();
        if (cur === defaultTab || cur === 'menu') return false;
        const rtlNow = stateRef.current?.language === 'ar';
        const fromEdge = rtlNow ? g.x0 > libEdgeWidthRef.current - 32 : g.x0 < 32;
        if (!fromEdge) return false;
        const swipeIn = rtlNow ? g.dx < -10 : g.dx > 10;
        return swipeIn && Math.abs(g.dx) > Math.abs(g.dy) * 1.25;
      },
      onPanResponderMove: (_evt, g) => {
        const rtlNow = stateRef.current?.language === 'ar';
        const delta = rtlNow ? Math.min(0, g.dx) : Math.max(0, g.dx);
        const w = Math.max(1, libEdgeWidthRef.current || 390);
        libSlideAnim.setValue(delta * 0.55);
        libDimAnim.setValue(Math.max(0, 0.14 * (1 - Math.min(1, Math.abs(delta) / w))));
      },
      onPanResponderRelease: (_evt, g) => {
        const rtlNow = stateRef.current?.language === 'ar';
        const triggered = rtlNow ? g.dx < -64 || g.vx < -0.45 : g.dx > 64 || g.vx > 0.45;
        if (triggered) {
          triggerTapHaptic();
          navigateLibrarySectionRef.current(getDefaultLibraryTab());
        } else {
          Animated.parallel([
            iosSpring(libSlideAnim, 0, IOS_SCREEN_SPRING),
            Animated.timing(libDimAnim, {
              toValue: 0,
              duration: 180,
              easing: IOS_EASE_OUT,
              useNativeDriver: true,
            }),
          ]).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.parallel([
          iosSpring(libSlideAnim, 0, IOS_SCREEN_SPRING),
          Animated.timing(libDimAnim, {
            toValue: 0,
            duration: 180,
            easing: IOS_EASE_OUT,
            useNativeDriver: true,
          }),
        ]).start();
      },
    }),
  ).current;
  useEffect(() => {
    if (editFocusTimerRef.current) {
      clearTimeout(editFocusTimerRef.current);
      editFocusTimerRef.current = null;
    }
    if (!contextMenuTrack || contextMenuMode !== 'edit') return;
    const raf = requestAnimationFrame(() => {
      editFocusTimerRef.current = setTimeout(() => {
        editTitleInputRef.current?.focus();
      }, 150);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (editFocusTimerRef.current) {
        clearTimeout(editFocusTimerRef.current);
        editFocusTimerRef.current = null;
      }
    };
  }, [contextMenuTrack, contextMenuMode]);
  useEffect(() => {
    return () => {
      pendingDeleteTrackRef.current = null;
      if (pendingDeleteTimerRef.current) {
        clearTimeout(pendingDeleteTimerRef.current);
        pendingDeleteTimerRef.current = null;
      }
      if (editFocusTimerRef.current) {
        clearTimeout(editFocusTimerRef.current);
        editFocusTimerRef.current = null;
      }
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
      if (searchAbortRef.current) {
        try { searchAbortRef.current.abort(); } catch {}
        searchAbortRef.current = null;
      }
      if (kvWriteTimerRef.current) clearTimeout(kvWriteTimerRef.current);
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (playCountTimerRef.current) clearTimeout(playCountTimerRef.current);
      if (sleepTimerRef.current) clearInterval(sleepTimerRef.current);
    };
  }, []);
  const pendingExternalDownloadRef = useRef<{
    id?: string;
    youtubeVideoId?: string;
    externalURL?: string;
    title?: string;
    artist?: string;
    artworkURL?: string;
    remoteArtworkURL?: string;
    duration?: number;
    at: number;
  } | null>(null);
  const [toastAction, setToastAction] = useState<{ label: string; onPress: () => void } | null>(null);
  const toastAnim = useRef(new Animated.Value(0)).current;
  const showToast = useCallback((msg: string, action?: { label: string; onPress: () => void }) => {
    setToastMsg(msg);
    setToastAction(action || null);
    toastAnim.setValue(0);
    Animated.spring(toastAnim, {
      toValue: 1,
      damping: 18,
      stiffness: 300,
      mass: 0.65,
      useNativeDriver: true,
    }).start();
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      Animated.timing(toastAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setToastMsg(null);
          setToastAction(null);
        }
      });
    }, action ? 3400 : 1600);
  }, [toastAnim]);
  const [showStats, setShowStats] = useState(false);
  const [pinnedTracks, setPinnedTracks] = useState<Track[]>([]);
  const [hiddenHomeIds, setHiddenHomeIds] = useState<string[]>([]);
  const hiddenHomeIdsRef = useRef<string[]>(hiddenHomeIds);
  hiddenHomeIdsRef.current = hiddenHomeIds;
  const [contextMenuFromHome, setContextMenuFromHome] = useState(false);
  const [contextMenuFromRecent, setContextMenuFromRecent] = useState(false);
  const removedRecentlyPlayedRef = useRef<Record<string, number>>((() => {
    try {
      const raw = FastKV.getString('idmusic_removed_recent_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  })());
  const saveRemovedRecentlyPlayed = useCallback((nextMap: Record<string, number>, uid?: string | null) => {
    removedRecentlyPlayedRef.current = nextMap;
    const raw = JSON.stringify(nextMap);
    try { FastKV.set('idmusic_removed_recent_v1', raw); } catch {}
    if (uid) {
      try { FastKV.set(`idmusic_removed_recent_v1_${uid}`, raw); } catch {}
    }
    NativeStorage.setItem('idmusic_removed_recent_v1', raw).catch(() => {});
  }, []);
  const deletedTracksRef = useRef<Record<string, number>>((() => {
    try {
      const raw = FastKV.getString('idmusic_deleted_tracks_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  })());
  const saveDeletedTracks = useCallback((nextMap: Record<string, number>, uid?: string | null) => {
    deletedTracksRef.current = nextMap;
    const raw = JSON.stringify(nextMap);
    try { FastKV.set('idmusic_deleted_tracks_v1', raw); } catch {}
    if (uid) {
      try { FastKV.set(`idmusic_deleted_tracks_v1_${uid}`, raw); } catch {}
    }
    NativeStorage.setItem('idmusic_deleted_tracks_v1', raw).catch(() => {});
  }, []);
  const [speedDialTracks, setSpeedDialTracks] = useState<Track[]>(() => readInitialSpeedDialSync());
  const speedDialTracksRef = useRef<Track[]>(speedDialTracks);
  speedDialTracksRef.current = speedDialTracks;
  const [speedDialRefreshing, setSpeedDialRefreshing] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [showURLModal, setShowURLModal] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [urlTitle, setUrlTitle] = useState('');
  const [urlArtist, setUrlArtist] = useState('');
  const [urlSaveOffline, setUrlSaveOffline] = useState(true);

  // Instant OTA & Notifications state
  const [otaInfo, setOtaInfo] = useState<OTAInfo | null>(null);
  const [otaUpdate, setOtaUpdate] = useState<OTAManifest | null>(null);
  const [liveManifestMeta, setLiveManifestMeta] = useState<Partial<OTAManifest> | null>(null);
  const [showCurrentChangelog, setShowCurrentChangelog] = useState(false);
  const [otaChecking, setOtaChecking] = useState(false);
  const [otaInstalling, setOtaInstalling] = useState(false);
  const [otaMsg, setOtaMsg] = useState<string | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);
  const [otaDismissedVersion, setOtaDismissedVersion] = useState<number | null>(null);
  const ytResolveSeqRef = useRef(0);

  // Google Sign-In & Cloud History Sync state
  const [cloudSession, setCloudSession] = useState<CloudSession | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isAppleLoading, setIsAppleLoading] = useState(false);
  const [cloudMsg, setCloudMsg] = useState<string | null>(null);
  const cloudAuthBusyRef = useRef(false);
  const googleAuthBusyRef = useRef(false);
  const appleAuthBusyRef = useRef(false);
  const syncTimerRef = useRef<any>(null);
  const [syncedPromptTrack, setSyncedPromptTrack] = useState<Track | null>(null);
  const [syncedPromptDownloading, setSyncedPromptDownloading] = useState(false);
  const [syncedPromptProgress, setSyncedPromptProgress] = useState(0);
  const [syncedPromptError, setSyncedPromptError] = useState<string | null>(null);

  const { width: winW, height: winH } = useWindowDimensions();
  const isTablet = winW >= 768;
  const contentMaxW = isTablet ? 820 : undefined;
  const TAB_BAR_HEIGHT = 62;
  const TAB_BAR_BOTTOM_OFFSET = isTablet ? 16 : winH >= 812 ? 22 : 10;
  const MINI_BOTTOM_OFFSET = TAB_BAR_BOTTOM_OFFSET + TAB_BAR_HEIGHT + 8;
  const { isDark, colors, accentColor, setOverrideAccent } = useAppTheme();
  const dynamicAccent = true;
  const [geminiKeyDraft, setGeminiKeyDraft] = useState('');
  const [geminiKeyVisible, setGeminiKeyVisible] = useState(false);
  const [geminiKeySaved, setGeminiKeySaved] = useState(false);
  const [geminiEditing, setGeminiEditing] = useState(false);
  const [geminiSavedFlash, setGeminiSavedFlash] = useState(false);
  const geminiSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [lyricsIndexRev, setLyricsIndexRev] = useState(0);
  useEffect(() => {
    loadGeminiApiKey()
      .then((k) => {
        if (k) {
          setGeminiKeyDraft(k);
          setGeminiKeySaved(true);
        }
      })
      .catch(() => {});
  }, []);
  const crossfadeSecRef = useRef<number>(3);
  const isAutoTransitionRef = useRef<boolean>(false);
  const lastFadeVolRef = useRef<number>(1);
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const theme = useMemo(
    () => ({
      ...THEMES[state.themeStyle],
      accent: accentColor,
      bg: colors.bg,
      card: colors.card,
      border: colors.border,
      tabBar: colors.tabBar,
    }),
    [state.themeStyle, colors, accentColor],
  );
  const s = useMemo(() => getStrings(state.language), [state.language]);
  const isRTL = state.language === 'ar';
  const tabLabels = useMemo(
    () => ({
      home: s.tabHome,
      browse: isRTL ? 'الفيديوهات' : 'Videos',
      library: s.tabLibrary,
      search: s.tabSearch,
      settings: s.settings,
    }),
    [s.tabHome, s.tabLibrary, s.tabSearch, s.settings, isRTL],
  );

  // #9 Dynamic Accent — adapt app accent color to current track artwork when enabled
  useEffect(() => {
    if (!dynamicAccent) {
      setOverrideAccent(null);
      return;
    }
    const art = currentTrack?.artworkURL;
    if (!art || !NativeAudioTools?.extractDominantColors) {
      setOverrideAccent(null);
      return;
    }
    let active = true;
    const cached = peekCachedDominantColors(art);
    if (cached) {
      const candidate = [cached?.primary, cached?.secondary].find(
        (c: any) => typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c),
      );
      setOverrideAccent(candidate || null);
      return;
    }
    const timer = setTimeout(() => {
      if (!active) return;
      getCachedDominantColors(art)
        .then((res) => {
          if (!active) return;
          const candidate = [res?.primary, res?.secondary].find(
            (c: any) => typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c),
          );
          setOverrideAccent(candidate || null);
        })
        .catch(() => {
          if (active) setOverrideAccent(null);
        });
    }, 380);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [dynamicAccent, currentTrack?.id, currentTrack?.artworkURL, setOverrideAccent]);

  // #12 Instant offline/library search matches while typing (zero network latency)
  const instantLibraryMatches = useMemo(() => {
    const rawQ = query.trim();
    if (!rawQ) return [] as Track[];
    const norm = (str: string) =>
      (str || '')
        .toLowerCase()
        .replace(/[\u064B-\u065F\u0670]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .trim();
    const nq = norm(rawQ);
    if (!nq) return [] as Track[];
    const pool: Track[] = [...(state.offlineTracks || [])];
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const tr of pool) {
      if (!tr?.id || seen.has(tr.id)) continue;
      if (norm(tr.title).includes(nq) || norm(tr.artist).includes(nq)) {
        seen.add(tr.id);
        out.push(tr);
        if (out.length >= 6) break;
      }
    }
    return out;
  }, [query, state.offlineTracks]);

  const queueRef = useRef(queue);
  const idxRef = useRef(currentIndex);
  const repeatRef = useRef(repeatMode);
  const repeatChangedManuallyRef = useRef(false);
  const updateRepeatModeRef = useRef<((next: RepeatMode | ((prev: RepeatMode) => RepeatMode)) => void) | null>(null);
  const isPlayingRef = useRef(isPlaying);
  const isBufferingRef = useRef(isBuffering);
  const durationRef = useRef(duration);
  const trueDurRef = useRef(0);
  const endAdvancedRef = useRef('');
  const hapticsStateRef = useRef(hapticsState);
  const outputLatencyRef = useRef(0);
  const nowPlayingOpenRef = useRef(showNowPlaying);
  const lastTimeEmitRef = useRef(0);
  const lastTimeValRef = useRef(0);
  const trackStartedAtRef = useRef(0);
  const lastTrackEndRef = useRef(0);
  const currentTrackRef = useRef<Track | null>(currentTrack);
  const pendingResumeRef = useRef<{ track: Track; playURL: string; positionSec: number } | null>(null);
  const lastResumeSaveAtRef = useRef(0);
  const savePlaybackResumeSnapshot = useCallback((overridePos?: number) => {
    const ct = currentTrackRef.current;
    if (!ct) return;
    const playURL = ct.localPath || ct.streamURL || ct.downloadURL;
    if (!playURL) return;
    const pos = typeof overridePos === 'number' && Number.isFinite(overridePos)
      ? Math.max(0, overridePos)
      : Math.max(0, lastTimeValRef.current || 0);
    const dur = Math.max(0, durationRef.current || ct.duration || 0);
    try {
      FastKV.set(
        PLAYBACK_RESUME_KEY,
        JSON.stringify({
          track: compactTrackForSnapshot(ct),
          positionSec: pos,
          durationSec: dur,
          updatedAt: Date.now(),
        }),
      );
    } catch {}
  }, []);
  const playTrackRef = useRef<((t: Track, list?: Track[], options?: { silent?: boolean; forceOriginal?: boolean; directOnlinePlay?: boolean; resolvedTempLocalPath?: string; resolvedStreamUrl?: string; resolvedHeaders?: Record<string, string>; seekSec?: number; trueDurationSec?: number }) => void) | null>(null);
  const enrichLocalBatchRef = useRef<((tracks: Track[]) => Promise<void>) | null>(null);
  const playNextRef = useRef<(() => void) | null>(null);
  const playPrevRef = useRef<(() => void) | null>(null);
  const miniSwipeX = useRef(new Animated.Value(0)).current;
  const miniSwipeBusyRef = useRef(false);
  const miniSwipeOpacity = useMemo(
    () =>
      miniSwipeX.interpolate({
        inputRange: [-130, -52, 0, 52, 130],
        outputRange: [0.35, 0.78, 1, 0.78, 0.35],
        extrapolate: 'clamp',
      }),
    [miniSwipeX],
  );
  const miniPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, g) =>
        !miniSwipeBusyRef.current &&
        ((Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.4) ||
          (g.dy < -12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.3)),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_evt, g) => {
        if (Math.abs(g.dx) >= Math.abs(g.dy)) {
          const clamped = Math.max(-110, Math.min(110, g.dx * 0.85));
          miniSwipeX.setValue(clamped);
        }
      },
      onPanResponderRelease: (_evt, g) => {
        if (g.dy < -36 || (g.vy < -0.45 && g.dy < -18)) {
          miniSwipeX.setValue(0);
          dismissAllInputs();
          triggerTapHaptic('light');
          setShowNowPlaying(true);
          return;
        }
        const isNext = g.dx < -52 || (g.vx < -0.45 && g.dx < -22);
        const isPrev = g.dx > 52 || (g.vx > 0.45 && g.dx > 22);
        if ((isNext || isPrev) && queueRef.current.length > 0) {
          miniSwipeBusyRef.current = true;
          try { NativeHaptics?.selection?.(); } catch {}
          const exitX = isNext ? -140 : 140;
          const enterX = isNext ? 60 : -60;
          Animated.timing(miniSwipeX, {
            toValue: exitX,
            duration: 120,
            useNativeDriver: true,
          }).start(() => {
            if (isNext) {
              playNextRef.current?.();
            } else {
              playPrevRef.current?.();
            }
            miniSwipeX.setValue(enterX);
            Animated.spring(miniSwipeX, {
              toValue: 0,
              damping: 20,
              stiffness: 260,
              mass: 0.7,
              useNativeDriver: true,
            }).start(() => {
              miniSwipeBusyRef.current = false;
            });
          });
        } else {
          Animated.spring(miniSwipeX, {
            toValue: 0,
            damping: 18,
            stiffness: 240,
            mass: 0.6,
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(miniSwipeX, {
          toValue: 0,
          damping: 18,
          stiffness: 240,
          mass: 0.6,
          useNativeDriver: true,
        }).start();
      },
    }),
  ).current;
  const persistRef = useRef<((u: (prev: PersistedState) => PersistedState) => void) | null>(null);
  const toggleGuardUntilRef = useRef(0);
  const seekGuardUntilRef = useRef(0);
  const lastSeekTargetRef = useRef(0);
  const lastSeekAtRef = useRef(0);
  const lastAutoKickRef = useRef(0);
  const seekResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef(state);
  useEffect(() => { queueRef.current = queue; }, [queue]);
  useEffect(() => { idxRef.current = currentIndex; }, [currentIndex]);
  useEffect(() => { repeatRef.current = repeatMode; }, [repeatMode]);
  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);
  useEffect(() => { isBufferingRef.current = isBuffering; }, [isBuffering]);
  useEffect(() => { durationRef.current = duration; }, [duration]);
  useEffect(() => { hapticsStateRef.current = hapticsState; }, [hapticsState]);
  useEffect(() => { outputLatencyRef.current = outputLatency; }, [outputLatency]);
  useEffect(() => { nowPlayingOpenRef.current = showNowPlaying; }, [showNowPlaying]);
  useEffect(() => { currentTrackRef.current = currentTrack; }, [currentTrack]);
  useEffect(() => { stateRef.current = state; }, [state]);

  const cloudSessionRef = useRef<CloudSession | null>(null);
  useEffect(() => { cloudSessionRef.current = cloudSession; }, [cloudSession]);
  const lastCloudPullRef = useRef<number>(0);
  const dlEmitRef = useRef<Record<string, { intPct: number; at: number }>>({});

  const kvWriteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isLocalOnlyTrack = useCallback((t: Track | null | undefined): boolean => {
    if (!t || !t.id) return true;
    if ((t as any).isLocal) return true;
    if (t.source === 'local') return true;
    if (/^(?:local|fetch|direct)-/i.test(t.id)) return true;
    const artist = String(t.artist || '').trim().toLowerCase();
    if (
      artist === 'local file' ||
      artist === 'ملف محلي' ||
      artist.startsWith('ملف محلي (') ||
      artist.startsWith('downloaded (') ||
      artist.startsWith('direct (') ||
      artist.startsWith('رابط مباشر')
    ) {
      return true;
    }
    const stream = String(t.streamURL || '').trim();
    if (stream.startsWith('file://') || stream.startsWith('/')) return true;
    const hasYouTube = Boolean(t.youtubeVideoId && String(t.youtubeVideoId).trim().length > 0);
    const hasOnlineStream = /^https?:\/\//i.test(stream) && !/googlevideo\.com/i.test(stream);
    if (!hasYouTube && !hasOnlineStream) return true;
    return false;
  }, []);

  const stripLocalFields = useCallback((t: Track): Track => {
    const { localPath: _lp, localFileName: _lf, filePath: _fp, ...rest } = t as Track & { filePath?: string };
    return { ...rest, isOffline: false };
  }, []);

  const refreshSpeedDialRef = useRef<((fetchRemote?: boolean, overridePins?: Track[]) => Promise<void>) | null>(null);

  const customLyricsMetaRef = useRef<Record<string, CustomLyricsMetaEntry>>((() => {
    try {
      const raw = FastKV.getString(CUSTOM_LYRICS_META_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {};
  })());

  const saveCustomLyricsMeta = useCallback((meta: Record<string, CustomLyricsMetaEntry>) => {
    customLyricsMetaRef.current = meta;
    try {
      FastKV.set(CUSTOM_LYRICS_META_KEY, JSON.stringify(meta));
    } catch {}
  }, []);

  const buildCloudSyncPayload = useCallback(
    (st: PersistedState): PersistedState => {
      const isSyncableTrack = (t: Track | null | undefined): t is Track =>
        Boolean(t && t.id && (t.title || t.youtubeVideoId));
      return {
        ...st,
        offlineTracks: [],
        fileFolders: [],
        favorites: (st.favorites || []).filter(isSyncableTrack).map(stripDeviceLocalTrackForCloud),
        recentlyPlayed: (st.recentlyPlayed || []).filter(isSyncableTrack).map(stripDeviceLocalTrackForCloud),
        playlists: (st.playlists || []).map((p) => ({
          ...p,
          tracks: Array.isArray(p.tracks) ? p.tracks.filter(isSyncableTrack).map(stripDeviceLocalTrackForCloud) : [],
        })),
      };
    },
    [],
  );

  const buildCloudSyncV2Extras = useCallback(async (st: PersistedState): Promise<CloudSyncV2Extras> => {
    const { lrcEntries, offsets } = await exportLyricsCloudSnapshot();
    const now = Date.now();
    const meta: Record<string, CustomLyricsMetaEntry> = { ...(customLyricsMetaRef.current || {}) };
    const keyToTrack = new Map<string, Track>();
    for (const tr of [
      ...(st.offlineTracks || []),
      ...(st.favorites || []),
      ...(st.recentlyPlayed || []),
      ...(st.syncedLibraryTracks || []),
    ]) {
      if (!tr) continue;
      for (const k of [tr.id, ...getCanonicalLyricsKeys(tr)]) {
        if (k && !keyToTrack.has(k)) keyToTrack.set(k, tr);
      }
    }
    let metaDirty = false;
    for (const [k, txt] of Object.entries(st.customLyrics || {})) {
      if (!k || typeof txt !== 'string') continue;
      const tr = keyToTrack.get(k);
      const cur = meta[k];
      if (!cur && txt.trim().length > 0) {
        meta[k] = {
          text: txt,
          updatedAt: now,
          ...(tr?.title ? { title: tr.title, titleNorm: normalizeTrackKey(tr.title) } : {}),
          ...(tr?.artist ? { artist: tr.artist, artistNorm: normalizeTrackKey(tr.artist) } : {}),
          ...(tr?.youtubeVideoId ? { youtubeVideoId: tr.youtubeVideoId } : {}),
        };
        metaDirty = true;
      } else if (cur && !cur.deleted && tr && (!cur.title || !cur.artist || !cur.youtubeVideoId || !cur.titleNorm)) {
        meta[k] = {
          ...cur,
          ...(cur.title || !tr.title ? {} : { title: tr.title }),
          ...(cur.artist || !tr.artist ? {} : { artist: tr.artist }),
          ...(cur.youtubeVideoId || !tr.youtubeVideoId ? {} : { youtubeVideoId: tr.youtubeVideoId }),
          ...(cur.titleNorm || !(cur.title || tr.title) ? {} : { titleNorm: normalizeTrackKey(cur.title || tr.title) }),
          ...(cur.artistNorm || !(cur.artist || tr.artist) ? {} : { artistNorm: normalizeTrackKey(cur.artist || tr.artist) }),
        };
        metaDirty = true;
      }
    }
    if (metaDirty) saveCustomLyricsMeta(meta);

    let pinnedTs = Number(FastKV.getString(PINNED_TS_KEY) || 0) || 0;
    const curPins = pinnedTracksRef.current || [];
    if (curPins.length > 0 && pinnedTs === 0) {
      pinnedTs = now;
      try { FastKV.set(PINNED_TS_KEY, String(pinnedTs)); } catch {}
    }

    let orderTs = Number(FastKV.getString(LIB_CAT_ORDER_TS_KEY) || 0) || 0;
    const curOrder = normalizeLibraryCatOrder(libOrderRef.current);
    if (orderTs === 0) {
      orderTs = now;
      try { FastKV.set(LIB_CAT_ORDER_TS_KEY, String(orderTs)); } catch {}
    }

    return {
      syncSchemaVersion: 2,
      customLyricsMeta: meta,
      lrcCacheEntries: lrcEntries,
      lyricOffsets: offsets,
      pinnedSpeedDial: {
        tracks: curPins.map(stripDeviceLocalTrackForCloud),
        updatedAt: pinnedTs,
      },
      libraryTabOrder: {
        order: curOrder,
        updatedAt: orderTs,
      },
      removedRecentlyPlayed: removedRecentlyPlayedRef.current,
      deletedTracks: deletedTracksRef.current,
      hiddenHomeIds: hiddenHomeIdsRef.current,
    };
  }, [saveCustomLyricsMeta]);

  const scheduleCloudPush = useCallback((snapshotOverride?: PersistedState) => {
    if (!cloudSessionRef.current) return;
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(async () => {
      const ses = cloudSessionRef.current;
      if (!ses) return;
      const targetState = snapshotOverride || stateRef.current;
      const extras = await buildCloudSyncV2Extras(targetState);
      if (ses.idToken) {
        const res = await pushLibraryToCloud(ses, buildCloudSyncPayload(targetState), extras);
        if (res?.authExpired) {
          const ar = stateRef.current.language === 'ar';
          setCloudMsg(
            ar
              ? 'انتهت صلاحية جلسة Google — يرجى تسجيل الخروج ثم الدخول مجدداً.'
              : 'Google session expired — please sign out and sign in again.',
          );
        } else if (res?.error) {
          const ar = stateRef.current.language === 'ar';
          setCloudMsg(ar ? `فشل المزامنة: ${res.error}` : `Sync error: ${res.error}`);
        } else if (res && !res.error) {
          setCloudSession(res.session);
          setCloudMsg(null);
        }
      }
    }, 8000);
  }, [buildCloudSyncPayload, buildCloudSyncV2Extras]);

  useEffect(() => {
    return subscribeLyricsChanged(() => {
      scheduleCloudPush();
    });
  }, [scheduleCloudPush]);

  const lyricsDirtyRef = useRef(false);
  const persist = useCallback((updater: (prev: PersistedState) => PersistedState) => {
    setState((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      stateRef.current = next;
      if (next.customLyrics !== prev.customLyrics) {
        lyricsDirtyRef.current = true;
      }
      if (kvWriteTimerRef.current) clearTimeout(kvWriteTimerRef.current);
      kvWriteTimerRef.current = setTimeout(() => {
        kvWriteTimerRef.current = null;
        InteractionManager.runAfterInteractions(() => {
          const { customLyrics: curLyrics, ...curRest } = stateRef.current;
          try {
            const rawFast = JSON.stringify(curRest);
            try { FastKV.set(STORE_KEY, rawFast); } catch {}
            NativeStorage.setItem(STORE_KEY, rawFast);
          } catch {}
          if (lyricsDirtyRef.current) {
            lyricsDirtyRef.current = false;
            try {
              const rawLyrics = JSON.stringify(curLyrics || {});
              try { FastKV.set(CUSTOM_LYRICS_KEY, rawLyrics); } catch {}
              NativeStorage.setItem(CUSTOM_LYRICS_KEY, rawLyrics);
            } catch {}
          }
        });
      }, 180);
      if (cloudSessionRef.current) {
        scheduleCloudPush(next);
      }
      return next;
    });
  }, [scheduleCloudPush]);

  const updateRepeatMode = useCallback((next: RepeatMode | ((prev: RepeatMode) => RepeatMode)) => {
    repeatChangedManuallyRef.current = true;
    const prevMode = repeatRef.current;
    const resolved: RepeatMode = typeof next === 'function' ? next(prevMode) : next;
    const safe = normalizeRepeatMode(resolved);
    repeatRef.current = safe;
    setRepeatMode(safe);
    persist((prev) => (prev.repeatMode === safe ? prev : { ...prev, repeatMode: safe }));
  }, [persist]);
  updateRepeatModeRef.current = updateRepeatMode;

  const reconcileAndSyncCloud = useCallback(async (
    ses: CloudSession,
    pushAfter = true,
  ): Promise<{
    session: CloudSession;
    queuedCount: number;
    summary?: {
      lyricsCount: number;
      pinsCount: number;
      recentCount: number;
      tracksOnDriveCount: number;
      totalOfflineCount: number;
    };
    error?: string;
    authExpired?: boolean;
  } | null> => {
    lastCloudPullRef.current = Date.now();
    const ar = stateRef.current.language === 'ar';
    let activeSes = ses;
    let pulledState: any = null;
    let cloudPullErr: { error?: string; authExpired?: boolean } | null = null;
    if (ses.idToken) {
      try {
        const pulled = await pullLibraryFromCloud(ses);
        if (!pulled) {
          cloudPullErr = { error: 'Cloud pull failed' };
        } else if (pulled.error) {
          activeSes = pulled.session || ses;
          cloudPullErr = { error: pulled.error, authExpired: pulled.authExpired };
        } else {
          activeSes = pulled.session || ses;
          pulledState = pulled.state;
          setCloudSession(activeSes);
        }
      } catch (e: any) {
        cloudPullErr = { error: e?.message || 'Cloud pull failed' };
      }
    }

    if (cloudPullErr) {
      return {
        session: activeSes,
        queuedCount: 0,
        error: cloudPullErr.error,
        authExpired: cloudPullErr.authExpired,
      };
    }

    let mergedSnapshot: PersistedState = stateRef.current;
    let finalPins = pinnedTracksRef.current || [];

    const remote = pulledState;
    if (remote) {
      const prev = stateRef.current;
      const uid = activeSes.uid || null;

      // Build remote catalog map from cloudSync pools so cover art, youtubeVideoId, externalURL & metadata propagate
      const remoteTrackCatalog: Record<string, Track> = {};
      const allRemotePool: Track[] = [
        ...(Array.isArray(remote.offlineTracks) ? remote.offlineTracks.map((t: Track) => ({ ...t, syncedFromOtherDevice: true })) : []),
        ...(Array.isArray(remote.syncedLibraryTracks) ? remote.syncedLibraryTracks.map((t: Track) => ({ ...t, syncedFromOtherDevice: true })) : []),
        ...(Array.isArray(remote.pinnedSpeedDial?.tracks) ? remote.pinnedSpeedDial.tracks : []),
        ...(Array.isArray(remote.favorites) ? remote.favorites : []),
        ...(Array.isArray(remote.recentlyPlayed) ? remote.recentlyPlayed : []),
        ...(Array.isArray(remote.playlists) ? remote.playlists.flatMap((p: any) => (Array.isArray(p?.tracks) ? p.tracks : [])) : []),
      ];
      for (const ct of allRemotePool) {
        if (ct?.id && !remoteTrackCatalog[ct.id]) {
          remoteTrackCatalog[ct.id] = ct;
        }
      }
      const catalogValues = Object.values(remoteTrackCatalog);
      const findAllCatalogMatches = (tr: Track): Track[] => {
        if (!tr) return [];
        const matches: Track[] = [];
        const seen = new Set<string>();
        const addMatch = (ct: Track | undefined) => {
          if (!ct || !ct.id || seen.has(ct.id)) return;
          seen.add(ct.id);
          matches.push(ct);
        };
        if (tr.id && remoteTrackCatalog[tr.id]) {
          addMatch(remoteTrackCatalog[tr.id]);
        }
        const ytId = extractYTIdFromTrack(tr);
        if (ytId) {
          for (const ct of catalogValues) {
            if (extractYTIdFromTrack(ct) === ytId) addMatch(ct);
          }
        }
        const cleanUrl = (tr.externalURL || tr.downloadURL || '').trim().toLowerCase();
        if (cleanUrl) {
          for (const ct of catalogValues) {
            if (
              (ct.externalURL && ct.externalURL.trim().toLowerCase() === cleanUrl) ||
              (ct.downloadURL && ct.downloadURL.trim().toLowerCase() === cleanUrl)
            ) {
              addMatch(ct);
            }
          }
        }
        for (const ct of catalogValues) {
          if (tracksMatchByIdentity(ct, tr)) addMatch(ct);
        }
        const ltTitle = normMatchStr(cleanTrackTitle(tr.title || ''));
        const ltArtist = normMatchStr(tr.artist || '').replace(/\s*\btopic\b$/i, '').trim();
        const ltGeneric = isGenericArtistName(ltArtist);
        const ltComb = normMatchStr(`${cleanTrackTitle(tr.title || '')} ${ltGeneric ? '' : ltArtist}`);
        const ltToks = new Set(ltComb.split(' ').filter((w) => w.length >= 2));
        if (ltTitle) {
          for (const ct of catalogValues) {
            if (ct.id && seen.has(ct.id)) continue;
            const ctTitle = normMatchStr(cleanTrackTitle(ct.title || ''));
            const ctArtist = normMatchStr(ct.artist || '').replace(/\s*\btopic\b$/i, '').trim();
            const ctGeneric = isGenericArtistName(ctArtist);
            const bothDur = (tr.duration || 0) > 20 && (ct.duration || 0) > 20;
            const durOk = !bothDur || Math.abs((tr.duration || 0) - (ct.duration || 0)) <= 15;
            if (!durOk || !ctTitle) continue;
            const titleSub =
              ltTitle === ctTitle ||
              (ltTitle.length >= 5 && ctTitle.length >= 5 && (ltTitle.includes(ctTitle) || ctTitle.includes(ltTitle)));
            const artistOk =
              ltGeneric ||
              ctGeneric ||
              ltArtist === ctArtist ||
              (ltArtist.length >= 3 && ctArtist.length >= 3 && (ltArtist.includes(ctArtist) || ctArtist.includes(ltArtist)));
            if (titleSub && artistOk) {
              addMatch(ct);
              continue;
            }
            const ctComb = normMatchStr(`${cleanTrackTitle(ct.title || '')} ${ctGeneric ? '' : ctArtist}`);
            const ctToks = ctComb.split(' ').filter((w) => w.length >= 2);
            if (
              ltToks.size >= 2 &&
              ctToks.length >= 2 &&
              (ctToks.every((w) => ltToks.has(w)) || Array.from(ltToks).every((w) => ctComb.includes(w)))
            ) {
              addMatch(ct);
            }
          }
        }
        return matches;
      };
      const findCatalogMatch = (tr: Track): Track | undefined => findAllCatalogMatches(tr)[0];
      const matchedLocalCatalogPairs: Array<{ lt: Track; catMatches: Track[] }> = [];
      const localTracks = (prev.offlineTracks || []).map((lt) => {
        const catMatches = findAllCatalogMatches(lt);
        const catMatch = catMatches[0];
        if (catMatch) {
          const hasLocalCover = Boolean(lt.artworkURL && /^file:\/\//i.test(lt.artworkURL));
          const donorWithCover = catMatches.find((cm) => Boolean(cm.remoteArtworkURL || cm.artworkURL)) || catMatch;
          const catCover =
            donorWithCover.remoteArtworkURL ||
            (donorWithCover.artworkURL && !/^file:\/\//i.test(donorWithCover.artworkURL) ? donorWithCover.artworkURL : undefined) ||
            donorWithCover.artworkURL;
          const nextArt =
            !lt.artworkURL || (!hasLocalCover && Boolean(catCover))
              ? catCover || lt.artworkURL
              : lt.artworkURL;
          const nextTitle =
            (!lt.title || hasMessyDownloadedTitle(lt.title)) && catMatch.title && !hasMessyDownloadedTitle(catMatch.title)
              ? catMatch.title
              : lt.title;
          const nextArtist =
            isPlaceholderArtist(lt.artist) && catMatch.artist && !isPlaceholderArtist(catMatch.artist)
              ? catMatch.artist
              : lt.artist;
          const donorYt = catMatches.map((cm) => cm.youtubeVideoId || extractYTIdFromTrack(cm)).find(Boolean);
          const donorExtUrl = catMatches.map((cm) => cm.externalURL || cm.downloadURL).find(Boolean);
          const updatedLt: Track = {
            ...lt,
            title: nextTitle,
            artist: nextArtist,
            driveAudioFileId: lt.driveAudioFileId || catMatch.driveAudioFileId,
            driveCoverFileId: lt.driveCoverFileId || catMatch.driveCoverFileId,
            remoteArtworkURL: donorWithCover.remoteArtworkURL || lt.remoteArtworkURL,
            ...(nextArt ? { artworkURL: nextArt } : {}),
            youtubeVideoId: lt.youtubeVideoId || donorYt || undefined,
            externalURL: lt.externalURL || donorExtUrl,
          };
          matchedLocalCatalogPairs.push({ lt: updatedLt, catMatches });
          return updatedLt;
        }
        return lt;
      });
      const localById = new Map<string, Track>();
      for (const lt of localTracks) {
        if (lt?.id && (lt.localPath || lt.localFileName)) {
          localById.set(lt.id, lt);
        }
      }

      const sanitizeSyncedTrack = (t: Track): Track => {
        const catMatch =
          (t?.id && remoteTrackCatalog[t.id]) ||
          catalogValues.find((ct) => tracksMatchByIdentity(ct, t));
        const isSyncedOffline = Boolean(t?.syncedFromOtherDevice || catMatch?.syncedFromOtherDevice);
        const catRemoteArt = catMatch
          ? catMatch.remoteArtworkURL ||
            (catMatch.artworkURL && !/^file:\/\//i.test(catMatch.artworkURL) ? catMatch.artworkURL : undefined) ||
            catMatch.artworkURL
          : undefined;
        const tHasLocalArt = Boolean(t?.artworkURL && /^file:\/\//i.test(t.artworkURL));
        const enriched: Track = catMatch
          ? {
              ...t,
              youtubeVideoId: t.youtubeVideoId || catMatch.youtubeVideoId || extractYTIdFromTrack(catMatch) || undefined,
              externalURL: t.externalURL || catMatch.externalURL || catMatch.downloadURL,
              remoteArtworkURL: catMatch.remoteArtworkURL || t.remoteArtworkURL,
              ...(!t.artworkURL || tHasLocalArt ? (catRemoteArt ? { artworkURL: catRemoteArt } : {}) : {}),
              ...(isSyncedOffline ? { syncedFromOtherDevice: true } : {}),
            }
          : isSyncedOffline
          ? { ...t, syncedFromOtherDevice: true }
          : t;
        const localCopy =
          (enriched?.id ? localById.get(enriched.id) : undefined) ||
          findMatchingOfflineTrack(enriched, localTracks);
        if (localCopy) {
          const { filePath: _fp, syncedFromOtherDevice: _sfod, ...rest } = enriched as Track & { filePath?: string };
          const bestArt = localCopy.artworkURL || enriched.artworkURL || enriched.remoteArtworkURL;
          return {
            ...rest,
            localPath: localCopy.localPath,
            localFileName: localCopy.localFileName,
            youtubeVideoId: localCopy.youtubeVideoId || rest.youtubeVideoId,
            externalURL: localCopy.externalURL || rest.externalURL,
            remoteArtworkURL: localCopy.remoteArtworkURL || rest.remoteArtworkURL,
            ...(bestArt ? { artworkURL: bestArt } : {}),
            isOffline: true,
          };
        }
        const stripped = stripLocalFields(enriched);
        return isSyncedOffline ? { ...stripped, syncedFromOtherDevice: true } : stripped;
      };

      // 1. Merge LRC synced cache & timing offsets safely by updatedAt
      await mergeLyricsCloudSnapshot(
        remote.lrcCacheEntries || {},
        remote.lyricOffsets || {},
      );

      // 2. Union-merge customLyricsMeta by updatedAt (never lose user-added lyrics!)
      const now = Date.now();
      const mergedMeta: Record<string, CustomLyricsMetaEntry> = { ...(customLyricsMetaRef.current || {}) };
      for (const [k, txt] of Object.entries(prev.customLyrics || {})) {
        if (k && typeof txt === 'string' && txt.trim() && !mergedMeta[k]) {
          mergedMeta[k] = { text: txt, updatedAt: now };
        }
      }
      const mergeMetaSource = (srcMeta?: Record<string, any>) => {
        if (!srcMeta || typeof srcMeta !== 'object') return;
        for (const [k, rEntry] of Object.entries(srcMeta)) {
          if (!k || !rEntry) continue;
          const lEntry = mergedMeta[k];
          const textVal = rEntry.text || rEntry.rawSynced || rEntry.plain || '';
          const normalizedEntry: CustomLyricsMetaEntry = {
            text: textVal,
            updatedAt: rEntry.updatedAt || now,
            ...(rEntry.deleted ? { deleted: true } : {}),
            ...(rEntry.title ? { title: rEntry.title } : {}),
            ...(rEntry.artist ? { artist: rEntry.artist } : {}),
            ...(rEntry.youtubeVideoId ? { youtubeVideoId: rEntry.youtubeVideoId } : {}),
            ...(rEntry.titleNorm ? { titleNorm: rEntry.titleNorm } : {}),
            ...(rEntry.artistNorm ? { artistNorm: rEntry.artistNorm } : {}),
          };
          if (!lEntry) {
            if (!normalizedEntry.deleted || normalizedEntry.updatedAt > 0) mergedMeta[k] = normalizedEntry;
          } else if ((normalizedEntry.updatedAt || 0) > (lEntry.updatedAt || 0)) {
            if (normalizedEntry.deleted || (normalizedEntry.text && normalizedEntry.text.trim().length > 0)) {
              mergedMeta[k] = normalizedEntry;
            }
          }
        }
      };
      mergeMetaSource(remote.customLyricsMeta);

      if (remote.customLyrics && typeof remote.customLyrics === 'object') {
        for (const [k, txt] of Object.entries(remote.customLyrics)) {
          if (k && typeof txt === 'string' && txt.trim() && !mergedMeta[k]) {
            mergedMeta[k] = { text: txt, updatedAt: 1 };
          }
        }
      }

      // Cross-enrich mergedMeta from ALL synced track pools so entries lacking title/artist still fuzzy-match
      const catalogMap: Record<string, Track> = { ...remoteTrackCatalog };
      for (const [k, m] of Object.entries(mergedMeta)) {
        if (!m || m.deleted) continue;
        const ct = catalogMap[k];
        if (ct && (!m.title || !m.artist || !m.youtubeVideoId || !m.titleNorm)) {
          const yt = m.youtubeVideoId || ct.youtubeVideoId || extractYTIdFromTrack(ct) || undefined;
          const tVal = m.title || ct.title;
          const aVal = m.artist || ct.artist;
          mergedMeta[k] = {
            ...m,
            ...(tVal ? { title: tVal, titleNorm: m.titleNorm || normalizeTrackKey(tVal) } : {}),
            ...(aVal ? { artist: aVal, artistNorm: m.artistNorm || normalizeTrackKey(aVal) } : {}),
            ...(yt ? { youtubeVideoId: yt } : {}),
          };
        }
      }

      const mergedCustomLyrics: Record<string, string> = {};
      for (const [k, entry] of Object.entries(mergedMeta)) {
        if (!entry.deleted && entry.text) {
          mergedCustomLyrics[k] = entry.text;
        }
      }

      // Alias synced lyrics from ALL matching catalog items & LRC cache onto EVERY localTrack
      if (localTracks.length > 0) {
        const lrcCloudPool: Record<string, any> = { ...(remote.lrcCacheEntries || {}) };
        const catsByLocalId = new Map<string, Track[]>();
        for (const pair of matchedLocalCatalogPairs) {
          catsByLocalId.set(pair.lt.id, pair.catMatches);
        }
        const lrcCachePromises: Array<Promise<any>> = [];

        for (const lt of localTracks) {
          const catMatches = catsByLocalId.get(lt.id) || [];
          const primaryCat = catMatches[0];
          if (catMatches.length > 0) {
            clearTrackNotFound(lt.id);
            for (const cm of catMatches) {
              if (cm.id && cm.id !== lt.id) clearTrackNotFound(cm.id);
            }
          }

          if (mergedMeta[lt.id]?.deleted) continue;

          const catKeys = Array.from(
            new Set(
              catMatches.flatMap((cm) => [cm.id, ...getCanonicalLyricsKeys(cm), ...getTrackCanonicalKeys(cm)]),
            ),
          ).filter(Boolean);
          const ltKeys = Array.from(new Set([lt.id, ...getCanonicalLyricsKeys(lt), ...getTrackCanonicalKeys(lt)])).filter(Boolean);

          let foundText = '';
          for (const cm of catMatches) {
            foundText = findCustomLyricsForTrack(cm, mergedCustomLyrics, mergedMeta);
            if (foundText) break;
          }
          if (!foundText) {
            foundText = findCustomLyricsForTrack(lt, mergedCustomLyrics, mergedMeta);
          }

          let donorEntry: any = null;
          for (const k of [...ltKeys, ...catKeys]) {
            const m = mergedMeta[k];
            if (m && !m.deleted && m.text) {
              donorEntry = m;
              if (!foundText) foundText = m.text;
              break;
            }
          }

          if (!foundText) {
            for (const k of [...catKeys, ...ltKeys]) {
              const e = lrcCloudPool[k];
              const eTxt = e ? e.rawSynced || e.plain || e.text || '' : '';
              if (eTxt && eTxt.trim().length > 0) {
                foundText = eTxt;
                donorEntry = e;
                break;
              }
            }
          }

          if (!foundText) {
            let fuzzyLrc: ReturnType<typeof findFuzzyLyricsInRecord<any>> = null;
            for (const cm of catMatches) {
              fuzzyLrc = findFuzzyLyricsInRecord(
                cm,
                lrcCloudPool,
                (k) => lrcCloudPool[k],
                (e: any) => Boolean(e && (e.rawSynced || e.plain || e.text)),
              );
              if (fuzzyLrc?.value) break;
            }
            if (!fuzzyLrc?.value) {
              fuzzyLrc = findFuzzyLyricsInRecord(
                lt,
                lrcCloudPool,
                (k) => lrcCloudPool[k],
                (e: any) => Boolean(e && (e.rawSynced || e.plain || e.text)),
              );
            }
            if (fuzzyLrc?.value) {
              foundText = fuzzyLrc.value.rawSynced || fuzzyLrc.value.plain || fuzzyLrc.value.text || '';
              donorEntry = fuzzyLrc.value;
            }
          }

          if (!foundText) {
            const cachedRes = await findCachedLyricsForTrack(lt).catch(() => null);
            if (cachedRes) {
              if (cachedRes.synced && cachedRes.synced.length > 0) {
                foundText = cachedRes.synced
                  .map((l) => {
                    const mm = String(Math.floor(l.timeSec / 60)).padStart(2, '0');
                    const ss = (l.timeSec % 60).toFixed(2).padStart(5, '0');
                    return `[${mm}:${ss}] ${l.text}`;
                  })
                  .join('\n');
              } else if (cachedRes.plain && cachedRes.plain.trim().length > 15) {
                foundText = cachedRes.plain;
              }
            }
          }

          if (foundText && foundText.trim().length > 0) {
            clearTrackNotFound(lt.id);
            const donorTs = Number(donorEntry?.updatedAt || donorEntry?.ts || now) || now;
            const ytForEntry =
              lt.youtubeVideoId ||
              primaryCat?.youtubeVideoId ||
              extractYTIdFromTrack(lt) ||
              (primaryCat ? extractYTIdFromTrack(primaryCat) : null) ||
              undefined;
            const titleVal = lt.title || primaryCat?.title;
            const artistVal = lt.artist || primaryCat?.artist;
            const titleNorm = titleVal ? normalizeTrackKey(titleVal) : undefined;
            const artistNorm = artistVal ? normalizeTrackKey(artistVal) : undefined;

            const aliasTargets = Array.from(new Set([lt.id, ...getCanonicalLyricsKeys(lt)])).filter(Boolean);
            for (const ak of aliasTargets) {
              const cur = mergedMeta[ak];
              if (cur?.deleted) continue;
              if (!cur || !cur.text || donorTs >= (cur.updatedAt || 0)) {
                mergedMeta[ak] = {
                  text: foundText,
                  updatedAt: Math.max(donorTs, cur?.updatedAt || 0),
                  ...(titleVal ? { title: titleVal } : {}),
                  ...(artistVal ? { artist: artistVal } : {}),
                  ...(ytForEntry ? { youtubeVideoId: ytForEntry } : {}),
                  ...(titleNorm ? { titleNorm } : {}),
                  ...(artistNorm ? { artistNorm } : {}),
                };
                mergedCustomLyrics[ak] = foundText;
              }
            }
            lrcCachePromises.push(saveSyncedOrCustomLyricsToCache(lt, foundText, 'custom').catch(() => {}));
          }
        }

        if (lrcCachePromises.length > 0) {
          await Promise.all(lrcCachePromises);
        }
      }

      saveCustomLyricsMeta(mergedMeta);

      // 3. Merge deletedTracks & hiddenHomeIds tombstones first so permanently deleted tracks never reappear
      const mergedDeletedTracks: Record<string, number> = { ...(deletedTracksRef.current || {}) };
      if (remote.deletedTracks && typeof remote.deletedTracks === 'object') {
        for (const [k, ts] of Object.entries(remote.deletedTracks)) {
          if (typeof ts === 'number' && ts > (mergedDeletedTracks[k] || 0)) {
            mergedDeletedTracks[k] = ts;
          }
        }
      }
      saveDeletedTracks(mergedDeletedTracks, uid);

      if (Array.isArray(remote.hiddenHomeIds) && remote.hiddenHomeIds.length > 0) {
        const mergedHidden = Array.from(new Set([...(hiddenHomeIdsRef.current || []), ...remote.hiddenHomeIds]));
        if (mergedHidden.length !== (hiddenHomeIdsRef.current || []).length) {
          hiddenHomeIdsRef.current = mergedHidden;
          setHiddenHomeIds(mergedHidden);
          saveHiddenHomeIds(mergedHidden, uid);
        }
      }

      const isPermanentlyDeleted = (t: Track): boolean => {
        for (const k of getTrackCanonicalKeys(t)) {
          const delTs = mergedDeletedTracks[k] || 0;
          if (delTs > 0) return true;
        }
        return false;
      };

      // Merge playlists & favorites by id (preserving local file paths when downloaded on this device)
      const pMap = new Map<string, Playlist>();
      for (const p of prev.playlists || []) {
        if (p?.id && !pMap.has(p.id)) {
          pMap.set(p.id, {
            ...p,
            tracks: Array.isArray(p.tracks) ? p.tracks.map(sanitizeSyncedTrack).filter((t: Track) => !isPermanentlyDeleted(t)) : [],
          });
        }
      }
      for (const p of remote.playlists || []) {
        if (p?.id && !pMap.has(p.id)) {
          pMap.set(p.id, {
            ...p,
            tracks: Array.isArray(p.tracks) ? p.tracks.map(sanitizeSyncedTrack).filter((t: Track) => !isPermanentlyDeleted(t)) : [],
          });
        }
      }
      const mergedPlaylists = Array.from(pMap.values());

      const favMap = new Map<string, Track>();
      for (const t of prev.favorites || []) {
        if (isPermanentlyDeleted(t)) continue;
        const key = getTrackIdentityKey(t);
        if (key && !favMap.has(key)) favMap.set(key, sanitizeSyncedTrack(t));
      }
      for (const t of remote.favorites || []) {
        if (isPermanentlyDeleted(t)) continue;
        const key = getTrackIdentityKey(t);
        if (key && !favMap.has(key)) favMap.set(key, sanitizeSyncedTrack(t));
      }
      const mergedFavs = Array.from(favMap.values());

      // 4. Merge removedRecentlyPlayed tombstones & recentlyPlayed by canonical identity
      const mergedTombstones: Record<string, number> = { ...(removedRecentlyPlayedRef.current || {}) };
      if (remote.removedRecentlyPlayed && typeof remote.removedRecentlyPlayed === 'object') {
        for (const [k, ts] of Object.entries(remote.removedRecentlyPlayed)) {
          if (typeof ts === 'number' && ts > (mergedTombstones[k] || 0)) {
            mergedTombstones[k] = ts;
          }
        }
      }
      saveRemovedRecentlyPlayed(mergedTombstones, uid);

      const isTombstonedRecent = (t: Track): boolean => {
        if (isPermanentlyDeleted(t)) return true;
        const playedTs = (t as any).playedAt || t.addedAt || 0;
        for (const k of getTrackCanonicalKeys(t)) {
          const delTs = mergedTombstones[k] || 0;
          if (delTs > 0 && playedTs <= delTs) return true;
        }
        return false;
      };

      const rpCombined = [
        ...(prev.recentlyPlayed || []),
        ...(remote.recentlyPlayed || []),
      ]
        .map(sanitizeSyncedTrack)
        .filter((t) => !isTombstonedRecent(t));
      const mergedRecentlyPlayed = dedupeTracksByIdentity(rpCombined, true).slice(0, 60);

      // 5. Merge Speed Dial pins by updatedAt (NEVER drop synced pins just because not local)
      const localPins = pinnedTracksRef.current || [];
      const localPinTs = Number(FastKV.getString(PINNED_TS_KEY) || 0) || 0;
      const remotePinObj = remote.pinnedSpeedDial;
      if (remotePinObj && Array.isArray(remotePinObj.tracks)) {
        const remotePinTs = Number(remotePinObj.updatedAt || 0) || 0;
        const shouldTakeRemotePins =
          (localPins.length === 0 && remotePinObj.tracks.length > 0) ||
          (remotePinTs > localPinTs && (remotePinObj.tracks.length > 0 || remotePinTs > 0));
        if (shouldTakeRemotePins) {
          finalPins = remotePinObj.tracks.map(sanitizeSyncedTrack).filter((t: Track) => !isPermanentlyDeleted(t));
          pinnedTracksRef.current = finalPins;
          setPinnedTracks(finalPins);
          try { FastKV.set(PINNED_TS_KEY, String(remotePinTs || now)); } catch {}
          await savePinnedTracks(finalPins, uid);
        } else if (localPins.length > 0) {
          finalPins = localPins.map(sanitizeSyncedTrack).filter((t: Track) => !isPermanentlyDeleted(t));
        }
      }

      // 6. Merge Library tab order by updatedAt
      const localOrderTs = Number(FastKV.getString(LIB_CAT_ORDER_TS_KEY) || 0) || 0;
      const remoteOrderObj = remote.libraryTabOrder;
      if (remoteOrderObj && Array.isArray(remoteOrderObj.order) && remoteOrderObj.order.length > 0) {
        const remoteOrderTs = Number(remoteOrderObj.updatedAt || 0) || 0;
        if (remoteOrderTs > localOrderTs) {
          const nextOrd = normalizeLibraryCatOrder(remoteOrderObj.order);
          libOrderRef.current = nextOrd;
          setLibraryCategoryOrder(nextOrd);
          saveLibraryCatOrder(nextOrd, remoteOrderTs);
          if (!librarySectionUserPickedRef.current) {
            setLibrarySection(getDefaultLibraryTab(nextOrd));
          }
        }
      }

      // 7. Merge syncedLibraryTracks (metadata of tracks downloaded on user's other devices, NOT locally on this device)
      const remoteSyncedLib = catalogValues
        .filter((ct) => Boolean(ct?.syncedFromOtherDevice) && !isPermanentlyDeleted(ct))
        .map(sanitizeSyncedTrack)
        .filter((ct) => !ct.localPath && !ct.localFileName && !isPermanentlyDeleted(ct));
      const localSyncedLib = (prev.syncedLibraryTracks || [])
        .map(sanitizeSyncedTrack)
        .filter((ct) => !ct.localPath && !ct.localFileName && !isPermanentlyDeleted(ct));
      const mergedSyncedLibraryTracks = dedupeTracksByIdentity(
        [...localSyncedLib, ...remoteSyncedLib],
        true,
      );

      // 8. Merge Search History (queries + recentSearchTracks)
      const remoteQueries: string[] = Array.isArray(remote.recentSearches) ? remote.recentSearches : [];
      const mergedQueries: string[] = [];
      const qSeen = new Set<string>();
      for (const q of [...(prev.recentSearches || []), ...remoteQueries]) {
        const clean = (q || '').trim();
        if (clean && !qSeen.has(clean.toLowerCase())) {
          qSeen.add(clean.toLowerCase());
          mergedQueries.push(clean);
        }
      }
      const mergedSearchTracks = dedupeTracksByIdentity(
        (prev.recentSearchTracks || []).map(sanitizeSyncedTrack).filter((t: Track) => !isPermanentlyDeleted(t)),
        true,
      ).slice(0, 30);

      mergedSnapshot = {
        ...prev,
        favorites: mergedFavs,
        playlists: mergedPlaylists,
        offlineTracks: localTracks,
        syncedLibraryTracks: mergedSyncedLibraryTracks,
        recentlyPlayed: mergedRecentlyPlayed,
        recentSearches: mergedQueries.slice(0, 30),
        recentSearchTracks: mergedSearchTracks,
        customLyrics: mergedCustomLyrics,
      };
      stateRef.current = mergedSnapshot;
      setState(mergedSnapshot);
      const { customLyrics: mergedLyricsOnly, ...mergedRest } = mergedSnapshot;
      const rawMergedFast = JSON.stringify(mergedRest);
      const rawMergedLyrics = JSON.stringify(mergedLyricsOnly || {});
      try { FastKV.set(STORE_KEY, rawMergedFast); } catch {}
      try { FastKV.set(CUSTOM_LYRICS_KEY, rawMergedLyrics); } catch {}
      NativeStorage.setItem(STORE_KEY, rawMergedFast);
      NativeStorage.setItem(CUSTOM_LYRICS_KEY, rawMergedLyrics);
      setLyricsIndexRev((n) => n + 1);
      setCurrentTrack((cur) => {
        if (!cur) return cur;
        const nextCur =
          localById.get(cur.id) ||
          findMatchingOfflineTrack(cur, localTracks) ||
          sanitizeSyncedTrack(cur);
        if (!nextCur) return cur;
        const changed =
          nextCur.artworkURL !== cur.artworkURL ||
          nextCur.remoteArtworkURL !== cur.remoteArtworkURL ||
          nextCur.youtubeVideoId !== cur.youtubeVideoId ||
          nextCur.externalURL !== cur.externalURL ||
          nextCur.title !== cur.title ||
          nextCur.artist !== cur.artist;
        if (changed) {
          currentTrackRef.current = nextCur;
          return nextCur;
        }
        return cur;
      });
      setActiveYTTrack((cur) => (cur ? sanitizeSyncedTrack(cur) : cur));
      refreshSpeedDialRef.current?.(false, finalPins);
    }

    if (pushAfter && activeSes.idToken) {
      const extras = await buildCloudSyncV2Extras(mergedSnapshot);
      try {
        const pushed = await pushLibraryToCloud(activeSes, buildCloudSyncPayload(mergedSnapshot), extras);
        if (pushed?.error) {
          return {
            session: pushed.session || activeSes,
            queuedCount: 0,
            error: pushed.error,
            authExpired: pushed.authExpired,
          };
        } else if (pushed?.session) {
          activeSes = pushed.session;
          setCloudSession(activeSes);
        }
      } catch {}
    }

    const { lrcEntries } = await exportLyricsCloudSnapshot();
    const lyricsCount = Math.max(
      Object.keys(mergedSnapshot.customLyrics || {}).length,
      Object.keys(lrcEntries || {}).length,
    );
    const totalOfflineCount = (mergedSnapshot.offlineTracks || []).length;
    return {
      session: activeSes,
      queuedCount: 0,
      summary: {
        lyricsCount,
        pinsCount: finalPins.length,
        recentCount: (mergedSnapshot.recentlyPlayed || []).length,
        tracksOnDriveCount: 0,
        totalOfflineCount,
      },
    };
  }, [
    buildCloudSyncPayload,
    buildCloudSyncV2Extras,
    getDefaultLibraryTab,
    saveCustomLyricsMeta,
    saveRemovedRecentlyPlayed,
    stripLocalFields,
  ]);

  const reconcileCloudRef = useRef(reconcileAndSyncCloud);
  reconcileCloudRef.current = reconcileAndSyncCloud;

  const downloadsDirRef = useRef('');
  type OfflineIndexItem = {
    track: Track;
    ytId: string | null;
    extUrl: string;
    normTitle: string;
    normArtist: string;
    isGenericArtist: boolean;
    normCombined: string;
    tokens: string[];
    duration: number;
  };
  const offlineIndexRef = useRef<OfflineIndexItem[]>([]);
  const offlineLookupMapsRef = useRef<{
    byId: Map<string, Track>;
    byYtId: Map<string, Track>;
    byLocalFileName: Map<string, Track>;
    byLocalPath: Map<string, Track>;
    byExtUrl: Map<string, Track>;
    byNormTitleArtist: Map<string, Track>;
  } | null>(null);

  const resolveTrack = useCallback((t: Track): Track => {
    let off: Track | undefined;
    const maps = offlineLookupMapsRef.current;
    if (maps) {
      if (t.id) off = maps.byId.get(t.id);
      const tYtId = !off ? extractYTIdFromTrack(t) : null;
      if (!off && tYtId) off = maps.byYtId.get(tYtId);
      if (!off && t.localFileName) off = maps.byLocalFileName.get(t.localFileName);
      if (!off && t.localPath) off = maps.byLocalPath.get(t.localPath);
      if (!off) {
        const tExt = (t.externalURL || t.downloadURL || '').trim();
        if (tExt) off = maps.byExtUrl.get(tExt);
      }
      if (!off) {
        const tt = normMatchStr(cleanTrackTitle(t.title));
        const ta = normMatchStr(t.artist).replace(/\s*\btopic\b$/i, '').trim();
        if (tt && ta) {
          const direct = maps.byNormTitleArtist.get(`${tt}|${ta}`);
          if (direct) {
            const bothDur = t.duration > 20 && direct.duration > 20;
            if (!bothDur || Math.abs(t.duration - direct.duration) <= 15) {
              off = direct;
            }
          }
        }
        if (!off) {
          const indexEntries = offlineIndexRef.current;
          if (indexEntries.length > 0 && (tt || ta)) {
            const taGeneric = isGenericArtistName(ta);
            const tCombined = normMatchStr(`${cleanTrackTitle(t.title)} ${taGeneric ? '' : ta}`);
            const tAllTokens = new Set(tCombined.split(' ').filter((w) => w.length >= 2));
            for (const entry of indexEntries) {
              const xt = entry.normTitle;
              const xa = entry.normArtist;
              const xaGeneric = entry.isGenericArtist;
              const bothDur = t.duration > 20 && entry.duration > 20;
              const durWithin3s = !bothDur || Math.abs(t.duration - entry.duration) <= 3;
              const durPlausible = !bothDur || Math.abs(t.duration - entry.duration) <= 15;
              const artistMatch =
                !taGeneric &&
                !xaGeneric &&
                (xa === ta || (xa.length >= 4 && ta.length >= 4 && (xa.includes(ta) || ta.includes(xa))));
              const titleMatch =
                Boolean(tt && xt) &&
                (tt === xt || (tt.length >= 4 && xt.length >= 4 && (xt.includes(tt) || tt.includes(xt))));
              if (artistMatch && titleMatch && durPlausible) {
                off = entry.track;
                break;
              }
              if (artistMatch && bothDur && Math.abs(t.duration - entry.duration) <= 3) {
                off = entry.track;
                break;
              }
              if (tCombined.length >= 6 && entry.normCombined.length >= 6 && tCombined === entry.normCombined && durWithin3s) {
                off = entry.track;
                break;
              }
              if (!xaGeneric && xt.length >= 3 && xa.length >= 3 && durPlausible) {
                if (entry.tokens.length >= 2 && entry.tokens.every((tok) => tAllTokens.has(tok))) {
                  off = entry.track;
                  break;
                }
              }
              if (tt.length >= 4 && xt.length >= 4 && tt === xt && (taGeneric || xaGeneric) && durWithin3s) {
                off = entry.track;
                break;
              }
            }
          }
        }
      }
    } else {
      off = findMatchingOfflineTrack(t, stateRef.current.offlineTracks);
    }
    if (off) {
      const { filePath: _fp, syncedFromOtherDevice: _sfod, ...merged } = { ...t, ...off } as Track & { filePath?: string };
      let recoveredYtId = extractYTIdFromTrack(off) || extractYTIdFromTrack(t);
      if (!recoveredYtId) {
        const st = stateRef.current;
        const pools: Track[] = [
          ...(st.favorites || []),
          ...(st.recentlyPlayed || []),
          ...(st.syncedLibraryTracks || []),
          ...(st.playlists || []).flatMap((p) => (Array.isArray(p?.tracks) ? p.tracks : [])),
        ];
        const byIdMatch = pools.find(
          (p) => (p.id === merged.id || p.id === t.id) && extractYTIdFromTrack(p),
        );
        recoveredYtId = byIdMatch ? extractYTIdFromTrack(byIdMatch) : null;
        if (!recoveredYtId && merged.title) {
          const mt = normMatchStr(cleanTrackTitle(merged.title));
          const ma = normMatchStr(merged.artist || '').replace(/\s*\btopic\b$/i, '').trim();
          const mDur = Number(merged.duration || 0);
          const metaHit = pools.find((p) => {
            const pYt = extractYTIdFromTrack(p);
            if (!pYt || !p.title) return false;
            const pt = normMatchStr(cleanTrackTitle(p.title));
            if (pt !== mt) return false;
            const pDur = Number(p.duration || 0);
            if (mDur > 20 && pDur > 20 && Math.abs(mDur - pDur) > 15) return false;
            if (ma && !isGenericArtistName(ma) && p.artist && !isGenericArtistName(normMatchStr(p.artist))) {
              const pa = normMatchStr(p.artist).replace(/\s*\btopic\b$/i, '').trim();
              if (pa !== ma && !pa.includes(ma) && !ma.includes(pa)) return false;
            }
            return true;
          });
          if (metaHit) recoveredYtId = extractYTIdFromTrack(metaHit);
        }
        if (!recoveredYtId && merged.title) {
          const mt = normMatchStr(cleanTrackTitle(merged.title));
          const lMeta = customLyricsMetaRef.current || {};
          for (const key of Object.keys(lMeta)) {
            const entry = lMeta[key];
            if (!entry || entry.deleted || !entry.youtubeVideoId) continue;
            const et = normMatchStr(cleanTrackTitle(entry.title || entry.titleNorm || ''));
            if (et && et === mt) {
              recoveredYtId = entry.youtubeVideoId;
              break;
            }
          }
        }
      }
      const resolvedExtUrl =
        off.externalURL ||
        t.externalURL ||
        (recoveredYtId ? `https://www.youtube.com/watch?v=${recoveredYtId}` : undefined);
      const baseMerged: Track = {
        ...merged,
        ...(recoveredYtId ? { youtubeVideoId: recoveredYtId } : {}),
        ...(resolvedExtUrl ? { externalURL: resolvedExtUrl } : {}),
      };
      if (baseMerged.localFileName && downloadsDirRef.current) {
        return { ...baseMerged, localPath: `${downloadsDirRef.current}/${baseMerged.localFileName}`, isOffline: true };
      }
      return { ...baseMerged, isOffline: Boolean(baseMerged.localPath) };
    }
    // Not physically downloaded on this device: strip any stale local paths so playback ALWAYS resolves cleanly
    const { localPath: _lp, localFileName: _lf, filePath: _fp, ...onlineOnly } = t as Track & { filePath?: string };
    return { ...onlineOnly, isOffline: false };
  }, []);

  const openExternalDownloaderForTrack = useCallback((tr: Track, deferForModalDismiss = false) => {
    const resolved = resolveTrack(tr);
    const sourceUrl = getCopyableSourceUrl(resolved);
    if (sourceUrl) {
      try {
        Clipboard.setString(sourceUrl);
      } catch {}
      const ytId = extractYTIdFromTrack(resolved);
      pendingExternalDownloadRef.current = {
        id: resolved.id,
        youtubeVideoId: ytId || undefined,
        externalURL: sourceUrl,
        title: resolved.title,
        artist: resolved.artist,
        artworkURL: resolved.artworkURL,
        remoteArtworkURL:
          resolved.remoteArtworkURL ||
          (resolved.artworkURL && !/^file:\/\//i.test(resolved.artworkURL) ? resolved.artworkURL : undefined),
        duration: resolved.duration || 0,
        at: Date.now(),
      };
    }
    const ar = stateRef.current.language === 'ar';
    showToast(
      sourceUrl
        ? ar
          ? 'تم نسخ رابط الأغنية — الصقه في الموقع للتحميل'
          : 'Track link copied — paste it in the downloader'
        : ar
        ? 'جاري فتح صفحة التحميل...'
        : 'Opening downloader...',
    );
    const targetUrl = 'https://app.ytsave.to/en4/';
    if (deferForModalDismiss) {
      if (pendingBrowserTimerRef.current) {
        clearTimeout(pendingBrowserTimerRef.current);
        pendingBrowserTimerRef.current = null;
      }
      pendingBrowserURLRef.current = targetUrl;
      pendingBrowserTimerRef.current = setTimeout(flushPendingDeleteConfirm, 480);
      return;
    }
    setTimeout(() => {
      if (NativeBrowser?.isAvailable) {
        NativeBrowser.openBrowser(targetUrl);
      } else {
        NativeStorage.openInAppBrowser(targetUrl);
      }
    }, 180);
  }, [resolveTrack, showToast, flushPendingDeleteConfirm]);

  const isTrackDownloadedRef = useRef<(t: Track | null | undefined) => boolean>(() => false);

  const playTrack = useCallback((track: Track, list?: Track[], options?: { silent?: boolean; forceOriginal?: boolean; directOnlinePlay?: boolean; resolvedTempLocalPath?: string; resolvedStreamUrl?: string; resolvedHeaders?: Record<string, string>; seekSec?: number; trueDurationSec?: number }) => {
    const seq = ++ytResolveSeqRef.current;
    const baseResolved = resolveTrack(track);
    const recoveredYtId = baseResolved.youtubeVideoId || extractYTIdFromTrack(baseResolved) || undefined;
    const isLegacyPreview =
      baseResolved.source === 'itunes' ||
      baseResolved.source === 'deezer' ||
      /audio-ssl\.itunes\.apple\.com|dzcdn\.net|googlevideo\.com/i.test(baseResolved.streamURL || '');
    const cleanBaseStream = isLegacyPreview ? undefined : baseResolved.streamURL;
    const fresh: Track = options?.forceOriginal
      ? {
          ...baseResolved,
          source: 'youtube',
          youtubeVideoId:
            recoveredYtId ||
            (baseResolved.externalURL && baseResolved.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
            track.youtubeVideoId,
          localPath: undefined,
          localFileName: undefined,
          streamURL: undefined,
          isOffline: false,
        }
      : {
          ...baseResolved,
          streamURL: options?.resolvedStreamUrl || cleanBaseStream,
          ...(recoveredYtId ? { youtubeVideoId: recoveredYtId } : {}),
          ...(options?.resolvedTempLocalPath ? { localPath: options.resolvedTempLocalPath, isOffline: false } : {}),
        };
    const silent = Boolean(options?.silent);
    const isLocallyAvailable = Boolean(fresh.localPath) || isTrackDownloadedRef.current(fresh);
    if (!isLocallyAvailable && fresh.syncedFromOtherDevice && !silent && !options?.directOnlinePlay && !options?.forceOriginal) {
      setSyncedPromptError(null);
      setSyncedPromptDownloading(false);
      setSyncedPromptProgress(0);
      setSyncedPromptTrack(fresh);
      return;
    }
    if (
      !options?.forceOriginal &&
      fresh.source === 'local' &&
      (fresh.genre === 'Video' || /\.(mp4|mov|m4v)(\?|$)/i.test(fresh.localPath || fresh.localFileName || '')) &&
      fresh.localPath
    ) {
      const cleanVid: Track = {
        ...fresh,
        artworkURL: fresh.artworkURL && /^file:\/\//i.test(fresh.artworkURL) ? fresh.artworkURL : undefined,
      };
      openLocalVideoTrack(cleanVid);
      InteractionManager.runAfterInteractions(() => {
        persist((prev) => ({
          ...prev,
          recentlyPlayed: prependRecentlyPlayedFast(prev.recentlyPlayed, cleanVid),
        }));
      });
      return;
    }

    if (!fresh.localPath && fresh.youtubeVideoId && !options?.resolvedStreamUrl && (fresh.source === 'youtube' || (!fresh.streamURL && !fresh.downloadURL))) {
      const vid = fresh.youtubeVideoId;
      ytPlaybackPosRef.current = { videoId: vid, timeSec: 0, isPlaying: true };

      if (list && list.length > 0) {
        const i = list.findIndex((x) => x.id === fresh.id || x.id === track.id);
        const resolvedIdx = i >= 0 ? i : 0;
        const immediateQueue = i >= 0 ? [...list.slice(0, i), fresh, ...list.slice(i + 1)] : [fresh, ...list];
        queueRef.current = immediateQueue;
        idxRef.current = resolvedIdx;
        setQueue(immediateQueue);
        setCurrentIndex(resolvedIdx);
      } else if (!queueRef.current.some((x) => x.id === fresh.id)) {
        queueRef.current = [fresh];
        idxRef.current = 0;
        setQueue([fresh]);
        setCurrentIndex(0);
      }

      NativeAudio.pause();
      toggleGuardUntilRef.current = Date.now() + 550;
      durationRef.current = 0;
      currentTrackRef.current = null;
      isPlayingRef.current = false;
      setAudioDebug('');
      setShowNowPlaying(false);
      setCurrentTrack(null);
      emitPlaybackTime(0);
      setDuration(0);
      setIsBuffering(false);
      setIsPlaying(false);
      setHapticsState('idle');
      hapticsStateRef.current = 'idle';

      setActiveYTTrack(fresh);
      if (!silent) setYtExpanded(true);

      InteractionManager.runAfterInteractions(() => {
        if (list && list.length > 0 && ytResolveSeqRef.current === seq) {
          const mapped = list.map(resolveTrack);
          const mi = mapped.findIndex((x) => x.id === fresh.id);
          const mIdx = mi >= 0 ? mi : 0;
          queueRef.current = mapped;
          idxRef.current = mIdx;
          setQueue(mapped);
          setCurrentIndex(mIdx);
        }
        schedulePlayCount(fresh);
        persist((prev) => ({
          ...prev,
          recentlyPlayed: prependRecentlyPlayedFast(prev.recentlyPlayed, fresh),
        }));
      });
      return;
    }

    setActiveYTTrack(null);
    setYtExpanded(false);
    const playURL = fresh.localPath || fresh.streamURL || fresh.downloadURL;
    if (!playURL) {
      if (fresh.youtubeVideoId) {
        NativeAudio.pause();
        setIsPlaying(false);
        setActiveYTTrack(fresh);
        if (!silent) setYtExpanded(true);
        InteractionManager.runAfterInteractions(() => {
          schedulePlayCount(fresh);
          persist((prev) => ({
            ...prev,
            recentlyPlayed: prependRecentlyPlayedFast(prev.recentlyPlayed, fresh),
          }));
        });
        return;
      }
      if (fresh.title) {
        const q = `${cleanTrackTitle(fresh.title)} ${fresh.artist || ''}`.trim();
        searchYouTubeMusicAPI(q, 3)
          .then((hits) => {
            const yt = hits?.tracks?.find((h) => h.youtubeVideoId);
            if (!yt) return;
            const playable: Track = {
              ...yt,
              source: 'youtube',
              id: fresh.id || yt.id,
              title: fresh.title || yt.title,
              artist: fresh.artist || yt.artist,
              artworkURL: fresh.artworkURL || yt.artworkURL,
            };
            if (ytResolveSeqRef.current !== seq) return;
            if (!options?.forceOriginal && playable.youtubeVideoId) {
              playTrackRef.current?.(playable, list, options);
              return;
            }
            NativeAudio.pause();
            setIsPlaying(false);
            setActiveYTTrack(playable);
            if (!silent) setYtExpanded(true);
            schedulePlayCount(playable);
            persist((prev) => ({
              ...prev,
              recentlyPlayed: prependRecentlyPlayedFast(prev.recentlyPlayed, playable),
            }));
          })
          .catch(() => {});
      }
      return;
    }

    const extCheck = /\.(webm|opus|ogg|mkv)(?:$|[?#])/i.exec(fresh.localFileName || playURL);
    if (extCheck) {
      const ar = stateRef.current.language === 'ar';
      Alert.alert(
        'iD Music',
        ar
          ? `صيغة ${extCheck[1].toUpperCase()} غير مدعومة في مشغّل iOS (AVPlayer). يرجى تنزيل الأغنية بصيغة M4A أو MP3 لتعمل مع الكلمات والاهتزاز.`
          : `iOS AVPlayer cannot play ${extCheck[1].toUpperCase()} files. Please download as M4A or MP3 for playback, lyrics, and haptics.`,
        [
          { text: ar ? 'إغلاق' : 'Close', style: 'cancel' },
          {
            text: ar ? 'حذف الملف' : 'Delete File',
            style: 'destructive',
            onPress: async () => {
              if (fresh.localFileName) await NativeStorage.deleteFile(fresh.localFileName);
              persist((prev) => ({
                ...prev,
                offlineTracks: prev.offlineTracks.filter((x) => x.id !== fresh.id),
              }));
              setStorageBytes(await NativeStorage.getStorageUsage());
            },
          },
        ],
      );
      return;
    }

    let deferredQueue: Track[] | null = null;
    let deferredIdx = 0;
    if (list && list.length > 0) {
      const i = list.findIndex((x) => x.id === fresh.id || x.id === track.id);
      const resolvedIdx = i >= 0 ? i : 0;
      const immediateQueue = i >= 0 ? [...list.slice(0, i), fresh, ...list.slice(i + 1)] : [fresh, ...list];
      queueRef.current = immediateQueue;
      idxRef.current = resolvedIdx;
      deferredQueue = immediateQueue;
      deferredIdx = resolvedIdx;
    } else if (!queueRef.current.some((x) => x.id === fresh.id)) {
      queueRef.current = [fresh];
      idxRef.current = 0;
      deferredQueue = [fresh];
      deferredIdx = 0;
    }

    trackStartedAtRef.current = Date.now();
    toggleGuardUntilRef.current = Date.now() + 550;
    lastTimeValRef.current = 0;
    lastTimeEmitRef.current = Date.now();
    seekGuardUntilRef.current = 0;
    trueDurRef.current = options?.resolvedStreamUrl ? Number(options.trueDurationSec || fresh.duration || 0) : 0;
    endAdvancedRef.current = '';
    durationRef.current = trueDurRef.current > 0 ? trueDurRef.current : (fresh.duration || 0);
    currentTrackRef.current = fresh;
    isPlayingRef.current = true;
    setAudioDebug('');
    setCurrentTrack(fresh);
    emitPlaybackTime(0);
    setDuration(durationRef.current);
    setIsPlaying(true);
    if (!silent) {
      dismissAllInputs();
      setShowNowPlaying(true);
    }

    pendingResumeRef.current = null;
    const initialSeek = typeof options?.seekSec === 'number' && options.seekSec > 0.5 ? options.seekSec : 0;
    if (initialSeek > 0) {
      const now = Date.now();
      lastSeekAtRef.current = now;
      lastSeekTargetRef.current = initialSeek;
      seekGuardUntilRef.current = now + 900;
      emitPlaybackTime(initialSeek);
    }
    NativeAudio.play(playURL, {
      id: fresh.id,
      title: cleanTrackTitle(fresh.title),
      artist: fresh.artist,
      album: fresh.album,
      duration: fresh.duration,
      artworkURL: fresh.artworkURL || '',
      bpm: fresh.bpm || 0,
      ...(options?.resolvedHeaders ? { headers: options.resolvedHeaders } : {}),
    });
    if (initialSeek > 0) {
      NativeAudio.seek(initialSeek);
    }
    savePlaybackResumeSnapshot(initialSeek);

    InteractionManager.runAfterInteractions(() => {
      if (ytResolveSeqRef.current === seq) {
        if (list && list.length > 0) {
          const mapped = list.map(resolveTrack);
          const mi = mapped.findIndex((x) => x.id === fresh.id);
          const mIdx = mi >= 0 ? mi : 0;
          queueRef.current = mapped;
          idxRef.current = mIdx;
          setQueue(mapped);
          setCurrentIndex(mIdx);
        } else if (deferredQueue) {
          setQueue(deferredQueue);
          setCurrentIndex(deferredIdx);
        }
      }
      schedulePlayCount(fresh);
      persist((prev) => ({
        ...prev,
        recentlyPlayed: prependRecentlyPlayedFast(prev.recentlyPlayed, fresh),
      }));
      if (
        fresh.source === 'local' &&
        (!fresh.artworkURL || isPlaceholderArtist(fresh.artist) || hasMessyDownloadedTitle(fresh.title))
      ) {
        enrichLocalBatchRef.current?.([fresh]);
      }
    });
  }, [persist, resolveTrack, savePlaybackResumeSnapshot, schedulePlayCount]);

  const togglePlay = useCallback(() => {
    triggerTapHaptic();
    if (activeYTTrackRef.current) {
      if (seekResumeTimerRef.current) {
        clearTimeout(seekResumeTimerRef.current);
        seekResumeTimerRef.current = null;
      }
      const nextYT = !ytPlaybackPosRef.current.isPlaying;
      ytPlaybackPosRef.current = { ...ytPlaybackPosRef.current, isPlaying: nextYT };
      if (nextYT) {
        NativeYouTubeControl?.play?.();
      } else {
        NativeYouTubeControl?.pause?.();
      }
      return;
    }
    if (seekResumeTimerRef.current) {
      clearTimeout(seekResumeTimerRef.current);
      seekResumeTimerRef.current = null;
    }
    const next = !isPlayingRef.current;
    toggleGuardUntilRef.current = Date.now() + 500;
    isPlayingRef.current = next;
    setIsPlaying(next);
    if (next) {
      setAudioDebug('');
      const pend = pendingResumeRef.current;
      if (pend) {
        pendingResumeRef.current = null;
        const now = Date.now();
        lastSeekAtRef.current = now;
        lastSeekTargetRef.current = pend.positionSec;
        seekGuardUntilRef.current = now + 900;
        NativeAudio.play(pend.playURL, {
          id: pend.track.id,
          title: cleanTrackTitle(pend.track.title),
          artist: pend.track.artist,
          album: pend.track.album,
          duration: pend.track.duration,
          artworkURL: pend.track.artworkURL || '',
          bpm: pend.track.bpm || 0,
        });
        if (pend.positionSec > 1) {
          NativeAudio.seek(pend.positionSec);
          setTimeout(() => {
            if (currentTrackRef.current?.id === pend.track.id) {
              NativeAudio.seek(pend.positionSec);
            }
          }, 280);
        }
      } else {
        NativeAudio.resume();
      }
    } else {
      if (playCountTimerRef.current) {
        clearTimeout(playCountTimerRef.current);
        playCountTimerRef.current = null;
      }
      savePlaybackResumeSnapshot();
      NativeAudio.pause();
    }
  }, [savePlaybackResumeSnapshot]);

  const shuffleRef = useRef(isShuffle);
  shuffleRef.current = isShuffle;
  const shuffledPlayedRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    shuffledPlayedRef.current.clear();
  }, [isShuffle, queue]);

  useEffect(() => {
    return () => {
      if (kvWriteTimerRef.current) clearTimeout(kvWriteTimerRef.current);
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (playCountTimerRef.current) clearTimeout(playCountTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (geminiSaveTimerRef.current) clearTimeout(geminiSaveTimerRef.current);
      if (seekResumeTimerRef.current) clearTimeout(seekResumeTimerRef.current);
    };
  }, []);

  const playNext = useCallback(() => {
    triggerTapHaptic();
    const q = queueRef.current;
    if (!q.length) return;
    if (shuffleRef.current && q.length > 1) {
      shuffledPlayedRef.current.add(idxRef.current);
      let candidates: number[] = [];
      for (let i = 0; i < q.length; i++) {
        if (i !== idxRef.current && !shuffledPlayedRef.current.has(i)) {
          candidates.push(i);
        }
      }
      if (candidates.length === 0) {
        shuffledPlayedRef.current.clear();
        shuffledPlayedRef.current.add(idxRef.current);
        for (let i = 0; i < q.length; i++) {
          if (i !== idxRef.current) candidates.push(i);
        }
      }
      const ni = candidates[Math.floor(Math.random() * candidates.length)] ?? 0;
      shuffledPlayedRef.current.add(ni);
      setCurrentIndex(ni);
      playTrack(q[ni], undefined, { silent: true });
      return;
    }
    if (idxRef.current + 1 < q.length) {
      const ni = idxRef.current + 1;
      setCurrentIndex(ni);
      playTrack(q[ni], undefined, { silent: true });
    } else if (repeatRef.current === 'all') {
      setCurrentIndex(0);
      playTrack(q[0], undefined, { silent: true });
    } else {
      if (playCountTimerRef.current) {
        clearTimeout(playCountTimerRef.current);
        playCountTimerRef.current = null;
      }
      NativeAudio.pause();
      setIsPlaying(false);
    }
  }, [playTrack]);

  const playPrev = useCallback(() => {
    triggerTapHaptic();
    const restart = () => {
      lastSeekAtRef.current = Date.now();
      lastSeekTargetRef.current = 0;
      seekGuardUntilRef.current = Date.now() + 700;
      lastTimeValRef.current = 0;
      lastTimeEmitRef.current = Date.now();
      emitPlaybackTime(0);
      NativeAudio.seek(0);
    };
    if (getPlaybackTime() > 3) {
      restart();
      return;
    }
    const q = queueRef.current;
    if (!q.length) return;
    if (idxRef.current - 1 >= 0) {
      const pi = idxRef.current - 1;
      setCurrentIndex(pi);
      playTrack(q[pi], undefined, { silent: true });
    } else if (repeatRef.current === 'all') {
      const last = q.length - 1;
      setCurrentIndex(last);
      playTrack(q[last], undefined, { silent: true });
    } else {
      restart();
    }
  }, [playTrack]);

  useEffect(() => {
    playTrackRef.current = playTrack;
    playNextRef.current = playNext;
    playPrevRef.current = playPrev;
    persistRef.current = persist;
  }, [playTrack, playNext, playPrev, persist]);

  const trendingTracksRef = useRef<Track[]>(trendingTracks);
  trendingTracksRef.current = trendingTracks;

  // Initial batched local-first hydrate + deferred background refresh (zero blocking network calls on boot)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let fastRaw: string | undefined;
      try {
        fastRaw = FastKV.getString(STORE_KEY);
      } catch {}
      const [storageRaw, snapRaw, startupRaw, dlDir, ses] = await Promise.all([
        fastRaw ? Promise.resolve(fastRaw) : NativeStorage.getItem(STORE_KEY),
        NativeStorage.getItem(BOOT_SNAPSHOT_KEY),
        NativeStorage.getItem(STARTUP_SNAPSHOT_KEY),
        NativeStorage.getDownloadsPath(),
        loadCloudSession(),
      ]);
      const raw = fastRaw || storageRaw;
      if (cancelled) return;
      setStatsAccountScope(ses?.uid || null);
      const [pins, cachedSD, initHidden] = await Promise.all([
        loadPinnedTracks(ses?.uid),
        loadCachedSpeedDial(ses?.uid),
        loadHiddenHomeIds(ses?.uid),
      ]);
      if (cancelled) return;
      setHiddenHomeIds(initHidden);

      const cleanDlDir = (dlDir || '').replace(/\/+$/, '');
      downloadsDirRef.current = cleanDlDir;

      let snap: any = null;
      if (snapRaw) {
        try {
          snap = JSON.parse(snapRaw);
        } catch {}
      }
      let startupSnap: any = null;
      if (startupRaw) {
        try {
          startupSnap = JSON.parse(startupRaw);
        } catch {}
      }
      initArtworkCacheSync(cleanDlDir, snap?.artCache);

      let hydratedFromStore = false;
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          const mergedInit: PersistedState = { ...DEFAULT_STATE, ...parsed };
          const stripVideoRemoteArt = (t: Track): Track => {
            if (isVideoOrExtractedTrack(t) && t.artworkURL && /^https?:\/\//i.test(t.artworkURL)) {
              const { artworkURL: _badArt, ...clean } = t;
              return clean;
            }
            return t;
          };
          const healSandboxPaths = (t: Track): Track => {
            if (!t) return t;
            const healedArt = resolveLocalSandboxUri(t.artworkURL);
            const healedLocal =
              t.localFileName && cleanDlDir
                ? `${cleanDlDir}/${t.localFileName}`
                : resolveLocalSandboxUri(t.localPath);
            const healedVideo = resolveLocalSandboxUri(t.sourceVideoPath);
            if (healedArt === t.artworkURL && healedLocal === t.localPath && healedVideo === t.sourceVideoPath) {
              return t;
            }
            return {
              ...t,
              ...(healedArt !== undefined ? { artworkURL: healedArt } : {}),
              ...(healedLocal !== undefined ? { localPath: healedLocal } : {}),
              ...(healedVideo !== undefined ? { sourceVideoPath: healedVideo } : {}),
            };
          };
          if (cleanDlDir) {
            const rehydrateOffline = (t: Track): Track =>
              healSandboxPaths(
                stripVideoRemoteArt(
                  t?.localFileName ? { ...t, localPath: `${cleanDlDir}/${t.localFileName}`, isOffline: true } : t,
                ),
              );
            if (Array.isArray(mergedInit.offlineTracks)) {
              mergedInit.offlineTracks = mergedInit.offlineTracks.map(rehydrateOffline);
            }
          } else if (Array.isArray(mergedInit.offlineTracks)) {
            mergedInit.offlineTracks = mergedInit.offlineTracks.map((t) => healSandboxPaths(stripVideoRemoteArt(t)));
          }
          const localMap = new Map<string, Track>();
          for (const lt of mergedInit.offlineTracks || []) {
            if (lt?.id && (lt.localPath || lt.localFileName)) localMap.set(lt.id, lt);
          }
          const sanitizeHydrated = (t: Track): Track => {
            const localCopy = t?.id ? localMap.get(t.id) : undefined;
            if (localCopy) {
              const { filePath: _fp, ...rest } = t as Track & { filePath?: string };
              return healSandboxPaths(
                stripVideoRemoteArt({
                  ...rest,
                  localPath: localCopy.localPath,
                  localFileName: localCopy.localFileName,
                  sourceVideoPath: rest.sourceVideoPath || localCopy.sourceVideoPath,
                  isOffline: true,
                }),
              );
            }
            const { localPath: _lp, localFileName: _lf, filePath: _fp, ...rest } = t as Track & { filePath?: string };
            return healSandboxPaths(stripVideoRemoteArt({ ...rest, isOffline: false }));
          };
          const keepHydrated = (t: Track): boolean =>
            !isLocalOnlyTrack(t) || Boolean(t?.id && localMap.has(t.id));
          if (Array.isArray(mergedInit.recentlyPlayed)) {
            mergedInit.recentlyPlayed = dedupeTracksByIdentity(
              mergedInit.recentlyPlayed.filter(keepHydrated).map(sanitizeHydrated),
              true,
            ).slice(0, 60);
          }
          if (Array.isArray(mergedInit.favorites)) {
            mergedInit.favorites = mergedInit.favorites.filter(keepHydrated).map(sanitizeHydrated);
          }
          if (Array.isArray(mergedInit.playlists)) {
            mergedInit.playlists = mergedInit.playlists.map((pl) =>
              pl && Array.isArray(pl.tracks)
                ? { ...pl, tracks: pl.tracks.filter(keepHydrated).map(sanitizeHydrated) }
                : pl,
            );
          }
          const nextRepeat = normalizeRepeatMode(mergedInit.repeatMode);
          if (!repeatChangedManuallyRef.current) {
            mergedInit.repeatMode = nextRepeat;
            repeatRef.current = nextRepeat;
            setRepeatMode(nextRepeat);
          } else {
            mergedInit.repeatMode = repeatRef.current;
          }
          stateRef.current = mergedInit;
          setState(mergedInit);
          hydratedFromStore = true;
        } catch {}
      }
      if (!hydratedFromStore && startupSnap && typeof startupSnap === 'object') {
        try {
          const healSnapTrack = (t: Track): Track => {
            const healedArt = resolveLocalSandboxUri(t?.artworkURL);
            const healedLocal =
              t?.localFileName && cleanDlDir
                ? `${cleanDlDir}/${t.localFileName}`
                : resolveLocalSandboxUri(t?.localPath);
            const healedVideo = resolveLocalSandboxUri(t?.sourceVideoPath);
            return {
              ...t,
              ...(healedArt !== undefined ? { artworkURL: healedArt } : {}),
              ...(healedLocal !== undefined ? { localPath: healedLocal } : {}),
              ...(healedVideo !== undefined ? { sourceVideoPath: healedVideo } : {}),
            };
          };
          const snapState: PersistedState = {
            ...DEFAULT_STATE,
            offlineTracks: Array.isArray(startupSnap.offlineTracks)
              ? startupSnap.offlineTracks.map(healSnapTrack)
              : [],
            recentlyPlayed: Array.isArray(startupSnap.recentlyPlayed)
              ? dedupeTracksByIdentity(startupSnap.recentlyPlayed.map(healSnapTrack), true).slice(0, 60)
              : [],
            favorites: Array.isArray(startupSnap.favorites)
              ? startupSnap.favorites.map(healSnapTrack)
              : [],
          };
          stateRef.current = snapState;
          setState(snapState);
        } catch {}
      }

      const initPins = pins.length > 0 ? pins : Array.isArray(snap?.pins) ? snap.pins : [];
      if (initPins.length > 0) {
        setPinnedTracks(initPins);
        pinnedTracksRef.current = initPins;
      }
      const initSD =
        cachedSD.length > 0
          ? cachedSD
          : Array.isArray(startupSnap?.speedDial) && startupSnap.speedDial.length > 0
          ? startupSnap.speedDial
          : Array.isArray(snap?.speedDial)
          ? snap.speedDial
          : [];
      if (initSD.length > 0) setSpeedDialTracks((prev) => (prev.length > 0 && sameIdList(prev, initSD) ? prev : initSD));
      preloadTopArtworks([...initSD.slice(0, 9), ...(stateRef.current.recentlyPlayed || []).slice(0, 6)], 15);

      if (Array.isArray(snap?.trendingTracks) && snap.trendingTracks.length > 0) {
        setTrendingTracks(snap.trendingTracks);
      }
      if (Array.isArray(snap?.trendingPlaylists) && snap.trendingPlaylists.length > 0) {
        setTrendingPlaylists(snap.trendingPlaylists);
      }
      if (Array.isArray(snap?.focusTracks) && snap.focusTracks.length > 0) {
        setFocusTracks(snap.focusTracks);
      }
      if (ses) setCloudSession(ses);
      if (!currentTrackRef.current) {
        try {
          const resumeRaw = FastKV.getString(PLAYBACK_RESUME_KEY);
          if (resumeRaw) {
            const parsedResume = JSON.parse(resumeRaw);
            const rTrack = parsedResume?.track as Track | undefined;
            if (rTrack && rTrack.id) {
              const healedArt = resolveLocalSandboxUri(rTrack.artworkURL);
              const healedLocal =
                rTrack.localFileName && cleanDlDir
                  ? `${cleanDlDir}/${rTrack.localFileName}`
                  : resolveLocalSandboxUri(rTrack.localPath);
              const healedTrack: Track = {
                ...rTrack,
                ...(healedArt !== undefined ? { artworkURL: healedArt } : {}),
                ...(healedLocal !== undefined ? { localPath: healedLocal } : {}),
              };
              const playURL = healedTrack.localPath || healedTrack.streamURL || healedTrack.downloadURL;
              if (playURL && !isVideoOrExtractedTrack(healedTrack)) {
                const savedPos = Math.max(0, Number(parsedResume.positionSec || 0));
                const savedDur = Math.max(0, Number(parsedResume.durationSec || healedTrack.duration || 0));
                currentTrackRef.current = healedTrack;
                durationRef.current = savedDur;
                lastTimeValRef.current = savedPos;
                emitPlaybackTime(savedPos);
                setCurrentTrack(healedTrack);
                setDuration(savedDur);
                setIsPlaying(false);
                pendingResumeRef.current = {
                  track: healedTrack,
                  playURL,
                  positionSec: savedPos,
                };
                if (queueRef.current.length === 0) {
                  queueRef.current = [healedTrack];
                  idxRef.current = 0;
                  setQueue([healedTrack]);
                  setCurrentIndex(0);
                }
              }
            }
          }
        } catch {}
      }
      setHydrated(true);
      setBootSplashReady(true);

      // Fire OTA health confirmation immediately on mount so healthy bundles never roll back
      runNativeDiagnosticsAndConfirmHealth().catch(() => {});

      // Move all network calls & non-critical scans strictly after cached UI renders
      InteractionManager.runAfterInteractions(() => {
        if (cancelled) return;
        (async () => {
          await hydrateArtworkCacheFromStorage(cleanDlDir);
          enableArtworkCachingAfterBoot();

          const [sup, bytes, yk, jc, info] = await Promise.all([
            NativeAudio.supportsHaptics(),
            NativeStorage.getStorageUsage(),
            loadYouTubeAPIKey(),
            loadJamendoClientId(),
            NativeOTA.getInfo(),
          ]);
          if (cancelled) return;
          setSupportsHaptics(sup);
          setStorageBytes(bytes);
          if (yk) setYtApiKey(yk);
          if (jc) setJamendoClientId(jc);
          setOtaInfo(info);

          setTimeout(() => {
            if (cancelled) return;
            // Silent background OTA check (uses native v3 channel manifest with cache-busting)
            NativeOTA.checkForUpdate('')
              .then((upd) => {
                if (!cancelled && upd?.available) setOtaUpdate(upd);
              })
              .catch(() => {});
            fetchLiveOTAManifestMeta(info?.manifestURL)
              .then((meta) => {
                if (!cancelled && meta) setLiveManifestMeta(meta);
              })
              .catch(() => {});

            // Silent background Cloud sync
            if (ses) {
              (async () => {
                try {
                  const fresh = (await refreshSession(ses)) || ses;
                  if (!cancelled && fresh !== ses) setCloudSession(fresh);
                  await reconcileCloudRef.current?.(fresh, true);
                } catch {}
              })();
            }
          }, 1500);
        })();
      });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-pull & merge across devices when app comes to foreground (throttled to once per 30s)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        savePlaybackResumeSnapshot();
        return;
      }
      const ses = cloudSessionRef.current;
      if (!ses) return;
      if (Date.now() - lastCloudPullRef.current < 30000) return;
      reconcileAndSyncCloud(ses, true).then((res) => {
        const ar = stateRef.current.language === 'ar';
        if (res?.authExpired) {
          setCloudMsg(
            ar
              ? 'انتهت صلاحية جلسة Google — يرجى تسجيل الخروج ثم الدخول مجدداً.'
              : 'Google session expired — please sign out and sign in again.',
          );
        } else if (res?.error) {
          setCloudMsg(ar ? `فشل المزامنة: ${res.error}` : `Sync error: ${res.error}`);
        } else if (res && !res.error) {
          setCloudMsg(null);
        }
      });
    });
    return () => sub.remove();
  }, [reconcileAndSyncCloud]);

  // One-time Cloud Sync v2 initial push so existing device data (lyrics/offsets/pins/recent) uploads immediately
  useEffect(() => {
    if (!hydrated || !cloudSession?.uid) return;
    const markerKey = `${V2_FIRST_PUSH_KEY}_${cloudSession.uid}`;
    if (FastKV.getString(markerKey)) return;
    const timer = setTimeout(async () => {
      const ses = cloudSessionRef.current;
      if (!ses) return;
      const res = await reconcileAndSyncCloud(ses, true);
      const ar = stateRef.current.language === 'ar';
      if (res?.authExpired) {
        setCloudMsg(
          ar
            ? 'انتهت صلاحية جلسة Google — يرجى تسجيل الخروج ثم الدخول مجدداً.'
            : 'Google session expired — please sign out and sign in again.',
        );
      } else if (res?.error) {
        setCloudMsg(ar ? `فشل المزامنة: ${res.error}` : `Sync error: ${res.error}`);
      } else if (res && !res.error) {
        setCloudMsg(null);
        try { FastKV.set(markerKey, String(Date.now())); } catch {}
      }
    }, 1800);
    return () => clearTimeout(timer);
  }, [hydrated, cloudSession?.uid, reconcileAndSyncCloud]);

  // Consume "Open With -> ID Music Beta" incoming audio/video files & idmusic:// deep links
  const incomingBusyRef = useRef(false);
  const incomingQueueRef = useRef<any[]>([]);
  const enrichAutoQueueRef = useRef<Track[]>([]);
  const enrichAutoBusyRef = useRef(false);

  const normalizeComparePath = (raw: string): string => {
    let p = String(raw || '').trim().replace(/^file:\/\//i, '');
    try { p = decodeURIComponent(p); } catch {}
    return p.replace(/^\/private(?=\/)/, '').replace(/\/+$/, '').toLowerCase();
  };

  const applyAuditPatch = useCallback(
    (trackId: string, metaPatch: { title?: string; artist?: string; artworkURL?: string; duration?: number }) => {
      const patch = (t: Track): Track => (t.id === trackId ? { ...t, ...metaPatch } : t);
      persist((prev) => ({
        ...prev,
        offlineTracks: prev.offlineTracks.map(patch),
        favorites: prev.favorites.map(patch),
        recentlyPlayed: prev.recentlyPlayed.map(patch),
      }));
      setCurrentTrack((prev) => (prev ? patch(prev) : prev));
      setQueue((prev) => prev.map(patch));
    },
    [persist],
  );

  const runAutoEnrichQueue = useCallback(async (isSilent = false, force = false) => {
    if (enrichAutoBusyRef.current) return;
    enrichAutoBusyRef.current = true;
    try {
      const batch = enrichAutoQueueRef.current.splice(0, enrichAutoQueueRef.current.length);
      if (batch.length === 0) return;
      const ar = stateRef.current.language === 'ar';
      if (!isSilent && batch.length > 0) {
        showToast(ar ? `جاري التعرّف على ${batch.length} مقاطع...` : `Identifying ${batch.length} track(s)...`);
      }
      const updated = await runLibraryAuditPool({
        tracks: batch,
        concurrency: 3,
        force,
        onMetaConfirmed: applyAuditPatch,
        onLowConfidence: (track, identified) => {
          if (isSilent) return;
          Alert.alert(
            ar ? 'مطابقة بثقة منخفضة' : 'Low Confidence Match',
            ar
              ? `هل هذه الأغنية "${identified.title}"${identified.artist ? ` - ${identified.artist}` : ''}؟ اضغط حفظ فقط إذا كانت صحيحة.`
              : `Low confidence match: "${identified.title}"${identified.artist ? ` by ${identified.artist}` : ''} — Save?`,
            [
              { text: ar ? 'تجاهل' : 'Skip', style: 'cancel' },
              {
                text: ar ? 'حفظ' : 'Save',
                onPress: () => {
                  applyAuditPatch(track.id, {
                    title: identified.title,
                    artist: identified.artist || track.artist,
                    artworkURL: identified.coverUrl || track.artworkURL,
                  });
                },
              },
            ],
          );
        },
      });
      if (!isSilent && updated > 0) {
        showToast(ar ? `تم تحديث ${updated}/${batch.length} مقاطع ✓` : `Updated ${updated}/${batch.length} track(s) ✓`);
      }
    } finally {
      enrichAutoBusyRef.current = false;
    }
  }, [applyAuditPatch, showToast]);

  const enqueueAutoEnrich = useCallback((tracks: Track[]) => {
    if (!Array.isArray(tracks) || tracks.length === 0) return;
    const seen = new Set(enrichAutoQueueRef.current.map((t) => t.id));
    for (const t of tracks) {
      if (t?.id && !seen.has(t.id)) {
        seen.add(t.id);
        enrichAutoQueueRef.current.push(t);
      }
    }
    setTimeout(() => { runAutoEnrichQueue(false, true).catch(() => {}); }, 250);
  }, [runAutoEnrichQueue]);

  const auditOfflineLibrarySilently = useCallback(async (forceCooldownReset = false) => {
    if (enrichAutoBusyRef.current) return;
    const tracks = stateRef.current.offlineTracks || [];
    if (tracks.length === 0) return;
    if (forceCooldownReset) {
      await resetAuditCooldowns().catch(() => {});
    }
    const seen = new Set(enrichAutoQueueRef.current.map((t) => t.id));
    for (const t of tracks) {
      if (t?.id && !seen.has(t.id)) {
        seen.add(t.id);
        enrichAutoQueueRef.current.push(t);
      }
    }
    runAutoEnrichQueue(true, false).catch(() => {});
  }, [runAutoEnrichQueue]);

  useEffect(() => {
    const bootTimer = setTimeout(() => {
      auditOfflineLibrarySilently(false).catch(() => {});
    }, 2500);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        auditOfflineLibrarySilently(false).catch(() => {});
      }
    });
    return () => {
      clearTimeout(bootTimer);
      sub.remove();
    };
  }, [auditOfflineLibrarySilently]);

  const consumeIncomingItems = useCallback(
    async (explicitItems?: any[], fromLinkingFallback = false) => {
      if (Array.isArray(explicitItems) && explicitItems.length > 0) {
        incomingQueueRef.current.push(...explicitItems);
      }
      if (incomingBusyRef.current) return;
      incomingBusyRef.current = true;
      try {
        // Always drain native queue first so security-scoped copies from IDIncomingMediaModule are preferred
        if (NativeIncomingMedia?.getPendingImports) {
          try {
            const pending: any[] = (await NativeIncomingMedia.getPendingImports()) || [];
            if (Array.isArray(pending) && pending.length > 0) {
              incomingQueueRef.current.unshift(...pending);
            }
          } catch {}
        }

        const batch = incomingQueueRef.current.splice(0, incomingQueueRef.current.length);
        if (batch.length === 0) return;

        let dlDir = (downloadsDirRef.current || '').replace(/\/+$/, '');
        if (!dlDir) {
          try {
            dlDir = ((await NativeStorage.getDownloadsPath()) || '').replace(/\/+$/, '');
            if (dlDir) downloadsDirRef.current = dlDir;
          } catch {}
        }
        const dlDirCmp = normalizeComparePath(dlDir);

        const existingByName = new Map<string, Track>();
        const existingByPath = new Map<string, Track>();
        for (const t of stateRef.current.offlineTracks || []) {
          if (t.localFileName) existingByName.set(String(t.localFileName).toLowerCase(), t);
          if (t.localPath) existingByPath.set(normalizeComparePath(t.localPath), t);
        }

        const decodeCleanPath = (raw: string): string => {
          let p = String(raw || '').trim().replace(/^file:\/\//i, '');
          try { p = decodeURIComponent(p); } catch {}
          return p;
        };

        const seenBatchKeys = new Set<string>();
        const added: Track[] = [];
        let lastErrReason = '';
        let firstExistingToPlay: Track | null = null;

        for (const item of batch) {
          if (!item || (!item.path && !item.uri && !item.fileName)) continue;
          let targetPath = decodeCleanPath(item.path || item.uri || '');
          let targetFileName = String(item.fileName || targetPath.split('/').pop() || 'imported.m4a');
          try { targetFileName = decodeURIComponent(targetFileName); } catch {}
          const dedupeKey = `${targetFileName.toLowerCase()}|${normalizeComparePath(targetPath)}`;
          if (seenBatchKeys.has(dedupeKey)) continue;
          seenBatchKeys.add(dedupeKey);

          const extMatch = targetFileName.match(/\.([a-z0-9]{2,5})$/i) || targetPath.match(/\.([a-z0-9]{2,5})$/i);
          const ext = (extMatch?.[1] || 'm4a').toLowerCase();
          const isVideo = Boolean(item.isVideo) || ['mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', '3gp'].includes(ext);

          // 1) Check if file already exists in Downloads from IDIncomingMediaModule (avoid self-delete!)
          const targetCmp = normalizeComparePath(targetPath);
          const isAlreadyInDownloads = Boolean(dlDirCmp && targetCmp.startsWith(dlDirCmp));

          let statOk = true;
          if (targetPath && NativeFileSystem?.statFile) {
            try {
              const st = await NativeFileSystem.statFile(targetPath);
              if (!st?.exists || Number(st?.size || 0) <= 0) {
                statOk = false;
                if (!fromLinkingFallback) lastErrReason = `missing/empty (${targetFileName})`;
              }
            } catch (e: any) {
              if (!fromLinkingFallback) lastErrReason = String(e?.message || 'stat failed');
            }
          }
          if (!statOk) continue;

          let duration = Number(item.duration || 0);
          let metaTitle = String(item.title || '');
          let metaArtist = String(item.artist || '');
          let metaAlbum = String(item.album || '');
          let metaArtwork = '';

          // 2) If video (MP4/MOV), extract clean .m4a audio into Documents/Downloads
          if (isVideo && targetPath && NativeAudioTools?.extractAudioFromVideo) {
            try {
              const extracted = await NativeAudioTools.extractAudioFromVideo(
                targetPath,
                targetFileName.replace(/\.[^.]+$/, ''),
              );
              const outPath = extracted?.path || extracted?.outputPath;
              if (outPath) {
                targetPath = decodeCleanPath(String(outPath));
                targetFileName = String(extracted.fileName || targetPath.split('/').pop() || targetFileName);
                if (Number(extracted.duration || 0) > 0) duration = Number(extracted.duration);
              }
            } catch (e: any) {
              lastErrReason = String(e?.message || 'video extract failed');
            }
          }

          // 3) Copy into Documents/Downloads ONLY if source is genuinely outside Documents/Downloads
          const finalCmpBeforeCopy = normalizeComparePath(targetPath);
          const stillOutsideDownloads = Boolean(dlDirCmp && targetPath && !finalCmpBeforeCopy.startsWith(dlDirCmp));
          if (stillOutsideDownloads && NativeFileSystem?.copyFile) {
            try {
              const safeName = targetFileName.replace(/[/\\?%*|"<>\:]/g, '_');
              const dstPath = `${dlDir}/${safeName}`;
              if (normalizeComparePath(dstPath) !== finalCmpBeforeCopy) {
                const cp = await NativeFileSystem.copyFile(targetPath, dstPath);
                if (cp?.path) {
                  targetPath = decodeCleanPath(String(cp.path));
                  targetFileName = targetPath.split('/').pop() || safeName;
                }
              }
            } catch (e: any) {
              lastErrReason = String(e?.message || 'copy failed');
            }
          }

          // 4) Read real duration & metadata BEFORE adding (prevents 0:00 / -0:01)
          if (targetPath && NativeAudioTools?.extractAudioMetadata) {
            try {
              const meta = await NativeAudioTools.extractAudioMetadata(targetPath);
              if (meta) {
                if (Number(meta.duration || 0) > 0) duration = Number(meta.duration);
                if (typeof meta.title === 'string' && meta.title.trim()) metaTitle = meta.title.trim();
                if (typeof meta.artist === 'string' && meta.artist.trim()) metaArtist = meta.artist.trim();
                if (typeof meta.album === 'string' && meta.album.trim()) metaAlbum = meta.album.trim();
                if (typeof meta.artworkPath === 'string' && meta.artworkPath.trim()) {
                  metaArtwork = meta.artworkPath.startsWith('file://') ? meta.artworkPath : `file://${meta.artworkPath}`;
                }
              }
            } catch {}
          }

          const existingMatch =
            existingByName.get(targetFileName.toLowerCase()) ||
            existingByPath.get(normalizeComparePath(targetPath));
          if (existingMatch && !isAlreadyInDownloads) {
            if (!firstExistingToPlay) firstExistingToPlay = existingMatch;
            continue;
          }
          if (existingMatch && existingMatch.duration > 0) {
            if (!firstExistingToPlay) firstExistingToPlay = existingMatch;
            continue;
          }

          const rawTitle = metaTitle || targetFileName.replace(/\.[^.]+$/, '') || 'Audio';
          const cleaned = sanitizeDownloadedFilename(rawTitle, metaArtist);
          const newTrack: Track = {
            id: `incoming:${targetFileName}:${Date.now()}_${added.length}`,
            title: cleaned.title || rawTitle,
            artist: cleaned.artist || (isPlaceholderArtist(metaArtist) ? '' : metaArtist),
            album: metaAlbum || 'Imported',
            duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
            genre: 'Local',
            artworkURL: metaArtwork || undefined,
            isDownloadable: false,
            source: 'local',
            localFileName: targetFileName,
            localPath: targetPath.startsWith('file://') ? targetPath : `file://${targetPath}`,
            isOffline: true,
            addedAt: Date.now(),
          };
          added.push(newTrack);
          existingByName.set(targetFileName.toLowerCase(), newTrack);
          existingByPath.set(normalizeComparePath(targetPath), newTrack);
        }

        const ar = stateRef.current.language === 'ar';
        if (added.length > 0) {
          persist((prev) => ({ ...prev, offlineTracks: [...added, ...prev.offlineTracks] }));
          setTab('library');
          setLibrarySection('downloaded');
          showToast(
            ar
              ? `تم استيراد ${added.length} ${added.length === 1 ? 'مقطع' : 'مقاطع'} إلى ملفاتي`
              : `Imported ${added.length} track(s) to My Files`,
          );
          const firstAdded = added[0];
          setTimeout(() => {
            playTrackRef.current?.(firstAdded, [...added, ...stateRef.current.offlineTracks]);
          }, 120);
          NativeStorage.getStorageUsage().then(setStorageBytes).catch(() => {});
          // Automatically identify unnamed tracks, cache cover & tags, and fetch synced lyrics in background
          enqueueAutoEnrich(added);
        } else if (firstExistingToPlay) {
          setTab('library');
          setLibrarySection('downloaded');
          playTrackRef.current?.(firstExistingToPlay, stateRef.current.offlineTracks);
          showToast(ar ? `تم فتح: ${firstExistingToPlay.title}` : `Opened: ${firstExistingToPlay.title}`);
        } else if (lastErrReason) {
          showToast(ar ? `فشل الاستيراد: ${lastErrReason}` : `Import failed: ${lastErrReason}`);
        }
      } catch (e: any) {
        const ar = stateRef.current.language === 'ar';
        showToast(ar ? `خطأ في الاستيراد: ${String(e?.message || '')}` : `Import error: ${String(e?.message || '')}`);
      } finally {
        incomingBusyRef.current = false;
        // If new items arrived while busy, immediately drain them!
        if (incomingQueueRef.current.length > 0) {
          setTimeout(() => { consumeIncomingItems(); }, 80);
        }
      }
    },
    [persist, showToast, enqueueAutoEnrich],
  );

  const handleDeepLinkURL = useCallback(
    async (rawUrl: string) => {
      if (!rawUrl || typeof rawUrl !== 'string') return;
      // Wait briefly for IDIncomingMediaModule's security-scoped copy first when iOS also invokes Linking
      if (/^file:\/\//i.test(rawUrl)) {
        let decodedPath = rawUrl;
        try { decodedPath = decodeURIComponent(rawUrl); } catch {}
        const cleanPath = decodedPath.replace(/^file:\/\//i, '');
        const fileName = cleanPath.split('/').pop() || 'imported.m4a';
        showToast(`Open With: ${fileName}`);
        setTimeout(async () => {
          await consumeIncomingItems(undefined, false);
          const isVideo = /\.(mp4|mov|m4v|mkv|webm)$/i.test(fileName);
          await consumeIncomingItems(
            [{ fileName, path: cleanPath, uri: rawUrl, title: fileName.replace(/\.[^.]+$/, ''), isVideo }],
            false,
          );
        }, 350);
        return;
      }
      // Handle idmusic://spotlight/<encodedTrackId>
      const spotMatch = rawUrl.match(/^idmusic:\/\/spotlight\/([^/?#]+)/i);
      if (spotMatch?.[1]) {
        let tid = spotMatch[1];
        try { tid = decodeURIComponent(tid); } catch {}
        const st = stateRef.current;
        const allPool = [
          ...st.offlineTracks,
          ...st.favorites,
          ...st.recentlyPlayed,
          ...st.playlists.flatMap((pl) => pl.tracks),
        ];
        const found = allPool.find((t) => t.id === tid);
        if (found) {
          playTrackRef.current?.(found, st.offlineTracks.length > 0 ? st.offlineTracks : [found]);
        }
        return;
      }
      // Handle idmusic://drive-auth#access_token=... or ?access_token=...
      if (/^idmusic:\/\/drive-auth/i.test(rawUrl)) {
        const tokenMatch = rawUrl.match(/[#?&]access_token=([^&]+)/i);
        const errMatch = rawUrl.match(/[#?&]error=([^&]+)/i);
        if (!tokenMatch?.[1]) {
          if (errMatch?.[1]) {
            let errText = errMatch[1];
            try { errText = decodeURIComponent(errText); } catch {}
            setCloudMsg(isRTL ? `فشل تسجيل الدخول: ${errText}` : `Sign-in failed: ${errText}`);
            showToast(isRTL ? 'فشل تسجيل الدخول عبر Google' : 'Google sign-in failed');
          }
          return;
        }
        if (cloudAuthBusyRef.current) return;
        cloudAuthBusyRef.current = true;
        setCloudBusy(true);
        setCloudMsg(null);
        try {
          const accessToken = decodeURIComponent(tokenMatch[1]);
          // iOS often fails the first request right after returning from Safari ("Network request failed"): retry.
          let sesRes: Response | null = null;
          let lastErr: any = null;
          for (let attempt = 0; attempt < 4 && !sesRes; attempt++) {
            if (attempt > 0) await new Promise<void>((r) => setTimeout(r, 700 * attempt));
            const sesCtrl = new AbortController();
            const sesTimer = setTimeout(() => { try { sesCtrl.abort(); } catch {} }, 15000);
            try {
              sesRes = await fetch(`${SYNC_BASE_URL}/api/auth/session`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ accessToken }),
                signal: sesCtrl.signal,
              });
            } catch (err) {
              lastErr = err;
            } finally {
              clearTimeout(sesTimer);
            }
          }
          if (!sesRes) throw lastErr || new Error('Network request failed');
          if (!sesRes.ok) {
            throw new Error(`HTTP ${sesRes.status}`);
          }
          const sesJson = await sesRes.json();
          if (!sesJson?.ok || !sesJson?.sessionToken || !sesJson?.user?.uid) {
            throw new Error(sesJson?.error || 'Could not create permanent session');
          }
          const ses: CloudSession = {
            uid: String(sesJson.user.uid),
            email: String(sesJson.user.email || ''),
            displayName: String(sesJson.user.name || sesJson.user.email || 'Google User'),
            photoURL: sesJson.user.picture ? String(sesJson.user.picture) : undefined,
            idToken: String(sesJson.sessionToken),
            refreshToken: '',
          };
          saveCloudSession(ses);
          setCloudSession(ses);
          // Sign-in is complete here; sync runs in the background so the UI never hangs on "Signing in...".
          setCloudMsg(isRTL ? 'تم تسجيل الدخول بحساب Google ✓' : 'Signed in with Google ✓');
          showToast(isRTL ? 'تم تسجيل الدخول بحساب Google ✓' : 'Signed in with Google ✓');
          reconcileAndSyncCloud(ses, true)
            .then((synced) => {
              if (synced && synced.queuedCount > 0) {
                setCloudMsg(
                  isRTL
                    ? `تم ربط حساب Google — جاري تنزيل ${synced.queuedCount} أغنية محلياً ✓`
                    : `Signed in — downloading ${synced.queuedCount} track(s) locally ✓`,
                );
              } else if (synced?.error) {
                setCloudMsg(isRTL ? `تم تسجيل الدخول، تعذّرت المزامنة: ${synced.error}` : `Signed in, sync issue: ${synced.error}`);
              }
            })
            .catch(() => {});
        } catch (e: any) {
          setCloudMsg(e?.message || (isRTL ? 'تعذر إكمال تسجيل الدخول عبر Google' : 'Could not complete Google sign-in'));
          showToast(isRTL ? 'فشل تسجيل الدخول عبر Google' : 'Google sign-in failed');
        } finally {
          cloudAuthBusyRef.current = false;
          setCloudBusy(false);
        }
        return;
      }
    },
    [consumeIncomingItems, isRTL, reconcileAndSyncCloud, showToast],
  );

  useEffect(() => {
    if (!hydrated) return;
    const retryTimers: Array<ReturnType<typeof setTimeout>> = [];
    const scanInboxFallback = async () => {
      if (!NativeFileSystem?.listDir) return;
      try {
        const dlDir = (downloadsDirRef.current || (await NativeStorage.getDownloadsPath()) || '').replace(/\/+$/, '');
        if (!dlDir) return;
        const inboxDir = dlDir.replace(/\/Downloads$/i, '/Inbox');
        if (inboxDir === dlDir) return;
        const entries = await NativeFileSystem.listDir(inboxDir);
        const files = Array.isArray(entries) ? entries : Array.isArray(entries?.items) ? entries.items : [];
        const audioFiles = files.filter((f: any) => {
          const name = String(f?.name || f?.fileName || f || '');
          return /\.(mp3|m4a|aac|wav|flac|mp4|mov|m4v)$/i.test(name);
        });
        if (audioFiles.length > 0) {
          await consumeIncomingItems(
            audioFiles.map((f: any) => {
              const name = String(f?.name || f?.fileName || f);
              const fullPath = String(f?.path || `${inboxDir}/${name}`);
              return { fileName: name, path: fullPath, uri: `file://${fullPath}`, title: name.replace(/\.[^.]+$/, '') };
            }),
            false,
          );
        }
      } catch {}
    };
    const drainAll = async () => {
      await consumeIncomingItems();
      await scanInboxFallback();
      try {
        if (NativeIncomingMedia?.getPendingDeepLinks) {
          const links: string[] = (await NativeIncomingMedia.getPendingDeepLinks()) || [];
          for (const l of links) await handleDeepLinkURL(l);
        }
      } catch {}
    };
    const drainWithRetry = () => {
      drainAll();
      // Native handleIncomingURL copies files on a background queue; re-check briefly after launch/foreground
      retryTimers.push(setTimeout(() => { drainAll(); }, 450));
      retryTimers.push(setTimeout(() => { drainAll(); }, 1400));
    };
    drainWithRetry();
    Linking.getInitialURL()
      .then((u) => {
        if (u) handleDeepLinkURL(u);
      })
      .catch(() => {});

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        drainWithRetry();
      }
    });
    const urlSub = Linking.addEventListener('url', (ev) => {
      if (ev?.url) handleDeepLinkURL(ev.url);
    });
    const incSub = IncomingMediaEvents?.addListener('onIncomingMedia', (payload: any) => {
      if (payload) consumeIncomingItems([payload]);
    });
    const incErrSub = IncomingMediaEvents?.addListener('onIncomingMediaError', (ev: any) => {
      const msg = String(ev?.error || 'Copy failed');
      const fn = String(ev?.fileName || '');
      showToast(`Import failed: ${fn ? `${fn} — ` : ''}${msg}`);
    });
    const dlSub = IncomingMediaEvents?.addListener('onDeepLink', (ev: any) => {
      if (ev?.url) handleDeepLinkURL(String(ev.url));
    });

    return () => {
      retryTimers.forEach((t) => clearTimeout(t));
      appSub.remove();
      urlSub.remove();
      incSub?.remove?.();
      incErrSub?.remove?.();
      dlSub?.remove?.();
    };
  }, [hydrated, consumeIncomingItems, handleDeepLinkURL]);

  useEffect(() => {
    if (!hydrated) return;
    NativeAudio.setHaptics(state.hapticsEnabled, INTENSITY_VAL[state.hapticsIntensity]);
  }, [hydrated, state.hapticsEnabled, state.hapticsIntensity]);

  // Load Home & Browse feeds (stale-while-revalidate: never clear cached UI or flash spinners)
  const loadHome = useCallback(async () => {
    if (trendingTracksRef.current.length === 0) setLoadingHome(true);
    try {
      const [trRes, focRes] = await Promise.all([
        searchYouTubeMusicAPI('top arabic & global hits', 20).catch(() => ({ tracks: [] as Track[] })),
        searchYouTubeMusicAPI('lofi chill study music', 12).catch(() => ({ tracks: [] as Track[] })),
      ]);
      const tr = trRes?.tracks || [];
      const foc = focRes?.tracks || [];
      if (tr.length > 0) setTrendingTracks((prev) => (sameIdList(prev, tr) ? prev : tr));
      if (foc.length > 0) setFocusTracks((prev) => (sameIdList(prev, foc) ? prev : foc));
    } finally {
      setLoadingHome(false);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const task = InteractionManager.runAfterInteractions(() => {
      if (trendingTracksRef.current.length > 0) {
        timer = setTimeout(() => {
          loadHome();
        }, 1200);
      } else {
        loadHome();
      }
    });
    return () => {
      task.cancel();
      if (timer) clearTimeout(timer);
    };
  }, [hydrated, loadHome]);

  // Native Audio & Download event subscriptions
  useEffect(() => {
    const subs: any[] = [];
    if (AudioEvents) {
      subs.push(
        AudioEvents.addListener('onPlaybackState', (ev: any) => {
          if (activeLocalVideoRef.current) return;
          const now = Date.now();
          const playing = Boolean(ev.isPlaying);
          const tcs = typeof ev.tcs === 'string' ? ev.tcs : '';
          const reason = typeof ev.debugReason === 'string' ? ev.debugReason : '';
          const isHardStop = !playing && /^(?:interruption|remote|route|itemFailed|unsupported)/.test(reason);
          const isUnexpectedTcsPause = (tcs === 'paused' || !playing) && reason.startsWith('tcsPaused@');

          // Post-start / post-seek stall kick: if AVPlayer dropped to paused while we intended to play, kick resume() once
          if (
            isUnexpectedTcsPause &&
            isPlayingRef.current &&
            (now - lastSeekAtRef.current < 2600 || now - trackStartedAtRef.current < 2600) &&
            now - lastAutoKickRef.current > 1300
          ) {
            lastAutoKickRef.current = now;
            toggleGuardUntilRef.current = now + 550;
            NativeAudio.resume();
          } else if (isHardStop) {
            toggleGuardUntilRef.current = 0;
            if (isPlayingRef.current) {
              isPlayingRef.current = false;
              setIsPlaying(false);
            }
          } else if (
            tcs === 'paused' &&
            reason.startsWith('tcsPaused@') &&
            now > toggleGuardUntilRef.current &&
            now - lastAutoKickRef.current > 1200 &&
            now - trackStartedAtRef.current > 2600 &&
            now - lastSeekAtRef.current > 2600
          ) {
            // If AVPlayer remains paused after the auto-kick window, sync UI to paused so Play/Pause never desyncs
            if (isPlayingRef.current) {
              isPlayingRef.current = false;
              setIsPlaying(false);
            }
          } else if (now > toggleGuardUntilRef.current) {
            if (playing !== isPlayingRef.current) {
              isPlayingRef.current = playing;
              setIsPlaying(playing);
            }
          }

          const buff = Boolean(ev.isBuffering);
          if (buff !== isBufferingRef.current) {
            isBufferingRef.current = buff;
            setIsBuffering(buff);
          }
          if (typeof ev.duration === 'number' && ev.duration > 0 && !(trueDurRef.current > 0 && ev.duration > trueDurRef.current + 2) && Math.abs(ev.duration - durationRef.current) >= 0.5) {
            durationRef.current = ev.duration;
            setDuration(ev.duration);
          }
          if (
            (ev.hapticsState === 'analyzing' || ev.hapticsState === 'synced' || ev.hapticsState === 'apple' || ev.hapticsState === 'idle') &&
            ev.hapticsState !== hapticsStateRef.current
          ) {
            hapticsStateRef.current = ev.hapticsState;
            setHapticsState(ev.hapticsState);
          }
          if (typeof ev.outputLatency === 'number' && Number.isFinite(ev.outputLatency)) {
            const lat = Math.max(0, Math.min(0.45, ev.outputLatency));
            if (Math.abs(lat - outputLatencyRef.current) >= 0.015) {
              outputLatencyRef.current = lat;
              setOutputLatency(lat);
            }
          }
          const isGenuineAudioErr =
            Boolean(reason) &&
            !isHardStop &&
            !/^(?:tcsPaused|paused|stopped|userPaused|idle|ended|buffering|ready|playing)/i.test(reason) &&
            /(?:err|fail|missing|unavailable|cannot|corrupt|not\s*found)/i.test(reason);
          const nextDebug = isGenuineAudioErr ? reason : '';
          setAudioDebug((prev) => (prev === nextDebug ? prev : nextDebug));

          if (typeof ev.currentTime === 'number') {
            if (now < seekGuardUntilRef.current) {
              if (Math.abs(ev.currentTime - lastSeekTargetRef.current) <= 2.5) {
                seekGuardUntilRef.current = 0;
              } else {
                return;
              }
            }
            const jumped = Math.abs(ev.currentTime - lastTimeValRef.current) >= 0.7;
            const minGap = nowPlayingOpenRef.current ? 120 : 1200;
            if (jumped || now - lastTimeEmitRef.current >= minGap) {
              lastTimeEmitRef.current = now;
              lastTimeValRef.current = ev.currentTime;
              emitPlaybackTime(ev.currentTime);
            }
            if (isPlayingRef.current && now - lastResumeSaveAtRef.current >= 3000) {
              lastResumeSaveAtRef.current = now;
              savePlaybackResumeSnapshot(ev.currentTime);
            }
            // Doubled-duration guard: advance at the real song end so no silent tail plays.
            const realDur = trueDurRef.current;
            const ctId = currentTrackRef.current?.id || '';
            if (realDur > 15 && ev.currentTime >= realDur - 0.4 && isPlayingRef.current && endAdvancedRef.current !== ctId && repeatRef.current !== 'one') {
              endAdvancedRef.current = ctId;
              lastTrackEndRef.current = Date.now();
              isAutoTransitionRef.current = true;
              playNextRef.current?.();
              return;
            }
            // Smart Fade — smooth fade-out near track end & fade-in ONLY on song-to-song auto-transition
            const fadeSec = crossfadeSecRef.current;
            const totalDur = durationRef.current;
            if (fadeSec > 0 && totalDur > 15 && repeatRef.current !== 'one' && isPlayingRef.current) {
              const fadeInDur = 1.6;
              let targetVol = 1;
              if (isAutoTransitionRef.current && ev.currentTime < fadeInDur) {
                targetVol = 0.18 + 0.82 * (ev.currentTime / fadeInDur);
              } else {
                if (isAutoTransitionRef.current && ev.currentTime >= fadeInDur) {
                  isAutoTransitionRef.current = false;
                }
                if (ev.currentTime > totalDur - fadeSec) {
                  const rem = Math.max(0, totalDur - ev.currentTime);
                  targetVol = 0.15 + 0.85 * (rem / fadeSec);
                }
              }
              if (Math.abs(targetVol - lastFadeVolRef.current) >= 0.04) {
                lastFadeVolRef.current = targetVol;
                try { NativeAudio.setVolume?.(Math.max(0.08, Math.min(1, targetVol))); } catch {}
              }
            } else if (lastFadeVolRef.current !== 1) {
              lastFadeVolRef.current = 1;
              try { NativeAudio.setVolume?.(1); } catch {}
            }
          }
        }),
        AudioEvents.addListener('onTrackEnded', () => {
          if (activeLocalVideoRef.current) return;
          const now = Date.now();
          // Ignore duplicate/phantom end events fired right after track start or back-to-back!
          if (!isPlayingRef.current) return;
          if (now - trackStartedAtRef.current < 2500) return;
          if (now - lastTrackEndRef.current < 2500) return;
          if (now - lastSeekAtRef.current < 4000) return;
          // IRONCLAD: Never auto-skip mid-song on early EOF / network glitch! Only advance near the real end.
          const dur = durationRef.current;
          const cur = lastTimeValRef.current;
          if (dur <= 0 && now - trackStartedAtRef.current < 15000) return;
          if (dur > 15 && cur < Math.max(0, dur - 8)) return;
          lastTrackEndRef.current = now;
          const ct = currentTrackRef.current;
          if (repeatRef.current === 'one' && ct) {
            isAutoTransitionRef.current = false;
            playTrackRef.current?.(ct, undefined, { silent: true });
          } else {
            isAutoTransitionRef.current = true;
            playNextRef.current?.();
          }
        }),
        AudioEvents.addListener('onRemoteCommand', (ev: any) => {
          const cmd = String(ev?.command || '');
          if (cmd === 'next' || cmd === 'prev') {
            const now = Date.now();
            if (now - lastTrackEndRef.current < 1000) return;
            lastTrackEndRef.current = now;
            if (cmd === 'next') playNextRef.current?.();
            if (cmd === 'prev') playPrevRef.current?.();
            return;
          }
          if (cmd === 'skipForward' || cmd === 'skipBackward') {
            const delta = Number(ev?.interval || 10);
            const cur = getPlaybackTime();
            const target = Math.max(0, cur + (cmd === 'skipForward' ? delta : -delta));
            lastTimeValRef.current = target;
            lastTimeEmitRef.current = Date.now();
            emitPlaybackTime(target);
            return;
          }
          if (cmd === 'like' && currentTrackRef.current) {
            toggleFavorite(currentTrackRef.current);
            return;
          }
          if (cmd === 'repeat') {
            updateRepeatModeRef.current?.((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'));
            return;
          }
          if (cmd === 'shuffle') {
            setIsShuffle((v) => !v);
            return;
          }
          if (cmd === 'rate' && Number.isFinite(Number(ev?.rate))) {
            const r = Number(ev.rate);
            if (r >= 0.5 && r <= 2.5) {
              setPlaybackSpeed(r);
              NativeAudio.setRate(r);
            }
          }
        }),
      );
    }
    if (DownloadEvents) {
      subs.push(
        DownloadEvents.addListener('onDownloadProgress', (ev: any) => {
          const pct = Number(ev.progress || 0);
          const id = String(ev.id || '');
          if (isArtworkCacheDownloadId(id)) return;
          const now = Date.now();
          const prevMeta = dlEmitRef.current[id];
          const intPct = Math.round(pct * 100);
          if (prevMeta && prevMeta.intPct === intPct && now - prevMeta.at < 450) {
            return;
          }
          if (prevMeta && now - prevMeta.at < 350 && intPct < 99) {
            return;
          }
          dlEmitRef.current[id] = { intPct, at: now };
          setDlProgress((prev) => (Math.round((prev[id] || 0) * 100) === intPct ? prev : { ...prev, [id]: pct }));
          const st = dlSpeedRef.current[id];
          if (st && st.totalBytes > 0 && now - st.lastAt >= 450 && pct > st.lastPct) {
            const dtSec = Math.max(0.1, (now - st.lastAt) / 1000);
            const dBytes = (pct - st.lastPct) * st.totalBytes;
            const instBps = dBytes / dtSec;
            st.emaBps = st.emaBps > 0 ? st.emaBps * 0.65 + instBps * 0.35 : instBps;
            st.lastAt = now;
            st.lastPct = pct;
            const speedText =
              st.emaBps >= 1024 * 1024
                ? `${(st.emaBps / (1024 * 1024)).toFixed(2)} MB/s`
                : `${Math.max(1, Math.round(st.emaBps / 1024))} KB/s`;
            setActiveDownloadsMeta((prev) =>
              prev[id] ? { ...prev, [id]: { ...prev[id], speedText } } : prev,
            );
          }
        }),
        DownloadEvents.addListener('onDownloadComplete', async (ev: any) => {
          if (isArtworkCacheDownloadId(ev?.id)) {
            handleArtworkDownloadComplete(String(ev.id), ev?.localFileName);
            return;
          }
          delete dlSpeedRef.current[ev.id];
          delete dlEmitRef.current[ev.id];
          setDlProgress((prev) => {
            const copy = { ...prev };
            delete copy[ev.id];
            return copy;
          });
          setActiveDownloadsMeta((prev) => {
            const copy = { ...prev };
            delete copy[ev.id];
            return copy;
          });
          const meta = pendingDlMetaRef.current[ev.id];
          delete pendingDlMetaRef.current[ev.id];
          delete pendingDlSourceRef.current[ev.id];
          if (meta) {
            const updated: Track = {
              ...meta,
              localFileName: ev.localFileName,
              localPath: ev.localPath,
              addedAt: meta.addedAt || Date.now(),
            };
            persistRef.current?.((prev) => ({
              ...prev,
              offlineTracks: [updated, ...prev.offlineTracks.filter((x) => x.id !== updated.id)],
            }));
          }
          setStorageBytes(await NativeStorage.getStorageUsage());
        }),
        DownloadEvents.addListener('onDownloadError', (ev: any) => {
          if (isArtworkCacheDownloadId(ev?.id)) {
            handleArtworkDownloadError(String(ev.id));
            return;
          }
          const srcInfo = pendingDlSourceRef.current[ev.id];
          delete pendingDlSourceRef.current[ev.id];
          delete dlSpeedRef.current[ev.id];
          setDlProgress((prev) => {
            const copy = { ...prev };
            delete copy[ev.id];
            return copy;
          });
          setActiveDownloadsMeta((prev) => {
            const copy = { ...prev };
            delete copy[ev.id];
            return copy;
          });
          delete pendingDlMetaRef.current[ev.id];
          if (ev?.error) {
            const ar = stateRef.current.language === 'ar';
            const srcTag = srcInfo?.source ? ` · ${srcInfo.source}` : '';
            const fbNote = srcInfo?.fallbackNote ? `\n(${srcInfo.fallbackNote})` : '';
            Alert.alert(
              'iD Music',
              ar
                ? `تعذّر التنزيل [native-download${srcTag}]: ${ev.error}${fbNote}`
                : `Download failed [native-download${srcTag}]: ${ev.error}${fbNote}`,
            );
          }
        }),
      );
    }
    if (BrowserEvents) {
      subs.push(
        BrowserEvents.addListener('onBrowserDownloadProgress', (ev: any) => {
          const id = String(ev?.id || '');
          if (!id) return;
          const pct = Number(ev?.progress || 0);
          const now = Date.now();
          const intPct = Math.round(pct * 100);
          const prevMeta = dlEmitRef.current[id];
          if (prevMeta && prevMeta.intPct === intPct && now - prevMeta.at < 350) return;
          if (prevMeta && now - prevMeta.at < 250 && intPct < 99) return;
          dlEmitRef.current[id] = { intPct, at: now };
          setDlProgress((prev) => (Math.round((prev[id] || 0) * 100) === intPct ? prev : { ...prev, [id]: pct }));
          setActiveDownloadsMeta((prev) =>
            prev[id]
              ? prev
              : {
                  ...prev,
                  [id]: {
                    id,
                    title: String(ev?.title || 'Media'),
                    ext: 'm4a',
                    quality: 'WKWebView',
                    source: 'WKWebView',
                  },
                },
          );
        }),
        BrowserEvents.addListener('onBrowserDownloadComplete', async (ev: any) => {
          const id = String(ev?.id || `web-${Date.now()}`);
          setDlProgress((prev) => {
            const copy = { ...prev };
            delete copy[id];
            return copy;
          });
          setActiveDownloadsMeta((prev) => {
            const copy = { ...prev };
            delete copy[id];
            return copy;
          });
          if (ev?.localFileName && ev?.localPath) {
            const ext = String(ev?.ext || 'm4a').toLowerCase();
            const isVid = ['mp4', 'mov', 'webm', 'mkv', 'm4v'].includes(ext);
            const stNow = stateRef.current;
            const ar = stNow.language === 'ar';
            const cleaned = sanitizeDownloadedFilename(
              String(ev?.title || 'Downloaded Media'),
              String(ev?.artist || ''),
            );
            const pendingExt =
              pendingExternalDownloadRef.current && Date.now() - pendingExternalDownloadRef.current.at < 10 * 60 * 1000
                ? pendingExternalDownloadRef.current
                : null;
            pendingExternalDownloadRef.current = null;
            const ytVid =
              (typeof ev?.videoId === 'string' && ev.videoId ? ev.videoId : undefined) ||
              (typeof ev?.url === 'string' ? ev.url.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1] : undefined) ||
              pendingExt?.youtubeVideoId;
            const resolvedExtURL =
              (typeof ev?.url === 'string' && ev.url && !/(?:ytsave|workercdn)/i.test(ev.url) ? ev.url : undefined) ||
              pendingExt?.externalURL;

            const probeCleaned: Track = {
              id,
              title: cleaned.title,
              artist: cleaned.artist,
              album: '',
              duration: Number(ev?.duration || 0) || pendingExt?.duration || 0,
              genre: isVid ? 'Video' : 'Audio',
              youtubeVideoId: ytVid,
              externalURL: resolvedExtURL,
              isDownloadable: true,
              source: ytVid ? 'youtube' : 'local',
            };
            const probePending: Track | null = pendingExt
              ? {
                  ...probeCleaned,
                  id: pendingExt.id || id,
                  title: pendingExt.title?.trim() || cleaned.title,
                  artist: pendingExt.artist?.trim() || cleaned.artist,
                  artworkURL: pendingExt.artworkURL,
                  remoteArtworkURL: pendingExt.remoteArtworkURL,
                }
              : null;

            const findPoolMatch = (pool: Track[] | undefined): Track | undefined => {
              if (!Array.isArray(pool) || pool.length === 0) return undefined;
              if (pendingExt?.id) {
                const byId = pool.find((x) => x?.id === pendingExt.id);
                if (byId) return byId;
              }
              if (ytVid) {
                const byYt = pool.find((x) => extractYTIdFromTrack(x) === ytVid);
                if (byYt) return byYt;
              }
              if (resolvedExtURL) {
                const cleanUrl = resolvedExtURL.trim().toLowerCase();
                const byUrl = pool.find(
                  (x) =>
                    (x.externalURL && x.externalURL.trim().toLowerCase() === cleanUrl) ||
                    (x.downloadURL && x.downloadURL.trim().toLowerCase() === cleanUrl),
                );
                if (byUrl) return byUrl;
              }
              return pool.find(
                (x) =>
                  (probePending ? tracksMatchByIdentity(x, probePending) : false) ||
                  tracksMatchByIdentity(x, probeCleaned),
              );
            };

            const match =
              findPoolMatch(stNow.syncedLibraryTracks) ||
              findPoolMatch(stNow.favorites) ||
              findPoolMatch(stNow.recentlyPlayed);

            const matchedYtId = (match ? extractYTIdFromTrack(match) : null) || ytVid;
            const matchedExtURL =
              resolvedExtURL ||
              match?.externalURL ||
              match?.downloadURL ||
              (matchedYtId ? `https://www.youtube.com/watch?v=${matchedYtId}` : undefined);
            const evThumb = typeof ev?.thumbnail === 'string' && ev.thumbnail ? ev.thumbnail : undefined;
            const matchedRemoteArt =
              match?.remoteArtworkURL ||
              (match?.artworkURL && !/^file:\/\//i.test(match.artworkURL) ? match.artworkURL : undefined) ||
              pendingExt?.remoteArtworkURL ||
              (pendingExt?.artworkURL && !/^file:\/\//i.test(pendingExt.artworkURL) ? pendingExt.artworkURL : undefined) ||
              evThumb;
            const resolvedArtwork =
              (match ? match.remoteArtworkURL || match.artworkURL : undefined) ||
              evThumb ||
              pendingExt?.artworkURL ||
              pendingExt?.remoteArtworkURL;

            const newTrack: Track = {
              id,
              title: (match?.title && match.title.trim()) || (pendingExt?.title && pendingExt.title.trim()) || cleaned.title,
              artist: (match?.artist && match.artist.trim()) || (pendingExt?.artist && pendingExt.artist.trim()) || cleaned.artist,
              album: match?.album && match.album.trim() ? match.album : ar ? 'ملفاتي' : 'My Files',
              duration: Number(ev?.duration || 0) || match?.duration || pendingExt?.duration || 0,
              genre: isVid ? 'Video' : 'Audio',
              artworkURL: resolvedArtwork,
              ...(matchedRemoteArt ? { remoteArtworkURL: matchedRemoteArt } : {}),
              youtubeVideoId: matchedYtId,
              externalURL: matchedExtURL,
              ...(match?.driveAudioFileId ? { driveAudioFileId: match.driveAudioFileId } : {}),
              ...(match?.driveCoverFileId ? { driveCoverFileId: match.driveCoverFileId } : {}),
              isDownloadable: true,
              source: 'local',
              localFileName: String(ev.localFileName),
              localPath: String(ev.localPath),
              isOffline: true,
              addedAt: Date.now(),
            };

            const existingMeta = customLyricsMetaRef.current || {};
            const copiedLyrics =
              (match ? findCustomLyricsForTrack(match, stNow.customLyrics, existingMeta) : '') ||
              (probePending ? findCustomLyricsForTrack(probePending, stNow.customLyrics, existingMeta) : '') ||
              findCustomLyricsForTrack(newTrack, stNow.customLyrics, existingMeta) ||
              findCustomLyricsForTrack(probeCleaned, stNow.customLyrics, existingMeta);

            const aliasKeys = Array.from(
              new Set([
                newTrack.id,
                ...getCanonicalLyricsKeys(newTrack),
                ...(match ? [match.id, ...getCanonicalLyricsKeys(match)] : []),
              ]),
            ).filter(Boolean);

            if (copiedLyrics && copiedLyrics.trim().length > 0) {
              const donorMeta = aliasKeys
                .map((k) => existingMeta[k])
                .find((m) => m && !m.deleted && m.text);
              const now = Date.now();
              const titleNorm = newTrack.title ? normalizeTrackKey(newTrack.title) : undefined;
              const artistNorm = newTrack.artist ? normalizeTrackKey(newTrack.artist) : undefined;
              const nextMeta: Record<string, CustomLyricsMetaEntry> = { ...existingMeta };
              for (const k of aliasKeys) {
                nextMeta[k] = {
                  text: copiedLyrics,
                  updatedAt: donorMeta?.updatedAt || now,
                  ...(newTrack.title ? { title: newTrack.title } : {}),
                  ...(newTrack.artist ? { artist: newTrack.artist } : {}),
                  ...(matchedYtId ? { youtubeVideoId: matchedYtId } : {}),
                  ...(newTrack.driveAudioFileId ? { driveAudioFileId: newTrack.driveAudioFileId } : {}),
                  ...(titleNorm ? { titleNorm } : {}),
                  ...(artistNorm ? { artistNorm } : {}),
                };
              }
              saveCustomLyricsMeta(nextMeta);
              setLyricsIndexRev((n) => n + 1);
              saveSyncedOrCustomLyricsToCache(newTrack, copiedLyrics, 'custom').catch(() => {});
            }

            if (match && resolvedArtwork) {
              markTrackManuallyEdited(newTrack.id).catch(() => {});
            }

            persistRef.current?.((prev) => {
              const nextSyncedLib = (prev.syncedLibraryTracks || []).filter(
                (x) =>
                  x.id !== newTrack.id &&
                  !(match && (x.id === match.id || tracksMatchByIdentity(x, match))) &&
                  !tracksMatchByIdentity(x, newTrack),
              );
              const nextLyrics =
                copiedLyrics && copiedLyrics.trim().length > 0
                  ? {
                      ...prev.customLyrics,
                      ...Object.fromEntries(aliasKeys.map((k) => [k, copiedLyrics])),
                    }
                  : prev.customLyrics;
              return {
                ...prev,
                offlineTracks: [newTrack, ...prev.offlineTracks.filter((x) => x.id !== newTrack.id)],
                syncedLibraryTracks: nextSyncedLib,
                customLyrics: nextLyrics,
              };
            });
            try {
              NativeHaptics?.notification?.('success');
              setTimeout(() => {
                try { NativeHaptics?.impact?.('medium'); } catch {}
              }, 160);
            } catch {}
            // Enrich only if cover/artist/title is still missing; otherwise preserve matched canonical metadata
            if (!newTrack.artworkURL || isPlaceholderArtist(newTrack.artist) || hasMessyDownloadedTitle(newTrack.title)) {
              enrichLocalBatchRef.current?.([newTrack]);
            }
            // Fetch synced lyrics only when not already inherited from synced customLyrics
            if (!copiedLyrics || !copiedLyrics.trim()) {
              fetchSyncedLyrics(newTrack).catch(() => {});
            }
          }
          setStorageBytes(await NativeStorage.getStorageUsage());
        }),
        BrowserEvents.addListener('onBrowserDownloadError', (ev: any) => {
          const id = String(ev?.id || '');
          if (id) {
            setDlProgress((prev) => {
              const copy = { ...prev };
              delete copy[id];
              return copy;
            });
            setActiveDownloadsMeta((prev) => {
              const copy = { ...prev };
              delete copy[id];
              return copy;
            });
          }
          if (ev?.error) {
            const ar = stateRef.current.language === 'ar';
            Alert.alert(
              'iD Music',
              ar ? `تعذّر التنزيل [المتصفح]: ${ev.error}` : `Download failed [Browser]: ${ev.error}`,
            );
          }
        }),
      );
    }
    return () => subs.forEach((sub) => sub?.remove?.());
  }, []);

  // Sleep timer (JS fallback when native IDAudioEngineModule is unavailable)
  const startJsSleepFallback = useCallback((totalSecs: number) => {
    if (sleepTimerRef.current) {
      clearInterval(sleepTimerRef.current);
      sleepTimerRef.current = null;
    }
    sleepSecLeftRef.current = totalSecs;
    setSleepMinLeft(Math.ceil(totalSecs / 60));
    if (totalSecs <= 0) return;
    sleepTimerRef.current = setInterval(() => {
      if (nativeSleepActiveRef.current) return;
      const next = sleepSecLeftRef.current - 1;
      sleepSecLeftRef.current = next;
      if (next <= 0) {
        if (sleepTimerRef.current) {
          clearInterval(sleepTimerRef.current);
          sleepTimerRef.current = null;
        }
        sleepSecLeftRef.current = 0;
        setSleepMinLeft(0);
        NativeAudio.pause();
        isPlayingRef.current = false;
        setIsPlaying(false);
        return;
      }
      const nextMin = Math.ceil(next / 60);
      setSleepMinLeft((prevMin) => (prevMin !== nextMin ? nextMin : prevMin));
    }, 1000);
  }, []);

  const handleSetSleep = useCallback((minutes: number) => {
    if (minutes <= 0) {
      nativeSleepActiveRef.current = false;
      if (sleepTimerRef.current) {
        clearInterval(sleepTimerRef.current);
        sleepTimerRef.current = null;
      }
      sleepSecLeftRef.current = 0;
      setSleepMinLeft(0);
      try {
        NativeAudioEngine?.cancelSleepTimer?.();
      } catch {}
      return;
    }
    const secs = minutes * 60;
    sleepSecLeftRef.current = secs;
    setSleepMinLeft(Math.ceil(secs / 60));
    if (NativeAudioEngine?.setSleepTimer) {
      nativeSleepActiveRef.current = true;
      NativeAudioEngine.setSleepTimer(secs, 10).catch(() => {
        nativeSleepActiveRef.current = false;
        startJsSleepFallback(secs);
      });
    } else {
      nativeSleepActiveRef.current = false;
      startJsSleepFallback(secs);
    }
  }, [startJsSleepFallback]);

  // v3: NetInfo offline detection, Native Sleep Timer events, Wi-Fi Transfer auto-import, YouTube Auth status
  const prevOfflineRef = useRef<boolean | null>(null);
  useEffect(() => {
    const unsubNet = NetInfo.addEventListener((netState) => {
      const offline = netState.isConnected === false || netState.isInternetReachable === false;
      const wasOffline = prevOfflineRef.current === true;
      prevOfflineRef.current = offline;
      setIsOffline(offline);
      if (wasOffline && !offline) {
        auditOfflineLibrarySilently(true).catch(() => {});
      }
    });

    const engineSubs: any[] = [];
    if (AudioEngineEvents) {
      engineSubs.push(
        AudioEngineEvents.addListener('onSleepTimerTick', (ev: any) => {
          const rem = Math.max(0, Math.ceil(Number(ev?.remainingSeconds || 0)));
          sleepSecLeftRef.current = rem;
          const nextMin = Math.ceil(rem / 60);
          setSleepMinLeft((prevMin) => (prevMin !== nextMin ? nextMin : prevMin));
        }),
        AudioEngineEvents.addListener('onSleepTimerExpired', () => {
          nativeSleepActiveRef.current = false;
          if (sleepTimerRef.current) {
            clearInterval(sleepTimerRef.current);
            sleepTimerRef.current = null;
          }
          sleepSecLeftRef.current = 0;
          setSleepMinLeft(0);
          NativeAudio.pause();
          isPlayingRef.current = false;
          setIsPlaying(false);
        }),
      );
    }

    const wifiSubs: any[] = [];
    if (WifiTransferEvents) {
      wifiSubs.push(
        WifiTransferEvents.addListener('onWifiFileReceived', async (ev: any) => {
          const rawPath = String(ev?.path || ev?.localPath || '');
          const name = String(ev?.fileName || ev?.name || 'Wi-Fi Track');
          if (!rawPath) return;
          const ar = stateRef.current.language === 'ar';
          const isVid = /\.(mp4|mov|m4v)$/i.test(rawPath);
          let finalPath = rawPath;
          if (isVid && NativeAudioTools?.extractAudioFromVideo) {
            try {
              const ex = await NativeAudioTools.extractAudioFromVideo(rawPath, name.replace(/\.[^.]+$/, ''));
              const outPath = ex?.path || ex?.outputPath;
              if (outPath) finalPath = String(outPath);
            } catch {}
          }
          const cleaned = sanitizeDownloadedFilename(name.replace(/\.[^.]+$/, ''), '');
          const newTrack: Track = {
            id: `wifi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: cleaned.title || name,
            artist: cleaned.artist || '',
            album: 'Wi-Fi Transfer',
            duration: 0,
            genre: 'Local',
            isDownloadable: false,
            source: 'local',
            localFileName: finalPath.split('/').pop() || name,
            localPath: finalPath,
            addedAt: Date.now(),
          };
          persist((prev) => ({ ...prev, offlineTracks: [newTrack, ...prev.offlineTracks] }));
          try { NativeHaptics?.notification?.('success'); } catch {}
          showToast(ar ? `تم استلام: ${newTrack.title}` : `Received: ${newTrack.title}`);
        }),
      );
    }

    return () => {
      unsubNet?.();
      engineSubs.forEach((x) => x?.remove?.());
      wifiSubs.forEach((x) => x?.remove?.());
    };
  }, [persist, showToast]);

  // v3: Keep downloaded My Files indexed in iOS CoreSpotlight
  useEffect(() => {
    if (!NativeSystem?.indexTracksInSpotlight || state.offlineTracks.length === 0) return;
    const timer = setTimeout(() => {
      try {
        const items = state.offlineTracks.slice(0, 200).map((t) => ({
          id: t.id,
          title: cleanTrackTitle(t.title),
          artist: t.artist || '',
          album: t.album || 'ID Music',
          artworkUrl: t.artworkURL || '',
          artworkPath:
            t.artworkURL && /^file:\/\//i.test(t.artworkURL)
              ? t.artworkURL.replace(/^file:\/\//i, '')
              : '',
        }));
        NativeSystem.indexTracksInSpotlight(items).catch(() => {});
      } catch {}
    }, 2500);
    return () => clearTimeout(timer);
  }, [state.offlineTracks.length]);

  const customLyricsRef = useRef(state.customLyrics);
  customLyricsRef.current = state.customLyrics;

  // v3: Background free-provider lyrics indexer for downloaded tracks (never calls Gemini)
  useEffect(() => {
    if (!hydrated || isOffline || state.offlineTracks.length === 0) return;
    return startBackgroundLyricsIndexer(state.offlineTracks, {
      customLyrics: customLyricsRef.current,
      isOffline: () => isOffline,
      onTrackLyricsFound: () => {
        setLyricsIndexRev((n) => n + 1);
      },
    });
  }, [hydrated, isOffline, state.offlineTracks.length]);

  const hdCoverMigrationRanRef = useRef(false);
  useEffect(() => {
    if (!hydrated || isOffline || hdCoverMigrationRanRef.current || state.offlineTracks.length === 0) return;
    hdCoverMigrationRanRef.current = true;
    const timer = setTimeout(() => {
      void runBackgroundHdCoverMigration(stateRef.current.offlineTracks, {
        isOffline: () => isOffline,
        isManuallyEdited: isTrackManuallyEdited,
        onTrackCoverUpgraded: (trackId, localCoverUri) => {
          const applyCover = (x: Track) => (x.id === trackId ? { ...x, artworkURL: localCoverUri } : x);
          persist((prev) => ({
            ...prev,
            offlineTracks: prev.offlineTracks.map(applyCover),
            favorites: prev.favorites.map(applyCover),
            recentlyPlayed: prev.recentlyPlayed.map(applyCover),
            playlists: prev.playlists.map((pl) => ({ ...pl, tracks: pl.tracks.map(applyCover) })),
          }));
          setSpeedDialTracks((prev) => prev.map(applyCover));
          setQueue((prev) => {
            const next = prev.map(applyCover);
            queueRef.current = next;
            return next;
          });
          setCurrentTrack((prev) => (prev && prev.id === trackId ? { ...prev, artworkURL: localCoverUri } : prev));
          const cur = currentTrackRef.current;
          if (cur && cur.id === trackId) {
            const merged = { ...cur, artworkURL: localCoverUri };
            currentTrackRef.current = merged;
            NativeAudio.updateMeta({
              id: merged.id,
              title: cleanTrackTitle(merged.title),
              artist: merged.artist,
              album: merged.album,
              duration: merged.duration,
              artworkURL: localCoverUri,
            });
          }
          const localItem = stateRef.current.offlineTracks.find((x) => x.id === trackId);
          const rawPath = localItem?.localPath || (localItem?.localFileName && downloadsDirRef.current ? `${downloadsDirRef.current}/${localItem.localFileName}` : '');
          if (rawPath && NativeAudioTools?.writeAudioMetadata) {
            NativeAudioTools.writeAudioMetadata(rawPath.replace(/^file:\/\//i, ''), {
              title: cleanTrackTitle(localItem?.title || ''),
              artist: localItem?.artist || '',
              album: localItem?.album || '',
              artworkPath: localCoverUri.replace(/^file:\/\//i, ''),
            }).catch(() => {});
          }
        },
      });
    }, 3200);
    return () => clearTimeout(timer);
  }, [hydrated, isOffline, state.offlineTracks.length, persist]);

  // Lightweight local listening time tracker (completely separate from Cloud Sync)
  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    const iv = setInterval(() => {
      if (isPlayingRef.current && currentTrackRef.current) {
        recordListeningTick(currentTrackRef.current, 5).catch(() => {});
      }
    }, 5000);
    return () => clearInterval(iv);
  }, [isPlaying, currentTrack?.id]);

  const startDownload = useCallback((track: Track) => {
    const url = track.downloadURL || (track.isDownloadable ? track.streamURL : undefined);
    if (!url) {
      Alert.alert('iD Music', track.source === 'itunes' || track.source === 'deezer'
        ? (isRTL ? 'هذه معاينة رسمية 30 ثانية فقط.' : 'Official 30s preview only.')
        : (isRTL ? 'التنزيل المباشر معطّل لهذا المقطع من الفنان.' : 'Direct download disabled by the artist.'));
      return;
    }
    pendingDlMetaRef.current[track.id] = track;
    setDlProgress((prev) => ({ ...prev, [track.id]: 0.02 }));
    const extMatch = url.split('?')[0].match(/\.(mp3|m4a|wav|flac|aac)$/i);
    NativeStorage.downloadTrack(track.id, url, extMatch ? extMatch[1].toLowerCase() : 'mp3');
  }, [isRTL]);

  const toggleFavorite = useCallback((track: Track) => {
    triggerTapHaptic();
    const ar = stateRef.current.language === 'ar';
    const exists = stateRef.current.favorites.some((x) => x.id === track.id);
    persist((prev) => {
      const has = prev.favorites.some((x) => x.id === track.id);
      return {
        ...prev,
        favorites: has ? prev.favorites.filter((x) => x.id !== track.id) : [track, ...prev.favorites],
      };
    });
    showToast(
      exists
        ? (ar ? 'تمت الإزالة من المفضلة' : 'Removed from Favorites')
        : (ar ? 'تمت الإضافة إلى المفضلة' : 'Added to Favorites'),
    );
  }, [persist, showToast]);

  const recordSearchQuery = useCallback(
    (rawQuery: string) => {
      const q = (rawQuery || '').trim();
      if (q.length < 2) return;
      persist((prev) => ({
        ...prev,
        recentSearches: [q, ...prev.recentSearches.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 20),
      }));
    },
    [persist],
  );

  const recordSearchResultTap = useCallback(
    (track: Track, activeQuery?: string) => {
      const q = (activeQuery || '').trim();
      persist((prev) => {
        const nextQueries =
          q.length >= 2
            ? [q, ...prev.recentSearches.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 20)
            : prev.recentSearches;
        const prevTracks = prev.recentSearchTracks || [];
        const nextTracks = [track, ...prevTracks.filter((x) => x.id !== track.id)].slice(0, 15);
        return {
          ...prev,
          recentSearches: nextQueries,
          recentSearchTracks: nextTracks,
        };
      });
    },
    [persist],
  );

  const formatYtSearchError = useCallback((err?: string): string | null => {
    if (!err) return null;
    if (/429|too many requests|rate limit/i.test(err)) {
      return stateRef.current.language === 'ar'
        ? 'تم الوصول للحد المؤقت لبحث YouTube (429). انتظر لحظة ثم أعد المحاولة — النتائج الأخرى متاحة بالأسفل.'
        : 'YouTube search is temporarily rate-limited (429). Please retry in a moment — other results are shown below.';
    }
    return err;
  }, []);

  const runSearch = useCallback(async (qOverride?: string, _fOverride?: SearchFilter, saveHistory = true) => {
    const q = (qOverride ?? query).trim();
    if (!q) return;
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
    }
    const ac = new AbortController();
    searchAbortRef.current = ac;
    const tok = ++searchTokenRef.current;
    setHasSearched(true);
    setSearching(true);
    setYtSearchErr(null);
    setSearchResults([]);
    if (saveHistory) {
      recordSearchQuery(q);
    }

    const res = await searchYouTubeMusicAPI(q, 20, { signal: ac.signal });
    if (searchTokenRef.current !== tok) return;
    if (res.error) setYtSearchErr(formatYtSearchError(res.error));
    setSearchResults(res.tracks);
    setSearching(false);
  }, [formatYtSearchError, persist, query]);

  const openPlaylist = useCallback(async (pl: Playlist) => {
    setActivePlaylist(pl);
    if (!pl.isRemote) {
      setActivePlaylistTracks(pl.tracks);
      return;
    }
    setActivePlaylistTracks([]);
    setLoadingPlaylist(true);
    InteractionManager.runAfterInteractions(async () => {
      try {
        const items = pl.id.startsWith('audius-pl-')
          ? await fetchAudiusPlaylistTracks(pl.id)
          : await fetchArchiveAlbumTracks(pl.id);
        setActivePlaylistTracks(items);
      } finally {
        setLoadingPlaylist(false);
      }
    });
  }, []);

  const triedEnrichRef = useRef<Set<string>>(new Set());

  const enrichLocalBatch = useCallback(async (tracks: Track[]): Promise<Record<string, Partial<Track>>> => {
    const persistedAttempted = await loadEnrichAttemptedIds();
    const candidates = tracks.filter(
      (t) =>
        t.source === 'local' &&
        !isTaglessUUIDTrack(t) &&
        (!t.artworkURL || isPlaceholderArtist(t.artist) || hasMessyDownloadedTitle(t.title)) &&
        !triedEnrichRef.current.has(t.id) &&
        !persistedAttempted.has(t.id),
    );
    if (candidates.length === 0) return {};

    const patchMap: Record<string, Partial<Track>> = {};
    for (const tr of candidates.slice(0, 10)) {
      triedEnrichRef.current.add(tr.id);
      let transientFail = false;
      const patch = await enrichLocalTrack(tr, () => {
        transientFail = true;
      });
      if (!transientFail) {
        persistedAttempted.add(tr.id);
      }
      if (patch) patchMap[tr.id] = patch;
    }
    await saveEnrichAttemptedIds(persistedAttempted);
    const ids = Object.keys(patchMap);
    if (ids.length === 0) return {};

    persist((prev) => ({
      ...prev,
      offlineTracks: prev.offlineTracks.map((x) => (patchMap[x.id] ? { ...x, ...patchMap[x.id] } : x)),
      favorites: prev.favorites.map((x) => (patchMap[x.id] ? { ...x, ...patchMap[x.id] } : x)),
      recentlyPlayed: prev.recentlyPlayed.map((x) => (patchMap[x.id] ? { ...x, ...patchMap[x.id] } : x)),
    }));
    setQueue((prev) => {
      const next = prev.map((x) => (patchMap[x.id] ? { ...x, ...patchMap[x.id] } : x));
      queueRef.current = next;
      return next;
    });
    setCurrentTrack((prev) => (prev && patchMap[prev.id] ? { ...prev, ...patchMap[prev.id] } : prev));
    const cur = currentTrackRef.current;
    if (cur && patchMap[cur.id]) {
      const merged = { ...cur, ...patchMap[cur.id] };
      currentTrackRef.current = merged;
      NativeAudio.updateMeta({
        id: merged.id,
        title: cleanTrackTitle(merged.title),
        artist: merged.artist,
        album: merged.album,
        duration: merged.duration,
        artworkURL: merged.artworkURL || '',
      });
    }
    // Also pre-fetch synced lyrics for any track whose title/artist was just enriched
    for (const tr of candidates) {
      const p = patchMap[tr.id];
      if (p && (p.title || p.artist)) {
        const merged = { ...tr, ...p };
        fetchSyncedLyrics(merged).catch(() => {});
      }
    }
    return patchMap;
  }, [persist]);

  useEffect(() => {
    enrichLocalBatchRef.current = async (tracks: Track[]) => {
      await enrichLocalBatch(tracks);
    };
  }, [enrichLocalBatch]);

  const handleImportFiles = async () => {
    try { NativeHaptics?.selection?.(); } catch {}
    let imported: any[] = [];
    let pickerHandled = false;
    if (NativeMediaPicker?.pickAudioAndVideoFiles) {
      try {
        pickerHandled = true;
        const picked = await NativeMediaPicker.pickAudioAndVideoFiles(true);
        const list = Array.isArray(picked) ? picked : Array.isArray(picked?.files) ? picked.files : [];
        for (const f of list) {
          const rawPath = String(f?.path || f?.localPath || f?.uri || '');
          const name = String(f?.fileName || f?.name || f?.title || 'Audio');
          if (!rawPath) continue;
          const isVid = Boolean(f?.isVideo) || /\.(mp4|mov|m4v)$/i.test(rawPath);
          let finalPath = rawPath;
          let finalName = name;
          if (isVid && NativeAudioTools?.extractAudioFromVideo) {
            try {
              const ex = await NativeAudioTools.extractAudioFromVideo(rawPath, name.replace(/\.[^.]+$/, ''));
              const outPath = ex?.path || ex?.outputPath;
              if (outPath) {
                finalPath = String(outPath);
                finalName = finalPath.split('/').pop() || `${name}.m4a`;
              }
            } catch {}
          }
          let embTitle = typeof f?.title === 'string' ? f.title.trim() : '';
          let embArtist = typeof f?.artist === 'string' ? f.artist.trim() : '';
          let embAlbum = typeof f?.album === 'string' ? f.album.trim() : '';
          let embDur = Number(f?.duration || 0);
          let embArtwork = '';
          if (NativeAudioTools?.extractAudioMetadata) {
            try {
              const meta: any = await NativeAudioTools.extractAudioMetadata(finalPath);
              if (meta) {
                if (typeof meta.title === 'string' && meta.title.trim()) embTitle = meta.title.trim();
                if (typeof meta.artist === 'string' && meta.artist.trim()) embArtist = meta.artist.trim();
                if (typeof meta.album === 'string' && meta.album.trim()) embAlbum = meta.album.trim();
                if (Number(meta.duration) > 0) embDur = Number(meta.duration);
                if (typeof meta.artworkPath === 'string' && meta.artworkPath.trim()) {
                  const ap = meta.artworkPath.trim();
                  embArtwork = ap.startsWith('file://') ? ap : `file://${ap}`;
                }
              }
            } catch {}
          }
          imported.push({
            id: f?.id || `imp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            title: embTitle || finalName.replace(/\.[^.]+$/, ''),
            artist: embArtist,
            album: embAlbum || 'Imported',
            duration: embDur,
            artworkURL: embArtwork || undefined,
            localFileName: finalPath.split('/').pop() || finalName,
            localPath: finalPath,
          });
        }
      } catch {
        imported = [];
        pickerHandled = false;
      }
    }
    // Only fall back to the legacy picker when the new picker is unavailable or crashed (never after a user cancel)
    if (imported.length === 0 && !pickerHandled) {
      imported = await NativeStorage.importAudioFiles();
    }
    if (imported.length > 0) {
      const tracks: Track[] = imported.map((x) => {
        const cleaned = sanitizeDownloadedFilename(String(x.title || 'Audio'), String(x.artist || ''));
        return {
          id: x.id,
          title: cleaned.title || x.title,
          artist: cleaned.artist || (isPlaceholderArtist(x.artist) ? '' : x.artist),
          album: x.album || 'Imported',
          duration: Number(x.duration || 0),
          artworkURL: x.artworkURL || undefined,
          genre: 'Local',
          isDownloadable: false,
          source: 'local',
          localFileName: x.localFileName,
          localPath: x.localPath,
          addedAt: Date.now(),
        };
      });
      persist((prev) => ({ ...prev, offlineTracks: [...tracks, ...prev.offlineTracks] }));
      setStorageBytes(await NativeStorage.getStorageUsage());

      const namedTracks = tracks.filter((t) => !isTaglessUUIDTrack(t));
      if (namedTracks.length > 0) {
        enrichLocalBatch(namedTracks)
          .then((patchMap) => {
            for (const tr of namedTracks) {
              const merged = patchMap[tr.id] ? { ...tr, ...patchMap[tr.id] } : tr;
              fetchSyncedLyrics(merged).catch(() => {});
            }
          })
          .catch(() => {});
      }

      // Zero-touch: NEVER pop up "Track Missing Name" modal; auto-identify, cache cover/tags, and fetch lyrics
      enqueueAutoEnrich(tracks);
    }
  };

  // Also enrich already-imported/downloaded local tracks missing original artwork or real artist (deferred after boot)
  useEffect(() => {
    if (!hydrated) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const task = InteractionManager.runAfterInteractions(() => {
      timer = setTimeout(() => {
        if (stateRef.current.offlineTracks.length > 0) {
          enrichLocalBatch(stateRef.current.offlineTracks);
        }
      }, 1600);
    });
    return () => {
      task.cancel();
      if (timer) clearTimeout(timer);
    };
  }, [hydrated, enrichLocalBatch]);

  const handleCheckOTA = async () => {
    setOtaChecking(true);
    setOtaMsg(null);
    const [res, meta] = await Promise.all([
      NativeOTA.checkForUpdate(''),
      fetchLiveOTAManifestMeta(otaInfo?.manifestURL),
    ]);
    setOtaChecking(false);
    if (meta) setLiveManifestMeta(meta);
    if (res?.available) {
      setOtaUpdate(res);
    } else if (res?.error) {
      setOtaMsg(res.error);
    } else {
      setOtaMsg(s.upToDate);
    }
  };

  const handleInstallOTA = async () => {
    if (!otaUpdate) return;
    setOtaInstalling(true);
    try {
      await NativeOTA.downloadAndInstall(otaUpdate);
      setOtaInstalling(false);
      setOtaUpdate(null);
      NativeOTA.reloadApp();
    } catch (e: any) {
      setOtaInstalling(false);
      Alert.alert('OTA Error', e?.message || 'Could not install update');
    }
  };

  const allLibraryTracks = useMemo(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const t of [
      ...state.offlineTracks,
      ...(state.syncedLibraryTracks || []),
      ...state.favorites,
      ...state.playlists.flatMap((p) => p.tracks),
    ]) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
    }
    return out;
  }, [state.favorites, state.offlineTracks, state.playlists, state.syncedLibraryTracks]);

  const favoriteIdSet = useMemo(() => new Set(state.favorites.map((x) => x.id)), [state.favorites]);
  const selectedIdSet = useMemo(
    () => (filesSelectMode ? new Set(selectedFileIds) : null),
    [filesSelectMode, selectedFileIds],
  );
  const isFav = useCallback((id: string) => favoriteIdSet.has(id), [favoriteIdSet]);
  const visibleSpeedDialTracks = useMemo(
    () =>
      speedDialTracks.filter((t) => {
        const ytId = extractYTIdFromTrack(t);
        return !hiddenHomeIds.includes(t.id) && (!ytId || !hiddenHomeIds.includes(ytId));
      }),
    [speedDialTracks, hiddenHomeIds],
  );
  const visibleRecent = useMemo(
    () =>
      dedupeTracksByIdentity(state.recentlyPlayed, true)
        .filter((t) => {
          const ytId = extractYTIdFromTrack(t);
          return !hiddenHomeIds.includes(t.id) && (!ytId || !hiddenHomeIds.includes(ytId));
        })
        .slice(0, 12),
    [state.recentlyPlayed, hiddenHomeIds],
  );
  const downloadedShelfTracks = useMemo(() => state.offlineTracks.slice(0, 12), [state.offlineTracks]);
  const topPicksTracks = useMemo(() => trendingTracks.slice(0, 8), [trendingTracks]);
  const trendingShelfTracks = useMemo(() => trendingTracks.slice(0, 12), [trendingTracks]);
  const sortLibraryList = useCallback(
    (list: Track[]) =>
      [...list].sort((a, b) => {
        if (librarySortKey === 'name') {
          return cleanTrackTitle(a.title).localeCompare(cleanTrackTitle(b.title));
        }
        if (librarySortKey === 'duration') {
          return (b.duration || 0) - (a.duration || 0);
        }
        return (b.addedAt || 0) - (a.addedAt || 0);
      }),
    [librarySortKey],
  );
  const sortedDownloadedTracks = useMemo(
    () => sortLibraryList(state.offlineTracks),
    [sortLibraryList, state.offlineTracks],
  );
  const sortedFavoriteTracks = useMemo(
    () => sortLibraryList(state.favorites),
    [sortLibraryList, state.favorites],
  );
  const sortedAllLibraryTracks = useMemo(
    () => sortLibraryList(allLibraryTracks),
    [sortLibraryList, allLibraryTracks],
  );
  const librarySortedTracks = useMemo(() => {
    const effectiveSec = librarySection === 'menu' ? getDefaultLibraryTab() : librarySection;
    if (effectiveSec === 'downloaded') return sortedDownloadedTracks;
    if (effectiveSec === 'favorites') return sortedFavoriteTracks;
    return sortedAllLibraryTracks;
  }, [librarySection, getDefaultLibraryTab, sortedDownloadedTracks, sortedFavoriteTracks, sortedAllLibraryTracks]);
  const downloadedIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const x of state.offlineTracks) {
      if (x.localPath || x.localFileName) {
        if (x.id) set.add(x.id);
        if (x.youtubeVideoId) {
          set.add(x.youtubeVideoId);
          set.add(`yt-${x.youtubeVideoId}`);
        }
      }
    }
    return set;
  }, [state.offlineTracks]);
  const isDl = useCallback((id: string) => downloadedIdSet.has(id), [downloadedIdSet]);
  const [resumeTick, setResumeTick] = useState(0);
  const offlineIndex = useMemo(() => {
    const valid = state.offlineTracks.filter((x) => Boolean(x.localFileName || x.localPath));
    return valid.map((x) => {
      const xt = normMatchStr(cleanTrackTitle(x.title));
      const xa = normMatchStr(x.artist).replace(/\s*\btopic\b$/i, '').trim();
      const xaGeneric = isGenericArtistName(xa);
      const xCombined = normMatchStr(`${cleanTrackTitle(x.title)} ${xaGeneric ? '' : xa}`);
      return {
        track: x,
        ytId: extractYTIdFromTrack(x),
        extUrl: (x.externalURL || x.downloadURL || '').trim(),
        normTitle: xt,
        normArtist: xa,
        isGenericArtist: xaGeneric,
        normCombined: xCombined,
        tokens: xCombined.split(' ').filter((w) => w.length >= 2),
        duration: x.duration,
      };
    });
  }, [state.offlineTracks]);

  const offlineLookupMaps = useMemo(() => {
    const byId = new Map<string, Track>();
    const byYtId = new Map<string, Track>();
    const byLocalFileName = new Map<string, Track>();
    const byLocalPath = new Map<string, Track>();
    const byExtUrl = new Map<string, Track>();
    const byNormTitleArtist = new Map<string, Track>();
    for (const entry of offlineIndex) {
      const x = entry.track;
      if (x.id && !byId.has(x.id)) byId.set(x.id, x);
      if (entry.ytId && !byYtId.has(entry.ytId)) byYtId.set(entry.ytId, x);
      if (x.youtubeVideoId && !byYtId.has(x.youtubeVideoId)) byYtId.set(x.youtubeVideoId, x);
      if (x.localFileName && !byLocalFileName.has(x.localFileName)) byLocalFileName.set(x.localFileName, x);
      if (x.localPath && !byLocalPath.has(x.localPath)) byLocalPath.set(x.localPath, x);
      if (entry.extUrl && !byExtUrl.has(entry.extUrl)) byExtUrl.set(entry.extUrl, x);
      if (entry.normTitle) {
        const key = `${entry.normTitle}|${entry.normArtist || ''}`;
        if (!byNormTitleArtist.has(key)) byNormTitleArtist.set(key, x);
      }
    }
    return { byId, byYtId, byLocalFileName, byLocalPath, byExtUrl, byNormTitleArtist };
  }, [offlineIndex]);
  offlineIndexRef.current = offlineIndex;
  offlineLookupMapsRef.current = offlineLookupMaps;

  const isTrackDownloadedCache = useMemo(
    () => new Map<string, boolean>(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [downloadedIdSet, offlineIndex, resumeTick],
  );

  const isTrackDownloaded = useCallback(
    (t: Track | null | undefined): boolean => {
      if (!t) return false;
      if (t.localPath || t.localFileName) return true;
      if (t.id) {
        const cached = isTrackDownloadedCache.get(t.id);
        if (cached !== undefined) return cached;
      }
      let result = false;
      if (downloadedIdSet.has(t.id)) {
        result = true;
      } else if (t.youtubeVideoId && (downloadedIdSet.has(t.youtubeVideoId) || downloadedIdSet.has(`yt-${t.youtubeVideoId}`))) {
        result = true;
      } else if (offlineIndex.length > 0) {
        const tYt = extractYTIdFromTrack(t);
        const tExt = (t.externalURL || t.downloadURL || '').trim();
        if (
          offlineIndex.some(
            (entry) =>
              entry.track.id === t.id ||
              (tYt && entry.ytId && tYt === entry.ytId) ||
              (tExt && entry.extUrl && tExt === entry.extUrl),
          )
        ) {
          result = true;
        } else {
          const tt = normMatchStr(cleanTrackTitle(t.title));
          const ta = normMatchStr(t.artist).replace(/\s*\btopic\b$/i, '').trim();
          const taGeneric = isGenericArtistName(ta);
          const tCombined = normMatchStr(`${cleanTrackTitle(t.title)} ${taGeneric ? '' : ta}`);
          const tAllTokens = new Set(tCombined.split(' ').filter((w) => w.length >= 2));

          result = offlineIndex.some((entry) => {
            const bothDur = t.duration > 20 && entry.duration > 20;
            const durWithin3s = !bothDur || Math.abs(t.duration - entry.duration) <= 3;
            const durPlausible = !bothDur || Math.abs(t.duration - entry.duration) <= 15;
            const artistMatch =
              !taGeneric &&
              !entry.isGenericArtist &&
              (entry.normArtist === ta ||
                (entry.normArtist.length >= 4 && ta.length >= 4 && (entry.normArtist.includes(ta) || ta.includes(entry.normArtist))));
            const titleMatch =
              Boolean(tt && entry.normTitle) &&
              (tt === entry.normTitle ||
                (tt.length >= 4 && entry.normTitle.length >= 4 && (entry.normTitle.includes(tt) || tt.includes(entry.normTitle))));
            if (artistMatch && titleMatch && durPlausible) return true;
            if (artistMatch && bothDur && Math.abs(t.duration - entry.duration) <= 3) return true;
            if (tCombined.length >= 6 && entry.normCombined.length >= 6 && tCombined === entry.normCombined && durWithin3s) {
              return true;
            }
            if (!entry.isGenericArtist && entry.normTitle.length >= 3 && entry.normArtist.length >= 3 && durPlausible) {
              if (entry.tokens.length >= 2 && entry.tokens.every((tok) => tAllTokens.has(tok))) return true;
            }
            if (tt.length >= 4 && entry.normTitle.length >= 4 && tt === entry.normTitle && (taGeneric || entry.isGenericArtist) && durWithin3s) {
              return true;
            }
            return false;
          });
        }
      }
      if (t.id) isTrackDownloadedCache.set(t.id, result);
      return result;
    },
    [downloadedIdSet, offlineIndex, isTrackDownloadedCache],
  );
  isTrackDownloadedRef.current = isTrackDownloaded;
  const [copiedTrackId, setCopiedTrackId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleCopyLink = useCallback((tr: Track) => {
    const url = tr.externalURL || (tr.youtubeVideoId ? `https://www.youtube.com/watch?v=${tr.youtubeVideoId}` : '');
    if (!url) return;
    try {
      Clipboard.setString(url);
    } catch {}
    setCopiedTrackId(tr.id);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedTrackId(null), 1800);
  }, []);

  const confirmDeleteOfflineTrack = useCallback((tr: Track) => {
    const ar = stateRef.current.language === 'ar';
    const title = cleanTrackTitle(tr.title);
    Alert.alert(
      ar ? 'حذف الأغنية نهائياً؟' : 'Delete Song Permanently?',
      ar
        ? `سيتم حذف «${title}» نهائياً من المكتبة والرئيسية والمفضلة وجميع الأجهزة.`
        : `"${title}" will be permanently deleted from your library, Home, and all synced devices.`,
      [
        { text: ar ? 'إلغاء' : 'Cancel', style: 'cancel' },
        {
          text: ar ? 'حذف' : 'Delete',
          style: 'destructive',
          onPress: async () => {
            const uid = cloudSessionRef.current?.uid || null;
            const now = Date.now();
            const isMatch = (x: Track) =>
              x.id === tr.id ||
              (Boolean(tr.localFileName) && x.localFileName === tr.localFileName) ||
              tracksMatchByIdentity(x, tr);

            // Delete local file(s) if present
            if (tr.localFileName) {
              await NativeStorage.deleteFile(tr.localFileName).catch(() => {});
            }
            for (const off of stateRef.current.offlineTracks || []) {
              if (off.localFileName && isMatch(off) && off.localFileName !== tr.localFileName) {
                await NativeStorage.deleteFile(off.localFileName).catch(() => {});
              }
            }

            // Record permanent deletion tombstones across deletedTracks, removedRecentlyPlayed, and hiddenHomeIds
            const nextDeleted = { ...(deletedTracksRef.current || {}) };
            const nextRemovedRecent = { ...(removedRecentlyPlayedRef.current || {}) };
            for (const k of getTrackCanonicalKeys(tr)) {
              nextDeleted[k] = now;
              nextRemovedRecent[k] = now;
            }
            saveDeletedTracks(nextDeleted, uid);
            saveRemovedRecentlyPlayed(nextRemovedRecent, uid);

            const ytId = extractYTIdFromTrack(tr);
            const keysToHide = [tr.id, ...(ytId ? [ytId] : [])].filter(Boolean);
            setHiddenHomeIds((prev) => {
              const nextHidden = Array.from(new Set([...prev, ...keysToHide]));
              hiddenHomeIdsRef.current = nextHidden;
              saveHiddenHomeIds(nextHidden, uid);
              return nextHidden;
            });

            // Remove from Speed Dial & Pins
            const nextPins = (pinnedTracksRef.current || []).filter((x) => !isMatch(x));
            pinnedTracksRef.current = nextPins;
            setPinnedTracks(nextPins);
            try { FastKV.set(PINNED_TS_KEY, String(now)); } catch {}
            savePinnedTracks(nextPins, uid).catch(() => {});
            setSpeedDialTracks((prev) => prev.filter((x) => !isMatch(x)));

            // Remove from all persisted lists
            persist((prev) => ({
              ...prev,
              offlineTracks: prev.offlineTracks.filter((x) => !isMatch(x)),
              syncedLibraryTracks: (prev.syncedLibraryTracks || []).filter((x) => !isMatch(x)),
              recentlyPlayed: prev.recentlyPlayed.filter((x) => !isMatch(x)),
              favorites: prev.favorites.filter((x) => !isMatch(x)),
              recentSearchTracks: (prev.recentSearchTracks || []).filter((x) => !isMatch(x)),
              playlists: prev.playlists.map((pl) => ({ ...pl, tracks: pl.tracks.filter((x) => !isMatch(x)) })),
            }));

            if (currentTrackRef.current && isMatch(currentTrackRef.current)) {
              if (queueRef.current.length > 1) {
                playNextRef.current?.();
              } else {
                NativeAudio.pause();
                isPlayingRef.current = false;
                setIsPlaying(false);
                currentTrackRef.current = null;
                setCurrentTrack(null);
              }
            }
            setStorageBytes(await NativeStorage.getStorageUsage());
            showToast(ar ? 'تم حذف الأغنية نهائياً' : 'Permanently deleted');
          },
        },
      ],
    );
  }, [persist, saveDeletedTracks, saveRemovedRecentlyPlayed, showToast]);
  confirmDeleteRef.current = confirmDeleteOfflineTrack;

  const openTrackMenu = useCallback((tr: Track) => {
    dismissAllInputs();
    triggerTapHaptic();
    setContextMenuFromHome(false);
    setContextMenuFromRecent(false);
    setContextMenuMode('menu');
    setContextMenuTrack(resolveTrack(tr));
  }, [resolveTrack]);

  const openHomeTrackMenu = useCallback((tr: Track, fromRecent = false) => {
    dismissAllInputs();
    triggerTapHaptic();
    setContextMenuFromHome(true);
    setContextMenuFromRecent(Boolean(fromRecent));
    setContextMenuMode('menu');
    setContextMenuTrack(resolveTrack(tr));
  }, [resolveTrack]);

  const removeFromRecentlyPlayed = useCallback((tr: Track) => {
    const uid = cloudSessionRef.current?.uid || null;
    const now = Date.now();
    try { NativeHaptics?.impact?.('light'); } catch {}
    try {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    } catch {}
    setContextMenuTrack(null);

    const prevRecent = stateRef.current.recentlyPlayed || [];
    const removedItems = prevRecent.filter((x) => tracksMatchByIdentity(x, tr));
    const keysToTombstone = new Set<string>(getTrackCanonicalKeys(tr));
    for (const item of removedItems) {
      for (const k of getTrackCanonicalKeys(item)) keysToTombstone.add(k);
    }

    const prevTombstones = { ...(removedRecentlyPlayedRef.current || {}) };
    const nextTombstones = { ...prevTombstones };
    keysToTombstone.forEach((k) => {
      nextTombstones[k] = now;
    });
    saveRemovedRecentlyPlayed(nextTombstones, uid);

    persist((prev) => ({
      ...prev,
      recentlyPlayed: prev.recentlyPlayed.filter((x) => !tracksMatchByIdentity(x, tr)),
    }));
    scheduleCloudPush();

    showToast(isRTL ? 'تمت الإزالة من المشغّلة مؤخراً' : 'Removed from Recently Played', {
      label: isRTL ? 'تراجع' : 'Undo',
      onPress: () => {
        try {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        } catch {}
        saveRemovedRecentlyPlayed(prevTombstones, uid);
        persist((prev) => ({
          ...prev,
          recentlyPlayed: dedupeTracksByIdentity(
            [...(removedItems.length > 0 ? removedItems : [tr]), ...prev.recentlyPlayed],
            true,
          ).slice(0, 60),
        }));
        scheduleCloudPush();
      },
    });
  }, [isRTL, persist, saveRemovedRecentlyPlayed, scheduleCloudPush, showToast]);

  const handleRemoveFromHome = useCallback((tr: Track) => {
    const uid = cloudSessionRef.current?.uid || null;
    const ytId = extractYTIdFromTrack(tr);
    const keysToHide = [tr.id, ...(ytId ? [ytId] : [])].filter(Boolean);
    try { NativeHaptics?.impact?.('light'); } catch {}
    try {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    } catch {}
    setContextMenuTrack(null);
    setHiddenHomeIds((prev) => {
      const next = Array.from(new Set([...prev, ...keysToHide]));
      hiddenHomeIdsRef.current = next;
      saveHiddenHomeIds(next, uid);
      return next;
    });
    scheduleCloudPush();
    showToast(isRTL ? 'تمت الإزالة من الرئيسية' : 'Removed from Home', {
      label: isRTL ? 'تراجع' : 'Undo',
      onPress: () => {
        try {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        } catch {}
        const removeSet = new Set(keysToHide);
        setHiddenHomeIds((prev) => {
          const restored = prev.filter((id) => !removeSet.has(id));
          hiddenHomeIdsRef.current = restored;
          saveHiddenHomeIds(restored, uid);
          return restored;
        });
        scheduleCloudPush();
      },
    });
  }, [isRTL, scheduleCloudPush, showToast]);

  const openTrackEdit = useCallback((tr: Track) => {
    const resolved = resolveTrack(tr);
    setEditTitleDraft(cleanTrackTitle(resolved.title || ''));
    setEditArtistDraft(resolved.artist || '');
    setEditArtworkDraft(resolved.artworkURL || '');
    setEditSearchingCover(false);
    setContextMenuMode('edit');
    setContextMenuTrack(resolved);
  }, [resolveTrack]);

  const handlePlayNext = useCallback((tr: Track) => {
    const resolved = resolveTrack(tr);
    const ar = stateRef.current.language === 'ar';
    triggerTapHaptic();
    if (activeYTTrackRef.current) {
      if (activeYTTrackRef.current.id === resolved.id) {
        showToast(ar ? 'الأغنية قيد التشغيل حالياً' : 'Already playing');
        return;
      }
      if (resolved.youtubeVideoId || resolved.source === 'youtube') {
        setYtUpNextQueue((prev) => [resolved, ...prev.filter((x) => x.id !== resolved.id && x.youtubeVideoId !== resolved.youtubeVideoId)]);
        showToast(ar ? 'سيتم تشغيلها تالياً' : 'Playing Next');
        return;
      }
    }
    if (!currentTrackRef.current || queueRef.current.length === 0) {
      playTrack(resolved, [resolved]);
      return;
    }
    const nextQueue = [...queueRef.current];
    let curIdx = idxRef.current;
    if (nextQueue[curIdx]?.id === resolved.id) {
      showToast(ar ? 'الأغنية قيد التشغيل حالياً' : 'Already playing');
      return;
    }
    const existingIdx = nextQueue.findIndex((x) => x.id === resolved.id);
    if (existingIdx >= 0) {
      nextQueue.splice(existingIdx, 1);
      if (existingIdx < curIdx) curIdx -= 1;
    }
    const insertAt = Math.min(curIdx + 1, nextQueue.length);
    nextQueue.splice(insertAt, 0, resolved);
    queueRef.current = nextQueue;
    idxRef.current = curIdx;
    setQueue(nextQueue);
    setCurrentIndex(curIdx);
    showToast(ar ? 'سيتم تشغيلها تالياً' : 'Playing Next');
  }, [playTrack, resolveTrack, showToast]);

  const handleShareTrack = useCallback(async (tr: Track) => {
    const resolved = resolveTrack(tr);
    const title = cleanTrackTitle(resolved.title);
    const ar = stateRef.current.language === 'ar';

    let rawLocalPath = resolved.localPath || '';
    if (resolved.localFileName) {
      let cleanDir = downloadsDirRef.current;
      if (!cleanDir) {
        const fetched = await NativeStorage.getDownloadsPath();
        cleanDir = (fetched || '').replace(/\/+$/, '');
        if (cleanDir) downloadsDirRef.current = cleanDir;
      }
      if (cleanDir) {
        rawLocalPath = `${cleanDir}/${resolved.localFileName}`;
      }
    }

    if (rawLocalPath) {
      try { NativeHaptics?.selection?.(); } catch {}
      try {
        const stripped = rawLocalPath.replace(/^file:\/\//i, '');
        const normalized = stripped.startsWith('/') ? stripped : `/${stripped}`;
        const localFileUrl = `file://${encodeURI(normalized)}`;
        if (NativeShare?.shareAudioWithTitle) {
          if (NativeAudioTools?.writeAudioMetadata) {
            try {
              const artPath = resolved.artworkURL?.startsWith('file://')
                ? resolved.artworkURL.replace(/^file:\/\//i, '')
                : undefined;
              await NativeAudioTools.writeAudioMetadata(normalized, {
                title,
                artist: resolved.artist || '',
                album: resolved.album || '',
                artworkPath: artPath,
              });
            } catch {}
          }
          try {
            await NativeShare.shareAudioWithTitle(normalized, title, resolved.artist || '');
            return;
          } catch {
            // Fallback to standard RN Share sheet (e.g., for video files or non-audio paths)
          }
        }
        await Share.share({ url: localFileUrl, title });
      } catch {
        showToast(
          ar
            ? 'تعذّرت مشاركة الملف من الجهاز'
            : 'Could not share file from device',
        );
      }
      return;
    }

    const shareLink =
      resolved.externalURL ||
      (resolved.youtubeVideoId ? `https://www.youtube.com/watch?v=${resolved.youtubeVideoId}` : '') ||
      resolved.downloadURL ||
      resolved.streamURL ||
      '';
    const fallbackText = resolved.artist ? `${title} — ${resolved.artist}` : title;
    try {
      await Share.share(
        shareLink
          ? {
              url: shareLink,
              message: `${fallbackText}\n${shareLink}`,
              title,
            }
          : {
              message: fallbackText,
              title,
            },
      );
    } catch {
      showToast(ar ? 'تعذّرت المشاركة' : 'Could not share track');
    }
  }, [resolveTrack, showToast]);
  shareTrackFnRef.current = handleShareTrack;

  useEffect(() => {
    if (tab !== 'library' || librarySection === 'menu' || librarySection === 'playlists') {
      if (filesSelectMode) {
        setFilesSelectMode(false);
        setSelectedFileIds([]);
      }
    }
  }, [tab, librarySection, filesSelectMode]);

  useEffect(() => {
    if (!filesSelectMode) return;
    const validIds = new Set([
      ...state.offlineTracks.map((x) => x.id),
      ...state.favorites.map((x) => x.id),
      ...state.recentlyPlayed.map((x) => x.id),
    ]);
    setSelectedFileIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [state.offlineTracks, state.favorites, state.recentlyPlayed, filesSelectMode]);

  const handleToggleSelectFile = useCallback((trackId: string) => {
    setSelectedFileIds((prev) =>
      prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [...prev, trackId],
    );
  }, []);

  const handleSelectAllVisibleFiles = useCallback((visibleIds: string[]) => {
    setSelectedFileIds((prev) => {
      const prevSet = new Set(prev);
      const allSelected = visibleIds.length > 0 && visibleIds.every((id) => prevSet.has(id));
      if (allSelected) {
        const visSet = new Set(visibleIds);
        return prev.filter((id) => !visSet.has(id));
      }
      const merged = new Set(prev);
      visibleIds.forEach((id) => merged.add(id));
      return Array.from(merged);
    });
  }, []);

  const handleCancelFilesSelectMode = useCallback(() => {
    setFilesSelectMode(false);
    setSelectedFileIds([]);
  }, []);

  const handleBatchShareFiles = useCallback(async () => {
    const ar = stateRef.current.language === 'ar';
    const idSet = new Set(selectedFileIds);
    const targets = allLibraryTracks.filter((x) => idSet.has(x.id));
    if (targets.length === 0) return;

    let cleanDir = downloadsDirRef.current;
    if (!cleanDir) {
      const fetched = await NativeStorage.getDownloadsPath();
      cleanDir = (fetched || '').replace(/\/+$/, '');
      if (cleanDir) downloadsDirRef.current = cleanDir;
    }

    const fileEntries: Array<{ track: Track; path: string; url: string; title: string; artist: string }> = [];
    const linkEntries: Array<{ title: string; artist: string; url: string }> = [];
    for (const tr of targets) {
      let rawLocalPath = tr.localPath || '';
      if (tr.localFileName && cleanDir) {
        rawLocalPath = `${cleanDir}/${tr.localFileName}`;
      }
      if (rawLocalPath) {
        const stripped = rawLocalPath.replace(/^file:\/\//i, '');
        const normalized = stripped.startsWith('/') ? stripped : `/${stripped}`;
        fileEntries.push({
          track: tr,
          path: normalized,
          url: `file://${encodeURI(normalized)}`,
          title: cleanTrackTitle(tr.title),
          artist: tr.artist || '',
        });
      } else {
        const shareUrl =
          tr.externalURL ||
          (tr.youtubeVideoId ? `https://www.youtube.com/watch?v=${tr.youtubeVideoId}` : tr.downloadURL || tr.streamURL || '');
        linkEntries.push({
          title: cleanTrackTitle(tr.title),
          artist: tr.artist || '',
          url: shareUrl,
        });
      }
    }

    if (fileEntries.length === 0 && linkEntries.length === 0) {
      Alert.alert(
        'iD Music',
        ar
          ? 'لم يتم العثور على عناصر صالحة للمشاركة.'
          : 'No valid tracks found to share.',
      );
      return;
    }

    if (fileEntries.length === 0 && linkEntries.length > 0) {
      const msg = linkEntries
        .map((e) => [e.artist ? `${e.title} — ${e.artist}` : e.title, e.url].filter(Boolean).join('\n'))
        .join('\n\n');
      try {
        await Share.share({
          message: msg,
          ...(linkEntries.length === 1 && linkEntries[0].url ? { url: linkEntries[0].url } : {}),
          title: linkEntries.length === 1 ? linkEntries[0].title : 'iD Music',
        });
      } catch {}
      return;
    }

    if (NativeShare?.shareMultipleAudioWithTitles) {
      try { NativeHaptics?.selection?.(); } catch {}
      try {
        if (NativeAudioTools?.writeAudioMetadata) {
          for (const entry of fileEntries) {
            try {
              const artPath = entry.track.artworkURL?.startsWith('file://')
                ? entry.track.artworkURL.replace(/^file:\/\//i, '')
                : undefined;
              await NativeAudioTools.writeAudioMetadata(entry.path, {
                title: entry.title,
                artist: entry.artist,
                album: entry.track.album || '',
                artworkPath: artPath,
              });
            } catch {}
          }
        }
        await NativeShare.shareMultipleAudioWithTitles(
          fileEntries.map((e) => ({ filePath: e.path, title: e.title, artist: e.artist })),
        );
        return;
      } catch {
        // fall back to sequential Share.share
      }
    }

    for (let i = 0; i < fileEntries.length; i++) {
      if (fileEntries.length > 1) {
        showToast(
          ar
            ? `مشاركة الملف ${i + 1} من ${fileEntries.length}...`
            : `Sharing file ${i + 1} of ${fileEntries.length}...`,
        );
      }
      try {
        const res = await Share.share({ url: fileEntries[i].url, title: fileEntries[i].title });
        if (res?.action === Share.dismissedAction) break;
        if (i < fileEntries.length - 1) {
          await new Promise<void>((r) => setTimeout(() => r(), 300));
        }
      } catch {
        break;
      }
    }
  }, [allLibraryTracks, selectedFileIds, showToast]);

  const handleBatchFavoriteFiles = useCallback(() => {
    const ar = stateRef.current.language === 'ar';
    const idSet = new Set(selectedFileIds);
    const targets = allLibraryTracks.filter((x) => idSet.has(x.id));
    if (targets.length === 0) return;

    const favIds = new Set(stateRef.current.favorites.map((x) => x.id));
    const allFaved = targets.every((t) => favIds.has(t.id));

    if (allFaved) {
      persist((prev) => ({
        ...prev,
        favorites: prev.favorites.filter((x) => !idSet.has(x.id)),
      }));
      showToast(
        ar
          ? `تمت إزالة ${targets.length} من المفضلة`
          : `Removed ${targets.length} from Favorites`,
      );
    } else {
      persist((prev) => {
        const existing = new Set(prev.favorites.map((x) => x.id));
        const toAdd = targets.filter((t) => !existing.has(t.id));
        return { ...prev, favorites: [...toAdd, ...prev.favorites] };
      });
      showToast(
        ar
          ? `تمت إضافة ${targets.length} إلى المفضلة`
          : `Added ${targets.length} to Favorites`,
      );
    }
  }, [allLibraryTracks, selectedFileIds, persist, showToast]);

  const handleBatchDeleteFiles = useCallback(() => {
    const ar = stateRef.current.language === 'ar';
    const idSet = new Set(selectedFileIds);
    const targets = allLibraryTracks.filter((x) => idSet.has(x.id));
    if (targets.length === 0) return;

    const count = targets.length;
    Alert.alert(
      ar ? `حذف ${count} ${count === 1 ? 'أغنية' : 'أغاني'}؟` : `Delete ${count} ${count === 1 ? 'song' : 'songs'}?`,
      ar
        ? 'سيتم حذف العناصر المحددة (والملفات المحفوظة محلياً) نهائياً.'
        : 'The selected items (and any downloaded files) will be permanently removed.',
      [
        { text: ar ? 'إلغاء' : 'Cancel', style: 'cancel' },
        {
          text: ar ? 'حذف' : 'Delete',
          style: 'destructive',
          onPress: async () => {
            for (const tr of targets) {
              if (tr.localFileName) {
                try {
                  await NativeStorage.deleteFile(tr.localFileName);
                } catch {}
              }
            }
            const cur = currentTrackRef.current;
            if (cur && idSet.has(cur.id)) {
              NativeAudio.pause();
              isPlayingRef.current = false;
              currentTrackRef.current = null;
              setIsPlaying(false);
              setCurrentTrack(null);
              setShowNowPlaying(false);
              emitPlaybackTime(0);
              setDuration(0);
            }
            const deletedFileNames = new Set(targets.map((t) => t.localFileName).filter(Boolean) as string[]);
            const cleanOrStripBatch = (list: Track[]) =>
              list.filter((x) => !(idSet.has(x.id) || (x.localFileName && deletedFileNames.has(x.localFileName))));
            persist((prev) => ({
              ...prev,
              offlineTracks: prev.offlineTracks.filter((x) => !idSet.has(x.id)),
              recentlyPlayed: cleanOrStripBatch(prev.recentlyPlayed),
              favorites: cleanOrStripBatch(prev.favorites),
              recentSearchTracks: cleanOrStripBatch(prev.recentSearchTracks || []),
              playlists: prev.playlists.map((pl) => ({ ...pl, tracks: cleanOrStripBatch(pl.tracks) })),
            }));
            setSpeedDialTracks((prev) => cleanOrStripBatch(prev));
            setStorageBytes(await NativeStorage.getStorageUsage());
            setFilesSelectMode(false);
            setSelectedFileIds([]);
            showToast(
              ar
                ? `تم حذف ${count} ${count === 1 ? 'أغنية' : 'أغاني'}`
                : `Deleted ${count} ${count === 1 ? 'song' : 'songs'}`,
            );
          },
        },
      ],
    );
  }, [allLibraryTracks, selectedFileIds, persist, showToast]);

  const handleAddToQueue = useCallback((tr: Track) => {
    const resolved = resolveTrack(tr);
    const cur = currentTrackRef.current;
    if (!cur) {
      playTrack(resolved, [resolved]);
      return;
    }
    const existing = queueRef.current.length > 0 ? [...queueRef.current] : [cur];
    const filtered = existing.filter((x) => x.id !== resolved.id);
    const nextQ = [...filtered, resolved];
    const newCurIdx = Math.max(0, nextQ.findIndex((x) => x.id === cur.id));
    queueRef.current = nextQ;
    idxRef.current = newCurIdx;
    setQueue(nextQ);
    setCurrentIndex(newCurIdx);
    const ar = stateRef.current.language === 'ar';
    Alert.alert('iD Music', ar ? `تمت إضافة «${cleanTrackTitle(resolved.title)}» لآخر القائمة.` : `Added "${cleanTrackTitle(resolved.title)}" to end of queue.`);
  }, [playTrack, resolveTrack]);

  const handleMoveQueueItem = useCallback((fromIdx: number, toIdx: number) => {
    const q = [...queueRef.current];
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= q.length || toIdx >= q.length || fromIdx === toIdx) return;
    const curId = currentTrackRef.current?.id;
    const [moved] = q.splice(fromIdx, 1);
    q.splice(toIdx, 0, moved);
    const nextCurIdx = curId ? Math.max(0, q.findIndex((x) => x.id === curId)) : idxRef.current;
    queueRef.current = q;
    idxRef.current = nextCurIdx;
    setQueue(q);
    setCurrentIndex(nextCurIdx);
  }, []);

  const handleRemoveQueueItem = useCallback((idx: number) => {
    const q = [...queueRef.current];
    if (idx < 0 || idx >= q.length || q.length <= 1) return;
    const curId = currentTrackRef.current?.id;
    if (q[idx]?.id === curId) return;
    q.splice(idx, 1);
    const nextCurIdx = curId ? Math.max(0, q.findIndex((x) => x.id === curId)) : 0;
    queueRef.current = q;
    idxRef.current = nextCurIdx;
    setQueue(q);
    setCurrentIndex(nextCurIdx);
  }, []);

  const handleSaveEditedTrack = useCallback((trackId: string, patch: { title: string; artist: string; artworkURL?: string }) => {
    markTrackManuallyEdited(trackId).catch(() => {});
    const applyPatch = (x: Track) => (x.id === trackId ? { ...x, ...patch } : x);
    persist((prev) => ({
      ...prev,
      offlineTracks: prev.offlineTracks.map(applyPatch),
      favorites: prev.favorites.map(applyPatch),
      recentlyPlayed: prev.recentlyPlayed.map(applyPatch),
      recentSearchTracks: (prev.recentSearchTracks || []).map(applyPatch),
      playlists: prev.playlists.map((pl) => ({ ...pl, tracks: pl.tracks.map(applyPatch) })),
    }));
    setSpeedDialTracks((prev) => prev.map(applyPatch));
    setQueue((prev) => {
      const next = prev.map(applyPatch);
      queueRef.current = next;
      return next;
    });
    setCurrentTrack((prev) => (prev && prev.id === trackId ? { ...prev, ...patch } : prev));
    const cur = currentTrackRef.current;
    if (cur && cur.id === trackId) {
      const merged = { ...cur, ...patch };
      currentTrackRef.current = merged;
      NativeAudio.updateMeta({
        id: merged.id,
        title: cleanTrackTitle(merged.title),
        artist: merged.artist,
        album: merged.album,
        duration: merged.duration,
        artworkURL: merged.artworkURL || '',
      });
    }
    clearTrackNotFound(trackId);
    setLyricsIndexRev((n) => n + 1);
    const editedLocal = stateRef.current.offlineTracks.find((x) => x.id === trackId);
    if (editedLocal?.localPath && NativeAudioTools?.writeAudioMetadata) {
      const localPath = editedLocal.localPath.replace(/^file:\/\//i, '');
      const artCandidate = patch.artworkURL || editedLocal.artworkURL || '';
      const artworkPath = /^file:\/\//i.test(artCandidate)
        ? artCandidate.replace(/^file:\/\//i, '')
        : undefined;
      NativeAudioTools.writeAudioMetadata(localPath, {
        title: cleanTrackTitle(patch.title),
        artist: patch.artist || '',
        album: editedLocal.album || '',
        artworkPath,
      }).catch(() => {});
    }
    triedEnrichRef.current.delete(trackId);
    clearEnrichAttemptedId(trackId).then(() => {
      const updated = stateRef.current.offlineTracks.find((x) => x.id === trackId);
      if (updated && !updated.artworkURL) {
        enrichLocalBatchRef.current?.([updated]);
      }
    }).catch(() => {});
  }, [persist]);

  const pinnedTracksRef = useRef<Track[]>(pinnedTracks);
  pinnedTracksRef.current = pinnedTracks;

  const pinnedIdSet = useMemo(() => new Set(pinnedTracks.map((t) => t.id)), [pinnedTracks]);

  const handleSaveIdentifiedTrack = useCallback(
    async (target: Track, info: { title: string; artist: string; coverUrl?: string | null }) => {
      const ar = stateRef.current.language === 'ar';
      const newTitle = info.title.trim();
      const newArtist = info.artist.trim();
      if (!newTitle) return;

      let localCoverPath = '';
      let finalArtwork = target.artworkURL || '';
      if (info.coverUrl && /^https?:\/\//i.test(info.coverUrl)) {
        const hdCoverUrl = upgradeArtworkUrl(info.coverUrl, 1200) || info.coverUrl;
        finalArtwork = hdCoverUrl;
        try {
          const savedUri = await saveOriginalArtworkToCovers(hdCoverUrl, `${target.id}_hd_${Date.now()}`);
          if (savedUri) {
            localCoverPath = savedUri.replace(/^file:\/\//i, '');
            finalArtwork = savedUri;
          }
        } catch {}
      }

      // Write updated tags/cover directly into local audio file when supported
      let rawLocalPath = target.localPath || '';
      if (!rawLocalPath && target.localFileName && downloadsDirRef.current) {
        rawLocalPath = `${downloadsDirRef.current}/${target.localFileName}`;
      }
      if (rawLocalPath && NativeAudioTools?.writeAudioMetadata) {
        try {
          const cleanPath = rawLocalPath.replace(/^file:\/\//i, '');
          await NativeAudioTools.writeAudioMetadata(cleanPath, {
            title: newTitle,
            artist: newArtist,
            album: target.album || '',
            artworkPath: localCoverPath ? localCoverPath.replace(/^file:\/\//i, '') : undefined,
          });
        } catch {}
      }

      const patch = (t: Track): Track =>
        t.id === target.id
          ? {
              ...t,
              title: newTitle,
              artist: newArtist || t.artist,
              artworkURL: finalArtwork || t.artworkURL,
            }
          : t;

      persist((prev) => ({
        ...prev,
        offlineTracks: prev.offlineTracks.map(patch),
        favorites: prev.favorites.map(patch),
        recentlyPlayed: prev.recentlyPlayed.map(patch),
        playlists: prev.playlists.map((p) => ({ ...p, tracks: p.tracks.map(patch) })),
      }));
      setCurrentTrack((prev) => (prev ? patch(prev) : prev));
      setQueue((prev) => prev.map(patch));
      try { NativeHaptics?.notification?.('success'); } catch {}
      showToast(ar ? `تم حفظ الاسم والغلاف: ${newTitle}` : `Saved name & cover: ${newTitle}`);
    },
    [persist, showToast],
  );

  const speedDialInFlightRef = useRef<Promise<void> | null>(null);
  const refreshSpeedDial = useCallback(async (fetchRemote = true, pinnedOverride?: Track[]) => {
    if (speedDialInFlightRef.current) {
      if (!pinnedOverride) return speedDialInFlightRef.current;
      try { await speedDialInFlightRef.current; } catch {}
    }
    const run = (async () => {
      const st = stateRef.current;
      const pinnedList = pinnedOverride ?? pinnedTracksRef.current;
      const pinnedIds = new Set(pinnedList.map((t) => t.id));
      const previousTrackIds: string[] = [];
      for (const t of speedDialTracksRef.current) {
        if (pinnedIds.has(t.id)) continue;
        if (t.id) previousTrackIds.push(t.id);
        if (t.youtubeVideoId) previousTrackIds.push(t.youtubeVideoId);
      }
      const list = await buildSpeedDialTracks({
        pinned: pinnedList,
        recentlyPlayed: st.recentlyPlayed,
        favorites: st.favorites,
        offlineTracks: st.offlineTracks,
        playlists: st.playlists,
        trendingTracks: trendingTracksRef.current,
        scopeUid: cloudSessionRef.current?.uid || null,
        fetchRemote,
        previousTrackIds,
      });
      if (list.length > 0) {
        setSpeedDialTracks((prev) => (sameIdList(prev, list) ? prev : list));
      }
    })();
    speedDialInFlightRef.current = run;
    try {
      await run;
    } finally {
      if (speedDialInFlightRef.current === run) {
        speedDialInFlightRef.current = null;
      }
    }
  }, []);
  refreshSpeedDialRef.current = refreshSpeedDial;

  // Scope Speed Dial, Recently Played, listeningStats & pins strictly to active Google account (zero cross-account bleed)
  const prevAccountUidRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!hydrated) return;
    const nextUid = cloudSession?.uid || null;
    if (prevAccountUidRef.current === undefined) {
      prevAccountUidRef.current = nextUid;
      return;
    }
    const prevUid = prevAccountUidRef.current;
    if (prevUid === nextUid) return;
    prevAccountUidRef.current = nextUid;

    setStatsAccountScope(nextUid);
    if (prevUid !== null) {
      persistRef.current?.((prev) => ({
        ...prev,
        favorites: [],
        playlists: [],
        recentlyPlayed: [],
        recentSearches: [],
      }));
      setSpeedDialTracks([]);
    }

    (async () => {
      const [nextPins, nextSD, nextHidden] = await Promise.all([
        loadPinnedTracks(nextUid),
        loadCachedSpeedDial(nextUid),
        loadHiddenHomeIds(nextUid),
      ]);
      setHiddenHomeIds(nextHidden);
      setPinnedTracks(nextPins);
      pinnedTracksRef.current = nextPins;
      setSpeedDialTracks((prev) => (sameIdList(prev, nextSD) ? prev : nextSD));
      await refreshSpeedDial(false, nextPins);
    })().catch(() => {});
  }, [cloudSession?.uid, hydrated, refreshSpeedDial]);

  const onPlaySpeedDialTrack = useCallback((t: Track, list: Track[]) => {
    playTrack(t, list);
  }, [playTrack]);

  const handleCloseNowPlaying = useCallback(() => setShowNowPlaying(false), []);
  const handleChangeHapticsIntensity = useCallback((lv: HapticsIntensity) => {
    persist((prev) => ({ ...prev, hapticsEnabled: true, hapticsIntensity: lv }));
    NativeAudio.setHaptics(true, INTENSITY_VAL[lv]);
  }, [persist]);
  const handleNowPlayingSeek = useCallback((sec: number, autoPlay?: boolean) => {
    const target = Math.max(0, sec);
    if (activeYTTrackRef.current) {
      ytPlaybackPosRef.current = {
        ...ytPlaybackPosRef.current,
        timeSec: target,
        ...(autoPlay !== undefined ? { isPlaying: Boolean(autoPlay) } : {}),
      };
      NativeYouTubeControl?.seekTo?.(target);
      if (autoPlay) NativeYouTubeControl?.play?.();
      return;
    }
    const now = Date.now();
    if (seekResumeTimerRef.current) {
      clearTimeout(seekResumeTimerRef.current);
      seekResumeTimerRef.current = null;
    }
    const pend = pendingResumeRef.current;
    if (pend) {
      pendingResumeRef.current = null;
      const shouldPlay = Boolean(autoPlay);
      isPlayingRef.current = shouldPlay;
      setIsPlaying(shouldPlay);
      setAudioDebug('');
      toggleGuardUntilRef.current = now + 550;
      lastSeekAtRef.current = now;
      lastSeekTargetRef.current = target;
      seekGuardUntilRef.current = now + 900;
      lastTimeValRef.current = target;
      lastTimeEmitRef.current = now;
      emitPlaybackTime(target);
      NativeAudio.play(pend.playURL, {
        id: pend.track.id,
        title: cleanTrackTitle(pend.track.title),
        artist: pend.track.artist,
        album: pend.track.album,
        duration: pend.track.duration,
        artworkURL: pend.track.artworkURL || '',
        bpm: pend.track.bpm || 0,
      });
      if (target > 0) {
        NativeAudio.seek(target);
        setTimeout(() => {
          if (currentTrackRef.current?.id === pend.track.id) {
            NativeAudio.seek(target);
          }
        }, 280);
      }
      if (!shouldPlay) NativeAudio.pause();
      savePlaybackResumeSnapshot(target);
      return;
    }
    const wasPaused = !isPlayingRef.current;
    if (autoPlay && wasPaused) {
      isPlayingRef.current = true;
      setIsPlaying(true);
      setAudioDebug('');
      toggleGuardUntilRef.current = now + 550;
      NativeAudio.resume();
    } else if (isPlayingRef.current) {
      setAudioDebug('');
      toggleGuardUntilRef.current = now + 550;
    }
    lastSeekAtRef.current = now;
    lastSeekTargetRef.current = target;
    seekGuardUntilRef.current = now + 700;
    lastTimeValRef.current = target;
    lastTimeEmitRef.current = now;
    emitPlaybackTime(target);
    NativeAudio.seek(target);
    savePlaybackResumeSnapshot(target);
  }, [savePlaybackResumeSnapshot]);
  const handleToggleShuffle = useCallback(() => setIsShuffle((v) => !v), []);
  const handleCycleRepeat = useCallback(
    () => updateRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off')),
    [updateRepeatMode],
  );
  const handleToggleNowPlayingFavorite = useCallback(() => {
    const ct = currentTrackRef.current;
    if (ct) toggleFavorite(ct);
  }, [toggleFavorite]);
  const handleToggleHaptics = useCallback(
    () => persist((prev) => ({ ...prev, hapticsEnabled: !prev.hapticsEnabled })),
    [persist],
  );
  const handleChangeSpeed = useCallback((r: number) => {
    setPlaybackSpeed(r);
    NativeAudio.setRate(r);
  }, []);
  const handleDownloadCurrent = useCallback(() => {
    const ct = currentTrackRef.current;
    if (!ct) return;
    setShowNowPlaying(false);
    setDownloadSheetTrack(ct);
  }, []);
  const handleSelectQueueTrack = useCallback(
    (t: Track) => playTrack(t, queueRef.current),
    [playTrack],
  );
  const handleClearQueue = useCallback(() => {
    const ct = currentTrackRef.current;
    if (ct) setQueue([ct]);
  }, []);
  const handleSaveCurrentLyrics = useCallback((txt: string, targetTrackId?: string) => {
    const ct = currentTrackRef.current;
    const tid = targetTrackId || ct?.id;
    if (!tid) return;
    clearTrackNotFound(tid);
    markTrackManuallyEdited(tid).catch(() => {});
    const targetObj =
      (ct && ct.id === tid ? ct : undefined) ||
      stateRef.current.offlineTracks.find((x) => x.id === tid) ||
      stateRef.current.recentlyPlayed.find((x) => x.id === tid) ||
      stateRef.current.favorites.find((x) => x.id === tid);
    const keys = targetObj ? Array.from(new Set([tid, ...getCanonicalLyricsKeys(targetObj)])) : [tid];
    const now = Date.now();
    const titleNorm = targetObj?.title ? normalizeTrackKey(targetObj.title) : undefined;
    const artistNorm = targetObj?.artist ? normalizeTrackKey(targetObj.artist) : undefined;
    const nextMeta: Record<string, CustomLyricsMetaEntry> = { ...(customLyricsMetaRef.current || {}) };
    for (const k of keys) {
      nextMeta[k] = {
        text: txt,
        updatedAt: now,
        ...(txt.trim() ? {} : { deleted: true }),
        ...(targetObj?.title ? { title: targetObj.title } : {}),
        ...(targetObj?.artist ? { artist: targetObj.artist } : {}),
        ...(targetObj?.youtubeVideoId ? { youtubeVideoId: targetObj.youtubeVideoId } : {}),
        ...(titleNorm ? { titleNorm } : {}),
        ...(artistNorm ? { artistNorm } : {}),
      };
    }
    saveCustomLyricsMeta(nextMeta);
    if (txt.trim() && targetObj) {
      saveSyncedOrCustomLyricsToCache(targetObj, txt, 'custom').catch(() => {});
    }
    persist((prev) => {
      const nextLyrics = { ...prev.customLyrics };
      for (const k of keys) {
        if (txt.trim()) nextLyrics[k] = txt;
        else delete nextLyrics[k];
      }
      return { ...prev, customLyrics: nextLyrics };
    });
  }, [persist]);
  const handleDeleteCurrentLyrics = useCallback((targetTrackId?: string) => {
    const ct = currentTrackRef.current;
    const tid = targetTrackId || ct?.id;
    if (!tid) return;
    handleSaveCurrentLyrics('', tid);
    const targetObj =
      (ct && ct.id === tid ? ct : undefined) ||
      stateRef.current.offlineTracks.find((x) => x.id === tid) ||
      stateRef.current.recentlyPlayed.find((x) => x.id === tid) ||
      stateRef.current.favorites.find((x) => x.id === tid);
    if (targetObj) {
      clearCachedLyricsForTrack(targetObj).catch(() => {});
      markTrackNotFound(targetObj);
    }
    const ar = stateRef.current.language === 'ar';
    showToast(ar ? 'تم حذف الكلمات نهائياً' : 'Lyrics deleted permanently');
  }, [handleSaveCurrentLyrics, showToast]);
  const handleOpenGeminiSettings = useCallback(() => {
    setShowNowPlaying(false);
    handleTabPress('settings');
    setTimeout(() => {
      settingsScrollRef.current?.scrollToEnd({ animated: true });
    }, 260);
  }, [handleTabPress]);
  const currentTrackLyrics = useMemo(
    () => findCustomLyricsForTrack(currentTrack, state.customLyrics, customLyricsMetaRef.current),
    [currentTrack, state.customLyrics],
  );
  const currentIsFavorite = currentTrack ? isFav(currentTrack.id) : false;
  const currentIsDownloaded = currentTrack ? isTrackDownloaded(currentTrack) : false;

  const initialSpeedDialFetchedRef = useRef(false);
  // Refresh Speed Dial once on app launch after initial hydration & interactions settle
  useEffect(() => {
    if (!hydrated || initialSpeedDialFetchedRef.current) return;
    initialSpeedDialFetchedRef.current = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const task = InteractionManager.runAfterInteractions(() => {
      timer = setTimeout(() => {
        refreshSpeedDial(true);
      }, 900);
    });
    return () => {
      task.cancel();
      if (timer) clearTimeout(timer);
    };
  }, [hydrated, refreshSpeedDial]);

  // Recompute Speed Dial offline badges & refresh tiles when returning to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        setResumeTick((n) => n + 1);
        refreshSpeedDial(false);
      }
    });
    return () => sub.remove();
  }, [refreshSpeedDial]);

  // Debounced background boot & startup snapshot persistence (~1200ms)
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      InteractionManager.runAfterInteractions(() => {
        try {
          const snap = {
            speedDial: speedDialTracks.slice(0, 27).map(compactTrackForSnapshot),
            pins: pinnedTracks.map(compactTrackForSnapshot),
            trendingTracks: trendingTracks.slice(0, 12).map(compactTrackForSnapshot),
            trendingPlaylists: trendingPlaylists.slice(0, 8),
            focusTracks: focusTracks.slice(0, 10).map(compactTrackForSnapshot),
            artCache: exportArtworkCacheSnapshot(),
          };
          NativeStorage.setItem(BOOT_SNAPSHOT_KEY, JSON.stringify(snap)).catch(() => {});

          const compactSD = speedDialTracks.slice(0, 27).map(compactTrackForSnapshot);
          try { FastKV.set(FAST_SPEED_DIAL_KEY, JSON.stringify(compactSD)); } catch {}
          const startupSnap = {
            speedDial: compactSD,
            recentlyPlayed: state.recentlyPlayed.slice(0, 30).map(compactTrackForSnapshot),
            favorites: state.favorites.slice(0, 60).map(compactTrackForSnapshot),
            offlineTracks: state.offlineTracks.slice(0, 120).map(compactTrackForSnapshot),
          };
          NativeStorage.setItem(STARTUP_SNAPSHOT_KEY, JSON.stringify(startupSnap)).catch(() => {});
        } catch {}
      });
    }, 1200);
    return () => clearTimeout(t);
  }, [hydrated, speedDialTracks, pinnedTracks, trendingTracks, trendingPlaylists, focusTracks, state.recentlyPlayed, state.favorites, state.offlineTracks]);

  const [pullRefreshing, setPullRefreshing] = useState(false);
  const pullRefreshingRef = useRef(false);
  const handlePullToRefresh = useCallback(async () => {
    if (pullRefreshingRef.current) return;
    pullRefreshingRef.current = true;
    try { NativeHaptics?.impact?.('light'); } catch {}
    setPullRefreshing(true);
    try {
      await Promise.all([loadHome(), refreshSpeedDial(true)]);
    } finally {
      pullRefreshingRef.current = false;
      setPullRefreshing(false);
    }
  }, [loadHome, refreshSpeedDial]);

  const handleTogglePinTrack = useCallback((tr: Track) => {
    const resolved = resolveTrack(tr);
    const ar = stateRef.current.language === 'ar';
    const wasPinned = isTrackPinned(pinnedTracksRef.current, resolved.id);
    setPinnedTracks((prev) => {
      const exists = isTrackPinned(prev, resolved.id);
      const next = exists
        ? prev.filter((x) => x.id !== resolved.id)
        : [{ ...resolved, pinnedAt: Date.now() } as Track, ...prev].slice(0, 27);
      pinnedTracksRef.current = next;
      try { FastKV.set(PINNED_TS_KEY, String(Date.now())); } catch {}
      savePinnedTracks(next, cloudSessionRef.current?.uid || null);
      refreshSpeedDial(false, next);
      scheduleCloudPush();
      return next;
    });
    showToast(
      wasPinned
        ? (ar ? 'تم إلغاء التثبيت' : 'Unpinned from Home')
        : (ar ? 'تم التثبيت في الرئيسية' : 'Pinned to Home'),
    );
  }, [refreshSpeedDial, resolveTrack, scheduleCloudPush, showToast]);

  const renderContextMenuContent = (insideModal: boolean) => {
    if (!contextMenuTrack) return null;
    const resolved = resolveTrack(contextMenuTrack);
    const fav = isFav(resolved.id);
    const pinned = isTrackPinned(pinnedTracks, resolved.id);
    const downloaded = isTrackDownloaded(resolved);
    const rowDir = isRTL ? ('row-reverse' as const) : ('row' as const);
    const txtAlign = isRTL ? ('right' as const) : ('left' as const);
    const tileBg = isDark ? 'rgba(255,255,255,0.08)' : '#F2F2F7';
    const tileBorder = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.06)';
    const ink = colors.text;

    const delColor = isDark ? '#FF453A' : '#FF3B30';
    const offlineMatch = downloaded ? findMatchingOfflineTrack(resolved, state.offlineTracks) || resolved : null;

    const handleCopyLinkTilePress = () => {
      const sourceUrl = getCopyableSourceUrl(resolved);
      if (!sourceUrl) {
        setContextMenuTrack(null);
        showToast(isRTL ? 'لم يتم العثور على رابط صالح' : 'No valid link found');
        return;
      }
      try {
        Clipboard.setString(sourceUrl);
      } catch {}
      const ytId = extractYTIdFromTrack(resolved);
      pendingExternalDownloadRef.current = {
        id: resolved.id,
        youtubeVideoId: ytId || undefined,
        externalURL: sourceUrl,
        title: resolved.title,
        artist: resolved.artist,
        artworkURL: resolved.artworkURL,
        remoteArtworkURL:
          resolved.remoteArtworkURL ||
          (resolved.artworkURL && !/^file:\/\//i.test(resolved.artworkURL) ? resolved.artworkURL : undefined),
        duration: resolved.duration || 0,
        at: Date.now(),
      };
      setContextMenuTrack(null);
      showToast(isRTL ? 'تم نسخ الرابط — توجه إلى صفحة التحميل' : 'Link copied — go to the Download page');
    };

    const handleDeleteTilePress = () => {
      const target = offlineMatch || resolved;
      if (pendingDeleteTimerRef.current) {
        clearTimeout(pendingDeleteTimerRef.current);
        pendingDeleteTimerRef.current = null;
      }
      pendingDeleteTrackRef.current = target;
      pendingDeleteTimerRef.current = setTimeout(flushPendingDeleteConfirm, 450);
      setContextMenuTrack(null);
    };

    if (contextMenuMode === 'edit') {
      const handleInlineCoverSearch = async () => {
        const qTitle = editTitleDraft.trim() || resolved.title;
        const qArtist = editArtistDraft.trim();
        if (!qTitle) return;
        setEditSearchingCover(true);
        try {
          const canon = await fetchCanonicalTrackMeta(qTitle, qArtist, resolved.duration);
          if (canon?.artworkURL) {
            setEditArtworkDraft(canon.artworkURL);
            if (!qArtist && canon.artist) setEditArtistDraft(canon.artist);
            setEditSearchingCover(false);
            return;
          }
          const yt = await searchYouTubeAPI(`${qArtist} ${qTitle}`.trim(), '', 3);
          const hit = yt.tracks.find((x) => Boolean(x.artworkURL));
          if (hit?.artworkURL) {
            setEditArtworkDraft(hit.artworkURL);
            if (!qArtist && hit.artist) setEditArtistDraft(hit.artist);
          } else {
            Alert.alert('iD Music', isRTL ? 'لم يتم العثور على غلاف مطابق.' : 'No matching cover art found.');
          }
        } catch {
          Alert.alert('iD Music', isRTL ? 'تعذّر البحث عن الغلاف حالياً.' : 'Could not search cover art right now.');
        } finally {
          setEditSearchingCover(false);
        }
      };

      const handleRefreshHdCover = async () => {
        setEditSearchingCover(true);
        try {
          const targetForLookup: Track = {
            ...resolved,
            title: editTitleDraft.trim() || resolved.title,
            artist: editArtistDraft.trim() || resolved.artist,
            artworkURL: editArtworkDraft.trim() || resolved.artworkURL,
          };
          const savedUri = await upgradeSingleTrackHdCover(targetForLookup);
          if (savedUri) {
            setEditArtworkDraft(savedUri);
            handleSaveEditedTrack(resolved.id, {
              title: targetForLookup.title,
              artist: targetForLookup.artist,
              artworkURL: savedUri,
            });
            try { NativeHaptics?.notification?.('success'); } catch {}
            showToast(isRTL ? 'تم تحديث الغلاف بأعلى جودة' : 'Refreshed cover in full HD');
          } else {
            Alert.alert('iD Music', isRTL ? 'لم يتم العثور على غلاف عالي الجودة.' : 'No HD cover found for this track.');
          }
        } catch {
          Alert.alert('iD Music', isRTL ? 'تعذّر تحديث الغلاف حالياً.' : 'Could not refresh HD cover right now.');
        } finally {
          setEditSearchingCover(false);
        }
      };

      const handleInlineSave = () => {
        const cleanT = editTitleDraft.trim();
        if (!cleanT) {
          Alert.alert('iD Music', isRTL ? 'يرجى إدخال اسم الأغنية.' : 'Please enter a track title.');
          return;
        }
        const cleanArt = editArtworkDraft.trim();
        handleSaveEditedTrack(resolved.id, {
          title: cleanT,
          artist: editArtistDraft.trim(),
          artworkURL: /^(https?|file):\/\//i.test(cleanArt) ? cleanArt : undefined,
        });
        closeContextMenu();
      };

      return (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[insideModal ? styles.sheetOverlayAbs : styles.sheetOverlay, { backgroundColor: 'transparent' }]}>
          <LiquidGlassLayer isDark={isDark} radius={0} variant="backdrop" />
          <TouchableOpacity activeOpacity={1} onPress={closeContextMenu} style={StyleSheet.absoluteFillObject} />
          <View style={[styles.sheetBox, { maxHeight: '86%', backgroundColor: 'transparent', overflow: 'hidden' }]}>
            <LiquidGlassLayer isDark={isDark} radius={26} variant="sheet" />
            <View style={{ flexDirection: rowDir, alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <TouchableOpacity onPress={closeContextMenu} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={{ color: colors.textSecondary, fontSize: 15, fontWeight: '600' }}>
                  {isRTL ? 'إلغاء' : 'Cancel'}
                </Text>
              </TouchableOpacity>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>
                {isRTL ? 'تعديل بيانات الأغنية' : 'Edit Track Info'}
              </Text>
              <TouchableOpacity
                onPress={handleInlineSave}
                style={{ backgroundColor: theme.accent, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 14 }}>
                <Text style={{ color: '#FFF', fontSize: 14, fontWeight: '800' }}>
                  {isRTL ? 'حفظ' : 'Save'}
                </Text>
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 6 }}>
              <View style={{ flexDirection: rowDir, alignItems: 'center', gap: 12 }}>
                <Artwork uri={editArtworkDraft.trim() || undefined} size={64} radius={12} accent={theme.accent} iconSize={24} />
                <View style={{ flex: 1, gap: 8 }}>
                  <TouchableOpacity
                    disabled={editSearchingCover}
                    onPress={handleInlineCoverSearch}
                    style={{
                      borderWidth: 1,
                      borderColor: theme.accent,
                      backgroundColor: tileBg,
                      borderRadius: 12,
                      paddingVertical: 9,
                      paddingHorizontal: 12,
                      alignItems: 'center',
                    }}>
                    {editSearchingCover ? (
                      <ActivityIndicator color={theme.accent} size="small" />
                    ) : (
                      <Text style={{ color: theme.accent, fontSize: 13.5, fontWeight: '600' }}>
                        {isRTL ? 'بحث عن غلاف تلقائياً' : 'Search Cover Art'}
                      </Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={editSearchingCover}
                    onPress={handleRefreshHdCover}
                    style={{
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: tileBg,
                      borderRadius: 12,
                      paddingVertical: 8,
                      paddingHorizontal: 12,
                      alignItems: 'center',
                    }}>
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>
                      {isRTL ? 'تحديث الغلاف بجودة عالية' : 'Refresh HD Cover'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={{ gap: 5 }}>
                <Text style={{ color: colors.textSecondary, fontSize: 12.5, fontWeight: '600', textAlign: txtAlign }}>
                  {isRTL ? 'اسم الأغنية' : 'Track Title'}
                </Text>
                <TextInput
                  ref={editTitleInputRef}
                  value={editTitleDraft}
                  onChangeText={setEditTitleDraft}
                  selectTextOnFocus
                  returnKeyType="done"
                  onSubmitEditing={handleInlineSave}
                  placeholder={isRTL ? 'اسم الأغنية' : 'Title'}
                  placeholderTextColor={colors.placeholder}
                  style={{
                    backgroundColor: colors.inputBg,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 12,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    fontSize: 15,
                    color: colors.text,
                    textAlign: txtAlign,
                  }}
                />
              </View>

              <View style={{ gap: 5 }}>
                <Text style={{ color: colors.textSecondary, fontSize: 12.5, fontWeight: '600', textAlign: txtAlign }}>
                  {isRTL ? 'اسم الفنان' : 'Artist'}
                </Text>
                <TextInput
                  value={editArtistDraft}
                  onChangeText={setEditArtistDraft}
                  returnKeyType="done"
                  onSubmitEditing={handleInlineSave}
                  placeholder={isRTL ? 'اسم الفنان' : 'Artist'}
                  placeholderTextColor={colors.placeholder}
                  style={{
                    backgroundColor: colors.inputBg,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 12,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    fontSize: 15,
                    color: colors.text,
                    textAlign: txtAlign,
                  }}
                />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      );
    }

    const dividerColor = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';
    const quickBg = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.045)';
    const quickBorder = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.06)';
    const groupBg = isDark ? 'rgba(255,255,255,0.055)' : 'rgba(255,255,255,0.58)';
    const origYTId =
      resolved.youtubeVideoId ||
      (resolved.externalURL && resolved.externalURL.match(/(?:v=|youtu\.be\/)([0-9A-Za-z_-]{11})/)?.[1]) ||
      '';
    const showPlayOriginal = Boolean(downloaded && origYTId);
    const showSelectTile = Boolean(downloaded);
    const showSaveVideo = Boolean(
      downloaded &&
        /\.(mp4|mov|m4v)(\?|$)/i.test(resolved.localPath || resolved.localFileName || '') &&
        NativeShare?.saveMediaToPhotos,
    );

    const renderQuickPill = (
      key: string,
      label: string,
      icon: React.ReactNode,
      onPress: () => void,
      active?: boolean,
      activeColor?: string,
    ) => (
      <TouchableOpacity
        key={key}
        activeOpacity={0.74}
        onPress={() => {
          try { NativeHaptics?.selection?.(); } catch {}
          onPress();
        }}
        style={{
          flex: 1,
          borderRadius: 16,
          borderCurve: 'continuous',
          backgroundColor: active && activeColor ? activeColor + '16' : quickBg,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: active && activeColor ? activeColor + '44' : quickBorder,
          paddingVertical: 12,
          paddingHorizontal: 6,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
        }}>
        <View style={{ height: 22, alignItems: 'center', justifyContent: 'center' }}>{icon}</View>
        <Text
          numberOfLines={1}
          style={{
            color: active && activeColor ? activeColor : colors.text,
            fontSize: 12.5,
            fontWeight: '500',
            textAlign: 'center',
          }}>
          {label}
        </Text>
      </TouchableOpacity>
    );

    const listActions: Array<{
      key: string;
      label: string;
      icon: React.ReactNode;
      onPress: () => void;
      labelColor?: string;
    }> = [
      {
        key: 'download_ext',
        label: isRTL ? 'تحميل' : 'Download',
        icon: <DownloadArrowIcon size={20} color={colors.text} />,
        onPress: () => {
          const sourceUrl = getCopyableSourceUrl(resolved);
          if (sourceUrl) {
            try {
              Clipboard.setString(sourceUrl);
            } catch {}
            const ytId = extractYTIdFromTrack(resolved);
            pendingExternalDownloadRef.current = {
              id: resolved.id,
              youtubeVideoId: ytId || undefined,
              externalURL: sourceUrl,
              title: resolved.title,
              artist: resolved.artist,
              artworkURL: resolved.artworkURL,
              remoteArtworkURL:
                resolved.remoteArtworkURL ||
                (resolved.artworkURL && !/^file:\/\//i.test(resolved.artworkURL) ? resolved.artworkURL : undefined),
              duration: resolved.duration || 0,
              at: Date.now(),
            };
          }
          if (pendingBrowserTimerRef.current) {
            clearTimeout(pendingBrowserTimerRef.current);
            pendingBrowserTimerRef.current = null;
          }
          pendingBrowserURLRef.current = 'https://app.ytsave.to/en4/';
          pendingBrowserTimerRef.current = setTimeout(flushPendingDeleteConfirm, insideModal ? 320 : 650);
          setContextMenuMode('menu');
          setContextMenuTrack(null);
          showToast(
            sourceUrl
              ? (isRTL ? 'تم نسخ الرابط — الصقه في الموقع لتحميل الأغنية' : 'Link copied — paste it on the site to download')
              : (isRTL ? 'تم فتح موقع التحميل' : 'Opened download site'),
          );
        },
      },
      {
        key: 'play_next',
        label: isRTL ? 'تشغيل التالي' : 'Play Next',
        icon: <SFSymbol name="text.insert" size={19} color={colors.text} fallback={<NextIcon size={19} color={colors.text} />} />,
        onPress: () => {
          handlePlayNext(resolved);
          setContextMenuTrack(null);
        },
      },
      {
        key: 'edit',
        label: isRTL ? 'تعديل بيانات الأغنية' : 'Edit Track Info',
        icon: <EditPencilIcon size={19} color={colors.text} />,
        onPress: () => openTrackEdit(resolved),
      },
    ];

    if (showSelectTile) {
      listActions.push({
        key: 'select',
        label: isRTL ? 'تحديد عدة أغاني' : 'Select Multiple',
        icon: <SelectCheckIcon size={19} color={colors.text} />,
        onPress: () => {
          const targetId = (offlineMatch || resolved).id;
          setContextMenuMode('menu');
          setContextMenuTrack(null);
          if (tab !== 'library') setTab('library');
          if (librarySection !== 'downloaded') setLibrarySection('downloaded');
          setFilesSelectMode(true);
          setSelectedFileIds([targetId]);
        },
      });
    } else {
      listActions.push({
        key: 'copy',
        label: isRTL ? 'نسخ الرابط' : 'Copy Link',
        icon: <CopyLinkIcon size={19} color={colors.text} />,
        onPress: handleCopyLinkTilePress,
      });
    }

    if (showPlayOriginal) {
      listActions.push({
        key: 'play_original',
        label: isRTL ? 'التشغيل من المصدر الأصلي' : 'Play Original',
        icon: <PlayIcon size={17} color={colors.text} />,
        onPress: () => {
          setContextMenuTrack(null);
          playTrack(resolved, undefined, { forceOriginal: true });
        },
      });
    }

    if (contextMenuFromHome) {
      if (contextMenuFromRecent) {
        listActions.push({
          key: 'remove_from_recent',
          label: isRTL ? 'إزالة من المشغّلة مؤخراً' : 'Remove from Recently Played',
          icon: <TrashIcon size={18} color={colors.textSecondary} />,
          onPress: () => removeFromRecentlyPlayed(resolved),
        });
      } else {
        listActions.push({
          key: 'remove_from_home',
          label: isRTL ? 'إزالة من الرئيسية' : 'Remove from Home',
          icon: <TrashIcon size={18} color={colors.textSecondary} />,
          onPress: () => handleRemoveFromHome(resolved),
        });
      }
    }

    if (showSaveVideo) {
      listActions.push({
        key: 'save_photos',
        label: isRTL ? 'حفظ الفيديو في الصور' : 'Save Video to Photos',
        icon: <DownloadArrowIcon size={20} color={colors.text} />,
        onPress: async () => {
          setContextMenuTrack(null);
          try {
            const p = (resolved.localPath || '').replace(/^file:\/\//i, '');
            await NativeShare.saveMediaToPhotos(p, true);
            showToast(isRTL ? 'تم حفظ الفيديو في الصور ✓' : 'Saved video to Photos ✓');
          } catch {
            showToast(isRTL ? 'تعذّر حفظ الفيديو في الصور' : 'Could not save video to Photos');
          }
        },
      });
    }

    return (
      <TouchableOpacity
        activeOpacity={1}
        onPress={closeContextMenu}
        style={[
          insideModal ? styles.sheetOverlayAbs : styles.sheetOverlay,
          {
            backgroundColor: 'transparent',
            justifyContent: 'flex-end',
            paddingHorizontal: 12,
            paddingBottom: winH >= 812 ? 32 : 16,
          },
        ]}>
        <LiquidGlassLayer isDark={isDark} radius={0} variant="backdrop" />
        <Animated.View
          {...ctxSheetPan.panHandlers}
          style={{ width: '100%', maxWidth: 420, alignSelf: 'center', transform: [{ translateY: ctxSheetY }] }}>
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => {}}
          style={[
            styles.sheetBox,
            {
              maxWidth: 420,
              backgroundColor: 'transparent',
              overflow: 'hidden',
              borderRadius: 28,
              borderCurve: 'continuous',
              paddingHorizontal: 16,
              paddingTop: 10,
              paddingBottom: 16,
              gap: 12,
              shadowColor: '#000000',
              shadowOpacity: isDark ? 0.44 : 0.14,
              shadowRadius: 24,
              shadowOffset: { width: 0, height: 10 },
            },
          ]}>
          <LiquidGlassLayer isDark={isDark} radius={28} variant="sheet" />

          {/* Apple Music Drag Handle */}
          <View
            style={{
              alignSelf: 'center',
              width: 38,
              height: 4.5,
              borderRadius: 2.5,
              backgroundColor: isDark ? 'rgba(255,255,255,0.26)' : 'rgba(60,60,67,0.20)',
              marginBottom: -2,
            }}
          />

          {/* Track Header */}
          <View
            style={{
              flexDirection: rowDir,
              alignItems: 'center',
              gap: 12,
              paddingBottom: 12,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: dividerColor,
            }}>
            <View
              style={{
                borderRadius: 10,
                borderCurve: 'continuous',
                overflow: 'hidden',
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.08)',
              }}>
              <Artwork uri={resolved.artworkURL} videoUri={getTrackVideoThumbUri(resolved)} size={48} radius={10} accent={theme.accent} iconSize={20} />
            </View>
            <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
              <Text
                numberOfLines={1}
                style={[styles.sheetTrackTitle, { textAlign: txtAlign, fontSize: 16, fontWeight: '600', letterSpacing: -0.3 }]}>
                {cleanTrackTitle(resolved.title)}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.sheetTrackSub, { textAlign: txtAlign, fontSize: 13.5, fontWeight: '400', color: colors.textSecondary, marginTop: 2 }]}>
                {resolved.artist}
              </Text>
            </View>
          </View>

          {/* 3 Sleek Apple Music Quick-Action Tonal Pills */}
          <View style={{ flexDirection: rowDir, gap: 9 }}>
            {renderQuickPill(
              'fav',
              fav ? (isRTL ? 'مفضلة' : 'Liked') : (isRTL ? 'المفضلة' : 'Favorite'),
              <HeartVectorIcon size={20} color={fav ? (isDark ? '#FF453A' : '#FF3B30') : colors.text} filled={fav} />,
              () => {
                toggleFavorite(resolved);
                setContextMenuTrack(null);
              },
              fav,
              isDark ? '#FF453A' : '#FF3B30',
            )}
            {renderQuickPill(
              'pin',
              pinned ? (isRTL ? 'مثبّت' : 'Pinned') : (isRTL ? 'تثبيت' : 'Pin'),
              <PinVectorIcon size={20} color={pinned ? theme.accent : colors.text} filled={pinned} />,
              () => {
                handleTogglePinTrack(resolved);
                setContextMenuTrack(null);
              },
              pinned,
              theme.accent,
            )}
            {renderQuickPill(
              'share',
              isRTL ? 'مشاركة' : 'Share',
              <ShareTrayIcon size={20} color={colors.text} />,
              () => {
                if (insideModal) {
                  setContextMenuMode('menu');
                  setContextMenuTrack(null);
                  setTimeout(() => handleShareTrack(resolved), 160);
                  return;
                }
                if (pendingShareTimerRef.current) {
                  clearTimeout(pendingShareTimerRef.current);
                  pendingShareTimerRef.current = null;
                }
                pendingShareTrackRef.current = resolved;
                pendingShareTimerRef.current = setTimeout(flushPendingDeleteConfirm, 550);
                setContextMenuMode('menu');
                setContextMenuTrack(null);
              },
            )}
          </View>

          {/* Grouped Apple Music Action List Card */}
          <View
            style={{
              borderRadius: 16,
              borderCurve: 'continuous',
              backgroundColor: groupBg,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: quickBorder,
              overflow: 'hidden',
            }}>
            {listActions.map((act, idx) => (
              <React.Fragment key={act.key}>
                {idx > 0 && (
                  <View
                    style={{
                      height: StyleSheet.hairlineWidth,
                      backgroundColor: dividerColor,
                      marginLeft: isRTL ? 14 : 48,
                      marginRight: isRTL ? 48 : 14,
                    }}
                  />
                )}
                <TouchableOpacity
                  activeOpacity={0.68}
                  onPress={() => {
                    try { NativeHaptics?.selection?.(); } catch {}
                    act.onPress();
                  }}
                  style={{
                    flexDirection: rowDir,
                    alignItems: 'center',
                    gap: 12,
                    paddingHorizontal: 14,
                    paddingVertical: 13.5,
                  }}>
                  <View
                    style={{
                      width: 24,
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}>
                    {act.icon}
                  </View>
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      color: act.labelColor || colors.text,
                      fontSize: 16,
                      fontWeight: '400',
                      letterSpacing: -0.3,
                      textAlign: txtAlign,
                    }}>
                    {act.label}
                  </Text>
                </TouchableOpacity>
              </React.Fragment>
            ))}
          </View>

          {/* Separate Destructive Delete Row (Everywhere) */}
          <TouchableOpacity
            activeOpacity={0.68}
            onPress={() => {
              try { NativeHaptics?.selection?.(); } catch {}
              handleDeleteTilePress();
            }}
            style={{
              flexDirection: rowDir,
              alignItems: 'center',
              gap: 12,
              paddingHorizontal: 14,
              paddingVertical: 13.5,
              borderRadius: 16,
              borderCurve: 'continuous',
              backgroundColor: groupBg,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: quickBorder,
            }}>
            <View
              style={{
                width: 24,
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}>
              <TrashSvgIcon size={20} color={delColor} />
            </View>
            <Text
              style={{
                flex: 1,
                color: delColor,
                fontSize: 16,
                fontWeight: '400',
                letterSpacing: -0.3,
                textAlign: txtAlign,
              }}>
              {isRTL ? 'حذف' : 'Delete'}
            </Text>
          </TouchableOpacity>

          {/* Sleek Apple Music Bottom Cancel Pill */}
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={closeContextMenu}
            style={{
              height: 48,
              borderRadius: 16,
              borderCurve: 'continuous',
              backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(60,60,67,0.08)',
              alignItems: 'center',
              justifyContent: 'center',
              marginTop: 2,
            }}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', letterSpacing: -0.3 }}>
              {s.cancel}
            </Text>
          </TouchableOpacity>
        </TouchableOpacity>
        </Animated.View>
      </TouchableOpacity>
    );
  };

  const handleLibraryListTrackPress = useCallback(
    (tr: Track, list: Track[]) => {
      if (filesSelectModeRef.current) {
        handleToggleSelectFile(tr.id);
        return;
      }
      isAutoTransitionRef.current = false;
      playTrack(tr, list);
    },
    [handleToggleSelectFile, playTrack],
  );
  const handleSearchListTrackPress = useCallback(
    (tr: Track, list: Track[]) => {
      recordSearchResultTap(tr, queryRef.current);
      isAutoTransitionRef.current = false;
      playTrack(tr, list);
    },
    [playTrack, recordSearchResultTap],
  );
  const handleAddToPlaylistRow = useCallback((tr: Track) => setPlaylistPickerTrack(tr), []);

  const renderTrackList = (
    tracks: Track[],
    numbered = false,
    allowDelete = false,
    onBeforePlay?: (tr: Track) => void,
    inSelectMode = false,
    cardStyle = false,
    minimalMeta = false,
    searchBadge?: 'Library' | 'YT',
  ) => {
    const selectedSet = inSelectMode ? new Set(selectedFileIds) : null;
    return tracks.map((tr, i) => (
      <TrackRow
        key={tr.id}
        track={tr}
        isCurrent={currentTrack?.id === tr.id}
        isPlaying={isPlaying}
        isFavorite={isFav(tr.id)}
        isDownloaded={isTrackDownloaded(tr)}
        dlProgress={dlProgress[tr.id]}
        accent={theme.accent}
        isRTL={isRTL}
        indexNumber={numbered ? i + 1 : undefined}
        staggerIndex={i < 10 ? i : undefined}
        selectMode={inSelectMode}
        selected={Boolean(selectedSet?.has(tr.id))}
        cardStyle={cardStyle}
        minimalMeta={minimalMeta}
        searchBadge={searchBadge}
        onPress={() => {
          if (inSelectMode) {
            handleToggleSelectFile(tr.id);
            return;
          }
          onBeforePlay?.(tr);
          isAutoTransitionRef.current = false;
          playTrack(tr, tracks);
        }}
        onOpenMenu={() => openTrackMenu(tr)}
        onDownload={() => startDownload(tr)}
        onFavorite={() => toggleFavorite(tr)}
        onPlayNext={() => handlePlayNext(tr)}
        onAddToPlaylist={() => setPlaylistPickerTrack(tr)}
        onCopyLink={
          tr.source === 'youtube' && (tr.externalURL || tr.youtubeVideoId)
            ? () => handleCopyLink(tr)
            : undefined
        }
        copied={copiedTrackId === tr.id}
        onDelete={allowDelete ? () => confirmDeleteOfflineTrack(tr) : undefined}
      />
    ));
  };

  const renderShelf = (title: string, tracks: Track[]) => (
    <View style={styles.section}>
      <Text style={[styles.secTitle, { paddingHorizontal: isTablet ? 24 : 16, textAlign: isRTL ? 'right' : 'left' }]}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: isTablet ? 24 : 16, gap: 14 }}>
        {tracks.map((t) => (
          <SpringPressable
            key={t.id}
            pressScale={0.96}
            onPress={() => {
              isAutoTransitionRef.current = false;
              playTrack(t, tracks);
            }}
            style={{ width: 144 }}>
            <View style={{ position: 'relative' }}>
              <Artwork uri={t.artworkURL} videoUri={getTrackVideoThumbUri(t)} size={144} radius={13} accent={theme.accent} iconSize={30} />
              <TouchableOpacity
                onPressIn={(e) => { e?.stopPropagation?.(); }}
                onPress={(e) => { e?.stopPropagation?.(); openTrackMenu(t); }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel={isRTL ? 'خيارات الأغنية' : 'Track options'}
                style={{ position: 'absolute', top: 6, left: 6, width: 26, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.48)', alignItems: 'center', justifyContent: 'center' }}>
                <MoreDotsIcon size={14} color="#FFFFFF" />
              </TouchableOpacity>
              {isTrackDownloaded(t) && (
                <View style={styles.cardCheckBadge} pointerEvents="none">
                  <DownloadedCheckBadge size={14} />
                </View>
              )}
            </View>
            <Text numberOfLines={1} style={[styles.cardTitle, { textAlign: isRTL ? 'right' : 'left' }]}>{cleanTrackTitle(t.title)}</Text>
            <Text numberOfLines={1} style={[styles.cardSub, { textAlign: isRTL ? 'right' : 'left' }]}>{t.artist}</Text>
          </SpringPressable>
        ))}
      </ScrollView>
    </View>
  );

  const unreadCount = otaUpdate && otaDismissedVersion !== otaUpdate.otaVersion ? 1 : 0;
  const listBottomPad = ((currentTrack || activeYTTrack || activeLocalVideo) ? 184 : 118) + (filesSelectMode ? 78 : 0);
  const libraryContentContainerStyle = useMemo(
    () => ({
      paddingBottom: listBottomPad,
      width: '100%' as const,
      maxWidth: contentMaxW,
      alignSelf: 'center' as const,
    }),
    [listBottomPad, contentMaxW],
  );
  const orderedLibraryCatKeys = useMemo(
    () => normalizeLibraryCatOrder(libraryCategoryOrder),
    [libraryCategoryOrder],
  );
  const libraryPillItems = useMemo<
    Record<LibraryCatKey, { key: LibraryCatKey; label: string; count?: number; icon: string }>
  >(
    () => ({
      downloaded: { key: 'downloaded', label: s.downloaded, count: state.offlineTracks.length, icon: '↓' },
      favorites: { key: 'favorites', label: s.favorites, count: state.favorites.length, icon: '♥' },
      songs: { key: 'songs', label: s.allSongs, count: allLibraryTracks.length, icon: '♪' },
      fetcher: { key: 'fetcher', label: isRTL ? 'تنزيل' : 'Download', count: undefined, icon: '⇩' },
      stats: { key: 'stats', label: isRTL ? 'إحصائياتي' : 'Stats', count: undefined, icon: 'stats' },
    }),
    [
      s.downloaded,
      s.favorites,
      s.allSongs,
      state.offlineTracks.length,
      state.favorites.length,
      allLibraryTracks.length,
      isRTL,
    ],
  );
  const handleLibraryPillSelect = useCallback(
    (key: LibraryCatKey) => {
      if (key === 'stats') {
        setShowStats(true);
        return;
      }
      navigateLibrarySection(key);
    },
    [navigateLibrarySection],
  );
  const handleLibraryOrderChange = useCallback((nextOrder: LibraryCatKey[]) => {
    const normalized = normalizeLibraryCatOrder(nextOrder);
    libOrderRef.current = normalized;
    setLibraryCategoryOrder(normalized);
  }, []);
  const handleLibraryOrderCommit = useCallback(
    (finalOrder: LibraryCatKey[]) => {
      const normalized = normalizeLibraryCatOrder(finalOrder);
      libOrderRef.current = normalized;
      setLibraryCategoryOrder(normalized);
      saveLibraryCatOrder(normalized);
      scheduleCloudPush();
    },
    [saveLibraryCatOrder, scheduleCloudPush],
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <AcrylicBackdrop themeStyle={state.themeStyle} accent={theme.accent} />
      <SafeAreaView style={{ backgroundColor: 'transparent', zIndex: 20 }}>
        <StatusBar barStyle={colors.statusBar} />
        {tab !== 'search' && (
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              {
                opacity: headerCollapsedAnim,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(60,60,67,0.14)',
                overflow: 'hidden',
              },
            ]}>
            <LiquidGlassLayer isDark={isDark} radius={0} variant="sheet" />
          </Animated.View>
        )}

        {/* Top Header (hidden on Search tab so Search pill bar sits cleanly at top) */}
        {tab !== 'search' && (() => {
          const pageTitle =
            tab === 'home'
              ? (isRTL ? 'الرئيسية' : 'Home')
              : tab === 'browse'
                ? (isRTL ? 'الفيديوهات' : 'Videos')
                : tab === 'settings'
                  ? s.settings
                  : s.tabLibrary;
          return (
        <View style={[styles.header, { flexDirection: isRTL ? 'row-reverse' : 'row', paddingHorizontal: isTablet ? 24 : 16, position: 'relative' }]}>
          <Animated.Text
            style={[
              styles.headerTitle,
              {
                opacity: headerCollapsedAnim.interpolate({
                  inputRange: [0, 0.75, 1],
                  outputRange: [1, 0, 0],
                }),
                transform: [
                  {
                    translateY: headerCollapsedAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -8],
                    }),
                  },
                  {
                    scale: headerCollapsedAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [1, 0.94],
                    }),
                  },
                ],
              },
            ]}>
            {pageTitle}
          </Animated.Text>

          {/* Centered Compact Title when collapsed on scroll */}
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 64,
              right: 64,
              top: 0,
              bottom: 0,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: headerCollapsedAnim,
              transform: [
                {
                  translateY: headerCollapsedAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [6, 0],
                  }),
                },
              ],
            }}>
            <Text
              numberOfLines={1}
              style={{
                color: colors.text,
                fontSize: 17,
                fontWeight: '600',
                letterSpacing: -0.3,
              }}>
              {pageTitle}
            </Text>
          </Animated.View>

          <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
            {tab !== 'settings' ? (
              <TouchableOpacity
                onPress={() => {
                  triggerTapHaptic();
                  handleTabPress('settings');
                }}
                activeOpacity={0.75}
                accessibilityLabel={s.settings}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  shadowColor: '#000000',
                  shadowOpacity: isDark ? 0.25 : 0.08,
                  shadowRadius: 8,
                  shadowOffset: { width: 0, height: 2 },
                }}>
                <LiquidGlassLayer isDark={isDark} radius={22} variant="pill" />
                <TabSettingsIcon
                  size={23}
                  color={colors.text}
                  active={false}
                  bgColor={isDark ? '#24252B' : '#F4F6F9'}
                />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => {
                  triggerTapHaptic();
                  const backTo = prevTabRef.current && prevTabRef.current !== 'settings' ? prevTabRef.current : 'home';
                  handleTabPress(backTo);
                }}
                activeOpacity={0.75}
                accessibilityLabel={isRTL ? 'رجوع' : 'Back'}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  shadowColor: '#000000',
                  shadowOpacity: isDark ? 0.25 : 0.08,
                  shadowRadius: 8,
                  shadowOffset: { width: 0, height: 2 },
                }}>
                <LiquidGlassLayer isDark={isDark} radius={22} variant="pill" />
                <BackChevronIcon size={20} color={colors.text} isRTL={isRTL} />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => {
                dismissAllInputs();
                setShowNotifications(true);
                handleCheckOTA();
              }}
              activeOpacity={0.75}
              accessibilityLabel={isRTL ? 'الإشعارات' : 'Notifications'}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                alignItems: 'center',
                justifyContent: 'center',
                shadowColor: '#000000',
                shadowOpacity: isDark ? 0.25 : 0.08,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 2 },
              }}>
              <View style={[StyleSheet.absoluteFillObject, { borderRadius: 22, overflow: 'hidden' }]}>
                <LiquidGlassLayer isDark={isDark} radius={22} variant="pill" />
              </View>
              <NotificationBellIcon size={23} color={colors.text} />
              {unreadCount > 0 && (
                <View
                  style={{
                    position: 'absolute',
                    top: -2,
                    right: -2,
                    minWidth: 17,
                    height: 17,
                    borderRadius: 8.5,
                    backgroundColor: '#FF3B30',
                    paddingHorizontal: 4,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderWidth: 1.5,
                    borderColor: colors.bg,
                  }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '700', lineHeight: 12 }}>
                    {unreadCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>
          );
        })()}
      </SafeAreaView>

      {/* Main Content (extends edge-to-edge to bottom: 0 behind floating bars) */}
      <Animated.View style={{ flex: 1, opacity: tabFadeAnim, transform: [{ translateX: tabSlideAnim }], position: 'relative' }}>
        <MemoTabPane active={tab === 'home'}>
          <Animated.ScrollView
            ref={homeScrollRef as any}
            onScroll={onNativeMainScroll}
            scrollEventThrottle={16}
            removeClippedSubviews
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            refreshControl={
              <RefreshControl
                refreshing={pullRefreshing}
                onRefresh={handlePullToRefresh}
                tintColor={theme.accent}
                colors={[theme.accent]}
              />
            }
            contentContainerStyle={{ paddingBottom: listBottomPad }}>
            <SpeedDialGrid
              tracks={visibleSpeedDialTracks}
              pinnedIds={pinnedIdSet}
              downloadedIds={downloadedIdSet}
              currentTrackId={currentTrack?.id}
              isTrackDownloaded={isTrackDownloaded}
              accent={theme.accent}
              isRTL={isRTL}
              onPlayTrack={onPlaySpeedDialTrack}
              onTogglePin={handleTogglePinTrack}
              onOpenMenu={openHomeTrackMenu}
            />
            <View style={styles.section}>
              <Text style={[styles.secTitle, { paddingHorizontal: isTablet ? 24 : 16, textAlign: isRTL ? 'right' : 'left' }]}>{s.recentlyPlayed}</Text>
              {visibleRecent.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: isTablet ? 24 : 16, gap: 14 }}>
                  {visibleRecent.map((t) => {
                    const isActiveRec = Boolean(currentTrack?.id && t.id === currentTrack.id);
                    return (
                    <SpringPressable
                      key={`rec-${t.id}`}
                      onPress={() => playTrack(t, visibleRecent)}
                      style={{ width: 142 }}>
                      <View
                        style={[
                          { position: 'relative', borderRadius: 14 },
                          isActiveRec && {
                            borderWidth: 2,
                            borderColor: theme.accent,
                            shadowColor: theme.accent,
                            shadowOpacity: 0.4,
                            shadowRadius: 8,
                            shadowOffset: { width: 0, height: 2 },
                          },
                        ]}>
                        <Artwork uri={t.artworkURL} videoUri={getTrackVideoThumbUri(t)} size={isActiveRec ? 138 : 142} radius={13} accent={theme.accent} iconSize={30} />
                        <TouchableOpacity
                          onPressIn={(e) => e?.stopPropagation?.()}
                          onPress={(e) => { e?.stopPropagation?.(); openHomeTrackMenu(t, true); }}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          accessibilityLabel={isRTL ? 'خيارات الأغنية' : 'Track options'}
                          style={{ position: 'absolute', top: 6, left: 6, width: 26, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.48)', alignItems: 'center', justifyContent: 'center' }}>
                          <MoreDotsIcon size={14} color="#FFFFFF" />
                        </TouchableOpacity>
                        {isTrackDownloaded(t) && (
                          <View style={styles.cardCheckBadge} pointerEvents="none">
                            <DownloadedCheckBadge size={14} />
                          </View>
                        )}
                      </View>
                      <Text numberOfLines={1} style={[styles.cardTitle, { textAlign: isRTL ? 'right' : 'left' }]}>{cleanTrackTitle(t.title)}</Text>
                      <Text numberOfLines={1} style={[styles.cardSub, { textAlign: isRTL ? 'right' : 'left' }]}>{t.artist}</Text>
                    </SpringPressable>
                    );
                  })}
                </ScrollView>
              ) : (
                <Text style={{ color: colors.textMuted, fontSize: 13.5, paddingHorizontal: isTablet ? 24 : 16, textAlign: isRTL ? 'right' : 'left' }}>
                  {isRTL
                    ? 'الأغاني التي تشغّلها ستظهر هنا فوراً للوصول السريع.'
                    : 'Songs you play will appear right here for quick access.'}
                </Text>
              )}
            </View>
            {downloadedShelfTracks.length > 0 && renderShelf(s.downloadedShelf, downloadedShelfTracks)}
            {topPicksTracks.length > 0 && (
              <View style={styles.section}>
                <Text style={[styles.secTitle, { paddingHorizontal: isTablet ? 24 : 16, textAlign: isRTL ? 'right' : 'left' }]}>{s.topPicks}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: isTablet ? 24 : 16, gap: 14 }}>
                  {topPicksTracks.map((t) => (
                    <SpringPressable
                      key={t.id}
                      onPress={() => playTrack(t, trendingTracks)}
                      style={styles.heroCard}>
                      <Artwork uri={t.artworkURL} videoUri={getTrackVideoThumbUri(t)} width={220} height={240} radius={16} accent={theme.accent} iconSize={44} />
                      <TouchableOpacity
                        onPressIn={(e) => { e?.stopPropagation?.(); }}
                        onPress={(e) => { e?.stopPropagation?.(); openHomeTrackMenu(t); }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityLabel={isRTL ? 'خيارات الأغنية' : 'Track options'}
                        style={{ position: 'absolute', top: 8, left: 8, width: 28, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.48)', alignItems: 'center', justifyContent: 'center' }}>
                        <MoreDotsIcon size={15} color="#FFFFFF" />
                      </TouchableOpacity>
                      {isTrackDownloaded(t) && (
                        <View style={[styles.cardCheckBadge, { bottom: 8, right: 8 }]} pointerEvents="none">
                          <DownloadedCheckBadge size={15} />
                        </View>
                      )}
                      <View style={styles.heroOverlay}>
                        <Text style={styles.heroGenre}>{t.genre.toUpperCase()}</Text>
                        <Text numberOfLines={2} style={styles.heroTitle}>{cleanTrackTitle(t.title)}</Text>
                        <Text numberOfLines={1} style={styles.heroArtist}>{t.artist}</Text>
                      </View>
                    </SpringPressable>
                  ))}
                </ScrollView>
              </View>
            )}
            {loadingHome && trendingTracks.length === 0 && <ActivityIndicator color={theme.accent} style={{ marginVertical: 40 }} />}
            {focusTracks.length > 0 && renderShelf(s.focus, focusTracks)}
            {trendingPlaylists.length > 0 && (
              <View style={styles.section}>
                <Text style={[styles.secTitle, { paddingHorizontal: isTablet ? 24 : 16, textAlign: isRTL ? 'right' : 'left' }]}>{s.featuredPlaylists}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: isTablet ? 24 : 16, gap: 14 }}>
                  {trendingPlaylists.map((pl) => (
                    <SpringPressable key={pl.id} onPress={() => openPlaylist(pl)} style={{ width: 150 }}>
                      <Artwork uri={pl.artworkURL} size={150} radius={13} accent={theme.accent} iconSize={30} />
                      <Text numberOfLines={1} style={[styles.cardTitle, { textAlign: isRTL ? 'right' : 'left' }]}>{pl.name}</Text>
                      <Text style={[styles.cardSub, { textAlign: isRTL ? 'right' : 'left' }]}>Audius</Text>
                    </SpringPressable>
                  ))}
                </ScrollView>
              </View>
            )}
            {trendingShelfTracks.length > 0 && (
              <View style={styles.section}>
                <Text style={[styles.secTitle, { paddingHorizontal: isTablet ? 24 : 16, textAlign: isRTL ? 'right' : 'left' }]}>{s.trendingNow}</Text>
                <View style={{ width: '100%', maxWidth: contentMaxW, alignSelf: 'center' }}>
                  {renderTrackList(trendingShelfTracks, true)}
                </View>
              </View>
            )}
          </Animated.ScrollView>
        </MemoTabPane>

        <MemoTabPane active={tab === 'browse'} mounted={Boolean(visitedTabs.browse)}>
          <VideosTab
            isRTL={isRTL}
            accent={theme.accent}
            isActive={tab === 'browse'}
            hasMiniPlayer={Boolean(currentTrack || activeYTTrack || activeLocalVideo)}
            onToast={showToast}
            onScroll={handleMainScroll}
            onPlayVideo={(item) => {
              if (playCountTimerRef.current) {
                clearTimeout(playCountTimerRef.current);
                playCountTimerRef.current = null;
              }
              try { NativeAudio.pause(); } catch {}
              setIsPlaying(false);
              if (activeYTTrack) {
                setActiveYTTrack(null);
                setYtExpanded(false);
              }
              setActiveLocalVideo(null);
              setLocalVideoExpanded(false);
              const videoUri = item.uri || (item.path.startsWith('file://') ? item.path : `file://${item.path}`);
              if (NativeVideoCover?.presentFullScreenVideo) {
                NativeVideoCover.presentFullScreenVideo(videoUri, {}, item.title).catch(() => {});
              } else {
                setActiveLocalVideo(item);
                setLocalVideoExpanded(true);
              }
            }}
            onAddToDownloads={(track) => {
              persist((prev) => ({
                ...prev,
                offlineTracks: [
                  track,
                  ...prev.offlineTracks.filter(
                    (x) => x.id !== track.id && (!track.localPath || x.localPath !== track.localPath),
                  ),
                ],
              }));
              NativeStorage.getStorageUsage().then(setStorageBytes).catch(() => {});
            }}
            onAudioExtracted={(track) => {
              persist((prev) => ({
                ...prev,
                offlineTracks: [track, ...prev.offlineTracks.filter((x) => x.id !== track.id)],
              }));
              NativeStorage.getStorageUsage().then(setStorageBytes).catch(() => {});
            }}
          />
        </MemoTabPane>

        <MemoTabPane active={tab === 'library'} mounted={Boolean(visitedTabs.library)}>
          <View
            {...libEdgePan.panHandlers}
            onLayout={(e) => { libEdgeWidthRef.current = e.nativeEvent.layout.width || 390; }}
            style={{ flex: 1 }}>
          {(() => {
            const orderedKeys = orderedLibraryCatKeys;
            const firstNonStats = orderedKeys.find((k) => k !== 'stats') || 'songs';
            const activePillKey = librarySection === 'menu' ? firstNonStats : librarySection;
            const isTrackSection =
              librarySection === 'downloaded' ||
              librarySection === 'menu' ||
              librarySection === 'favorites' ||
              librarySection === 'songs';
            const allVisibleSelected =
              filesSelectMode &&
              librarySortedTracks.length > 0 &&
              Boolean(selectedIdSet) &&
              librarySortedTracks.every((t) => selectedIdSet!.has(t.id));

            return (
              <View style={{ flex: 1 }}>
                <View style={{ width: '100%', maxWidth: contentMaxW, alignSelf: 'center' }}>
                  <MemoDraggableLibraryPillBar
                    order={orderedKeys}
                    items={libraryPillItems}
                    activeKey={activePillKey}
                    isDark={isDark}
                    isRTL={isRTL}
                    accent={theme.accent}
                    textColor={colors.text}
                    textSecondaryColor={colors.textSecondary}
                    isTablet={isTablet}
                    onSelectTab={handleLibraryPillSelect}
                    onOrderChange={handleLibraryOrderChange}
                    onOrderCommit={handleLibraryOrderCommit}
                  />
                </View>

                {isTrackSection && filesSelectMode && (
                  <View
                    style={{
                      width: '100%',
                      maxWidth: contentMaxW,
                      alignSelf: 'center',
                      paddingHorizontal: 16,
                      marginBottom: 8,
                    }}>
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
                        {isRTL ? `${selectedFileIds.length} محدد` : `${selectedFileIds.length} selected`}
                      </Text>
                      <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
                        {librarySortedTracks.length > 0 && (
                          <TouchableOpacity
                            onPress={() => handleSelectAllVisibleFiles(librarySortedTracks.map((t) => t.id))}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                            <Text style={{ color: theme.accent, fontSize: 13, fontWeight: '700' }}>
                              {allVisibleSelected
                                ? isRTL ? 'إلغاء تحديد الكل' : 'Deselect All'
                                : isRTL ? 'تحديد الكل' : 'Select All'}
                            </Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          onPress={handleCancelFilesSelectMode}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                          <Text style={{ color: colors.textSecondary, fontSize: 13, fontWeight: '700' }}>
                            {isRTL ? 'إلغاء' : 'Cancel'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                )}

                <Animated.View style={{ flex: 1, opacity: libFadeAnim, transform: [{ translateX: libSlideAnim }], position: 'relative' }}>
                <View style={{ flex: 1, display: isTrackSection ? 'flex' : 'none' }}>
                  <VirtualizedTrackList
                    listRef={libraryFlatListRef}
                    tracks={librarySortedTracks}
                    currentTrackId={currentTrack?.id}
                    isPlaying={isPlaying}
                    favoriteIds={favoriteIdSet}
                    isTrackDownloaded={isTrackDownloaded}
                    dlProgress={dlProgress}
                    accent={theme.accent}
                    isRTL={isRTL}
                    allowDelete={librarySection === 'downloaded'}
                    selectMode={filesSelectMode}
                    selectedIdSet={selectedIdSet}
                    cardStyle
                    copiedTrackId={copiedTrackId}
                    onPressTrack={handleLibraryListTrackPress}
                    onOpenMenu={openTrackMenu}
                    onDownload={startDownload}
                    onFavorite={toggleFavorite}
                    onPlayNext={handlePlayNext}
                    onAddToPlaylist={handleAddToPlaylistRow}
                    onCopyLink={handleCopyLink}
                    onDelete={confirmDeleteOfflineTrack}
                    onScroll={handleMainScroll}
                    contentContainerStyle={libraryContentContainerStyle}
                    ListHeaderComponent={null}
                  />
                </View>

                <Animated.ScrollView
                  ref={libraryScrollRef as any}
                  onScroll={onNativeMainScroll}
                  scrollEventThrottle={16}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="interactive"
                  style={{ flex: 1, display: !isTrackSection ? 'flex' : 'none' }}
                  contentContainerStyle={libraryContentContainerStyle}>
                  {/* Circular Liquid Glass Back Header only when inside Playlists sub-view */}
                  {librarySection === 'playlists' && (
                    <View
                      style={{
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                        gap: 10,
                        paddingHorizontal: isTablet ? 24 : 16,
                        marginBottom: 10,
                      }}>
                      <SpringPressable
                        pressScale={0.92}
                        onPress={() => {
                          triggerTapHaptic();
                          navigateLibrarySection(getDefaultLibraryTab());
                        }}
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 18,
                          shadowColor: '#000',
                          shadowOpacity: isDark ? 0.28 : 0.10,
                          shadowRadius: 8,
                          shadowOffset: { width: 0, height: 2 },
                          elevation: 4,
                        }}>
                        <View style={{ width: 36, height: 36, borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                          <LiquidGlassLayer isDark={isDark} radius={18} variant="pill" />
                          <BackChevronIcon size={17} color={colors.text} isRTL={isRTL} />
                        </View>
                      </SpringPressable>
                      <Text
                        style={{
                          fontSize: 22,
                          fontWeight: '700',
                          letterSpacing: -0.4,
                          color: colors.text,
                        }}>
                        {s.playlists}
                      </Text>
                    </View>
                  )}

                  {(fetcherMounted || librarySection === 'fetcher') && (
                    <View style={{ display: librarySection === 'fetcher' ? 'flex' : 'none' }}>
                      <MemoMediaFetcherSection
                      offlineTracks={state.offlineTracks}
                      folders={state.fileFolders || []}
                      storageBytes={storageBytes}
                      dlProgress={dlProgress}
                      activeDownloadsMeta={activeDownloadsMeta}
                      accent={theme.accent}
                      cardBg={theme.card}
                      borderColor={theme.border}
                      isRTL={isRTL}
                      onImportFiles={handleImportFiles}
                      onCreateFolder={(name) => {
                        const f = { id: `fld-${Date.now()}`, name };
                        persist((prev) => ({ ...prev, fileFolders: [...(prev.fileFolders || []), f] }));
                      }}
                      onDeleteFolder={(folderId) => {
                        persist((prev) => ({
                          ...prev,
                          fileFolders: (prev.fileFolders || []).filter((x) => x.id !== folderId),
                          offlineTracks: prev.offlineTracks.map((x) => (x.folderId === folderId ? { ...x, folderId: undefined } : x)),
                        }));
                      }}
                      onMoveTrackToFolder={(trackId, folderId) => {
                        persist((prev) => ({
                          ...prev,
                          offlineTracks: prev.offlineTracks.map((x) => (x.id === trackId ? { ...x, folderId } : x)),
                        }));
                      }}
                      onRemoveDuplicates={async (ids) => {
                        const idSet = new Set(ids);
                        const toDelete = stateRef.current.offlineTracks.filter((x) => idSet.has(x.id));
                        for (const tr of toDelete) {
                          if (tr.localFileName) await NativeStorage.deleteFile(tr.localFileName);
                        }
                        persist((prev) => ({
                          ...prev,
                          offlineTracks: prev.offlineTracks.filter((x) => !idSet.has(x.id)),
                        }));
                        setStorageBytes(await NativeStorage.getStorageUsage());
                      }}
                      onStartDownload={(track, dlUrl, ext, meta) => {
                        const safeUrl = dlUrl.includes(' ') ? encodeURI(dlUrl) : dlUrl;
                        pendingDlMetaRef.current[track.id] = track;
                        pendingDlSourceRef.current[track.id] = { source: meta.source, fallbackNote: meta.fallbackNote };
                        dlSpeedRef.current[track.id] = { startAt: Date.now(), totalBytes: 0, lastAt: Date.now(), lastPct: 0.02, emaBps: 0 };
                        setDlProgress((prev) => ({ ...prev, [track.id]: 0.02 }));
                        setActiveDownloadsMeta((prev) => ({
                          ...prev,
                          [track.id]: { ...meta, quality: `${meta.quality} · ...` },
                        }));
                        NativeStorage.downloadTrackWithHeaders(track.id, safeUrl, ext, meta.headers);

                        // Transparent 1-byte diagnostic probe so stuck 2% bars report exact HTTP status or file size
                        const ctrl = new AbortController();
                        const timer = setTimeout(() => ctrl.abort(), 10000);
                        const probeHeaders: Record<string, string> = {
                          ...(meta.headers && Object.keys(meta.headers).length > 0 ? meta.headers : { 'User-Agent': 'iDMusic/2.0 iOS' }),
                          Range: meta.headers?.Range || 'bytes=0-0',
                        };
                        fetch(safeUrl, {
                          method: 'GET',
                          credentials: 'omit',
                          headers: probeHeaders,
                          signal: ctrl.signal,
                        })
                          .then((res) => {
                            clearTimeout(timer);
                            const status = res.status;
                            const cr = res.headers.get('content-range') || '';
                            const cl = res.headers.get('content-length') || '';
                            try { ctrl.abort(); } catch {}
                            if (!pendingDlMetaRef.current[track.id]) return;
                            if (status >= 400) {
                              NativeStorage.cancelDownload(track.id);
                              const srcInfo = pendingDlSourceRef.current[track.id];
                              delete pendingDlSourceRef.current[track.id];
                              delete dlSpeedRef.current[track.id];
                              delete pendingDlMetaRef.current[track.id];
                              setDlProgress((prev) => {
                                const copy = { ...prev };
                                delete copy[track.id];
                                return copy;
                              });
                              setActiveDownloadsMeta((prev) => {
                                const copy = { ...prev };
                                delete copy[track.id];
                                return copy;
                              });
                              const hostMatch = /^https?:\/\/([^/]+)/i.exec(safeUrl);
                              const host = hostMatch ? hostMatch[1] : 'server';
                              const srcTag = srcInfo?.source ? ` · ${srcInfo.source}` : '';
                              const fbNote = srcInfo?.fallbackNote ? `\n(${srcInfo.fallbackNote})` : '';
                              Alert.alert(
                                'iD Music',
                                stateRef.current.language === 'ar'
                                  ? `تعذّر التنزيل [download-probe${srcTag} · ${host}]: HTTP ${status}${fbNote}`
                                  : `Download failed [download-probe${srcTag} · ${host}]: HTTP ${status}${fbNote}`,
                              );
                              return;
                            }
                            const totalMatch = /\/(\d+)$/.exec(cr);
                            const totalBytes = totalMatch ? Number(totalMatch[1]) : Number(cl || 0);
                            if (dlSpeedRef.current[track.id] && totalBytes > 0) {
                              dlSpeedRef.current[track.id].totalBytes = totalBytes;
                            }
                            const sizeLabel =
                              totalBytes > 1024 * 1024
                                ? `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`
                                : totalBytes > 0
                                ? `${Math.max(1, Math.round(totalBytes / 1024))} KB`
                                : 'chunked';
                            setActiveDownloadsMeta((prev) =>
                              prev[track.id]
                                ? { ...prev, [track.id]: { ...prev[track.id], quality: `${meta.quality} · HTTP ${res.status} · ${sizeLabel}` } }
                                : prev,
                            );
                          })
                          .catch((e: any) => {
                            clearTimeout(timer);
                            if (!pendingDlMetaRef.current[track.id]) return;
                            const errText = e?.name === 'AbortError' ? 'timeout' : String(e?.message || 'network error').slice(0, 60);
                            setActiveDownloadsMeta((prev) =>
                              prev[track.id]
                                ? { ...prev, [track.id]: { ...prev[track.id], quality: `${meta.quality} · ${errText}` } }
                                : prev,
                            );
                          });
                      }}
                      onCancelDownload={(id) => {
                        NativeStorage.cancelDownload(id);
                        delete dlSpeedRef.current[id];
                        delete pendingDlMetaRef.current[id];
                        delete pendingDlSourceRef.current[id];
                        setDlProgress((prev) => {
                          const copy = { ...prev };
                          delete copy[id];
                          return copy;
                        });
                        setActiveDownloadsMeta((prev) => {
                          const copy = { ...prev };
                          delete copy[id];
                          return copy;
                        });
                      }}
                      onPlayTrack={(t, list) => playTrack(t, list)}
                      onLongPressTrack={openTrackMenu}
                      selectMode={filesSelectMode}
                      selectedIds={selectedFileIds}
                      onToggleSelectTrack={handleToggleSelectFile}
                      onSelectAllVisible={handleSelectAllVisibleFiles}
                      onCancelSelectMode={handleCancelFilesSelectMode}
                      onEnterSelectMode={() => {
                        setFilesSelectMode(true);
                        setSelectedFileIds([]);
                      }}
                      onRenameTrack={(id, newTitle) => {
                        persist((prev) => ({
                          ...prev,
                          offlineTracks: prev.offlineTracks.map((x) => (x.id === id ? { ...x, title: newTitle } : x)),
                          recentlyPlayed: prev.recentlyPlayed.map((x) => (x.id === id ? { ...x, title: newTitle } : x)),
                          favorites: prev.favorites.map((x) => (x.id === id ? { ...x, title: newTitle } : x)),
                        }));
                        if (currentTrack?.id === id) {
                          setCurrentTrack((prev) => (prev ? { ...prev, title: newTitle } : prev));
                        }
                      }}
                      onDeleteTrack={async (track) => {
                        if (track.localFileName) {
                          await NativeStorage.deleteFile(track.localFileName);
                        }
                        const cleanOrStrip = (list: Track[]) =>
                          list
                            .map((x) => {
                              const match = x.id === track.id || (track.localFileName && x.localFileName === track.localFileName);
                              if (!match) return x;
                              const hasOnline = Boolean(x.youtubeVideoId || (x.streamURL && !x.streamURL.startsWith('file://')));
                              return hasOnline ? { ...x, localPath: undefined, localFileName: undefined, isOffline: false } : null;
                            })
                            .filter((x): x is Track => Boolean(x));
                        if (currentTrackRef.current?.id === track.id) {
                          if (queueRef.current.length > 1) {
                            playNextRef.current?.();
                          } else {
                            NativeAudio.pause();
                            isPlayingRef.current = false;
                            setIsPlaying(false);
                            currentTrackRef.current = null;
                            setCurrentTrack(null);
                            setShowNowPlaying(false);
                          }
                        }
                        persist((prev) => ({
                          ...prev,
                          offlineTracks: prev.offlineTracks.filter((x) => x.id !== track.id),
                          recentlyPlayed: cleanOrStrip(prev.recentlyPlayed),
                          favorites: cleanOrStrip(prev.favorites),
                          recentSearchTracks: cleanOrStrip(prev.recentSearchTracks || []),
                          playlists: prev.playlists.map((pl) => ({ ...pl, tracks: cleanOrStrip(pl.tracks) })),
                        }));
                        setSpeedDialTracks((prev) => cleanOrStrip(prev));
                        setStorageBytes(await NativeStorage.getStorageUsage());
                      }}
                    />
                    </View>
                  )}

                  {librarySection === 'playlists' && (
                    <View style={{ paddingHorizontal: 16, gap: 12 }}>
                      <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', gap: 8 }}>
                        <TextInput
                          value={newPlaylistName}
                          onChangeText={setNewPlaylistName}
                          placeholder={s.playlistName}
                          placeholderTextColor="#777"
                          style={[styles.input, { flex: 1, backgroundColor: theme.card, color: colors.text, textAlign: isRTL ? 'right' : 'left' }]}
                        />
                        <TouchableOpacity
                          onPress={() => {
                            const n = newPlaylistName.trim();
                            if (!n) return;
                            const pl: Playlist = { id: `pl-${Date.now()}`, name: n, description: '', tracks: [] };
                            persist((prev) => ({ ...prev, playlists: [pl, ...prev.playlists] }));
                            setNewPlaylistName('');
                          }}
                          style={[styles.addBtn, { backgroundColor: theme.accent }]}>
                          <Text style={{ color: '#FFF', fontWeight: '700' }}>{s.add}</Text>
                        </TouchableOpacity>
                      </View>
                      {state.playlists.map((pl) => (
                        <TouchableOpacity key={pl.id} onPress={() => openPlaylist(pl)} style={[styles.libRow, { borderBottomColor: theme.border, paddingHorizontal: 0, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                          <Artwork uri={pl.tracks[0]?.artworkURL} videoUri={getTrackVideoThumbUri(pl.tracks[0])} size={50} radius={10} accent={theme.accent} iconSize={20} />
                          <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                            <Text style={styles.libLabel}>{pl.name}</Text>
                            <Text style={{ color: '#888', fontSize: 12 }}>{pl.tracks.length} tracks</Text>
                          </View>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </Animated.ScrollView>
                <Animated.View
                  pointerEvents="none"
                  style={[
                    StyleSheet.absoluteFillObject,
                    { backgroundColor: '#000000', opacity: libDimAnim },
                  ]}
                />
                </Animated.View>
              </View>
            );
          })()}
          </View>
        </MemoTabPane>

        <MemoTabPane active={tab === 'search'} mounted={Boolean(visitedTabs.search)}>
          <SafeAreaView style={{ flex: 1, paddingTop: Platform.OS === 'ios' ? 4 : 12 }}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
              {/* iOS 26 Morphing Liquid Glass Search Pill Bar */}
              <View
                style={{
                  paddingHorizontal: 16,
                  paddingTop: 6,
                  paddingBottom: 10,
                  width: '100%',
                  maxWidth: contentMaxW,
                  alignSelf: 'center',
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                  alignItems: 'center',
                  gap: 8,
                }}>
                <View
                  style={{
                    flex: 1,
                    flexDirection: isRTL ? 'row-reverse' : 'row',
                    alignItems: 'center',
                    height: 46,
                    borderRadius: 23,
                    borderCurve: 'continuous',
                    overflow: 'hidden',
                    paddingHorizontal: 10,
                    gap: 6,
                  }}>
                  <LiquidGlassLayer isDark={isDark} radius={23} variant="pill" />
                  <TouchableOpacity
                    onPress={() => handleTabPress(prevTabRef.current === 'search' ? 'home' : prevTabRef.current)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityLabel={isRTL ? 'رجوع' : 'Back'}
                    style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>
                    <BackChevronIcon size={18} color={colors.text} isRTL={isRTL} />
                  </TouchableOpacity>
                  <TextInput
                    ref={searchInputRef}
                    value={query}
                    onFocus={() => setSearchBarFocused(true)}
                    onBlur={() => {
                      if (!query.trim()) setSearchBarFocused(false);
                    }}
                    onChangeText={(t) => {
                      setQuery(t);
                      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
                      const trimmed = t.trim();
                      if (!trimmed) {
                        setHasSearched(false);
                        setSearchResults([]);
                        setYtSearchErr(null);
                        return;
                      }
                      if (trimmed.length >= 2) {
                        searchDebounceRef.current = setTimeout(() => {
                          runSearch(trimmed, searchFilter, false);
                        }, 250);
                      }
                    }}
                    onSubmitEditing={() => {
                      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
                      runSearch(undefined, undefined, true);
                    }}
                    returnKeyType="search"
                    autoCorrect={false}
                    placeholder={isRTL ? 'اكتب للبحث' : 'Type to search'}
                    placeholderTextColor={colors.textMuted}
                    style={{
                      flex: 1,
                      fontSize: 15.5,
                      color: colors.text,
                      textAlign: isRTL ? 'right' : 'left',
                      paddingVertical: 6,
                    }}
                  />
                  {query.length > 0 && (
                    <TouchableOpacity
                      onPress={() => {
                        if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
                        setQuery('');
                        setHasSearched(false);
                        setSearchResults([]);
                        setYtSearchErr(null);
                        searchInputRef.current?.focus();
                      }}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      accessibilityLabel={isRTL ? 'مسح' : 'Clear'}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 14,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.06)',
                      }}>
                      <Text style={{ color: colors.textSecondary, fontSize: 16, fontWeight: '600', lineHeight: 18 }}>×</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {(searchFocused || query.length > 0) && (
                  <Animated.View
                    style={{
                      opacity: searchCancelAnim,
                      transform: [
                        {
                          translateX: searchCancelAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [isRTL ? -18 : 18, 0],
                          }),
                        },
                      ],
                    }}>
                    <TouchableOpacity
                      activeOpacity={0.72}
                      onPress={() => {
                        triggerTapHaptic();
                        if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
                        setQuery('');
                        setHasSearched(false);
                        setSearchResults([]);
                        setYtSearchErr(null);
                        searchInputRef.current?.blur();
                        Keyboard.dismiss();
                        setSearchBarFocused(false);
                      }}
                      hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                      style={{ paddingHorizontal: 4, paddingVertical: 8 }}>
                      <Text style={{ color: theme.accent, fontSize: 15.5, fontWeight: '500' }}>
                        {s.cancel}
                      </Text>
                    </TouchableOpacity>
                  </Animated.View>
                )}
              </View>

              {hasSearched && searchResults.length > 0 ? (
                <VirtualizedTrackList
                  listRef={searchFlatListRef}
                  tracks={searchResults}
                  currentTrackId={currentTrack?.id}
                  isPlaying={isPlaying}
                  favoriteIds={favoriteIdSet}
                  isTrackDownloaded={isTrackDownloaded}
                  dlProgress={dlProgress}
                  accent={theme.accent}
                  isRTL={isRTL}
                  minimalMeta
                  searchBadge="YT"
                  copiedTrackId={copiedTrackId}
                  onPressTrack={handleSearchListTrackPress}
                  onOpenMenu={openTrackMenu}
                  onDownload={startDownload}
                  onFavorite={toggleFavorite}
                  onPlayNext={handlePlayNext}
                  onAddToPlaylist={handleAddToPlaylistRow}
                  onCopyLink={handleCopyLink}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="interactive"
                  contentContainerStyle={{
                    paddingBottom: listBottomPad,
                    width: '100%',
                    maxWidth: contentMaxW ? Math.min(contentMaxW, 880) : 880,
                    alignSelf: 'center',
                  }}
                  ListHeaderComponent={
                    <View>
                      {ytSearchErr && ytSearchErr !== 'missing_key' && ytSearchErr !== 'youtube_proxy_not_configured' && (
                        <View style={{ marginHorizontal: 16, marginBottom: 12, padding: 12, borderRadius: 12, backgroundColor: '#261416', gap: 6 }}>
                          <Text style={{ color: '#FF99A2', fontSize: 12.5, textAlign: isRTL ? 'right' : 'left', lineHeight: 18 }}>
                            {ytSearchErr}
                          </Text>
                        </View>
                      )}
                      {copiedTrackId && (
                        <View style={{ marginHorizontal: 16, marginBottom: 10, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10, backgroundColor: '#30D15826', alignSelf: 'center' }}>
                          <Text style={{ color: '#30D158', fontSize: 12.5, fontWeight: '700' }}>
                            {isRTL ? 'تم نسخ رابط الأغنية ✓' : 'Link copied to clipboard ✓'}
                          </Text>
                        </View>
                      )}
                      {instantLibraryMatches.length > 0 && (
                        <View style={{ marginBottom: 14, width: '100%' }}>
                          <View
                            style={{
                              flexDirection: isRTL ? 'row-reverse' : 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              paddingHorizontal: 16,
                              paddingBottom: 6,
                            }}>
                            <Text style={{ color: theme.accent, fontSize: 13, fontWeight: '800', letterSpacing: 0.2 }}>
                              {isRTL ? 'من مكتبتك · فوري' : 'From Your Library · Instant'}
                            </Text>
                            <Text style={{ color: colors.textMuted, fontSize: 11.5, fontWeight: '600' }}>
                              {instantLibraryMatches.length}
                            </Text>
                          </View>
                          {renderTrackList(instantLibraryMatches, false, false, (tr) => recordSearchResultTap(tr, query), false, false, true, 'Library')}
                        </View>
                      )}
                    </View>
                  }
                />
              ) : (
              <ScrollView
                ref={searchScrollRef}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                contentContainerStyle={{
                  paddingBottom: listBottomPad,
                  width: '100%',
                  maxWidth: contentMaxW,
                  alignSelf: 'center',
                }}>
                {ytSearchErr && ytSearchErr !== 'missing_key' && ytSearchErr !== 'youtube_proxy_not_configured' && (
                  <View style={{ marginHorizontal: 16, marginBottom: 12, padding: 12, borderRadius: 12, backgroundColor: '#261416', gap: 6 }}>
                    <Text style={{ color: '#FF99A2', fontSize: 12.5, textAlign: isRTL ? 'right' : 'left', lineHeight: 18 }}>
                      {ytSearchErr}
                    </Text>
                  </View>
                )}

                {copiedTrackId && (
                  <View style={{ marginHorizontal: 16, marginBottom: 10, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10, backgroundColor: '#30D15826', alignSelf: 'center' }}>
                    <Text style={{ color: '#30D158', fontSize: 12.5, fontWeight: '700' }}>
                      {isRTL ? 'تم نسخ رابط الأغنية ✓' : 'Link copied to clipboard ✓'}
                    </Text>
                  </View>
                )}

                {instantLibraryMatches.length > 0 && (
                  <View style={{ marginBottom: 14, width: '100%', maxWidth: 880, alignSelf: 'center' }}>
                    <View
                      style={{
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 16,
                        paddingBottom: 6,
                      }}>
                      <Text style={{ color: theme.accent, fontSize: 13, fontWeight: '800', letterSpacing: 0.2 }}>
                        {isRTL ? 'من مكتبتك · فوري' : 'From Your Library · Instant'}
                      </Text>
                      <Text style={{ color: colors.textMuted, fontSize: 11.5, fontWeight: '600' }}>
                        {instantLibraryMatches.length}
                      </Text>
                    </View>
                    {renderTrackList(instantLibraryMatches, false, false, (tr) => recordSearchResultTap(tr, query), false, false, true, 'Library')}
                  </View>
                )}

                {searching && searchResults.length === 0 ? (
                  <ActivityIndicator color={theme.accent} style={{ marginVertical: 40 }} />
                ) : hasSearched ? (
                    <View style={{ padding: 24, alignItems: 'center', gap: 12 }}>
                      <Text style={{ color: colors.textSecondary, textAlign: 'center', fontSize: 16 }}>{s.noResults}</Text>
                      <TouchableOpacity
                        onPress={() => NativeStorage.openInAppBrowser(`https://music.youtube.com/search?q=${encodeURIComponent(query.trim())}`)}
                        style={[styles.actionBtn, { backgroundColor: theme.card, paddingHorizontal: 20 }]}>
                        <Text style={{ color: '#FF453A', fontWeight: '700', fontSize: 14 }}>
                          {isRTL ? '▶ فتح في YouTube Music (داخل التطبيق)' : '▶ Open in YouTube Music (In-App)'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                ) : (state.recentSearchTracks?.length || 0) > 0 || state.recentSearches.length > 0 ? (
                  <View style={{ paddingTop: 4 }}>
                    {/* Header: Recent searches + Clear */}
                    <View
                      style={{
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 16,
                        marginBottom: 12,
                      }}>
                      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>
                        {isRTL ? 'عمليات البحث الأخيرة' : 'Recent searches'}
                      </Text>
                      <TouchableOpacity
                        onPress={() => persist((prev) => ({ ...prev, recentSearches: [], recentSearchTracks: [] }))}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                        <Text style={{ color: theme.accent, fontSize: 13.5, fontWeight: '600' }}>
                          {isRTL ? 'مسح السجل' : 'Clear'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {/* 1. Horizontal Thumbnail Row (Recently Opened Search Results) */}
                    {(state.recentSearchTracks?.length || 0) > 0 && (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={{ paddingHorizontal: 16, gap: 12, marginBottom: 14 }}>
                        {(state.recentSearchTracks || []).slice(0, 15).map((t) => (
                          <TouchableOpacity
                            key={`rst-${t.id}`}
                            activeOpacity={0.8}
                            onPress={() => playTrack(t, state.recentSearchTracks || [])}
                            style={{ width: 110 }}>
                            <View style={{ position: 'relative' }}>
                              <Artwork uri={t.artworkURL} videoUri={getTrackVideoThumbUri(t)} size={110} radius={10} accent={theme.accent} iconSize={26} />
                              <TouchableOpacity
                                onPressIn={(e) => { e?.stopPropagation?.(); }}
                                onPress={(e) => { e?.stopPropagation?.(); openTrackMenu(t); }}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                accessibilityLabel={isRTL ? 'خيارات الأغنية' : 'Track options'}
                                style={{ position: 'absolute', top: 5, left: 5, width: 24, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.52)', alignItems: 'center', justifyContent: 'center' }}>
                                <MoreDotsIcon size={13} color="#FFFFFF" />
                              </TouchableOpacity>
                              {isTrackDownloaded(t) && (
                                <View style={{ position: 'absolute', bottom: 5, right: 5 }} pointerEvents="none">
                                  <DownloadedCheckBadge size={13} />
                                </View>
                              )}
                            </View>
                            <Text
                              numberOfLines={1}
                              style={{
                                color: colors.text,
                                fontSize: 12.5,
                                fontWeight: '600',
                                marginTop: 6,
                                textAlign: isRTL ? 'right' : 'left',
                              }}>
                              {cleanTrackTitle(t.title)}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    )}

                    {/* 2. Vertical List of Recent Text Search Queries */}
                    {state.recentSearches.map((r) => (
                      <TouchableOpacity
                        key={`rsq-${r}`}
                        activeOpacity={0.65}
                        onPress={() => {
                          setQuery(r);
                          runSearch(r, searchFilter, true);
                        }}
                        onLongPress={() => {
                          Alert.alert(
                            r,
                            isRTL ? 'حذف من سجل البحث؟' : 'Remove from search history?',
                            [
                              { text: s.cancel, style: 'cancel' },
                              {
                                text: isRTL ? 'حذف' : 'Remove',
                                style: 'destructive',
                                onPress: () =>
                                  persist((prev) => ({
                                    ...prev,
                                    recentSearches: prev.recentSearches.filter((x) => x !== r),
                                  })),
                              },
                            ],
                          );
                        }}
                        style={{
                          flexDirection: isRTL ? 'row-reverse' : 'row',
                          alignItems: 'center',
                          paddingHorizontal: 16,
                          paddingVertical: 11,
                          gap: 14,
                        }}>
                        <HistoryClockIcon size={18} color={colors.textMuted} />
                        <Text
                          numberOfLines={1}
                          style={{
                            flex: 1,
                            color: colors.text,
                            fontSize: 15,
                            fontWeight: '500',
                            textAlign: isRTL ? 'right' : 'left',
                          }}>
                          {r}
                        </Text>
                        <TouchableOpacity
                          onPress={() => {
                            setQuery(r);
                            searchInputRef.current?.focus();
                          }}
                          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                          accessibilityLabel={isRTL ? 'تعبئة البحث' : 'Fill search'}
                          style={{ padding: 4 }}>
                          <DiagonalFillArrowIcon size={16} color={colors.textSecondary} isRTL={isRTL} />
                        </TouchableOpacity>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <View style={{ paddingTop: 10, paddingHorizontal: 16, gap: 12 }}>
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: 22,
                        fontWeight: '800',
                        letterSpacing: -0.3,
                        textAlign: isRTL ? 'right' : 'left',
                        marginBottom: 2,
                      }}>
                      {isRTL ? 'اكتشف' : 'Discover'}
                    </Text>

                    {[
                      {
                        key: 'charts',
                        colors: ['#1E90FF', '#0284C7', '#0369A1'],
                        title: isRTL ? 'الأكثر رواجاً' : 'Top Charts',
                        sub: isRTL ? 'أقوى الأغاني العالمية هذا الأسبوع' : "The week's top songs around the world",
                        onPress: () => {
                          const q = 'Top Hits 2026';
                          setQuery(q);
                          runSearch(q, searchFilter, true);
                        },
                      },
                      {
                        key: 'arabic_turkish',
                        colors: ['#0F172A', '#1E3A8A', '#1E1B4B'],
                        title: isRTL ? 'عربي وتركي' : 'Arabic & Turkish Hits',
                        sub: isRTL ? 'مختارات طرب وموسيقى متجددة يومياً' : 'Most played Arabic & Turkish tracks',
                        onPress: () => {
                          const q = 'أغاني عربية تركية';
                          setQuery(q);
                          runSearch(q, searchFilter, true);
                        },
                      },
                      {
                        key: 'favorites',
                        colors: ['#FB923C', '#EA580C', '#C2410C'],
                        title: isRTL ? 'أغانيك المفضلة' : 'My Favorites',
                        sub: isRTL ? 'استمع لقائمة أغانيك المفضلة فوراً' : 'Jump straight to your liked tracks',
                        onPress: () => {
                          setLibrarySection('favorites');
                          setTab('library');
                        },
                      },
                    ].map((card) => (
                      <TouchableOpacity
                        key={card.key}
                        activeOpacity={0.86}
                        onPress={() => {
                          try { NativeHaptics?.selection?.(); } catch {}
                          card.onPress();
                        }}
                        style={{
                          height: 112,
                          borderRadius: 24,
                          borderCurve: 'continuous',
                          overflow: 'hidden',
                          shadowColor: card.colors[1],
                          shadowOpacity: isDark ? 0.35 : 0.22,
                          shadowRadius: 14,
                          shadowOffset: { width: 0, height: 6 },
                          elevation: 3,
                        }}>
                        {LinearGradient ? (
                          <LinearGradient
                            colors={card.colors}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 1 }}
                            style={StyleSheet.absoluteFillObject}
                          />
                        ) : (
                          <View style={[StyleSheet.absoluteFillObject, { backgroundColor: card.colors[1] }]} />
                        )}
                        <View
                          style={{
                            flex: 1,
                            justifyContent: 'center',
                            paddingHorizontal: 22,
                            alignItems: isRTL ? 'flex-end' : 'flex-start',
                            gap: 5,
                          }}>
                          <Text
                            style={{
                              color: '#FFFFFF',
                              fontSize: 22,
                              fontWeight: '800',
                              letterSpacing: -0.3,
                              textAlign: isRTL ? 'right' : 'left',
                            }}>
                            {card.title}
                          </Text>
                          <Text
                            style={{
                              color: 'rgba(255,255,255,0.86)',
                              fontSize: 13.5,
                              fontWeight: '600',
                              textAlign: isRTL ? 'right' : 'left',
                            }}>
                            {card.sub}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </ScrollView>
              )}
            </KeyboardAvoidingView>
          </SafeAreaView>
        </MemoTabPane>

        <MemoTabPane active={tab === 'settings'} mounted={Boolean(visitedTabs.settings)}>
          <Animated.ScrollView
            ref={settingsScrollRef as any}
            onScroll={onNativeMainScroll}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              paddingHorizontal: isTablet ? 24 : 16,
              paddingTop: 6,
              paddingBottom: listBottomPad,
              gap: 20,
              width: '100%',
              maxWidth: contentMaxW,
              alignSelf: 'center',
            }}>
            {/* 1. Profile / iD Music Account Row (Inline compact Sign Out pill) */}
            <View>
              <Text style={[styles.setHead, { paddingHorizontal: 6, marginBottom: 8, textAlign: isRTL ? 'right' : 'left' }]}>
                {isRTL ? 'الحساب' : 'Account'}
              </Text>
              <View style={[styles.setCard, { overflow: 'hidden', padding: 14, gap: 10 }]}>
                {cloudSession ? (
                  <View style={{ gap: 10 }}>
                    <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 12 }}>
                      <View
                        style={{
                          width: 46,
                          height: 46,
                          borderRadius: 23,
                          overflow: 'hidden',
                          backgroundColor: theme.accent + (isDark ? '33' : '1F'),
                          borderWidth: 1.5,
                          borderColor: theme.accent + '66',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}>
                        {cloudSession.photoURL && /^https?:\/\//i.test(cloudSession.photoURL) ? (
                          <Image
                            source={{ uri: cloudSession.photoURL }}
                            style={{ width: 46, height: 46, borderRadius: 23 }}
                            resizeMode="cover"
                          />
                        ) : (
                          <Text style={{ color: isDark ? '#FFFFFF' : theme.accent, fontSize: 17, fontWeight: '700', letterSpacing: 0.4 }}>
                            {(cloudSession.displayName || cloudSession.email || 'ID')
                              .trim()
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((w) => w[0]?.toUpperCase() || '')
                              .join('') || 'ID'}
                          </Text>
                        )}
                      </View>
                      <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                        <Text numberOfLines={1} style={{ color: colors.text, fontSize: 16, fontWeight: '600', letterSpacing: -0.25 }}>
                          {cloudSession.displayName}
                        </Text>
                        <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 13, marginTop: 1 }}>
                          {cloudSession.email}
                        </Text>
                      </View>
                      <SpringPressable
                        pressScale={0.92}
                        disabled={cloudBusy}
                        accessibilityLabel={isRTL ? 'مزامنة الآن' : 'Sync now'}
                        onPress={async () => {
                          if (!cloudSession || cloudAuthBusyRef.current) return;
                          cloudAuthBusyRef.current = true;
                          setCloudBusy(true);
                          try {
                            const res = await reconcileAndSyncCloud(cloudSession, true);
                            if (res?.error) {
                              showToast(res.error);
                            } else if (res?.summary) {
                              showToast(
                                isRTL
                                  ? `✓ تمت المزامنة · الكلمات: ${res.summary.lyricsCount}`
                                  : `✓ Synced · Lyrics: ${res.summary.lyricsCount}`,
                              );
                            }
                          } finally {
                            cloudAuthBusyRef.current = false;
                            setCloudBusy(false);
                          }
                        }}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 17,
                          backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.06)',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}>
                        {cloudBusy ? (
                          <ActivityIndicator size="small" color={theme.accent} />
                        ) : (
                          <SFSymbol name="arrow.triangle.2.circlepath" size={16} weight="semibold" color={theme.accent} />
                        )}
                      </SpringPressable>
                      <SpringPressable
                        pressScale={0.94}
                        onPress={async () => {
                          const tok = cloudSession?.idToken;
                          if (tok && tok.startsWith('idm_')) {
                            fetch(`${SYNC_BASE_URL}/api/auth/logout`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
                              body: JSON.stringify({ sessionToken: tok }),
                            }).catch(() => {});
                          }
                          await saveCloudSession(null);
                          setCloudSession(null);
                          setCloudMsg(null);
                        }}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 6.5,
                          borderRadius: 999,
                          backgroundColor: isDark ? 'rgba(255,69,58,0.16)' : 'rgba(255,59,48,0.10)',
                          flexShrink: 0,
                        }}>
                        <Text style={{ color: isDark ? '#FF453A' : '#FF3B30', fontWeight: '600', fontSize: 13 }}>
                          {isRTL ? 'خروج' : 'Sign Out'}
                        </Text>
                      </SpringPressable>
                    </View>
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    <SpringPressable
                      pressScale={0.97}
                      disabled={isGoogleLoading}
                      onPress={async () => {
                        if (googleAuthBusyRef.current) return;
                        googleAuthBusyRef.current = true;
                        setIsGoogleLoading(true);
                        setCloudMsg(null);
                        const authUrl =
                          'https://accounts.google.com/o/oauth2/v2/auth' +
                          '?client_id=126148816930-0juniq9sv050hqa1bsf71hlcvamictpg.apps.googleusercontent.com' +
                          '&redirect_uri=' + encodeURIComponent('https://daghimen2002-bit.github.io/id-music-updates/ota/v3/drive-callback.html') +
                          '&response_type=token' +
                          '&scope=' + encodeURIComponent('openid email profile') +
                          '&prompt=select_account';
                        try {
                          const nativeRes = await Promise.race([
                            signInWithGoogleNative(authUrl, 'idmusic'),
                            new Promise<never>((_, rej) =>
                              setTimeout(
                                () => rej({ code: 'GOOGLE_AUTH_TIMEOUT', message: isRTL ? 'انتهت مهلة تسجيل الدخول عبر Google' : 'Google sign-in timed out' }),
                                60000,
                              ),
                            ),
                          ]);
                          if (nativeRes?.url) {
                            await handleDeepLinkURL(nativeRes.url);
                            return;
                          }
                          Linking.openURL(authUrl).catch(() => {
                            setCloudMsg(isRTL ? 'تعذر فتح المتصفح' : 'Could not open browser');
                          });
                        } catch (err: any) {
                          const code = String(err?.code || '');
                          if (code === 'GOOGLE_AUTH_CANCELLED' || code === 'GOOGLE_AUTH_REPLACED') return;
                          setCloudMsg(err?.message || (isRTL ? 'تعذر تسجيل الدخول عبر Google' : 'Google sign-in failed'));
                        } finally {
                          googleAuthBusyRef.current = false;
                          setIsGoogleLoading(false);
                        }
                      }}
                      style={{
                        backgroundColor: isDark ? '#FFFFFF' : '#111111',
                        width: '100%',
                        paddingVertical: 13,
                        borderRadius: 14,
                        borderCurve: 'continuous',
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 10,
                      }}>
                      {isGoogleLoading ? (
                        <ActivityIndicator size="small" color={isDark ? '#111111' : '#FFFFFF'} />
                      ) : (
                        <Text style={{ color: '#4285F4', fontWeight: '900', fontSize: 16 }}>G</Text>
                      )}
                      <Text style={{ color: isDark ? '#111111' : '#FFFFFF', fontWeight: '700', fontSize: 15 }}>
                        {isGoogleLoading
                          ? isRTL ? 'جاري تسجيل الدخول...' : 'Signing in...'
                          : isRTL ? 'تسجيل الدخول عبر Google' : 'Sign in with Google'}
                      </Text>
                    </SpringPressable>

                    {Platform.OS === 'ios' && (
                      <SpringPressable
                        pressScale={0.97}
                        disabled={isAppleLoading}
                        onPress={async () => {
                          if (appleAuthBusyRef.current) return;
                          appleAuthBusyRef.current = true;
                          setIsAppleLoading(true);
                          setCloudMsg(null);
                          try {
                            const appleRes = await Promise.race([
                              signInWithAppleNative(),
                              new Promise<never>((_, rej) =>
                                setTimeout(
                                  () => rej({ code: 'APPLE_AUTH_TIMEOUT', message: isRTL ? 'انتهت مهلة Apple. تأكد من تفعيل Sign in with Apple للتطبيق في التوقيع' : 'Apple sign-in timed out. Ensure the Sign in with Apple capability is in the signed app.' }),
                                  60000,
                                ),
                              ),
                            ]);
                            if (!appleRes?.user) {
                              setCloudMsg(isRTL ? 'يتطلب تسجيل الدخول بـ Apple تحديث التطبيق' : 'Apple Sign-In requires updated binary');
                              return;
                            }
                            const profileKey = `idmusic_apple_profile_${appleRes.user}`;
                            let cachedEmail = '';
                            let cachedName = '';
                            try {
                              const raw = FastKV.getString(profileKey);
                              if (raw) {
                                const parsed = JSON.parse(raw);
                                cachedEmail = parsed?.email || '';
                                cachedName = parsed?.fullName || '';
                              }
                            } catch {}
                            const finalEmail = appleRes.email || cachedEmail || 'Apple ID';
                            const finalName = appleRes.fullName || cachedName || (finalEmail !== 'Apple ID' ? finalEmail : 'Apple User');
                            try {
                              FastKV.set(profileKey, JSON.stringify({ email: finalEmail, fullName: finalName }));
                            } catch {}
                            const ses: CloudSession = {
                              uid: `apple_${appleRes.user}`,
                              email: finalEmail,
                              displayName: finalName,
                              idToken: appleRes.identityToken || `apple_${appleRes.user}`,
                              refreshToken: appleRes.authorizationCode || '',
                            };
                            saveCloudSession(ses);
                            setCloudSession(ses);
                            setCloudMsg(isRTL ? 'تم تسجيل الدخول عبر Apple ✓' : 'Signed in with Apple ✓');
                            showToast(isRTL ? 'تم تسجيل الدخول عبر Apple ✓' : 'Signed in with Apple ✓');
                          } catch (err: any) {
                            const code = String(err?.code || '');
                            if (code !== 'APPLE_AUTH_CANCELLED' && code !== 'APPLE_AUTH_REPLACED') {
                              setCloudMsg(err?.message || (isRTL ? 'تعذر تسجيل الدخول عبر Apple' : 'Apple Sign-In failed'));
                              showToast(isRTL ? 'فشل تسجيل الدخول عبر Apple' : 'Apple Sign-In failed');
                            }
                          } finally {
                            appleAuthBusyRef.current = false;
                            setIsAppleLoading(false);
                          }
                        }}
                        style={{
                          backgroundColor: isDark ? '#000000' : '#000000',
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.12)',
                          width: '100%',
                          paddingVertical: 13,
                          borderRadius: 14,
                          borderCurve: 'continuous',
                          flexDirection: isRTL ? 'row-reverse' : 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 9,
                        }}>
                        {isAppleLoading ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <SFSymbol name="apple.logo" size={17} weight="semibold" color="#FFFFFF" />
                        )}
                        <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>
                          {isAppleLoading
                            ? isRTL ? 'جاري تسجيل الدخول...' : 'Signing in...'
                            : isRTL ? 'تسجيل الدخول عبر Apple' : 'Sign in with Apple'}
                        </Text>
                      </SpringPressable>
                    )}
                  </View>
                )}
                {cloudMsg && (
                  <Text style={{ color: isDark ? '#4ADE80' : '#15803D', fontSize: 12.5, fontWeight: '600', textAlign: isRTL ? 'right' : 'left' }}>
                    {cloudMsg}
                  </Text>
                )}
              </View>
            </View>

            {/* 2. Language — Sleek Segmented Pill (ع | EN) */}
            <View>
              <Text style={[styles.setHead, { paddingHorizontal: 6, marginBottom: 8, textAlign: isRTL ? 'right' : 'left' }]}>
                {s.language}
              </Text>
              <View
                style={[
                  styles.setCard,
                  {
                    padding: 4,
                    borderRadius: 16,
                    borderCurve: 'continuous',
                    flexDirection: 'row',
                    direction: 'ltr',
                    gap: 4,
                  },
                ]}>
                {(['ar', 'en'] as AppLang[]).map((l) => {
                  const selected = state.language === l;
                  return (
                    <TouchableOpacity
                      key={l}
                      activeOpacity={0.78}
                      onPress={() => {
                        try { NativeHaptics?.selection?.(); } catch {}
                        persist((prev) => ({ ...prev, language: l }));
                      }}
                      style={{
                        flex: 1,
                        height: 38,
                        borderRadius: 12,
                        borderCurve: 'continuous',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: selected
                          ? theme.accent
                          : 'transparent',
                      }}>
                      <Text
                        style={{
                          color: selected ? colors.accentContrast : colors.textSecondary,
                          fontSize: l === 'ar' ? 16 : 14.5,
                          fontWeight: selected ? '700' : '600',
                          letterSpacing: l === 'en' ? 0.4 : 0,
                        }}>
                        {l === 'ar' ? 'ع' : 'EN'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* 3. Power Tools (Ultra-Clean Apple Music Grouped List) */}
            {(NativeWifiTransfer || NativeSystem) ? (
              <View>
                <Text style={[styles.setHead, { paddingHorizontal: 6, marginBottom: 8, textAlign: isRTL ? 'right' : 'left' }]}>
                  {isRTL ? 'أدوات متقدمة' : 'POWER TOOLS'}
                </Text>
                <View style={[styles.setCard, { backgroundColor: 'transparent', overflow: 'hidden', padding: 0, gap: 0 }]}>
                  <LiquidGlassLayer isDark={isDark} radius={22} variant="card" />
                  {NativeWifiTransfer ? (
                    <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, minHeight: 52, paddingVertical: 10 }}>
                      <SettingsIconBadge size={24}>
                        <WifiSvgIcon size={20} color={colors.textSecondary} />
                      </SettingsIconBadge>
                      <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                        <Text style={{ color: colors.text, fontSize: 16, fontWeight: '400' }}>
                          {isRTL ? 'نقل عبر Wi-Fi' : 'Wi-Fi File Transfer'}
                        </Text>
                        {wifiRunning && wifiUrl ? (
                          <Text numberOfLines={1} style={{ color: theme.accent, fontSize: 12.5, fontWeight: '500', marginTop: 1 }}>
                            {wifiUrl}
                          </Text>
                        ) : null}
                      </View>
                      <Switch
                        value={wifiRunning}
                        style={{ alignSelf: 'center', flexShrink: 0 }}
                        trackColor={{ true: theme.accent, false: isDark ? '#3A3A3C' : '#CBD5E1' }}
                        ios_backgroundColor={isDark ? '#3A3A3C' : '#CBD5E1'}
                        onValueChange={async (on) => {
                          try {
                            if (on) {
                              const res = await NativeWifiTransfer.startServer(8080);
                              const url = String(res?.url || (res?.ip && res?.port ? `http://${res.ip}:${res.port}` : ''));
                              setWifiRunning(Boolean(res?.running ?? true));
                              setWifiUrl(url);
                              if (url) showToast(url);
                            } else {
                              await NativeWifiTransfer.stopServer();
                              setWifiRunning(false);
                              setWifiUrl('');
                            }
                          } catch {
                            setWifiRunning(false);
                          }
                        }}
                      />
                    </View>
                  ) : null}

                  {/* AI Lyrics (Gemini) — Clean single row with Edit pill when saved */}
                  <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.08)', marginLeft: isRTL ? 14 : 48, marginRight: isRTL ? 48 : 14 }} />
                  <View style={{ paddingHorizontal: 14, paddingVertical: 11, gap: 10 }}>
                    <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 12, minHeight: 30 }}>
                      <SettingsIconBadge size={24}>
                        <SparklesSvgIcon size={20} color={colors.textSecondary} />
                      </SettingsIconBadge>
                      <Text style={{ flex: 1, color: colors.text, fontSize: 16, fontWeight: '400', textAlign: isRTL ? 'right' : 'left' }}>
                        {isRTL ? 'كلمات الأغاني (Gemini)' : 'AI Lyrics (Gemini)'}
                      </Text>
                      {geminiKeySaved && !geminiEditing ? (
                        <TouchableOpacity
                          activeOpacity={0.75}
                          onPress={() => {
                            triggerTapHaptic();
                            setGeminiEditing(true);
                            setGeminiKeyVisible(false);
                          }}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 5.5,
                            borderRadius: 999,
                            backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(60,60,67,0.08)',
                          }}>
                          <Text style={{ color: theme.accent, fontSize: 13, fontWeight: '600' }}>
                            {geminiSavedFlash ? (isRTL ? 'تم ✓' : 'Saved ✓') : (isRTL ? 'تعديل' : 'Edit')}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>

                    {(!geminiKeySaved || geminiEditing) && (
                      <>
                        <TextInput
                          value={geminiKeyDraft}
                          onChangeText={setGeminiKeyDraft}
                          secureTextEntry={!geminiKeyVisible}
                          autoCapitalize="none"
                          autoCorrect={false}
                          placeholder={isRTL ? 'الصق مفتاح Gemini API هنا...' : 'Paste Gemini API key...'}
                          placeholderTextColor={colors.placeholder}
                          style={{
                            width: '100%',
                            height: 40,
                            borderRadius: 12,
                            borderCurve: 'continuous',
                            paddingHorizontal: 12,
                            fontSize: 14,
                            color: colors.text,
                            backgroundColor: colors.inputBg,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: colors.border,
                            textAlign: 'left',
                            writingDirection: 'ltr',
                          }}
                        />
                        <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                          <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={async () => {
                              Keyboard.dismiss();
                              const clean = geminiKeyDraft.trim();
                              if (!clean) {
                                await clearGeminiApiKey();
                                setGeminiKeyDraft('');
                                setGeminiKeySaved(false);
                                setGeminiEditing(false);
                                return;
                              }
                              await saveGeminiApiKey(clean);
                              setGeminiKeyDraft(clean);
                              setGeminiKeySaved(true);
                              setGeminiEditing(false);
                              setGeminiSavedFlash(true);
                              if (geminiSaveTimerRef.current) clearTimeout(geminiSaveTimerRef.current);
                              geminiSaveTimerRef.current = setTimeout(() => {
                                setGeminiSavedFlash(false);
                              }, 1500);
                            }}
                            style={{
                              paddingHorizontal: 16,
                              paddingVertical: 8,
                              borderRadius: 11,
                              borderCurve: 'continuous',
                              backgroundColor: theme.accent,
                            }}>
                            <Text style={{ color: colors.accentContrast, fontSize: 13.5, fontWeight: '600' }}>
                              {isRTL ? 'حفظ' : 'Save'}
                            </Text>
                          </TouchableOpacity>
                          {geminiEditing && (
                            <TouchableOpacity
                              activeOpacity={0.78}
                              onPress={() => {
                                Keyboard.dismiss();
                                setGeminiEditing(false);
                              }}
                              style={{
                                paddingHorizontal: 14,
                                paddingVertical: 8,
                                borderRadius: 11,
                                borderCurve: 'continuous',
                                backgroundColor: colors.chipBg,
                                borderWidth: StyleSheet.hairlineWidth,
                                borderColor: colors.border,
                              }}>
                              <Text style={{ color: colors.textSecondary, fontSize: 13.5, fontWeight: '500' }}>
                                {isRTL ? 'إلغاء' : 'Cancel'}
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </>
                    )}
                  </View>
                </View>
              </View>
            ) : null}

            {/* 6. Contact Us */}
            <View>
              <Text style={[styles.setHead, { paddingHorizontal: 6, marginBottom: 8, textAlign: isRTL ? 'right' : 'left' }]}>
                {isRTL ? 'تواصل معنا' : 'Stay in touch'}
              </Text>
              <View style={[styles.setCard, { overflow: 'hidden', padding: 14 }]}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => {
                    const prefill = isRTL
                      ? 'مرحباً، لدي فكرة أو اقتراح لتطبيق iD Music:'
                      : 'Hi, I have an idea or suggestion for iD Music:';
                    const waUrl = `https://wa.me/201044161977?text=${encodeURIComponent(prefill)}`;
                    Linking.openURL(waUrl).catch(() => {
                      Clipboard.setString('+201044161977');
                      showToast(isRTL ? 'تم نسخ الرقم +20 104 416 1977' : 'Copied +20 104 416 1977');
                    });
                  }}
                  onLongPress={() => {
                    Clipboard.setString('+201044161977');
                    showToast(isRTL ? 'تم نسخ الرقم +20 104 416 1977' : 'Copied +20 104 416 1977');
                  }}
                  style={{
                    flexDirection: isRTL ? 'row-reverse' : 'row',
                    alignItems: 'center',
                    gap: 12,
                  }}>
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 13,
                      borderCurve: 'continuous',
                      backgroundColor: '#25D366',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      shadowColor: '#25D366',
                      shadowOpacity: 0.35,
                      shadowRadius: 8,
                      shadowOffset: { width: 0, height: 3 },
                    }}>
                    <WhatsAppIcon size={25} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                    <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>
                      iDaghamin
                    </Text>
                    <Text
                      style={{
                        color: isDark ? '#4ADE80' : '#16A34A',
                        fontSize: 13.5,
                        fontWeight: '700',
                        marginTop: 1,
                        writingDirection: 'ltr',
                        textAlign: 'left',
                      }}>
                      +20 104 416 1977
                    </Text>
                    <Text
                      style={{
                        color: colors.textSecondary,
                        fontSize: 12,
                        marginTop: 2,
                        textAlign: isRTL ? 'right' : 'left',
                      }}>
                      {isRTL
                        ? 'عندك فكرة أو اقتراح للبرنامج؟ راسلني على واتساب'
                        : 'Have an idea or suggestion? Chat on WhatsApp'}
                    </Text>
                  </View>
                  <ChevronIcon size={16} color={colors.textSecondary} isRTL={isRTL} />
                </TouchableOpacity>
              </View>
            </View>
          </Animated.ScrollView>

        </MemoTabPane>
        {LinearGradient ? (
          <LinearGradient
            pointerEvents="none"
            colors={[colors.bg, colors.bg + '00']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 18, zIndex: 12 }}
          />
        ) : null}
      </Animated.View>

      {/* True Floating Bottom Overlay (absolute-locked layers so Modal dismiss never drops Mini-Player or hides Tab Bar) */}
      <View pointerEvents="box-none" style={[StyleSheet.absoluteFillObject, { backgroundColor: 'transparent', zIndex: 30 }]}>
        {LinearGradient ? (
          <LinearGradient
            pointerEvents="none"
            colors={
              isDark
                ? ['rgba(0,0,0,0)', 'rgba(0,0,0,0.42)']
                : ['rgba(242,242,247,0)', 'rgba(242,242,247,0.58)']
            }
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 42 }}
          />
        ) : null}
        {/* Floating iOS 26 Liquid Glass Batch Action Bar for Library Multi-Select */}
        {tab === 'library' && librarySection !== 'menu' && librarySection !== 'playlists' && filesSelectMode && (() => {
          const disabled = selectedFileIds.length === 0;
          const delColor = isDark ? '#FF453A' : '#FF3B30';
          const hasMiniBar = Boolean(
            (currentTrack && !activeYTTrack) ||
              (activeYTTrack && !ytExpanded) ||
              (activeLocalVideo && !localVideoExpanded),
          );
          const barW = isTablet ? Math.min(560, winW - 28) : winW - 28;
          const barLeft = isTablet ? Math.round((winW - barW) / 2) : 14;
          const solidBacking = isDark ? 'rgba(28,28,32,0.92)' : 'rgba(255,255,255,0.96)';
          const rowDir = isRTL ? ('row-reverse' as const) : ('row' as const);
          const divColor = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(60,60,67,0.16)';
          return (
            <View
              style={{
                position: 'absolute',
                left: barLeft,
                width: barW,
                bottom: MINI_BOTTOM_OFFSET + (hasMiniBar ? 74 : 0),
                borderRadius: 24,
                borderCurve: 'continuous',
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.48 : 0.16,
                shadowRadius: 18,
                shadowOffset: { width: 0, height: 8 },
                elevation: 14,
                zIndex: 38,
              }}>
              <View
                style={{
                  borderRadius: 24,
                  borderCurve: 'continuous',
                  overflow: 'hidden',
                  paddingVertical: 10,
                  paddingHorizontal: 10,
                  flexDirection: rowDir,
                  alignItems: 'center',
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: isDark ? 'rgba(255,255,255,0.18)' : 'rgba(60,60,67,0.14)',
                }}>
                <LiquidGlassLayer
                  isDark={isDark}
                  radius={24}
                  variant="pill"
                  tintColor={solidBacking}
                />
                <TouchableOpacity
                  disabled={disabled}
                  onPress={handleBatchShareFiles}
                  activeOpacity={0.75}
                  style={{ flex: 1, flexDirection: rowDir, alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6, opacity: disabled ? 0.38 : 1 }}>
                  <ShareTrayIcon size={18} color={colors.text} />
                  <Text numberOfLines={1} style={{ color: colors.text, fontSize: 13.5, fontWeight: '600', letterSpacing: -0.2 }}>
                    {isRTL ? 'مشاركة' : 'Share'}
                  </Text>
                </TouchableOpacity>
                <View style={{ width: StyleSheet.hairlineWidth, height: 22, backgroundColor: divColor }} />
                <TouchableOpacity
                  disabled={disabled}
                  onPress={handleBatchFavoriteFiles}
                  activeOpacity={0.75}
                  style={{ flex: 1, flexDirection: rowDir, alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6, opacity: disabled ? 0.38 : 1 }}>
                  <HeartVectorIcon size={18} color="#FF3B30" filled bgColor={solidBacking} />
                  <Text numberOfLines={1} style={{ color: colors.text, fontSize: 13.5, fontWeight: '600', letterSpacing: -0.2 }}>
                    {isRTL ? 'المفضلة' : 'Favorite'}
                  </Text>
                </TouchableOpacity>
                <View style={{ width: StyleSheet.hairlineWidth, height: 22, backgroundColor: divColor }} />
                <TouchableOpacity
                  disabled={disabled}
                  onPress={handleBatchDeleteFiles}
                  activeOpacity={0.75}
                  style={{ flex: 1, flexDirection: rowDir, alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6, opacity: disabled ? 0.38 : 1 }}>
                  <TrashIcon size={18} color={delColor} />
                  <Text numberOfLines={1} style={{ color: delColor, fontSize: 13.5, fontWeight: '600', letterSpacing: -0.2 }}>
                    {isRTL ? 'حذف' : 'Delete'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })()}

        {/* Floating Liquid Glass Mini-Player Capsule (Exact Match to Tab Bar) */}
        {currentTrack && !activeYTTrack && !activeLocalVideo && (
          <Animated.View
            ref={miniPlayerWrapRef}
            pointerEvents="auto"
            style={[
              styles.miniOuter,
              {
                bottom: MINI_BOTTOM_OFFSET,
                left: isTablet ? Math.round((winW - Math.min(560, winW - 32)) / 2) : 16,
                width: isTablet ? Math.min(560, winW - 32) : winW - 32,
                shadowOpacity: isDark ? 0.34 : 0.11,
                opacity: collapseAnim.interpolate({
                  inputRange: [0, 0.45, 1],
                  outputRange: [1, 0, 0],
                }),
                transform: [
                  {
                    translateY: collapseAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, MINI_BOTTOM_OFFSET - TAB_BAR_BOTTOM_OFFSET],
                    }),
                  },
                  {
                    scale: collapseAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [1, 0.94],
                    }),
                  },
                ],
              },
            ]}>
            <View style={styles.miniClip}>
              <LiquidGlassLayer isDark={isDark} radius={28} variant="pill" />
              <View
                {...miniPanResponder.panHandlers}
                style={[styles.mini, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                <TouchableOpacity
                  activeOpacity={0.9}
                  onPressIn={() => triggerTapHaptic()}
                  onPress={() => {
                    dismissAllInputs();
                    setShowNowPlaying(true);
                  }}
                  style={{ flex: 1, flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 11, overflow: 'hidden' }}>
                  <Animated.View
                    style={{
                      flex: 1,
                      flexDirection: isRTL ? 'row-reverse' : 'row',
                      alignItems: 'center',
                      gap: 11,
                      opacity: miniSwipeOpacity,
                      transform: [{ translateX: miniSwipeX }],
                    }}>
                    <View style={{ borderRadius: 12, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)' }}>
                      <Artwork uri={currentTrack.artworkURL} videoUri={getTrackVideoThumbUri(currentTrack)} size={42} radius={11} accent={theme.accent} iconSize={18} />
                    </View>
                    <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start', overflow: 'hidden' }}>
                      <MarqueeText
                        text={cleanTrackTitle(currentTrack.title)}
                        isRTL={isRTL}
                        style={[styles.miniTitle, { color: isDark ? '#FFFFFF' : '#000000', fontWeight: '600' }]}
                      />
                      <Text numberOfLines={1} style={[styles.miniSub, { color: isDark ? 'rgba(255,255,255,0.72)' : 'rgba(60,60,67,0.72)', fontWeight: '400' }]}>
                        {currentTrack.artist}
                      </Text>
                    </View>
                  </Animated.View>
                </TouchableOpacity>
                <MiniShazamBars
                  active={isPlaying}
                  color={theme.accent}
                  trackId={currentTrack.id}
                  localPath={currentTrack.localPath}
                  duration={duration || currentTrack.duration || 0}
                />
                <View style={{ flexDirection: 'row', direction: 'ltr', alignItems: 'center', gap: 2 }}>
                  <TouchableOpacity
                    onPressIn={() => triggerTapHaptic()}
                    onPress={togglePlay}
                    hitSlop={{ top: 12, bottom: 12, left: 10, right: 10 }}
                    style={{ padding: 8 }}>
                    {isPlaying
                      ? <PauseIcon size={20} color={isDark ? '#FFFFFF' : '#111827'} />
                      : <PlayIcon size={20} color={isDark ? '#FFFFFF' : '#111827'} />}
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPressIn={() => triggerTapHaptic()}
                    onPress={playNext}
                    hitSlop={{ top: 12, bottom: 12, left: 10, right: 10 }}
                    style={{ padding: 8 }}>
                    <NextIcon size={20} color={isDark ? '#FFFFFF' : '#111827'} />
                  </TouchableOpacity>
                </View>
              </View>
              <View
                style={[
                  styles.miniProgressTrack,
                  { backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)' },
                ]}>
                <MiniProgressBar duration={duration} accent={isDark ? '#22C55E' : '#0B6B32'} />
              </View>
            </View>
          </Animated.View>
        )}

        {/* Persistent Built-in Official YouTube IFrame Player (Full Screen or Mini-Dock) */}
        <YouTubePlayerModal
          track={activeYTTrack}
          expanded={ytExpanded}
          accent={theme.accent}
          isRTL={isRTL}
          isFavorite={activeYTTrack ? isFav(activeYTTrack.id) : false}
          customLyrics={findCustomLyricsForTrack(activeYTTrack, state.customLyrics, customLyricsMetaRef.current)}
          bottomOffset={MINI_BOTTOM_OFFSET}
          upNextTracks={(() => {
            const seen = new Set<string>();
            if (activeYTTrack?.youtubeVideoId) seen.add(activeYTTrack.youtubeVideoId);
            const list: Track[] = [];
            for (const cand of [...ytUpNextQueue, ...(speedDialTracks || []), ...(state.recentlyPlayed || []), ...(state.favorites || [])]) {
              if (!cand?.youtubeVideoId || seen.has(cand.youtubeVideoId)) continue;
              seen.add(cand.youtubeVideoId);
              list.push(cand);
            }
            return list;
          })()}
          onSelectUpNext={(t) => {
            if (!t) return;
            setYtUpNextQueue((prev) => prev.filter((x) => x.id !== t.id && x.youtubeVideoId !== t.youtubeVideoId));
            playTrack(t);
          }}
          onProgress={(timeSec, playing) => {
            const vid = activeYTTrackRef.current?.youtubeVideoId || '';
            if (vid) {
              const keepPlaying = AppState.currentState !== 'active' ? ytPlaybackPosRef.current.isPlaying : playing;
              ytPlaybackPosRef.current = { videoId: vid, timeSec, isPlaying: keepPlaying };
            }
          }}
          onMorePress={(t) => {
            openTrackMenu(t);
          }}
          onToggleFavorite={() => activeYTTrack && toggleFavorite(activeYTTrack)}
          onExpand={() => setYtExpanded(true)}
          onCollapse={() => setYtExpanded(false)}
          onSaveLyrics={handleSaveCurrentLyrics}
          onOpenGeminiSettings={handleOpenGeminiSettings}
          onClose={() => {
            ytPlaybackPosRef.current = { videoId: '', timeSec: 0, isPlaying: false };
            setActiveYTTrack(null);
            setYtExpanded(false);
          }}
        />

        {/* Persistent Local Video Player (swipe down minimizes into Mini-Player instead of closing) */}
        <LocalVideoPlayerOverlay
          video={activeLocalVideo}
          expanded={localVideoExpanded}
          accent={theme.accent}
          isRTL={isRTL}
          bottomOffset={MINI_BOTTOM_OFFSET}
          hasPrev={Boolean(activeLocalVideo)}
          hasNext={Boolean(activeLocalVideo)}
          onPrev={() => {
            if (!activeLocalVideo) return;
            const list = state.offlineTracks || [];
            const idx = list.findIndex(
              (x) => x.id === activeLocalVideo.id || (activeLocalVideo.path && x.localPath?.replace(/^file:\/\//i, '') === activeLocalVideo.path.replace(/^file:\/\//i, '')),
            );
            if (idx >= 0 && list.length > 1) {
              const target = list[(idx - 1 + list.length) % list.length];
              const isVid =
                target.genre === 'Video' ||
                /\.(mp4|mov|m4v)(\?|$)/i.test(String(target.localPath || target.localFileName || ''));
              if (isVid && target.localPath) {
                openLocalVideoTrack(target);
              } else {
                setActiveLocalVideo(null);
                setLocalVideoExpanded(false);
                playTrack(target, list);
              }
              return;
            }
            try {
              const raw = FastKV.getString('idmusic_gallery_videos_v1');
              const vids: GalleryVideoItem[] = raw ? JSON.parse(raw) : [];
              if (Array.isArray(vids) && vids.length > 1) {
                const vi = vids.findIndex((v) => v.id === activeLocalVideo.id || v.path === activeLocalVideo.path);
                const nextVid = vids[((vi >= 0 ? vi : 0) - 1 + vids.length) % vids.length];
                if (nextVid) setActiveLocalVideo(nextVid);
              }
            } catch {}
          }}
          onNext={() => {
            if (!activeLocalVideo) return;
            const list = state.offlineTracks || [];
            const idx = list.findIndex(
              (x) => x.id === activeLocalVideo.id || (activeLocalVideo.path && x.localPath?.replace(/^file:\/\//i, '') === activeLocalVideo.path.replace(/^file:\/\//i, '')),
            );
            if (idx >= 0 && list.length > 1) {
              const target = list[(idx + 1) % list.length];
              const isVid =
                target.genre === 'Video' ||
                /\.(mp4|mov|m4v)(\?|$)/i.test(String(target.localPath || target.localFileName || ''));
              if (isVid && target.localPath) {
                openLocalVideoTrack(target);
              } else {
                setActiveLocalVideo(null);
                setLocalVideoExpanded(false);
                playTrack(target, list);
              }
              return;
            }
            try {
              const raw = FastKV.getString('idmusic_gallery_videos_v1');
              const vids: GalleryVideoItem[] = raw ? JSON.parse(raw) : [];
              if (Array.isArray(vids) && vids.length > 1) {
                const vi = vids.findIndex((v) => v.id === activeLocalVideo.id || v.path === activeLocalVideo.path);
                const nextVid = vids[((vi >= 0 ? vi : 0) + 1) % vids.length];
                if (nextVid) setActiveLocalVideo(nextVid);
              }
            } catch {}
          }}
          onExpand={() => setLocalVideoExpanded(true)}
          onCollapse={() => setLocalVideoExpanded(false)}
          onClose={() => { setActiveLocalVideo(null); setLocalVideoExpanded(false); }}
        />

        {/* Polished iOS 26 Native UITabBar (or Legacy Liquid Glass Floating Tab Bar on < iOS 26) */}
        <Animated.View
          ref={tabBarWrapRef}
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom:
              Platform.OS === 'ios' && Number(String(Platform.Version).split('.')[0]) >= 26
                ? 0
                : TAB_BAR_BOTTOM_OFFSET,
            zIndex: 30,
            elevation: 10,
            backgroundColor: 'transparent',
            overflow: 'visible',
            opacity: collapseAnim.interpolate({
              inputRange: [0, 0.45, 1],
              outputRange: [1, 0, 0],
            }),
            transform: [
              {
                translateY: collapseAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, 22],
                }),
              },
              {
                scale: collapseAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, 0.88],
                }),
              },
            ],
          }}>
          {Platform.OS === 'ios' && Number(String(Platform.Version).split('.')[0]) >= 26 ? (
            <LiquidTabBar
              activeTab={tab}
              isDark={isDark}
              isRTL={isRTL}
              labels={tabLabels}
              onSelectTab={handleTabPress}
            />
          ) : (
            <View
              style={[
                styles.tabBarOuter,
                isTablet && { maxWidth: 520, width: '100%', alignSelf: 'center' },
                {
                  shadowOpacity: isDark ? 0.34 : 0.11,
                },
              ]}>
              <View style={styles.tabBarClip}>
                <LiquidGlassLayer isDark={isDark} radius={31} variant="pill" />
                <LiquidTabBar
                  activeTab={tab}
                  isDark={isDark}
                  isRTL={isRTL}
                  labels={tabLabels}
                  onSelectTab={handleTabPress}
                />
              </View>
            </View>
          )}
        </Animated.View>

        {/* iOS 26 Scroll-to-Collapse Compact Single-Row Liquid Glass Dock */}
        <Animated.View
          ref={collapsedDockWrapRef}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: TAB_BAR_BOTTOM_OFFSET,
            zIndex: 31,
            elevation: 11,
            backgroundColor: 'transparent',
            opacity: collapseAnim.interpolate({
              inputRange: [0, 0.45, 1],
              outputRange: [0, 0, 1],
            }),
            transform: [
              {
                translateY: collapseAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [16, 0],
                }),
              },
              {
                scale: collapseAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.92, 1],
                }),
              },
            ],
          }}>
          <View
            pointerEvents="box-none"
            style={{
              flexDirection: isRTL ? 'row-reverse' : 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              paddingHorizontal: 16,
              ...(isTablet ? { maxWidth: 560, width: '100%', alignSelf: 'center' as const } : {}),
            }}>
            {/* Leading Circular Liquid Glass Active-Tab Button (tapping expands full tab bar) */}
            <SpringPressable
              pressScale={0.92}
              onPress={() => {
                triggerTapHaptic();
                setBottomBarCollapsed(false);
              }}
              style={{
                width: 52,
                height: 52,
                borderRadius: 26,
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.34 : 0.12,
                shadowRadius: 16,
                shadowOffset: { width: 0, height: 6 },
                elevation: 8,
              }}>
              <View style={{ width: 52, height: 52, borderRadius: 26, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                <LiquidGlassLayer isDark={isDark} radius={26} variant="pill" />
                {tab === 'home' ? (
                  <TabHomeIcon size={21} color={theme.accent} active />
                ) : tab === 'browse' ? (
                  <TabVideosIcon size={21} color={theme.accent} active />
                ) : tab === 'library' ? (
                  <TabLibraryIcon size={21} color={theme.accent} active />
                ) : tab === 'search' ? (
                  <TabSearchIcon size={21} color={theme.accent} active />
                ) : (
                  <TabSettingsIcon size={21} color={theme.accent} active />
                )}
              </View>
            </SpringPressable>

            {/* Center Compact Mini-Player Pill (when audio track is active) */}
            {currentTrack && !activeYTTrack && !activeLocalVideo ? (
              <View
                style={{
                  flex: 1,
                  height: 52,
                  borderRadius: 26,
                  shadowColor: '#000',
                  shadowOpacity: isDark ? 0.34 : 0.12,
                  shadowRadius: 16,
                  shadowOffset: { width: 0, height: 6 },
                  elevation: 8,
                }}>
                <View style={{ flex: 1, borderRadius: 26, overflow: 'hidden' }}>
                  <LiquidGlassLayer isDark={isDark} radius={26} variant="pill" />
                  <View
                    {...miniPanResponder.panHandlers}
                    style={{
                      flex: 1,
                      flexDirection: isRTL ? 'row-reverse' : 'row',
                      alignItems: 'center',
                      paddingHorizontal: 9,
                      gap: 9,
                    }}>
                    <TouchableOpacity
                      activeOpacity={0.86}
                      onPressIn={() => triggerTapHaptic()}
                      onPress={() => {
                        dismissAllInputs();
                        setShowNowPlaying(true);
                      }}
                      style={{
                        flex: 1,
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                        gap: 9,
                        overflow: 'hidden',
                      }}>
                      <View style={{ borderRadius: 9, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)' }}>
                        <Artwork uri={currentTrack.artworkURL} videoUri={getTrackVideoThumbUri(currentTrack)} size={34} radius={9} accent={theme.accent} iconSize={15} />
                      </View>
                      <Text
                        numberOfLines={1}
                        style={{
                          flex: 1,
                          fontSize: 14.5,
                          fontWeight: '600',
                          letterSpacing: -0.2,
                          color: isDark ? '#FFFFFF' : '#000000',
                          textAlign: isRTL ? 'right' : 'left',
                        }}>
                        {cleanTrackTitle(currentTrack.title)}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPressIn={() => triggerTapHaptic()}
                      onPress={togglePlay}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      style={{ padding: 6 }}>
                      {isPlaying ? (
                        <PauseIcon size={18} color={isDark ? '#FFFFFF' : '#111827'} />
                      ) : (
                        <PlayIcon size={18} color={isDark ? '#FFFFFF' : '#111827'} />
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ) : (
              <View style={{ flex: 1 }} pointerEvents="none" />
            )}

            {/* Trailing Circular Liquid Glass Search Button */}
            <SpringPressable
              pressScale={0.92}
              onPress={() => {
                triggerTapHaptic();
                handleTabPress('search');
              }}
              style={{
                width: 52,
                height: 52,
                borderRadius: 26,
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.34 : 0.12,
                shadowRadius: 16,
                shadowOffset: { width: 0, height: 6 },
                elevation: 8,
              }}>
              <View style={{ width: 52, height: 52, borderRadius: 26, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                <LiquidGlassLayer isDark={isDark} radius={26} variant="pill" />
                <TabSearchIcon size={21} color={isDark ? '#FFFFFF' : '#111827'} active={tab === 'search'} />
              </View>
            </SpringPressable>
          </View>
        </Animated.View>
      </View>

      {/* Full Now Playing Modal */}
      <NowPlayingModal
        visible={showNowPlaying}
        track={currentTrack}
        queue={queue}
        currentIndex={currentIndex}
        isPlaying={isPlaying}
        isBuffering={isBuffering}
        duration={duration}
        isShuffle={isShuffle}
        repeatMode={repeatMode}
        playbackSpeed={playbackSpeed}
        isFavorite={currentIsFavorite}
        isDownloaded={currentIsDownloaded}
        hapticsEnabled={state.hapticsEnabled}
        hapticsIntensity={state.hapticsIntensity}
        onChangeHapticsIntensity={handleChangeHapticsIntensity}
        supportsHaptics={supportsHaptics}
        hapticsState={hapticsState}
        outputLatency={outputLatency}
        audioDebug={audioDebug}
        lyrics={currentTrackLyrics}
        accent={theme.accent}
        isRTL={isRTL}
        s={s}
        onOpenVideo={openLocalVideoTrack}
        onClose={handleCloseNowPlaying}
        onTogglePlay={togglePlay}
        onNext={playNext}
        onPrev={playPrev}
        onSeek={handleNowPlayingSeek}
        onToggleShuffle={handleToggleShuffle}
        onCycleRepeat={handleCycleRepeat}
        onSetRepeatMode={updateRepeatMode}
        onToggleFavorite={handleToggleNowPlayingFavorite}
        onToggleHaptics={handleToggleHaptics}
        onChangeSpeed={handleChangeSpeed}
        onDownload={handleDownloadCurrent}
        onSelectTrack={handleSelectQueueTrack}
        onClearQueue={handleClearQueue}
        onMoveQueueItem={handleMoveQueueItem}
        onRemoveQueueItem={handleRemoveQueueItem}
        lyricsIndexRev={lyricsIndexRev}
        onSaveLyrics={handleSaveCurrentLyrics}
        onDeleteLyrics={handleDeleteCurrentLyrics}
        onSaveIdentifiedTrack={handleSaveIdentifiedTrack}
        onSetSleep={handleSetSleep}
        sleepMinLeft={sleepMinLeft}
        onOpenGeminiSettings={handleOpenGeminiSettings}
      />

      {/* Unified Direct Download Format Picker Sheet (M4A / real MP3 / muxed MP4) */}
      <FormatDownloadModal
        visible={Boolean(downloadSheetTrack)}
        track={downloadSheetTrack}
        alreadyDownloaded={Boolean(
          downloadSheetTrack &&
            state.offlineTracks.some(
              (x) =>
                x.id === downloadSheetTrack.id ||
                (downloadSheetTrack.youtubeVideoId && x.youtubeVideoId === downloadSheetTrack.youtubeVideoId),
            ),
        )}
        accent={theme.accent}
        isRTL={isRTL}
        isDark={isDark}
        onClose={() => setDownloadSheetTrack(null)}
        onOpenMyFiles={() => {
          setTab('library');
          setLibrarySection('downloaded');
        }}
        onToast={showToast}
        onDownloadComplete={(savedTrack, fmtExt, lyricsFound) => {
          persist((prev) => ({
            ...prev,
            offlineTracks: [savedTrack, ...prev.offlineTracks.filter((x) => x.id !== savedTrack.id)],
          }));
          NativeStorage.getStorageUsage().then(setStorageBytes).catch(() => {});
          showToast(
            isRTL
              ? `تم الحفظ: ${savedTrack.title} (${fmtExt})${lyricsFound ? ' · الكلمات جاهزة ✓' : ''}`
              : `Saved: ${savedTrack.title} (${fmtExt})${lyricsFound ? ' · Lyrics ready ✓' : ''}`,
          );
        }}
        onCoverSaved={(trackId, localCoverUri) => {
          const applyCover = (x: Track) => (x.id === trackId ? { ...x, artworkURL: localCoverUri } : x);
          persist((prev) => ({
            ...prev,
            offlineTracks: prev.offlineTracks.map(applyCover),
            favorites: prev.favorites.map(applyCover),
            recentlyPlayed: prev.recentlyPlayed.map(applyCover),
            playlists: prev.playlists.map((pl) => ({ ...pl, tracks: pl.tracks.map(applyCover) })),
          }));
          setSpeedDialTracks((prev) => prev.map(applyCover));
          setQueue((prev) => {
            const next = prev.map(applyCover);
            queueRef.current = next;
            return next;
          });
          setCurrentTrack((prev) => (prev && prev.id === trackId ? { ...prev, artworkURL: localCoverUri } : prev));
        }}
      />

      {/* Two-Option Synced Track Prompt (Play Online / Download from Drive) */}
      <SyncedTrackActionModal
        visible={Boolean(syncedPromptTrack)}
        track={syncedPromptTrack}
        isRTL={isRTL}
        downloading={syncedPromptDownloading}
        downloadProgress={syncedPromptProgress}
        downloadError={syncedPromptError}
        onPlayOnline={(tr) => {
          setSyncedPromptTrack(null);
          playTrack(tr, undefined, { directOnlinePlay: true });
        }}
        onDownloadLocal={(tr) => {
          setSyncedPromptTrack(null);
          openExternalDownloaderForTrack(tr, true);
        }}
        onDismiss={flushPendingDeleteConfirm}
        onClose={() => {
          if (!syncedPromptDownloading) setSyncedPromptTrack(null);
        }}
      />

      {/* Local Listening Stats (Mini Wrapped) */}
      <StatsModal
        visible={showStats}
        accent={theme.accent}
        bg={theme.bg}
        cardBg={theme.card}
        borderColor={theme.border}
        isRTL={isRTL}
        onClose={() => setShowStats(false)}
      />

      {/* Playlist Detail Modal */}
      <Modal visible={Boolean(activePlaylist)} animationType="slide" presentationStyle="pageSheet" onDismiss={flushPendingDeleteConfirm} onRequestClose={() => setActivePlaylist(null)}>
        <SafeAreaView style={[styles.root, { backgroundColor: theme.bg }]}>
          <View style={[styles.modalHead, { borderBottomColor: theme.border }]}>
            <TouchableOpacity onPress={() => setActivePlaylist(null)}>
              <Text style={{ color: theme.accent, fontWeight: '700', fontSize: 16 }}>{s.close}</Text>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 60 }}>
            <View style={{ alignItems: 'center', padding: 20, gap: 12 }}>
              <Artwork uri={activePlaylist?.artworkURL || activePlaylistTracks[0]?.artworkURL} videoUri={!activePlaylist?.artworkURL ? getTrackVideoThumbUri(activePlaylistTracks[0]) : undefined} size={200} radius={16} accent={theme.accent} iconSize={52} />
              <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', textAlign: 'center' }}>{activePlaylist?.name}</Text>
              <TouchableOpacity
                onPress={() => activePlaylistTracks[0] && playTrack(activePlaylistTracks[0], activePlaylistTracks)}
                style={[styles.playAllBtn, { backgroundColor: theme.accent }]}>
                <Text style={{ color: '#FFF', fontWeight: '700', fontSize: 16 }}>▶ {s.play}</Text>
              </TouchableOpacity>
            </View>
            {loadingPlaylist ? <ActivityIndicator color={theme.accent} /> : renderTrackList(activePlaylistTracks, true)}
          </ScrollView>
          {Boolean(contextMenuTrack) && renderContextMenuContent(true)}
        </SafeAreaView>
      </Modal>

      {/* Long-Press / Three-Dots Track Context Menu & Inline Editor (Single Modal) */}
      <Modal
        visible={Boolean(contextMenuTrack) && !activePlaylist}
        animationType="fade"
        transparent
        onDismiss={flushPendingDeleteConfirm}
        onRequestClose={closeContextMenu}>
        {renderContextMenuContent(false)}
      </Modal>

      {toastMsg ? (
        <Animated.View
          pointerEvents={toastAction ? 'box-none' : 'none'}
          style={{
            position: 'absolute',
            top: winH >= 812 ? 62 : 44,
            alignSelf: 'center',
            zIndex: 99,
            backgroundColor: 'transparent',
            overflow: 'hidden',
            paddingHorizontal: 16,
            paddingVertical: 9,
            borderRadius: 999,
            borderCurve: 'continuous',
            flexDirection: isRTL ? 'row-reverse' : 'row',
            alignItems: 'center',
            gap: 10,
            shadowColor: '#000',
            shadowOpacity: isDark ? 0.38 : 0.14,
            shadowRadius: 16,
            shadowOffset: { width: 0, height: 6 },
            opacity: toastAnim,
            transform: [
              {
                translateY: toastAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-18, 0],
                }),
              },
              {
                scale: toastAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.9, 1],
                }),
              },
            ],
          }}>
          <LiquidGlassLayer isDark={isDark} radius={999} variant="pill" />
          <Text style={{ color: isDark ? '#FFFFFF' : '#111827', fontSize: 13.5, fontWeight: '600', letterSpacing: -0.2 }}>{toastMsg}</Text>
          {toastAction && (
            <TouchableOpacity
              onPress={() => {
                const act = toastAction;
                setToastMsg(null);
                setToastAction(null);
                if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
                act.onPress();
              }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 999,
                backgroundColor: theme.accent + '22',
              }}>
              <Text style={{ color: theme.accent, fontSize: 12.5, fontWeight: '700' }}>
                {toastAction.label}
              </Text>
            </TouchableOpacity>
          )}
        </Animated.View>
      ) : null}

      {/* Add To Playlist Modal */}
      <Modal visible={Boolean(playlistPickerTrack)} animationType="fade" transparent onRequestClose={() => setPlaylistPickerTrack(null)}>
        <View style={[styles.overlayBg, { backgroundColor: 'transparent' }]}>
          <LiquidGlassLayer isDark={isDark} radius={0} variant="backdrop" />
          <View style={[styles.dialog, { backgroundColor: 'transparent', overflow: 'hidden', borderRadius: 22 }]}>
            <LiquidGlassLayer isDark={isDark} radius={22} variant="sheet" />
            <Text style={styles.dialogTitle}>{s.playlists}</Text>
            {state.playlists.map((pl) => (
              <TouchableOpacity
                key={pl.id}
                onPress={() => {
                  if (!playlistPickerTrack) return;
                  persist((prev) => ({
                    ...prev,
                    playlists: prev.playlists.map((p) =>
                      p.id === pl.id && !p.tracks.some((x) => x.id === playlistPickerTrack.id)
                        ? { ...p, tracks: [...p.tracks, playlistPickerTrack] }
                        : p,
                    ),
                  }));
                  setPlaylistPickerTrack(null);
                }}
                style={{ paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: theme.border }}>
                <Text style={{ color: colors.text, fontSize: 15, textAlign: isRTL ? 'right' : 'left' }}>{pl.name}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity onPress={() => setPlaylistPickerTrack(null)} style={{ marginTop: 12, alignItems: 'center' }}>
              <Text style={{ color: theme.accent, fontWeight: '700' }}>{s.cancel}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Direct Audio URL Modal */}
      <Modal visible={showURLModal} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowURLModal(false)}>
        <SafeAreaView style={[styles.root, { backgroundColor: theme.bg, padding: 18 }]}>
          <View style={[styles.modalHead, { borderBottomColor: theme.border, marginBottom: 12 }]}>
            <TouchableOpacity onPress={() => setShowURLModal(false)}>
              <Text style={{ color: theme.accent, fontWeight: '700', fontSize: 16 }}>{s.cancel}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                const u = urlInput.trim();
                if (!u.startsWith('http')) return;
                const tr: Track = {
                  id: `direct-${Date.now()}`,
                  title: urlTitle.trim() || u.split('/').pop() || 'Audio',
                  artist: urlArtist.trim() || 'Direct Audio',
                  album: 'Direct Link',
                  duration: 0,
                  genre: 'Audio',
                  streamURL: u,
                  downloadURL: urlSaveOffline ? u : undefined,
                  isDownloadable: urlSaveOffline,
                  source: 'local',
                };
                if (urlSaveOffline) startDownload(tr);
                else persist((prev) => ({ ...prev, offlineTracks: [tr, ...prev.offlineTracks] }));
                setUrlInput(''); setUrlTitle(''); setUrlArtist(''); setShowURLModal(false);
              }}>
              <Text style={{ color: theme.accent, fontWeight: '700', fontSize: 16 }}>{s.add}</Text>
            </TouchableOpacity>
          </View>
          <View style={{ gap: 12, paddingHorizontal: 16 }}>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{s.urlHint}</Text>
            <TextInput value={urlInput} onChangeText={setUrlInput} placeholder="https://example.com/audio.mp3" placeholderTextColor={colors.placeholder} style={[styles.input, { backgroundColor: theme.card, color: colors.text }]} autoCapitalize="none" />
            <TextInput value={urlTitle} onChangeText={setUrlTitle} placeholder="Title" placeholderTextColor={colors.placeholder} style={[styles.input, { backgroundColor: theme.card, color: colors.text }]} />
            <TextInput value={urlArtist} onChangeText={setUrlArtist} placeholder="Artist" placeholderTextColor={colors.placeholder} style={[styles.input, { backgroundColor: theme.card, color: colors.text }]} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ color: colors.text, fontSize: 15 }}>{s.saveOffline}</Text>
              <Switch value={urlSaveOffline} onValueChange={setUrlSaveOffline} trackColor={{ true: theme.accent }} />
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* Notification Center Modal (OTA Updates & Alerts) */}
      <Modal
        visible={showNotifications}
        transparent
        animationType="fade"
        onRequestClose={() => setShowNotifications(false)}>
        <View style={[styles.sheetOverlay, { justifyContent: 'flex-start', paddingTop: isTablet ? 74 : 96, backgroundColor: 'transparent' }]}>
          <LiquidGlassLayer isDark={isDark} radius={0} variant="backdrop" />
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setShowNotifications(false)}
            style={StyleSheet.absoluteFillObject}
          />
          <View
            style={{
              width: '100%',
              maxWidth: 440,
              maxHeight: Math.round(winH * 0.72),
              backgroundColor: 'transparent',
              overflow: 'hidden',
              borderRadius: 22,
              borderCurve: 'continuous',
              padding: 18,
              gap: 12,
              shadowColor: '#000',
              shadowOpacity: isDark ? 0.45 : 0.14,
              shadowRadius: 22,
              shadowOffset: { width: 0, height: 10 },
              elevation: 12,
            }}>
            <LiquidGlassLayer isDark={isDark} radius={22} variant="sheet" />
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 9 }}>
                <NotificationBellIcon size={19} color={colors.text} />
                <Text style={{ color: colors.text, fontSize: 17, fontWeight: '600', letterSpacing: -0.3 }}>
                  {isRTL ? 'الإشعارات والتحديثات' : 'Notifications'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowNotifications(false)}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 5,
                  borderRadius: 999,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(60,60,67,0.08)',
                }}>
                <Text style={{ color: colors.textSecondary, fontSize: 13.5, fontWeight: '500' }}>
                  {isRTL ? 'إغلاق' : 'Close'}
                </Text>
              </TouchableOpacity>
            </View>

            {otaUpdate && otaDismissedVersion !== otaUpdate.otaVersion ? (() => {
              const mergedManifest =
                liveManifestMeta && liveManifestMeta.otaVersion === otaUpdate.otaVersion
                  ? { ...otaUpdate, ...liveManifestMeta }
                  : otaUpdate;
              const notesList = getNumberedReleaseNotes(mergedManifest, isRTL, false);
              return (
              <View
                style={{
                  borderRadius: 16,
                  borderCurve: 'continuous',
                  padding: 14,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.62)',
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.border,
                  gap: 10,
                }}>
                <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ color: colors.text, fontSize: 15.5, fontWeight: '600', letterSpacing: -0.2 }}>
                    {s.otaBadge} · {otaUpdate.label}
                  </Text>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#FF3B30' }} />
                </View>
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', textAlign: isRTL ? 'right' : 'left' }}>
                  {isRTL ? 'الجديد في التحديث' : "What's New"}
                </Text>
                <ScrollView
                  style={{ maxHeight: Math.round(winH * 0.36) }}
                  contentContainerStyle={{ gap: 6 }}
                  showsVerticalScrollIndicator
                  nestedScrollEnabled>
                  {notesList.map((line, i) => (
                    <View
                      key={`upd-note-${i}`}
                      style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'flex-start', gap: 7 }}>
                      <Text style={{ color: theme.accent, fontSize: 12.5, fontWeight: '700', minWidth: 18, textAlign: isRTL ? 'right' : 'left' }}>
                        {i + 1}.
                      </Text>
                      <Text style={{ flex: 1, color: colors.textSecondary, fontSize: 13, lineHeight: 19, textAlign: isRTL ? 'right' : 'left' }}>
                        {line}
                      </Text>
                    </View>
                  ))}
                </ScrollView>
                <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', gap: 8, marginTop: 4 }}>
                  <TouchableOpacity
                    disabled={otaInstalling}
                    onPress={handleInstallOTA}
                    style={[
                      styles.playAllBtn,
                      {
                        flex: 1,
                        paddingVertical: 10,
                        backgroundColor: theme.accent,
                        borderWidth: colors.accentBtnBorder !== 'transparent' ? 1 : 0,
                        borderColor: colors.accentBtnBorder,
                      },
                    ]}>
                    <Text style={{ color: colors.accentContrast, fontWeight: '800', fontSize: 13.5 }}>
                      {otaInstalling ? '...' : s.updateNow}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setOtaDismissedVersion(otaUpdate.otaVersion ?? null)}
                    style={[styles.playAllBtn, { paddingVertical: 10, paddingHorizontal: 14, backgroundColor: colors.chipBg }]}>
                    <Text style={{ color: colors.textSecondary, fontWeight: '700', fontSize: 13 }}>
                      {isRTL ? 'تحديد كمقروء' : 'Mark as read'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
              );
            })() : (() => {
              const curVer = otaInfo?.otaVersion || 191;
              const curManifest =
                liveManifestMeta && (!liveManifestMeta.otaVersion || liveManifestMeta.otaVersion === curVer)
                  ? liveManifestMeta
                  : null;
              const curNotes = getNumberedReleaseNotes(curManifest, isRTL, true);
              return (
              <View style={{ paddingVertical: 14, gap: 10 }}>
                <View style={{ alignItems: 'center', gap: 5 }}>
                  <Text style={{ color: colors.textSecondary, fontSize: 14, fontWeight: '700' }}>
                    {isRTL ? 'لا توجد إشعارات جديدة' : 'No new notifications'}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                    {isRTL ? `أنت على أحدث إصدار (OTA #${curVer})` : `You're up to date (OTA #${curVer})`}
                  </Text>
                  {otaChecking && <ActivityIndicator size="small" color={theme.accent} style={{ marginTop: 4 }} />}
                </View>
                {curNotes.length > 0 && (
                  <View
                    style={{
                      borderRadius: 14,
                      borderCurve: 'continuous',
                      padding: 12,
                      backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.04)',
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: colors.border,
                      gap: 8,
                    }}>
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => setShowCurrentChangelog((v) => !v)}
                      style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>
                        {isRTL ? `الجديد في OTA #${curVer}` : `What's New in OTA #${curVer}`}
                      </Text>
                      <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                        {showCurrentChangelog ? (isRTL ? 'إخفاء' : 'Hide') : (isRTL ? 'عرض' : 'Show')}
                      </Text>
                    </TouchableOpacity>
                    {showCurrentChangelog && (
                      <ScrollView
                        style={{ maxHeight: Math.round(winH * 0.36), marginTop: 2 }}
                        contentContainerStyle={{ gap: 6 }}
                        showsVerticalScrollIndicator
                        nestedScrollEnabled>
                        {curNotes.map((line, i) => (
                          <View
                            key={`cur-note-${i}`}
                            style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'flex-start', gap: 7 }}>
                            <Text style={{ color: theme.accent, fontSize: 12.5, fontWeight: '700', minWidth: 18, textAlign: isRTL ? 'right' : 'left' }}>
                              {i + 1}.
                            </Text>
                            <Text style={{ flex: 1, color: colors.textSecondary, fontSize: 12.5, lineHeight: 18, textAlign: isRTL ? 'right' : 'left' }}>
                              {line}
                            </Text>
                          </View>
                        ))}
                      </ScrollView>
                    )}
                  </View>
                )}
              </View>
              );
            })()}
          </View>
        </View>
      </Modal>

      {/* Seamless Cold-Launch Dark Splash Overlay (exact match to LaunchScreen.storyboard #08080D) */}
      {!bootSplashReady && (
        <View
          style={[
            StyleSheet.absoluteFillObject,
            {
              backgroundColor: '#08080D',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 999,
              elevation: 999,
            },
          ]}>
          <Text style={{ color: '#FFFFFF', fontSize: 28, fontWeight: '900', letterSpacing: -0.6 }}>
            iD Music
          </Text>
          <Text style={{ color: 'rgba(255,255,255,0.48)', fontSize: 12, fontWeight: '700', marginTop: 6, letterSpacing: 1.2 }}>
            BETA · v3.0
          </Text>
        </View>
      )}

    </View>
  );
}

const createStyles = (colors: ThemeColors, isDark: boolean) => StyleSheet.create({
  root: { flex: 1 },
  otaBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
    marginTop: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 0.9,
    borderColor: 'rgba(255,255,255,0.32)',
    gap: 10,
  },
  otaTitle: { color: '#FFF', fontWeight: '800', fontSize: 13.5 },
  otaSub: { color: '#FFFFFFDD', fontSize: 12 },
  otaBtn: { backgroundColor: '#FFF', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14 },
  otaBtnTxt: { fontWeight: '800', fontSize: 12.5 },
  header: { alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10 },
  headerTitle: { fontSize: 34, fontWeight: '700', letterSpacing: -0.6, color: colors.text },
  gearBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0.9,
    borderColor: colors.border,
    borderTopColor: colors.borderStrong,
  },
  section: { marginBottom: 26 },
  secTitle: { fontSize: 22, fontWeight: '700', letterSpacing: -0.4, color: colors.text, paddingHorizontal: 16, marginBottom: 12 },
  cardTitle: { color: colors.text, fontWeight: '600', fontSize: 14.5, letterSpacing: -0.2, marginTop: 7 },
  cardSub: { color: colors.textMuted, fontWeight: '400', fontSize: 13, marginTop: 2 },
  cardCheckBadge: { position: 'absolute', bottom: 6, right: 6 },
  heroCard: {
    width: 220,
    height: 240,
    borderRadius: 16,
    borderCurve: 'continuous',
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  heroOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 12,
    backgroundColor: 'rgba(12,12,20,0.58)',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.22)',
  },
  heroGenre: { color: 'rgba(255,255,255,0.80)', fontSize: 10, fontWeight: '700', letterSpacing: 0.4 },
  heroTitle: { color: '#FFF', fontSize: 16, fontWeight: '700', letterSpacing: -0.3, marginTop: 2 },
  heroArtist: { color: 'rgba(255,255,255,0.80)', fontSize: 12.5, fontWeight: '400' },
  genreGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16, gap: 10 },
  genreTile: {
    width: '48%',
    height: 84,
    borderRadius: 18,
    justifyContent: 'flex-end',
    padding: 12,
    borderWidth: 0.9,
    borderColor: colors.border,
    borderTopColor: colors.borderStrong,
  },
  genreTxt: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  libRow: { alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 0.5 },
  libIcon: { fontSize: 20, width: 26, textAlign: 'center', fontWeight: '700' },
  libLabel: { flex: 1, color: colors.text, fontSize: 17, fontWeight: '500' },
  actionBtn: {
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 0.8,
    borderColor: colors.border,
  },
  input: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    borderWidth: 0.9,
    borderColor: colors.border,
  },
  addBtn: { paddingHorizontal: 16, borderRadius: 14, justifyContent: 'center' },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 0.8,
    borderColor: colors.border,
  },
  miniOuter: {
    position: 'absolute',
    borderRadius: 28,
    borderCurve: 'continuous',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 20,
    elevation: 12,
    zIndex: 35,
  },
  miniClip: {
    borderRadius: 28,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  mini: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    gap: 10,
  },
  miniTitle: { fontWeight: '600', fontSize: 14, letterSpacing: -0.2 },
  miniSub: { fontSize: 12, marginTop: 1 },
  miniIcon: { color: colors.text, fontSize: 20, paddingHorizontal: 4 },
  miniProgressTrack: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 2,
    height: 2.5,
    borderRadius: 2,
    overflow: 'hidden',
  },
  tabBarOuter: {
    marginHorizontal: 16,
    marginBottom: 2,
    height: 62,
    borderRadius: 31,
    borderCurve: 'continuous',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 20,
    elevation: 10,
    flexShrink: 0,
  },
  tabBarClip: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 31,
    borderCurve: 'continuous',
    overflow: 'hidden',
    justifyContent: 'center',
  },
  tabBarRow: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 6,
    gap: 4,
  },
  tabItem: {
    flex: 1,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 0.5 },
  playAllBtn: { paddingVertical: 12, paddingHorizontal: 28, borderRadius: 16, alignItems: 'center' },
  overlayBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.64)', justifyContent: 'center', padding: 24 },
  dialog: {
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    borderTopColor: colors.borderStrong,
  },
  dialogTitle: { color: colors.text, fontSize: 18, fontWeight: '800', marginBottom: 10, textAlign: 'center' },
  setCard: {
    borderRadius: 20,
    borderCurve: 'continuous',
    padding: 15,
    gap: 6,
    shadowColor: '#000000',
    shadowOpacity: isDark ? 0.28 : 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  setHead: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginBottom: 4, textTransform: 'uppercase' },
  setRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  sheetOverlayAbs: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    zIndex: 100,
  },
  sheetBox: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.sheetBg,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  sheetTrackHead: {
    alignItems: 'center',
    gap: 12,
    paddingBottom: 14,
    marginBottom: 4,
    borderBottomWidth: 0.8,
    borderBottomColor: colors.border,
  },
  sheetTrackTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  sheetTrackSub: { color: colors.textSecondary, fontSize: 12.5, marginTop: 2 },
  sheetAction: {
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    borderBottomWidth: 0.8,
    borderBottomColor: colors.border,
  },
  sheetIcon: { width: 28, textAlign: 'center', fontSize: 19, fontWeight: '700' },
  sheetActionTxt: { flex: 1, color: colors.text, fontSize: 15.5, fontWeight: '600' },
  sheetCancelBtn: {
    marginTop: 10,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: colors.chipBg,
    alignItems: 'center',
  },
  sheetCancelTxt: { color: colors.text, fontSize: 15.5, fontWeight: '700' },
});
