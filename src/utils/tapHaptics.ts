import { NativeHaptics } from '../services/nativeV3';

let lastTapHapticAt = 0;

/**
 * Fires a subtle, Apple-style soft haptic tap on button interactions.
 * Throttled (>= 65ms) so rapid taps never buzz or lag the JS thread.
 */
export function triggerTapHaptic(style: 'soft' | 'light' = 'soft'): void {
  const now = Date.now();
  if (now - lastTapHapticAt < 65) return;
  lastTapHapticAt = now;
  try {
    if (NativeHaptics?.impact) {
      NativeHaptics.impact(style);
    } else if (NativeHaptics?.selection) {
      NativeHaptics.selection();
    }
  } catch {}
}
