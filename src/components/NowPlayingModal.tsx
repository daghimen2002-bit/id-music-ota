import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Easing,
  FlatList,
  Image,
  InputAccessoryView,
  InteractionManager,
  Keyboard,
  PanResponder,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { Artwork } from './Artwork';
import { LiquidGlassLayer } from './LiquidGlass';
import { LiveEqOverlay } from './LiveEqOverlay';
import { MarqueeText } from './MarqueeText';
import { IOS_PRESS_SPRING, IOS_SCREEN_SPRING, IOS_SHEET_SPRING, iosSpring } from '../utils/iosPhysics';
import { setActiveLyricTimestamps } from '../services/audioEnergy';
import { GlowingLyricLine } from './GlowingLyricLine';
import { GeminiLyricsModal } from './GeminiLyricsModal';
import { LyricsShareModal } from './LyricsShareModal';
import {
  FullScreenSvgIcon,
  GlobeSvgIcon,
  LyricsBubbleSvgIcon,
  QueueListSvgIcon,
  RepeatSvgIcon,
  ShuffleSvgIcon,
  VolumeHighSvgIcon,
  VolumeLowSvgIcon,
  WaveformSvgIcon,
} from './SettingsIcons';
import {
  DownloadTrayIcon,
  HapticsWaveIcon,
  HeartVectorIcon,
  MoreDotsIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  SeekBack10Icon,
  SeekForward10Icon,
  SleepMoonIcon,
  TrashIcon,
} from './PlayerIcons';
import { cleanTrackTitle, fmtTime, getTrackVideoThumbUri, isCleanArtworkURL, type RepeatMode, type Track } from '../types';
import { autoSyncLyricsWithGemini } from '../services/autoSyncLyrics';
import { getAutoSyncEnabled, loadGeminiApiKey, transcribeTrackLyricsWithGemini } from '../services/geminiLyrics';
import { extractTempYouTubeAudioForGemini } from '../services/directDownloader';
import { autoFetchLyricsCascade, cleanLyricsText, clearTrackNotFound, findActiveLyricIndex, findCachedLyricsForTrack, isTrackMarkedNotFound, listenAndGetLyrics, parseLRC, saveLyricOffset, saveSyncedOrCustomLyricsToCache, searchLRCLIBManual, type LRCLIBSearchCandidate, type LyricLine, type LyricWord, type LyricsResult } from '../services/lyrics';
import { getPlaybackTime, subscribePlaybackTime } from '../services/playbackProgress';
import { getCachedDominantColors, peekCachedDominantColors } from '../utils/dominantColorCache';
import { getContrastTextColor } from '../theme/ThemeContext';
import LinearGradient from 'react-native-linear-gradient';
import {
  IDBlurView,
  IDRoutePickerView,
  IDVolumeSliderView,
  NativeAudioTools,
  NativeDevice,
  NativeFileSystem,
  NativeHaptics,
  NativeVideoCover,
} from '../services/nativeV3';

interface Props {
  visible: boolean;
  track: Track | null;
  queue: Track[];
  currentIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime?: number;
  duration: number;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  playbackSpeed: number;
  isFavorite: boolean;
  isDownloaded: boolean;
  hapticsEnabled: boolean;
  hapticsIntensity?: 'light' | 'medium' | 'strong';
  supportsHaptics: boolean;
  hapticsState?: 'idle' | 'analyzing' | 'synced' | 'apple';
  outputLatency?: number;
  audioDebug?: string;
  lyrics: string;
  accent: string;
  isRTL: boolean;
  s: Record<string, string>;
  onClose: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (sec: number, autoPlay?: boolean) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSetRepeatMode?: (mode: RepeatMode) => void;
  onToggleFavorite: () => void;
  onToggleHaptics: () => void;
  onChangeHapticsIntensity?: (level: 'light' | 'medium' | 'strong') => void;
  onChangeSpeed: (rate: number) => void;
  onDownload: () => void;
  onSelectTrack: (t: Track) => void;
  onClearQueue: () => void;
  onMoveQueueItem?: (fromIdx: number, toIdx: number) => void;
  onRemoveQueueItem?: (idx: number) => void;
  onSaveLyrics: (text: string, targetTrackId?: string) => void;
  onDeleteLyrics?: (targetTrackId?: string) => void;
  onSaveIdentifiedTrack?: (track: Track, info: { title: string; artist: string; coverUrl?: string | null }) => void;
  onSetSleep: (min: number) => void;
  sleepMinLeft: number;
  onOpenVideo?: (track: Track) => void;
  onOpenGeminiSettings?: () => void;
  lyricsIndexRev?: number;
}

const isArabicLine = (text: string) => /[\u0600-\u06FF]/.test(text);

interface AmbientBackgroundProps {
  artworkURL?: string;
  domColors: { primary: string; secondary: string; background: string } | null;
  accent: string;
  ambientFade: Animated.Value;
  ambientDrift1: Animated.Value;
  ambientDrift2: Animated.Value;
  winH: number;
  winW: number;
}

const AmbientBackground: React.FC<AmbientBackgroundProps> = React.memo(({
  artworkURL,
  domColors,
  accent,
  ambientFade,
  ambientDrift1,
  ambientDrift2,
  winH,
  winW,
}) => {
  return (
    <>
      {isCleanArtworkURL(artworkURL) && (
        <Animated.View style={[StyleSheet.absoluteFillObject, { opacity: ambientFade }]} pointerEvents="none">
          <View
            style={StyleSheet.absoluteFillObject}
            shouldRasterizeIOS
            renderToHardwareTextureAndroid>
            <Image
              source={{ uri: artworkURL }}
              style={[StyleSheet.absoluteFillObject, { transform: [{ scale: 1.18 }] }]}
              blurRadius={60}
              resizeMode="cover"
            />
          </View>
        </Animated.View>
      )}
      <LinearGradient
        colors={
          domColors
            ? [domColors.primary + 'AA', domColors.secondary + 'DD', domColors.background + 'F5']
            : ['rgba(18,18,26,0.52)', 'rgba(8,8,14,0.72)', 'rgba(6,6,12,0.88)']
        }
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFillObject}
        pointerEvents="none"
      />
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: winH * 0.38,
          left: -winW * 0.15,
          width: winW * 0.9,
          height: winW * 0.9,
          borderRadius: winW * 0.45,
          backgroundColor: (domColors?.primary || accent) + '30',
          transform: [
            { translateX: ambientDrift1.interpolate({ inputRange: [0, 1], outputRange: [-22, 34] }) },
            { translateY: ambientDrift1.interpolate({ inputRange: [0, 1], outputRange: [-14, 24] }) },
            { scale: ambientDrift1.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.12] }) },
            { rotate: ambientDrift1.interpolate({ inputRange: [0, 1], outputRange: ['-14deg', '16deg'] }) },
          ],
          opacity: ambientDrift1.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.55, 0.88, 0.55] }),
        }}
      />
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          bottom: -winW * 0.18,
          right: -winW * 0.18,
          width: winW * 0.85,
          height: winW * 0.85,
          borderRadius: winW * 0.425,
          backgroundColor: (domColors?.secondary || accent) + '2A',
          transform: [
            { translateX: ambientDrift2.interpolate({ inputRange: [0, 1], outputRange: [24, -28] }) },
            { translateY: ambientDrift2.interpolate({ inputRange: [0, 1], outputRange: [18, -22] }) },
            { scale: ambientDrift2.interpolate({ inputRange: [0, 1], outputRange: [1.08, 0.90] }) },
            { rotate: ambientDrift2.interpolate({ inputRange: [0, 1], outputRange: ['18deg', '-14deg'] }) },
          ],
          opacity: ambientDrift2.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.5, 0.82, 0.5] }),
        }}
      />
      <View style={styles.scrim} pointerEvents="none" />
    </>
  );
});

interface PlayerScrubberProps {
  visible: boolean;
  propCurrentTime?: number;
  total: number;
  isBuffering: boolean;
  playbackSpeed: number;
  sleepMinLeft: number;
  isRTL: boolean;
  onSeek: (sec: number, autoPlay?: boolean) => void;
  onHapticTap: (kind?: 'light' | 'medium' | 'selection') => void;
}

const PlayerScrubber: React.FC<PlayerScrubberProps> = React.memo(({
  visible,
  propCurrentTime,
  total,
  isBuffering,
  playbackSpeed,
  sleepMinLeft,
  isRTL,
  onSeek,
  onHapticTap,
}) => {
  const [liveTime, setLiveTime] = useState(() => propCurrentTime ?? getPlaybackTime());
  const [barWidth, setBarWidth] = useState(300);
  const [scrubPreview, setScrubPreview] = useState<number | null>(null);
  const scrubTargetRef = useRef<number | null>(null);
  const barOriginXRef = useRef<number>(0);
  const scrubThickAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!visible) return;
    setLiveTime(getPlaybackTime());
    return subscribePlaybackTime(setLiveTime);
  }, [visible]);

  const currentTime = propCurrentTime !== undefined ? propCurrentTime : liveTime;
  const shownTime = scrubPreview !== null ? scrubPreview : currentTime;
  const pct = Math.min(Math.max(shownTime / total, 0), 1);

  const computeScrubSecFromX = (x: number): number => {
    const ratio = Math.min(Math.max(x / Math.max(barWidth, 1), 0), 1);
    return ratio * total;
  };

  const handleScrubGrant = (e: any) => {
    onHapticTap('light');
    Animated.spring(scrubThickAnim, {
      toValue: 1.85,
      damping: 18,
      stiffness: 320,
      mass: 0.6,
      useNativeDriver: true,
    }).start();
    const locX = Number(e?.nativeEvent?.locationX ?? 0);
    const pageX = Number(e?.nativeEvent?.pageX ?? locX);
    barOriginXRef.current = pageX - locX;
    const targetSec = computeScrubSecFromX(locX);
    scrubTargetRef.current = targetSec;
    setScrubPreview(targetSec);
  };

  const handleScrubMove = (e: any) => {
    const pageX = Number(e?.nativeEvent?.pageX);
    const x = Number.isFinite(pageX)
      ? pageX - barOriginXRef.current
      : Number(e?.nativeEvent?.locationX ?? 0);
    const targetSec = computeScrubSecFromX(x);
    scrubTargetRef.current = targetSec;
    setScrubPreview(targetSec);
  };

  const handleScrubCommit = (e: any) => {
    Animated.spring(scrubThickAnim, {
      toValue: 1,
      damping: 18,
      stiffness: 280,
      mass: 0.6,
      useNativeDriver: true,
    }).start();
    const pageX = Number(e?.nativeEvent?.pageX);
    const fallbackX = Number.isFinite(pageX)
      ? pageX - barOriginXRef.current
      : Number(e?.nativeEvent?.locationX ?? 0);
    const targetSec = scrubTargetRef.current !== null ? scrubTargetRef.current : computeScrubSecFromX(fallbackX);
    scrubTargetRef.current = null;
    setScrubPreview(null);
    onSeek(targetSec, false);
  };

  return (
    <View style={styles.scrubWrap}>
      <View
        hitSlop={{ top: 8, bottom: 8, left: 0, right: 0 }}
        onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={handleScrubGrant}
        onResponderMove={handleScrubMove}
        onResponderRelease={handleScrubCommit}
        onResponderTerminate={handleScrubCommit}
        style={styles.barTouch}>
        <Animated.View
          style={[styles.barTrack, { transform: [{ scaleY: scrubThickAnim }] }]}
          pointerEvents="none">
          <View style={[styles.barFill, { width: `${pct * 100}%`, backgroundColor: '#FFF' }]} />
        </Animated.View>
      </View>
      <View style={[styles.timeRow, { direction: 'ltr' }]}>
        <Text style={styles.timeTxt}>{fmtTime(shownTime)}</Text>
        <Text style={styles.timeTxt}>
          {isBuffering
            ? (isRTL ? 'جاري التحميل...' : 'Buffering')
            : playbackSpeed !== 1
            ? `${playbackSpeed}×`
            : sleepMinLeft > 0
            ? (isRTL ? `${sleepMinLeft}د` : `${sleepMinLeft}m`)
            : ''}
        </Text>
        <Text style={styles.timeTxt}>-{fmtTime(Math.max(0, total - shownTime))}</Text>
      </View>
    </View>
  );
});

interface ActiveLyricRowProps {
  text: string;
  startSec: number;
  endSec: number;
  propCurrentTime?: number;
  isPlaying: boolean;
  isBuffering: boolean;
  playbackSpeed: number;
  outputLatency: number;
  lyricOffsetSec: number;
  isRTL: boolean;
  words?: LyricWord[];
  scaleAnim: Animated.Value;
}

const ActiveLyricRow: React.FC<ActiveLyricRowProps> = React.memo(({
  text,
  startSec,
  endSec,
  propCurrentTime,
  isPlaying,
  isBuffering,
  playbackSpeed,
  outputLatency,
  lyricOffsetSec,
  isRTL,
  words,
  scaleAnim,
}) => {
  const [smoothTime, setSmoothTime] = useState(() => propCurrentTime ?? getPlaybackTime());
  const anchorRef = useRef({ base: propCurrentTime ?? getPlaybackTime(), at: Date.now() });

  useEffect(() => {
    if (propCurrentTime !== undefined) {
      anchorRef.current = { base: propCurrentTime, at: Date.now() };
      setSmoothTime(propCurrentTime);
      return;
    }
    const init = getPlaybackTime();
    anchorRef.current = { base: init, at: Date.now() };
    setSmoothTime(init);
    return subscribePlaybackTime((t) => {
      anchorRef.current = { base: t, at: Date.now() };
      setSmoothTime(t);
    });
  }, [propCurrentTime]);

  const lastWordIdxRef = useRef(-2);
  useEffect(() => {
    if (!isPlaying || isBuffering || propCurrentTime !== undefined) return;
    const iv = setInterval(() => {
      const dt = (Date.now() - anchorRef.current.at) / 1000;
      const next = anchorRef.current.base + Math.max(0, Math.min(dt, 0.35)) * playbackSpeed;
      const eff = Math.max(0, next - outputLatency + lyricOffsetSec);
      let wIdx = -1;
      if (Array.isArray(words) && words.length > 0) {
        for (let i = 0; i < words.length; i++) {
          if (eff >= words[i].timeSec) wIdx = i;
          else break;
        }
      } else {
        const span = Math.max(0.4, endSec - startSec);
        wIdx = Math.floor(Math.max(0, Math.min(1, (eff - startSec) / span)) * 12);
      }
      if (wIdx !== lastWordIdxRef.current) {
        lastWordIdxRef.current = wIdx;
        setSmoothTime(next);
      }
    }, 80);
    return () => clearInterval(iv);
  }, [isPlaying, isBuffering, playbackSpeed, propCurrentTime, outputLatency, lyricOffsetSec, words, startSec, endSec]);

  const effectiveLyricTime = Math.max(0, smoothTime - outputLatency + lyricOffsetSec);

  return (
    <Animated.View
      style={{
        opacity: scaleAnim.interpolate({ inputRange: [1, 1.03], outputRange: [0.82, 1], extrapolate: 'clamp' }),
        transform: [{ scale: scaleAnim }],
      }}>
      <GlowingLyricLine
        text={text}
        startSec={startSec}
        endSec={endSec}
        currentTime={effectiveLyricTime}
        isRTL={isRTL}
        fontSize={26}
        lineHeight={39}
        words={words}
      />
    </Animated.View>
  );
});

interface LyricRowProps {
  line: LyricLine;
  index: number;
  isActive: boolean;
  isNear: boolean;
  endSec: number;
  propCurrentTime?: number;
  isPlaying: boolean;
  isBuffering: boolean;
  playbackSpeed: number;
  outputLatency: number;
  lyricOffsetSec: number;
  scaleAnim: Animated.Value;
  onPressRow: (i: number, timeSec: number) => void;
  onRowLayout: (i: number, h: number) => void;
}

// Memoised row: only re-renders when its own active/near state or line data changes
const LyricRow: React.FC<LyricRowProps> = React.memo(
  ({
    line, index, isActive, isNear, endSec, propCurrentTime, isPlaying, isBuffering,
    playbackSpeed, outputLatency, lyricOffsetSec, scaleAnim, onPressRow, onRowLayout,
  }) => {
    const rtlLine = isArabicLine(line.text);
    return (
      <TouchableOpacity
        activeOpacity={0.75}
        hitSlop={{ top: 4, bottom: 4, left: 8, right: 8 }}
        onLayout={(e) => onRowLayout(index, e.nativeEvent.layout.height)}
        onPress={() => onPressRow(index, line.timeSec)}
        style={styles.lyricRow}>
        {isActive ? (
          <ActiveLyricRow
            text={line.text}
            startSec={line.timeSec}
            endSec={endSec}
            propCurrentTime={propCurrentTime}
            isPlaying={isPlaying}
            isBuffering={isBuffering}
            playbackSpeed={playbackSpeed}
            outputLatency={outputLatency}
            lyricOffsetSec={lyricOffsetSec}
            isRTL={rtlLine}
            words={line.words}
            scaleAnim={scaleAnim}
          />
        ) : (
          <Text
            style={[
              styles.syncedLine,
              {
                textAlign: rtlLine ? 'right' : 'left',
                fontSize: isNear ? 21 : 20,
                fontWeight: '800',
                color: isNear ? 'rgba(255,255,255,0.52)' : 'rgba(255,255,255,0.36)',
              },
            ]}>
            {line.text}
          </Text>
        )}
      </TouchableOpacity>
    );
  },
  (p, n) =>
    p.line === n.line &&
    p.index === n.index &&
    p.isActive === n.isActive &&
    p.isNear === n.isNear &&
    p.endSec === n.endSec &&
    p.propCurrentTime === n.propCurrentTime &&
    p.isPlaying === n.isPlaying &&
    p.isBuffering === n.isBuffering &&
    p.playbackSpeed === n.playbackSpeed &&
    p.outputLatency === n.outputLatency &&
    p.lyricOffsetSec === n.lyricOffsetSec &&
    p.onPressRow === n.onPressRow,
);

interface SyncedLyricsListProps {
  syncedLines: LyricLine[];
  trackId?: string;
  currentTime?: number;
  total: number;
  isPlaying: boolean;
  isBuffering: boolean;
  playbackSpeed: number;
  outputLatency: number;
  lyricOffsetSec: number;
  editingLyrics: boolean;
  bgHex: string;
  isRTL: boolean;
  onSeek: (targetSec: number, fromUser?: boolean) => void;
  onHapticTap: (kind?: 'light' | 'medium' | 'selection') => void;
}

const SyncedLyricsList: React.FC<SyncedLyricsListProps> = React.memo(({
  syncedLines,
  trackId,
  currentTime: propCurrentTime,
  total,
  isPlaying,
  isBuffering,
  playbackSpeed,
  outputLatency,
  lyricOffsetSec,
  editingLyrics,
  bgHex,
  isRTL,
  onSeek,
  onHapticTap,
}) => {
  const flatListRef = useRef<FlatList<LyricLine>>(null);
  const anchorRef = useRef({ base: propCurrentTime ?? getPlaybackTime(), at: Date.now() });
  const lastScrolledIdx = useRef<number>(-1);
  const userScrolling = useRef<boolean>(false);
  const resumeScrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryScrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeLyricScale = useRef(new Animated.Value(1)).current;

  const computeIdx = useCallback(
    (t: number) => findActiveLyricIndex(syncedLines, Math.max(0, t - outputLatency + lyricOffsetSec)),
    [syncedLines, outputLatency, lyricOffsetSec],
  );

  const [activeIdx, setActiveIdx] = useState<number>(() =>
    computeIdx(propCurrentTime ?? getPlaybackTime()),
  );

  useEffect(() => {
    lastScrolledIdx.current = -1;
    const t = propCurrentTime ?? getPlaybackTime();
    anchorRef.current = { base: t, at: Date.now() };
    setActiveIdx(computeIdx(t));
  }, [trackId, syncedLines, computeIdx, propCurrentTime]);

  useEffect(() => {
    if (propCurrentTime !== undefined) {
      anchorRef.current = { base: propCurrentTime, at: Date.now() };
      const next = computeIdx(propCurrentTime);
      setActiveIdx((prev) => (prev === next ? prev : next));
      return;
    }
    const init = getPlaybackTime();
    anchorRef.current = { base: init, at: Date.now() };
    setActiveIdx(computeIdx(init));
    return subscribePlaybackTime((t) => {
      anchorRef.current = { base: t, at: Date.now() };
      const next = computeIdx(t);
      setActiveIdx((prev) => (prev === next ? prev : next));
    });
  }, [propCurrentTime, computeIdx]);

  useEffect(() => {
    if (!isPlaying || isBuffering || editingLyrics || syncedLines.length === 0 || propCurrentTime !== undefined) return;
    const iv = setInterval(() => {
      const dt = (Date.now() - anchorRef.current.at) / 1000;
      const estimated = anchorRef.current.base + Math.max(0, Math.min(dt, 0.35)) * playbackSpeed;
      const next = computeIdx(estimated);
      setActiveIdx((prev) => (prev === next ? prev : next));
    }, 120);
    return () => clearInterval(iv);
  }, [isPlaying, isBuffering, editingLyrics, playbackSpeed, syncedLines.length, propCurrentTime, computeIdx]);

  const scrollToActive = useCallback((idx: number, animated = true) => {
    if (!flatListRef.current || idx < 0 || idx >= syncedLines.length) return;
    try {
      flatListRef.current.scrollToIndex({ index: idx, animated, viewPosition: 0.36 });
    } catch {}
  }, [syncedLines.length]);

  useEffect(() => {
    if (editingLyrics) return;
    if (activeIdx < 0 || activeIdx === lastScrolledIdx.current) return;
    const isInitialScroll = lastScrolledIdx.current === -1;
    activeLyricScale.setValue(1);
    Animated.spring(activeLyricScale, {
      toValue: 1.03,
      damping: 14,
      stiffness: 280,
      mass: 0.65,
      isInteraction: false,
      useNativeDriver: true,
    }).start();
    if (userScrolling.current) return;
    lastScrolledIdx.current = activeIdx;
    if (isInitialScroll) {
      const task = InteractionManager.runAfterInteractions(() => {
        scrollToActive(activeIdx, false);
      });
      return () => task.cancel?.();
    }
    scrollToActive(activeIdx, true);
  }, [activeIdx, editingLyrics, activeLyricScale, scrollToActive]);

  useEffect(() => {
    return () => {
      if (resumeScrollTimer.current) clearTimeout(resumeScrollTimer.current);
      if (retryScrollTimer.current) clearTimeout(retryScrollTimer.current);
    };
  }, []);

  const handleUserScrollStart = useCallback(() => {
    userScrolling.current = true;
    if (resumeScrollTimer.current) clearTimeout(resumeScrollTimer.current);
  }, []);

  const handleUserScrollEnd = useCallback(() => {
    if (resumeScrollTimer.current) clearTimeout(resumeScrollTimer.current);
    resumeScrollTimer.current = setTimeout(() => {
      userScrolling.current = false;
    }, 3500);
  }, []);

  const rowHeightsRef = useRef<Record<number, number>>({});
  useEffect(() => {
    rowHeightsRef.current = {};
  }, [trackId, syncedLines]);

  const handleScrollToIndexFailed = useCallback((info: { index: number; averageItemLength: number }) => {
    // Use measured row heights (variable-height Arabic lines) and fall back to the average for unmeasured rows
    let off = 28;
    for (let k = 0; k < info.index; k++) {
      off += (rowHeightsRef.current[k] ?? info.averageItemLength) + 16;
    }
    const estOffset = Math.max(0, off - 140);
    flatListRef.current?.scrollToOffset({ offset: estOffset, animated: false });
    if (retryScrollTimer.current) clearTimeout(retryScrollTimer.current);
    retryScrollTimer.current = setTimeout(() => {
      scrollToActive(info.index, true);
    }, 60);
  }, [scrollToActive]);

  const latestRef = useRef({ outputLatency, lyricOffsetSec, onSeek, onHapticTap });
  latestRef.current = { outputLatency, lyricOffsetSec, onSeek, onHapticTap };

  const handleRowPress = useCallback((i: number, timeSec: number) => {
    const L = latestRef.current;
    L.onHapticTap('selection');
    const targetSec = Math.max(0, timeSec + L.outputLatency - L.lyricOffsetSec);
    userScrolling.current = false;
    lastScrolledIdx.current = i;
    anchorRef.current = { base: targetSec, at: Date.now() };
    setActiveIdx(i);
    L.onSeek(targetSec, true);
  }, []);

  const handleRowLayout = useCallback((i: number, h: number) => {
    rowHeightsRef.current[i] = h;
  }, []);

  const renderItem = useCallback(
    ({ item: line, index: i }: { item: LyricLine; index: number }) => {
      const isActive = i === activeIdx;
      const isNear = activeIdx >= 0 && Math.abs(i - activeIdx) === 1;
      return (
        <LyricRow
          line={line}
          index={i}
          isActive={isActive}
          isNear={isNear}
          endSec={syncedLines[i + 1]?.timeSec ?? total}
          propCurrentTime={isActive ? propCurrentTime : undefined}
          isPlaying={isActive ? isPlaying : false}
          isBuffering={isActive ? isBuffering : false}
          playbackSpeed={playbackSpeed}
          outputLatency={outputLatency}
          lyricOffsetSec={lyricOffsetSec}
          scaleAnim={activeLyricScale}
          onPressRow={handleRowPress}
          onRowLayout={handleRowLayout}
        />
      );
    },
    [
      activeIdx,
      activeLyricScale,
      handleRowLayout,
      handleRowPress,
      isBuffering,
      isPlaying,
      lyricOffsetSec,
      outputLatency,
      playbackSpeed,
      propCurrentTime,
      syncedLines,
      total,
    ],
  );

  const keyExtractor = useCallback((item: LyricLine, idx: number) => `${idx}-${item.timeSec}`, []);

  const listFooter = useMemo(
    () => (
      <Text style={styles.lrcCredit}>
        LRCLIB / Kugou Synced Lyrics · {isRTL ? 'اضغط أي سطر للقفز إليه' : 'Tap any line to jump'}
      </Text>
    ),
    [isRTL],
  );

  return (
    <View style={{ flex: 1, width: '100%' }}>
      <FlatList
        ref={flatListRef}
        style={{ flex: 1, width: '100%' }}
        data={syncedLines}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        extraData={activeIdx}
        initialNumToRender={15}
        maxToRenderPerBatch={10}
        windowSize={5}
        updateCellsBatchingPeriod={30}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={handleUserScrollStart}
        onScrollEndDrag={handleUserScrollEnd}
        onMomentumScrollEnd={handleUserScrollEnd}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        showsVerticalScrollIndicator={false}
        ListFooterComponent={listFooter}
        contentContainerStyle={{ paddingTop: 28, paddingBottom: 180, gap: 16 }}
      />
      <LinearGradient
        colors={[bgHex + 'E6', 'transparent']}
        style={styles.lyricFadeTop}
        pointerEvents="none"
      />
      <LinearGradient
        colors={['transparent', bgHex + 'E6']}
        style={styles.lyricFadeBottom}
        pointerEvents="none"
      />
    </View>
  );
});

const NowPlayingModalInner: React.FC<Props> = ({
  visible,
  track,
  queue,
  currentIndex,
  isPlaying,
  isBuffering,
  currentTime: propCurrentTime,
  duration,
  isShuffle,
  repeatMode,
  playbackSpeed,
  isFavorite,
  isDownloaded,
  hapticsEnabled,
  hapticsIntensity = 'medium',
  supportsHaptics,
  hapticsState = 'idle',
  outputLatency = 0,
  audioDebug = '',
  lyrics,
  accent,
  isRTL,
  s,
  onClose,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onSetRepeatMode,
  onToggleFavorite,
  onToggleHaptics,
  onChangeHapticsIntensity,
  onChangeSpeed,
  onDownload,
  onSelectTrack,
  onClearQueue,
  onMoveQueueItem,
  onRemoveQueueItem,
  onSaveLyrics,
  onDeleteLyrics,
  onSaveIdentifiedTrack,
  onSetSleep,
  sleepMinLeft,
  onOpenVideo,
  onOpenGeminiSettings,
  lyricsIndexRev = 0,
}) => {
  const [panel, setPanel] = useState<'lyrics' | 'art' | 'queue'>('art');
  const [editingLyrics, setEditingLyrics] = useState(false);
  const [showShareLyrics, setShowShareLyrics] = useState(false);
  const [showGeminiLyrics, setShowGeminiLyrics] = useState(false);
  const [autoSyncing, setAutoSyncing] = useState(false);
  const [autoSyncTrackId, setAutoSyncTrackId] = useState<string | null>(null);
  const [isTranscribingGemini, setIsTranscribingGemini] = useState(false);
  const geminiReqNonceRef = useRef(0);
  const [autoSyncProgress, setAutoSyncProgress] = useState('');
  const [autoSyncStatusMsg, setAutoSyncStatusMsg] = useState<string | null>(null);
  const [autoSyncIsError, setAutoSyncIsError] = useState(false);
  const [cascadeStatusText, setCascadeStatusText] = useState<string | null>(null);
  const [cascadeRetryNonce, setCascadeRetryNonce] = useState(0);
  const syncRunIdRef = useRef(0);
  const lastSyncHashRef = useRef('');
  const attemptedAutoSyncRef = useRef<Set<string>>(new Set());
  const pasteDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevDraftRef = useRef('');
  const trackRef = useRef(track);
  trackRef.current = track;
  const isSyncingThisTrack = Boolean(autoSyncing && autoSyncTrackId && autoSyncTrackId === track?.id);

  const handleGeminiTranscribeLyrics = useCallback(async () => {
    const cur = trackRef.current;
    if (!cur || isTranscribingGemini) return;
    const requestedTrackId = cur.id;
    const nonce = ++geminiReqNonceRef.current;
    hapticTap('selection');
    setIsTranscribingGemini(true);
    setAutoSyncIsError(false);
    setAutoSyncStatusMsg(isRTL ? 'جاري تجهيز الصوت...' : 'Preparing audio...');
    try {
      const apiKey = await loadGeminiApiKey();
      if (!apiKey.trim()) {
        if (trackRef.current?.id === requestedTrackId) {
          setAutoSyncIsError(true);
          setAutoSyncStatusMsg(isRTL ? 'أضف مفتاح Gemini API في الإعدادات أولاً' : 'Add Gemini API key in Settings first');
          onOpenGeminiSettings?.();
        }
        return;
      }
      let localPath: string | undefined;
      let isTempFile = false;
      if (cur.localPath && !/\.m3u8(\?|$)/i.test(cur.localPath)) {
        localPath = cur.localPath;
        isTempFile = false;
      } else if (cur.youtubeVideoId) {
        const tmp = await extractTempYouTubeAudioForGemini(
          cur,
          () => geminiReqNonceRef.current !== nonce,
        );
        if (tmp && !/\.m3u8(\?|$)/i.test(tmp)) {
          localPath = tmp;
          isTempFile = true;
        }
      }
      if (geminiReqNonceRef.current !== nonce) return;
      const res = await transcribeTrackLyricsWithGemini({
        title: cleanTrackTitle(cur.title),
        artist: cur.artist || '',
        youtubeVideoId: cur.youtubeVideoId || '',
        localPath,
        isTempFile,
        durationSec: duration || cur.duration || 0,
        apiKey,
        onProgress: (stage) => {
          if (trackRef.current?.id !== requestedTrackId) return;
          if (stage === 'uploading') {
            setAutoSyncStatusMsg(isRTL ? 'جاري رفع الصوت...' : 'Uploading audio...');
          } else if (stage === 'transcribing') {
            setAutoSyncStatusMsg(isRTL ? 'جاري التفريغ الصوتي عبر Gemini...' : 'Transcribing audio with Gemini...');
          }
        },
      });
      if (res.ok && res.lrc) {
        const parsed = parseLRC(res.lrc);
        if (parsed.length > 0) {
          onSaveLyrics?.(res.lrc, requestedTrackId);
          saveSyncedOrCustomLyricsToCache(cur, res.lrc, 'ai-transcribed').catch(() => {});
          if (trackRef.current?.id === requestedTrackId) {
            setSyncedLines(parsed);
            setPlainLyrics(res.lrc);
            setLyricsSource('ai-transcribed');
            setLyricOffsetSec(0);
            setAutoSyncIsError(false);
            setAutoSyncStatusMsg(null);
          }
          return;
        }
      }
      if (trackRef.current?.id === requestedTrackId) {
        setAutoSyncIsError(true);
        setAutoSyncStatusMsg(res.error || (isRTL ? 'تعذر التفريغ الصوتي عبر Gemini' : 'Gemini transcription failed'));
      }
    } catch (e: any) {
      if (trackRef.current?.id === requestedTrackId) {
        setAutoSyncIsError(true);
        setAutoSyncStatusMsg(e?.message || (isRTL ? 'خطأ أثناء التفريغ الصوتي' : 'Transcription error'));
      }
    } finally {
      if (geminiReqNonceRef.current === nonce) {
        setIsTranscribingGemini(false);
      }
    }
  }, [duration, isRTL, isTranscribingGemini, onOpenGeminiSettings, onSaveLyrics]);
  const [draft, setDraft] = useState('');
  const [showLrcSearch, setShowLrcSearch] = useState(false);
  const [lrcSearchTitle, setLrcSearchTitle] = useState('');
  const [lrcSearchArtist, setLrcSearchArtist] = useState('');
  const [lrcSearching, setLrcSearching] = useState(false);
  const [lrcResults, setLrcResults] = useState<LRCLIBSearchCandidate[]>([]);
  const [lrcSearchedOnce, setLrcSearchedOnce] = useState(false);

  const [listeningAudio, setListeningAudio] = useState(false);
  const [listenStatusMsg, setListenStatusMsg] = useState('');
  const [identifiedTrack, setIdentifiedTrack] = useState<{ title: string; artist: string } | null>(null);

  // v3: Dynamic artwork colors, Liquid Glass tools sheet, Keep-Awake & Haptics
  const [domColors, setDomColors] = useState<{ primary: string; secondary: string; background: string } | null>(null);
  const [showToolsBar, setShowToolsBar] = useState(false);
  const [showSyncBar, setShowSyncBar] = useState(false);
  const toolsAnim = useRef(new Animated.Value(0)).current;
  const toolsSheetDragY = useRef(new Animated.Value(0)).current;
  const panelAnim = useRef(new Animated.Value(1)).current;
  const artScale = useRef(new Animated.Value(isPlaying ? 1 : 0.86)).current;
  const favPop = useRef(new Animated.Value(1)).current;
  const prevScale = useRef(new Animated.Value(1)).current;
  const playScale = useRef(new Animated.Value(1)).current;
  const nextScale = useRef(new Animated.Value(1)).current;

  const isFirstPanelRef = useRef(true);
  const switchPanel = useCallback((nextOrUpdater: 'lyrics' | 'art' | 'queue' | ((prev: 'lyrics' | 'art' | 'queue') => 'lyrics' | 'art' | 'queue')) => {
    setPanel(nextOrUpdater);
  }, []);

  useEffect(() => {
    if (isFirstPanelRef.current) {
      isFirstPanelRef.current = false;
      panelAnim.setValue(1);
      return;
    }
    panelAnim.stopAnimation();
    panelAnim.setValue(0.05);
    iosSpring(panelAnim, 1, IOS_SCREEN_SPRING, { isInteraction: false }).start();
  }, [panel, panelAnim]);

  useEffect(() => {
    Animated.spring(artScale, {
      toValue: isPlaying ? 1 : 0.86,
      damping: 22,
      stiffness: 240,
      mass: 0.9,
      useNativeDriver: true,
    }).start();
  }, [isPlaying, artScale]);

  useEffect(() => {
    setShowSyncBar(false);
  }, [track?.id, panel]);

  useEffect(() => {
    setAutoSyncStatusMsg(null);
    setAutoSyncIsError(false);
    lastSyncHashRef.current = '';
    if (pasteDebounceRef.current) {
      clearTimeout(pasteDebounceRef.current);
      pasteDebounceRef.current = null;
    }
  }, [track?.id]);

  const LYRICS_EDITOR_ACCESSORY_ID = 'idmusic_lyrics_editor_accessory';
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [mounted, setMounted] = useState(visible);
  const sheetAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const winH = Dimensions.get('window').height || 844;

  const handleDismissAnimated = (vel = 0) => {
    if (closingRef.current) return;
    closingRef.current = true;
    Keyboard.dismiss();
    iosSpring(sheetAnim, 0, IOS_SHEET_SPRING, {
      velocity: Math.max(0.4, Math.min(3.5, Math.abs(vel))),
      overshootClamping: true,
      restDisplacementThreshold: 0.015,
      restSpeedThreshold: 0.015,
    }).start(() => {
      dragY.setValue(0);
      setMounted(false);
      closingRef.current = false;
      onCloseRef.current();
    });
  };

  useEffect(() => {
    if (visible) {
      closingRef.current = false;
      dragY.setValue(0);
      setMounted(true);
      sheetAnim.setValue(0);
      iosSpring(sheetAnim, 1, IOS_SHEET_SPRING, {
        restDisplacementThreshold: 0.008,
        restSpeedThreshold: 0.008,
      }).start();
    } else if (mounted && !closingRef.current) {
      closingRef.current = true;
      iosSpring(sheetAnim, 0, IOS_SHEET_SPRING, {
        overshootClamping: true,
        restDisplacementThreshold: 0.015,
        restSpeedThreshold: 0.015,
      }).start(() => {
        dragY.setValue(0);
        setMounted(false);
        closingRef.current = false;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const topBarPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, g) =>
        g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.15,
      onPanResponderMove: (_evt, g) => {
        dragY.setValue(g.dy > 0 ? g.dy : g.dy * 0.12);
      },
      onPanResponderRelease: (_evt, g) => {
        if (g.dy > 65 || g.vy > 0.48) {
          handleDismissAnimated(g.vy);
        } else {
          iosSpring(dragY, 0, IOS_SHEET_SPRING).start();
        }
      },
      onPanResponderTerminate: () => {
        iosSpring(dragY, 0, IOS_SHEET_SPRING).start();
      },
    }),
  ).current;

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const sSub = Keyboard.addListener(showEvt, (e) => {
      setKeyboardHeight(Math.max(0, e?.endCoordinates?.height || 0));
    });
    const hSub = Keyboard.addListener(hideEvt, () => {
      setKeyboardHeight(0);
    });
    return () => {
      sSub.remove();
      hSub.remove();
    };
  }, []);

  const runAutoSync = async (targetTrack: Track | null, rawInput: string, manualTrigger = false) => {
    if (!targetTrack) return;
    const cleanedPlain = cleanLyricsText(
      rawInput.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, ''),
    );
    if (!cleanedPlain) {
      if (manualTrigger) {
        setAutoSyncIsError(true);
        setAutoSyncStatusMsg(isRTL ? 'أضف كلمات الأغنية أولاً' : 'Add plain lyrics first');
      }
      return;
    }

    const syncHash = `${targetTrack.id}:${cleanedPlain.length}:${cleanedPlain.slice(0, 48)}`;
    if (!manualTrigger && (lastSyncHashRef.current === syncHash || attemptedAutoSyncRef.current.has(syncHash))) {
      return;
    }

    const key = await loadGeminiApiKey();
    if (!key) {
      if (manualTrigger) {
        if (onOpenGeminiSettings) {
          handleDismissAnimated();
          onOpenGeminiSettings();
        } else {
          setAutoSyncIsError(true);
          setAutoSyncStatusMsg(isRTL ? 'أضف مفتاح Gemini في الإعدادات' : 'Add Gemini API key in Settings');
        }
      }
      return;
    }

    if (!manualTrigger && !getAutoSyncEnabled()) {
      return;
    }

    lastSyncHashRef.current = syncHash;
    attemptedAutoSyncRef.current.add(syncHash);
    const runId = ++syncRunIdRef.current;
    setAutoSyncTrackId(targetTrack.id);
    setAutoSyncing(true);
    setAutoSyncStatusMsg(null);
    setAutoSyncIsError(false);
    setAutoSyncProgress(isRTL ? 'جاري التجهيز...' : 'Preparing sync...');

    try {
      const res = await autoSyncLyricsWithGemini({
        track: targetTrack,
        plainLyrics: cleanedPlain,
        apiKey: key,
        currentPositionSec: getPlaybackTime(),
        isCancelled: () => syncRunIdRef.current !== runId,
        onProgress: (done, total, mode) => {
          if (syncRunIdRef.current === runId) {
            setAutoSyncProgress(
              mode === 'youtube'
                ? isRTL
                  ? `جاري مزامنة يوتيوب (${done}/${total})...`
                  : `Syncing YouTube (${done}/${total})...`
                : isRTL
                  ? `جاري المزامنة المحلية (${done}/${total})...`
                  : `Syncing Local (${done}/${total})...`,
            );
          }
        },
        onPartialResult: (partial) => {
          if (syncRunIdRef.current !== runId) return;
          if (!partial.lrc || trackRef.current?.id !== targetTrack.id) return;
          const parsed = parseLRC(partial.lrc);
          if (parsed.length === 0) return;
          setSyncedLines(parsed);
          setLyricsSource('custom');
          setEditingLyrics(false);
          setShowLrcSearch(false);
          saveSyncedOrCustomLyricsToCache(targetTrack, partial.lrc, 'custom').catch(() => {});
        },
      });

      if (res.ok && res.lrc) {
        onSaveLyrics(res.lrc, targetTrack.id);
        if (trackRef.current?.id === targetTrack.id) {
          const parsed = parseLRC(res.lrc);
          setSyncedLines(parsed);
          setPlainLyrics(res.lrc);
          setLyricsSource('custom');
          setEditingLyrics(false);
          setShowLrcSearch(false);
          const rep = res.repeatedEvents || 0;
          const total = res.matchedEvents || parsed.length;
          setAutoSyncIsError(false);
          setAutoSyncStatusMsg(
            isRTL
              ? `تمت مزامنة ${total} سطراً${rep > 0 ? ` · +${rep} مكرر` : ''}`
              : `Synced ${total} lines${rep > 0 ? ` · +${rep} repeated` : ''}`,
          );
        }
      } else {
        if (lastSyncHashRef.current === syncHash) lastSyncHashRef.current = '';
        if (res.errorCode !== 'cancelled' && trackRef.current?.id === targetTrack.id) {
          if (res.errorCode === 'no_local_file') {
            if (manualTrigger || res.error) {
              setAutoSyncIsError(true);
              setAutoSyncStatusMsg(
                isRTL
                  ? 'نزّل الأغنية أولاً لتفعيل المزامنة التلقائية'
                  : 'Download the track first to auto-sync lyrics',
              );
            }
          } else {
            const detail = (res.error || 'Auto-sync failed').trim();
            setAutoSyncIsError(true);
            setAutoSyncStatusMsg(
              isRTL ? `خطأ في المزامنة: ${detail}` : `Sync error: ${detail}`,
            );
          }
        }
      }
    } catch (e: any) {
      if (lastSyncHashRef.current === syncHash) lastSyncHashRef.current = '';
      if (trackRef.current?.id === targetTrack.id) {
        const detail = String(e?.message || e || 'Auto-sync failed').trim();
        setAutoSyncIsError(true);
        setAutoSyncStatusMsg(isRTL ? `خطأ في المزامنة: ${detail}` : `Sync error: ${detail}`);
      }
    } finally {
      if (syncRunIdRef.current === runId) {
        setAutoSyncing(false);
        setAutoSyncTrackId(null);
        setAutoSyncProgress('');
      }
    }
  };

  const handleDraftChange = (next: string) => {
    const prev = prevDraftRef.current;
    prevDraftRef.current = next;
    setDraft(next);

    if (pasteDebounceRef.current) {
      clearTimeout(pasteDebounceRef.current);
      pasteDebounceRef.current = null;
    }

    if (!editingLyrics || !trackRef.current) return;
    const prevLines = prev.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
    const nextLines = next.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
    const isBulkPaste =
      (nextLines - prevLines >= 4 || (prev.trim().length < 20 && nextLines >= 4)) &&
      parseLRC(next).length === 0;

    if (isBulkPaste) {
      const snapshot = next;
      const target = trackRef.current;
      pasteDebounceRef.current = setTimeout(() => {
        pasteDebounceRef.current = null;
        if (!target || trackRef.current?.id !== target.id) return;
        const cleaned = cleanLyricsText(snapshot);
        if (!cleaned || parseLRC(cleaned).length > 0) return;
        onSaveLyrics(cleaned, target.id);
        void runAutoSync(target, cleaned, false);
      }, 1200);
    }
  };

  const saveDraftAndClose = () => {
    Keyboard.dismiss();
    if (pasteDebounceRef.current) {
      clearTimeout(pasteDebounceRef.current);
      pasteDebounceRef.current = null;
    }
    const target = track;
    const savedText = cleanLyricsText(draft);
    onSaveLyrics(savedText, target?.id);
    setShowLrcSearch(false);
    setEditingLyrics(false);
    if (target && savedText && parseLRC(savedText).length === 0) {
      void runAutoSync(target, savedText, false);
    }
  };

  const toggleToolsBar = (force?: boolean) => {
    const next = typeof force === 'boolean' ? force : !showToolsBar;
    hapticTap('selection');
    if (next) {
      toolsSheetDragY.setValue(0);
      setShowToolsBar(true);
      toolsAnim.setValue(0);
      iosSpring(toolsAnim, 1, IOS_SHEET_SPRING).start();
    } else {
      Animated.timing(toolsAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start(() => {
        toolsSheetDragY.setValue(0);
        setShowToolsBar(false);
      });
    }
  };

  const toolsSheetPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.15,
      onPanResponderMove: (_evt, g) => {
        toolsSheetDragY.setValue(g.dy > 0 ? g.dy : g.dy * 0.12);
      },
      onPanResponderRelease: (_evt, g) => {
        if (g.dy > 60 || g.vy > 0.45) {
          toggleToolsBar(false);
        } else {
          iosSpring(toolsSheetDragY, 0, IOS_SHEET_SPRING).start();
        }
      },
    }),
  ).current;

  const pressSpringIn = (val: Animated.Value, toValue = 0.84) => {
    iosSpring(val, toValue, IOS_PRESS_SPRING).start();
  };

  const pressSpringOut = (val: Animated.Value) => {
    iosSpring(val, 1, IOS_PRESS_SPRING).start();
  };

  const triggerFavPop = () => {
    hapticTap('selection');
    favPop.setValue(0.76);
    Animated.spring(favPop, {
      toValue: 1,
      damping: 11,
      stiffness: 340,
      mass: 0.6,
      useNativeDriver: true,
    }).start();
    onToggleFavorite();
  };

  const hapticTap = useCallback((kind: 'light' | 'medium' | 'selection' = 'light') => {
    try {
      if (kind === 'selection') {
        NativeHaptics?.selection?.();
      } else {
        NativeHaptics?.impact?.(kind);
      }
    } catch {}
  }, []);

  useEffect(() => {
    let active = true;
    const art = track?.artworkURL;
    if (!visible || !art || !isCleanArtworkURL(art) || !NativeAudioTools?.extractDominantColors) {
      setDomColors(null);
      return;
    }
    const cached = peekCachedDominantColors(art);
    if (
      cached &&
      typeof cached.primary === 'string' &&
      typeof cached.secondary === 'string' &&
      typeof cached.background === 'string'
    ) {
      setDomColors({ primary: cached.primary, secondary: cached.secondary, background: cached.background });
      return;
    }
    const timer = setTimeout(() => {
      if (!active) return;
      getCachedDominantColors(art)
        .then((res) => {
          if (!active || !res) return;
          if (typeof res.primary === 'string' && typeof res.secondary === 'string' && typeof res.background === 'string') {
            setDomColors({ primary: res.primary, secondary: res.secondary, background: res.background });
          }
        })
        .catch(() => {});
    }, 380);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [visible, track?.id, track?.artworkURL]);

  useEffect(() => {
    try {
      NativeDevice?.setKeepAwake?.(Boolean(visible && panel === 'lyrics'));
    } catch {}
    return () => {
      try {
        NativeDevice?.setKeepAwake?.(false);
      } catch {}
    };
  }, [visible, panel]);

  const isVideoTrack = Boolean(
    track &&
      (/\.(mp4|mov|m4v)(\?|$)/i.test(track.localPath || '') ||
        /\.(mp4|mov|m4v)(\?|$)/i.test(track.streamURL || '')),
  );

  const openVideoFullScreen = () => {
    if (!track) return;
    if (onOpenVideo) {
      hapticTap('medium');
      onOpenVideo(track);
      return;
    }
    const url = track.localPath || track.streamURL;
    if (!url || !NativeVideoCover?.presentFullScreenVideo) return;
    hapticTap('medium');
    NativeVideoCover.presentFullScreenVideo(url, {}, cleanTrackTitle(track.title)).catch(() => {});
  };

  const openLyricsEditor = (initialText: string, prefill?: { title: string; artist: string }) => {
    prevDraftRef.current = initialText;
    setDraft(initialText);
    setLrcSearchTitle(prefill?.title || (track ? cleanTrackTitle(track.title) : ''));
    setLrcSearchArtist(prefill?.artist || (track?.artist ? track.artist.trim() : ''));
    setLrcResults([]);
    setLrcSearchedOnce(false);
    setShowLrcSearch(Boolean(prefill));
    setListenStatusMsg('');
    setEditingLyrics(true);
    if (prefill && (prefill.title.trim() || prefill.artist.trim())) {
      setLrcSearching(true);
      setLrcSearchedOnce(true);
      searchLRCLIBManual(prefill.title, prefill.artist)
        .then((res) => setLrcResults(res))
        .finally(() => setLrcSearching(false));
    }
  };

  const runLrcSearch = async () => {
    if (lrcSearching || (!lrcSearchTitle.trim() && !lrcSearchArtist.trim())) return;
    setLrcSearching(true);
    setLrcSearchedOnce(true);
    try {
      const res = await searchLRCLIBManual(lrcSearchTitle, lrcSearchArtist);
      setLrcResults(res);
    } finally {
      setLrcSearching(false);
    }
  };

  const handleListenForLyrics = async () => {
    if (!track || listeningAudio) return;
    setListenStatusMsg('');
    setIdentifiedTrack(null);

    const isLocal = track.source === 'local' || Boolean(track.localPath) || Boolean(track.localFileName);
    if (isLocal) {
      const rawPath = (track.localPath || '').replace(/^file:\/\//i, '');
      if (rawPath && NativeFileSystem?.statFile) {
        try {
          const st = await NativeFileSystem.statFile(rawPath);
          if (!st?.exists || Number(st?.size || 0) <= 0) {
            setListenStatusMsg(
              isRTL
                ? 'الملف الصوتي غير موجود أو فارغ على الجهاز. أعد استيراده.'
                : 'Audio file is missing or empty on device. Please re-import it.',
            );
            return;
          }
        } catch {}
      }
      const effectiveDur = Math.max(Number(track.duration || 0), Number(duration || 0));
      if (effectiveDur <= 0) {
        setListenStatusMsg(
          isRTL
            ? 'مدة هذا الملف غير صالحة (0:00). تأكد من أن الملف الصوتي سليم.'
            : 'Invalid audio duration (0:00). Please make sure this file is playable.',
        );
        return;
      }
    }

    setListeningAudio(true);
    try {
      const resp = await listenAndGetLyrics(track, getPlaybackTime());
      const promptSaveIdentified = (idInfo: { title: string; artist?: string; coverUrl?: string | null }) => {
        if (!onSaveIdentifiedTrack || !idInfo?.title?.trim()) return;
        const isLocal = track.source === 'local' || Boolean(track.localPath) || Boolean(track.localFileName);
        if (!isLocal) return;
        const idTitle = idInfo.title.trim();
        const idArtist = (idInfo.artist || '').trim();
        Alert.alert(
          isRTL ? 'تم التعرف على الأغنية' : 'Song Identified',
          isRTL
            ? `هل تريد حفظ "${idTitle}"${idArtist ? ` للفنان ${idArtist}` : ''} وغلافها في هذا الملف؟`
            : `Save "${idTitle}"${idArtist ? ` by ${idArtist}` : ''} and its cover art to this offline file?`,
          [
            { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
            {
              text: isRTL ? 'حفظ الاسم والغلاف' : 'Save Name & Cover',
              onPress: () => {
                hapticTap('selection');
                onSaveIdentifiedTrack(track, {
                  title: idTitle,
                  artist: idArtist,
                  coverUrl: idInfo.coverUrl || null,
                });
              },
            },
          ],
        );
      };

      if (resp.ok && resp.result) {
        setSyncedLines(resp.result.synced);
        setPlainLyrics(resp.result.plain);
        setLyricsSource(resp.result.source);
        setShowLrcSearch(false);
        setEditingLyrics(false);
        if (resp.identified?.title) {
          promptSaveIdentified(resp.identified);
        }
      } else if (resp.ok && resp.noLyrics && resp.identified) {
        setIdentifiedTrack({ title: resp.identified.title, artist: resp.identified.artist });
        setListenStatusMsg(
          isRTL
            ? `تم التعرّف على: ${resp.identified.title} — ${resp.identified.artist}`
            : `Identified: "${resp.identified.title}" by ${resp.identified.artist}`,
        );
        promptSaveIdentified(resp.identified);
      } else if (resp.error === 'trim_failed') {
        setListenStatusMsg(
          isRTL
            ? 'تعذّر قص مقطع صوتي للتعرّف على الأغنية، حاول مرة أخرى.'
            : 'Could not trim an audio clip for recognition, please try again.',
        );
      } else if (resp.error === 'm4a_too_large') {
        setListenStatusMsg(
          isRTL
            ? 'حجم ملف M4A يتجاوز حد الرفع (3.8 MB) ويتطلب أداة قص مدمجة في تحديث قادم أو تحويله إلى MP3.'
            : 'This M4A file exceeds the 3.8 MB upload limit and requires a built-in trimmer in a future app build (or converting to MP3).',
        );
      } else if (resp.error === 'file_too_large') {
        setListenStatusMsg(
          isRTL
            ? 'حجم الملف يتجاوز حد الرفع للخادم'
            : 'Audio file exceeds server upload limit',
        );
      } else if (resp.error === 'shazam_blocked') {
        setListenStatusMsg(
          isRTL ? 'خدمة Shazam مزدحمة مؤقتاً، حاول مجدداً' : 'Shazam temporarily busy, please try again',
        );
      } else if (resp.error === 'timeout') {
        setListenStatusMsg(
          isRTL ? 'انتهت مهلة الاتصال، حاول مرة أخرى' : 'Request timed out, please try again',
        );
      } else {
        setListenStatusMsg(
          isRTL ? 'لم يتمكن Shazam من التعرّف على المقطع الصوتي' : 'Shazam could not recognize this audio',
        );
      }
    } finally {
      setListeningAudio(false);
    }
  };
  const ambientFade = useRef(new Animated.Value(1)).current;
  const ambientDrift1 = useRef(new Animated.Value(0)).current;
  const ambientDrift2 = useRef(new Animated.Value(0)).current;
  const artSwipeX = useRef(new Animated.Value(0)).current;
  const artSlideOpacity = useRef(new Animated.Value(1)).current;
  const artRubberScale = useRef(new Animated.Value(1)).current;
  const playMorphAnim = useRef(new Animated.Value(isPlaying ? 1 : 0)).current;
  const volIconScale = useRef(new Animated.Value(1)).current;
  const onNextRef = useRef(onNext);
  const onPrevRef = useRef(onPrev);
  const handleDismissRef = useRef<(vel?: number) => void>(() => {});
  const lastSwipeDirRef = useRef<-1 | 1>(1);
  onNextRef.current = onNext;
  onPrevRef.current = onPrev;

  // #12 Living Ambient Glow — slow organic breathing/drifting color orbs
  useEffect(() => {
    if (!visible || !isPlaying) return;
    const loop1 = Animated.loop(
      Animated.sequence([
        Animated.timing(ambientDrift1, {
          toValue: 1,
          duration: 6200,
          easing: Easing.inOut(Easing.sin),
          isInteraction: false,
          useNativeDriver: true,
        }),
        Animated.timing(ambientDrift1, {
          toValue: 0,
          duration: 6200,
          easing: Easing.inOut(Easing.sin),
          isInteraction: false,
          useNativeDriver: true,
        }),
      ]),
    );
    const loop2 = Animated.loop(
      Animated.sequence([
        Animated.timing(ambientDrift2, {
          toValue: 1,
          duration: 7800,
          easing: Easing.inOut(Easing.sin),
          isInteraction: false,
          useNativeDriver: true,
        }),
        Animated.timing(ambientDrift2, {
          toValue: 0,
          duration: 7800,
          easing: Easing.inOut(Easing.sin),
          isInteraction: false,
          useNativeDriver: true,
        }),
      ]),
    );
    loop1.start();
    loop2.start();
    return () => {
      loop1.stop();
      loop2.stop();
    };
  }, [visible, isPlaying, ambientDrift1, ambientDrift2]);

  // #16 Play/Pause smooth 150ms crossfade + scale morph
  useEffect(() => {
    Animated.timing(playMorphAnim, {
      toValue: isPlaying ? 1 : 0,
      duration: 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [isPlaying, playMorphAnim]);

  // #13 Artwork Slide + Crossfade on Track Change
  useEffect(() => {
    ambientFade.setValue(0.35);
    artSlideOpacity.setValue(0.42);
    artSwipeX.setValue(lastSwipeDirRef.current * 34);
    Animated.parallel([
      Animated.timing(ambientFade, {
        toValue: 1,
        duration: 520,
        useNativeDriver: true,
      }),
      Animated.timing(artSlideOpacity, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(artSwipeX, {
        toValue: 0,
        damping: 24,
        stiffness: 280,
        mass: 0.72,
        useNativeDriver: true,
      }),
    ]).start();
  }, [track?.id, track?.artworkURL, ambientFade, artSlideOpacity, artSwipeX]);

  // #14 Swipe Left/Right on Artwork + #15 Rubber-Band Stretch + Vertical Swipe-Down Dismiss
  const artPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, g) =>
        (Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.15) ||
        (g.dy > 10 && Math.abs(g.dy) > Math.abs(g.dx) * 1.15) ||
        (g.dy < -14 && Math.abs(g.dy) > Math.abs(g.dx) * 1.3),
      onPanResponderMove: (_evt, g) => {
        if (Math.abs(g.dx) > Math.abs(g.dy)) {
          const dampedX = Math.max(-130, Math.min(130, g.dx * 0.58));
          artSwipeX.setValue(dampedX);
          const stretch = 1 + Math.min(0.035, Math.abs(dampedX) / 2600);
          artRubberScale.setValue(stretch);
        } else if (g.dy > 0) {
          dragY.setValue(g.dy);
        } else {
          // Upward rubber-band over-drag stretch
          const upStretch = 1 + Math.min(0.045, Math.abs(g.dy) / 1800);
          artRubberScale.setValue(upStretch);
        }
      },
      onPanResponderRelease: (_evt, g) => {
        Animated.spring(artRubberScale, {
          toValue: 1,
          damping: 22,
          stiffness: 280,
          useNativeDriver: true,
        }).start();
        if (Math.abs(g.dx) > Math.abs(g.dy)) {
          if (g.dx < -64 || g.vx < -0.45) {
            lastSwipeDirRef.current = 1;
            hapticTap('light');
            onNextRef.current();
          } else if (g.dx > 64 || g.vx > 0.45) {
            lastSwipeDirRef.current = -1;
            hapticTap('light');
            onPrevRef.current();
          } else {
            Animated.spring(artSwipeX, {
              toValue: 0,
              damping: 24,
              stiffness: 280,
              useNativeDriver: true,
            }).start();
          }
        } else if (g.dy > 115 || g.vy > 0.65) {
          handleDismissRef.current(g.vy);
        } else {
          iosSpring(dragY, 0, IOS_SHEET_SPRING).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.parallel([
          iosSpring(artSwipeX, 0, IOS_SCREEN_SPRING),
          iosSpring(artRubberScale, 1, IOS_PRESS_SPRING),
          iosSpring(dragY, 0, IOS_SHEET_SPRING),
        ]).start();
      },
    }),
  ).current;

  const triggerVolIconPop = (active: boolean) => {
    Animated.spring(volIconScale, {
      toValue: active ? 1.24 : 1,
      damping: 14,
      stiffness: 320,
      mass: 0.55,
      useNativeDriver: true,
    }).start();
  };

  // Synced multi-source lyrics state (LRCLIB + Kugou LRC + lyrics.ovh + Listen)
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [syncedLines, setSyncedLines] = useState<LyricLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState('');
  const [lyricsSource, setLyricsSource] = useState<LyricsResult['source']>('none');
  const [lyricOffsetSec, setLyricOffsetSec] = useState(0);

  // Default to Cover (artwork) whenever a new song starts or modal opens
  useEffect(() => {
    if (visible) {
      setPanel('art');
      panelAnim.setValue(1);
    }
  }, [visible, panelAnim]);

  useEffect(() => {
    if (!track) return;
    setPanel('art');
    panelAnim.setValue(1);
    setEditingLyrics(false);
    setShowLrcSearch(false);
    setListenStatusMsg('');
    setIdentifiedTrack(null);
    setLyricOffsetSec(0);
  }, [track?.id, panelAnim]);

  const lastLyricsTrackIdRef = useRef<string | null>(null);
  const cascadeStartedKeyRef = useRef<string>('');
  const isLyricsPanel = panel === 'lyrics';

  // Auto-fetch time-synced LRC lyrics via multi-source background cascade (or use saved custom lyrics)
  useEffect(() => {
    if (!track) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let handle: { cancel?: () => void } | null = null;
    const targetTrack = track;
    const cascadeKey = `${targetTrack.id}::${lyrics || ''}::${cascadeRetryNonce}::${lyricsIndexRev ?? 0}`;

    if (lastLyricsTrackIdRef.current !== targetTrack.id) {
      lastLyricsTrackIdRef.current = targetTrack.id;
      setCascadeStatusText(null);
      setSyncedLines([]);
      setPlainLyrics('');
      setLyricsSource('none');
    }

    if (cascadeStartedKeyRef.current === cascadeKey) {
      return () => {
        alive = false;
      };
    }

    if (!lyrics && cascadeRetryNonce === 0 && isTrackMarkedNotFound(targetTrack)) {
      cascadeStartedKeyRef.current = cascadeKey;
      setLoadingLyrics(false);
      findCachedLyricsForTrack(targetTrack)
        .then((cached) => {
          if (!alive || !cached) return;
          clearTrackNotFound(targetTrack.id);
          setSyncedLines(cached.synced);
          setPlainLyrics(cached.plain);
          setLyricsSource(cached.source);
          if (typeof cached.offsetSec === 'number' && cached.offsetSec !== 0) {
            setLyricOffsetSec(cached.offsetSec);
          }
        })
        .catch(() => {});
      return () => {
        alive = false;
      };
    }

    const startCascade = () => {
      if (!alive) return;
      cascadeStartedKeyRef.current = cascadeKey;
      setLoadingLyrics(true);

      autoFetchLyricsCascade(targetTrack, {
        customText: lyrics,
        forceRetry: cascadeRetryNonce > 0,
        isRTL,
        onProgress: (msg) => {
          if (alive) setCascadeStatusText(msg);
        },
        isCancelled: () => !alive,
      })
        .then((res) => {
          if (!alive) return;
          setSyncedLines(res.synced);
          setPlainLyrics(res.plain);
          setLyricsSource(res.source);
          if (typeof res.offsetSec === 'number' && res.offsetSec !== 0) {
            setLyricOffsetSec(res.offsetSec);
          }
          if (res.synced.length === 0 && res.plain && res.plain.trim().length > 0) {
            if (res.source !== 'custom') {
              onSaveLyrics(res.plain, targetTrack.id);
            }
            if (targetTrack.localPath || targetTrack.localFileName || targetTrack.isOffline) {
              void runAutoSync(targetTrack, res.plain, false);
            }
          }
        })
        .finally(() => {
          if (alive) {
            setLoadingLyrics(false);
            setCascadeStatusText(null);
          }
        });
    };

    if (isLyricsPanel) {
      startCascade();
    } else {
      timer = setTimeout(startCascade, 520);
    }

    return () => {
      alive = false;
      try { handle?.cancel?.(); } catch {}
      if (timer) clearTimeout(timer);
    };
  }, [track?.id, track?.title, track?.artist, lyrics, cascadeRetryNonce, lyricsIndexRev, isLyricsPanel]);

  const [doubleTapSide, setDoubleTapSide] = useState<'left' | 'right' | null>(null);
  const lastTapRef = useRef<{ side: 'left' | 'right'; at: number }>({ side: 'left', at: 0 });
  const doubleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rippleAnim = useRef(new Animated.Value(0)).current;
  const [liftedQueueId, setLiftedQueueId] = useState<string | null>(null);
  const queueLiftAnim = useRef(new Animated.Value(1)).current;
  const queueLiftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (doubleTapTimerRef.current) clearTimeout(doubleTapTimerRef.current);
      if (queueLiftTimerRef.current) clearTimeout(queueLiftTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setActiveLyricTimestamps(
      track?.id || null,
      syncedLines.length > 0 ? syncedLines.map((l) => l.timeSec) : [],
    );
  }, [track?.id, syncedLines]);

  handleDismissRef.current = handleDismissAnimated;

  if (!track) return null;
  const total = Math.max(duration || track.duration || 1, 1);

  const seekBy = (deltaSeconds: number) => {
    const base = propCurrentTime !== undefined ? propCurrentTime : getPlaybackTime();
    const maxDur = total > 0 ? total : duration || track.duration || 0;
    const rawTarget = Math.max(0, base + deltaSeconds);
    const targetSec = maxDur > 0 ? Math.min(maxDur, rawTarget) : rawTarget;
    onSeek(targetSec, false);
  };

  const handleCoverSideTap = (side: 'left' | 'right') => {
    const now = Date.now();
    if (lastTapRef.current.side === side && now - lastTapRef.current.at <= 320) {
      lastTapRef.current = { side, at: 0 };
      seekBy(side === 'left' ? -10 : 10);
      setDoubleTapSide(side);
      rippleAnim.setValue(0);
      Animated.timing(rippleAnim, {
        toValue: 1,
        duration: 620,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      if (doubleTapTimerRef.current) clearTimeout(doubleTapTimerRef.current);
      doubleTapTimerRef.current = setTimeout(() => setDoubleTapSide(null), 650);
    } else {
      lastTapRef.current = { side, at: now };
    }
  };

  const handleQueueMove = (fromIdx: number, toIdx: number, itemId: string) => {
    if (!onMoveQueueItem) return;
    setLiftedQueueId(itemId);
    queueLiftAnim.setValue(1.03);
    onMoveQueueItem(fromIdx, toIdx);
    Animated.spring(queueLiftAnim, {
      toValue: 1,
      damping: 14,
      stiffness: 220,
      mass: 0.65,
      useNativeDriver: true,
    }).start();
    if (queueLiftTimerRef.current) clearTimeout(queueLiftTimerRef.current);
    queueLiftTimerRef.current = setTimeout(() => setLiftedQueueId(null), 320);
  };

  if (!mounted || !track) return null;

  const overlayTranslateY = Animated.add(
    sheetAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [winH * 0.42, 0],
    }),
    dragY,
  );
  const overlayOpacity = Animated.multiply(
    sheetAnim.interpolate({
      inputRange: [0, 0.35, 1],
      outputRange: [0, 0.94, 1],
    }),
    dragY.interpolate({
      inputRange: [0, winH * 0.55],
      outputRange: [1, 0.45],
      extrapolate: 'clamp',
    }),
  );
  const sheetDragScale = dragY.interpolate({
    inputRange: [-60, 0, winH * 0.5],
    outputRange: [1.012, 1, 0.945],
    extrapolate: 'clamp',
  });
  const panelTranslateY = panelAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [14, 0],
  });

  const winW = Dimensions.get('window').width;
  const artSize = Math.min(winW - 56, 336);
  const combinedArtScale = Animated.multiply(artScale, artRubberScale);

  return (
    <Animated.View
      style={[
        styles.modalHost,
        {
          opacity: overlayOpacity,
          transform: [{ translateY: overlayTranslateY }, { scale: sheetDragScale }],
        },
      ]}>
      <View style={styles.root}>
        <AmbientBackground
          artworkURL={track.artworkURL}
          domColors={domColors}
          accent={accent}
          ambientFade={ambientFade}
          ambientDrift1={ambientDrift1}
          ambientDrift2={ambientDrift2}
          winH={winH}
          winW={winW}
        />

        <SafeAreaView style={styles.safe}>
          {/* Apple Music Top Grabber Only (tap or swipe down to dismiss to Mini-Player) */}
          <View {...topBarPan.panHandlers} style={styles.grabberZone}>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => handleDismissAnimated()}
              hitSlop={{ top: 14, bottom: 14, left: 48, right: 48 }}
              accessibilityLabel={isRTL ? 'إغلاق المشغل' : 'Dismiss player'}
              style={styles.grabberPill}
            />
          </View>

          {/* Compact Apple Music Mini-Header when viewing Lyrics or Queue */}
          {panel !== 'art' && (
            <View {...topBarPan.panHandlers} style={[styles.compactHead, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => switchPanel('art')}
                style={{ flex: 1, flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 12 }}>
                <Artwork uri={track.artworkURL} videoUri={getTrackVideoThumbUri(track)} size={48} radius={10} accent={accent} iconSize={20} />
                <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                  <Text numberOfLines={1} style={styles.compactTitle}>
                    {cleanTrackTitle(track.title)}
                  </Text>
                  <Text numberOfLines={1} style={styles.compactSub}>
                    {track.artist || ''}
                  </Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => toggleToolsBar(true)}
                accessibilityLabel={isRTL ? 'المزيد' : 'More options'}
                style={styles.frostedCircleBtn}>
                <MoreDotsIcon size={17} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          )}

          {/* MAIN CONTENT: Synced Glowing Lyrics */}
          {panel === 'lyrics' && (
            <Animated.View
              style={[
                styles.midPanel,
                { opacity: panelAnim, transform: [{ translateY: panelTranslateY }] },
              ]}>
              <View style={{ marginBottom: 8 }}>
                <View style={[styles.panelHeader, { marginBottom: 0, flexDirection: isRTL ? 'row-reverse' : 'row', paddingHorizontal: 2 }]}>
                  {syncedLines.length > 0 && !editingLyrics && winW < 430 ? (
                    <View
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 4,
                        backgroundColor: '#30D158',
                        marginRight: isRTL ? 0 : 6,
                        marginLeft: isRTL ? 6 : 0,
                      }}
                    />
                  ) : (
                    <Text numberOfLines={1} style={[styles.syncBadge, { flexShrink: 1, marginRight: isRTL ? 0 : 6, marginLeft: isRTL ? 6 : 0 }]}>
                      {syncedLines.length > 0
                        ? isRTL ? '● متزامنة' : '● Synced'
                        : lyricsSource === 'custom'
                        ? isRTL ? '● محفوظة' : '● Saved'
                        : plainLyrics.trim().length > 0
                        ? isRTL ? '● نصية' : '● Plain'
                        : listeningAudio
                        ? isRTL ? 'جاري التعرّف...' : 'Recognizing...'
                        : loadingLyrics
                        ? isRTL ? 'جاري الجلب...' : 'Fetching...'
                        : s.lyrics}
                    </Text>
                  )}
                  <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 4 }}>
                    {syncedLines.length > 0 && !editingLyrics && (
                      <TouchableOpacity
                        onPress={() => {
                          hapticTap('selection');
                          setShowSyncBar((v) => !v);
                        }}
                        style={[
                          styles.pillBtn, styles.pillBtnSm,
                          {
                            
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            borderWidth: 0.8,
                            borderColor:
                              showSyncBar || Math.round(lyricOffsetSec * 1000) !== 0
                                ? accent
                                : 'rgba(255,255,255,0.22)',
                            backgroundColor:
                              showSyncBar || Math.round(lyricOffsetSec * 1000) !== 0
                                ? 'rgba(255,255,255,0.20)'
                                : 'rgba(255,255,255,0.12)',
                          },
                        ]}>
                        <Text style={[styles.pillTxt, styles.pillTxtSm, { fontSize: 10.5, fontVariant: ['tabular-nums'] }]}>
                          {Math.round(lyricOffsetSec * 1000) > 0
                            ? `+${Math.round(lyricOffsetSec * 1000)}ms`
                            : `${Math.round(lyricOffsetSec * 1000)}ms`}
                        </Text>
                      </TouchableOpacity>
                    )}
                    {!editingLyrics && (syncedLines.length > 0 || plainLyrics.trim().length > 0) && (
                      <>
                        <TouchableOpacity
                          disabled={isSyncingThisTrack}
                          onPress={() => {
                            const raw =
                              plainLyrics && parseLRC(plainLyrics).length === 0
                                ? plainLyrics
                                : syncedLines.length > 0
                                  ? syncedLines.map((l) => l.text).join('\n')
                                  : (plainLyrics || lyrics || '');
                            void runAutoSync(track, raw, true);
                          }}
                          style={[
                            styles.pillBtn, styles.pillBtnSm,
                            {
                              
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              borderWidth: 0.8,
                              borderColor: isSyncingThisTrack ? accent : 'rgba(255,255,255,0.22)',
                              backgroundColor: isSyncingThisTrack ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.12)',
                              opacity: isSyncingThisTrack ? 0.78 : 1,
                            },
                          ]}>
                          <WaveformSvgIcon size={11} color={isSyncingThisTrack ? accent : '#FFFFFF'} />
                          <Text style={[styles.pillTxt, styles.pillTxtSm]}>
                            {isSyncingThisTrack
                              ? (isRTL ? 'مزامنة...' : 'Syncing...')
                              : (isRTL ? 'مزامنة تلقائية' : 'Auto-Sync')}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setShowShareLyrics(true)}
                          style={[styles.pillBtn, styles.pillBtnSm, { borderWidth: 0.8, borderColor: 'rgba(255,255,255,0.22)', backgroundColor: 'rgba(255,255,255,0.12)' }]}>
                          <Text style={[styles.pillTxt, styles.pillTxtSm]}>{isRTL ? 'مشاركة' : 'Share'}</Text>
                        </TouchableOpacity>
                      </>
                    )}
                    {editingLyrics ? (
                      <TouchableOpacity
                        onPress={saveDraftAndClose}
                        style={[
                          styles.pillBtn, styles.pillBtnSm,
                          {
                            backgroundColor: accent,
                            borderWidth: 0.8,
                            borderColor: accent,
                            paddingHorizontal: 12,
                          },
                        ]}>
                        <Text style={[styles.pillTxt, styles.pillTxtSm, { color: getContrastTextColor(accent), fontWeight: '800' }]}>
                          {s.save}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                    {!editingLyrics && (
                      <TouchableOpacity
                        onPress={handleGeminiTranscribeLyrics}
                        disabled={isTranscribingGemini}
                        accessibilityLabel="Transcribe lyrics with Gemini"
                        style={[
                          styles.pillBtn, styles.pillBtnSm,
                          {
                            
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            borderWidth: 0.8,
                            borderColor: isTranscribingGemini ? accent : 'rgba(255,255,255,0.22)',
                            backgroundColor: isTranscribingGemini ? 'rgba(255,255,255,0.20)' : 'rgba(255,255,255,0.12)',
                            opacity: isTranscribingGemini ? 0.78 : 1,
                          },
                        ]}>
                        {isTranscribingGemini ? (
                          <ActivityIndicator size="small" color="#FFFFFF" style={{ transform: [{ scale: 0.65 }] }} />
                        ) : null}
                        <Text style={[styles.pillTxt, styles.pillTxtSm]}>lyrics</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      onPress={() => {
                        Keyboard.dismiss();
                        if (editingLyrics) {
                          setEditingLyrics(false);
                          setShowLrcSearch(false);
                        } else {
                          openLyricsEditor(lyrics || plainLyrics || '');
                        }
                      }}
                      style={[styles.pillBtn, styles.pillBtnSm, { borderWidth: 0.8, borderColor: 'rgba(255,255,255,0.22)', backgroundColor: 'rgba(255,255,255,0.12)' }]}>
                      <Text style={[styles.pillTxt, styles.pillTxtSm]}>{editingLyrics ? s.cancel : isRTL ? 'تعديل' : 'Edit'}</Text>
                    </TouchableOpacity>
                    {!editingLyrics &&
                      onDeleteLyrics &&
                      (Boolean(lyrics?.trim()) || Boolean(plainLyrics?.trim()) || syncedLines.length > 0) && (
                        <TouchableOpacity
                          onPress={() => {
                            hapticTap('medium');
                            Alert.alert(
                              isRTL ? 'حذف الكلمات نهائياً' : 'Delete Lyrics Permanently',
                              isRTL
                                ? 'هل تريد حذف كلمات هذا المقطع نهائياً؟ يمكنك إضافتها لاحقاً عبر التعديل أو المزامنة.'
                                : 'Permanently delete lyrics for this track? You can always add them again later via Edit or Auto-Sync.',
                              [
                                { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
                                {
                                  text: isRTL ? 'حذف نهائي' : 'Delete',
                                  style: 'destructive',
                                  onPress: () => {
                                    onDeleteLyrics(track.id);
                                    setSyncedLines([]);
                                    setPlainLyrics('');
                                    setLyricsSource('none');
                                    setAutoSyncStatusMsg(null);
                                    setAutoSyncIsError(false);
                                    setEditingLyrics(false);
                                  },
                                },
                              ],
                            );
                          }}
                          accessibilityLabel={isRTL ? 'حذف الكلمات نهائياً' : 'Delete lyrics permanently'}
                          style={[
                            styles.pillBtn, styles.pillBtnSm,
                            {
                              
                              borderWidth: 0.8,
                              borderColor: 'rgba(255,69,58,0.45)',
                              backgroundColor: 'rgba(255,69,58,0.16)',
                              alignItems: 'center',
                              justifyContent: 'center',
                            },
                          ]}>
                          <TrashIcon size={11} color="#FF453A" />
                        </TouchableOpacity>
                      )}
                  </View>
                </View>

                {(isSyncingThisTrack || autoSyncStatusMsg) && !editingLyrics && (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginTop: 8,
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 12,
                      backgroundColor: autoSyncIsError ? 'rgba(255,69,58,0.18)' : 'rgba(255,255,255,0.10)',
                      borderWidth: 0.8,
                      borderColor: autoSyncIsError ? 'rgba(255,69,58,0.48)' : 'rgba(255,255,255,0.16)',
                      gap: 8,
                    }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
                      {isSyncingThisTrack ? (
                        <ActivityIndicator size="small" color={accent} />
                      ) : (
                        <WaveformSvgIcon size={14} color={autoSyncIsError ? '#FF6B6B' : accent} />
                      )}
                      <Text
                        numberOfLines={3}
                        style={{
                          flex: 1,
                          color: autoSyncIsError ? '#FFD4D1' : 'rgba(255,255,255,0.9)',
                          fontSize: 12,
                          fontWeight: '600',
                        }}>
                        {isSyncingThisTrack ? autoSyncProgress : autoSyncStatusMsg}
                      </Text>
                    </View>
                    {!isSyncingThisTrack && autoSyncStatusMsg && (
                      <TouchableOpacity
                        onPress={() => {
                          setAutoSyncStatusMsg(null);
                          setAutoSyncIsError(false);
                        }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                        <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: '700' }}>✕</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {syncedLines.length > 0 && !editingLyrics && showSyncBar && (
                  <View
                    style={{
                      flexDirection: 'row',
                      marginTop: 8,
                      padding: 4,
                      borderRadius: 18,
                      backgroundColor: 'rgba(255,255,255,0.10)',
                      borderWidth: 0.8,
                      borderColor: 'rgba(255,255,255,0.18)',
                      gap: 6,
                    }}>
                    {[
                      { label: '−0.5s', delta: -0.5 },
                      { label: '−50ms', delta: -0.05 },
                      { label: '0ms', reset: true },
                      { label: '+50ms', delta: 0.05 },
                      { label: '+0.5s', delta: 0.5 },
                    ].map((b) => {
                      const activeZero = b.reset && Math.round(lyricOffsetSec * 1000) === 0;
                      return (
                        <TouchableOpacity
                          key={b.label}
                          onPress={() => {
                            hapticTap('selection');
                            if (b.reset) {
                              setLyricOffsetSec(0);
                              saveLyricOffset(track, 0).catch(() => {});
                            } else {
                              setLyricOffsetSec((v) => {
                                const next = Math.max(-10, Math.min(10, Number((v + (b.delta || 0)).toFixed(3))));
                                saveLyricOffset(track, next).catch(() => {});
                                return next;
                              });
                            }
                          }}
                          style={{
                            flex: 1,
                            minHeight: 36,
                            borderRadius: 14,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: activeZero ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.10)',
                          }}>
                          <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                            {b.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>

              {editingLyrics ? (
                <View style={{ flex: 1, gap: 10, paddingBottom: keyboardHeight > 0 ? Math.max(0, keyboardHeight - 16) : 0 }}>
                  <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={{ flex: 1, minWidth: 120, color: '#FFFFFFAA', fontSize: 11.5, textAlign: isRTL ? 'right' : 'left' }}>
                      {isRTL
                        ? 'لصق LRC / بحث / استماع'
                        : 'Paste LRC / Search / Listen'}
                    </Text>
                    <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', gap: 6 }}>
                      <TouchableOpacity
                        onPress={handleListenForLyrics}
                        disabled={listeningAudio}
                        style={[
                          styles.pillBtn, styles.pillBtnSm,
                          { borderColor: accent },
                        ]}>
                        <Text style={[styles.pillTxt, styles.pillTxtSm]}>
                          {listeningAudio
                            ? isRTL ? 'جاري الاستماع...' : 'Listening...'
                            : isRTL ? 'اسمع الأغنية وجيب الكلمات' : 'Listen & Get Lyrics'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          Keyboard.dismiss();
                          setShowGeminiLyrics(true);
                        }}
                        style={[
                          styles.pillBtn, styles.pillBtnSm,
                          {
                            flexDirection: isRTL ? 'row-reverse' : 'row',
                            alignItems: 'center',
                            gap: 5,
                            borderWidth: 0.8,
                            borderColor: 'rgba(255,255,255,0.22)',
                          },
                        ]}>
                        <GlobeSvgIcon size={11} color="#FFFFFF" />
                        <Text style={[styles.pillTxt, styles.pillTxtSm]}>
                          {isRTL ? 'بحث جوجل' : 'Search Google'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setShowLrcSearch((v) => !v)}
                        style={[
                          styles.pillBtn, styles.pillBtnSm,
                          showLrcSearch && { backgroundColor: accent, borderColor: accent },
                        ]}>
                        <Text style={[styles.pillTxt, styles.pillTxtSm, showLrcSearch && { color: getContrastTextColor(accent) }]}>
                          {isRTL ? 'بحث في LRCLIB' : 'Search LRCLIB'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  {listenStatusMsg ? (
                    <Text style={{ color: '#FFBF69', fontSize: 12, textAlign: isRTL ? 'right' : 'left' }}>
                      {listenStatusMsg}
                    </Text>
                  ) : null}

                  {showLrcSearch ? (
                    <View style={styles.lrcSearchBox}>
                      <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', gap: 8 }}>
                        <TextInput
                          value={lrcSearchTitle}
                          onChangeText={setLrcSearchTitle}
                          placeholder={isRTL ? 'اسم الأغنية' : 'Song title'}
                          placeholderTextColor="#888"
                          style={[styles.lrcSearchInput, { flex: 1.2, textAlign: isRTL ? 'right' : 'left' }]}
                          returnKeyType="search"
                          onSubmitEditing={runLrcSearch}
                        />
                        <TextInput
                          value={lrcSearchArtist}
                          onChangeText={setLrcSearchArtist}
                          placeholder={isRTL ? 'الفنان (اختياري)' : 'Artist (optional)'}
                          placeholderTextColor="#888"
                          style={[styles.lrcSearchInput, { flex: 1, textAlign: isRTL ? 'right' : 'left' }]}
                          returnKeyType="search"
                          onSubmitEditing={runLrcSearch}
                        />
                        <TouchableOpacity
                          onPress={runLrcSearch}
                          disabled={lrcSearching}
                          style={[styles.lrcSearchBtn, { backgroundColor: accent }]}>
                          {lrcSearching ? (
                            <ActivityIndicator size="small" color={getContrastTextColor(accent)} />
                          ) : (
                            <Text style={[styles.lrcSearchBtnTxt, { color: getContrastTextColor(accent) }]}>
                              {isRTL ? 'بحث' : 'Go'}
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>

                      <ScrollView
                        style={{ maxHeight: 230 }}
                        keyboardShouldPersistTaps="handled"
                        keyboardDismissMode="interactive"
                        showsVerticalScrollIndicator={false}
                        contentContainerStyle={{ gap: 6, paddingTop: 6 }}>
                        {lrcResults.map((cand) => (
                          <TouchableOpacity
                            key={cand.id}
                            onPress={() => {
                              const chosen = cand.syncedLyrics || cand.plainLyrics;
                              if (chosen) {
                                Keyboard.dismiss();
                                onSaveLyrics(chosen);
                                setShowLrcSearch(false);
                                setEditingLyrics(false);
                              }
                            }}
                            style={[styles.lrcResultRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                            <View style={{ flex: 1 }}>
                              <Text numberOfLines={1} style={[styles.lrcResultTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
                                {cand.trackName || (isRTL ? 'بدون عنوان' : 'Untitled')}
                              </Text>
                              <Text numberOfLines={1} style={[styles.lrcResultSub, { textAlign: isRTL ? 'right' : 'left' }]}>
                                {cand.artistName || (isRTL ? 'فنان غير معروف' : 'Unknown Artist')}
                                {cand.duration > 0 ? ` · ${fmtTime(cand.duration)}` : ''}
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.lrcBadge,
                                cand.isSynced
                                  ? { backgroundColor: accent }
                                  : { backgroundColor: 'rgba(255,255,255,0.14)' },
                              ]}>
                              <Text
                                style={[
                                  styles.lrcBadgeTxt,
                                  { color: cand.isSynced ? getContrastTextColor(accent) : '#FFFFFFDD' },
                                ]}>
                                {cand.isSynced ? (isRTL ? 'متزامنة' : 'Synced') : isRTL ? 'نصية' : 'Plain'}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        ))}
                        {lrcSearchedOnce && !lrcSearching && lrcResults.length === 0 && (
                          <Text style={{ color: '#FFFFFF88', fontSize: 12.5, textAlign: 'center', paddingVertical: 12 }}>
                            {isRTL ? 'لم يتم العثور على نتائج في LRCLIB' : 'No LRCLIB results found'}
                          </Text>
                        )}
                      </ScrollView>
                    </View>
                  ) : null}

                  {editingLyrics && (isSyncingThisTrack || (autoSyncIsError && autoSyncStatusMsg)) ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        marginBottom: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 10,
                        backgroundColor: autoSyncIsError ? 'rgba(255,69,58,0.20)' : 'rgba(255,255,255,0.10)',
                        alignSelf: isRTL ? 'flex-end' : 'flex-start',
                      }}>
                      {isSyncingThisTrack ? (
                        <ActivityIndicator size="small" color={accent} />
                      ) : (
                        <WaveformSvgIcon size={13} color="#FF6B6B" />
                      )}
                      <Text style={{ color: autoSyncIsError ? '#FFD4D1' : 'rgba(255,255,255,0.88)', fontSize: 12, fontWeight: '600' }}>
                        {isSyncingThisTrack ? (autoSyncProgress || (isRTL ? 'جاري المزامنة التلقائية...' : 'Auto-syncing...')) : autoSyncStatusMsg}
                      </Text>
                    </View>
                  ) : null}
                  <TextInput
                    multiline
                    scrollEnabled
                    textAlignVertical="top"
                    value={draft}
                    onChangeText={handleDraftChange}
                    inputAccessoryViewID={Platform.OS === 'ios' ? LYRICS_EDITOR_ACCESSORY_ID : undefined}
                    style={[styles.lyricsInput, { flex: 1, textAlign: isRTL ? 'right' : 'left' }]}
                    placeholderTextColor="#888"
                    placeholder={isRTL ? 'اكتب أو الصق كلمات الأغنية هنا...' : 'Paste lyrics here...'}
                  />
                  {keyboardHeight === 0 ? (
                    <TouchableOpacity
                      onPress={saveDraftAndClose}
                      style={[styles.saveBtn, { backgroundColor: accent }]}>
                      <Text style={[styles.saveTxt, { color: getContrastTextColor(accent) }]}>{s.save}</Text>
                    </TouchableOpacity>
                  ) : null}
                  {Platform.OS === 'ios' && (
                    <InputAccessoryView nativeID={LYRICS_EDITOR_ACCESSORY_ID}>
                      <View
                        style={{
                          flexDirection: isRTL ? 'row-reverse' : 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          paddingHorizontal: 14,
                          paddingVertical: 8,
                          backgroundColor: '#1C1C22',
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: 'rgba(255,255,255,0.20)',
                        }}>
                        <TouchableOpacity
                          onPress={() => Keyboard.dismiss()}
                          hitSlop={{ top: 8, bottom: 8, left: 10, right: 10 }}
                          style={{
                            paddingHorizontal: 14,
                            paddingVertical: 6,
                            borderRadius: 16,
                            backgroundColor: 'rgba(255,255,255,0.14)',
                          }}>
                          <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' }}>
                            {isRTL ? 'إخفاء الكيبورد' : 'Done'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={saveDraftAndClose}
                          hitSlop={{ top: 8, bottom: 8, left: 10, right: 10 }}
                          style={{
                            paddingHorizontal: 16,
                            paddingVertical: 6,
                            borderRadius: 16,
                            backgroundColor: accent,
                          }}>
                          <Text style={{ color: getContrastTextColor(accent), fontSize: 13.5, fontWeight: '800' }}>
                            {s.save}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </InputAccessoryView>
                  )}
                </View>
              ) : loadingLyrics && syncedLines.length === 0 && !plainLyrics ? (
                <View style={styles.centerEmpty}>
                  <ActivityIndicator color="#FFFFFF" size="large" />
                  <Text style={styles.emptyTxt}>
                    {cascadeStatusText || (isRTL ? 'جاري البحث عن الكلمات المتزامنة...' : 'Finding synced lyrics...')}
                  </Text>
                </View>
              ) : syncedLines.length > 0 ? (
                <SyncedLyricsList
                  syncedLines={syncedLines}
                  trackId={track.id}
                  currentTime={propCurrentTime}
                  total={total}
                  isPlaying={isPlaying}
                  isBuffering={isBuffering}
                  playbackSpeed={playbackSpeed}
                  outputLatency={outputLatency}
                  lyricOffsetSec={lyricOffsetSec}
                  editingLyrics={editingLyrics}
                  bgHex={domColors?.background || '#0A0A0E'}
                  isRTL={isRTL}
                  onSeek={onSeek}
                  onHapticTap={hapticTap}
                />
              ) : plainLyrics ? (
                <ScrollView style={{ flex: 1, width: '100%' }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 14, paddingBottom: 60 }}>
                  <Text style={[styles.lyricsBody, { textAlign: isArabicLine(plainLyrics) ? 'right' : 'left' }]}>
                    {plainLyrics}
                  </Text>
                </ScrollView>
              ) : (
                <View style={styles.centerEmpty}>
                  <Text style={{ fontSize: 38, color: 'rgba(255,255,255,0.28)' }}>❞</Text>
                  <Text style={styles.emptyTxt}>
                    {isRTL ? 'لم يتم العثور على كلمات تلقائياً' : "Couldn't find matching lyrics automatically"}
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      Keyboard.dismiss();
                      setShowGeminiLyrics(true);
                    }}
                    style={[
                      styles.pillBtn,
                      {
                        marginTop: 8,
                        paddingHorizontal: 20,
                        paddingVertical: 11,
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                        gap: 7,
                        backgroundColor: 'rgba(255,255,255,0.14)',
                        borderWidth: 0.8,
                        borderColor: 'rgba(255,255,255,0.26)',
                      },
                    ]}>
                    <GlobeSvgIcon size={15} color="#FFFFFF" />
                    <Text style={[styles.pillTxt, { fontSize: 13.5, fontWeight: '600' }]}>
                      {isRTL ? 'بحث جوجل' : 'Search Google'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </Animated.View>
          )}

          {/* Clean Centered Bright Square Artwork (Apple Music Default) */}
          {panel === 'art' && (
            <Animated.View
              style={{
                flex: 1,
                width: '100%',
                opacity: panelAnim,
                transform: [{ translateY: panelTranslateY }],
              }}>
              <View {...artPanResponder.panHandlers} style={[styles.artWrap, { direction: 'ltr' }]}>
                <Animated.View
                  style={[
                    styles.artShadowBox,
                    {
                      opacity: artSlideOpacity,
                      shadowOpacity: isPlaying ? 0.48 : 0.24,
                      transform: [{ translateX: artSwipeX }, { scale: combinedArtScale }],
                    },
                  ]}>
                  <Artwork
                    uri={track.artworkURL}
                    videoUri={getTrackVideoThumbUri(track)}
                    size={artSize}
                    radius={20}
                    accent={accent}
                    iconSize={72}
                    highRes={true}
                  />
                </Animated.View>
                {/* Physical LEFT double-tap zone (-10s even in RTL) */}
                <TouchableOpacity
                  activeOpacity={1}
                  onPress={() => handleCoverSideTap('left')}
                  accessibilityLabel="Double tap left to seek back 10 seconds"
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: 0,
                    width: '40%',
                    alignItems: 'flex-start',
                    justifyContent: 'center',
                    paddingLeft: 14,
                  }}>
                  {doubleTapSide === 'left' && (
                    <Animated.View
                      pointerEvents="none"
                      style={{
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: rippleAnim.interpolate({ inputRange: [0, 0.15, 0.75, 1], outputRange: [0, 1, 0.95, 0] }),
                        transform: [{ scale: rippleAnim.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0.76, 1.04, 1.1] }) }],
                      }}>
                      <Animated.View
                        style={{
                          position: 'absolute',
                          width: 72,
                          height: 72,
                          borderRadius: 36,
                          backgroundColor: 'rgba(255,255,255,0.20)',
                          borderWidth: 1,
                          borderColor: 'rgba(255,255,255,0.38)',
                          opacity: rippleAnim.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0.75, 0.35, 0] }),
                          transform: [{ scale: rippleAnim.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1.45] }) }],
                        }}
                      />
                      <View
                        style={{
                          backgroundColor: 'rgba(20,22,28,0.62)',
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: 'rgba(255,255,255,0.34)',
                          paddingHorizontal: 13,
                          paddingVertical: 8,
                          borderRadius: 999,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                        }}>
                        <SeekBack10Icon size={18} color="#FFFFFF" />
                        <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>-10s</Text>
                      </View>
                    </Animated.View>
                  )}
                </TouchableOpacity>
                {/* Physical RIGHT double-tap zone (+10s even in RTL) */}
                <TouchableOpacity
                  activeOpacity={1}
                  onPress={() => handleCoverSideTap('right')}
                  accessibilityLabel="Double tap right to seek forward 10 seconds"
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    right: 0,
                    width: '40%',
                    alignItems: 'flex-end',
                    justifyContent: 'center',
                    paddingRight: 14,
                  }}>
                  {doubleTapSide === 'right' && (
                    <Animated.View
                      pointerEvents="none"
                      style={{
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: rippleAnim.interpolate({ inputRange: [0, 0.15, 0.75, 1], outputRange: [0, 1, 0.95, 0] }),
                        transform: [{ scale: rippleAnim.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0.76, 1.04, 1.1] }) }],
                      }}>
                      <Animated.View
                        style={{
                          position: 'absolute',
                          width: 72,
                          height: 72,
                          borderRadius: 36,
                          backgroundColor: 'rgba(255,255,255,0.20)',
                          borderWidth: 1,
                          borderColor: 'rgba(255,255,255,0.38)',
                          opacity: rippleAnim.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0.75, 0.35, 0] }),
                          transform: [{ scale: rippleAnim.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1.45] }) }],
                        }}
                      />
                      <View
                        style={{
                          backgroundColor: 'rgba(20,22,28,0.62)',
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: 'rgba(255,255,255,0.34)',
                          paddingHorizontal: 13,
                          paddingVertical: 8,
                          borderRadius: 999,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                        }}>
                        <SeekForward10Icon size={18} color="#FFFFFF" />
                        <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>+10s</Text>
                      </View>
                    </Animated.View>
                  )}
                </TouchableOpacity>
              </View>
              <View style={[styles.titleRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start', overflow: 'hidden' }}>
                  <MarqueeText
                    text={cleanTrackTitle(track.title)}
                    isRTL={isRTL}
                    style={styles.mainTitle}
                  />
                  <Text numberOfLines={1} style={styles.mainSub}>
                    {track.artist || ''}
                  </Text>
                </View>
                <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={triggerFavPop}
                    accessibilityLabel={isRTL ? 'المفضلة' : 'Favorite'}
                    style={styles.frostedCircleBtn}>
                    <Animated.View style={{ transform: [{ scale: favPop }] }}>
                      <HeartVectorIcon size={18} color={isFavorite ? '#FF375F' : '#FFFFFF'} filled={isFavorite} />
                    </Animated.View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={() => toggleToolsBar(true)}
                    accessibilityLabel={isRTL ? 'المزيد' : 'More options'}
                    style={styles.frostedCircleBtn}>
                    <MoreDotsIcon size={17} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </View>
              {autoSyncIsError && autoSyncStatusMsg && (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginTop: 6,
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 12,
                    backgroundColor: 'rgba(255,69,58,0.18)',
                    borderWidth: 0.8,
                    borderColor: 'rgba(255,69,58,0.48)',
                    gap: 8,
                  }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
                    <WaveformSvgIcon size={13} color="#FF6B6B" />
                    <Text numberOfLines={2} style={{ flex: 1, color: '#FFD4D1', fontSize: 12, fontWeight: '600' }}>
                      {autoSyncStatusMsg}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      setAutoSyncStatusMsg(null);
                      setAutoSyncIsError(false);
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: '700' }}>✕</Text>
                  </TouchableOpacity>
                </View>
              )}
            </Animated.View>
          )}

          {/* Queue View */}
          {panel === 'queue' && (
            <Animated.View
              style={[
                styles.midPanel,
                { opacity: panelAnim, transform: [{ translateY: panelTranslateY }] },
              ]}>
              <View style={[styles.panelHeader, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                <Text style={styles.panelTitle}>{s.playingNext}</Text>
                <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={() => { hapticTap('selection'); onToggleShuffle(); }}
                    accessibilityLabel={isRTL ? 'تبديل عشوائي' : 'Shuffle'}
                    style={[
                      styles.queueModePill,
                      isShuffle && { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
                    ]}>
                    <ShuffleSvgIcon size={16} color={isShuffle ? '#121216' : '#FFFFFFEE'} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={() => { hapticTap('selection'); onCycleRepeat(); }}
                    accessibilityLabel={isRTL ? 'تكرار' : 'Repeat'}
                    style={[
                      styles.queueModePill,
                      repeatMode !== 'off' && { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
                    ]}>
                    <RepeatSvgIcon size={16} color={repeatMode !== 'off' ? '#121216' : '#FFFFFFEE'} one={repeatMode === 'one'} />
                  </TouchableOpacity>
                  {queue.length > 1 && (
                    <TouchableOpacity onPress={onClearQueue} style={styles.pillBtn}>
                      <Text style={styles.pillTxt}>{s.clearQueue}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
              <ScrollView showsVerticalScrollIndicator={false}>
                {queue.map((item, idx) => (
                  <Animated.View
                    key={`${item.id}-${idx}`}
                    style={[
                      styles.queueRow,
                      { flexDirection: isRTL ? 'row-reverse' : 'row' },
                      liftedQueueId === item.id && {
                        backgroundColor: 'rgba(255,255,255,0.12)',
                        borderRadius: 14,
                        shadowColor: '#000',
                        shadowOpacity: 0.35,
                        shadowRadius: 10,
                        shadowOffset: { width: 0, height: 4 },
                        transform: [{ scale: queueLiftAnim as any }],
                      },
                    ]}>
                    <TouchableOpacity
                      onPress={() => onSelectTrack(item)}
                      style={{ flex: 1, flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
                      <View style={{ position: 'relative' }}>
                        <Artwork uri={item.artworkURL} videoUri={getTrackVideoThumbUri(item)} size={44} radius={8} accent={accent} iconSize={16} />
                        {idx === currentIndex && (
                          <LiveEqOverlay isPlaying={isPlaying} radius={8} barHeight={14} barWidth={2.5} />
                        )}
                      </View>
                      <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: idx === currentIndex ? '#FFFFFF' : '#DDDDDD',
                            fontWeight: idx === currentIndex ? '700' : '500',
                            fontSize: 15,
                          }}>
                          {cleanTrackTitle(item.title)}
                        </Text>
                        <Text numberOfLines={1} style={{ color: '#AAA', fontSize: 12 }}>{item.artist}</Text>
                      </View>
                    </TouchableOpacity>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      {onMoveQueueItem && idx > 0 && (
                        <TouchableOpacity
                          onPress={() => handleQueueMove(idx, idx - 1, item.id)}
                          hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                          style={styles.syncStepBtn}>
                          <Text style={{ color: '#FFFFFFCC', fontSize: 12, fontWeight: '800' }}>↑</Text>
                        </TouchableOpacity>
                      )}
                      {onMoveQueueItem && idx < queue.length - 1 && (
                        <TouchableOpacity
                          onPress={() => handleQueueMove(idx, idx + 1, item.id)}
                          hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                          style={styles.syncStepBtn}>
                          <Text style={{ color: '#FFFFFFCC', fontSize: 12, fontWeight: '800' }}>↓</Text>
                        </TouchableOpacity>
                      )}
                      {onRemoveQueueItem && queue.length > 1 && idx !== currentIndex && (
                        <TouchableOpacity
                          onPress={() => onRemoveQueueItem(idx)}
                          hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                          style={[styles.syncStepBtn, { backgroundColor: 'rgba(255,69,58,0.20)' }]}>
                          <Text style={{ color: '#FF6B6B', fontSize: 14, fontWeight: '800' }}>×</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </Animated.View>
                ))}
              </ScrollView>
            </Animated.View>
          )}

          {/* Scrubber, 3-Button Transport, Native Volume Slider & 3-Icon Footer */}
          {!(editingLyrics && keyboardHeight > 0) && (
          <>
          <PlayerScrubber
            visible={visible}
            propCurrentTime={propCurrentTime}
            total={total}
            isBuffering={isBuffering}
            playbackSpeed={playbackSpeed}
            sleepMinLeft={sleepMinLeft}
            isRTL={isRTL}
            onSeek={onSeek}
            onHapticTap={hapticTap}
          />

          {/* Apple Music Transport: ONLY 3 Large Clean Borderless Buttons (Strict LTR) */}
          <View style={[styles.transport, { direction: 'ltr', flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center' }]}>
            <TouchableOpacity
              activeOpacity={1}
              onPressIn={() => pressSpringIn(prevScale, 0.92)}
              onPressOut={() => pressSpringOut(prevScale)}
              onPress={() => { lastSwipeDirRef.current = -1; hapticTap('light'); onPrev(); }}
              hitSlop={{ top: 14, bottom: 14, left: 16, right: 16 }}
              accessibilityLabel="Previous"
              style={styles.transportBtn}>
              <Animated.View style={{ transform: [{ scale: prevScale }] }}>
                <PrevIcon size={32} color="#FFFFFF" />
              </Animated.View>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={1}
              onPressIn={() => pressSpringIn(playScale, 0.92)}
              onPressOut={() => pressSpringOut(playScale)}
              onPress={() => { hapticTap('light'); onTogglePlay(); }}
              hitSlop={{ top: 14, bottom: 14, left: 16, right: 16 }}
              accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
              style={styles.transportPlayBtn}>
              <Animated.View style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', transform: [{ scale: playScale }] }}>
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    opacity: playMorphAnim,
                    transform: [
                      {
                        scale: playMorphAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.65, 1],
                        }),
                      },
                    ],
                  }}>
                  <PauseIcon size={38} color="#FFFFFF" />
                </Animated.View>
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    opacity: playMorphAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [1, 0],
                    }),
                    transform: [
                      {
                        scale: playMorphAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [1, 0.65],
                        }),
                      },
                    ],
                  }}>
                  <PlayIcon size={38} color="#FFFFFF" />
                </Animated.View>
              </Animated.View>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={1}
              onPressIn={() => pressSpringIn(nextScale, 0.92)}
              onPressOut={() => pressSpringOut(nextScale)}
              onPress={() => { lastSwipeDirRef.current = 1; hapticTap('light'); onNext(); }}
              hitSlop={{ top: 14, bottom: 14, left: 16, right: 16 }}
              accessibilityLabel="Next"
              style={styles.transportBtn}>
              <Animated.View style={{ transform: [{ scale: nextScale }] }}>
                <NextIcon size={32} color="#FFFFFF" />
              </Animated.View>
            </TouchableOpacity>
          </View>

          {/* Native iOS Volume Slider (MPVolumeView, Strict LTR) with #19 Volume Icon Pop */}
          {IDVolumeSliderView ? (
            <View
              onTouchStart={() => triggerVolIconPop(true)}
              onTouchEnd={() => triggerVolIconPop(false)}
              onTouchCancel={() => triggerVolIconPop(false)}
              style={[styles.volumeRow, { direction: 'ltr' }]}>
              <Animated.View style={{ transform: [{ scale: volIconScale }] }}>
                <VolumeLowSvgIcon size={15} color="rgba(255,255,255,0.72)" />
              </Animated.View>
              <IDVolumeSliderView style={styles.volumeSlider} tintColor="#FFFFFF" />
              <Animated.View style={{ transform: [{ scale: volIconScale }] }}>
                <VolumeHighSvgIcon size={16} color="rgba(255,255,255,0.72)" />
              </Animated.View>
            </View>
          ) : null}

          {/* Exact Apple Music 3-Icon Footer: Lyrics | AirPlay | Queue */}
          <View style={[styles.footerBar, { direction: 'ltr' }]}>
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => {
                hapticTap('selection');
                switchPanel((p) => (p === 'lyrics' ? 'art' : 'lyrics'));
              }}
              accessibilityLabel={isRTL ? 'الكلمات' : 'Lyrics'}
              style={[styles.footerIconBtn, panel === 'lyrics' && styles.footerIconActive]}>
              <LyricsBubbleSvgIcon size={21} color={panel === 'lyrics' ? '#FFFFFF' : 'rgba(255,255,255,0.68)'} active={panel === 'lyrics'} />
            </TouchableOpacity>

            <View style={styles.footerIconBtn}>
              {IDRoutePickerView ? (
                <IDRoutePickerView style={{ width: 24, height: 24 }} tintColor="rgba(255,255,255,0.78)" activeTintColor={accent} />
              ) : null}
            </View>

            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => {
                hapticTap('selection');
                switchPanel((p) => (p === 'queue' ? 'art' : 'queue'));
              }}
              accessibilityLabel={isRTL ? 'قائمة الانتظار' : 'Queue'}
              style={[styles.footerIconBtn, panel === 'queue' && styles.footerIconActive]}>
              <QueueListSvgIcon size={21} color={panel === 'queue' ? '#FFFFFF' : 'rgba(255,255,255,0.68)'} />
            </TouchableOpacity>
          </View>
          </>
          )}
        </SafeAreaView>

        {/* Liquid Glass ⋯ Player Tools Bottom Sheet */}
        {showToolsBar && (
          <View style={styles.sheetBackdrop} pointerEvents="box-none">
            <Animated.View
              style={[
                StyleSheet.absoluteFillObject,
                {
                  backgroundColor: 'rgba(0,0,0,0.48)',
                  opacity: toolsAnim,
                },
              ]}>
              <TouchableOpacity
                activeOpacity={1}
                onPress={() => toggleToolsBar(false)}
                style={StyleSheet.absoluteFillObject}
              />
            </Animated.View>
            <Animated.View
              {...toolsSheetPan.panHandlers}
              style={[
                styles.toolsSheet,
                {
                  opacity: toolsAnim,
                  transform: [
                    {
                      translateY: Animated.add(
                        toolsAnim.interpolate({ inputRange: [0, 1], outputRange: [260, 0] }),
                        toolsSheetDragY,
                      ),
                    },
                  ],
                },
              ]}>
              <LiquidGlassLayer isDark={true} radius={28} variant="sheet" />
              <View style={styles.sheetGrabber} />

              {/* 1. Beat Haptics */}
              <View style={styles.sheetGroup}>
                <View style={[styles.sheetRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                    <HapticsWaveIcon size={20} color={hapticsEnabled ? accent : 'rgba(255,255,255,0.84)'} active={hapticsEnabled} />
                    <Text style={styles.sheetLabel}>{isRTL ? 'اهتزاز الإيقاع' : 'Beat Haptics'}</Text>
                  </View>
                  <Switch
                    value={hapticsEnabled}
                    trackColor={{ true: accent, false: 'rgba(255,255,255,0.22)' }}
                    ios_backgroundColor="rgba(255,255,255,0.22)"
                    onValueChange={() => {
                      hapticTap('selection');
                      onToggleHaptics();
                    }}
                  />
                </View>
                {hapticsEnabled && (
                  <View style={[styles.sheetPillRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                    {([
                      { key: 'light' as const, ar: 'خفيف', en: 'Light', ms: 12 },
                      { key: 'medium' as const, ar: 'متوسط', en: 'Medium', ms: 24 },
                      { key: 'strong' as const, ar: 'قوي', en: 'Strong', ms: 42 },
                    ]).map((opt) => {
                      const active = hapticsIntensity === opt.key;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          activeOpacity={0.78}
                          onPress={() => {
                            Vibration.vibrate(opt.ms);
                            onChangeHapticsIntensity?.(opt.key);
                          }}
                          style={[styles.sheetPill, active && { backgroundColor: accent, borderColor: accent }]}>
                          <Text style={[styles.sheetPillTxt, active && { color: getContrastTextColor(accent), fontWeight: '700' }]}>
                            {isRTL ? opt.ar : opt.en}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>

              <View style={styles.sheetDivider} />

              {/* 2. Sleep Timer */}
              <View style={styles.sheetGroup}>
                <View style={[styles.sheetRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
                    <SleepMoonIcon size={19} color={sleepMinLeft > 0 ? accent : 'rgba(255,255,255,0.84)'} bgColor="#1C1C22" />
                    <Text style={styles.sheetLabel}>{isRTL ? 'مؤقت النوم' : 'Sleep Timer'}</Text>
                  </View>
                  {sleepMinLeft > 0 ? (
                    <Text style={{ color: accent, fontSize: 13, fontWeight: '600' }}>
                      {isRTL ? `متبقي ${sleepMinLeft}د` : `${sleepMinLeft}m left`}
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.sheetPillRow, { flexDirection: 'row', direction: 'ltr' }]}>
                  {[0, 15, 30, 45, 60].map((m) => {
                    const active = m === 0 ? sleepMinLeft === 0 : sleepMinLeft > 0 && Math.abs(sleepMinLeft - m) <= 1;
                    return (
                      <TouchableOpacity
                        key={`slp-${m}`}
                        activeOpacity={0.78}
                        onPress={() => {
                          hapticTap('selection');
                          onSetSleep(m);
                        }}
                        style={[styles.sheetPill, active && { backgroundColor: accent, borderColor: accent }]}>
                        <Text style={[styles.sheetPillTxt, active && { color: getContrastTextColor(accent), fontWeight: '700' }]}>
                          {m === 0 ? (isRTL ? 'إيقاف' : 'Off') : `${m}m`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={styles.sheetDivider} />

              {/* 3. Repeat */}
              <View style={styles.sheetGroup}>
                <View style={[styles.sheetRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
                    <RepeatSvgIcon
                      size={19}
                      color={repeatMode !== 'off' ? accent : 'rgba(255,255,255,0.84)'}
                      one={repeatMode === 'one'}
                    />
                    <Text style={styles.sheetLabel}>{isRTL ? 'تكرار الأغنية' : 'Repeat'}</Text>
                  </View>
                  {repeatMode !== 'off' ? (
                    <Text style={{ color: accent, fontSize: 13, fontWeight: '600' }}>
                      {repeatMode === 'one'
                        ? (isRTL ? 'أغنية واحدة' : 'Repeat One')
                        : (isRTL ? 'القائمة كلها' : 'Repeat All')}
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.sheetPillRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  {([
                    { key: 'off' as const, ar: 'إيقاف', en: 'Off' },
                    { key: 'one' as const, ar: 'تكرار الأغنية', en: 'One' },
                    { key: 'all' as const, ar: 'تكرار القائمة', en: 'All' },
                  ]).map((opt) => {
                    const active = repeatMode === opt.key;
                    return (
                      <TouchableOpacity
                        key={`rep-${opt.key}`}
                        activeOpacity={0.78}
                        onPress={() => {
                          hapticTap('selection');
                          if (onSetRepeatMode) {
                            onSetRepeatMode(opt.key);
                          } else {
                            onCycleRepeat();
                          }
                        }}
                        style={[styles.sheetPill, active && { backgroundColor: accent, borderColor: accent }]}>
                        <Text style={[styles.sheetPillTxt, active && { color: getContrastTextColor(accent), fontWeight: '700' }]}>
                          {isRTL ? opt.ar : opt.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={styles.sheetDivider} />

              {/* 4. Playback Speed */}
              <View style={styles.sheetGroup}>
                <View style={[styles.sheetRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  <Text style={styles.sheetLabel}>{isRTL ? 'سرعة التشغيل' : 'Playback Speed'}</Text>
                  <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 13, fontWeight: '600' }}>{playbackSpeed}×</Text>
                </View>
                <View style={[styles.sheetPillRow, { flexDirection: 'row', direction: 'ltr' }]}>
                  {[0.75, 1, 1.25, 1.5, 2].map((spd) => {
                    const active = Math.abs(playbackSpeed - spd) < 0.01;
                    return (
                      <TouchableOpacity
                        key={`spd-${spd}`}
                        activeOpacity={0.78}
                        onPress={() => {
                          hapticTap('selection');
                          onChangeSpeed(spd);
                        }}
                        style={[styles.sheetPill, active && { backgroundColor: accent, borderColor: accent }]}>
                        <Text style={[styles.sheetPillTxt, active && { color: getContrastTextColor(accent), fontWeight: '700' }]}>
                          {spd}×
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* 4. Download Track (online only, not yet downloaded) */}
              {!isDownloaded && (track.isDownloadable || track.downloadURL) ? (
                <>
                  <View style={styles.sheetDivider} />
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => {
                      toggleToolsBar(false);
                      onDownload();
                    }}
                    style={[styles.sheetActionBtn, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                    <DownloadTrayIcon size={19} color="#FFFFFF" />
                    <Text style={styles.sheetLabel}>{isRTL ? 'تنزيل الأغنية' : 'Download Track'}</Text>
                  </TouchableOpacity>
                </>
              ) : null}

              {/* 5. Full-Screen Video (video tracks only) */}
              {isVideoTrack && (onOpenVideo || NativeVideoCover?.presentFullScreenVideo) ? (
                <>
                  <View style={styles.sheetDivider} />
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => {
                      toggleToolsBar(false);
                      openVideoFullScreen();
                    }}
                    style={[styles.sheetActionBtn, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                    <FullScreenSvgIcon size={19} color="#FFFFFF" />
                    <Text style={styles.sheetLabel}>{isRTL ? 'عرض الفيديو بملء الشاشة' : 'Full-Screen Video'}</Text>
                  </TouchableOpacity>
                </>
              ) : null}
            </Animated.View>
          </View>
        )}

        <LyricsShareModal
          visible={showShareLyrics}
          track={track}
          lines={
            syncedLines.length > 0
              ? syncedLines.map((l) => l.text)
              : plainLyrics
                  .split(/\r?\n/)
                  .map((x) => x.trim())
                  .filter(Boolean)
          }
          accent={accent}
          isRTL={isRTL}
          onClose={() => setShowShareLyrics(false)}
        />
        <GeminiLyricsModal
          visible={showGeminiLyrics}
          track={track}
          isRTL={isRTL}
          onClose={() => setShowGeminiLyrics(false)}
          onUseLyrics={(txt) => {
            const target = track;
            onSaveLyrics(txt, target?.id);
            const parsed = parseLRC(txt);
            setSyncedLines(parsed);
            setPlainLyrics(txt);
            setLyricsSource('custom');
            setEditingLyrics(false);
            setShowLrcSearch(false);
            if (target && txt.trim() && parsed.length === 0) {
              void runAutoSync(target, txt, false);
            }
          }}
          onOpenSettings={() => {
            setShowGeminiLyrics(false);
            handleDismissAnimated();
            onOpenGeminiSettings?.();
          }}
        />
      </View>
    </Animated.View>
  );
};

export const NowPlayingModal: React.FC<Props> = React.memo((props) => {
  if (!props.visible || !props.track) return null;
  return <NowPlayingModalInner {...props} />;
});

const styles = StyleSheet.create({
  modalHost: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 34,
    borderCurve: 'continuous',
    overflow: 'hidden',
    zIndex: 9990,
    elevation: 50,
  },
  root: { flex: 1, backgroundColor: '#0A0A0E' },
  safe: { flex: 1, paddingHorizontal: 22, paddingBottom: 14 },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(6,6,12,0.58)' },
  grabberZone: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 8,
    paddingBottom: 10,
  },
  grabberPill: {
    width: 38,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: 'rgba(255,255,255,0.34)',
  },
  frostedCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  artWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  artShadowBox: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 18 },
    shadowRadius: 28,
    elevation: 18,
  },
  compactHead: { alignItems: 'center', gap: 12, paddingVertical: 8 },
  compactTitle: { fontSize: 16.5, fontWeight: '700', letterSpacing: -0.3, color: '#FFFFFF' },
  compactSub: { fontSize: 14, fontWeight: '400', color: 'rgba(255,255,255,0.72)', marginTop: 1 },
  midPanel: { flex: 1, width: '100%', marginTop: 6, marginBottom: 6 },
  panelHeader: { alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  panelTitle: { fontSize: 18, fontWeight: '700', letterSpacing: -0.35, color: '#FFFFFF' },
  queueModePill: {
    width: 36,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  syncBadge: { color: 'rgba(255,255,255,0.78)', fontSize: 12.5, fontWeight: '700' },
  pillBtn: { backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  pillTxt: { color: '#FFF', fontSize: 12, fontWeight: '600' },
  pillBtnSm: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 12 },
  pillTxtSm: { fontSize: 10.5 },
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
  lyricRow: { paddingVertical: 3 },
  syncedLine: { fontWeight: '800', lineHeight: 35, letterSpacing: -0.2 },
  syncedLineActive: {
    color: '#FFFFFF',
    fontSize: 26,
    lineHeight: 38,
    fontWeight: '900',
  },
  syncedLineNear: {
    color: 'rgba(255,255,255,0.46)',
    fontSize: 21,
  },
  syncedLinePast: {
    color: 'rgba(255,255,255,0.34)',
    fontSize: 20,
  },
  syncedLineFar: {
    color: 'rgba(255,255,255,0.22)',
    fontSize: 20,
  },
  lrcCredit: { color: 'rgba(255,255,255,0.36)', fontSize: 11.5, textAlign: 'center', marginTop: 18 },
  centerEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 20 },
  emptyTxt: { color: 'rgba(255,255,255,0.7)', fontSize: 15, textAlign: 'center', fontWeight: '600' },
  lyricsBody: { color: '#FFFFFFEE', fontSize: 21, fontWeight: '600', lineHeight: 36 },
  lyricsInput: { flex: 1, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 14, color: '#FFF', padding: 14, fontSize: 15, textAlignVertical: 'top' },
  lrcSearchBox: { backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, padding: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  lrcSearchInput: { backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 10, color: '#FFF', paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
  lrcSearchBtn: { borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center' },
  lrcSearchBtnTxt: { fontSize: 13, fontWeight: '700' },
  lrcResultRow: { alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  lrcResultTitle: { color: '#FFF', fontSize: 13.5, fontWeight: '700' },
  lrcResultSub: { color: '#FFFFFFAA', fontSize: 11.5, marginTop: 2 },
  lrcBadge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  lrcBadgeTxt: { fontSize: 11, fontWeight: '700' },
  saveBtn: { paddingVertical: 12, borderRadius: 12, alignItems: 'center' },
  saveTxt: { color: '#FFF', fontWeight: '700', fontSize: 15 },
  queueRow: { alignItems: 'center', gap: 12, paddingVertical: 7 },
  titleRow: { alignItems: 'center', gap: 12, marginTop: 12, marginBottom: 4 },
  mainTitle: { fontSize: 21, fontWeight: '700', letterSpacing: -0.4, color: '#FFFFFF' },
  mainSub: { fontSize: 17, fontWeight: '400', color: 'rgba(255,255,255,0.72)', marginTop: 2 },
  scrubWrap: { marginTop: 6 },
  barTouch: { paddingVertical: 10 },
  barTrack: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' },
  barFill: { height: 5, borderRadius: 3 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  timeTxt: { fontSize: 12, fontWeight: '500', color: 'rgba(255,255,255,0.68)', fontVariant: ['tabular-nums'] },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', marginTop: 10, marginBottom: 14 },
  transportBtn: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  transportPlayBtn: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
  volumeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 4,
    marginBottom: 12,
    height: 28,
  },
  volumeSlider: {
    flex: 1,
    height: 28,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 2,
    paddingBottom: 4,
  },
  footerIconBtn: {
    width: 44,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerIconActive: {
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  lyricFadeTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 26,
  },
  lyricFadeBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 54,
  },
  sheetBackdrop: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    zIndex: 45,
  },
  toolsSheet: {
    marginHorizontal: 14,
    marginBottom: 24,
    borderRadius: 28,
    borderCurve: 'continuous',
    overflow: 'hidden',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.45,
    shadowRadius: 26,
    elevation: 24,
  },
  sheetGrabber: {
    alignSelf: 'center',
    width: 36,
    height: 4.5,
    borderRadius: 2.5,
    backgroundColor: 'rgba(255,255,255,0.34)',
    marginBottom: 14,
  },
  sheetGroup: {
    gap: 10,
    paddingVertical: 8,
  },
  sheetRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sheetLabel: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.25,
  },
  sheetPillRow: {
    gap: 8,
  },
  sheetPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 12,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetPillTxt: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13,
    fontWeight: '600',
  },
  sheetDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.14)',
    marginVertical: 4,
  },
  sheetActionBtn: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
  },
});
