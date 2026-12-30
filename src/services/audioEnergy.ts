import { NativeAudioTools } from './nativeV3';

interface CachedWaveform {
  samples: number[];
  duration: number;
}

const cache = new Map<string, CachedWaveform>();
const inflight = new Map<string, Promise<number[] | null>>();
let activeTrackId: string | null = null;
let activeLyricTimes: number[] = [];

export function setActiveLyricTimestamps(trackId: string | null, times: number[]): void {
  activeTrackId = trackId;
  activeLyricTimes = times;
}

function getLyricPulse(trackId: string | undefined, timeSec: number): number {
  if (!trackId || trackId !== activeTrackId || activeLyricTimes.length === 0) return 0;
  // Binary search nearest lyric timestamp <= timeSec
  let lo = 0;
  let hi = activeLyricTimes.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (activeLyricTimes[mid] <= timeSec) {
      best = activeLyricTimes[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (best < 0) return 0;
  const age = timeSec - best;
  if (age >= 0 && age < 0.45) {
    // Smooth crisp pulse on each lyric line entry
    return Math.pow(1 - age / 0.45, 1.6) * 0.28;
  }
  return 0;
}

export async function loadWaveformEnergy(
  trackId: string,
  localPath: string | undefined,
  durationSec: number,
): Promise<number[] | null> {
  if (!trackId || !localPath) return null;
  const existing = cache.get(trackId);
  if (existing && existing.samples.length > 0) return existing.samples;
  if (inflight.has(trackId)) return inflight.get(trackId)!;
  if (!NativeAudioTools?.generateWaveformSamples) return null;

  const cleanPath = localPath.replace(/^file:\/\//i, '');
  const p = (async () => {
    try {
      const res = await NativeAudioTools.generateWaveformSamples(cleanPath, 512);
      const arr = Array.isArray(res?.samples)
        ? res.samples.filter((n: any) => typeof n === 'number' && Number.isFinite(n))
        : [];
      if (arr.length >= 16) {
        cache.set(trackId, { samples: arr, duration: durationSec > 0 ? durationSec : 0 });
        return arr;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflight.delete(trackId);
    }
  })();

  inflight.set(trackId, p);
  return p;
}

export interface EnergyFrame {
  energy: number;
  transient: number;
  lyricPulse: number;
  hasWaveform: boolean;
}

export function getEnergyFrame(
  trackId: string | undefined,
  timeSec: number,
  durationSec: number,
): EnergyFrame {
  const lyricPulse = getLyricPulse(trackId, timeSec);
  if (!trackId || durationSec <= 0) {
    return { energy: 0, transient: 0, lyricPulse, hasWaveform: false };
  }
  const entry = cache.get(trackId);
  if (!entry || entry.samples.length < 16) {
    return { energy: 0, transient: 0, lyricPulse, hasWaveform: false };
  }

  const samples = entry.samples;
  const len = samples.length;
  const pos = Math.max(0, Math.min(len - 1.001, (timeSec / durationSec) * (len - 1)));
  const idx = Math.floor(pos);
  const frac = pos - idx;
  const cur = samples[idx] * (1 - frac) + samples[Math.min(len - 1, idx + 1)] * frac;
  const prev = samples[Math.max(0, idx - 1)];
  const transient = Math.max(0, cur - prev);

  return {
    energy: Math.max(0.05, Math.min(1, cur)),
    transient: Math.min(1, transient * 2.8),
    lyricPulse,
    hasWaveform: true,
  };
}
