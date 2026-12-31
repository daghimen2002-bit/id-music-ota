import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Clipboard,
  Linking,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Artwork } from './Artwork';
import { LiquidGlassLayer } from './LiquidGlass';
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
  onCoverSaved?: (trackId: string, localCoverUri: string) => void;
  onOpenMyFiles: () => void;
  onToast: (msg: string) => void;
}

/**
 * Pure non-Modal overlay sheet (NO React Native <Modal> wrapper).
 * Displays real-time MB downloaded, total MB, percentage, and MB/s speed.
 */
export const FormatDownloadModal: React.FC<Props> = ({
  visible,
  track,
  alreadyDownloaded,
  accent,
  isRTL,
  isDark,
  onClose,
  onDownloadComplete,
  onCoverSaved,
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
  const [writtenMB, setWrittenMB] = useState(0);
  const [totalMB, setTotalMB] = useState(0);
  const [speedMBs, setSpeedMBs] = useState(0);
  const cancelRef = useRef<(() => void) | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    if (!visible || !track) {
      reqIdRef.current += 1;
      cancelRef.current?.();
      cancelRef.current = null;
      setDownloadingId(null);
      setProgress(0);
      setWrittenMB(0);
      setTotalMB(0);
      setSpeedMBs(0);
      setLoading(false);
      return;
    }

    const myReqId = ++reqIdRef.current;
    setLoading(true);
    setFormats([]);
    setErrorMsg('');
    setSourceLabel('');
    setYtUrl(getTrackYouTubeUrl(track));

    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => reject(new Error('Format lookup timed out (10s)')), 10000);
    });

    Promise.race([fetchDownloadFormats(track), timeoutPromise])
      .then((res) => {
        if (reqIdRef.current !== myReqId) return;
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
      .catch((e: any) => {
        if (reqIdRef.current !== myReqId) return;
        setErrorMsg(
          isRTL
            ? 'انتهت مهلة جلب الصيغ أو تعذّر الاتصال. يمكنك نسخ الرابط أو فتح المنزّل الخارجي.'
            : String(e?.message || 'Could not fetch formats.'),
        );
      })
      .finally(() => {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        if (reqIdRef.current === myReqId) setLoading(false);
      });

    return () => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      reqIdRef.current += 1;
    };
  }, [visible, track?.id, isRTL]);

  if (!visible || !track) return null;

  const handleCloseImmediate = () => {
    reqIdRef.current += 1;
    cancelRef.current?.();
    cancelRef.current = null;
    setDownloadingId(null);
    setProgress(0);
    setLoading(false);
    onClose();
  };

  const bg = isDark ? '#16161C' : '#FFFFFF';
  const cardBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)';
  const textPrimary = isDark ? '#FFFFFF' : '#111111';
  const textSub = isDark ? 'rgba(255,255,255,0.62)' : 'rgba(0,0,0,0.58)';

  let bodyContent: React.ReactNode = null;
  try {
    const audioFormats = formats.filter((f) => f.kind === 'audio');
    const videoFormats = formats.filter((f) => f.kind === 'video');

    const handlePickFormat = async (fmt: DownloadFormatOption) => {
      if (downloadingId) return;
      setDownloadingId(fmt.id);
      setProgress(0);
      setWrittenMB(0);
      setTotalMB(fmt.filesize ? fmt.filesize / (1024 * 1024) : 0);
      setSpeedMBs(0);
      setErrorMsg('');
      try {
        cancelRef.current = await startDirectFormatDownload(track, fmt, headers, {
          onProgress: (pct, writtenBytes, totalBytes, spd) => {
            setProgress(pct);
            if (typeof writtenBytes === 'number') setWrittenMB(writtenBytes / (1024 * 1024));
            if (typeof totalBytes === 'number' && totalBytes > 0) setTotalMB(totalBytes / (1024 * 1024));
            if (typeof spd === 'number' && spd > 0) setSpeedMBs(spd);
          },
          onComplete: (saved) => {
            setDownloadingId(null);
            setProgress(1);
            onDownloadComplete(saved, fmt.ext.toUpperCase(), false);
            onClose();
          },
          onCoverSaved,
          onError: (msg) => {
            setDownloadingId(null);
            setProgress(0);
            setErrorMsg(msg);
            onToast(isRTL ? `فشل التنزيل: ${msg}` : `Download failed: ${msg}`);
          },
        });
      } catch (e: any) {
        setDownloadingId(null);
        setProgress(0);
        setErrorMsg(String(e?.message || 'Failed to start download'));
      }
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

    const progressLabel = totalMB > 0
      ? `${writtenMB.toFixed(1)} / ${totalMB.toFixed(1)} MB (${Math.round(progress * 100)}%)${speedMBs > 0 ? ` • ${speedMBs.toFixed(1)} MB/s` : ''}`
      : `${writtenMB.toFixed(1)} MB${speedMBs > 0 ? ` • ${speedMBs.toFixed(1)} MB/s` : ''}`;

    bodyContent = (
      <>
        {alreadyDownloaded ? (
          <TouchableOpacity
            onPress={() => {
              handleCloseImmediate();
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
            <Text style={{ color: textPrimary, fontSize: 14.5, fontWeight: '800', marginBottom: 10, fontVariant: ['tabular-nums'] }}>
              {isRTL ? `جاري التنزيل • ${progressLabel}` : `Downloading • ${progressLabel}`}
            </Text>
            <View style={[styles.progTrack, { backgroundColor: cardBg }]}>
              <View style={[styles.progFill, { width: `${Math.max(4, Math.round(progress * 100))}%`, backgroundColor: accent }]} />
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
                        {isRTL ? 'تنزيل سريع مقسّم + غلاف ووسوم وكلمات تلقائياً' : 'Fast chunked download + auto cover, tags & lyrics'}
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
            <Text style={{ color: '#FF9F0A', fontSize: 12.5, textAlign: 'center', fontWeight: '600' }}>
              {errorMsg}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {errorMsg ? (
                <TouchableOpacity
                  onPress={() => {
                    Clipboard.setString(errorMsg);
                    onToast(isRTL ? 'تم نسخ الخطأ' : 'Error copied');
                  }}
                  style={[styles.altBtn, { backgroundColor: cardBg, borderColor: 'transparent', paddingHorizontal: 10 }]}>
                  <Text style={{ color: textSub, fontWeight: '700', fontSize: 12 }}>
                    {isRTL ? 'نسخ الخطأ' : 'Copy Error'}
                  </Text>
                </TouchableOpacity>
              ) : null}
              {ytUrl ? (
                <>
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
                      {isRTL ? 'منزّل خارجي' : 'External'}
                    </Text>
                  </TouchableOpacity>
                </>
              ) : null}
            </View>
          </View>
        )}
      </>
    );
  } catch (renderErr: any) {
    bodyContent = (
      <View style={styles.center}>
        <Text style={{ color: '#FF453A', fontSize: 13, fontWeight: '700', textAlign: 'center' }}>
          {isRTL ? 'حدث خطأ أثناء عرض الصيغ' : `Error: ${String(renderErr?.message || 'Unexpected error')}`}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.overlay, { backgroundColor: 'transparent' }]} pointerEvents="box-none">
      <LiquidGlassLayer isDark={isDark} radius={0} variant="backdrop" />
      <TouchableOpacity style={StyleSheet.absoluteFillObject} activeOpacity={1} onPress={handleCloseImmediate} />
      <SafeAreaView style={[styles.sheet, { backgroundColor: 'transparent', overflow: 'hidden' }]}>
        <LiquidGlassLayer isDark={isDark} radius={26} variant="sheet" topCornersOnly />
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
          <TouchableOpacity onPress={handleCloseImmediate} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={styles.closeBtn}>
            <Text style={{ color: textPrimary, fontSize: 16, fontWeight: '700' }}>✕</Text>
          </TouchableOpacity>
        </View>

        {bodyContent}
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'flex-end',
    zIndex: 9999,
    elevation: 20,
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 20,
    gap: 12,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(150,150,160,0.4)',
    alignSelf: 'center',
    marginBottom: 4,
  },
  header: { alignItems: 'center', gap: 12 },
  title: { fontSize: 16, fontWeight: '800' },
  sub: { fontSize: 12.5, marginTop: 2 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(150,150,160,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { alignItems: 'center', justifyContent: 'center', paddingVertical: 26 },
  sectionLbl: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  fmtRow: { alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, gap: 10 },
  fmtTitle: { fontSize: 14.5, fontWeight: '700' },
  progTrack: { width: '100%', height: 6, borderRadius: 3, overflow: 'hidden' },
  progFill: { height: 6, borderRadius: 3 },
  altBtn: { borderRadius: 14, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
});
