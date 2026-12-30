import React, { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';

const SHAZAM_BAR_H = 18;
const SHAZAM_REST = [0.72, 0.96, 0.54, 0.34];
const SHAZAM_PATTERNS: number[][] = [
  [0.86, 0.32, 0.96, 0.44, 0.72],
  [0.42, 1.0, 0.52, 0.88, 0.36],
  [0.74, 0.28, 0.92, 0.38, 0.64],
  [0.58, 0.22, 0.7, 0.3, 0.48],
];
const SHAZAM_DURS = [270, 230, 300, 260];

export const MiniShazamBars: React.FC<{ active: boolean; color: string }> = React.memo(
  ({ active, color }) => {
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
            duration: 240,
            easing: Easing.out(Easing.quad),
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
  },
);
