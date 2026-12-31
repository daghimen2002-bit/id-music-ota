import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {
  TabHomeIcon,
  TabLibraryIcon,
  TabSearchIcon,
  TabSettingsIcon,
  TabVideosIcon,
} from './PlayerIcons';
import { useAppTheme } from '../theme/ThemeContext';
import { NativeHaptics } from '../services/nativeV3';
import { triggerTapHaptic } from '../utils/tapHaptics';

export type TabId = 'home' | 'browse' | 'library' | 'search' | 'settings';
const TABS: TabId[] = ['home', 'browse', 'library', 'search', 'settings'];
const ROW_PAD_H = 5;

interface Props {
  activeTab: TabId;
  isDark: boolean;
  isRTL: boolean;
  labels: Record<TabId, string>;
  onSelectTab: (id: TabId) => void;
}

export const LiquidTabBar: React.FC<Props> = React.memo(
  ({ activeTab, isDark, isRTL, labels, onSelectTab }) => {
    const { colors } = useAppTheme();
    const [rowW, setRowW] = useState(0);
    const [dragTab, setDragTab] = useState<TabId | null>(null);
    const [optimisticTab, setOptimisticTab] = useState<TabId | null>(null);
    const optimisticTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const rowRef = useRef<View | null>(null);
    const rowWRef = useRef(0);
    const rowPageXRef = useRef<number | null>(null);
    const grantLocalXRef = useRef(0);
    const isRTLRef = useRef(isRTL);
    const activeTabRef = useRef<TabId>(activeTab);
    const lastDragTabRef = useRef<TabId | null>(null);
    const onSelectRef = useRef(onSelectTab);
    const draggingRef = useRef(false);

    isRTLRef.current = isRTL;
    activeTabRef.current = activeTab;
    onSelectRef.current = onSelectTab;

    useEffect(() => {
      if (optimisticTab && activeTab === optimisticTab) {
        setOptimisticTab(null);
        if (optimisticTimerRef.current) {
          clearTimeout(optimisticTimerRef.current);
          optimisticTimerRef.current = null;
        }
      }
    }, [activeTab, optimisticTab]);

    const dropletX = useRef(new Animated.Value(0)).current;
    const dropletScaleX = useRef(new Animated.Value(1)).current;
    const dropletScaleY = useRef(new Animated.Value(1)).current;
    const dropletLift = useRef(new Animated.Value(0)).current;

    const iconScales = useRef<Record<TabId, Animated.Value>>({
      home: new Animated.Value(1),
      browse: new Animated.Value(1),
      library: new Animated.Value(1),
      search: new Animated.Value(1),
      settings: new Animated.Value(1),
    }).current;
    const settingsRot = useRef(new Animated.Value(0)).current;
    const prevTabAnimRef = useRef<TabId>(activeTab);
    const effectiveTab = optimisticTab || activeTab;

    useEffect(() => {
      if (prevTabAnimRef.current === effectiveTab) return;
      prevTabAnimRef.current = effectiveTab;
      const sc = iconScales[effectiveTab];
      if (effectiveTab === 'settings') {
        settingsRot.setValue(0);
        sc.setValue(0.92);
        Animated.parallel([
          Animated.sequence([
            Animated.timing(settingsRot, { toValue: 1, duration: 180, useNativeDriver: true }),
            Animated.spring(settingsRot, { toValue: 0, damping: 14, stiffness: 220, mass: 0.7, useNativeDriver: true }),
          ]),
          Animated.spring(sc, { toValue: 1, damping: 12, stiffness: 260, mass: 0.6, useNativeDriver: true }),
        ]).start();
      } else if (effectiveTab === 'search') {
        sc.setValue(0.9);
        Animated.sequence([
          Animated.timing(sc, { toValue: 1.18, duration: 110, useNativeDriver: true }),
          Animated.spring(sc, { toValue: 1, damping: 14, stiffness: 260, mass: 0.6, useNativeDriver: true }),
        ]).start();
      } else {
        sc.setValue(0.86);
        Animated.spring(sc, { toValue: 1, damping: 12, stiffness: 280, mass: 0.58, useNativeDriver: true }).start();
      }
    }, [effectiveTab, iconScales, settingsRot]);

    const getVisualIndex = (id: TabId, rtl: boolean): number => {
      const idx = TABS.indexOf(id);
      const safe = idx >= 0 ? idx : 0;
      return rtl ? TABS.length - 1 - safe : safe;
    };

    const getTabFromVisualIndex = (vIdx: number, rtl: boolean): TabId => {
      const clamped = Math.max(0, Math.min(TABS.length - 1, vIdx));
      return rtl ? TABS[TABS.length - 1 - clamped] : TABS[clamped];
    };

    const getInnerMetrics = (w: number) => {
      const innerW = Math.max(0, w - ROW_PAD_H * 2);
      const itemW = innerW / TABS.length;
      return { innerW, itemW };
    };

    const measureRowPageX = () => {
      try {
        rowRef.current?.measureInWindow((x) => {
          if (Number.isFinite(x)) rowPageXRef.current = x;
        });
      } catch {}
    };

    const animateDropletTo = (targetTab: TabId, stretch = true) => {
      const w = rowWRef.current;
      if (w <= 0) return;
      const { itemW } = getInnerMetrics(w);
      const targetX = getVisualIndex(targetTab, isRTLRef.current) * itemW;

      if (stretch) {
        Animated.sequence([
          Animated.parallel([
            Animated.timing(dropletScaleX, {
              toValue: 1.14,
              duration: 85,
              useNativeDriver: true,
            }),
            Animated.timing(dropletScaleY, {
              toValue: 1.09,
              duration: 85,
              useNativeDriver: true,
            }),
            Animated.timing(dropletLift, {
              toValue: 0.65,
              duration: 85,
              useNativeDriver: true,
            }),
          ]),
          Animated.parallel([
            Animated.spring(dropletScaleX, {
              toValue: 1,
              damping: 18,
              stiffness: 260,
              mass: 0.68,
              useNativeDriver: true,
            }),
            Animated.spring(dropletScaleY, {
              toValue: 1,
              damping: 18,
              stiffness: 260,
              mass: 0.68,
              useNativeDriver: true,
            }),
            Animated.timing(dropletLift, {
              toValue: 0,
              duration: 160,
              useNativeDriver: true,
            }),
          ]),
        ]).start();
      } else {
        Animated.parallel([
          Animated.spring(dropletScaleX, {
            toValue: 1,
            damping: 18,
            stiffness: 260,
            mass: 0.7,
            useNativeDriver: true,
          }),
          Animated.spring(dropletScaleY, {
            toValue: 1,
            damping: 18,
            stiffness: 260,
            mass: 0.7,
            useNativeDriver: true,
          }),
          Animated.timing(dropletLift, {
            toValue: 0,
            duration: 150,
            useNativeDriver: true,
          }),
        ]).start();
      }

      Animated.spring(dropletX, {
        toValue: targetX,
        damping: 20,
        stiffness: 280,
        mass: 0.7,
        useNativeDriver: true,
      }).start();
    };

    const lastDropletTabRef = useRef<TabId>(activeTab);
    useEffect(() => {
      if (rowW <= 0 || draggingRef.current) return;
      if (lastDropletTabRef.current === effectiveTab) return;
      lastDropletTabRef.current = effectiveTab;
      animateDropletTo(effectiveTab, true);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [effectiveTab, isRTL, rowW]);

    const panResponder = useRef(
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, g) =>
          Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
        onMoveShouldSetPanResponderCapture: (_evt, g) =>
          Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (evt, g) => {
          const w = rowWRef.current;
          if (w <= 0) return;
          measureRowPageX();
          draggingRef.current = true;
          const { innerW, itemW } = getInnerMetrics(w);
          const baseCenter =
            getVisualIndex(activeTabRef.current, isRTLRef.current) * itemW + itemW / 2;
          const pageX = evt.nativeEvent.pageX;
          const touchInnerX =
            rowPageXRef.current !== null && Number.isFinite(pageX)
              ? Math.max(0, Math.min(innerW, pageX - rowPageXRef.current - ROW_PAD_H))
              : Math.max(0, Math.min(innerW, baseCenter + g.dx));
          grantLocalXRef.current = touchInnerX - g.dx;

          const x = Math.max(0, Math.min(innerW - itemW, touchInnerX - itemW / 2));
          dropletX.setValue(x);

          Animated.parallel([
            Animated.spring(dropletScaleX, {
              toValue: 1.12,
              damping: 18,
              stiffness: 300,
              useNativeDriver: true,
            }),
            Animated.spring(dropletScaleY, {
              toValue: 1.08,
              damping: 18,
              stiffness: 300,
              useNativeDriver: true,
            }),
            Animated.timing(dropletLift, {
              toValue: 1,
              duration: 100,
              useNativeDriver: true,
            }),
          ]).start();

          const vIdx = Math.max(0, Math.min(TABS.length - 1, Math.floor(touchInnerX / itemW)));
          const hovered = getTabFromVisualIndex(vIdx, isRTLRef.current);
          lastDragTabRef.current = hovered;
          setDragTab(hovered);
        },
        onPanResponderMove: (_evt, g) => {
          const w = rowWRef.current;
          if (w <= 0) return;
          const { innerW, itemW } = getInnerMetrics(w);
          const safeInnerX =
            rowPageXRef.current !== null && Number.isFinite(g.moveX) && g.moveX > 0
              ? Math.max(0, Math.min(innerW, g.moveX - rowPageXRef.current - ROW_PAD_H))
              : Math.max(0, Math.min(innerW, grantLocalXRef.current + g.dx));

          const targetX = Math.max(0, Math.min(innerW - itemW, safeInnerX - itemW / 2));
          dropletX.setValue(targetX);

          // Water-droplet stretch physics driven by horizontal drag velocity
          const speed = Math.min(1, Math.abs(g.vx) / 2.2);
          dropletScaleX.setValue(1.12 + speed * 0.08);
          dropletScaleY.setValue(1.08 - speed * 0.03);

          const vIdx = Math.max(0, Math.min(TABS.length - 1, Math.floor(safeInnerX / itemW)));
          const hovered = getTabFromVisualIndex(vIdx, isRTLRef.current);
          if (hovered !== lastDragTabRef.current) {
            lastDragTabRef.current = hovered;
            setDragTab(hovered);
            try { NativeHaptics?.selection?.(); } catch { triggerTapHaptic('soft'); }
          }
        },
        onPanResponderRelease: () => {
          draggingRef.current = false;
          const target = lastDragTabRef.current || activeTabRef.current;
          lastDragTabRef.current = null;
          setDragTab(null);
          animateDropletTo(target, false);
          if (target !== activeTabRef.current) {
            onSelectRef.current(target);
          }
        },
        onPanResponderTerminate: () => {
          draggingRef.current = false;
          lastDragTabRef.current = null;
          setDragTab(null);
          animateDropletTo(activeTabRef.current, false);
        },
      }),
    ).current;

    const highlightedTab = dragTab || optimisticTab || activeTab;
    const { itemW } = getInnerMetrics(rowW);

    return (
      <View
        ref={rowRef}
        {...panResponder.panHandlers}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          measureRowPageX();
          if (w > 0 && Math.abs(w - rowWRef.current) > 1) {
            rowWRef.current = w;
            setRowW(w);
            const { itemW: nextItemW } = getInnerMetrics(w);
            const initX = getVisualIndex(activeTabRef.current, isRTLRef.current) * nextItemW;
            dropletX.setValue(initX);
          }
        }}
        style={[
          styles.row,
          { flexDirection: isRTL ? 'row-reverse' : 'row' },
        ]}>
        {/* Liquid Glass Water Droplet Lens */}
        {itemW > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.droplet,
              {
                width: itemW,
                transform: [
                  { translateX: dropletX },
                  { scaleX: dropletScaleX },
                  { scaleY: dropletScaleY },
                ],
              },
            ]}>
            <View
              style={[
                styles.dropletInner,
                {
                  backgroundColor: isDark
                    ? 'rgba(255,255,255,0.16)'
                    : 'rgba(255,255,255,0.72)',
                  borderColor: isDark
                    ? 'rgba(255,255,255,0.28)'
                    : 'rgba(15,23,42,0.08)',
                  borderTopColor: isDark
                    ? 'rgba(255,255,255,0.42)'
                    : 'rgba(255,255,255,0.96)',
                  shadowOpacity: isDark ? 0.34 : 0.12,
                },
              ]}>
              {LinearGradient ? (
                <LinearGradient
                  colors={
                    isDark
                      ? ['rgba(255,255,255,0.22)', 'rgba(255,255,255,0.03)', 'rgba(255,255,255,0.07)']
                      : ['rgba(255,255,255,0.88)', 'rgba(255,255,255,0.34)', 'rgba(226,232,240,0.28)']
                  }
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={StyleSheet.absoluteFillObject}
                />
              ) : null}
              {/* Brighter specular lens sheen when lifted/dragging */}
              <Animated.View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFillObject,
                  {
                    opacity: dropletLift,
                    borderRadius: 26,
                    borderCurve: 'continuous',
                    borderWidth: 1,
                    borderColor: isDark ? 'rgba(255,255,255,0.52)' : 'rgba(255,255,255,0.98)',
                    backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.26)',
                  },
                ]}
              />
            </View>
          </Animated.View>
        )}

        {TABS.map((id) => {
          const active = highlightedTab === id;
          const iconColor = active
            ? colors.tabIconActive
            : (isDark ? 'rgba(255,255,255,0.84)' : 'rgba(15,15,20,0.82)');
          const label = labels[id];
          const cutBg = isDark ? '#24252B' : '#F4F6F9';
          return (
            <TouchableOpacity
              key={id}
              onPressIn={() => triggerTapHaptic()}
              onPress={() => {
                if (id !== activeTabRef.current) {
                  setOptimisticTab(id);
                  if (optimisticTimerRef.current) clearTimeout(optimisticTimerRef.current);
                  optimisticTimerRef.current = setTimeout(() => setOptimisticTab(null), 500);
                }
                onSelectRef.current(id);
              }}
              activeOpacity={0.78}
              accessibilityLabel={label}
              style={styles.tabItem}>
              <Animated.View
                style={{
                  transform: [
                    { scale: iconScales[id] },
                    ...(id === 'settings'
                      ? [
                          {
                            rotate: settingsRot.interpolate({
                              inputRange: [0, 1],
                              outputRange: ['0deg', '45deg'],
                            }),
                          },
                        ]
                      : []),
                  ],
                }}>
                {id === 'home' && <TabHomeIcon size={22} color={iconColor} active={active} bgColor={cutBg} />}
                {id === 'browse' && <TabVideosIcon size={21} color={iconColor} active={active} bgColor={cutBg} />}
                {id === 'library' && <TabLibraryIcon size={22} color={iconColor} active={active} bgColor={cutBg} />}
                {id === 'search' && <TabSearchIcon size={22} color={iconColor} active={active} />}
                {id === 'settings' && <TabSettingsIcon size={21} color={iconColor} active={active} bgColor={cutBg} />}
              </Animated.View>
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 9.5,
                  fontWeight: active ? '700' : '600',
                  color: iconColor,
                  letterSpacing: -0.1,
                }}>
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  row: {
    position: 'relative',
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    height: '100%',
    paddingHorizontal: ROW_PAD_H,
  },
  droplet: {
    position: 'absolute',
    left: ROW_PAD_H,
    top: 4,
    bottom: 4,
    paddingHorizontal: 2,
    justifyContent: 'center',
  },
  dropletInner: {
    flex: 1,
    borderRadius: 26,
    borderCurve: 'continuous',
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderTopWidth: 0.75,
    shadowColor: '#000000',
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
  },
  tabItem: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'column',
    gap: 2,
    zIndex: 2,
  },
});
