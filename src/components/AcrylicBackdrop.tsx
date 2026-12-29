import React from 'react';
import { StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import type { ThemeStyle } from '../types';
import { useAppTheme } from '../theme/ThemeContext';

interface Props {
  themeStyle?: ThemeStyle;
  accent?: string;
}

/**
 * Refined ambient canvas giving Liquid Glass cards, pills, and floating bars
 * genuine depth to blur & refract in both Light Mode and Dark Mode.
 */
export const AcrylicBackdrop: React.FC<Props> = React.memo(({ accent }) => {
  const { colors, isDark, accentColor } = useAppTheme();
  const activeAccent = accent || accentColor || '#FA2D48';

  const baseColors = isDark
    ? ['#0B0D14', '#07080D', '#05060A']
    : ['#E4EAF3', '#EEF2F8', '#E2E8F2'];

  const glowColors = isDark
    ? [`${activeAccent}22`, `${activeAccent}08`, 'transparent']
    : [`${activeAccent}18`, `${activeAccent}06`, 'transparent'];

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
          <LinearGradient
            pointerEvents="none"
            colors={glowColors}
            locations={[0, 0.42, 0.85]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFillObject}
          />
        </>
      ) : null}
    </View>
  );
});
