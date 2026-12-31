import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

interface LiveEqOverlayProps {
  isPlaying: boolean;
  radius?: number;
  barColor?: string;
  barHeight?: number;
  barWidth?: number;
}

/**
 * Apple Music-style live animated equalizer bars overlaid on the currently
 * playing track's artwork thumbnail (100% native-driven scaleY).
 */
export const LiveEqOverlay: React.FC<LiveEqOverlayProps> = React.memo(
  ({
    isPlaying,
    radius = 8,
    barColor = '#FFFFFF',
    barHeight = 16,
    barWidth = 3,
  }) => {
    const b1 = useRef(new Animated.Value(0.32)).current;
    const b2 = useRef(new Animated.Value(0.65)).current;
    const b3 = useRef(new Animated.Value(0.45)).current;
    const b4 = useRef(new Animated.Value(0.55)).current;

    useEffect(() => {
      if (!isPlaying) {
        Animated.parallel([
          Animated.timing(b1, { toValue: 0.28, duration: 180, isInteraction: false, useNativeDriver: true }),
          Animated.timing(b2, { toValue: 0.42, duration: 180, isInteraction: false, useNativeDriver: true }),
          Animated.timing(b3, { toValue: 0.24, duration: 180, isInteraction: false, useNativeDriver: true }),
          Animated.timing(b4, { toValue: 0.34, duration: 180, isInteraction: false, useNativeDriver: true }),
        ]).start();
        return;
      }

      const makeLoop = (val: Animated.Value, lo: number, hi: number, d1: number, d2: number) =>
        Animated.loop(
          Animated.sequence([
            Animated.timing(val, {
              toValue: hi,
              duration: d1,
              easing: Easing.inOut(Easing.sin),
              isInteraction: false,
              useNativeDriver: true,
            }),
            Animated.timing(val, {
              toValue: lo,
              duration: d2,
              easing: Easing.inOut(Easing.sin),
              isInteraction: false,
              useNativeDriver: true,
            }),
          ]),
        );

      const l1 = makeLoop(b1, 0.25, 0.95, 310, 270);
      const l2 = makeLoop(b2, 0.35, 1.0, 240, 320);
      const l3 = makeLoop(b3, 0.22, 0.88, 290, 250);
      const l4 = makeLoop(b4, 0.30, 0.92, 340, 260);
      l1.start();
      l2.start();
      l3.start();
      l4.start();

      return () => {
        l1.stop();
        l2.stop();
        l3.stop();
        l4.stop();
      };
    }, [isPlaying, b1, b2, b3, b4]);

    const bars = [b1, b2, b3, b4];

    return (
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFillObject,
          styles.scrim,
          { borderRadius: radius },
        ]}>
        <View style={[styles.barsRow, { height: barHeight }]}>
          {bars.map((anim, i) => (
            <Animated.View
              key={`eq-${i}`}
              style={{
                width: barWidth,
                height: barHeight,
                borderRadius: barWidth / 2,
                backgroundColor: barColor,
                transform: [{ scaleY: anim }],
              }}
            />
          ))}
        </View>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  scrim: {
    backgroundColor: 'rgba(0,0,0,0.44)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2.5,
  },
});
