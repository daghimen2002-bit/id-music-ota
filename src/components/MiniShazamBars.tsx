import React, { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';

const SHAZAM_BAR_H = 18;
const SHAZAM_REST = [0.72, 0.96, 0.54, 0.34];
const SHAZAM_PATTERNS: number[][] = [
  [0.92, 0.28, 0.98, 0.42, 0.76, 0.34],
  [0.40, 1.00, 0.48, 0.90, 0.32, 0.84],
  [0.78, 0.26, 0.94, 0.38, 0.66, 0.30],
  [0.60, 0.20, 0.74, 0.28, 0.52, 0.24],
];
const SHAZAM_DURS = [210, 175, 235, 195];

interface Props {
  active: boolean;
  color: string;
  trackId?: string;
  localPath?: string;
  duration?: number;
}

export const MiniShazamBars: React.FC<Props> = React.memo(({ active, color }) => {
  const bars = useRef([
    new Animated.Value(SHAZAM_REST[0]),
    new Animated.Value(SHAZAM_REST[1]),
    new Animated.Value(SHAZAM_REST[2]),
    new Animated.Value(SHAZAM_REST[3]),
  ]).current;

  useEffect(() => {
    if (!active) {
      const restAnims = bars.map((v, i) =>
        Animated.timing(v, {
          toValue: SHAZAM_REST[i],
          duration: 200,
          easing: Easing.out(Easing.quad),
          isInteraction: false,
          useNativeDriver: true,
        }),
      );
      Animated.parallel(restAnims).start();
      return;
    }

    const loops = bars.map((v, i) => {
      const seq = SHAZAM_PATTERNS[i];
      const d = SHAZAM_DURS[i];
      return Animated.loop(
        Animated.sequence(
          seq.map((target, sIdx) =>
            Animated.timing(v, {
              toValue: target,
              duration: d + ((sIdx * 23 + i * 19) % 55),
              easing: Easing.inOut(Easing.sin),
              isInteraction: false,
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
  }, [active, bars]);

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
});
