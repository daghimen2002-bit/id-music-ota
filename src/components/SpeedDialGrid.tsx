import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  LayoutAnimation,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { cleanTrackTitle, getTrackVideoThumbUri, type Track } from '../types';
import { Artwork } from './Artwork';
import { SpringPressable } from './LiquidGlass';
import { DownloadedCheckBadge, MoreDotsIcon, PinVectorIcon } from './PlayerIcons';
import { useAppTheme } from '../theme/ThemeContext';

interface Props {
  tracks: Track[];
  pinnedIds: Set<string>;
  downloadedIds?: Set<string>;
  currentTrackId?: string;
  isTrackDownloaded?: (track: Track) => boolean;
  accent: string;
  isRTL: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onTogglePin: (track: Track) => void;
  onOpenMenu?: (track: Track) => void;
}

const ITEMS_PER_PAGE = 9;
const MAX_PAGES = 3;
const DOT_STEP = 14;
const PILL_W = 16;

export const SpeedDialGrid: React.FC<Props> = React.memo(({
  tracks,
  pinnedIds,
  downloadedIds,
  currentTrackId,
  isTrackDownloaded,
  accent,
  isRTL,
  onPlayTrack,
  onTogglePin,
  onOpenMenu,
}) => {
  const { width: winW, height: winH } = useWindowDimensions();
  const { colors, isDark } = useAppTheme();
  const scrollX = useRef(new Animated.Value(0)).current;
  const prevLenRef = useRef(tracks.length);

  useEffect(() => {
    if (prevLenRef.current !== tracks.length) {
      prevLenRef.current = tracks.length;
      try {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      } catch {}
    }
  }, [tracks.length]);

  const isTablet = winW >= 768;
  const isLandscape = winW > winH;
  const cols = isTablet ? (isLandscape ? (winW >= 1100 ? 6 : 5) : 4) : 3;
  const rows = isTablet ? 2 : 3;
  const itemsPerPage = cols * rows;

  const pages = useMemo(() => {
    const capped = tracks.slice(0, itemsPerPage * MAX_PAGES);
    const chunks: Track[][] = [];
    for (let i = 0; i < capped.length; i += itemsPerPage) {
      chunks.push(capped.slice(i, i + itemsPerPage));
    }
    return chunks;
  }, [tracks, itemsPerPage]);

  const safeWinW = Math.max(1, winW);
  const { pillTranslateX, pillScaleX } = useMemo(() => {
    if (pages.length <= 1) {
      return { pillTranslateX: 0, pillScaleX: 1 };
    }
    const txInput: number[] = [];
    const txOutput: number[] = [];
    const sxInput: number[] = [];
    const sxOutput: number[] = [];
    for (let i = 0; i < pages.length; i++) {
      txInput.push(i * safeWinW);
      txOutput.push(i * DOT_STEP);
      sxInput.push(i * safeWinW);
      sxOutput.push(1);
      if (i < pages.length - 1) {
        sxInput.push((i + 0.5) * safeWinW);
        sxOutput.push(1.32);
      }
    }
    return {
      pillTranslateX: scrollX.interpolate({
        inputRange: txInput,
        outputRange: txOutput,
        extrapolate: 'clamp',
      }),
      pillScaleX: scrollX.interpolate({
        inputRange: sxInput,
        outputRange: sxOutput,
        extrapolate: 'clamp',
      }),
    };
  }, [pages.length, safeWinW, scrollX]);

  if (pages.length === 0) return null;

  const hPad = isTablet ? 24 : 16;
  const gap = isTablet ? 12 : 8;
  const tileSize = Math.floor((winW - hPad * 2 - gap * (cols - 1)) / cols);

  return (
    <View style={styles.wrap}>
      {/* Header Row */}
      <View style={[styles.headerRow, { paddingHorizontal: hPad, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
        <View style={{ alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
          <Text style={[styles.title, { color: colors.text }]}>
            {isRTL ? 'الاختيار السريع' : 'Speed Dial'}
          </Text>
        </View>
      </View>

      {/* Horizontal Paging 3x3 Square Grid */}
      <Animated.FlatList
        data={pages}
        keyExtractor={(_, idx) => `sd-page-${idx}`}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { x: scrollX } } }],
          { useNativeDriver: true },
        )}
        renderItem={({ item: pageTracks, index: pageIdx }) => {
          const pageScale = scrollX.interpolate({
            inputRange: [(pageIdx - 1) * safeWinW, pageIdx * safeWinW, (pageIdx + 1) * safeWinW],
            outputRange: [0.96, 1, 0.96],
            extrapolate: 'clamp',
          });
          const pageShiftX = scrollX.interpolate({
            inputRange: [(pageIdx - 1) * safeWinW, pageIdx * safeWinW, (pageIdx + 1) * safeWinW],
            outputRange: [12, 0, -12],
            extrapolate: 'clamp',
          });
          return (
          <Animated.View
            style={[
              styles.page,
              {
                width: winW,
                paddingHorizontal: hPad,
                transform: [{ scale: pageScale }, { translateX: pageShiftX }],
              },
            ]}>
            <View style={[styles.grid, { gap }]}>
              {pageTracks.map((t) => {
                const isPinned = pinnedIds.has(t.id);
                const isActivePlaying = Boolean(currentTrackId && t.id === currentTrackId);
                const isDownloaded = isTrackDownloaded
                  ? isTrackDownloaded(t)
                  : Boolean(
                      t.localPath ||
                        t.localFileName ||
                        downloadedIds?.has(t.id) ||
                        (t.youtubeVideoId && (downloadedIds?.has(t.youtubeVideoId) || downloadedIds?.has(`yt-${t.youtubeVideoId}`))),
                    );
                return (
                  <SpringPressable
                    key={t.id}
                    pressScale={0.96}
                    onPress={() => onPlayTrack(t, tracks)}
                    style={[
                      styles.tile,
                      { width: tileSize, height: tileSize, backgroundColor: colors.card },
                      isActivePlaying && {
                        borderWidth: 2,
                        borderColor: accent,
                        shadowColor: accent,
                        shadowOpacity: 0.42,
                        shadowRadius: 10,
                        shadowOffset: { width: 0, height: 2 },
                      },
                    ]}>
                    <Artwork
                      uri={t.artworkURL}
                      videoUri={getTrackVideoThumbUri(t)}
                      size={tileSize}
                      radius={12}
                      accent={accent}
                      iconSize={28}
                    />
                    {/* Top-left three-dots menu button */}
                    <TouchableOpacity
                      onPress={(e) => {
                        e?.stopPropagation?.();
                        if (onOpenMenu) onOpenMenu(t);
                        else onTogglePin(t);
                      }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityLabel={isRTL ? 'خيارات الأغنية' : 'Track options'}
                      style={{
                        position: 'absolute',
                        top: 6,
                        left: 6,
                        width: 24,
                        height: 20,
                        borderRadius: 10,
                        backgroundColor: 'rgba(0,0,0,0.52)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}>
                      <MoreDotsIcon size={14} color="#FFFFFF" />
                    </TouchableOpacity>
                    {/* Top-right Pin badge alone when pinned */}
                    {isPinned && (
                      <View style={styles.pinBadge} pointerEvents="none">
                        <PinVectorIcon size={11} color="#FFFFFF" filled />
                      </View>
                    )}
                    {/* Bottom row: 1-line title + bare green checkmark strictly on visual right */}
                    <View style={styles.bottomRow} pointerEvents="none">
                      <Text
                        numberOfLines={1}
                        style={[styles.tileTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
                        {cleanTrackTitle(t.title)}
                      </Text>
                      {isDownloaded && (
                        <View style={{ flexShrink: 0 }}>
                          <DownloadedCheckBadge size={13} />
                        </View>
                      )}
                    </View>
                  </SpringPressable>
                );
              })}
            </View>
          </Animated.View>
          );
        }}
      />

      {/* Live Scroll-Synced Pagination Dots */}
      {pages.length > 1 && (
        <View style={styles.dotsWrap}>
          <View style={[styles.dotsRow, { width: pages.length * DOT_STEP }]}>
            {pages.map((_, idx) => (
              <View key={`dot-${idx}`} style={styles.dotSlot}>
                <View
                  style={[
                    styles.dot,
                    {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.20)',
                      width: 6,
                    },
                  ]}
                />
              </View>
            ))}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.activePill,
                {
                  backgroundColor: accent,
                  width: PILL_W,
                  left: (DOT_STEP - PILL_W) / 2,
                  transform: [
                    { translateX: pillTranslateX as any },
                    { scaleX: pillScaleX as any },
                  ],
                },
              ]}
            />
          </View>
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    marginTop: 6,
    marginBottom: 18,
  },
  headerRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  kicker: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.4,
    marginTop: 1,
  },
  refreshBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshTxt: {
    fontSize: 18,
    fontWeight: '800',
  },
  page: {
    alignItems: 'flex-start',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: '100%',
  },
  tile: {
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#161822',
    position: 'relative',
  },
  pinBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinIcon: {
    fontSize: 11,
    color: '#FFFFFF',
  },
  bottomRow: {
    position: 'absolute',
    left: 7,
    right: 6,
    bottom: 6,
    flexDirection: 'row',
    direction: 'ltr',
    alignItems: 'center',
    gap: 4,
  },
  tileTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  dotsWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  dotsRow: {
    flexDirection: 'row',
    direction: 'ltr',
    alignItems: 'center',
    position: 'relative',
    height: 8,
  },
  dotSlot: {
    width: DOT_STEP,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
  activePill: {
    position: 'absolute',
    top: 1,
    height: 6,
    borderRadius: 3,
  },
});
