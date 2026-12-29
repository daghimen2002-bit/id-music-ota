import { NativeModules, NativeEventEmitter } from 'react-native';
import type { OTAInfo, OTAManifest } from '../types';

const { IDAudioModule, IDStorageModule, IDOTAModule, IDBrowserModule } = NativeModules;

export const AudioEvents = IDAudioModule ? new NativeEventEmitter(IDAudioModule) : null;
export const DownloadEvents = IDStorageModule ? new NativeEventEmitter(IDStorageModule) : null;
export const BrowserEvents = IDBrowserModule ? new NativeEventEmitter(IDBrowserModule) : null;

export const NativeAudio = {
  play: (url: string, meta: Record<string, any>) => IDAudioModule?.play(url, meta),
  pause: () => IDAudioModule?.pause(),
  resume: () => IDAudioModule?.resume(),
  seek: (seconds: number) => IDAudioModule?.seek(seconds),
  setRate: (rate: number) => IDAudioModule?.setRate(rate),
  setHaptics: (enabled: boolean, intensity: number) => IDAudioModule?.setHaptics(enabled, intensity),
  supportsHaptics: async (): Promise<boolean> => {
    try { return Boolean(await IDAudioModule?.supportsHaptics()); } catch { return false; }
  },
  openAirPlayPicker: () => IDAudioModule?.openAirPlayPicker(),
  updateMeta: (meta: Record<string, any>) => IDAudioModule?.updateMeta?.(meta),
  setVolume: (volume: number) => IDAudioModule?.setVolume?.(volume),
  presentFullScreenVideo: (url: string, headers?: Record<string, string>, title?: string) =>
    IDAudioModule?.presentFullScreenVideo?.(url, headers || {}, title || ''),
};

export const NativeStorage = {
  getItem: async (key: string): Promise<string | null> => {
    try { return (await IDStorageModule?.getItem(key)) ?? null; } catch { return null; }
  },
  setItem: async (key: string, value: string): Promise<void> => {
    try { await IDStorageModule?.setItem(key, value); } catch {}
  },
  downloadTrack: (id: string, url: string, ext = 'mp3') => IDStorageModule?.downloadTrack(id, url, ext),
  downloadTrackWithHeaders: (id: string, url: string, ext = 'mp3', headers?: Record<string, string>) =>
    IDStorageModule?.downloadTrackWithHeaders
      ? IDStorageModule.downloadTrackWithHeaders(id, url, ext, headers || {})
      : IDStorageModule?.downloadTrack(id, url, ext),
  cancelDownload: (id: string) => IDStorageModule?.cancelDownload(id),
  deleteFile: async (fileName: string) => { try { await IDStorageModule?.deleteFile(fileName); } catch {} },
  deleteAllDownloads: async () => { try { await IDStorageModule?.deleteAllDownloads(); } catch {} },
  getStorageUsage: async (): Promise<number> => {
    try { return Number((await IDStorageModule?.getStorageUsage()) || 0); } catch { return 0; }
  },
  getDownloadsPath: async (): Promise<string> => {
    try { return String((await IDStorageModule?.getDownloadsPath()) || ''); } catch { return ''; }
  },
  importAudioFiles: async (): Promise<any[]> => {
    try { return (await IDStorageModule?.importAudioFiles()) || []; } catch { return []; }
  },
  importBackupJSON: async (): Promise<string | null> => {
    try { return (await IDStorageModule?.importBackupJSON()) ?? null; } catch { return null; }
  },
  exportBackupJSON: async (json: string) => {
    try { await IDStorageModule?.exportBackupJSON(json); } catch {}
  },
  openInAppBrowser: (url: string) => IDStorageModule?.openInAppBrowser(url),
  openExternalURL: (url: string) => IDStorageModule?.openExternalURL(url),
};

export const NativeOTA = {
  getInfo: async (): Promise<OTAInfo | null> => {
    try { return await IDOTAModule?.getInfo(); } catch { return null; }
  },
  checkForUpdate: async (customURL = ''): Promise<OTAManifest> => {
    try { return await IDOTAModule?.checkForUpdate(customURL); } catch (e: any) {
      return { available: false, error: e?.message || 'Error' };
    }
  },
  downloadAndInstall: async (manifest: OTAManifest) => {
    return await IDOTAModule?.downloadAndInstall(manifest);
  },
  confirmBundleHealthy: async () => {
    try { return await IDOTAModule?.confirmBundleHealthy?.(); } catch { return { ok: false }; }
  },
  reloadApp: () => IDOTAModule?.reloadApp(),
  rollback: async () => IDOTAModule?.rollback(),
};

export interface BrowserExtractFormat {
  id: string;
  ext: string;
  quality: string;
  download_url: string;
  filesize?: number;
}

export interface BrowserExtractResult {
  ok: boolean;
  title?: string;
  artist?: string;
  thumbnail?: string;
  duration?: number;
  formats: BrowserExtractFormat[];
  userAgent?: string;
  playabilityStatus?: string;
  reason?: string;
  loginRequired?: boolean;
  error?: string;
}

export const NativeBrowser = {
  isAvailable: Boolean(IDBrowserModule),
  openBrowser: (url = 'https://m.youtube.com') => IDBrowserModule?.openBrowser?.(url),
  extractURLFormats: async (url: string): Promise<BrowserExtractResult> => {
    if (!IDBrowserModule?.extractURLFormats) {
      return { ok: false, formats: [], error: 'IDBrowserModule unavailable' };
    }
    try {
      const res = await IDBrowserModule.extractURLFormats(url);
      return {
        ok: Boolean(res?.ok),
        title: typeof res?.title === 'string' ? res.title : undefined,
        artist: typeof res?.artist === 'string' ? res.artist : undefined,
        thumbnail: typeof res?.thumbnail === 'string' ? res.thumbnail : undefined,
        duration: typeof res?.duration === 'number' ? res.duration : undefined,
        formats: Array.isArray(res?.formats) ? res.formats : [],
        userAgent: typeof res?.userAgent === 'string' ? res.userAgent : undefined,
        playabilityStatus: typeof res?.playabilityStatus === 'string' ? res.playabilityStatus : undefined,
        reason: typeof res?.reason === 'string' ? res.reason : undefined,
        loginRequired: Boolean(res?.loginRequired),
        error: typeof res?.error === 'string' ? res.error : undefined,
      };
    } catch (e: any) {
      return { ok: false, formats: [], error: String(e?.message || 'extract error') };
    }
  },
  downloadWithBrowserSession: (
    trackId: string,
    url: string,
    ext: string,
    title: string,
    artist: string,
    thumbnail: string,
    duration: number,
    filesize: number,
    userAgent: string,
  ) =>
    IDBrowserModule?.downloadWithBrowserSession?.(
      trackId,
      url,
      ext,
      title,
      artist,
      thumbnail,
      duration,
      filesize,
      userAgent,
    ),
};
