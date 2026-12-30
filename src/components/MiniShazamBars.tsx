import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { getEnergyFrame, loadWaveformEnergy } from '../services/audioEnergy';
import { getPlaybackTime, subscribePlaybackTime } from '../services/playbackProgress';

const SHAZAM_BAR_H = 18;
const SHAZAM_REST = [0.72, 0.96, 0.54, 0.34];
const SHAZAM_PATTERNS: number[][] = [
  [0.86, 0.32, 0.96, 0.44, 0.72],
  [0.42, 1.0, 0.52, 0.88, 0.36],
  [0.74, 0.28, 0.92, 0.38, 0.64],
  [0.58, 0.22, 0.7, 0.3, 0.48],
];
const SHAZAM_DURS = [270, 230, 300, 260];

interface Props {
  active: boolean;
  color: string;
  trackId?: string;
  localPath?: string;
  duration?: number;
}

export const MiniShazamBars: React.FC<Props> = React.memo(
  ({ active, color, trackId, localPath, duration = 0 }) => {
    const bars = useRef([
      new Animated.Value(SHAZAM_REST[0]),
      new Animated.Value(SHAZAM_REST[1]),
      new Animated.Value(SHAZAM_REST[2]),
      new Animated.Value(SHAZAM_REST[3]),
    ]).current;
    const [hasWaveform, setHasWaveform] = useState(false);

    // Preload real PCM RMS waveform (512 bins via AVAssetReader) for local/offline files
    useEffect(() => {
      let alive = true;
      if (!trackId || !localPath) {
        setHasWaveform(false);
        return;
      }
      loadWaveformEnergy(trackId, localPath, duration).then((samples) => {
        if (alive) setHasWaveform(Boolean(samples && samples.length >= 16));
      });
      return () => {
        alive = false;
      };
    }, [trackId, localPath, duration]);

    useEffect(() => {
      if (!active) {
        const restAnims = bars.map((v, i) =>
          Animated.timing(v, {
            toValue: SHAZAM_REST[i],
            duration: 240,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        );
        Animated.parallel(restAnims).start();
        return;
      }

      // MODE 1: Real audio-energy + beat-transient + lyric-entry sync (downloaded/offline tracks)
      if (hasWaveform && trackId && duration > 0) {
        const applyFrame = (t: number) => {
          const frame = getEnergyFrame(trackId, t, duration);
          const e = frame.energy;
          const p = frame.transient;
          const lp = frame.lyricPulse;
          // 4 distinct bar responses for natural Shazam frequency silhouette
          const micro = Math.sin(t * 14.5) * 0.06;
          const micro2 = Math.cos(t * 19.2) * 0.05;
          const targets = [
            Math.max(0.14, Math.min(1, e * 0.88 + p * 0.34 + lp * 0.6 + micro)),
            Math.max(0.18, Math.min(1, e * 1.0 + p * 0.42 + lp * 0.85 + micro2)),
            Math.max(0.14, Math.min(1, e * 0.8 + p * 0.28 + lp * 0.7 - micro)),
            Math.max(0.12, Math.min(1, e * 0.62 + p * 0.22 + lp * 0.45 - micro2)),
          ];
          Animated.parallel(
            bars.map((v, i) =>
              Animated.timing(v, {
                toValue: targets[i],
                duration: 85,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
              }),
            ),
          ).start();
        };

        applyFrame(getPlaybackTime());
        return subscribePlaybackTime(applyFrame);
      }

      // MODE 2: Smooth rhythmic wave fallback for online / YouTube streams (no local PCM access)
      const loops = bars.map((v, i) => {
        const seq = SHAZAM_PATTERNS[i];
        const d = SHAZAM_DURS[i];
        return Animated.loop(
          Animated.sequence(
            seq.map((target, sIdx) =>
              Animated.timing(v, {
                toValue: target,
                duration: d + ((sIdx * 37 + i * 29) % 90),
                easing: Easing.inOut(Easing.sin),
                useNativeDriver: true,
              }),
            ),
          ),
        );
      });
      loops.forEach((l) => l.start());
      return () => {
        loops.forEach((l) => l.stop());
      };
    }, [active, bars, hasWaveform, trackId, duration]);

    return (
      <View
        pointerEvents="none"
        style={{
          flexDirection: 'row',
          direction: 'ltr',
          alignItems: 'flex-end',
          justifyContent: 'center',
          height: SHAZAM_BAR_H,
          gap: 2.6,
          marginHorizontal: 6,
        }}>
        {bars.map((v, i) => (
          <Animated.View
            key={`sb-${i}`}
            style={{
              width: 3.2,
              height: SHAZAM_BAR_H,
              borderRadius: 1.6,
              backgroundColor: color,
              opacity: active ? 1 : 0.72,
              transform: [
                {
                  translateY: v.interpolate({
                    inputRange: [0, 1],
                    outputRange: [SHAZAM_BAR_H / 2, 0],
                  }),
                },
                { scaleY: v },
              ],
            }}
          />
        ))}
      </View>
    );
  },
);
