import React, { useRef } from 'react';
import { Animated, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { IDBlurView } from '../services/nativeV3';
import { triggerTapHaptic } from '../utils/tapHaptics';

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
 * Uses native UIVisualEffectView (IDBlurView) with airy translucent tint veils,
 * specular top rim highlights, and cool-grey/smoked bottom edges so artwork
 * colors softly bleed through in both Light Mode and Dark Mode.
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

    // IDBlurViewManager supports: ultraThinMaterialDark, thinMaterialDark, materialDark,
    // thickMaterialDark, dark, light, extraLight, regular, prominent, systemMaterial.
    // Use explicit 'light' in Light Mode so Light Mode remains airy even if iOS is in Dark Mode.
    const blurType =
      variant === 'backdrop'
        ? isDark
          ? 'ultraThinMaterialDark'
          : 'light'
        : variant === 'pill'
          ? isDark
            ? 'ultraThinMaterialDark'
            : 'light'
          : variant === 'card'
            ? isDark
              ? 'thinMaterialDark'
              : 'light'
            : isDark
              ? 'materialDark'
              : 'light';

    const blurAlpha =
      variant === 'backdrop'
        ? isDark
          ? 0.54
          : 0.48
        : variant === 'pill'
          ? isDark
            ? 0.86
            : 0.82
          : variant === 'card'
            ? isDark
              ? 0.84
              : 0.82
            : isDark
              ? 0.90
              : 0.88;

    const resolvedTint =
      tintColor ||
      (variant === 'backdrop'
        ? isDark
          ? 'rgba(0,0,0,0.40)'
          : 'rgba(15,23,42,0.18)'
        : variant === 'card'
          ? isDark
            ? 'rgba(28,28,32,0.46)'
            : 'rgba(255,255,255,0.48)'
          : variant === 'pill'
            ? isDark
              ? 'rgba(28,28,32,0.44)'
              : 'rgba(255,255,255,0.44)'
            : isDark
              ? 'rgba(22,22,26,0.58)'
              : 'rgba(255,255,255,0.58)');

    const outerBorder =
      borderColor ||
      (isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.09)');
    const topHighlight = isDark ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.88)';
    const bottomRim = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.11)';

    const sheenColors =
      variant === 'backdrop'
        ? null
        : isDark
          ? ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0.02)', 'rgba(0,0,0,0.06)']
          : ['rgba(255,255,255,0.42)', 'rgba(255,255,255,0.06)', 'rgba(148,163,184,0.08)'];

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
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: outerBorder,
                borderTopWidth: 0.75,
                borderTopColor: topHighlight,
                borderBottomWidth: topCornersOnly ? 0 : StyleSheet.hairlineWidth,
                borderBottomColor: bottomRim,
              },
            ]}
          />
        ) : null}
      </View>
    );
  },
);

interface LiquidGlassSurfaceProps {
  isDark: boolean;
  radius?: number;
  variant?: LiquidGlassVariant;
  tintColor?: string;
  borderColor?: string;
  shadow?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

/**
 * Reusable frosted Liquid Glass container with soft ambient elevation shadow
 * and continuous iOS corner rounding.
 */
export const LiquidGlassSurface: React.FC<LiquidGlassSurfaceProps> = React.memo(
  ({
    isDark,
    radius = 999,
    variant = 'pill',
    tintColor,
    borderColor,
    shadow = true,
    style,
    contentStyle,
    children,
  }) => {
    return (
      <View
        style={[
          {
            borderRadius: radius,
            borderCurve: 'continuous',
          },
          shadow && {
            shadowColor: '#000000',
            shadowOpacity: isDark ? 0.34 : 0.11,
            shadowRadius: 20,
            shadowOffset: { width: 0, height: 6 },
            elevation: 10,
          },
          style,
        ]}>
        <View
          style={[
            {
              borderRadius: radius,
              borderCurve: 'continuous',
              overflow: 'hidden',
            },
            contentStyle,
          ]}>
          <LiquidGlassLayer
            isDark={isDark}
            radius={radius}
            variant={variant}
            tintColor={tintColor}
            borderColor={borderColor}
          />
          {children}
        </View>
      </View>
    );
  },
);

interface SpringPressableProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  pressScale?: number;
  haptic?: boolean;
  children: React.ReactNode;
}

/**
 * 60fps native-driver spring press feedback (scale: 1 -> 0.97) for cards,
 * rows, and glass pill buttons.
 */
export const SpringPressable: React.FC<SpringPressableProps> = React.memo(
  ({ style, pressScale = 0.97, haptic = true, onPressIn, onPressOut, children, ...rest }) => {
    const scale = useRef(new Animated.Value(1)).current;

    const handleIn: PressableProps['onPressIn'] = (e) => {
      if (haptic) triggerTapHaptic();
      Animated.spring(scale, {
        toValue: pressScale,
        damping: 18,
        stiffness: 340,
        mass: 0.6,
        useNativeDriver: true,
      }).start();
      onPressIn?.(e);
    };

    const handleOut: PressableProps['onPressOut'] = (e) => {
      Animated.spring(scale, {
        toValue: 1,
        damping: 15,
        stiffness: 260,
        mass: 0.6,
        useNativeDriver: true,
      }).start();
      onPressOut?.(e);
    };

    return (
      <Pressable onPressIn={handleIn} onPressOut={handleOut} {...rest}>
        <Animated.View style={[style, { transform: [{ scale }] }]}>
          {children}
        </Animated.View>
      </Pressable>
    );
  },
);
