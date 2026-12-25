import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { ThemeStyle } from '../types';

interface Props {
  themeStyle: ThemeStyle;
  accent: string;
}

/**
 * Pure React Native luminous aurora mesh behind translucent acrylic glass surfaces.
 * Gives cards, sheets, and floating pills real Liquid Glass depth with zero native blur pods.
 */
export const AcrylicBackdrop: React.FC<Props> = React.memo(({ themeStyle, accent }) => {
  const c1 = themeStyle === 'idBlue' ? '#0A84FF' : themeStyle === 'youtubeMusic' ? '#FF0033' : '#FA2D48';
  const c2 = themeStyle === 'idBlue' ? '#5E5CE6' : themeStyle === 'youtubeMusic' ? '#9B1D55' : '#7C3AED';
  const c3 = themeStyle === 'idBlue' ? '#00C7BE' : themeStyle === 'youtubeMusic' ? '#2B1420' : '#0EA5E9';
  const base = themeStyle === 'youtubeMusic' ? '#050507' : themeStyle === 'idBlue' ? '#050B16' : '#08080D';

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: base, overflow: 'hidden' }]}>
      {/* Soft top-right primary glow */}
      <View
        style={[
          styles.orb,
          {
            width: 340,
            height: 340,
            borderRadius: 170,
            top: -110,
            right: -80,
            backgroundColor: c1,
            opacity: 0.24,
          },
        ]}
      />
      {/* Mid-left deep violet/indigo refractive wash */}
      <View
        style={[
          styles.orb,
          {
            width: 380,
            height: 380,
            borderRadius: 190,
            top: '28%',
            left: -160,
            backgroundColor: c2,
            opacity: 0.20,
          },
        ]}
      />
      {/* Bottom-right cool cyan/teal counter-glow for acrylic contrast */}
      <View
        style={[
          styles.orb,
          {
            width: 320,
            height: 320,
            borderRadius: 160,
            bottom: -90,
            right: -100,
            backgroundColor: c3,
            opacity: 0.16,
          },
        ]}
      />
      {/* Bottom-left subtle accent whisper behind floating tab pill */}
      <View
        style={[
          styles.orb,
          {
            width: 240,
            height: 240,
            borderRadius: 120,
            bottom: 30,
            left: -60,
            backgroundColor: accent,
            opacity: 0.13,
          },
        ]}
      />
      {/* Frosted dark glass veil to preserve high text legibility */}
      <View style={[StyleSheet.absoluteFillObject, styles.veil]} />
    </View>
  );
});

const styles = StyleSheet.create({
  orb: {
    position: 'absolute',
  },
  veil: {
    backgroundColor: 'rgba(8, 8, 14, 0.36)',
  },
});
