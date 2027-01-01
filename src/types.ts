export type TrackSource = 'youtube' | 'audius' | 'jamendo' | 'archive' | 'deezer' | 'itunes' | 'local';

export type ThemeStyle = 'appleMusic' | 'youtubeMusic' | 'idBlue';
export type AppLang = 'ar' | 'en';
export type RepeatMode = 'off' | 'all' | 'one';
export type HapticsIntensity = 'light' | 'medium' | 'strong';
export type SearchFilter = 'all' | 'youtube' | 'audius' | 'jamendo' | 'deezer' | 'itunes' | 'archive';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  genre: string;
  bpm?: number;
  artworkURL?: string;
  streamURL?: string;
  downloadURL?: string;
  youtubeVideoId?: string;
  externalURL?: string;
  isDownloadable: boolean;
  source: TrackSource;
  localFileName?: string;
  localPath?: string;
  filePath?: string;
  sourceVideoPath?: string;
  isOffline?: boolean;
  folderId?: string;
  addedAt?: number;
  notes?: string;
  viewCountText?: string;
  pinnedAt?: number;
  playedAt?: number;
  driveAudioFileId?: string;
  driveCoverFileId?: string;
  remoteArtworkURL?: string;
  syncedFromOtherDevice?: boolean;
}

export interface FileFolder {
  id: string;
  name: string;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  tracks: Track[];
  artworkURL?: string;
  isRemote?: boolean;
}

export interface PersistedState {
  favorites: Track[];
  playlists: Playlist[];
  fileFolders?: FileFolder[];
  recentlyPlayed: Track[];
  recentSearches: string[];
  recentSearchTracks?: Track[];
  offlineTracks: Track[];
  syncedLibraryTracks?: Track[];
  customLyrics: Record<string, string>;
  themeStyle: ThemeStyle;
  language: AppLang;
  hapticsEnabled: boolean;
  hapticsIntensity: HapticsIntensity;
  repeatMode?: RepeatMode;
}

export interface OTAInfo {
  binaryVersion: string;
  embeddedVersion: number;
  otaVersion: number;
  isUsingOTA: boolean;
  otaLabel: string;
  manifestURL: string;
}

export interface OTAManifest {
  available: boolean;
  otaVersion?: number;
  label?: string;
  notesAr?: string;
  notesEn?: string;
  releaseNotesAr?: string[];
  releaseNotesEn?: string[];
  releaseNotes?: string[];
  bundleURL?: string;
  sha256?: string;
  mandatory?: boolean;
  error?: string;
}

export interface GenreItem {
  id: string;
  titleAr: string;
  titleEn: string;
  query: string;
  c1: string;
  c2: string;
}

export const GENRES: GenreItem[] = [
  { id: 'arabic', titleAr: 'أغاني عربية', titleEn: 'Arabic Hits', query: 'arabic pop', c1: '#C9184A', c2: '#4A0E23' },
  { id: 'pop', titleAr: 'بوب', titleEn: 'Pop', query: 'pop', c1: '#FA2D48', c2: '#9E1438' },
  { id: 'lofi', titleAr: 'لو فاي ودراسة', titleEn: 'Lo-Fi & Study', query: 'lofi', c1: '#5E5CE6', c2: '#1C1C3C' },
  { id: 'hiphop', titleAr: 'هيب هوب', titleEn: 'Hip-Hop', query: 'hip hop', c1: '#FF6B00', c2: '#8A1C14' },
  { id: 'electronic', titleAr: 'إلكترونيك', titleEn: 'Electronic', query: 'electronic', c1: '#00B4D8', c2: '#03045E' },
  { id: 'ambient', titleAr: 'هادئة ومريحة', titleEn: 'Ambient', query: 'ambient', c1: '#2A9D8F', c2: '#0F3D3E' },
  { id: 'classical', titleAr: 'كلاسيكية', titleEn: 'Classical', query: 'classical piano', c1: '#8E6C56', c2: '#2F221A' },
  { id: 'jazz', titleAr: 'جاز', titleEn: 'Jazz', query: 'jazz', c1: '#D4A373', c2: '#5C3D2E' },
  { id: 'rock', titleAr: 'روك', titleEn: 'Rock', query: 'rock', c1: '#E63946', c2: '#2B2D42' },
  { id: 'instrumental', titleAr: 'موسيقى آلية', titleEn: 'Instrumental', query: 'instrumental', c1: '#7B2CBF', c2: '#240046' },
];

export const THEMES: Record<ThemeStyle, { name: string; accent: string; bg: string; card: string; border: string; tabBar: string }> = {
  appleMusic: {
    name: 'Apple Music Liquid Glass',
    accent: '#FA2D48',
    bg: '#08080D',
    card: 'rgba(255,255,255,0.085)',
    border: 'rgba(255,255,255,0.20)',
    tabBar: 'rgba(24,24,34,0.68)',
  },
  youtubeMusic: {
    name: 'YouTube Glass OLED',
    accent: '#FF0033',
    bg: '#050507',
    card: 'rgba(255,255,255,0.075)',
    border: 'rgba(255,255,255,0.17)',
    tabBar: 'rgba(18,18,22,0.72)',
  },
  idBlue: {
    name: 'iD Blue Acrylic',
    accent: '#0A84FF',
    bg: '#050B16',
    card: 'rgba(110,168,255,0.10)',
    border: 'rgba(155,205,255,0.24)',
    tabBar: 'rgba(14,24,42,0.70)',
  },
};

export function cleanTrackTitle(raw: string): string {
  let s = raw || '';
  for (const ext of ['.mp3', '.m4a', '.flac', '.wav', '.aac']) {
    if (s.toLowerCase().endsWith(ext)) s = s.slice(0, -ext.length);
  }
  s = s
    .replace(/_/g, ' ')
    .replace(/^(?:y\s*2\s*mate(?:\.(?:com|is|mx))?|yt2mp3\.info|savefrom\.net|snappea|ssyoutube)\s*[-–—:•]?\s*/gi, '')
    .replace(/\b(?:with\s+lyrics|official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|hq\s+audio|hd\s+audio|بالكلمات|فيديو\s*كليب|مترجمة|مترجم)\b/gi, '')
    .replace(/[\(\[\{]\s*[\)\]\}]/g, '')
    .replace(/\s*[-–—|]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s || raw;
}

export function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function isCleanArtworkURL(url?: string): boolean {
  if (!url) return false;
  const l = url.toLowerCase();
  if (l.includes('archive.org/services/img/')) return false;
  if (l.includes('waveform') || l.includes('spectrogram')) return false;
  return true;
}

export function isVideoOrExtractedTrack(track?: Track | null): boolean {
  if (!track) return false;
  if (track.genre === 'Video' || Boolean(track.sourceVideoPath)) return true;
  return /\.(mp4|mov|m4v)(\?|$)/i.test(String(track.localPath || track.localFileName || ''));
}

export function getTrackVideoThumbUri(track?: Track | null): string | undefined {
  if (!track) return undefined;
  const candidate = track.sourceVideoPath
    ? String(track.sourceVideoPath)
    : isVideoOrExtractedTrack(track)
    ? String(track.localPath || '')
    : '';
  if (!candidate) return undefined;
  if (candidate.startsWith('file://') || /^https?:\/\//i.test(candidate)) return candidate;
  if (candidate.startsWith('/')) return `file://${candidate}`;
  return candidate;
}
