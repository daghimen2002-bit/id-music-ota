import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Clipboard,
  Linking,
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Artwork } from './Artwork';
import { cleanTrackTitle, type Track } from '../types';
import {
  fetchDownloadFormats,
  getTrackYouTubeUrl,
  startDirectFormatDownload,
  type DownloadFormatOption,
} from '../services/directDownloader';

interface Props {
  visible: boolean;
  track: Track | null;
  alreadyDownloaded: boolean;
  accent: string;
  isRTL: boolean;
  isDark: boolean;
  onClose: () => void;
  onDownloadComplete: (savedTrack: Track, fmtExt: string, lyricsFound: boolean) => void;
  onOpenMyFiles: () => void;
  onToast: (msg: string) => void;
}

export const FormatDownloadModal: React.FC<Props> = ({
  visible,
  track,
  alreadyDownloaded,
  accent,
  isRTL,
  isDark,
  onClose,
  onDownloadComplete,
  onOpenMyFiles,
  onToast,
}) => {
  const [loading, setLoading] = useState(false);
  const [formats, setFormats] = useState<DownloadFormatOption[]>([]);
  const [headers, setHeaders] = useState<Record<string, string>>({});
  const [sourceLabel, setSourceLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [ytUrl, setYtUrl] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const cancelRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!visible || !track) {
      cancelRef.current?.();
      cancelRef.current = null;
      setDownloadingId(null);
      setProgress(0);
      return;
    }
    let alive = true;
    setLoading(true);
    setFormats([]);
    setErrorMsg('');
    setSourceLabel('');
    setYtUrl(getTrackYouTubeUrl(track));

    fetchDownloadFormats(track)
      .then((res) => {
        if (!alive) return;
        setYtUrl(res.youtubeUrl || getTrackYouTubeUrl(track));
        if (res.ok && res.formats.length > 0) {
          setFormats(res.formats);
          setHeaders(res.headers);
          setSourceLabel(res.source);
        } else {
          setErrorMsg(
            isRTL
              ? 'حظر YouTube التنزيل المباشر لهذا الفيديو. يمكنك نسخ الرابط أو فتح المنزّل الخارجي.'
              : res.error || 'Direct download blocked by YouTube for this video.',
          );
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [visible, track?.id, isRTL]);

  if (!visible || !track) return null;

  const bg = isDark ? '#16161C' : '#FFFFFF';
  const cardBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)';
  const textPrimary = isDark ? '#FFFFFF' : '#111111';
  const textSub = isDark ? 'rgba(255,255,255,0.62)' : 'rgba(0,0,0,0.58)';
  const audioFormats = formats.filter((f) => f.kind === 'audio');
  const videoFormats = formats.filter((f) => f.kind === 'video');

  const handlePickFormat = async (fmt: DownloadFormatOption) => {
    if (downloadingId) return;
    setDownloadingId(fmt.id);
    setProgress(0);
    setErrorMsg('');
    cancelRef.current = await startDirectFormatDownload(track, fmt, headers, {
      onProgress: (pct) => setProgress(pct),
      onComplete: (saved, lyricsFound) => {
        setDownloadingId(null);
        setProgress(1);
        onDownloadComplete(saved, fmt.ext.toUpperCase(), lyricsFound);
        onClose();
      },
      onError: (msg) => {
        setDownloadingId(null);
        setProgress(0);
        setErrorMsg(msg);
        onToast(isRTL ? `فشل التنزيل: ${msg}` : `Download failed: ${msg}`);
      },
    });
  };

  const handleCopyLink = () => {
    if (!ytUrl) return;
    Clipboard.setString(ytUrl);
    onToast(isRTL ? 'تم نسخ رابط YouTube' : 'YouTube link copied');
  };

  const handleOpenExternal = () => {
    if (!ytUrl) return;
    Linking.openURL(`https://cobalt.tools/?url=${encodeURIComponent(ytUrl)}`).catch(() => {
      Linking.openURL(ytUrl).catch(() => {});
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFillObject} activeOpacity={1} onPress={onClose} />
        <SafeAreaView style={[styles.sheet, { backgroundColor: bg }]}>
          <View style={styles.handle} />

          <View style={[styles.header, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <Artwork uri={track.artworkURL} size={50} radius={10} accent={accent} iconSize={20} />
            <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
              <Text numberOfLines={1} style={[styles.title, { color: textPrimary }]}>
                {cleanTrackTitle(track.title)}
              </Text>
              <Text numberOfLines={1} style={[styles.sub, { color: textSub }]}>
                {track.artist || 'YouTube'}
                {alreadyDownloaded ? (isRTL ? ' · منزّل ✓' : ' · Downloaded ✓') : ''}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={{ color: textPrimary, fontSize: 16, fontWeight: '700' }}>✕</Text>
            </TouchableOpacity>
          </View>

          {alreadyDownloaded ? (
            <TouchableOpacity
              onPress={() => {
                onClose();
                onOpenMyFiles();
              }}
              style={[styles.altBtn, { backgroundColor: accent + '22', borderColor: accent }]}>
              <Text style={{ color: accent, fontWeight: '700', fontSize: 13.5 }}>
                {isRTL ? 'موجود بالفعل — فتح في ملفاتي' : 'Already Saved — Open in My Files'}
              </Text>
            </TouchableOpacity>
          ) : null}

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={accent} />
              <Text style={{ color: textSub, fontSize: 13, marginTop: 10 }}>
                {isRTL ? 'جاري جلب الصيغ المتاحة...' : 'Fetching available formats...'}
              </Text>
            </View>
          ) : downloadingId ? (
            <View style={styles.center}>
              <Text style={{ color: textPrimary, fontSize: 15, fontWeight: '800', marginBottom: 10 }}>
                {isRTL ? `جاري التنزيل... ${Math.round(progress * 100)}%` : `Downloading... ${Math.round(progress * 100)}%`}
              </Text>
              <View style={[styles.progTrack, { backgroundColor: cardBg }]}>
                <View style={[styles.progFill, { width: `${Math.round(progress * 100)}%`, backgroundColor: accent }]} />
              </View>
              <TouchableOpacity
                onPress={() => {
                  cancelRef.current?.();
                  cancelRef.current = null;
                  setDownloadingId(null);
                  setProgress(0);
                }}
                style={[styles.altBtn, { marginTop: 14, borderColor: 'rgba(255,69,58,0.5)' }]}>
                <Text style={{ color: '#FF453A', fontWeight: '700' }}>{isRTL ? 'إلغاء التنزيل' : 'Cancel Download'}</Text>
              </TouchableOpacity>
            </View>
          ) : formats.length > 0 ? (
            <ScrollView style={{ maxHeight: 300 }} contentContainerStyle={{ gap: 8, paddingBottom: 10 }}>
              {audioFormats.length > 0 ? (
                <>
                  <Text style={[styles.sectionLbl, { color: textSub, textAlign: isRTL ? 'right' : 'left' }]}>
                    {isRTL ? 'صوت (Audio)' : 'AUDIO'}
                  </Text>
                  {audioFormats.map((f) => (
                    <TouchableOpacity
                      key={f.id}
                      onPress={() => handlePickFormat(f)}
                      style={[styles.fmtRow, { backgroundColor: cardBg, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                      <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                        <Text style={[styles.fmtTitle, { color: textPrimary }]}>{f.label}</Text>
                        <Text style={{ color: textSub, fontSize: 11.5 }}>
                          {isRTL ? 'حفظ مباشر مع الغلاف والوسوم والكلمات' : 'Direct save + auto cover, tags & lyrics'}
                        </Text>
                      </View>
                      <Text style={{ color: accent, fontSize: 18, fontWeight: '800' }}>↓</Text>
                    </TouchableOpacity>
                  ))}
                </>
              ) : null}

              {videoFormats.length > 0 ? (
                <>
                  <Text style={[styles.sectionLbl, { color: textSub, textAlign: isRTL ? 'right' : 'left', marginTop: 6 }]}>
                    {isRTL ? 'فيديو (MP4 مع صوت)' : 'VIDEO (MP4 WITH AUDIO)'}
                  </Text>
                  {videoFormats.map((f) => (
                    <TouchableOpacity
                      key={f.id}
                      onPress={() => handlePickFormat(f)}
                      style={[styles.fmtRow, { backgroundColor: cardBg, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                      <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                        <Text style={[styles.fmtTitle, { color: textPrimary }]}>{f.label}</Text>
                        <Text style={{ color: textSub, fontSize: 11.5 }}>
                          {isRTL ? 'تشغيل ملء الشاشة أو حفظ في الصور' : 'Full-screen playback or Save to Photos'}
                        </Text>
                      </View>
                      <Text style={{ color: accent, fontSize: 18, fontWeight: '800' }}>↓</Text>
                    </TouchableOpacity>
                  ))}
                </>
              ) : null}

              {sourceLabel ? (
                <Text style={{ color: textSub, fontSize: 10.5, textAlign: 'center', marginTop: 4 }}>
                  {sourceLabel}
                </Text>
              ) : null}
            </ScrollView>
          ) : (
            <View style={{ gap: 10, paddingVertical: 8 }}>
              <Text style={{ color: '#FF9F0A', fontSize: 13, textAlign: 'center', fontWeight: '600' }}>
                {errorMsg}
              </Text>
              {ytUrl ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    onPress={handleCopyLink}
                    style={[styles.altBtn, { flex: 1, backgroundColor: cardBg, borderColor: 'transparent' }]}>
                    <Text style={{ color: textPrimary, fontWeight: '700', fontSize: 13 }}>
                      {isRTL ? 'نسخ الرابط' : 'Copy Link'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleOpenExternal}
                    style={[styles.altBtn, { flex: 1, backgroundColor: accent, borderColor: accent }]}>
                    <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
                      {isRTL ? 'منزّل خارجي' : 'External Downloader'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          )}
        </SafeAreaView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 20, gap: 12 },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: 'rgba(150,150,160,0.4)', alignSelf: 'center', marginBottom: 4 },
  header: { alignItems: 'center', gap: 12 },
  title: { fontSize: 16, fontWeight: '800' },
  sub: { fontSize: 12.5, marginTop: 2 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(150,150,160,0.18)', alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', justifyContent: 'center', paddingVertical: 26 },
  sectionLbl: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  fmtRow: { alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, gap: 10 },
  fmtTitle: { fontSize: 14.5, fontWeight: '700' },
  progTrack: { width: '100%', height: 6, borderRadius: 3, overflow: 'hidden' },
  progFill: { height: 6, borderRadius: 3 },
  altBtn: { borderRadius: 14, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
});
