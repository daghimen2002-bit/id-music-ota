import { NativeHaptics } from '../services/nativeV3';

let lastTapHapticAt = 0;

/**
 * Fires an ultra-crisp, feather-light haptic tick matching the iOS keyboard tap.
 * Minimal 28ms throttle keeps rapid presses snappy without buzzing.
 */
export function triggerTapHaptic(_style: 'soft' | 'light' = 'light'): void {
  const now = Date.now();
  if (now - lastTapHapticAt < 28) return;
  lastTapHapticAt = now;
  try {
    if (NativeHaptics?.selection) {
      NativeHaptics.selection();
    } else if (NativeHaptics?.impact) {
      NativeHaptics.impact('light');
    }
  } catch {}
}
