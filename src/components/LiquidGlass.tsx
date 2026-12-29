import React from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { IDBlurView } from '../services/nativeV3';

export type LiquidGlassVariant = 'backdrop' | 'sheet' | 'card' | 'pill';

interface LiquidGlassLayerProps {
  isDark: boolean;
  radius?: number;
  variant?: LiquidGlassVariant;
  tintColor?: string;
  borderColor?: string;
  topCornersOnly?: boolean;
  style?: ViewStyle;
}

/**
 * Pure non-interactive (pointerEvents="none") Apple-style Liquid Glass layer.
 * More translucent so artwork & gradients refract clearly through cards, pills, and sheets.
 */
export const LiquidGlassLayer: React.FC<LiquidGlassLayerProps> = React.memo(
  ({
    isDark,
    radius = 24,
    variant = 'sheet',
    tintColor,
    borderColor,
    topCornersOnly = false,
    style,
  }) => {
    const cornerStyle: ViewStyle = topCornersOnly
      ? {
          borderTopLeftRadius: radius,
          borderTopRightRadius: radius,
          borderCurve: 'continuous',
        }
      : {
          borderRadius: radius,
          borderCurve: 'continuous',
        };

    const blurType =
      variant === 'backdrop'
        ? isDark
          ? 'ultraThinMaterialDark'
          : 'light'
        : variant === 'pill'
          ? isDark
            ? 'ultraThinMaterialDark'
            : 'regular'
          : variant === 'card'
            ? isDark
              ? 'thinMaterialDark'
              : 'systemMaterial'
            : isDark
              ? 'materialDark'
              : 'systemMaterial';

    const blurAlpha =
      variant === 'backdrop'
        ? isDark
          ? 0.56
          : 0.48
        : variant === 'pill'
          ? isDark
            ? 0.88
            : 0.86
          : variant === 'card'
            ? isDark
              ? 0.86
              : 0.84
            : isDark
              ? 0.90
              : 0.88;

    const resolvedTint =
      tintColor ||
      (variant === 'backdrop'
        ? isDark
          ? 'rgba(0,0,0,0.42)'
          : 'rgba(15,23,42,0.22)'
        : variant === 'card'
          ? isDark
            ? 'rgba(20,22,28,0.62)'
            : 'rgba(248,250,252,0.74)'
          : variant === 'pill'
            ? isDark
              ? 'rgba(20,22,28,0.68)'
              : 'rgba(248,250,252,0.78)'
            : isDark
              ? 'rgba(18,20,26,0.74)'
              : 'rgba(248,250,252,0.82)');

    const outerBorder =
      borderColor ||
      (isDark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.11)');
    const topHighlight = isDark ? 'rgba(255,255,255,0.38)' : 'rgba(255,255,255,0.88)';

    const sheenColors =
      variant === 'backdrop'
        ? null
        : isDark
          ? ['rgba(255,255,255,0.18)', 'rgba(255,255,255,0.02)', 'rgba(0,0,0,0.08)']
          : ['rgba(255,255,255,0.56)', 'rgba(255,255,255,0.10)', 'rgba(15,23,42,0.04)'];

    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, cornerStyle, { overflow: 'hidden' }, style]}>
        {IDBlurView ? (
          <IDBlurView
            blurType={blurType}
            blurAlpha={blurAlpha}
            style={StyleSheet.absoluteFillObject}
          />
        ) : null}
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFillObject, { backgroundColor: resolvedTint }]}
        />
        {sheenColors && LinearGradient ? (
          <LinearGradient
            pointerEvents="none"
            colors={sheenColors}
            locations={[0, 0.45, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFillObject}
          />
        ) : null}
        {variant !== 'backdrop' ? (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              cornerStyle,
              {
                borderWidth: 1,
                borderColor: outerBorder,
                borderTopColor: topHighlight,
                borderBottomWidth: topCornersOnly ? 0 : 1,
              },
            ]}
          />
        ) : null}
      </View>
    );
  },
);
