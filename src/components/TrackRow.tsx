import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Artwork } from './Artwork';
import { LiveEqOverlay } from './LiveEqOverlay';
import { DownloadedCheckBadge, HeartVectorIcon, MoreDotsIcon, NextIcon, TrashIcon } from './PlayerIcons';
import { cleanTrackTitle, fmtTime, type Track } from '../types';
import { useAppTheme } from '../theme/ThemeContext';
import { IDVideoCoverNativeView, NativeHaptics } from '../services/nativeV3';
import { triggerTapHaptic } from '../utils/tapHaptics';
import { IOS_PRESS_SPRING, IOS_SCREEN_SPRING, iosSpring } from '../utils/iosPhysics';

let activeSwipeClose: (() => void) | null = null;

interface Props {
  track: Track;
  isCurrent: boolean;
  isPlaying?: boolean;
  isFavorite: boolean;
  isDownloaded: boolean;
  dlProgress?: number;
  accent: string;
  isRTL: boolean;
  indexNumber?: number;
  staggerIndex?: number;
  selectMode?: boolean;
  selected?: boolean;
  cardStyle?: boolean;
  minimalMeta?: boolean;
  searchBadge?: 'Library' | 'YT';
  onPress: () => void;
  onOpenMenu?: () => void;
  onDownload?: () => void;
  onFavorite?: () => void;
  onPlayNext?: () => void;
  onAddToPlaylist?: () => void;
  onCopyLink?: () => void;
  copied?: boolean;
  onDelete?: () => void;
}

export const TrackRow: React.FC<Props> = React.memo(({
  track,
  isCurrent,
  isPlaying = false,
  isFavorite,
  isDownloaded,
  dlProgress,
  accent,
  isRTL,
  indexNumber,
  staggerIndex,
  selectMode = false,
  selected = false,
  cardStyle = false,
  minimalMeta = false,
  searchBadge,
  onPress,
  onOpenMenu,
  onDownload,
  onFavorite,
  onPlayNext,
  onAddToPlaylist,
  onCopyLink,
  copied,
  onDelete,
}) => {
  const { colors, isDark } = useAppTheme();
  const pressScale = useRef(new Animated.Value(1)).current;
  const shouldStagger = typeof staggerIndex === 'number' && staggerIndex >= 0 && staggerIndex < 10;
  const enterOpacity = useRef(new Animated.Value(shouldStagger ? 0 : 1)).current;
  const enterY = useRef(new Animated.Value(shouldStagger ? 10 : 0)).current;
  useEffect(() => {
    if (!shouldStagger) return;
    const delay = (staggerIndex || 0) * 25;
    Animated.parallel([
      Animated.timing(enterOpacity, {
        toValue: 1,
        duration: 210,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(enterY, {
        toValue: 0,
        duration: 220,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [shouldStagger, staggerIndex, enterOpacity, enterY]);
  const actionCount = (onPlayNext ? 1 : 0) + (onFavorite ? 1 : 0) + (onDelete ? 1 : 0);
  const swipeEnabled = !selectMode && actionCount > 0;
  const maxReveal = actionCount * 56;
  const translateX = useRef(new Animated.Value(0)).current;
  const [swipeOpen, setSwipeOpen] = useState(false);
  const swipeOpenRef = useRef(false);
  const swipeEnabledRef = useRef(swipeEnabled);
  const maxRevealRef = useRef(maxReveal);
  const isRTLRef = useRef(isRTL);
  swipeEnabledRef.current = swipeEnabled;
  maxRevealRef.current = maxReveal;
  isRTLRef.current = isRTL;

  const closeSelfRef = useRef<() => void>(() => {});
  const didSwipeRef = useRef(false);
  const swipeThresholdHitRef = useRef<'leading' | 'trailing' | null>(null);
  const onPlayNextRef = useRef(onPlayNext);
  const onFavoriteRef = useRef(onFavorite);
  onPlayNextRef.current = onPlayNext;
  onFavoriteRef.current = onFavorite;

  const snapRow = (open: boolean) => {
    if (open) {
      if (activeSwipeClose && activeSwipeClose !== closeSelfRef.current) {
        activeSwipeClose();
      }
      activeSwipeClose = closeSelfRef.current;
    } else if (activeSwipeClose === closeSelfRef.current) {
      activeSwipeClose = null;
    }
    swipeOpenRef.current = open;
    setSwipeOpen(open);
    const target = open ? (isRTLRef.current ? maxRevealRef.current : -maxRevealRef.current) : 0;
    iosSpring(translateX, target, IOS_SCREEN_SPRING).start();
  };

  closeSelfRef.current = () => {
    if (swipeOpenRef.current) {
      snapRow(false);
    }
  };

  useEffect(() => {
    return () => {
      if (activeSwipeClose === closeSelfRef.current) {
        activeSwipeClose = null;
      }
    };
  }, []);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_evt, g) =>
        swipeEnabledRef.current &&
        Math.abs(g.dx) > 6 &&
        Math.abs(g.dx) > Math.abs(g.dy) * 1.1,
      onMoveShouldSetPanResponderCapture: (_evt, g) =>
        swipeEnabledRef.current &&
        Math.abs(g.dx) > 6 &&
        Math.abs(g.dx) > Math.abs(g.dy) * 1.15,
      onPanResponderGrant: () => {
        didSwipeRef.current = true;
        swipeThresholdHitRef.current = null;
        iosSpring(pressScale, 1, IOS_PRESS_SPRING).start();
        if (activeSwipeClose && activeSwipeClose !== closeSelfRef.current) {
          activeSwipeClose();
        }
      },
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderMove: (_evt, g) => {
        const limit = maxRevealRef.current;
        const base = swipeOpenRef.current ? (isRTLRef.current ? limit : -limit) : 0;
        const raw = base + g.dx;
        const leadingLimit = onPlayNextRef.current ? 96 : 18;
        if (isRTLRef.current) {
          const clamped = Math.max(-leadingLimit, Math.min(limit + 18, raw));
          translateX.setValue(clamped);
          if (!swipeOpenRef.current && onPlayNextRef.current && clamped <= -68 && swipeThresholdHitRef.current !== 'leading') {
            swipeThresholdHitRef.current = 'leading';
            try { NativeHaptics?.impact?.('medium'); } catch {}
          } else if (!swipeOpenRef.current && clamped > -68 && swipeThresholdHitRef.current === 'leading') {
            swipeThresholdHitRef.current = null;
          }
        } else {
          const clamped = Math.min(leadingLimit, Math.max(-limit - 18, raw));
          translateX.setValue(clamped);
          if (!swipeOpenRef.current && onPlayNextRef.current && clamped >= 68 && swipeThresholdHitRef.current !== 'leading') {
            swipeThresholdHitRef.current = 'leading';
            try { NativeHaptics?.impact?.('medium'); } catch {}
          } else if (!swipeOpenRef.current && clamped < 68 && swipeThresholdHitRef.current === 'leading') {
            swipeThresholdHitRef.current = null;
          }
        }
      },
      onPanResponderRelease: (_evt, g) => {
        const leadingTriggered =
          !swipeOpenRef.current &&
          Boolean(onPlayNextRef.current) &&
          (isRTLRef.current ? g.dx <= -68 : g.dx >= 68);
        const opening = isRTLRef.current ? g.dx > 28 || g.vx > 0.28 : g.dx < -28 || g.vx < -0.28;
        const closing = isRTLRef.current ? g.dx < -20 || g.vx < -0.28 : g.dx > 20 || g.vx > 0.28;
        if (leadingTriggered) {
          snapRow(false);
          onPlayNextRef.current?.();
        } else if (closing) {
          snapRow(false);
        } else if (opening) {
          try { NativeHaptics?.selection?.(); } catch {}
          snapRow(true);
        } else {
          snapRow(swipeOpenRef.current);
        }
        swipeThresholdHitRef.current = null;
        setTimeout(() => {
          didSwipeRef.current = false;
        }, 80);
      },
      onPanResponderTerminate: () => {
        swipeThresholdHitRef.current = null;
        snapRow(swipeOpenRef.current);
        didSwipeRef.current = false;
      },
    }),
  ).current;

  const badgeColor =
    track.source === 'youtube'
      ? '#FF0033'
      : track.source === 'jamendo'
      ? '#30D158'
      : track.source === 'local'
      ? '#32D74B'
      : track.source === 'archive'
      ? '#FF9F0A'
      : track.source === 'deezer'
      ? '#A238FF'
      : track.source === 'audius'
      ? accent
      : '#8E8E93';

  const badgeLabel = isDownloaded
    ? ''
    : track.source === 'youtube'
    ? 'YT'
    : track.source === 'jamendo'
    ? 'JAMENDO'
    : track.source === 'audius'
    ? 'FULL'
    : track.source === 'archive'
    ? 'ARCHIVE'
    : track.source === 'local'
    ? 'LOCAL'
    : '30s';

  const rowContent = (
    <Animated.View style={{ transform: [{ scale: pressScale }] }}>
    <TouchableOpacity
      activeOpacity={0.84}
      onPressIn={() => {
        if (!swipeOpenRef.current) triggerTapHaptic();
        iosSpring(pressScale, 0.97, IOS_PRESS_SPRING).start();
      }}
      onPressOut={() => {
        iosSpring(pressScale, 1, IOS_PRESS_SPRING).start();
      }}
      onPress={() => {
        if (didSwipeRef.current) return;
        if (swipeOpenRef.current) {
          snapRow(false);
          return;
        }
        if (activeSwipeClose) {
          activeSwipeClose();
          return;
        }
        onPress();
      }}
      style={[
        styles.row,
        cardStyle && {
          paddingVertical: 11,
          paddingHorizontal: 12,
          gap: 13,
          backgroundColor: isDark ? '#1C1C20' : '#FFFFFF',
          borderRadius: 22,
          borderCurve: 'continuous',
        },
        !cardStyle && {
          backgroundColor: 'transparent',
        },
        {
          flexDirection: isRTL ? 'row-reverse' : 'row',
        },
      ]}>
      {selectMode && (
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 11,
            borderWidth: selected ? 0 : 1.8,
            borderColor: selected ? '#22C55E' : colors.textSecondary,
            backgroundColor: selected ? '#22C55E' : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}>
          {selected && (
            <View
              style={{
                width: 10,
                height: 5.5,
                borderLeftWidth: 2.2,
                borderBottomWidth: 2.2,
                borderColor: '#FFFFFF',
                transform: [{ rotate: '-45deg' }, { translateY: -1 }],
              }}
            />
          )}
        </View>
      )}
      {indexNumber !== undefined ? (
        <Text style={[styles.index, { color: isCurrent ? accent : colors.textMuted }]}>
          {isCurrent ? '♪' : indexNumber}
        </Text>
      ) : (
        <View style={{ position: 'relative' }}>
          {(() => {
            const artSize = cardStyle ? 62 : 50;
            const artRadius = cardStyle ? 15 : 8;
            const isVideoTrack =
              track.genre === 'Video' ||
              Boolean(track.sourceVideoPath) ||
              /\.(mp4|mov|m4v)(\?|$)/i.test(String(track.localPath || track.localFileName || ''));
            const hasLocalCustomArt = Boolean(track.artworkURL && /^file:\/\//i.test(track.artworkURL));
            const rawVidPath = String(track.sourceVideoPath || track.localPath || '');
            const vidUri = rawVidPath
              ? rawVidPath.startsWith('file://')
                ? rawVidPath
                : `file://${rawVidPath}`
              : '';
            if (isVideoTrack && !hasLocalCustomArt && vidUri && IDVideoCoverNativeView) {
              const VideoThumb: any = IDVideoCoverNativeView;
              return (
                <View
                  style={{
                    width: artSize,
                    height: artSize,
                    borderRadius: artRadius,
                    borderCurve: 'continuous',
                    overflow: 'hidden',
                    backgroundColor: '#111318',
                  }}>
                  <VideoThumb
                    source={{ uri: vidUri }}
                    paused={true}
                    muted={true}
                    loop={false}
                    resizeMode="cover"
                    style={StyleSheet.absoluteFillObject}
                  />
                </View>
              );
            }
            return (
              <Artwork
                uri={isVideoTrack && !hasLocalCustomArt ? undefined : track.artworkURL}
                size={artSize}
                radius={artRadius}
                accent={accent}
                iconSize={cardStyle ? 24 : 20}
              />
            );
          })()}
          {isCurrent && (
            <LiveEqOverlay
              isPlaying={isPlaying}
              radius={cardStyle ? 15 : 8}
              barHeight={cardStyle ? 18 : 15}
            />
          )}
          {isDownloaded && !cardStyle && !isCurrent && (
            <View style={{ position: 'absolute', bottom: 3, right: 3 }} pointerEvents="none">
              <DownloadedCheckBadge size={12} />
            </View>
          )}
        </View>
      )}

      <View style={[styles.meta, cardStyle && { gap: 3 }, { alignItems: isRTL ? 'flex-end' : 'flex-start' }]}>
        <Text
          numberOfLines={cardStyle ? 2 : 1}
          style={[
            styles.title,
            minimalMeta && { fontSize: 16, fontWeight: '600', letterSpacing: -0.3 },
            cardStyle && { fontSize: 16, fontWeight: '800', letterSpacing: -0.25, lineHeight: 20 },
            {
              color: isCurrent ? accent : colors.text,
              textAlign: isRTL ? 'right' : 'left',
            },
          ]}>
          {cleanTrackTitle(track.title)}
        </Text>
        <View style={[styles.subRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          {indexNumber !== undefined && isDownloaded && <DownloadedCheckBadge size={12} />}
          {minimalMeta && !cardStyle && (searchBadge === 'Library' || (isDownloaded && searchBadge !== 'YT')) ? (
            <Text
              numberOfLines={1}
              style={[
                styles.artist,
                { color: colors.textSecondary, fontSize: 13, fontWeight: '400', textAlign: isRTL ? 'right' : 'left' },
              ]}>
              {isRTL ? 'المكتبة' : 'Library'}
            </Text>
          ) : null}
          {!cardStyle && !minimalMeta && Boolean(badgeLabel) && (
            <View
              style={[
                styles.badge,
                {
                  backgroundColor:
                    badgeLabel === 'FULL' || badgeLabel === 'LOCAL'
                      ? (isDark ? 'rgba(255,255,255,0.08)' : 'rgba(60,60,67,0.07)')
                      : badgeColor + '1A',
                },
              ]}>
              <Text
                style={[
                  styles.badgeTxt,
                  {
                    color:
                      badgeLabel === 'FULL' || badgeLabel === 'LOCAL'
                        ? colors.textMuted
                        : badgeColor,
                  },
                ]}>
                {badgeLabel}
              </Text>
            </View>
          )}
          {minimalMeta && (searchBadge === 'YT' || (!searchBadge && track.source === 'youtube')) && Boolean(track.viewCountText) && (
            <Text
              numberOfLines={1}
              style={[
                styles.artist,
                { color: colors.textSecondary, fontSize: 13, fontWeight: '400', textAlign: isRTL ? 'right' : 'left' },
              ]}>
              {track.viewCountText}
            </Text>
          )}
          {!minimalMeta && (
            <Text
              numberOfLines={1}
              style={[
                styles.artist,
                cardStyle && { fontSize: 13.5, fontWeight: '500' },
                { color: colors.textSecondary, textAlign: isRTL ? 'right' : 'left' },
              ]}>
              {track.artist}
            </Text>
          )}
          {!minimalMeta && !cardStyle && track.duration > 0 && (
            <>
              <Text style={[styles.dur, { color: colors.textMuted }]}>·</Text>
              <Text style={[styles.dur, { color: colors.textMuted, writingDirection: 'ltr' }]}>
                {fmtTime(track.duration)}
              </Text>
            </>
          )}
        </View>
        {cardStyle && (
          <View
            style={{
              flexDirection: isRTL ? 'row-reverse' : 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              marginTop: 5,
            }}>
            <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '500', writingDirection: 'ltr' }}>
              {track.duration > 0 ? fmtTime(track.duration) : isDownloaded ? 'Offline' : ''}
            </Text>
            <View
              style={{
                paddingHorizontal: 9,
                paddingVertical: 3,
                borderRadius: 999,
                backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : '#0A0A0D',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
              }}>
              <Text style={{ color: '#FFFFFF', fontSize: 10.5, fontWeight: '700', letterSpacing: 0.1 }}>
                {isDownloaded ? '♫ offline' : track.source === 'youtube' ? '▶ music' : `♫ ${track.source || 'music'}`}
              </Text>
            </View>
          </View>
        )}
      </View>

      {!selectMode &&
        ((!minimalMeta && dlProgress !== undefined && dlProgress > 0 && dlProgress < 1) ||
          (!minimalMeta && !isDownloaded && (track.isDownloadable || track.downloadURL) && onDownload) ||
          (!minimalMeta && onCopyLink) ||
          onOpenMenu) && (
          <View style={[styles.actions, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            {!minimalMeta && dlProgress !== undefined && dlProgress > 0 && dlProgress < 1 ? (
              <Text style={[styles.pct, { color: accent }]}>{Math.round(dlProgress * 100)}%</Text>
            ) : !minimalMeta && !isDownloaded && (track.isDownloadable || track.downloadURL) && onDownload ? (
              <TouchableOpacity
                onPress={(e) => { e?.stopPropagation?.(); onDownload(); }}
                style={[styles.pillAction, { backgroundColor: colors.card, borderColor: colors.border }]}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}>
                <Text style={[styles.iconBtn, { color: colors.text }]}>↓</Text>
              </TouchableOpacity>
            ) : null}

            {!minimalMeta && onCopyLink && (
              <TouchableOpacity
                onPress={(e) => { e?.stopPropagation?.(); onCopyLink(); }}
                accessibilityLabel="Copy link"
                style={[
                  styles.pillAction,
                  { backgroundColor: colors.card, borderColor: colors.border },
                  copied ? { backgroundColor: '#30D15833' } : null,
                ]}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}>
                {copied ? (
                  <Text style={[styles.copyCheck, { color: '#30D158' }]}>✓</Text>
                ) : (
                  <View style={styles.copyIconWrap}>
                    <View style={[styles.copyBack, { borderColor: colors.textSecondary }]} />
                    <View style={[styles.copyFront, { borderColor: colors.text, backgroundColor: colors.bg }]} />
                  </View>
                )}
              </TouchableOpacity>
            )}

            {onOpenMenu && (
              <TouchableOpacity
                onPress={(e) => { e?.stopPropagation?.(); onOpenMenu(); }}
                accessibilityLabel={isRTL ? 'خيارات الأغنية' : 'Track options'}
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 10 }}
                style={{ width: 28, height: 32, alignItems: 'center', justifyContent: 'center' }}>
                <MoreDotsIcon size={17} color={colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>
        )}
    </TouchableOpacity>
    </Animated.View>
  );

  const cardOuterStyle = cardStyle
    ? {
        marginHorizontal: 16,
        marginBottom: 10,
        borderRadius: 22,
        borderCurve: 'continuous' as const,
        backgroundColor: isDark ? '#1C1C20' : '#FFFFFF',
        shadowColor: '#000000',
        shadowOpacity: isDark ? 0.32 : 0.06,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
        elevation: 2,
      }
    : null;

  if (!swipeEnabled) {
    return cardStyle ? <View style={cardOuterStyle}>{rowContent}</View> : rowContent;
  }

  const actionsOpacity = translateX.interpolate({
    inputRange: isRTL ? [0, 18, maxReveal] : [-maxReveal, -18, 0],
    outputRange: isRTL ? [0, 0.35, 1] : [1, 0.35, 0],
    extrapolate: 'clamp',
  });
  const leadingPlayNextOpacity = translateX.interpolate({
    inputRange: isRTL ? [-96, -24, 0] : [0, 24, 96],
    outputRange: isRTL ? [1, 0.45, 0] : [0, 0.45, 1],
    extrapolate: 'clamp',
  });

  return (
    <View style={[cardOuterStyle, { position: 'relative' }]}>
      <View
        style={{
          position: 'relative',
          overflow: 'hidden',
          ...(cardStyle
            ? {
                borderRadius: 22,
                borderCurve: 'continuous' as const,
                backgroundColor: isDark ? '#141519' : '#E8EBF2',
              }
            : null),
        }}>
      {onPlayNext && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: cardStyle ? 7 : 5,
            bottom: cardStyle ? 7 : 5,
            ...(isRTL ? { right: 10 } : { left: 10 }),
            width: 56,
            borderRadius: 12,
            borderCurve: 'continuous',
            backgroundColor: isDark ? 'rgba(10,132,255,0.9)' : '#0A84FF',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: leadingPlayNextOpacity,
          }}>
          <NextIcon size={18} color="#FFFFFF" />
        </Animated.View>
      )}
      <Animated.View
        pointerEvents={swipeOpen ? 'auto' : 'none'}
        style={{
          position: 'absolute',
          top: cardStyle ? 7 : 5,
          bottom: cardStyle ? 7 : 5,
          ...(isRTL ? { left: 10 } : { right: 10 }),
          flexDirection: isRTL ? 'row-reverse' : 'row',
          alignItems: 'center',
          gap: 6,
          opacity: actionsOpacity,
        }}>
        {onPlayNext && (
          <TouchableOpacity
            activeOpacity={0.8}
            accessibilityLabel={isRTL ? 'تشغيل التالي' : 'Play Next'}
            onPress={() => {
              try { NativeHaptics?.selection?.(); } catch {}
              snapRow(false);
              onPlayNext();
            }}
            style={{
              width: 48,
              height: '100%',
              borderRadius: 12,
              borderCurve: 'continuous',
              backgroundColor: isDark ? 'rgba(10,132,255,0.88)' : '#0A84FF',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <NextIcon size={17} color="#FFFFFF" />
          </TouchableOpacity>
        )}
        {onFavorite && (
          <TouchableOpacity
            activeOpacity={0.8}
            accessibilityLabel={isRTL ? 'المفضلة' : 'Favorite'}
            onPress={() => {
              try { NativeHaptics?.selection?.(); } catch {}
              snapRow(false);
              onFavorite();
            }}
            style={{
              width: 48,
              height: '100%',
              borderRadius: 12,
              borderCurve: 'continuous',
              backgroundColor: isFavorite ? '#FF2D55' : (isDark ? 'rgba(255,45,85,0.82)' : '#FF375F'),
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <HeartVectorIcon size={17} color="#FFFFFF" filled={isFavorite} />
          </TouchableOpacity>
        )}
        {onDelete && (
          <TouchableOpacity
            activeOpacity={0.8}
            accessibilityLabel={isRTL ? 'حذف' : 'Delete'}
            onPress={() => {
              try { NativeHaptics?.selection?.(); } catch {}
              snapRow(false);
              onDelete();
            }}
            style={{
              width: 48,
              height: '100%',
              borderRadius: 12,
              borderCurve: 'continuous',
              backgroundColor: '#EF4444',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <TrashIcon size={17} color="#FFFFFF" />
          </TouchableOpacity>
        )}
      </Animated.View>
      <Animated.View
        {...panResponder.panHandlers}
        style={{
          opacity: enterOpacity,
          transform: [{ translateX }, { translateY: enterY }],
        }}>
        {rowContent}
      </Animated.View>
      {!cardStyle && (
        <View
          pointerEvents="none"
          style={{
            height: StyleSheet.hairlineWidth,
            backgroundColor: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(60,60,67,0.12)',
            marginLeft: isRTL ? 16 : (indexNumber !== undefined ? 52 : 78),
            marginRight: isRTL ? (indexNumber !== undefined ? 52 : 78) : 16,
          }}
        />
      )}
      </View>
    </View>
  );
}, (prev, next) => (
  prev.track.id === next.track.id &&
  prev.track.title === next.track.title &&
  prev.track.artist === next.track.artist &&
  prev.track.artworkURL === next.track.artworkURL &&
  prev.track.duration === next.track.duration &&
  prev.isCurrent === next.isCurrent &&
  prev.isPlaying === next.isPlaying &&
  prev.isFavorite === next.isFavorite &&
  prev.isDownloaded === next.isDownloaded &&
  prev.dlProgress === next.dlProgress &&
  prev.accent === next.accent &&
  prev.isRTL === next.isRTL &&
  prev.indexNumber === next.indexNumber &&
  prev.selectMode === next.selectMode &&
  prev.selected === next.selected &&
  prev.cardStyle === next.cardStyle &&
  prev.copied === next.copied &&
  Boolean(prev.onDelete) === Boolean(next.onDelete) &&
  Boolean(prev.onPlayNext) === Boolean(next.onPlayNext) &&
  Boolean(prev.onFavorite) === Boolean(next.onFavorite) &&
  Boolean(prev.onDownload) === Boolean(next.onDownload) &&
  Boolean(prev.onCopyLink) === Boolean(next.onCopyLink) &&
  Boolean(prev.onOpenMenu) === Boolean(next.onOpenMenu)
));

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    gap: 12,
  },
  index: {
    width: 24,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  meta: {
    flex: 1,
    gap: 4,
    overflow: 'hidden',
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.25,
    width: '100%',
  },
  subRow: {
    alignItems: 'center',
    gap: 6,
    width: '100%',
  },
  badge: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  badgeTxt: {
    fontSize: 9.5,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  artist: {
    fontSize: 13.5,
    fontWeight: '400',
    color: '#A1A1AA',
    flexShrink: 1,
  },
  dur: {
    fontSize: 11.5,
    color: '#71717A',
  },
  actions: {
    alignItems: 'center',
    gap: 8,
  },
  pillAction: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.11)',
    borderWidth: 0.7,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtn: {
    fontSize: 16,
    fontWeight: '700',
  },
  pct: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  copyIconWrap: {
    width: 14,
    height: 14,
    position: 'relative',
  },
  copyBack: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 9,
    height: 10,
    borderRadius: 2,
    borderWidth: 1.4,
    borderColor: '#A1A1AA',
  },
  copyFront: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 9,
    height: 10,
    borderRadius: 2,
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
    backgroundColor: '#1C1C1E',
  },
  copyCheck: {
    fontSize: 14,
    fontWeight: '800',
  },
});
