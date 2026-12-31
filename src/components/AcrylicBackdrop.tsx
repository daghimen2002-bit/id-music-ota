import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import type { ThemeStyle } from '../types';
import { useAppTheme } from '../theme/ThemeContext';

interface Props {
  themeStyle?: ThemeStyle;
  accent?: string;
}

/**
 * Refined ambient canvas giving Liquid Glass cards, pills, and floating bars
 * genuine depth to blur & refract in both Light Mode and Dark Mode, with
 * native-driven smooth crossfade when the Dynamic Accent tint changes.
 */
export const AcrylicBackdrop: React.FC<Props> = React.memo(({ accent }) => {
  const { colors, isDark, accentColor } = useAppTheme();
  const activeAccent = accent || accentColor || '#FA2D48';

  const [prevAccent, setPrevAccent] = useState(activeAccent);
  const crossfade = useRef(new Animated.Value(1)).current;
  const lastAccentRef = useRef(activeAccent);

  useEffect(() => {
    if (activeAccent === lastAccentRef.current) return;
    setPrevAccent(lastAccentRef.current);
    lastAccentRef.current = activeAccent;
    crossfade.setValue(0);
    Animated.timing(crossfade, {
      toValue: 1,
      duration: 420,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [activeAccent, crossfade]);

  const baseColors = isDark
    ? ['#0B0D14', '#07080D', '#05060A']
    : ['#F2F2F7', '#F6F7FB', '#EEF0F5'];

  const makeGlow = (hex: string) =>
    isDark
      ? [`${hex}1E`, `${hex}07`, 'transparent']
      : [`${hex}10`, `${hex}04`, 'transparent'];

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: colors.bg }]}>
      {LinearGradient ? (
        <>
          <LinearGradient
            pointerEvents="none"
            colors={baseColors}
            start={{ x: 0.1, y: 0 }}
            end={{ x: 0.9, y: 1 }}
            style={StyleSheet.absoluteFillObject}
          />
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              {
                opacity: crossfade.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, 0],
                }),
              },
            ]}>
            <LinearGradient
              pointerEvents="none"
              colors={makeGlow(prevAccent)}
              locations={[0, 0.42, 0.85]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFillObject, { opacity: crossfade }]}>
            <LinearGradient
              pointerEvents="none"
              colors={makeGlow(activeAccent)}
              locations={[0, 0.42, 0.85]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
        </>
      ) : null}
    </View>
  );
});
