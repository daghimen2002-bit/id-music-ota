import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';

interface MarqueeTextProps {
  text: string;
  style?: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  isRTL?: boolean;
  speedPxPerSec?: number;
  pauseMs?: number;
}

/**
 * Apple Music-style 60/120fps native-driven horizontal marquee.
 * Static when text fits; smoothly glides with start/end pauses when overflowing.
 */
export const MarqueeText: React.FC<MarqueeTextProps> = React.memo(
  ({
    text,
    style,
    containerStyle,
    isRTL = false,
    speedPxPerSec = 34,
    pauseMs = 1500,
  }) => {
    const [containerW, setContainerW] = useState(0);
    const [contentW, setContentW] = useState(0);
    const translateX = useRef(new Animated.Value(0)).current;
    const animRef = useRef<Animated.CompositeAnimation | null>(null);

    const overflow = Math.max(0, contentW - containerW);
    const shouldScroll = containerW > 0 && overflow > 6;

    useEffect(() => {
      if (animRef.current) {
        animRef.current.stop();
        animRef.current = null;
      }
      translateX.setValue(0);

      if (!shouldScroll) return;

      const travelDist = overflow + 14;
      const travelMs = Math.max(1800, Math.round((travelDist / speedPxPerSec) * 1000));
      const targetX = isRTL ? travelDist : -travelDist;

      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(translateX, {
            toValue: 0,
            duration: pauseMs,
            easing: Easing.linear,
            isInteraction: false,
            useNativeDriver: true,
          }),
          Animated.timing(translateX, {
            toValue: targetX,
            duration: travelMs,
            easing: Easing.linear,
            isInteraction: false,
            useNativeDriver: true,
          }),
          Animated.timing(translateX, {
            toValue: targetX,
            duration: 1100,
            easing: Easing.linear,
            isInteraction: false,
            useNativeDriver: true,
          }),
          Animated.timing(translateX, {
            toValue: 0,
            duration: Math.min(900, Math.round(travelMs * 0.35)),
            easing: Easing.inOut(Easing.quad),
            isInteraction: false,
            useNativeDriver: true,
          }),
        ]),
      );
      animRef.current = loop;
      loop.start();

      return () => {
        loop.stop();
        animRef.current = null;
      };
    }, [text, shouldScroll, overflow, isRTL, speedPxPerSec, pauseMs, translateX]);

    return (
      <View
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          if (w > 0 && Math.abs(w - containerW) > 1) setContainerW(w);
        }}
        style={[styles.clip, containerStyle]}>
        {/* Hidden horizontal measurement container so text never wraps */}
        <ScrollView
          horizontal
          scrollEnabled={false}
          showsHorizontalScrollIndicator={false}
          pointerEvents="none"
          contentContainerStyle={{
            minWidth: containerW || undefined,
            justifyContent: isRTL ? 'flex-end' : 'flex-start',
          }}>
          <Animated.View
            onLayout={(e) => {
              const w = Math.round(e.nativeEvent.layout.width);
              if (w > 0 && Math.abs(w - contentW) > 1) setContentW(w);
            }}
            style={{ transform: [{ translateX }] }}>
            <Text
              numberOfLines={1}
              style={[
                style,
                { textAlign: isRTL ? 'right' : 'left' },
              ]}>
              {text}
            </Text>
          </Animated.View>
        </ScrollView>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
    width: '100%',
  },
});
