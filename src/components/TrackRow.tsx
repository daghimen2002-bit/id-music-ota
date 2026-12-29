import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Artwork } from './Artwork';
import { DownloadedCheckBadge, MoreDotsIcon } from './PlayerIcons';
import { cleanTrackTitle, fmtTime, type Track } from '../types';
import { useAppTheme } from '../theme/ThemeContext';

interface Props {
  track: Track;
  isCurrent: boolean;
  isFavorite: boolean;
  isDownloaded: boolean;
  dlProgress?: number;
  accent: string;
  isRTL: boolean;
  indexNumber?: number;
  selectMode?: boolean;
  selected?: boolean;
  onPress: () => void;
  onOpenMenu?: () => void;
  onDownload?: () => void;
  onFavorite?: () => void;
  onAddToPlaylist?: () => void;
  onCopyLink?: () => void;
  copied?: boolean;
  onDelete?: () => void;
}

export const TrackRow: React.FC<Props> = React.memo(({
  track,
  isCurrent,
  isFavorite,
  isDownloaded,
  dlProgress,
  accent,
  isRTL,
  indexNumber,
  selectMode = false,
  selected = false,
  onPress,
  onOpenMenu,
  onDownload,
  onFavorite,
  onAddToPlaylist,
  onCopyLink,
  copied,
  onDelete,
}) => {
  const { colors } = useAppTheme();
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

  return (
    <TouchableOpacity
      activeOpacity={0.72}
      onPress={onPress}
      style={[styles.row, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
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
          <Artwork uri={track.artworkURL} size={50} radius={8} accent={accent} iconSize={20} />
          {isDownloaded && (
            <View style={{ position: 'absolute', bottom: 3, right: 3 }} pointerEvents="none">
              <DownloadedCheckBadge size={12} />
            </View>
          )}
        </View>
      )}

      <View style={[styles.meta, { alignItems: isRTL ? 'flex-end' : 'flex-start' }]}>
        <Text
          numberOfLines={1}
          style={[
            styles.title,
            {
              color: isCurrent ? accent : colors.text,
              textAlign: isRTL ? 'right' : 'left',
            },
          ]}>
          {cleanTrackTitle(track.title)}
        </Text>
        <View style={[styles.subRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          {indexNumber !== undefined && isDownloaded && <DownloadedCheckBadge size={12} />}
          {Boolean(badgeLabel) && (
            <View style={[styles.badge, { backgroundColor: badgeColor + '2B' }]}>
              <Text style={[styles.badgeTxt, { color: badgeColor }]}>{badgeLabel}</Text>
            </View>
          )}
          <Text
            numberOfLines={1}
            style={[styles.artist, { color: colors.textSecondary, textAlign: isRTL ? 'right' : 'left' }]}>
            {track.artist}
          </Text>
          {track.duration > 0 && (
            <>
              <Text style={[styles.dur, { color: colors.textMuted }]}>·</Text>
              <Text style={[styles.dur, { color: colors.textMuted, writingDirection: 'ltr' }]}>
                {fmtTime(track.duration)}
              </Text>
            </>
          )}
        </View>
      </View>

      {!selectMode &&
        ((dlProgress !== undefined && dlProgress > 0 && dlProgress < 1) ||
          (!isDownloaded && (track.isDownloadable || track.downloadURL) && onDownload) ||
          onCopyLink ||
          onOpenMenu) && (
          <View style={[styles.actions, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            {dlProgress !== undefined && dlProgress > 0 && dlProgress < 1 ? (
              <Text style={[styles.pct, { color: accent }]}>{Math.round(dlProgress * 100)}%</Text>
            ) : !isDownloaded && (track.isDownloadable || track.downloadURL) && onDownload ? (
              <TouchableOpacity
                onPress={(e) => { e?.stopPropagation?.(); onDownload(); }}
                style={[styles.pillAction, { backgroundColor: colors.card, borderColor: colors.border }]}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}>
                <Text style={[styles.iconBtn, { color: colors.text }]}>↓</Text>
              </TouchableOpacity>
            ) : null}

            {onCopyLink && (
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
  );
}, (prev, next) => (
  prev.track.id === next.track.id &&
  prev.track.title === next.track.title &&
  prev.track.artist === next.track.artist &&
  prev.track.artworkURL === next.track.artworkURL &&
  prev.track.duration === next.track.duration &&
  prev.isCurrent === next.isCurrent &&
  prev.isFavorite === next.isFavorite &&
  prev.isDownloaded === next.isDownloaded &&
  prev.dlProgress === next.dlProgress &&
  prev.accent === next.accent &&
  prev.isRTL === next.isRTL &&
  prev.indexNumber === next.indexNumber &&
  prev.selectMode === next.selectMode &&
  prev.selected === next.selected &&
  prev.copied === next.copied &&
  Boolean(prev.onDelete) === Boolean(next.onDelete) &&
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
    fontSize: 9,
    fontWeight: '800',
  },
  artist: {
    fontSize: 12.5,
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
