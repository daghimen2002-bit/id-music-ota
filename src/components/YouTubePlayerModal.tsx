import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  requireNativeComponent,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  UIManager,
  View,
  type ViewProps,
} from 'react-native';
import { cleanTrackTitle, fmtTime, type Track } from '../types';
import { GlowingLyricLine } from './GlowingLyricLine';
import { fetchSyncedLyrics, findActiveLyricIndex, type LyricLine } from '../services/lyrics';
import { NativeStorage } from '../services/native';

interface IDYTProps extends ViewProps {
  videoId: string;
  command?: string;
  onYTEvent?: (e: { nativeEvent: any }) => void;
}

const hasNativeYT = Boolean(UIManager.getViewManagerConfig?.('IDYouTubeView'));
const IDYouTubeNative = hasNativeYT ? requireNativeComponent<IDYTProps>('IDYouTubeView') : null;

interface Props {
  visible: boolean;
  track: Track | null;
  accent: string;
  isRTL: boolean;
  isFavorite: boolean;
  customLyrics?: string;
  onToggleFavorite: () => void;
  onClose: () => void;
}

const isArabicLine = (text: string) => /[\u0600-\u06FF]/.test(text);

export const YouTubePlayerModal: React.FC<Props> = ({
  visible,
  track,
  accent,
  isRTL,
  isFavorite,
  customLyrics,
  onToggleFavorite,
  onClose,
}) => {
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [ytError, setYtError] = useState<number | null>(null);
  const [cmdSeq, setCmdSeq] = useState(0);
  const [command, setCommand] = useState('');

  // Synced LRCLIB lyrics underneath the official YouTube IFrame Player!
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [syncedLines, setSyncedLines] = useState<LyricLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState('');

  const scrollRef = useRef<ScrollView>(null);
  const lineLayouts = useRef<Record<number, { y: number; h: number }>>({});
  const scrollViewH = useRef(260);
  const lastScrolledIdx = useRef(-1);

  const sendCmd = (cmd: string) => {
    setCmdSeq((s) => {
      const next = s + 1;
      setCommand(`${next}|${cmd}`);
      return next;
    });
  };

  useEffect(() => {
    if (!track?.youtubeVideoId || !visible) return;
    setCurrentTime(0);
    setDuration(track.duration || 0);
    setYtError(null);
    lineLayouts.current = {};
    lastScrolledIdx.current = -1;

    let alive = true;
    setLoadingLyrics(true);
    setSyncedLines([]);
    setPlainLyrics('');
    fetchSyncedLyrics(track, customLyrics || '')
      .then((res) => {
        if (!alive) return;
        setSyncedLines(res.synced);
        setPlainLyrics(res.plain);
      })
      .finally(() => {
        if (alive) setLoadingLyrics(false);
      });
    return () => {
      alive = false;
    };
  }, [track?.id, track?.youtubeVideoId, visible, customLyrics]);

  const activeIdx = useMemo(
    () => findActiveLyricIndex(syncedLines, currentTime),
    [syncedLines, currentTime],
  );

  useEffect(() => {
    if (!visible || activeIdx < 0 || activeIdx === lastScrolledIdx.current) return;
    const layout = lineLayouts.current[activeIdx];
    if (!layout || !scrollRef.current) return;
    lastScrolledIdx.current = activeIdx;
    const targetY = Math.max(0, layout.y - scrollViewH.current * 0.35 + layout.h * 0.5);
    scrollRef.current.scrollTo({ y: targetY, animated: true });
  }, [activeIdx, visible]);

  if (!track?.youtubeVideoId) return null;

  const handleClose = () => {
    sendCmd('stop');
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={handleClose}>
      <SafeAreaView style={styles.root}>
        {/* Top Bar */}
        <View style={[styles.topBar, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <TouchableOpacity onPress={handleClose} style={styles.circleBtn}>
            <Text style={{ color: '#FFF', fontSize: 20, fontWeight: '700', marginTop: -4 }}>⌄</Text>
          </TouchableOpacity>
          <View style={styles.ytBadge}>
            <Text style={styles.ytBadgeTxt}>▶ YouTube Player</Text>
          </View>
          <TouchableOpacity onPress={onToggleFavorite} style={styles.circleBtn}>
            <Text style={{ fontSize: 19, color: isFavorite ? accent : '#FFF' }}>{isFavorite ? '♥' : '♡'}</Text>
          </TouchableOpacity>
        </View>

        {/* Visible Official YouTube IFrame Player API (WKWebView) */}
        <View style={styles.playerWrap}>
          {IDYouTubeNative ? (
            <IDYouTubeNative
              style={StyleSheet.absoluteFillObject}
              videoId={track.youtubeVideoId}
              command={command}
              onYTEvent={(e) => {
                const ev = e?.nativeEvent;
                if (!ev) return;
                if (ev.type === 'progress') {
                  if (typeof ev.currentTime === 'number') setCurrentTime(ev.currentTime);
                  if (typeof ev.duration === 'number' && ev.duration > 0) setDuration(ev.duration);
                } else if (ev.type === 'error') {
                  setYtError(Number(ev.code || 0));
                }
              }}
            />
          ) : (
            <View style={styles.fallbackBox}>
              <Text style={styles.fallbackTxt}>
                {isRTL
                  ? 'يتطلب المشغّل المدمج تحديث نسخة التطبيق إلى v2.2.0.'
                  : 'Built-in YouTube player requires binary v2.2.0.'}
              </Text>
              <TouchableOpacity
                onPress={() => NativeStorage.openInAppBrowser(`https://music.youtube.com/watch?v=${track.youtubeVideoId}`)}
                style={[styles.openBtn, { backgroundColor: '#FF0033' }]}>
                <Text style={styles.openBtnTxt}>
                  {isRTL ? '▶ فتح في المتصفح المدمج' : '▶ Open in Built-in Browser'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Title & Time */}
        <View style={[styles.metaRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
            <Text numberOfLines={1} style={styles.title}>{cleanTrackTitle(track.title)}</Text>
            <Text numberOfLines={1} style={styles.sub}>
              {track.artist} · {fmtTime(currentTime)} / {fmtTime(duration || track.duration || 0)}
            </Text>
          </View>
        </View>

        {ytError !== null && (
          <View style={styles.errCard}>
            <Text style={styles.errTxt}>
              {isRTL
                ? `صاحب المقطع عطّل التضمين الخارجي (رمز ${ytError}).`
                : `Embedding disabled by uploader (code ${ytError}).`}
            </Text>
            <TouchableOpacity
              onPress={() => NativeStorage.openInAppBrowser(`https://music.youtube.com/watch?v=${track.youtubeVideoId}`)}
              style={[styles.openBtn, { backgroundColor: '#FF0033' }]}>
              <Text style={styles.openBtnTxt}>
                {isRTL ? '▶ فتح المقطع داخل التطبيق' : '▶ Open Watch Page In-App'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Synced Glowing White Lyrics Underneath! */}
        <View style={styles.lyricsWrap}>
          <Text style={[styles.lyricsHead, { textAlign: isRTL ? 'right' : 'left' }]}>
            {syncedLines.length > 0
              ? isRTL ? '● كلمات متزامنة' : '● Synced Lyrics'
              : loadingLyrics
              ? isRTL ? 'جاري جلب الكلمات...' : 'Fetching lyrics...'
              : isRTL ? 'الكلمات' : 'Lyrics'}
          </Text>
          {loadingLyrics && syncedLines.length === 0 && !plainLyrics ? (
            <ActivityIndicator color="#FFF" style={{ marginTop: 24 }} />
          ) : syncedLines.length > 0 ? (
            <ScrollView
              ref={scrollRef}
              onLayout={(e) => { scrollViewH.current = e.nativeEvent.layout.height; }}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingVertical: 14, paddingBottom: 100, gap: 14 }}>
              {syncedLines.map((line, i) => {
                const isActive = i === activeIdx;
                const isNear = Math.abs(i - activeIdx) === 1;
                const rtlLine = isArabicLine(line.text);
                return (
                  <TouchableOpacity
                    key={`${i}-${line.timeSec}`}
                    onLayout={(e) => {
                      lineLayouts.current[i] = { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height };
                    }}
                    onPress={() => sendCmd(`seek:${line.timeSec.toFixed(1)}`)}>
                    {isActive ? (
                      <GlowingLyricLine
                        text={line.text}
                        startSec={line.timeSec}
                        endSec={syncedLines[i + 1]?.timeSec ?? (duration || track.duration || line.timeSec + 4)}
                        currentTime={currentTime}
                        isRTL={rtlLine}
                        fontSize={23}
                        lineHeight={35}
                      />
                    ) : (
                      <Text
                        style={[
                          styles.lyricLine,
                          { textAlign: rtlLine ? 'right' : 'left' },
                          isNear ? styles.lyricNear : styles.lyricDim,
                        ]}>
                        {line.text}
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : plainLyrics ? (
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
              <Text style={[styles.plainLyrics, { textAlign: isArabicLine(plainLyrics) ? 'right' : 'left' }]}>
                {plainLyrics}
              </Text>
            </ScrollView>
          ) : (
            <Text style={styles.noLyrics}>
              {isRTL ? 'لا تتوفر كلمات تلقائية لهذا المقطع.' : 'No auto lyrics found for this video.'}
            </Text>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A0A0E' },
  topBar: { alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  circleBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  ytBadge: { backgroundColor: '#2A1014', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#FF003366' },
  ytBadgeTxt: { color: '#FF453A', fontSize: 12.5, fontWeight: '800' },
  playerWrap: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' },
  fallbackBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 12 },
  fallbackTxt: { color: '#DDD', fontSize: 14, textAlign: 'center' },
  openBtn: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 },
  openBtnTxt: { color: '#FFF', fontWeight: '700', fontSize: 13.5 },
  metaRow: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 8, alignItems: 'center' },
  title: { color: '#FFF', fontSize: 19, fontWeight: '800' },
  sub: { color: '#AAA', fontSize: 12.5, marginTop: 2, fontVariant: ['tabular-nums'] },
  errCard: { marginHorizontal: 18, marginBottom: 8, padding: 12, backgroundColor: '#261416', borderRadius: 12, alignItems: 'center', gap: 8 },
  errTxt: { color: '#FF99A2', fontSize: 12.5, textAlign: 'center' },
  lyricsWrap: { flex: 1, paddingHorizontal: 18, paddingTop: 6 },
  lyricsHead: { color: 'rgba(255,255,255,0.72)', fontSize: 12.5, fontWeight: '700', marginBottom: 6 },
  lyricLine: { fontWeight: '800', lineHeight: 33 },
  lyricActive: {
    color: '#FFFFFF',
    fontSize: 23,
    lineHeight: 35,
    textShadowColor: 'rgba(255,255,255,0.75)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 14,
  },
  lyricNear: { color: 'rgba(255,255,255,0.45)', fontSize: 19 },
  lyricDim: { color: 'rgba(255,255,255,0.24)', fontSize: 18 },
  plainLyrics: { color: '#FFFFFFEE', fontSize: 18, lineHeight: 31, fontWeight: '600' },
  noLyrics: { color: '#777', fontSize: 14, textAlign: 'center', marginTop: 28 },
});
