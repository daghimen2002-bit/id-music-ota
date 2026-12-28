import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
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
import { Artwork } from './Artwork';
import { GlowingLyricLine } from './GlowingLyricLine';
import { PauseIcon, PlayIcon, SeekBack10Icon, SeekForward10Icon } from './PlayerIcons';
import { fetchSyncedLyrics, findActiveLyricIndex, getSavedLyricOffset, saveLyricOffset, type LyricLine } from '../services/lyrics';
import { NativeStorage } from '../services/native';
import { useAppTheme } from '../theme/ThemeContext';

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
  const { colors, isDark } = useAppTheme();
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
  const [smoothTime, setSmoothTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isYTPlaying, setIsYTPlaying] = useState(true);
  const [isYTAdvancing, setIsYTAdvancing] = useState(false);
  const [ytError, setYtError] = useState<number | null>(null);
  const [command, setCommand] = useState('');
  const posterOpacity = useRef(new Animated.Value(1)).current;

  // Synced LRCLIB / Kugou lyrics underneath the official YouTube IFrame Player!
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [syncedLines, setSyncedLines] = useState<LyricLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState('');
  const [lyricOffsetSec, setLyricOffsetSec] = useState(0);

  const cmdSeqRef = useRef(0);
  const scrollRef = useRef<ScrollView>(null);
  const lineLayouts = useRef<Record<number, { y: number; h: number }>>({});
  const scrollViewH = useRef(260);
  const lastScrolledIdx = useRef(-1);
  const seekGuardRef = useRef<{ target: number; until: number }>({ target: 0, until: 0 });
  const seekResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchorRef = useRef({ base: 0, at: Date.now() });
  const userScrolling = useRef(false);
  const resumeScrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleUserScrollStart = () => {
    userScrolling.current = true;
    if (resumeScrollTimer.current) clearTimeout(resumeScrollTimer.current);
  };

  const handleUserScrollEnd = () => {
    if (resumeScrollTimer.current) clearTimeout(resumeScrollTimer.current);
    resumeScrollTimer.current = setTimeout(() => {
      userScrolling.current = false;
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (resumeScrollTimer.current) clearTimeout(resumeScrollTimer.current);
      if (seekResumeTimerRef.current) clearTimeout(seekResumeTimerRef.current);
    };
  }, []);

  const sendCmd = (cmd: string) => {
    cmdSeqRef.current += 1;
    setCommand(`${cmdSeqRef.current}|${cmd}`);
  };

  const fadeOutPoster = () => {
    Animated.timing(posterOpacity, {
      toValue: 0,
      duration: 220,
      useNativeDriver: true,
    }).start();
  };

  useEffect(() => {
    if (!track?.youtubeVideoId) return;
    if (seekResumeTimerRef.current) clearTimeout(seekResumeTimerRef.current);
    posterOpacity.setValue(1);
    setCurrentTime(0);
    setSmoothTime(0);
    anchorRef.current = { base: 0, at: Date.now() };
    setDuration(track.duration || 0);
    setIsYTPlaying(true);
    setIsYTAdvancing(false);
    setYtError(null);
    setLyricOffsetSec(0);
    lineLayouts.current = {};
    lastScrolledIdx.current = -1;

    let alive = true;
    setLoadingLyrics(true);
    setSyncedLines([]);
    setPlainLyrics('');
    getSavedLyricOffset(track)
      .then((off) => {
        if (alive && off) setLyricOffsetSec(off);
      })
      .catch(() => {});
    fetchSyncedLyrics(track, customLyrics || '')
      .then((res) => {
        if (!alive) return;
        setSyncedLines(res.synced);
        setPlainLyrics(res.plain);
        if (typeof res.offsetSec === 'number' && res.offsetSec !== 0) {
          setLyricOffsetSec(res.offsetSec);
        }
      })
      .finally(() => {
        if (alive) setLoadingLyrics(false);
      });
    return () => {
      alive = false;
    };
  }, [track?.id, track?.youtubeVideoId, customLyrics]);

  // Smooth 50ms (20 Hz) interpolation ONLY when YouTube is actively playing (never while buffering/paused/stalled!).
  useEffect(() => {
    if (!expanded || !isYTAdvancing || syncedLines.length === 0) return;
    const iv = setInterval(() => {
      const dt = (Date.now() - anchorRef.current.at) / 1000;
      setSmoothTime(anchorRef.current.base + Math.max(0, Math.min(dt, 0.45)));
    }, 50);
    return () => clearInterval(iv);
  }, [expanded, isYTAdvancing, syncedLines.length]);

  const effectiveLyricTime = Math.max(0, smoothTime + lyricOffsetSec);
  const activeIdx = useMemo(
    () => findActiveLyricIndex(syncedLines, effectiveLyricTime),
    [syncedLines, effectiveLyricTime],
  );

  useEffect(() => {
    if (!expanded || userScrolling.current || activeIdx < 0 || activeIdx === lastScrolledIdx.current) return;
    const layout = lineLayouts.current[activeIdx];
    if (!layout || !scrollRef.current) return;
    lastScrolledIdx.current = activeIdx;
    const targetY = Math.max(0, layout.y - scrollViewH.current * 0.35 + layout.h * 0.5);
    scrollRef.current.scrollTo({ y: targetY, animated: true });
  }, [activeIdx, expanded]);

  if (!track?.youtubeVideoId) return null;

  const handleCloseStop = () => {
    if (seekResumeTimerRef.current) clearTimeout(seekResumeTimerRef.current);
    setIsYTAdvancing(false);
    sendCmd('stop');
    onClose();
  };

  const togglePlayPause = () => {
    if (seekResumeTimerRef.current) clearTimeout(seekResumeTimerRef.current);
    if (isYTPlaying) {
      setIsYTPlaying(false);
      setIsYTAdvancing(false);
      sendCmd('pause');
    } else {
      setIsYTPlaying(true);
      sendCmd('play');
    }
  };

  const seekBy = (deltaSeconds: number) => {
    const maxDur = duration || track.duration || 0;
    const rawTarget = Math.max(0, currentTime + deltaSeconds);
    const targetSec = maxDur > 0 ? Math.min(maxDur, rawTarget) : rawTarget;
    if (seekResumeTimerRef.current) clearTimeout(seekResumeTimerRef.current);
    const wasPlaying = isYTPlaying;
    lastScrolledIdx.current = -1;
    seekGuardRef.current = { target: targetSec, until: Date.now() + 900 };
    anchorRef.current = { base: targetSec, at: Date.now() };
    setCurrentTime(targetSec);
    setSmoothTime(targetSec);
    sendCmd(`seek:${targetSec.toFixed(1)}`);
    if (wasPlaying) {
      seekResumeTimerRef.current = setTimeout(() => {
        sendCmd('play');
      }, 300);
    }
  };

  return (
    <View
      style={[
        expanded
          ? styles.rootFull
          : [
              styles.miniDock,
              {
                backgroundColor: colors.miniBg,
                borderColor: colors.miniBorder,
                borderTopColor: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.92)',
                maxWidth: isIPad || winW >= 768 ? 560 : undefined,
                width: isIPad || winW >= 768 ? '100%' : undefined,
                alignSelf: 'center',
              },
            ],
        !expanded && { flexDirection: isRTL ? 'row-reverse' : 'row' },
      ]}>
      {!expanded && (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFillObject, { backgroundColor: colors.accentTint, borderRadius: 20 }]}
        />
      )}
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
                if (typeof ev.currentTime === 'number') {
                  const guard = seekGuardRef.current;
                  if (Date.now() < guard.until) {
                    if (Math.abs(ev.currentTime - guard.target) <= 2.5) {
                      guard.until = 0;
                      anchorRef.current = { base: ev.currentTime, at: Date.now() };
                      setCurrentTime(ev.currentTime);
                      setSmoothTime(ev.currentTime);
                    }
                  } else {
                    anchorRef.current = { base: ev.currentTime, at: Date.now() };
                    setCurrentTime(ev.currentTime);
                    setSmoothTime(ev.currentTime);
                  }
                }
                if (typeof ev.duration === 'number' && ev.duration > 0) setDuration(ev.duration);
              } else if (ev.type === 'state') {
                if (ev.state === 'playing') {
                  setIsYTPlaying(true);
                  setIsYTAdvancing(true);
                  fadeOutPoster();
                } else if (ev.state === 'buffering') {
                  setIsYTPlaying(true);
                  setIsYTAdvancing(false);
                } else if (ev.state === 'paused' || ev.state === 'ended') {
                  setIsYTPlaying(false);
                  setIsYTAdvancing(false);
                }
              } else if (ev.type === 'error') {
                setIsYTAdvancing(false);
                setYtError(Number(ev.code || 0));
                fadeOutPoster();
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
        {IDYouTubeNative && (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFillObject, { opacity: posterOpacity, backgroundColor: '#0A0A0E', alignItems: 'center', justifyContent: 'center' }]}>
            <Artwork
              uri={track.artworkURL}
              width={expanded ? winW : 104}
              height={expanded ? Math.round((winW * 9) / 16) : 58}
              radius={expanded ? 0 : 12}
              accent={accent}
              iconSize={expanded ? 42 : 20}
            />
          </Animated.View>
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
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, direction: 'ltr' }}>
              <TouchableOpacity
                onPress={() => seekBy(-10)}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                accessibilityLabel="Seek backward 10 seconds"
                style={styles.miniBtn}>
                <SeekBack10Icon size={20} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={togglePlayPause}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                accessibilityLabel={isYTPlaying ? 'Pause' : 'Play'}
                style={[styles.miniBtn, { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.20)' }]}>
                {isYTPlaying ? <PauseIcon size={18} color="#FFFFFF" /> : <PlayIcon size={18} color="#FFFFFF" />}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => seekBy(10)}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                accessibilityLabel="Seek forward 10 seconds"
                style={styles.miniBtn}>
                <SeekForward10Icon size={20} color="#FFFFFF" />
              </TouchableOpacity>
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
            <View style={[styles.lyricsHeadRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <Text style={[styles.lyricsHead, { textAlign: isRTL ? 'right' : 'left' }]}>
                {syncedLines.length > 0
                  ? isRTL ? '● كلمات متزامنة' : '● Synced Lyrics'
                  : loadingLyrics
                  ? isRTL ? 'جاري جلب الكلمات...' : 'Fetching lyrics...'
                  : isRTL ? 'الكلمات' : 'Lyrics'}
              </Text>
              {syncedLines.length > 0 && (
                <View style={styles.syncCtrlRow}>
                  <TouchableOpacity
                    onPress={() =>
                      setLyricOffsetSec((v) => {
                        const next = Math.max(-10, Number((v - 0.5).toFixed(1)));
                        saveLyricOffset(track, next).catch(() => {});
                        return next;
                      })
                    }
                    hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                    style={styles.syncStepBtn}>
                    <Text style={styles.syncStepTxt}>−</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      setLyricOffsetSec(0);
                      saveLyricOffset(track, 0).catch(() => {});
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}>
                    <Text style={styles.syncValTxt}>
                      {lyricOffsetSec > 0 ? `+${lyricOffsetSec.toFixed(1)}s` : `${lyricOffsetSec.toFixed(1)}s`}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      setLyricOffsetSec((v) => {
                        const next = Math.min(10, Number((v + 0.5).toFixed(1)));
                        saveLyricOffset(track, next).catch(() => {});
                        return next;
                      })
                    }
                    hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                    style={styles.syncStepBtn}>
                    <Text style={styles.syncStepTxt}>+</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
            {loadingLyrics && syncedLines.length === 0 && !plainLyrics ? (
              <ActivityIndicator color="#FFF" style={{ marginTop: 24 }} />
            ) : syncedLines.length > 0 ? (
              <ScrollView
                ref={scrollRef}
                keyboardShouldPersistTaps="handled"
                onLayout={(e) => { scrollViewH.current = e.nativeEvent.layout.height; }}
                onScrollBeginDrag={handleUserScrollStart}
                onScrollEndDrag={handleUserScrollEnd}
                onMomentumScrollEnd={handleUserScrollEnd}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingVertical: 14, paddingBottom: 100, gap: 14 }}>
                {syncedLines.map((line, i) => {
                  const isActive = i === activeIdx;
                  const isNear = Math.abs(i - activeIdx) === 1;
                  const rtlLine = isArabicLine(line.text);
                  return (
                    <TouchableOpacity
                      key={`${i}-${line.timeSec}`}
                      hitSlop={{ top: 4, bottom: 4, left: 8, right: 8 }}
                      onLayout={(e) => {
                        lineLayouts.current[i] = { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height };
                      }}
                      onPress={() => {
                        const targetSec = Math.max(0, line.timeSec - lyricOffsetSec);
                        userScrolling.current = false;
                        if (seekResumeTimerRef.current) clearTimeout(seekResumeTimerRef.current);
                        const wasPlaying = isYTPlaying;
                        lastScrolledIdx.current = -1;
                        seekGuardRef.current = { target: targetSec, until: Date.now() + 900 };
                        anchorRef.current = { base: targetSec, at: Date.now() };
                        setCurrentTime(targetSec);
                        setSmoothTime(targetSec);
                        sendCmd(`seek:${targetSec.toFixed(1)}`);
                        if (wasPlaying) {
                          seekResumeTimerRef.current = setTimeout(() => {
                            sendCmd('play');
                          }, 350);
                        }
                      }}>
                      {isActive ? (
                        <GlowingLyricLine
                          text={line.text}
                          startSec={line.timeSec}
                          endSec={syncedLines[i + 1]?.timeSec ?? (duration || track.duration || line.timeSec + 4)}
                          currentTime={effectiveLyricTime}
                          isRTL={rtlLine}
                          fontSize={23}
                          lineHeight={35}
                          words={line.words}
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
                {isRTL ? 'لا تتوفر كلمات مطابقة لهذه الأغنية.' : 'No matching lyrics found for this track.'}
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
            <Text numberOfLines={1} style={[styles.miniTitle, { color: colors.text }]}>{cleanTrackTitle(track.title)}</Text>
            <Text numberOfLines={1} style={[styles.miniSub, { color: colors.textSecondary }]}>
              {track.artist} · {fmtTime(currentTime)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={togglePlayPause} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={[styles.miniBtn, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {isYTPlaying ? <PauseIcon size={17} color={colors.text} /> : <PlayIcon size={17} color={colors.text} />}
          </TouchableOpacity>
          <TouchableOpacity onPress={handleCloseStop} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={[styles.miniBtn, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={{ color: colors.text, fontSize: 19, fontWeight: '700', marginTop: -2 }}>×</Text>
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
  lyricsHeadRow: { alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 8 },
  lyricsHead: { color: 'rgba(255,255,255,0.72)', fontSize: 12.5, fontWeight: '700' },
  syncCtrlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 16,
    paddingHorizontal: 4,
    paddingVertical: 2,
    gap: 2,
  },
  syncStepBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  syncStepTxt: { color: '#FFF', fontSize: 15, fontWeight: '800', lineHeight: 17 },
  syncValTxt: { color: '#FFFFFFEE', fontSize: 11, fontWeight: '700', minWidth: 34, textAlign: 'center', fontVariant: ['tabular-nums'] },
  lyricLine: { fontWeight: '800', lineHeight: 33 },
  lyricNear: { color: 'rgba(255,255,255,0.45)', fontSize: 19 },
  lyricDim: { color: 'rgba(255,255,255,0.24)', fontSize: 18 },
  plainLyrics: { color: '#FFFFFFEE', fontSize: 18, lineHeight: 31, fontWeight: '600' },
  noLyrics: { color: '#777', fontSize: 14, textAlign: 'center', marginTop: 28 },
});
