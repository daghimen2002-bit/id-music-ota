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
 * Pure non-interactive (pointerEvents="none") frosted Liquid Glass layer.
 * Safe to drop as the first child inside any overflow:'hidden' sheet, card, modal, or pill.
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
            : 'extraLight'
          : variant === 'card'
            ? isDark
              ? 'thinMaterialDark'
              : 'extraLight'
            : isDark
              ? 'materialDark'
              : 'extraLight';

    const blurAlpha =
      variant === 'backdrop'
        ? isDark
          ? 0.55
          : 0.45
        : variant === 'pill'
          ? isDark
            ? 0.92
            : 0.96
          : isDark
            ? 0.88
            : 0.92;

    const resolvedTint =
      tintColor ||
      (variant === 'backdrop'
        ? isDark
          ? 'rgba(0,0,0,0.42)'
          : 'rgba(0,0,0,0.18)'
        : variant === 'card'
          ? isDark
            ? 'rgba(28,28,32,0.58)'
            : 'rgba(255,255,255,0.72)'
          : variant === 'pill'
            ? isDark
              ? 'rgba(28,28,30,0.68)'
              : 'rgba(255,255,255,0.74)'
            : isDark
              ? 'rgba(22,22,26,0.76)'
              : 'rgba(255,255,255,0.82)');

    const resolvedBorder =
      borderColor ||
      (isDark ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.92)');

    const sheenColors =
      variant === 'backdrop'
        ? null
        : isDark
          ? ['rgba(255,255,255,0.12)', 'rgba(255,255,255,0.01)']
          : ['rgba(255,255,255,0.56)', 'rgba(255,255,255,0.06)'];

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
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: resolvedBorder,
              },
            ]}
          />
        ) : null}
      </View>
    );
  },
);
