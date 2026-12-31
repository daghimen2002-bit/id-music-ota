import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { fmtTime, type Track } from '../types';
import {
  FastKV,
  IDVideoCoverNativeView,
  NativeAudioTools,
  NativeFileSystem,
  NativeHaptics,
  NativeMediaPicker,
  NativeShare,
  NativeVideoCover,
} from '../services/nativeV3';
import { NativeAudio, NativeStorage } from '../services/native';
import { useAppTheme } from '../theme/ThemeContext';
import { LiquidGlassLayer } from './LiquidGlass';
import { PlayIcon, ShareTrayIcon } from './PlayerIcons';
import { DownloadArrowIcon, TrashSvgIcon } from './SettingsIcons';

export interface GalleryVideoItem {
  id: string;
  fileName: string;
  title: string;
  path: string;
  uri: string;
  duration: number;
  addedAt: number;
  size?: number;
  artworkURL?: string;
}

const STORAGE_KEY = 'idmusic_gallery_videos_v1';
const MAX_INLINE_PREVIEWS = 12;

interface Props {
  isRTL: boolean;
  accent: string;
  isActive: boolean;
  hasMiniPlayer: boolean;
  onToast: (msg: string) => void;
  onAudioExtracted: (track: Track) => void;
  onAddToDownloads?: (track: Track) => void;
  onPlayVideo?: (item: GalleryVideoItem) => void;
  onScroll?: (e: any) => void;
}

function cleanVideoTitle(fileName: string): string {
  return String(fileName || 'Video')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/^video_[0-9a-f-]{8,}/i, 'Gallery Video')
    .replace(/[_]+/g, ' ')
    .trim() || 'Video';
}

function formatShortDate(ts: number, isRTL: boolean): string {
  try {
    return new Date(ts).toLocaleDateString(isRTL ? 'ar-EG' : 'en-US', {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export const VideosTab: React.FC<Props> = ({
  isRTL,
  accent,
  isActive,
  hasMiniPlayer,
  onToast,
  onAudioExtracted,
  onAddToDownloads,
  onPlayVideo,
  onScroll,
}) => {
  const { colors, isDark } = useAppTheme();
  const [videos, setVideos] = useState<GalleryVideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [picking, setPicking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sortBy, setSortBy] = useState<'newest' | 'duration'>('newest');
  const [menuItem, setMenuItem] = useState<GalleryVideoItem | null>(null);
  const [extractingId, setExtractingId] = useState<string | null>(null);

  const persistVideos = useCallback(async (next: GalleryVideoItem[]) => {
    setVideos(next);
    const raw = JSON.stringify(next);
    try { FastKV.set(STORAGE_KEY, raw); } catch {}
    try { await NativeStorage.setItem(STORAGE_KEY, raw); } catch {}
  }, []);

  const loadVideos = useCallback(async () => {
    try {
      const raw = FastKV.getString(STORAGE_KEY) || (await NativeStorage.getItem(STORAGE_KEY));
      const parsed: GalleryVideoItem[] = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) {
        setVideos([]);
        return;
      }
      // Verify copied local files still exist on disk
      const verified: GalleryVideoItem[] = [];
      for (const item of parsed) {
        if (!item?.path) continue;
        const cleanPath = item.path.replace(/^file:\/\//i, '');
        if (NativeFileSystem?.statFile) {
          try {
            const st = await NativeFileSystem.statFile(cleanPath);
            if (!st?.exists || Number(st?.size || 0) <= 0) continue;
            verified.push({ ...item, size: Number(st.size || item.size || 0) });
          } catch {
            verified.push(item);
          }
        } else {
          verified.push(item);
        }
      }
      setVideos(verified);
      if (verified.length !== parsed.length) {
        const nextRaw = JSON.stringify(verified);
        try { FastKV.set(STORAGE_KEY, nextRaw); } catch {}
        NativeStorage.setItem(STORAGE_KEY, nextRaw).catch(() => {});
      }
    } catch {
      setVideos([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadVideos();
  }, [loadVideos]);

  const sortedVideos = useMemo(() => {
    const arr = [...videos];
    if (sortBy === 'duration') {
      arr.sort((a, b) => (b.duration || 0) - (a.duration || 0));
    } else {
      arr.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    }
    return arr;
  }, [videos, sortBy]);

  const handlePickFromPhotos = useCallback(async () => {
    if (!NativeMediaPicker?.pickPhotoOrVideo) {
      onToast(isRTL ? 'منتقي الصور غير متاح في هذه النسخة' : 'Photos picker unavailable on this build');
      return;
    }
    setPicking(true);
    try {
      const picked = await NativeMediaPicker.pickPhotoOrVideo({
        mediaType: 'video',
        selectionLimit: 0, // Multi-select all desired videos
      });
      if (!Array.isArray(picked) || picked.length === 0) return;

      const added: GalleryVideoItem[] = [];
      const now = Date.now();
      for (let i = 0; i < picked.length; i += 1) {
        const p = picked[i];
        if (!p?.path && !p?.uri) continue;
        const rawPath = String(p.path || p.uri).replace(/^file:\/\//i, '');
        const uri = String(p.uri || (rawPath.startsWith('/') ? `file://${rawPath}` : rawPath));
        const fileName = String(p.fileName || rawPath.split('/').pop() || `video_${now}_${i}.mov`);
        let duration = Number(p.duration || 0);
        if ((!duration || duration <= 0) && NativeAudioTools?.extractAudioMetadata) {
          try {
            const meta = await NativeAudioTools.extractAudioMetadata(rawPath);
            if (Number(meta?.duration || 0) > 0) duration = Number(meta.duration);
          } catch {}
        }
        added.push({
          id: `vid-${now}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          fileName,
          title: cleanVideoTitle(fileName),
          path: rawPath,
          uri,
          duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
          addedAt: now + i,
        });
      }

      if (added.length > 0) {
        await persistVideos([...added, ...videos]);
        onToast(
          isRTL
            ? `تمت إضافة ${added.length} فيديو من الصور ✓`
            : `Added ${added.length} video(s) from Photos ✓`,
        );
      }
    } catch (e: any) {
      onToast(isRTL ? 'تعذّر فتح معرض الصور' : `Could not open Photos: ${e?.message || 'error'}`);
    } finally {
      setPicking(false);
    }
  }, [isRTL, onToast, persistVideos, videos]);

  const handlePlayVideo = useCallback(
    async (item: GalleryVideoItem) => {
      if (onPlayVideo) {
        onPlayVideo(item);
        return;
      }
      if (!NativeVideoCover?.presentFullScreenVideo) {
        onToast(isRTL ? 'مشغّل الفيديو غير متاح' : 'Video player unavailable');
        return;
      }
      try {
        NativeAudio.pause();
      } catch {}
      try {
        await NativeVideoCover.presentFullScreenVideo(item.uri || `file://${item.path}`, {}, item.title);
      } catch {
        onToast(isRTL ? 'تعذّر تشغيل هذا الفيديو' : 'Could not play this video');
      }
    },
    [isRTL, onPlayVideo, onToast],
  );

  const handleExtractAudio = useCallback(
    async (item: GalleryVideoItem) => {
      if (!NativeAudioTools?.extractAudioFromVideo) {
        onToast(isRTL ? 'استخراج الصوت غير متاح' : 'Audio extraction unavailable');
        return;
      }
      setMenuItem(null);
      setExtractingId(item.id);
      try {
        const res = await NativeAudioTools.extractAudioFromVideo(item.path, item.title);
        if (res?.path) {
          const outPath = String(res.path).replace(/^file:\/\//i, '');
          const track: Track = {
            id: `offline-vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: item.title,
            artist: isRTL ? 'مستخرج من فيديو' : 'Extracted Audio',
            album: 'My Files',
            duration: Number(res.duration || item.duration || 0),
            genre: 'Local',
            isDownloadable: false,
            source: 'local',
            localFileName: String(res.fileName || outPath.split('/').pop() || `${item.title}.m4a`),
            localPath: `file://${outPath}`,
            sourceVideoPath: item.path,
            isOffline: true,
            addedAt: Date.now(),
          };
          onAudioExtracted(track);
          onToast(isRTL ? 'تم استخراج الصوت إلى ملفاتي ✓' : 'Audio extracted to My Files ✓');
        }
      } catch {
        onToast(isRTL ? 'تعذّر استخراج الصوت من الفيديو' : 'Failed to extract audio');
      } finally {
        setExtractingId(null);
      }
    },
    [isRTL, onAudioExtracted, onToast],
  );

  const handleAddToDownloads = useCallback(
    (item: GalleryVideoItem) => {
      setMenuItem(null);
      const rawPath = String(item.path || item.uri || '').replace(/^file:\/\//i, '');
      if (!rawPath) {
        onToast(isRTL ? 'مسار الفيديو غير صالح' : 'Invalid video path');
        return;
      }
      const track: Track = {
        id: `offline-vidfile-${item.id}`,
        title: item.title,
        artist: isRTL ? 'فيديو محفوظ' : 'Saved Video',
        album: 'Downloads',
        duration: Number(item.duration || 0),
        genre: 'Video',
        isDownloadable: false,
        source: 'local',
        localFileName: String(item.fileName || rawPath.split('/').pop() || `${item.title}.mp4`),
        localPath: rawPath.startsWith('file://') ? rawPath : `file://${rawPath}`,
        isOffline: true,
        addedAt: Date.now(),
      };
      if (onAddToDownloads) {
        onAddToDownloads(track);
      } else {
        onAudioExtracted(track);
      }
      onToast(isRTL ? 'تمت إضافة الفيديو إلى التنزيلات ✓' : 'Added video to Downloads ✓');
    },
    [isRTL, onAddToDownloads, onAudioExtracted, onToast],
  );

  const handleShareVideo = useCallback(
    async (item: GalleryVideoItem) => {
      setMenuItem(null);
      if (!NativeShare?.shareAudioWithTitle) return;
      try {
        await NativeShare.shareAudioWithTitle(item.path, item.title, '');
      } catch {
        onToast(isRTL ? 'تعذّرت مشاركة الفيديو' : 'Could not share video');
      }
    },
    [isRTL, onToast],
  );

  const handleRemoveVideo = useCallback(
    (item: GalleryVideoItem) => {
      setMenuItem(null);
      Alert.alert(
        isRTL ? 'حذف الفيديو من التبويب؟' : 'Remove video?',
        isRTL
          ? 'سيتم حذف النسخة المحفوظة داخل التطبيق فقط (الأصل في تطبيق الصور يبقى محفوظاً).'
          : 'This removes the app copy only. The original in Photos stays safe.',
        [
          { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
          {
            text: isRTL ? 'حذف' : 'Remove',
            style: 'destructive',
            onPress: async () => {
              const next = videos.filter((v) => v.id !== item.id);
              await persistVideos(next);
              if (NativeFileSystem?.deleteFile) {
                NativeFileSystem.deleteFile(item.path).catch(() => {});
              }
            },
          },
        ],
      );
    },
    [isRTL, persistVideos, videos],
  );

  const renderToolbar = () => (
    <View style={{ marginBottom: 12 }}>
      <View style={[styles.headerRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
        <Text style={[styles.sub, { color: colors.textSecondary, flex: 1, textAlign: isRTL ? 'right' : 'left' }]}>
          {isRTL
            ? `${videos.length} فيديو من معرض الصور`
            : `${videos.length} ${videos.length === 1 ? 'video' : 'videos'} from Photos`}
        </Text>
        <TouchableOpacity
          disabled={picking}
          onPress={handlePickFromPhotos}
          activeOpacity={0.82}
          style={[styles.addBtn, { backgroundColor: accent }]}>
          {picking ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.addBtnTxt}>
              {isRTL ? '+ من الصور' : '+ Photos'}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {videos.length > 1 && (
        <View style={[styles.sortRow, { flexDirection: isRTL ? 'row-reverse' : 'row', marginBottom: 0 }]}>
          {([
            { id: 'newest' as const, label: isRTL ? 'الأحدث' : 'Newest' },
            { id: 'duration' as const, label: isRTL ? 'الأطول مدة' : 'Duration' },
          ]).map((opt) => {
            const active = sortBy === opt.id;
            return (
              <TouchableOpacity
                key={opt.id}
                onPress={() => setSortBy(opt.id)}
                style={[
                  styles.sortChip,
                  {
                    backgroundColor: active ? accent + '22' : colors.card,
                    borderColor: active ? accent : colors.border,
                  },
                ]}>
                <Text style={{ color: active ? accent : colors.textSecondary, fontSize: 12.5, fontWeight: '700' }}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );

  const renderVideoCard = ({ item, index }: { item: GalleryVideoItem; index: number }) => {
    const busy = extractingId === item.id;
    const showInlinePreview = Boolean(isActive && IDVideoCoverNativeView && index < MAX_INLINE_PREVIEWS && (item.uri || item.path));
    const videoUri = item.uri || `file://${item.path}`;
    return (
      <View style={styles.gridCol}>
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={() => handlePlayVideo(item)}
          onLongPress={() => setMenuItem(item)}
          style={[
            styles.card,
            {
              backgroundColor: isDark ? 'rgba(28,28,32,0.92)' : '#F2F4F7',
              borderColor: colors.border,
            },
          ]}>
          <View style={[styles.thumbBox, { backgroundColor: isDark ? '#141720' : '#1E293B' }]}>
            {showInlinePreview ? (
              <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
                {(() => {
                  const VideoPreview: any = IDVideoCoverNativeView;
                  return (
                    <VideoPreview
                      source={{ uri: videoUri }}
                      paused={true}
                      muted={true}
                      loop={false}
                      resizeMode="cover"
                      style={StyleSheet.absoluteFillObject}
                    />
                  );
                })()}
              </View>
            ) : null}
            <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: 'rgba(0,0,0,0.22)' }]} />
            <View style={styles.playOverlayCircle}>
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <PlayIcon size={18} color="#FFFFFF" />
              )}
            </View>
            {item.duration > 0 && (
              <View style={styles.durBadge}>
                <Text style={styles.durBadgeTxt}>{fmtTime(item.duration)}</Text>
              </View>
            )}
          </View>

          <View style={[styles.cardFoot, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
              <Text numberOfLines={1} style={[styles.cardTitle, { color: colors.text }]}>
                {item.title}
              </Text>
              <Text numberOfLines={1} style={[styles.cardDate, { color: colors.textSecondary }]}>
                {formatShortDate(item.addedAt, isRTL)}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setMenuItem(item)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.moreBtn}>
              <Text style={{ color: colors.textSecondary, fontSize: 16, fontWeight: '800' }}>⋯</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      {loading ? (
        <View style={{ flex: 1, paddingHorizontal: 16, paddingTop: 4 }}>
          {renderToolbar()}
          <ActivityIndicator color={accent} style={{ marginTop: 48 }} />
        </View>
      ) : (
        <FlatList
          data={sortedVideos}
          keyExtractor={(item) => item.id}
          numColumns={2}
          windowSize={3}
          maxToRenderPerBatch={6}
          removeClippedSubviews
          onScroll={onScroll}
          scrollEventThrottle={16}
          ListHeaderComponent={renderToolbar}
          renderItem={renderVideoCard}
          ListEmptyComponent={
            <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.emptyIconCircle, { backgroundColor: accent + '1C' }]}>
                <PlayIcon size={28} color={accent} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                {isRTL ? 'فيديوهات معرض الصور' : 'Your Photos Videos'}
              </Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                {isRTL
                  ? 'اختر فيديوهات من تطبيق الصور في الآيفون لتشغيلها بملء الشاشة أو استخراج الصوت منها.'
                  : 'Pick videos from your iPhone Photos app to play them full-screen or extract audio to My Files.'}
              </Text>
              <TouchableOpacity
                disabled={picking}
                onPress={handlePickFromPhotos}
                activeOpacity={0.85}
                style={[styles.emptyCta, { backgroundColor: accent }]}>
                <Text style={styles.emptyCtaTxt}>
                  {picking
                    ? isRTL ? 'جاري الفتح...' : 'Opening...'
                    : isRTL ? 'اختيار فيديوهات من الصور' : 'Add Videos from Photos'}
                </Text>
              </TouchableOpacity>
              <Text style={[styles.honestNote, { color: colors.textSecondary }]}>
                {isRTL
                  ? 'ملاحظة: يستخدم هذا التبويب منتقي الصور الرسمي (PHPicker). العرض التلقائي لكامل المعرض بدون اختيار يتطلب جسر PHAsset في نسخة .ipa مستقبلية.'
                  : 'Uses Apple PHPicker. Automatic full-gallery listing without picking requires a PHAsset read bridge in a future .ipa.'}
              </Text>
            </View>
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadVideos();
              }}
              tintColor={accent}
              colors={[accent]}
            />
          }
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 4,
            paddingBottom: hasMiniPlayer ? 184 : 118,
          }}
        />
      )}

      {/* Apple Music Bottom-Anchored Liquid Glass Action Sheet */}
      <Modal
        visible={Boolean(menuItem)}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuItem(null)}>
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setMenuItem(null)}
          style={styles.menuBackdrop}>
          <LiquidGlassLayer isDark={isDark} radius={0} variant="backdrop" />
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => {}}
            style={[
              styles.menuSheet,
              {
                backgroundColor: 'transparent',
                overflow: 'hidden',
                borderCurve: 'continuous',
                shadowColor: '#000000',
                shadowOpacity: isDark ? 0.44 : 0.14,
                shadowRadius: 24,
                shadowOffset: { width: 0, height: 10 },
              },
            ]}>
            <LiquidGlassLayer isDark={isDark} radius={28} variant="sheet" />
            {menuItem && (() => {
              const rowDir = isRTL ? ('row-reverse' as const) : ('row' as const);
              const txtAlign = isRTL ? ('right' as const) : ('left' as const);
              const dividerColor = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';
              const groupBg = isDark ? 'rgba(255,255,255,0.055)' : 'rgba(255,255,255,0.58)';
              const groupBorder = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.06)';
              const delColor = isDark ? '#FF453A' : '#FF3B30';
              const actions: Array<{ key: string; label: string; icon: React.ReactNode; onPress: () => void }> = [
                {
                  key: 'play',
                  label: isRTL ? 'تشغيل بملء الشاشة' : 'Play Full Screen',
                  icon: <PlayIcon size={17} color={colors.text} />,
                  onPress: () => {
                    const it = menuItem;
                    setMenuItem(null);
                    handlePlayVideo(it);
                  },
                },
                {
                  key: 'downloads',
                  label: isRTL ? 'إضافة إلى التنزيلات' : 'Add to Downloads',
                  icon: <DownloadArrowIcon size={20} color={colors.text} />,
                  onPress: () => handleAddToDownloads(menuItem),
                },
              ];
              if (NativeAudioTools?.extractAudioFromVideo) {
                actions.push({
                  key: 'extract',
                  label: isRTL ? 'استخراج الصوت إلى ملفاتي' : 'Extract Audio to My Files',
                  icon: <DownloadArrowIcon size={20} color={accent} />,
                  onPress: () => handleExtractAudio(menuItem),
                });
              }
              if (NativeShare?.shareAudioWithTitle) {
                actions.push({
                  key: 'share',
                  label: isRTL ? 'مشاركة الفيديو' : 'Share Video',
                  icon: <ShareTrayIcon size={19} color={colors.text} />,
                  onPress: () => handleShareVideo(menuItem),
                });
              }
              return (
                <>
                  <View
                    style={{
                      alignSelf: 'center',
                      width: 38,
                      height: 4.5,
                      borderRadius: 2.5,
                      backgroundColor: isDark ? 'rgba(255,255,255,0.26)' : 'rgba(60,60,67,0.20)',
                      marginBottom: 2,
                    }}
                  />
                  <View style={{ paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: dividerColor }}>
                    <Text numberOfLines={1} style={[styles.menuTitle, { color: colors.text, textAlign: txtAlign }]}>
                      {menuItem.title}
                    </Text>
                    <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 13.5, fontWeight: '400', textAlign: txtAlign, marginTop: 2 }}>
                      {formatShortDate(menuItem.addedAt, isRTL)}
                      {menuItem.duration > 0 ? ` · ${fmtTime(menuItem.duration)}` : ''}
                    </Text>
                  </View>

                  <View
                    style={{
                      borderRadius: 16,
                      borderCurve: 'continuous',
                      backgroundColor: groupBg,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: groupBorder,
                      overflow: 'hidden',
                    }}>
                    {actions.map((act, idx) => (
                      <React.Fragment key={act.key}>
                        {idx > 0 && (
                          <View
                            style={{
                              height: StyleSheet.hairlineWidth,
                              backgroundColor: dividerColor,
                              marginLeft: isRTL ? 14 : 48,
                              marginRight: isRTL ? 48 : 14,
                            }}
                          />
                        )}
                        <TouchableOpacity
                          activeOpacity={0.68}
                          onPress={() => {
                            try { NativeHaptics?.selection?.(); } catch {}
                            act.onPress();
                          }}
                          style={[styles.menuRow, { flexDirection: rowDir }]}>
                          <View style={{ width: 24, alignItems: 'center', justifyContent: 'center' }}>
                            {act.icon}
                          </View>
                          <Text numberOfLines={1} style={[styles.menuRowTxt, { color: colors.text, textAlign: txtAlign }]}>
                            {act.label}
                          </Text>
                        </TouchableOpacity>
                      </React.Fragment>
                    ))}
                  </View>

                  <TouchableOpacity
                    activeOpacity={0.68}
                    onPress={() => {
                      try { NativeHaptics?.selection?.(); } catch {}
                      handleRemoveVideo(menuItem);
                    }}
                    style={[
                      styles.menuRow,
                      {
                        flexDirection: rowDir,
                        borderRadius: 16,
                        borderCurve: 'continuous',
                        backgroundColor: groupBg,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: groupBorder,
                      },
                    ]}>
                    <View style={{ width: 24, alignItems: 'center', justifyContent: 'center' }}>
                      <TrashSvgIcon size={20} color={delColor} />
                    </View>
                    <Text numberOfLines={1} style={[styles.menuRowTxt, { color: delColor, textAlign: txtAlign }]}>
                      {isRTL ? 'حذف من الفيديوهات' : 'Remove from Videos'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => setMenuItem(null)}
                    style={{
                      height: 48,
                      borderRadius: 16,
                      borderCurve: 'continuous',
                      backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(60,60,67,0.08)',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginTop: 2,
                    }}>
                    <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', letterSpacing: -0.3 }}>
                      {isRTL ? 'إلغاء' : 'Cancel'}
                    </Text>
                  </TouchableOpacity>
                </>
              );
            })()}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  headerRow: { alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 12 },
  title: { fontSize: 22, fontWeight: '800' },
  sub: { fontSize: 12.5, marginTop: 2 },
  addBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, minWidth: 92, alignItems: 'center', justifyContent: 'center' },
  addBtnTxt: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  sortRow: { gap: 8, marginBottom: 14 },
  sortChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, borderWidth: 0.9 },
  emptyCard: {
    marginTop: 18,
    padding: 24,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 0.9,
    alignItems: 'center',
    gap: 12,
  },
  emptyIconCircle: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 18, fontWeight: '700', letterSpacing: -0.3, textAlign: 'center' },
  emptySub: { fontSize: 13.5, lineHeight: 20, textAlign: 'center' },
  emptyCta: { marginTop: 4, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 22 },
  emptyCtaTxt: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  honestNote: { fontSize: 11.5, lineHeight: 16, textAlign: 'center', opacity: 0.78, marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 },
  gridCol: { width: '50%', paddingHorizontal: 5, marginBottom: 12 },
  card: { borderRadius: 16, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  thumbBox: { width: '100%', aspectRatio: 16 / 10, alignItems: 'center', justifyContent: 'center' },
  playOverlayCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.48)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  durBadge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  durBadgeTxt: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cardFoot: { paddingHorizontal: 10, paddingVertical: 8, alignItems: 'center', gap: 6 },
  cardTitle: { fontSize: 13.5, fontWeight: '600', letterSpacing: -0.2 },
  cardDate: { fontSize: 11.5, marginTop: 1 },
  moreBtn: { padding: 4 },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'transparent',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 28,
  },
  menuSheet: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 28,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 16,
    gap: 12,
  },
  menuTitle: { fontSize: 16, fontWeight: '600', letterSpacing: -0.3 },
  menuRow: { alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13.5 },
  menuRowTxt: { flex: 1, fontSize: 16, fontWeight: '400', letterSpacing: -0.3 },
});
