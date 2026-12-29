import { type HapticsIntensity } from '../types';
import { NativeAudio } from './native';
import { NativeHaptics } from './nativeV3';

/**
 * Calibrated scaling passed to IDAudioModule.m's CoreHaptics engine.
 * Note: IDAudioModule.m clamps intensity to [0.35, 1.0] and applies powf(combined, 0.70f)
 * perceptual boost on its continuous bed (bass <180Hz + melody >=180Hz), so values near 1.0
 * saturate quiet passages into a muddy buzz. These curves preserve wide dynamic headroom.
 */
export const HAPTIC_INTENSITY_CURVE: Record<HapticsIntensity, number> = {
  light: 0.42,
  medium: 0.65,
  strong: 0.90,
};

export type HapticsEngineState = 'idle' | 'analyzing' | 'synced' | 'apple';

export interface HapticsStatusMeta {
  labelEn: string;
  labelAr: string;
  isLiveSynced: boolean;
}

export function getHapticsStatusMeta(
  enabled: boolean,
  supportsHaptics: boolean,
  hapticsState: HapticsEngineState,
  outputLatencySec = 0,
): HapticsStatusMeta {
  if (!supportsHaptics) {
    return {
      labelEn: 'Haptics unsupported on this device',
      labelAr: 'الاهتزاز غير مدعوم على هذا الجهاز',
      isLiveSynced: false,
    };
  }
  if (!enabled) {
    return {
      labelEn: 'Music Haptics off',
      labelAr: 'الاهتزاز الموسيقي متوقف',
      isLiveSynced: false,
    };
  }
  if (hapticsState === 'analyzing') {
    return {
      labelEn: 'Analyzing beat & melody…',
      labelAr: 'جاري تحليل الإيقاع واللحن…',
      isLiveSynced: false,
    };
  }
  if (hapticsState === 'synced' || hapticsState === 'apple') {
    const btMs = outputLatencySec >= 0.03 ? Math.round(outputLatencySec * 1000) : 0;
    return {
      labelEn: btMs > 0 ? `CoreHaptics · BT +${btMs}ms` : 'CoreHaptics · Dual-Band Synced',
      labelAr: btMs > 0 ? `CoreHaptics · تأخير بلوتوث +${btMs}ms` : 'CoreHaptics · متزامن (باص + لحن)',
      isLiveSynced: true,
    };
  }
  return {
    labelEn: 'Waiting for analyzable audio stream',
    labelAr: 'بانتظار صوت قابل للتحليل',
    isLiveSynced: false,
  };
}

export function applyNativeMusicHaptics(enabled: boolean, intensity: HapticsIntensity): void {
  const scale = HAPTIC_INTENSITY_CURVE[intensity] ?? HAPTIC_INTENSITY_CURVE.medium;
  try {
    NativeAudio.setHaptics(Boolean(enabled), scale);
  } catch {}
}

export function stopNativeMusicHaptics(): void {
  try {
    NativeAudio.setHaptics(false, HAPTIC_INTENSITY_CURVE.light);
  } catch {}
}

/** Crisp Taptic preview using UIImpactFeedbackGenerator instead of coarse Vibration.vibrate */
export function previewHapticIntensity(intensity: HapticsIntensity): void {
  try {
    if (intensity === 'light') {
      NativeHaptics?.impact?.('light');
    } else if (intensity === 'medium') {
      NativeHaptics?.impact?.('medium');
    } else {
      NativeHaptics?.impact?.('heavy');
    }
  } catch {}
}

export function cycleHapticsMode(
  enabled: boolean,
  intensity: HapticsIntensity,
): { enabled: boolean; intensity: HapticsIntensity } {
  if (!enabled) return { enabled: true, intensity: 'medium' };
  if (intensity === 'light') return { enabled: true, intensity: 'medium' };
  if (intensity === 'medium') return { enabled: true, intensity: 'strong' };
  return { enabled: false, intensity: 'medium' };
}
