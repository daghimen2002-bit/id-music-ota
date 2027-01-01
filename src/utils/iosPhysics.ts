import { Animated, Easing } from 'react-native';

export interface IOSSpringConfig {
  mass: number;
  stiffness: number;
  damping: number;
}

/**
 * Critically damped, zero-overshoot iOS UINavigationController push/pop spring.
 */
export const IOS_SCREEN_SPRING: IOSSpringConfig = {
  mass: 1,
  stiffness: 360,
  damping: 36,
};

/**
 * Smooth iOS modal / NowPlaying sheet expansion & rubber-band dismiss spring.
 */
export const IOS_SHEET_SPRING: IOSSpringConfig = {
  mass: 1,
  stiffness: 320,
  damping: 32,
};

/**
 * Snappy iOS tab-bar glass pill & active indicator glide spring.
 */
export const IOS_PILL_SPRING: IOSSpringConfig = {
  mass: 0.8,
  stiffness: 420,
  damping: 30,
};

/**
 * Tactile iOS card/button scale-down (0.965) & release spring.
 */
export const IOS_PRESS_SPRING: IOSSpringConfig = {
  mass: 0.6,
  stiffness: 500,
  damping: 28,
};

/**
 * Standard iOS cubic deceleration curve for short opacity/timing transitions.
 */
export const IOS_EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1);

export function iosSpring(
  value: Animated.Value,
  toValue: number,
  config: IOSSpringConfig,
  extra?: Partial<Animated.SpringAnimationConfig>,
): Animated.CompositeAnimation {
  return Animated.spring(value, {
    toValue,
    mass: config.mass,
    stiffness: config.stiffness,
    damping: config.damping,
    useNativeDriver: true,
    ...extra,
  });
}
