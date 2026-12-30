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
import { triggerTapHaptic } from '../utils/tapHaptics';

export type TabId = 'home' | 'browse' | 'library' | 'search' | 'settings';
const TABS: TabId[] = ['home', 'browse', 'library', 'search', 'settings'];

interface Props {
  activeTab: TabId;
  isDark: boolean;
  isRTL: boolean;
  labels: Record<TabId, string>;
  onSelectTab: (id: TabId) => void;
}

export const LiquidTabBar: React.FC<Props> = React.memo(
  ({ activeTab, isDark, isRTL, labels, onSelectTab }) => {
    const [rowW, setRowW] = useState(0);
    const [dragTab, setDragTab] = useState<TabId | null>(null);
    const rowWRef = useRef(0);
    const isRTLRef = useRef(isRTL);
    const activeTabRef = useRef<TabId>(activeTab);
    const lastDragTabRef = useRef<TabId | null>(null);
    const onSelectRef = useRef(onSelectTab);
    const draggingRef = useRef(false);

    isRTLRef.current = isRTL;
    activeTabRef.current = activeTab;
    onSelectRef.current = onSelectTab;

    const dropletX = useRef(new Animated.Value(0)).current;
    const dropletScaleX = useRef(new Animated.Value(1)).current;
    const dropletScaleY = useRef(new Animated.Value(1)).current;

    const getVisualIndex = (id: TabId, rtl: boolean): number => {
      const idx = TABS.indexOf(id);
      const safe = idx >= 0 ? idx : 0;
      return rtl ? TABS.length - 1 - safe : safe;
    };

    const getTabFromVisualIndex = (vIdx: number, rtl: boolean): TabId => {
      const clamped = Math.max(0, Math.min(TABS.length - 1, vIdx));
      return rtl ? TABS[TABS.length - 1 - clamped] : TABS[clamped];
    };

    const animateDropletTo = (targetTab: TabId, stretch = true) => {
      const w = rowWRef.current;
      if (w <= 0) return;
      const itemW = w / TABS.length;
      const targetX = getVisualIndex(targetTab, isRTLRef.current) * itemW;

      if (stretch) {
        Animated.sequence([
          Animated.parallel([
            Animated.timing(dropletScaleX, {
              toValue: 1.18,
              duration: 95,
              useNativeDriver: true,
            }),
            Animated.timing(dropletScaleY, {
              toValue: 1.07,
              duration: 95,
              useNativeDriver: true,
            }),
          ]),
          Animated.parallel([
            Animated.spring(dropletScaleX, {
              toValue: 1,
              damping: 12,
              stiffness: 220,
              mass: 0.65,
              useNativeDriver: true,
            }),
            Animated.spring(dropletScaleY, {
              toValue: 1,
              damping: 12,
              stiffness: 220,
              mass: 0.65,
              useNativeDriver: true,
            }),
          ]),
        ]).start();
      } else {
        Animated.parallel([
          Animated.spring(dropletScaleX, {
            toValue: 1,
            damping: 14,
            stiffness: 220,
            mass: 0.7,
            useNativeDriver: true,
          }),
          Animated.spring(dropletScaleY, {
            toValue: 1,
            damping: 14,
            stiffness: 220,
            mass: 0.7,
            useNativeDriver: true,
          }),
        ]).start();
      }

      Animated.spring(dropletX, {
        toValue: targetX,
        damping: 15,
        stiffness: 195,
        mass: 0.72,
        useNativeDriver: true,
      }).start();
    };

    useEffect(() => {
      if (rowW <= 0 || draggingRef.current) return;
      animateDropletTo(activeTab, true);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeTab, isRTL, rowW]);

    const panResponder = useRef(
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, g) =>
          Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy),
        onMoveShouldSetPanResponderCapture: (_evt, g) =>
          Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (evt) => {
          const w = rowWRef.current;
          if (w <= 0) return;
          draggingRef.current = true;
          const itemW = w / TABS.length;
          const touchX = Math.max(0, Math.min(w, evt.nativeEvent.locationX));
          const x = Math.max(0, Math.min(w - itemW, touchX - itemW / 2));
          dropletX.setValue(x);
          Animated.parallel([
            Animated.spring(dropletScaleX, {
              toValue: 1.2,
              damping: 14,
              stiffness: 280,
              useNativeDriver: true,
            }),
            Animated.spring(dropletScaleY, {
              toValue: 1.1,
              damping: 14,
              stiffness: 280,
              useNativeDriver: true,
            }),
          ]).start();
          const vIdx = Math.floor(touchX / itemW);
          const hovered = getTabFromVisualIndex(vIdx, isRTLRef.current);
          lastDragTabRef.current = hovered;
          setDragTab(hovered);
        },
        onPanResponderMove: (evt, g) => {
          const w = rowWRef.current;
          if (w <= 0) return;
          const itemW = w / TABS.length;
          // Use pageX delta anchored cleanly relative to initial grant
          const locX = evt.nativeEvent.locationX;
          const safeX = Number.isFinite(locX)
            ? Math.max(0, Math.min(w, locX))
            : getVisualIndex(activeTabRef.current, isRTLRef.current) * itemW + itemW / 2 + g.dx;
          const targetX = Math.max(0, Math.min(w - itemW, safeX - itemW / 2));
          dropletX.setValue(targetX);
          const vIdx = Math.max(0, Math.min(TABS.length - 1, Math.floor(safeX / itemW)));
          const hovered = getTabFromVisualIndex(vIdx, isRTLRef.current);
          if (hovered !== lastDragTabRef.current) {
            lastDragTabRef.current = hovered;
            setDragTab(hovered);
            triggerTapHaptic('light');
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
    const itemW = rowW > 0 ? rowW / TABS.length : 0;

    return (
      <View
        {...panResponder.panHandlers}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w > 0 && Math.abs(w - rowWRef.current) > 1) {
            rowWRef.current = w;
            setRowW(w);
            const initX = getVisualIndex(activeTabRef.current, isRTLRef.current) * (w / TABS.length);
            dropletX.setValue(initX);
          }
        }}
        style={[
          styles.row,
          { flexDirection: isRTL ? 'row-reverse' : 'row' },
        ]}>
        {/* Liquid Glass Water Droplet Indicator */}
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
                    ? 'rgba(255,255,255,0.20)'
                    : 'rgba(6,95,44,0.14)',
                  borderColor: isDark
                    ? 'rgba(255,255,255,0.34)'
                    : 'rgba(255,255,255,0.92)',
                  shadowOpacity: isDark ? 0.35 : 0.14,
                },
              ]}>
              {LinearGradient ? (
                <LinearGradient
                  colors={
                    isDark
                      ? ['rgba(255,255,255,0.26)', 'rgba(255,255,255,0.04)', 'rgba(255,255,255,0.08)']
                      : ['rgba(255,255,255,0.72)', 'rgba(255,255,255,0.18)', 'rgba(6,95,44,0.06)']
                  }
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={StyleSheet.absoluteFillObject}
                />
              ) : null}
            </View>
          </Animated.View>
        )}

        {TABS.map((id) => {
          const active = highlightedTab === id;
          const iconColor = active
            ? (isDark ? '#FFFFFF' : '#054E24')
            : (isDark ? 'rgba(255,255,255,0.88)' : '#0A0A0D');
          const label = labels[id];
          return (
            <TouchableOpacity
              key={id}
              onPressIn={() => triggerTapHaptic()}
              onPress={() => onSelectTab(id)}
              activeOpacity={0.78}
              accessibilityLabel={label}
              style={styles.tabItem}>
              {id === 'home' && <TabHomeIcon size={22} color={iconColor} active={active} bgColor={isDark ? '#1E2028' : '#EBF2EE'} />}
              {id === 'browse' && <TabVideosIcon size={21} color={iconColor} active={active} bgColor={isDark ? '#1E2028' : '#EBF2EE'} />}
              {id === 'library' && <TabLibraryIcon size={22} color={iconColor} active={active} bgColor={isDark ? '#1E2028' : '#EBF2EE'} />}
              {id === 'search' && <TabSearchIcon size={22} color={iconColor} active={active} />}
              {id === 'settings' && <TabSettingsIcon size={21} color={iconColor} active={active} bgColor={isDark ? '#1E2028' : '#EBF2EE'} />}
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
    paddingHorizontal: 5,
  },
  droplet: {
    position: 'absolute',
    left: 5,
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
    borderWidth: 1,
    shadowColor: '#000000',
    shadowRadius: 8,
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
