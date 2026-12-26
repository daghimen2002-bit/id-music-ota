import { NativeModules, NativeEventEmitter } from 'react-native';
import type { OTAInfo, OTAManifest } from '../types';

const { IDAudioModule, IDStorageModule, IDOTAModule } = NativeModules;

export const AudioEvents = IDAudioModule ? new NativeEventEmitter(IDAudioModule) : null;
export const DownloadEvents = IDStorageModule ? new NativeEventEmitter(IDStorageModule) : null;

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
  reloadApp: () => IDOTAModule?.reloadApp(),
  rollback: async () => IDOTAModule?.rollback(),
};
