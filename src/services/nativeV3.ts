import {
  NativeEventEmitter,
  NativeModules,
  Platform,
  UIManager,
  requireNativeComponent,
} from 'react-native';
import { MMKV } from 'react-native-mmkv';
import FastImage from 'react-native-fast-image';
import { FlashList } from '@shopify/flash-list';
import NetInfo from '@react-native-community/netinfo';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import Svg from 'react-native-svg';
import LinearGradient from 'react-native-linear-gradient';
import MaskedView from '@react-native-masked-view/masked-view';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { enableScreens } from 'react-native-screens';

// Keep native packages tree-shake-proof & ready for OTA activation
export const NativeUIPackages = {
  MMKV,
  FastImage,
  FlashList,
  NetInfo,
  GestureHandlerRootView,
  Reanimated: Animated,
  Svg,
  LinearGradient,
  MaskedView,
  SafeAreaProvider,
  enableScreens,
};

// Safe synchronous MMKV wrapper with fallback
const memFallback = new Map<string, string>();
let mmkvInstance: MMKV | null = null;
function getMMKV(): MMKV | null {
  if (mmkvInstance) return mmkvInstance;
  try {
    mmkvInstance = new MMKV({ id: 'idmusic-v3-storage' });
    return mmkvInstance;
  } catch {
    return null;
  }
}

export const FastKV = {
  isNativeReady: (): boolean => Boolean(getMMKV()),
  getString: (key: string): string | undefined => {
    const m = getMMKV();
    if (m) {
      try { return m.getString(key); } catch {}
    }
    return memFallback.get(key);
  },
  set: (key: string, value: string | number | boolean): void => {
    const m = getMMKV();
    if (m) {
      try { m.set(key, value); return; } catch {}
    }
    memFallback.set(key, String(value));
  },
  delete: (key: string): void => {
    const m = getMMKV();
    if (m) {
      try { m.delete(key); return; } catch {}
    }
    memFallback.delete(key);
  },
  getAllKeys: (): string[] => {
    const m = getMMKV();
    if (m) {
      try { return m.getAllKeys(); } catch {}
    }
    return Array.from(memFallback.keys());
  },
};

const {
  IDAudioModule,
  IDStorageModule,
  IDOTAModule,
  IDBrowserModule,
  IDFileSystemModule,
  IDShareModule,
  IDShazamModule,
  IDAudioToolsModule,
  IDAudioEngineModule,
  IDMediaPickerModule,
  IDBackgroundDownloadModule,
  IDIncomingMediaModule,
  IDYouTubeAuthModule,
  IDWifiTransferModule,
  IDKeychainModule,
  IDHapticsModule,
  IDDeviceModule,
  IDSystemModule,
  IDSpeechModule,
  IDVideoCoverView,
} = NativeModules;

export const AudioEngineEvents = IDAudioEngineModule ? new NativeEventEmitter(IDAudioEngineModule) : null;
export const BgDownloadEvents = IDBackgroundDownloadModule ? new NativeEventEmitter(IDBackgroundDownloadModule) : null;
export const IncomingMediaEvents = IDIncomingMediaModule ? new NativeEventEmitter(IDIncomingMediaModule) : null;
export const WifiTransferEvents = IDWifiTransferModule ? new NativeEventEmitter(IDWifiTransferModule) : null;
export const SpeechEvents = IDSpeechModule ? new NativeEventEmitter(IDSpeechModule) : null;

export const NativeFileSystem = IDFileSystemModule || null;
export const NativeShare = IDShareModule || null;
export const NativeShazam = IDShazamModule || null;
export const NativeAudioTools = IDAudioToolsModule || null;
export const NativeAudioEngine = IDAudioEngineModule || null;
export const NativeMediaPicker = IDMediaPickerModule || null;
export const NativeBackgroundDownload = IDBackgroundDownloadModule || null;
export const NativeIncomingMedia = IDIncomingMediaModule || null;
export const NativeYouTubeAuth = IDYouTubeAuthModule || null;
export const NativeWifiTransfer = IDWifiTransferModule || null;
export const NativeKeychain = IDKeychainModule || null;
export const NativeHaptics = IDHapticsModule || null;
export const NativeDevice = IDDeviceModule || null;
export const NativeSystem = IDSystemModule || null;
export const NativeSpeech = IDSpeechModule || null;
export const NativeVideoCover = IDVideoCoverView || null;

function hasViewManager(name: string): boolean {
  try {
    return Boolean(UIManager.getViewManagerConfig?.(name));
  } catch {
    return false;
  }
}

export const IDVolumeSliderView = hasViewManager('IDVolumeSliderView')
  ? requireNativeComponent<any>('IDVolumeSliderView')
  : null;

export const IDRoutePickerView = hasViewManager('IDRoutePickerView')
  ? requireNativeComponent<any>('IDRoutePickerView')
  : null;

export const IDAppleSpringView = hasViewManager('IDAppleSpringView')
  ? requireNativeComponent<any>('IDAppleSpringView')
  : null;

export async function signInWithGoogleNative(
  authUrl: string,
  callbackScheme = 'idmusic',
): Promise<{ url: string } | null> {
  if (!IDYouTubeAuthModule?.startGoogleAuthSession) return null;
  return IDYouTubeAuthModule.startGoogleAuthSession(authUrl, callbackScheme);
}

export async function signInWithAppleNative(): Promise<{
  user: string;
  email: string;
  fullName: string;
  identityToken: string;
  authorizationCode: string;
} | null> {
  if (!IDYouTubeAuthModule?.signInWithApple) return null;
  return IDYouTubeAuthModule.signInWithApple();
}

export const IDBlurView = hasViewManager('IDBlurView')
  ? requireNativeComponent<any>('IDBlurView')
  : null;

export const IDVideoCoverNativeView = hasViewManager('IDVideoCoverView')
  ? requireNativeComponent<any>('IDVideoCoverView')
  : null;

/** Native UIKit UITabBar wrapper for iOS 26 / iPadOS 26 Liquid Glass refraction lens. */
export const IDLiquidTabBarNativeView = hasViewManager('IDLiquidTabBar')
  ? requireNativeComponent<any>('IDLiquidTabBar')
  : null;

/** Direct YouTube native control module (zero prop batching lag). */
export const NativeYouTubeControl: {
  play?: () => void;
  pause?: () => void;
  togglePlayPause?: () => void;
  seekBy?: (seconds: number) => void;
  seekTo?: (seconds: number) => void;
} | null = NativeModules.IDYouTubeControl || null;

/** Zero-RAM disk-streaming native upload to Gemini Files API inside IDOTAModule. */
export interface GeminiNativeUploadResult {
  fileUri: string;
  fileName: string;
  mimeType: string;
  state: string;
  sizeBytes?: number;
}

export async function uploadFileToGeminiNative(
  filePath: string,
  apiKey: string,
  mimeType: string,
  displayName?: string,
): Promise<GeminiNativeUploadResult> {
  if (!IDOTAModule?.uploadFileToGemini) {
    throw new Error('Native uploadFileToGemini is unavailable in this build.');
  }
  return IDOTAModule.uploadFileToGemini(filePath, apiKey, mimeType, displayName || 'audio');
}

/** CoreHaptics rhythmic music engine (CHHapticEngine). */
export const NativeMusicHaptics: {
  prepare?: () => Promise<boolean>;
  isSupported?: () => Promise<boolean>;
  playBeat?: (intensity: number, sharpness: number) => void;
  playRhythm?: (bpm: number, durationSec: number, intensity: number, sharpness: number) => void;
  playContinuous?: (intensity: number, sharpness: number, durationSec: number) => void;
  stop?: () => void;
} | null = NativeModules.IDMusicHaptics || null;

export function prepareMusicHaptics(): void {
  try {
    NativeMusicHaptics?.prepare?.().catch(() => {});
  } catch {}
}

export function playMusicBeat(intensity = 0.8, sharpness = 0.5): void {
  try {
    NativeMusicHaptics?.playBeat?.(intensity, sharpness);
  } catch {}
}

export function playMusicRhythm(bpm: number, durationSec: number, intensity = 0.7, sharpness = 0.4): void {
  try {
    NativeMusicHaptics?.playRhythm?.(bpm, durationSec, intensity, sharpness);
  } catch {}
}

export function stopMusicHaptics(): void {
  try {
    NativeMusicHaptics?.stop?.();
  } catch {}
}

export const IDSFSymbolNativeView = hasViewManager('IDSFSymbolView')
  ? requireNativeComponent<any>('IDSFSymbolView')
  : null;

function utf8ToBase64(str: string): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) {
      bytes.push(c);
    } else if (c < 0x800) {
      bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c < 0xd800 || c >= 0xe000) {
      bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else {
      i++;
      c = 0x10000 + (((c & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff));
      bytes.push(
        0xf0 | (c >> 18),
        0x80 | ((c >> 12) & 0x3f),
        0x80 | ((c >> 6) & 0x3f),
        0x80 | (c & 0x3f),
      );
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i];
    const b2 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b3 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const trip = (b1 << 16) | (b2 << 8) | b3;
    out += chars[(trip >> 18) & 0x3f];
    out += chars[(trip >> 12) & 0x3f];
    out += i + 1 < bytes.length ? chars[(trip >> 6) & 0x3f] : '=';
    out += i + 2 < bytes.length ? chars[trip & 0x3f] : '=';
  }
  return out;
}

export interface BootDiagnosticsReport {
  ok: boolean;
  timestamp: string;
  platform: string;
  otaHealthConfirmed: boolean;
  mmkvRoundTripOk: boolean;
  checks: Record<string, boolean>;
  missing: string[];
  installedModuleCount: number;
  installedViewManagerCount: number;
}

let bootDiagRan = false;

export async function runNativeDiagnosticsAndConfirmHealth(): Promise<BootDiagnosticsReport> {
  if (bootDiagRan) {
    return {
      ok: true,
      timestamp: new Date().toISOString(),
      platform: Platform.OS,
      otaHealthConfirmed: true,
      mmkvRoundTripOk: true,
      checks: {},
      missing: [],
      installedModuleCount: 0,
      installedViewManagerCount: 0,
    };
  }
  bootDiagRan = true;

  let otaHealthConfirmed = false;
  try {
    if (IDOTAModule?.confirmBundleHealthy) {
      const h = await IDOTAModule.confirmBundleHealthy();
      otaHealthConfirmed = Boolean(h?.ok);
    }
  } catch {}

  let mmkvRoundTripOk = false;
  try {
    const kv = getMMKV();
    if (kv) {
      kv.set('__v3_boot_probe', 'ok');
      mmkvRoundTripOk = kv.getString('__v3_boot_probe') === 'ok';
    }
  } catch {}

  let sysDiag: any = null;
  try {
    if (IDSystemModule?.getInstalledNativeModules) {
      sysDiag = await IDSystemModule.getInstalledNativeModules();
    }
  } catch {}

  const checks: Record<string, boolean> = {
    // Original v2.5.6 native modules & views
    IDAudioModule: Boolean(IDAudioModule),
    IDBrowserModule: Boolean(IDBrowserModule),
    IDStorageModule: Boolean(IDStorageModule),
    IDYouTubeView: hasViewManager('IDYouTubeView'),
    IDOTAModule: Boolean(IDOTAModule),
    // New Step 3 NPM native stack
    MMKV: Boolean(NativeModules.MMKV) && mmkvRoundTripOk,
    FastImageView: hasViewManager('FastImageView'),
    FlashList_AutoLayoutView: hasViewManager('AutoLayoutView'),
    FlashList_CellContainer: hasViewManager('CellContainer'),
    RNCNetInfo: Boolean(NativeModules.RNCNetInfo),
    RNGestureHandlerModule: Boolean(NativeModules.RNGestureHandlerModule),
    ReanimatedModule: Boolean(NativeModules.ReanimatedModule),
    RNSVGSvgView: hasViewManager('RNSVGSvgView'),
    BVLinearGradient: hasViewManager('BVLinearGradient'),
    RNCMaskedView: hasViewManager('RNCMaskedView'),
    RNCSafeAreaProvider: hasViewManager('RNCSafeAreaProvider'),
    RNSScreenContainer: hasViewManager('RNSScreenContainer'),
    // New Step 5 Apple-framework native modules & views
    IDFileSystemModule: Boolean(IDFileSystemModule),
    IDShareModule: Boolean(IDShareModule),
    IDShazamModule: Boolean(IDShazamModule),
    IDAudioToolsModule: Boolean(IDAudioToolsModule),
    IDAudioEngineModule: Boolean(IDAudioEngineModule),
    IDVolumeSliderView: hasViewManager('IDVolumeSliderView'),
    IDRoutePickerView: hasViewManager('IDRoutePickerView'),
    IDBlurView: hasViewManager('IDBlurView'),
    IDSFSymbolView: hasViewManager('IDSFSymbolView'),
    IDVideoCoverView: hasViewManager('IDVideoCoverView'),
    IDLiquidTabBar: hasViewManager('IDLiquidTabBar'),
    IDYouTubeControl: Boolean(NativeYouTubeControl),
    IDMediaPickerModule: Boolean(IDMediaPickerModule),
    IDBackgroundDownloadModule: Boolean(IDBackgroundDownloadModule),
    IDIncomingMediaModule: Boolean(IDIncomingMediaModule),
    IDYouTubeAuthModule: Boolean(IDYouTubeAuthModule),
    IDWifiTransferModule: Boolean(IDWifiTransferModule),
    IDKeychainModule: Boolean(IDKeychainModule),
    IDHapticsModule: Boolean(IDHapticsModule),
    IDDeviceModule: Boolean(IDDeviceModule),
    IDSystemModule: Boolean(IDSystemModule),
    IDSpeechModule: Boolean(IDSpeechModule),
  };

  const missing = Object.keys(checks).filter((k) => !checks[k]);
  const report: BootDiagnosticsReport = {
    ok: missing.length === 0 && otaHealthConfirmed,
    timestamp: new Date().toISOString(),
    platform: Platform.OS,
    otaHealthConfirmed,
    mmkvRoundTripOk,
    checks,
    missing,
    installedModuleCount: Number(sysDiag?.moduleCount || 0),
    installedViewManagerCount: Number(sysDiag?.viewManagerCount || 0),
  };

  try {
    if (IDFileSystemModule?.getDirectories && IDFileSystemModule?.writeFileBase64) {
      const dirs = await IDFileSystemModule.getDirectories();
      const diagPath = `${dirs.documents}/v3_boot_diagnostics.json`;
      await IDFileSystemModule.writeFileBase64(
        diagPath,
        utf8ToBase64(JSON.stringify(report, null, 2)),
        false,
      );
    }
  } catch {}

  if (report.ok) {
    console.log('[IDMUSIC_V3_BOOT_OK]', JSON.stringify({
      checksPassed: Object.keys(checks).length,
      installedModuleCount: report.installedModuleCount,
      installedViewManagerCount: report.installedViewManagerCount,
    }));
  } else {
    console.warn('[IDMUSIC_V3_BOOT_FAIL]', JSON.stringify({ missing, otaHealthConfirmed, mmkvRoundTripOk }));
  }

  return report;
}
