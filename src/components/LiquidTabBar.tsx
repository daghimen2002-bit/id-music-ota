import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import {
  TabHomeIcon,
  TabLibraryIcon,
  TabSearchIcon,
  TabVideosIcon,
} from './PlayerIcons';
import { useAppTheme } from '../theme/ThemeContext';
import { IDLiquidTabBarNativeView } from '../services/nativeV3';
import { triggerTapHaptic } from '../utils/tapHaptics';
import { IOS_PILL_SPRING, IOS_PRESS_SPRING, iosSpring } from '../utils/iosPhysics';

export const isIOS26Plus =
  Platform.OS === 'ios' && Number(String(Platform.Version).split('.')[0]) >= 26;

export type TabId = 'home' | 'browse' | 'library' | 'search' | 'settings';
type BarTabId = 'home' | 'browse' | 'library' | 'search';
const TABS: BarTabId[] = ['home', 'browse', 'library', 'search'];
const ROW_PAD_H = 6;

const TAB_SF_SYMBOLS: Record<BarTabId, string> = {
  home: 'house.fill',
  browse: 'play.rectangle.fill',
  library: 'music.note.list',
  search: 'magnifyingglass',
};

interface Props {
  activeTab: TabId;
  isDark: boolean;
  isRTL: boolean;
  labels: Record<TabId, string>;
  onSelectTab: (id: TabId) => void;
}

const NativeIOS26TabBar: React.FC<Props> = React.memo(
  ({ activeTab, isRTL, labels, onSelectTab }) => {
    const insets = useSafeAreaInsets();
    const onSelectRef = useRef(onSelectTab);
    onSelectRef.current = onSelectTab;

    const nativeItems = useMemo(
      () =>
        TABS.map((key) => ({
          key,
          title: labels[key] || key,
          sfSymbol: TAB_SF_SYMBOLS[key],
          selectedSfSymbol: TAB_SF_SYMBOLS[key],
        })),
      [labels.home, labels.browse, labels.library, labels.search],
    );

    const selectedIndex = useMemo(() => {
      const idx = TABS.indexOf(activeTab as BarTabId);
      return idx >= 0 ? idx : 0;
    }, [activeTab]);

    if (!IDLiquidTabBarNativeView) return null;

    return (
      <View
        pointerEvents="box-none"
        style={{
          width: '100%',
          height: 84 + insets.bottom,
          backgroundColor: 'transparent',
          overflow: 'visible',
        }}>
        <IDLiquidTabBarNativeView
          items={nativeItems}
          selectedIndex={selectedIndex}
          isRTL={isRTL}
          onSelectTab={(e: any) => {
            const key = String(e?.nativeEvent?.key || '');
            const idx = Number(e?.nativeEvent?.index);
            const target =
              (TABS.includes(key as BarTabId) ? (key as BarTabId) : TABS[idx]) || 'home';
            onSelectRef.current(target);
          }}
          style={{
            flex: 1,
            width: '100%',
            backgroundColor: 'transparent',
          }}
        />
      </View>
    );
  },
);

export const LiquidTabBar: React.FC<Props> = React.memo((props) => {
  if (isIOS26Plus && IDLiquidTabBarNativeView) {
    return <NativeIOS26TabBar {...props} />;
  }
  return <LegacyLiquidTabBar {...props} />;
});

const LegacyLiquidTabBar: React.FC<Props> = React.memo(
  ({ activeTab, isDark, isRTL, labels, onSelectTab }) => {
    const { colors } = useAppTheme();
    const [rowW, setRowW] = useState(0);
    const [dragTab, setDragTab] = useState<BarTabId | null>(null);
    const rowRef = useRef<View | null>(null);
    const rowWRef = useRef(0);
    const rowPageXRef = useRef<number | null>(null);
    const grantLocalXRef = useRef(0);
    const isRTLRef = useRef(isRTL);
    const activeTabRef = useRef<TabId>(activeTab);
    const lastDragTabRef = useRef<BarTabId | null>(null);
    const onSelectRef = useRef(onSelectTab);
    const draggingRef = useRef(false);

    isRTLRef.current = isRTL;
    activeTabRef.current = activeTab;
    onSelectRef.current = onSelectTab;

    const dropletX = useRef(new Animated.Value(0)).current;
    const dropletScaleX = useRef(new Animated.Value(1)).current;
    const dropletScaleY = useRef(new Animated.Value(1)).current;
    const dropletLift = useRef(new Animated.Value(0)).current;

    const iconScales = useRef<Record<BarTabId, Animated.Value>>({
      home: new Animated.Value(1),
      browse: new Animated.Value(1),
      library: new Animated.Value(1),
      search: new Animated.Value(1),
    }).current;
    const prevTabAnimRef = useRef<TabId>(activeTab);
    const effectiveTab = activeTab;

    useEffect(() => {
      if (prevTabAnimRef.current === effectiveTab) return;
      prevTabAnimRef.current = effectiveTab;
      if (effectiveTab === 'settings') return;
      const sc = iconScales[effectiveTab];
      if (!sc) return;
      if (effectiveTab === 'search') {
        sc.setValue(0.92);
        Animated.sequence([
          Animated.timing(sc, { toValue: 1.12, duration: 95, useNativeDriver: true }),
          iosSpring(sc, 1, IOS_PRESS_SPRING),
        ]).start();
      } else {
        sc.setValue(0.92);
        iosSpring(sc, 1, IOS_PRESS_SPRING).start();
      }
    }, [effectiveTab, iconScales]);

    const isBarTab = (id: TabId): id is BarTabId => id !== 'settings';

    const getVisualIndex = (id: TabId, rtl: boolean): number => {
      const idx = isBarTab(id) ? TABS.indexOf(id) : 0;
      const safe = idx >= 0 ? idx : 0;
      return rtl ? TABS.length - 1 - safe : safe;
    };

    const getTabFromVisualIndex = (vIdx: number, rtl: boolean): BarTabId => {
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
              toValue: 1.12,
              duration: 75,
              useNativeDriver: true,
            }),
            Animated.timing(dropletScaleY, {
              toValue: 1.07,
              duration: 75,
              useNativeDriver: true,
            }),
            Animated.timing(dropletLift, {
              toValue: 0.65,
              duration: 75,
              useNativeDriver: true,
            }),
          ]),
          Animated.parallel([
            iosSpring(dropletScaleX, 1, IOS_PILL_SPRING),
            iosSpring(dropletScaleY, 1, IOS_PILL_SPRING),
            Animated.timing(dropletLift, {
              toValue: 0,
              duration: 150,
              useNativeDriver: true,
            }),
          ]),
        ]).start();
      } else {
        Animated.parallel([
          iosSpring(dropletScaleX, 1, IOS_PILL_SPRING),
          iosSpring(dropletScaleY, 1, IOS_PILL_SPRING),
          Animated.timing(dropletLift, {
            toValue: 0,
            duration: 140,
            useNativeDriver: true,
          }),
        ]).start();
      }

      iosSpring(dropletX, targetX, IOS_PILL_SPRING).start();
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
          Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.4,
        onMoveShouldSetPanResponderCapture: (_evt, g) =>
          Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.4,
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
            triggerTapHaptic('soft');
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

    const highlightedTab = dragTab || activeTab;
    const { itemW } = getInnerMetrics(rowW);

    return (
      <View
        ref={rowRef}
        {...panResponder.panHandlers}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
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
        {/* Liquid Glass Water Droplet Lens (Legacy < iOS 26) */}
        {itemW > 0 && (dragTab !== null || activeTab !== 'settings') && (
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
            : (isDark ? 'rgba(255,255,255,0.86)' : 'rgba(15,15,20,0.84)');
          const label = labels[id];
          const cutBg = isDark ? '#24252B' : '#F4F6F9';
          return (
            <Pressable
              key={id}
              hitSlop={4}
              onPressIn={() => {
                triggerTapHaptic();
                iosSpring(iconScales[id], 0.92, IOS_PRESS_SPRING).start();
              }}
              onPressOut={() => {
                iosSpring(iconScales[id], 1, IOS_PRESS_SPRING).start();
              }}
              onPress={() => {
                if (id !== activeTabRef.current) {
                  lastDropletTabRef.current = id;
                  animateDropletTo(id, true);
                }
                onSelectRef.current(id);
              }}
              accessibilityLabel={label}
              style={styles.tabItem}>
              <Animated.View
                style={{
                  transform: [{ scale: iconScales[id] }, { scale: active ? 1.14 : 1 }],
                }}>
                {id === 'home' && <TabHomeIcon size={25} color={iconColor} active={active} bgColor={cutBg} />}
                {id === 'browse' && <TabVideosIcon size={24} color={iconColor} active={active} bgColor={cutBg} />}
                {id === 'library' && <TabLibraryIcon size={25} color={iconColor} active={active} bgColor={cutBg} />}
                {id === 'search' && <TabSearchIcon size={25} color={iconColor} active={active} />}
              </Animated.View>
              <Text
                numberOfLines={1}
                style={{
                  fontSize: active ? 11.5 : 10.5,
                  fontWeight: active ? '700' : '600',
                  color: iconColor,
                  letterSpacing: -0.15,
                }}>
                {label}
              </Text>
            </Pressable>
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
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'column',
    gap: 3,
    zIndex: 2,
  },
});
