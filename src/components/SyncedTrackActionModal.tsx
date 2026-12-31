import React from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAppTheme } from '../theme/ThemeContext';
import { cleanTrackTitle, type Track } from '../types';
import { Artwork } from './Artwork';
import { SFSymbol } from './SFSymbol';
import { IDBlurView } from '../services/nativeV3';

interface Props {
  visible: boolean;
  track: Track | null;
  isRTL: boolean;
  downloading?: boolean;
  downloadProgress?: number;
  downloadError?: string | null;
  onPlayOnline: (track: Track) => void;
  onDownloadLocal: (track: Track) => void;
  onClose: () => void;
}

export const SyncedTrackActionModal: React.FC<Props> = ({
  visible,
  track,
  isRTL,
  downloading = false,
  downloadProgress = 0,
  downloadError = null,
  onPlayOnline,
  onDownloadLocal,
  onClose,
}) => {
  const { colors, isDark, accentColor } = useAppTheme();
  if (!track) return null;

  const hasDriveFile = Boolean(track.driveAudioFileId);
  const titleText = cleanTrackTitle(track.title) || track.title;
  const artistText = track.artist || (isRTL ? 'أغنية متزامنة' : 'Synced Track');

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={downloading ? undefined : onClose} />
        <View
          style={[
            styles.card,
            {
              backgroundColor: isDark ? 'rgba(28,28,32,0.92)' : 'rgba(255,255,255,0.94)',
              borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)',
            },
          ]}>
          {IDBlurView && (
            <IDBlurView
              style={StyleSheet.absoluteFill}
              blurType={isDark ? 'dark' : 'light'}
              blurAmount={28}
              glassStyle="regular"
              cornerRadius={28}
            />
          )}

          <View style={styles.header}>
            <Artwork
              uri={track.remoteArtworkURL || track.artworkURL}
              size={76}
              radius={16}
              accent={accentColor}
            />
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
              {titleText}
            </Text>
            <Text style={[styles.artist, { color: colors.textSecondary }]} numberOfLines={1}>
              {artistText}
            </Text>
            <View
              style={[
                styles.badge,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.06)' },
              ]}>
              <SFSymbol
                name={hasDriveFile ? 'icloud.and.arrow.down' : 'icloud'}
                size={13}
                color={accentColor}
              />
              <Text style={[styles.badgeText, { color: colors.textSecondary }]}>
                {hasDriveFile
                  ? isRTL
                    ? 'متوفرة في ID Music Cloud'
                    : 'Available in ID Music Cloud'
                  : isRTL
                    ? 'أغنية متزامنة غير محمّلة على هذا الجهاز'
                    : 'Synced track (not downloaded on this device)'}
              </Text>
            </View>
          </View>

          {downloadError ? (
            <Text style={[styles.errorText, { color: isDark ? '#FF6961' : '#D70015' }]}>
              {downloadError}
            </Text>
          ) : null}

          <View style={[styles.actionsRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={downloading}
              onPress={() => onPlayOnline(track)}
              style={[
                styles.btn,
                {
                  backgroundColor: accentColor,
                  opacity: downloading ? 0.55 : 1,
                },
              ]}>
              <SFSymbol name="play.fill" size={16} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>{isRTL ? 'تشغيل' : 'Play'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.85}
              disabled={downloading}
              onPress={() => onDownloadLocal(track)}
              style={[
                styles.btn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.07)',
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)',
                },
              ]}>
              {downloading ? (
                <>
                  <ActivityIndicator size="small" color={accentColor} />
                  <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
                    {downloadProgress > 0 ? `${downloadProgress}%` : isRTL ? 'جاري التحميل...' : 'Downloading...'}
                  </Text>
                </>
              ) : (
                <>
                  <SFSymbol name="arrow.down.circle.fill" size={17} color={accentColor} />
                  <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
                    {isRTL ? 'تحميل' : 'Download'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            activeOpacity={0.75}
            disabled={downloading}
            onPress={onClose}
            style={styles.cancelBtn}>
            <Text style={[styles.cancelText, { color: colors.textSecondary }]}>
              {isRTL ? 'إلغاء' : 'Cancel'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 14,
  },
  header: {
    alignItems: 'center',
    gap: 8,
    marginBottom: 18,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 4,
  },
  artist: {
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    marginTop: 2,
  },
  badgeText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 12.5,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 12,
  },
  actionsRow: {
    gap: 10,
  },
  btn: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  cancelBtn: {
    marginTop: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
