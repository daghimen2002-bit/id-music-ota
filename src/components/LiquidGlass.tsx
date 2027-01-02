import React, { useRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  UIManager,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { IDBlurView } from '../services/nativeV3';
import { triggerTapHaptic } from '../utils/tapHaptics';
import { IOS_PRESS_SPRING, iosSpring } from '../utils/iosPhysics';

export type LiquidGlassVariant = 'backdrop' | 'sheet' | 'card' | 'pill';

const HAS_GLASS_STYLE_PROP = Boolean(
  (UIManager.getViewManagerConfig?.('IDBlurView') as any)?.NativeProps?.glassStyle,
);
const IS_IOS26_GLASS_ACTIVE =
  Platform.OS === 'ios' &&
  parseFloat(String(Platform.Version)) >= 26 &&
  HAS_GLASS_STYLE_PROP;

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
 * On iOS 26+ binaries, passes glassStyle="regular" + interactive to IDBlurView
 * for real UIGlassEffect optical refraction & lensing with ultra-subtle tint veils.
 * On older iOS/binaries, falls back to UIBlurEffect with airy translucent veils.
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
            : 'light'
          : variant === 'card'
            ? isDark
              ? 'thinMaterialDark'
              : 'light'
            : isDark
              ? 'materialDark'
              : 'light';

    const useNativeGlass = IS_IOS26_GLASS_ACTIVE && variant !== 'backdrop';
    const glassStyle = variant === 'backdrop' ? 'none' : variant === 'pill' ? 'clear' : 'regular';

    const blurAlpha = useNativeGlass
      ? variant === 'pill'
        ? 0.68
        : 1.0
      : variant === 'backdrop'
        ? isDark
          ? 0.54
          : 0.48
        : variant === 'pill'
          ? isDark
            ? 0.42
            : 0.38
          : variant === 'card'
            ? isDark
              ? 0.84
              : 0.82
            : isDark
              ? 0.90
              : 0.88;

    const nativeGlassTint =
      tintColor ||
      (variant === 'sheet'
        ? isDark
          ? 'rgba(22,22,26,0.22)'
          : 'rgba(255,255,255,0.18)'
        : variant === 'card'
          ? isDark
            ? 'rgba(28,28,32,0.14)'
            : 'rgba(255,255,255,0.12)'
          : variant === 'pill'
            ? isDark
              ? 'rgba(18,18,22,0.14)'
              : 'rgba(255,255,255,0.16)'
            : undefined);

    const resolvedTint =
      useNativeGlass
        ? 'transparent'
        : tintColor ||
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
                  ? 'rgba(16,16,20,0.22)'
                  : 'rgba(255,255,255,0.24)'
                : isDark
                  ? 'rgba(22,22,26,0.58)'
                  : 'rgba(255,255,255,0.58)');

    const outerBorder =
      borderColor ||
      (useNativeGlass
        ? isDark
          ? 'rgba(255,255,255,0.12)'
          : 'rgba(255,255,255,0.36)'
        : isDark
          ? 'rgba(255,255,255,0.16)'
          : 'rgba(15,23,42,0.09)');
    const topHighlight = isDark ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.88)';
    const bottomRim = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.11)';

    const sheenColors =
      variant === 'backdrop' || useNativeGlass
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
            glassStyle={glassStyle}
            interactive={variant === 'pill'}
            tintColor={useNativeGlass ? nativeGlassTint : undefined}
            style={StyleSheet.absoluteFillObject}
          />
        ) : null}
        {resolvedTint !== 'transparent' ? (
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFillObject, { backgroundColor: resolvedTint }]}
          />
        ) : null}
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
                borderTopWidth: useNativeGlass ? StyleSheet.hairlineWidth : 0.75,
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
 * 60/120fps native-driver spring press feedback (scale: 1 -> 0.965) for cards,
 * rows, and glass pill buttons.
 */
export const SpringPressable: React.FC<SpringPressableProps> = React.memo(
  ({ style, pressScale = 0.965, haptic = true, onPressIn, onPressOut, children, ...rest }) => {
    const scale = useRef(new Animated.Value(1)).current;

    const handleIn: PressableProps['onPressIn'] = (e) => {
      if (haptic) triggerTapHaptic();
      iosSpring(scale, pressScale, IOS_PRESS_SPRING).start();
      onPressIn?.(e);
    };

    const handleOut: PressableProps['onPressOut'] = (e) => {
      iosSpring(scale, 1, IOS_PRESS_SPRING).start();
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
