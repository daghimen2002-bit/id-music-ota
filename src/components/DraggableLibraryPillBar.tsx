import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  LayoutAnimation,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { LiquidGlassLayer } from './LiquidGlass';
import { DownloadedCheckBadge, HeartVectorIcon } from './PlayerIcons';
import { MusicNoteSvgIcon } from './SettingsIcons';
import { SFSymbol } from './SFSymbol';
import { NativeHaptics } from '../services/nativeV3';
import { triggerTapHaptic } from '../utils/tapHaptics';

export type LibraryCatKey = 'downloaded' | 'favorites' | 'songs' | 'fetcher' | 'stats';

export interface LibraryPillItem {
  key: LibraryCatKey;
  label: string;
  count?: number;
  icon: string;
}

interface DraggableLibraryPillBarProps {
  order: LibraryCatKey[];
  items: Record<LibraryCatKey, LibraryPillItem>;
  activeKey: string;
  isDark: boolean;
  isRTL: boolean;
  accent: string;
  textColor: string;
  textSecondaryColor: string;
  isTablet: boolean;
  onSelectTab: (key: LibraryCatKey) => void;
  onOrderChange: (nextOrder: LibraryCatKey[]) => void;
  onOrderCommit: (finalOrder: LibraryCatKey[]) => void;
}

export const DraggableLibraryPillBar: React.FC<DraggableLibraryPillBarProps> = ({
  order,
  items,
  activeKey,
  isDark,
  isRTL,
  accent,
  textColor,
  textSecondaryColor,
  isTablet,
  onSelectTab,
  onOrderChange,
  onOrderCommit,
}) => {
  const { width: winW } = useWindowDimensions();
  const scrollViewRef = useRef<ScrollView>(null);
  const orderRef = useRef<LibraryCatKey[]>(order);
  orderRef.current = order;

  const pillLayoutsRef = useRef<Record<string, { x: number; width: number }>>({});
  const scrollOffsetRef = useRef(0);
  const contentWidthRef = useRef(0);
  const containerWidthRef = useRef(winW);

  const [draggingKey, setDraggingKey] = useState<LibraryCatKey | null>(null);
  const draggingKeyRef = useRef<LibraryCatKey | null>(null);
  const dragX = useRef(new Animated.Value(0)).current;

  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoScrollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startPageXRef = useRef(0);
  const startPageYRef = useRef(0);
  const anchorPageXRef = useRef(0);
  const movedBeforeHoldRef = useRef(false);
  const pressStartAtRef = useRef(0);
  const maxMoveDistRef = useRef(0);
  const lastSwapAtRef = useRef(0);

  const clearTimers = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (autoScrollTimerRef.current) {
      clearInterval(autoScrollTimerRef.current);
      autoScrollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const stopAutoScroll = useCallback(() => {
    if (autoScrollTimerRef.current) {
      clearInterval(autoScrollTimerRef.current);
      autoScrollTimerRef.current = null;
    }
  }, []);

  const updateEdgeAutoScroll = useCallback(
    (pageX: number) => {
      if (!draggingKeyRef.current) {
        stopAutoScroll();
        return;
      }
      const edgeZone = 45;
      const step = pageX < edgeZone ? -10 : pageX > winW - edgeZone ? 10 : 0;
      if (step === 0) {
        stopAutoScroll();
        return;
      }
      if (autoScrollTimerRef.current) return;
      autoScrollTimerRef.current = setInterval(() => {
        if (!draggingKeyRef.current) {
          stopAutoScroll();
          return;
        }
        const maxScroll = Math.max(0, contentWidthRef.current - containerWidthRef.current);
        if (maxScroll <= 0) return;
        const nextOffset = Math.max(0, Math.min(maxScroll, scrollOffsetRef.current + step));
        if (nextOffset !== scrollOffsetRef.current) {
          const appliedDelta = nextOffset - scrollOffsetRef.current;
          scrollOffsetRef.current = nextOffset;
          scrollViewRef.current?.scrollTo({ x: nextOffset, animated: false });
          anchorPageXRef.current -= appliedDelta;
        }
      }, 24);
    },
    [stopAutoScroll, winW],
  );

  const finishDrag = useCallback(
    (key: LibraryCatKey, wasCancelled: boolean) => {
      clearTimers();
      if (draggingKeyRef.current === key) {
        draggingKeyRef.current = null;
        setDraggingKey(null);
        try {
          scrollViewRef.current?.setNativeProps({ scrollEnabled: true });
        } catch {}
        Animated.spring(dragX, {
          toValue: 0,
          useNativeDriver: true,
          speed: 26,
          bounciness: 6,
        }).start();
        onOrderCommit([...orderRef.current]);
        return;
      }
      const isQuickTap = Date.now() - pressStartAtRef.current < 260 && maxMoveDistRef.current < 18;
      if (!wasCancelled && (!movedBeforeHoldRef.current || isQuickTap)) {
        triggerTapHaptic();
        onSelectTab(key);
      }
    },
    [clearTimers, dragX, onOrderCommit, onSelectTab],
  );

  const renderPillIcon = (key: LibraryCatKey, isActive: boolean) => {
    const iconColor = isActive ? '#FFFFFF' : textSecondaryColor;
    if (key === 'downloaded') {
      return (
        <SFSymbol
          name="arrow.down.circle.fill"
          size={15}
          color={iconColor}
          fallback={<DownloadedCheckBadge size={13} />}
        />
      );
    }
    if (key === 'favorites') {
      return (
        <SFSymbol
          name="heart.fill"
          size={14}
          color={iconColor}
          fallback={<HeartVectorIcon size={13} color={iconColor} filled />}
        />
      );
    }
    if (key === 'songs') {
      return (
        <SFSymbol
          name="music.note"
          size={14}
          color={iconColor}
          fallback={<MusicNoteSvgIcon size={14} color={iconColor} />}
        />
      );
    }
    if (key === 'fetcher') {
      return (
        <SFSymbol
          name="square.and.arrow.down"
          size={14}
          color={iconColor}
          fallback={<Text style={{ fontSize: 13, fontWeight: '700', color: iconColor }}>⇩</Text>}
        />
      );
    }
    return (
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 12 }}>
        <View style={{ width: 2.5, height: 6, borderRadius: 1, backgroundColor: iconColor }} />
        <View style={{ width: 2.5, height: 11, borderRadius: 1, backgroundColor: iconColor }} />
        <View style={{ width: 2.5, height: 8, borderRadius: 1, backgroundColor: iconColor }} />
      </View>
    );
  };

  return (
    <ScrollView
      ref={scrollViewRef}
      horizontal
      scrollEnabled={!draggingKey}
      scrollEventThrottle={16}
      onLayout={(e) => {
        containerWidthRef.current = e.nativeEvent.layout.width || winW;
      }}
      onContentSizeChange={(w) => {
        contentWidthRef.current = w;
      }}
      onScroll={(e) => {
        scrollOffsetRef.current = e.nativeEvent.contentOffset.x;
      }}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{
        flexDirection: isRTL ? 'row-reverse' : 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: isTablet ? 24 : 16,
        paddingTop: 6,
        paddingBottom: 14,
      }}>
      {order.map((k) => {
        const item = items[k];
        if (!item) return null;
        const active = item.key !== 'stats' && activeKey === item.key;
        const isDragging = draggingKey === item.key;

        return (
          <Animated.View
            key={item.key}
            onLayout={(e) => {
              pillLayoutsRef.current[item.key] = {
                x: e.nativeEvent.layout.x,
                width: e.nativeEvent.layout.width,
              };
            }}
            onStartShouldSetResponder={() => true}
            onResponderTerminationRequest={() => draggingKeyRef.current !== item.key}
            onResponderGrant={(e) => {
              clearTimers();
              const px = e.nativeEvent.pageX;
              const py = e.nativeEvent.pageY;
              startPageXRef.current = px;
              startPageYRef.current = py;
              anchorPageXRef.current = px;
              movedBeforeHoldRef.current = false;
              pressStartAtRef.current = Date.now();
              maxMoveDistRef.current = 0;

              holdTimerRef.current = setTimeout(() => {
                holdTimerRef.current = null;
                if (movedBeforeHoldRef.current) return;
                anchorPageXRef.current = startPageXRef.current;
                dragX.setValue(0);
                draggingKeyRef.current = item.key;
                setDraggingKey(item.key);
                try {
                  scrollViewRef.current?.setNativeProps({ scrollEnabled: false });
                } catch {}
                try {
                  NativeHaptics?.impact?.('medium');
                } catch {}
              }, 220);
            }}
            onResponderMove={(e) => {
              const px = e.nativeEvent.pageX;
              const py = e.nativeEvent.pageY;

              if (draggingKeyRef.current !== item.key) {
                const dx = Math.abs(px - startPageXRef.current);
                const dy = Math.abs(py - startPageYRef.current);
                const dist = Math.max(dx, dy);
                if (dist > maxMoveDistRef.current) maxMoveDistRef.current = dist;
                if (dx > 12 || dy > 12) {
                  movedBeforeHoldRef.current = true;
                  if (holdTimerRef.current) {
                    clearTimeout(holdTimerRef.current);
                    holdTimerRef.current = null;
                  }
                }
                return;
              }

              const deltaX = px - anchorPageXRef.current;
              dragX.setValue(deltaX);
              updateEdgeAutoScroll(px);

              const now = Date.now();
              if (now - lastSwapAtRef.current < 110) return;

              const curOrder = orderRef.current;
              const curIdx = curOrder.indexOf(item.key);
              if (curIdx < 0) return;
              const curLayout = pillLayoutsRef.current[item.key];
              if (!curLayout) return;
              const curCenter = curLayout.x + curLayout.width / 2 + deltaX;

              for (const neighborIdx of [curIdx - 1, curIdx + 1]) {
                if (neighborIdx < 0 || neighborIdx >= curOrder.length) continue;
                const neighborKey = curOrder[neighborIdx];
                const nLayout = pillLayoutsRef.current[neighborKey];
                if (!nLayout) continue;
                const nCenter = nLayout.x + nLayout.width / 2;
                const isNeighborLeft = nLayout.x < curLayout.x;
                const crossed = isNeighborLeft ? curCenter < nCenter : curCenter > nCenter;
                if (crossed) {
                  const next = [...curOrder];
                  [next[curIdx], next[neighborIdx]] = [next[neighborIdx], next[curIdx]];
                  orderRef.current = next;
                  const shift = isNeighborLeft ? -(nLayout.width + 10) : nLayout.width + 10;
                  anchorPageXRef.current += shift;
                  dragX.setValue(px - anchorPageXRef.current);
                  lastSwapAtRef.current = now;
                  try {
                    NativeHaptics?.selection?.();
                  } catch {}
                  try {
                    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                  } catch {}
                  onOrderChange(next);
                  break;
                }
              }
            }}
            onResponderRelease={() => {
              finishDrag(item.key, false);
            }}
            onResponderTerminate={() => {
              finishDrag(item.key, true);
            }}
            style={{
              zIndex: isDragging ? 999 : 1,
              opacity: isDragging ? 0.95 : 1,
              borderRadius: 999,
              borderCurve: 'continuous',
              shadowColor: isDragging ? '#000000' : active ? accent : '#000000',
              shadowOpacity: isDragging ? 0.34 : active ? (isDark ? 0.34 : 0.20) : isDark ? 0.26 : 0.08,
              shadowRadius: isDragging ? 18 : active ? 12 : 8,
              shadowOffset: { width: 0, height: isDragging ? 8 : 3 },
              elevation: isDragging ? 14 : active ? 6 : 3,
              transform: [
                { translateX: isDragging ? dragX : 0 },
                { scale: isDragging ? 1.07 : 1 },
              ],
            }}>
            <View
              pointerEvents="none"
              style={{
                borderRadius: 999,
                borderCurve: 'continuous',
                overflow: 'hidden',
              }}>
              <LiquidGlassLayer
                isDark={isDark}
                radius={999}
                variant="pill"
                tintColor={
                  active
                    ? isDark
                      ? accent + 'CC'
                      : accent + '22'
                    : undefined
                }
                borderColor={
                  active
                    ? isDark
                      ? 'rgba(255,255,255,0.28)'
                      : accent + '55'
                    : undefined
                }
              />
              <View
                style={{
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                  alignItems: 'center',
                  gap: 7,
                  paddingVertical: 7,
                  paddingHorizontal: 12,
                }}>
                <View
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: active
                      ? accent
                      : isDark
                        ? 'rgba(255,255,255,0.10)'
                        : 'rgba(15,23,42,0.06)',
                  }}>
                  {renderPillIcon(item.key, active)}
                </View>
                <Text
                  style={{
                    fontSize: 13.5,
                    fontWeight: active ? '700' : '600',
                    color: active ? (isDark ? '#FFFFFF' : accent) : textColor,
                  }}>
                  {item.label}
                </Text>
                {typeof item.count === 'number' ? (
                  <View
                    style={{
                      paddingHorizontal: 6,
                      paddingVertical: 1.5,
                      borderRadius: 999,
                      backgroundColor: active
                        ? isDark
                          ? 'rgba(255,255,255,0.22)'
                          : accent + '20'
                        : isDark
                          ? 'rgba(255,255,255,0.08)'
                          : 'rgba(15,23,42,0.06)',
                    }}>
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: active ? (isDark ? '#FFFFFF' : accent) : textSecondaryColor,
                      }}>
                      {item.count}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          </Animated.View>
        );
      })}
    </ScrollView>
  );
};
