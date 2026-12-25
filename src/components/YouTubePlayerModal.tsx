import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  requireNativeComponent,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  UIManager,
  useWindowDimensions,
  View,
  type ViewProps,
} from 'react-native';
import { cleanTrackTitle, fmtTime, type Track } from '../types';
import { GlowingLyricLine } from './GlowingLyricLine';
import { PauseIcon, PlayIcon } from './PlayerIcons';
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
  track: Track | null;
  expanded: boolean;
  accent: string;
  isRTL: boolean;
  isFavorite: boolean;
  customLyrics?: string;
  onToggleFavorite: () => void;
  onExpand: () => void;
  onCollapse: () => void;
  onClose: () => void;
}

const isArabicLine = (text: string) => /[\u0600-\u06FF]/.test(text);

export const YouTubePlayerModal: React.FC<Props> = ({
  track,
  expanded,
  accent,
  isRTL,
  isFavorite,
  customLyrics,
  onToggleFavorite,
  onExpand,
  onCollapse,
  onClose,
}) => {
  const { width: winW, height: winH } = useWindowDimensions();
  const isPortrait = winH >= winW;
  const isIPad = Platform.OS === 'ios' && (Platform as any).isPad;
  const safeTopPad =
    Platform.OS !== 'ios'
      ? 14
      : isIPad
      ? 34
      : !isPortrait
      ? 16
      : winH >= 852
      ? 62
      : winH >= 812
      ? 52
      : 28;

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isYTPlaying, setIsYTPlaying] = useState(true);
  const [ytError, setYtError] = useState<number | null>(null);
  const [command, setCommand] = useState('');

  // Synced LRCLIB lyrics underneath the official YouTube IFrame Player!
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [syncedLines, setSyncedLines] = useState<LyricLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState('');

  const cmdSeqRef = useRef(0);
  const scrollRef = useRef<ScrollView>(null);
  const lineLayouts = useRef<Record<number, { y: number; h: number }>>({});
  const scrollViewH = useRef(260);
  const lastScrolledIdx = useRef(-1);

  const sendCmd = (cmd: string) => {
    cmdSeqRef.current += 1;
    setCommand(`${cmdSeqRef.current}|${cmd}`);
  };

  useEffect(() => {
    if (!track?.youtubeVideoId) return;
    setCurrentTime(0);
    setDuration(track.duration || 0);
    setIsYTPlaying(true);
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
  }, [track?.id, track?.youtubeVideoId, customLyrics]);

  const activeIdx = useMemo(
    () => findActiveLyricIndex(syncedLines, currentTime),
    [syncedLines, currentTime],
  );

  useEffect(() => {
    if (!expanded || activeIdx < 0 || activeIdx === lastScrolledIdx.current) return;
    const layout = lineLayouts.current[activeIdx];
    if (!layout || !scrollRef.current) return;
    lastScrolledIdx.current = activeIdx;
    const targetY = Math.max(0, layout.y - scrollViewH.current * 0.35 + layout.h * 0.5);
    scrollRef.current.scrollTo({ y: targetY, animated: true });
  }, [activeIdx, expanded]);

  if (!track?.youtubeVideoId) return null;

  const handleCloseStop = () => {
    sendCmd('stop');
    onClose();
  };

  const togglePlayPause = () => {
    if (isYTPlaying) {
      setIsYTPlaying(false);
      sendCmd('pause');
    } else {
      setIsYTPlaying(true);
      sendCmd('play');
    }
  };

  return (
    <View
      style={[
        expanded ? styles.rootFull : styles.miniDock,
        !expanded && { flexDirection: isRTL ? 'row-reverse' : 'row' },
      ]}>
      {/* Slot 0: Top Bar (only rendered when expanded; index 1 stays mounted!) */}
      {expanded ? (
        <View style={[styles.topBar, { paddingTop: safeTopPad, paddingBottom: 12, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <TouchableOpacity onPress={onCollapse} style={styles.circleBtn} accessibilityLabel="Minimize player">
            <Text style={{ color: '#FFF', fontSize: 20, fontWeight: '700', marginTop: -4 }}>⌄</Text>
          </TouchableOpacity>
          <View style={styles.ytBadge}>
            <Text style={styles.ytBadgeTxt}>▶ YouTube Player</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity onPress={onToggleFavorite} style={styles.circleBtn}>
              <Text style={{ fontSize: 19, color: isFavorite ? accent : '#FFF' }}>{isFavorite ? '♥' : '♡'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleCloseStop} style={styles.circleBtn} accessibilityLabel="Close player">
              <Text style={{ fontSize: 18, color: '#FFF', fontWeight: '700', marginTop: -1 }}>×</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* Slot 1: Persistent Visible Official YouTube IFrame Player API (WKWebView) — NEVER unmounts on collapse/expand! */}
      <View style={expanded ? styles.playerWrapFull : styles.playerWrapMini}>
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
              } else if (ev.type === 'state') {
                if (ev.state === 'playing' || ev.state === 'buffering') setIsYTPlaying(true);
                else if (ev.state === 'paused' || ev.state === 'ended') setIsYTPlaying(false);
              } else if (ev.type === 'error') {
                setYtError(Number(ev.code || 0));
              }
            }}
          />
        ) : (
          <View style={styles.fallbackBox}>
            <Text numberOfLines={expanded ? 3 : 2} style={[styles.fallbackTxt, !expanded && { fontSize: 9.5 }]}>
              {expanded
                ? isRTL
                  ? 'يتطلب المشغّل المدمج تحديث نسخة التطبيق إلى v2.2.0.'
                  : 'Built-in YouTube player requires binary v2.2.0.'
                : 'YT'}
            </Text>
            {expanded && (
              <TouchableOpacity
                onPress={() => NativeStorage.openInAppBrowser(`https://music.youtube.com/watch?v=${track.youtubeVideoId}`)}
                style={[styles.openBtn, { backgroundColor: '#FF0033' }]}>
                <Text style={styles.openBtnTxt}>
                  {isRTL ? '▶ فتح في المتصفح المدمج' : '▶ Open in Built-in Browser'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {/* Slot 2: Expanded Metadata + Synced Lyrics OR Compact Mini-Dock Controls */}
      {expanded ? (
        <View style={styles.expandedBody}>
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
        </View>
      ) : (
        <View style={[styles.miniControls, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <TouchableOpacity
            onPress={onExpand}
            activeOpacity={0.75}
            style={{ flex: 1, justifyContent: 'center', alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
            <Text numberOfLines={1} style={styles.miniTitle}>{cleanTrackTitle(track.title)}</Text>
            <Text numberOfLines={1} style={styles.miniSub}>
              {track.artist} · {fmtTime(currentTime)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={togglePlayPause} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={styles.miniBtn}>
            {isYTPlaying ? <PauseIcon size={17} color="#FFFFFF" /> : <PlayIcon size={17} color="#FFFFFF" />}
          </TouchableOpacity>
          <TouchableOpacity onPress={handleCloseStop} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={styles.miniBtn}>
            <Text style={{ color: '#FFFFFF', fontSize: 19, fontWeight: '700', marginTop: -2 }}>×</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  rootFull: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#0A0A0E',
    zIndex: 80,
  },
  miniDock: {
    marginHorizontal: 12,
    marginBottom: 8,
    padding: 6,
    paddingHorizontal: 9,
    borderRadius: 20,
    backgroundColor: 'rgba(28,28,38,0.74)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    borderTopColor: 'rgba(255,255,255,0.34)',
    alignItems: 'center',
    gap: 10,
    zIndex: 40,
    shadowColor: '#000',
    shadowOpacity: 0.42,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  topBar: { alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  circleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.13)',
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,0.26)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ytBadge: {
    backgroundColor: 'rgba(255,0,51,0.16)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 0.9,
    borderColor: 'rgba(255,69,58,0.42)',
  },
  ytBadgeTxt: { color: '#FF5C67', fontSize: 12.5, fontWeight: '800' },
  playerWrapFull: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' },
  playerWrapMini: { width: 104, height: 58, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000', borderWidth: 0.7, borderColor: 'rgba(255,255,255,0.22)' },
  expandedBody: { flex: 1 },
  miniControls: { flex: 1, alignItems: 'center', gap: 6 },
  miniTitle: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' },
  miniSub: { color: 'rgba(255,255,255,0.68)', fontSize: 11.5, marginTop: 1, fontVariant: ['tabular-nums'] },
  miniBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.13)',
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 12, gap: 10 },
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
  lyricNear: { color: 'rgba(255,255,255,0.45)', fontSize: 19 },
  lyricDim: { color: 'rgba(255,255,255,0.24)', fontSize: 18 },
  plainLyrics: { color: '#FFFFFFEE', fontSize: 18, lineHeight: 31, fontWeight: '600' },
  noLyrics: { color: '#777', fontSize: 14, textAlign: 'center', marginTop: 28 },
});
