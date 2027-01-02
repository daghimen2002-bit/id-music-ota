import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  PanResponder,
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
import { LiquidGlassLayer } from './LiquidGlass';
import { MiniShazamBars } from './MiniShazamBars';
import { triggerTapHaptic } from '../utils/tapHaptics';
import { GlowingLyricLine } from './GlowingLyricLine';
import { NextIcon, PauseIcon, PlayIcon, PrevIcon, SeekBack10Icon, SeekForward10Icon } from './PlayerIcons';
import { SFSymbol } from './SFSymbol';
import { fetchSyncedLyrics, findActiveLyricIndex, getSavedLyricOffset, parseLRC, saveLyricOffset, type LyricLine } from '../services/lyrics';
import { transcribeTrackLyricsWithGemini } from '../services/geminiLyrics';
import { extractTempYouTubeAudioForGemini } from '../services/directDownloader';
import { NativeStorage } from '../services/native';
import { IDAppleSpringView, IDRoutePickerView, NativeAudioTools, NativeYouTubeControl } from '../services/nativeV3';
import { useAppTheme } from '../theme/ThemeContext';

interface IDYTProps extends ViewProps {
  videoId: string;
  command?: string;
  customInjectedJS?: string;
  trackTitle?: string;
  trackArtist?: string;
  artworkURL?: string;
  onYTEvent?: (e: { nativeEvent: any }) => void;
}

const hasNativeYT = Boolean(UIManager.getViewManagerConfig?.('IDYouTubeView'));
const IDYouTubeNative = hasNativeYT ? requireNativeComponent<IDYTProps>('IDYouTubeView') : null;

/**
 * OTA JS patch injected into both the main frame and inner YouTube iframe via customInjectedJS.
 * 1) Stops the infinite pause->play loop caused by native document.pause setTimeout(..., 0) fighting
 *    YouTube's internal buffering/track negotiation, by gating auto-resume retries inside HTMLMediaElement.prototype.play.
 * 2) Replaces the native noop navigator.mediaSession action handlers with REAL handlers that control
 *    playback and forward remote events to IDYouTubeView via webkit.messageHandlers.idyt.
 */
const YT_OTA_FIX_JS = `
(function() {
  if (window.__idytOtaFix301) return;
  window.__idytOtaFix301 = true;

  var postToNative = function(payload) {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.idyt) {
        window.webkit.messageHandlers.idyt.postMessage(payload);
      }
    } catch (e) {}
  };

  var getActiveVideo = function() {
    try {
      if (typeof window.__idytGetVideo === 'function') {
        var gv = window.__idytGetVideo();
        if (gv) return gv;
      }
      var main = document.querySelector('video.html5-main-video');
      if (main) return main;
      var vids = document.querySelectorAll('video');
      for (var i = 0; i < vids.length; i++) {
        var v = vids[i];
        if (v && (v.readyState > 0 || (Number.isFinite(v.duration) && v.duration > 0) || v.src)) {
          return v;
        }
      }
      return vids.length > 0 ? vids[0] : null;
    } catch (e) {
      return null;
    }
  };

  // Track pause timestamps so we can suppress native backgroundAudioGuardJS's aggressive
  // setTimeout(target.play(), 0) thrashing loop during buffering or foreground playback.
  window.__idytLastPauseAt = 0;
  window.__idytAllowPlayUntil = Date.now() + 4000;
  window.__idytAllowNextPlay = function(ms) {
    window.__idytAllowPlayUntil = Date.now() + (ms || 2500);
  };

  document.addEventListener('pause', function(ev) {
    if (ev && ev.target && ev.target.tagName === 'VIDEO') {
      window.__idytLastPauseAt = Date.now();
    }
  }, true);

  // Guard HTMLMediaElement.prototype.play to block immediate pause->play thrashing loops
  try {
    var proto = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
    if (proto && typeof proto.play === 'function' && !proto.__idytWrappedPlay) {
      var origPlay = proto.play;
      proto.__idytWrappedPlay = true;
      proto.play = function() {
        var now = Date.now();
        var explicitAllowed = now < (window.__idytAllowPlayUntil || 0);
        if (window.__idytUserPaused && !explicitAllowed) {
          return Promise.resolve();
        }
        var sincePause = now - (window.__idytLastPauseAt || 0);
        if (sincePause >= 0 && sincePause < 320 && !explicitAllowed) {
          // Suppress native setTimeout(..., 0) retry immediately after buffering/internal pause
          return Promise.resolve();
        }
        return origPlay.apply(this, arguments);
      };
    }
  } catch (e) {}

  var doPlay = function() {
    window.__idytUserPaused = false;
    window.__idytAllowNextPlay(2500);
    var mp = document.getElementById('movie_player');
    if (mp && typeof mp.playVideo === 'function') {
      try { mp.playVideo(); } catch (e) {}
    } else if (window.player && typeof window.player.playVideo === 'function') {
      try { window.player.playVideo(); } catch (e) {}
    } else {
      var v = getActiveVideo();
      if (v) {
        try {
          var p = v.play();
          if (p && typeof p.catch === 'function') p.catch(function() {});
        } catch (e) {}
      }
    }
    try {
      var ifs = document.querySelectorAll('iframe');
      for (var i = 0; i < ifs.length; i++) {
        try { ifs[i].contentWindow && ifs[i].contentWindow.postMessage({ __idyt: 'otaPlay' }, '*'); } catch (e) {}
      }
    } catch (e) {}
    postToNative({ type: 'state', state: 'playing', paused: false });
  };

  var doPause = function() {
    window.__idytUserPaused = true;
    window.__idytAllowPlayUntil = 0;
    var mp = document.getElementById('movie_player');
    if (mp && typeof mp.pauseVideo === 'function') {
      try { mp.pauseVideo(); } catch (e) {}
    } else if (window.player && typeof window.player.pauseVideo === 'function') {
      try { window.player.pauseVideo(); } catch (e) {}
    } else {
      var v = getActiveVideo();
      if (v) { try { v.pause(); } catch (e) {} }
    }
    try {
      var ifs = document.querySelectorAll('iframe');
      for (var i = 0; i < ifs.length; i++) {
        try { ifs[i].contentWindow && ifs[i].contentWindow.postMessage({ __idyt: 'otaPause' }, '*'); } catch (e) {}
      }
    } catch (e) {}
    postToNative({ type: 'state', state: 'paused', paused: true });
  };

  var doSeekTo = function(sec) {
    if (!Number.isFinite(sec)) return;
    var v = getActiveVideo();
    var dur = (v && Number.isFinite(v.duration) && v.duration > 0) ? v.duration : 1e9;
    var target = Math.max(0, Math.min(dur, sec));
    if (v) { try { v.currentTime = target; } catch (e) {} }
    var mp = document.getElementById('movie_player');
    if (mp && typeof mp.seekTo === 'function') {
      try { mp.seekTo(target, true); } catch (e) {}
    } else if (window.player && typeof window.player.seekTo === 'function') {
      try { window.player.seekTo(target, true); } catch (e) {}
    }
    try {
      var ifs = document.querySelectorAll('iframe');
      for (var i = 0; i < ifs.length; i++) {
        try { ifs[i].contentWindow && ifs[i].contentWindow.postMessage({ __idyt: 'otaSeekTo', value: target }, '*'); } catch (e) {}
      }
    } catch (e) {}
    postToNative({ type: 'progress', currentTime: target, duration: (v && Number.isFinite(v.duration)) ? v.duration : 0 });
  };

  var doSeekBy = function(delta) {
    var d = Number.isFinite(delta) ? delta : 10;
    var cur = 0;
    var v = getActiveVideo();
    if (v && Number.isFinite(v.currentTime)) cur = v.currentTime;
    else if (window.player && typeof window.player.getCurrentTime === 'function') {
      var pc = window.player.getCurrentTime();
      if (Number.isFinite(pc)) cur = pc;
    }
    doSeekTo(cur + d);
  };

  // Handle cross-frame messages cleanly
  window.addEventListener('message', function(ev) {
    try {
      var d = ev && ev.data;
      if (!d || !d.__idyt) return;
      if (d.__idyt === 'otaPlay' || d.__idyt === 'play' || d.__idyt === 'ensurePlay') {
        window.__idytUserPaused = false;
        window.__idytAllowNextPlay(2500);
      } else if (d.__idyt === 'otaPause' || d.__idyt === 'pause') {
        window.__idytUserPaused = true;
        window.__idytAllowPlayUntil = 0;
        var v = getActiveVideo();
        if (v) { try { v.pause(); } catch (e) {} }
      } else if (d.__idyt === 'otaSeekTo') {
        var sv = getActiveVideo();
        var t = parseFloat(d.value);
        if (sv && Number.isFinite(t)) {
          try { sv.currentTime = Math.max(0, t); } catch (e) {}
        }
      } else if (d.__idyt === 'remote' && (d.command === 'next' || d.command === 'prev')) {
        postToNative({ type: 'remote', command: d.command });
      }
    } catch (e) {}
  }, false);

  // Override window.idytCmd to avoid duplicate play calls fighting YouTube's player
  window.idytCmd = function(cmd) {
    if (!cmd) return;
    if (cmd === 'play') {
      window.__idytUserPaused = false;
      window.__idytAllowNextPlay(2500);
      if (window.player && typeof window.player.playVideo === 'function') {
        try { window.player.playVideo(); } catch (e) {}
      }
    } else if (cmd === 'pause' || cmd === 'stop') {
      window.__idytUserPaused = true;
      window.__idytAllowPlayUntil = 0;
      if (window.player && typeof window.player.pauseVideo === 'function') {
        try { window.player.pauseVideo(); } catch (e) {}
      }
    } else if (cmd.indexOf('seek:') === 0) {
      var t = parseFloat(cmd.slice(5));
      if (Number.isFinite(t)) doSeekTo(t);
    }
  };

  // Replace native noop navigator.mediaSession handlers with REAL working handlers
  var installRealMediaSession = function() {
    try {
      if (!navigator.mediaSession || typeof navigator.mediaSession.setActionHandler !== 'function') return;
      navigator.mediaSession.setActionHandler('play', function() { doPlay(); });
      navigator.mediaSession.setActionHandler('pause', function() { doPause(); });
      navigator.mediaSession.setActionHandler('seekforward', function(details) {
        doSeekBy((details && details.seekOffset) ? details.seekOffset : 10);
      });
      navigator.mediaSession.setActionHandler('seekbackward', function(details) {
        doSeekBy(-((details && details.seekOffset) ? details.seekOffset : 10));
      });
      navigator.mediaSession.setActionHandler('seekto', function(details) {
        if (details && Number.isFinite(details.seekTime)) doSeekTo(details.seekTime);
      });
      navigator.mediaSession.setActionHandler('nexttrack', function() {
        postToNative({ type: 'remote', command: 'next' });
      });
      navigator.mediaSession.setActionHandler('previoustrack', function() {
        postToNative({ type: 'remote', command: 'prev' });
      });
    } catch (e) {}
  };

  installRealMediaSession();
  setInterval(installRealMediaSession, 1500);
})();
`;

interface Props {
  track: Track | null;
  expanded: boolean;
  accent: string;
  isRTL: boolean;
  isFavorite: boolean;
  customLyrics?: string;
  bottomOffset?: number;
  upNextTracks?: Track[];
  onSelectUpNext?: (t: Track) => void;
  onMorePress?: (t: Track) => void;
  onToggleFavorite: () => void;
  onExpand: () => void;
  onCollapse: () => void;
  onClose: () => void;
  onProgress?: (timeSec: number, isPlaying: boolean) => void;
  onSaveLyrics?: (lrc: string, trackId?: string) => void;
  onOpenGeminiSettings?: () => void;
}

const isArabicLine = (text: string) => /[\u0600-\u06FF]/.test(text);

export const YouTubePlayerModal: React.FC<Props> = React.memo(({
  track,
  expanded,
  accent,
  isRTL,
  isFavorite,
  customLyrics,
  bottomOffset = 90,
  upNextTracks = [],
  onSelectUpNext,
  onMorePress,
  onToggleFavorite,
  onExpand,
  onCollapse,
  onClose,
  onProgress,
  onSaveLyrics,
  onOpenGeminiSettings,
}) => {
  const { width: winW, height: winH } = useWindowDimensions();
  const { colors, isDark } = useAppTheme();
  const isPortrait = winH >= winW;
  const isIPad = Platform.OS === 'ios' && (Platform as any).isPad;
  const safeTopPad =
    Platform.OS !== 'ios'
      ? 14
      : isIPad
      ? 32
      : !isPortrait
      ? 14
      : winH >= 852
      ? 56
      : winH >= 812
      ? 46
      : 24;

  const [currentTime, setCurrentTime] = useState(0);
  const [smoothTime, setSmoothTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isYTPlaying, setIsYTPlaying] = useState(true);
  const [isYTAdvancing, setIsYTAdvancing] = useState(false);
  const [ytError, setYtError] = useState<number | null>(null);
  const [command, setCommand] = useState('');
  const [bgTint, setBgTint] = useState('#11131A');
  const [bottomTab, setBottomTab] = useState<'lyrics' | 'upnext'>('lyrics');
  const [playerMode, setPlayerMode] = useState<'song' | 'video'>('song');
  const [showOffsetBar, setShowOffsetBar] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(false);
  const controlsOpacity = useRef(new Animated.Value(0)).current;
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const isYTPlayingRef = useRef(isYTPlaying);
  isYTPlayingRef.current = isYTPlaying;
  const controlsVisibleRef = useRef(controlsVisible);
  controlsVisibleRef.current = controlsVisible;

  const clearYTControlsTimer = () => {
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  };

  const hideYTControls = () => {
    clearYTControlsTimer();
    setControlsVisible(false);
    Animated.timing(controlsOpacity, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  };

  const scheduleYTControlsHide = (delayMs = 3500) => {
    clearYTControlsTimer();
    if (!expandedRef.current || !isYTPlayingRef.current) return;
    hideControlsTimerRef.current = setTimeout(() => {
      if (expandedRef.current && isYTPlayingRef.current) {
        hideYTControls();
      }
    }, delayMs);
  };

  const revealYTControls = (autoHide = true) => {
    clearYTControlsTimer();
    setControlsVisible(true);
    Animated.timing(controlsOpacity, {
      toValue: 1,
      duration: 160,
      useNativeDriver: true,
    }).start();
    if (autoHide && expandedRef.current && isYTPlayingRef.current) {
      scheduleYTControlsHide(3500);
    }
  };

  const posterOpacity = useRef(new Animated.Value(1)).current;
  const ytDragY = useRef(new Animated.Value(0)).current;
  const ytCollapsingRef = useRef(false);
  const ytOnCollapseRef = useRef(onCollapse);
  ytOnCollapseRef.current = onCollapse;

  const collapseYouTube = () => {
    if (ytCollapsingRef.current) return;
    ytCollapsingRef.current = true;
    Animated.timing(ytDragY, {
      toValue: winH,
      duration: 230,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      ytDragY.setValue(0);
      ytCollapsingRef.current = false;
      ytOnCollapseRef.current();
    });
  };

  useEffect(() => {
    if (expanded) {
      clearYTControlsTimer();
      setControlsVisible(false);
      controlsOpacity.setValue(0);
      ytCollapsingRef.current = false;
      ytDragY.setValue(winH);
      Animated.timing(ytDragY, {
        toValue: 0,
        duration: 230,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      clearYTControlsTimer();
      setControlsVisible(false);
      controlsOpacity.setValue(0);
      ytDragY.setValue(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  const ytHeaderPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, g) =>
        g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.15,
      onPanResponderMove: (_evt, g) => {
        ytDragY.setValue(g.dy > 0 ? g.dy : 0);
      },
      onPanResponderRelease: (_evt, g) => {
        if (g.dy > 70 || g.vy > 0.5) {
          collapseYouTube();
        } else {
          Animated.timing(ytDragY, {
            toValue: 0,
            duration: 180,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.timing(ytDragY, {
          toValue: 0,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
    }),
  ).current;

  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [transcribingLyrics, setTranscribingLyrics] = useState(false);
  const [transcribeMsg, setTranscribeMsg] = useState<string | null>(null);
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
  const barWidthRef = useRef(Math.max(200, winW - 36));
  const [scrubFrac, setScrubFrac] = useState<number | null>(null);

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
      clearYTControlsTimer();
    };
  }, []);

  const sendCmd = (cmd: string) => {
    cmdSeqRef.current += 1;
    const ts = Date.now();
    let handled = false;
    try {
      if (cmd === 'play' && NativeYouTubeControl?.play) {
        NativeYouTubeControl.play();
        handled = true;
      } else if ((cmd === 'pause' || cmd === 'stop') && NativeYouTubeControl?.pause) {
        NativeYouTubeControl.pause();
        handled = true;
      } else if (cmd.startsWith('seek:') && NativeYouTubeControl?.seekTo) {
        const sec = parseFloat(cmd.slice(5));
        if (Number.isFinite(sec)) {
          NativeYouTubeControl.seekTo(sec);
          handled = true;
        }
      } else if (cmd.startsWith('seekBy:') && NativeYouTubeControl?.seekBy) {
        const delta = parseFloat(cmd.slice(7));
        if (Number.isFinite(delta)) {
          NativeYouTubeControl.seekBy(delta);
          handled = true;
        }
      }
    } catch {}
    if (!handled) {
      setCommand(`${cmd}|${ts}_${cmdSeqRef.current}`);
    }
  };

  const fadeOutPoster = () => {
    Animated.timing(posterOpacity, {
      toValue: 0,
      duration: 220,
      useNativeDriver: true,
    }).start();
  };

  const loadLyricsForTrack = (target: Track, customTxt?: string) => {
    setLoadingLyrics(true);
    setSyncedLines([]);
    setPlainLyrics('');
    fetchSyncedLyrics(target, customTxt || '')
      .then((res) => {
        setSyncedLines(res.synced);
        setPlainLyrics(res.plain);
        if (typeof res.offsetSec === 'number' && res.offsetSec !== 0) {
          setLyricOffsetSec(res.offsetSec);
        }
      })
      .finally(() => {
        setLoadingLyrics(false);
      });
  };

  const autoEndedVidRef = useRef('');

  useEffect(() => {
    if (!track?.youtubeVideoId) return;
    autoEndedVidRef.current = '';
    if (seekResumeTimerRef.current) clearTimeout(seekResumeTimerRef.current);
    clearYTControlsTimer();
    setControlsVisible(false);
    controlsOpacity.setValue(0);
    posterOpacity.setValue(1);
    setCurrentTime(0);
    setSmoothTime(0);
    anchorRef.current = { base: 0, at: Date.now() };
    setDuration(track.duration || 0);
    setIsYTPlaying(true);
    setIsYTAdvancing(false);
    setYtError(null);
    setLyricOffsetSec(0);
    setShowOffsetBar(false);
    setBottomTab('lyrics');
    setPlayerMode('song');
    lineLayouts.current = {};
    lastScrolledIdx.current = -1;

    // Extract subtle dark background tint from thumbnail
    setBgTint('#11131A');
    if (track.artworkURL && NativeAudioTools?.extractDominantColors) {
      NativeAudioTools.extractDominantColors(track.artworkURL)
        .then((res: any) => {
          const hex = res?.primary || res?.colors?.[0];
          if (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex)) {
            setBgTint(hex);
          }
        })
        .catch(() => {});
    }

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

  const lastActiveHighlightRef = useRef<{ lineIdx: number; wordIdx: number }>({ lineIdx: -1, wordIdx: -1 });
  const lyricReqNonceRef = useRef(0);
  const trackIdRef = useRef(track?.id || '');
  trackIdRef.current = track?.id || '';

  useEffect(() => {
    if (!expanded || !isYTAdvancing || syncedLines.length === 0) return;
    const iv = setInterval(() => {
      const dt = (Date.now() - anchorRef.current.at) / 1000;
      const next = anchorRef.current.base + Math.max(0, Math.min(dt, 0.45));
      const eff = Math.max(0, next + lyricOffsetSec);
      const lIdx = findActiveLyricIndex(syncedLines, eff);
      let wIdx = -1;
      if (lIdx >= 0) {
        const line = syncedLines[lIdx];
        if (Array.isArray(line?.words) && line.words.length > 0) {
          for (let i = 0; i < line.words.length; i++) {
            if (eff >= line.words[i].timeSec) wIdx = i;
            else break;
          }
        }
      }
      const prev = lastActiveHighlightRef.current;
      if (prev.lineIdx !== lIdx || prev.wordIdx !== wIdx) {
        lastActiveHighlightRef.current = { lineIdx: lIdx, wordIdx: wIdx };
        setSmoothTime(next);
      }
    }, 80);
    return () => clearInterval(iv);
  }, [expanded, isYTAdvancing, syncedLines, lyricOffsetSec]);

  const effectiveLyricTime = Math.max(0, smoothTime + lyricOffsetSec);
  const activeIdx = useMemo(
    () => findActiveLyricIndex(syncedLines, effectiveLyricTime),
    [syncedLines, effectiveLyricTime],
  );

  useEffect(() => {
    if (!expanded || bottomTab !== 'lyrics' || userScrolling.current || activeIdx < 0 || activeIdx === lastScrolledIdx.current) return;
    const layout = lineLayouts.current[activeIdx];
    if (!layout || !scrollRef.current) return;
    lastScrolledIdx.current = activeIdx;
    const targetY = Math.max(0, layout.y - scrollViewH.current * 0.35 + layout.h * 0.5);
    scrollRef.current.scrollTo({ y: targetY, animated: true });
  }, [activeIdx, expanded, bottomTab]);

  const handleGeminiTranscribeLyrics = async () => {
    if (!track || transcribingLyrics) return;
    const requestedTrackId = track.id;
    const nonce = ++lyricReqNonceRef.current;
    triggerTapHaptic();
    setBottomTab('lyrics');
    setTranscribingLyrics(true);
    setTranscribeMsg(isRTL ? 'جاري تجهيز الصوت...' : 'Preparing audio...');
    try {
      let localPath: string | undefined;
      let isTempFile = false;
      if (track.localPath && !/\.m3u8(\?|$)/i.test(track.localPath)) {
        localPath = track.localPath;
        isTempFile = false;
      } else if (track.youtubeVideoId) {
        const tmpPath = await extractTempYouTubeAudioForGemini(
          track,
          () => lyricReqNonceRef.current !== nonce,
        );
        if (tmpPath && !/\.m3u8(\?|$)/i.test(tmpPath)) {
          localPath = tmpPath;
          isTempFile = true;
        }
      }
      if (lyricReqNonceRef.current !== nonce) return;
      const res = await transcribeTrackLyricsWithGemini({
        title: cleanTrackTitle(track.title),
        artist: track.artist || '',
        youtubeVideoId: track.youtubeVideoId || '',
        localPath,
        isTempFile,
        durationSec: duration || track.duration || 0,
        onProgress: (stage) => {
          if (trackIdRef.current !== requestedTrackId) return;
          if (stage === 'uploading') {
            setTranscribeMsg(isRTL ? 'جاري رفع الصوت...' : 'Uploading audio...');
          } else if (stage === 'transcribing') {
            setTranscribeMsg(isRTL ? 'جاري التفريغ الصوتي عبر Gemini...' : 'Transcribing audio with Gemini...');
          }
        },
      });
      if (res.ok && res.lrc) {
        const parsed = parseLRC(res.lrc);
        if (parsed.length > 0) {
          onSaveLyrics?.(res.lrc, requestedTrackId);
          if (trackIdRef.current === requestedTrackId) {
            setSyncedLines(parsed);
            setPlainLyrics(res.lrc);
            setLyricOffsetSec(0);
            lastScrolledIdx.current = -1;
            lastActiveHighlightRef.current = { lineIdx: -1, wordIdx: -1 };
            setTranscribeMsg(null);
          }
          return;
        }
      }
      if (trackIdRef.current !== requestedTrackId) return;
      if (res.errorCode === 'no_key') {
        setTranscribeMsg(isRTL ? 'أضف مفتاح Gemini في الإعدادات' : 'Add Gemini API key in Settings');
        onOpenGeminiSettings?.();
      } else {
        setTranscribeMsg(res.error || (isRTL ? 'تعذر التفريغ الصوتي' : 'Transcription failed'));
      }
    } catch (e: any) {
      if (trackIdRef.current === requestedTrackId) {
        setTranscribeMsg(e?.message || (isRTL ? 'خطأ أثناء التفريغ' : 'Transcription error'));
      }
    } finally {
      if (lyricReqNonceRef.current === nonce) {
        setTranscribingLyrics(false);
      }
    }
  };

  const seekTo = (targetSecRaw: number) => {
    if (!track) return;
    const maxDur = duration || track.duration || 0;
    const targetSec = maxDur > 0 ? Math.max(0, Math.min(maxDur, targetSecRaw)) : Math.max(0, targetSecRaw);
    if (seekResumeTimerRef.current) clearTimeout(seekResumeTimerRef.current);
    const wasPlaying = isYTPlayingRef.current;
    lastScrolledIdx.current = -1;
    seekGuardRef.current = { target: targetSec, until: Date.now() + 900 };
    anchorRef.current = { base: targetSec, at: Date.now() };
    setCurrentTime(targetSec);
    setSmoothTime(targetSec);
    sendCmd(`seek:${targetSec.toFixed(1)}`);
    if (wasPlaying) {
      seekResumeTimerRef.current = setTimeout(() => {
        if (isYTPlayingRef.current) sendCmd('play');
      }, 300);
    }
  };

  const totalDur = Math.max(1, duration || track?.duration || 0);
  const scrubberResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          const x = Math.max(0, Math.min(barWidthRef.current, e.nativeEvent.locationX));
          setScrubFrac(x / barWidthRef.current);
        },
        onPanResponderMove: (e) => {
          const x = Math.max(0, Math.min(barWidthRef.current, e.nativeEvent.locationX));
          setScrubFrac(x / barWidthRef.current);
        },
        onPanResponderRelease: (e) => {
          const x = Math.max(0, Math.min(barWidthRef.current, e.nativeEvent.locationX));
          const frac = x / barWidthRef.current;
          setScrubFrac(null);
          seekTo(frac * totalDur);
        },
        onPanResponderTerminate: () => setScrubFrac(null),
      }),
    [totalDur, isYTPlaying, duration, track?.id],
  );

  if (!track?.youtubeVideoId) return null;

  const filteredUpNext = upNextTracks.filter(
    (t) => t.id !== track.id && t.youtubeVideoId !== track.youtubeVideoId,
  );
  const currentUpIdx = upNextTracks.findIndex(
    (t) => t.id === track.id || (track.youtubeVideoId && t.youtubeVideoId === track.youtubeVideoId),
  );
  const prevTrack = currentUpIdx > 0 ? upNextTracks[currentUpIdx - 1] : null;
  const nextTrack =
    currentUpIdx >= 0 && currentUpIdx < upNextTracks.length - 1
      ? upNextTracks[currentUpIdx + 1]
      : filteredUpNext[0] || null;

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
    if (!track || !Number.isFinite(deltaSeconds)) return;
    const maxDur = duration || track.duration || 0;
    const nextSec = maxDur > 0 ? Math.max(0, Math.min(maxDur, currentTime + deltaSeconds)) : Math.max(0, currentTime + deltaSeconds);
    lastScrolledIdx.current = -1;
    seekGuardRef.current = { target: nextSec, until: Date.now() + 900 };
    anchorRef.current = { base: nextSec, at: Date.now() };
    setCurrentTime(nextSec);
    setSmoothTime(nextSec);
    if (NativeYouTubeControl?.seekBy) {
      NativeYouTubeControl.seekBy(deltaSeconds);
    } else {
      seekTo(nextSec);
    }
  };
  const displayFrac = scrubFrac !== null ? scrubFrac : Math.max(0, Math.min(1, currentTime / totalDur));
  const videoW = Math.max(240, winW - 16);
  const videoH = Math.round((videoW * 9) / 16);
  const songArtSize = Math.min(250, Math.max(196, Math.round(Math.min(winW * 0.62, winH * 0.30))));

  const isWideDock = isIPad || winW >= 768;
  const dockW = isWideDock ? Math.min(560, winW - 32) : winW - 32;
  const dockLeft = isWideDock ? Math.round((winW - dockW) / 2) : 16;

  return (
    <Animated.View
      style={[
        expanded
          ? [
              styles.rootFull,
              {
                transform: [{ translateY: ytDragY }],
              },
            ]
          : [
              styles.miniDock,
              {
                bottom: bottomOffset,
                left: dockLeft,
                width: dockW,
                shadowOpacity: isDark ? 0.34 : 0.11,
              },
            ],
        !expanded && { flexDirection: isRTL ? 'row-reverse' : 'row' },
      ]}>
      {/* Dynamic subtle gradient-like tinted backdrop for full player */}
      {expanded && (
        <>
          <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: '#06070B' }]} />
          <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: bgTint, opacity: 0.42 }]} />
        </>
      )}

      {!expanded && (
        <LiquidGlassLayer isDark={isDark} radius={22} variant="pill" />
      )}

      {/* Slot 0: Header Bar (swipe down to minimize to mini-dock) */}
      {expanded ? (
        <View
          {...ytHeaderPan.panHandlers}
          style={[styles.topBar, { paddingTop: safeTopPad, paddingBottom: 10, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <TouchableOpacity onPress={() => collapseYouTube()} style={styles.circleBtn} accessibilityLabel="Minimize player">
            <SFSymbol
              name="chevron.down"
              size={18}
              weight="semibold"
              color="#FFFFFF"
              fallback={<Text style={{ color: '#FFF', fontSize: 20, fontWeight: '700', marginTop: -4 }}>⌄</Text>}
            />
          </TouchableOpacity>
          <View style={[styles.modeSwitchPill, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => {
                triggerTapHaptic();
                setPlayerMode('song');
                hideYTControls();
              }}
              style={[styles.modeSwitchBtn, playerMode === 'song' && styles.modeSwitchBtnActive]}>
              <Text style={[styles.modeSwitchTxt, playerMode === 'song' && styles.modeSwitchTxtActive]}>
                {isRTL ? 'أغنية' : 'Song'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => {
                triggerTapHaptic();
                setPlayerMode('video');
                hideYTControls();
              }}
              style={[styles.modeSwitchBtn, playerMode === 'video' && styles.modeSwitchBtnActive]}>
              <Text style={[styles.modeSwitchTxt, playerMode === 'video' && styles.modeSwitchTxtActive]}>
                {isRTL ? 'فيديو' : 'Video'}
              </Text>
            </TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity onPress={onToggleFavorite} style={styles.circleBtn} accessibilityLabel="Favorite">
              <SFSymbol
                name={isFavorite ? 'heart.fill' : 'heart'}
                size={17}
                weight="semibold"
                color={isFavorite ? accent : '#FFFFFF'}
                fallback={<Text style={{ fontSize: 18, color: isFavorite ? accent : '#FFF' }}>{isFavorite ? '♥' : '♡'}</Text>}
              />
            </TouchableOpacity>
            <TouchableOpacity onPress={handleCloseStop} style={styles.circleBtn} accessibilityLabel="Close player">
              <SFSymbol
                name="xmark"
                size={16}
                weight="semibold"
                color="#FFFFFF"
                fallback={<Text style={{ fontSize: 18, color: '#FFF', fontWeight: '700', marginTop: -1 }}>×</Text>}
              />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* Slot 1: Persistent Official YouTube IFrame Player (Hidden behind clean artwork in Song mode, 16:9 in Video mode) */}
      <View
        style={
          expanded
            ? playerMode === 'song'
              ? [styles.songStageFull, { height: songArtSize + 18 }]
              : styles.playerWrapFull
            : styles.playerWrapMini
        }>
        {IDYouTubeNative ? (
          <View
            pointerEvents={expanded && playerMode === 'song' ? 'none' : 'auto'}
            style={[
              StyleSheet.absoluteFillObject,
              expanded && playerMode === 'song' && { opacity: 0.01 },
            ]}>
            <IDYouTubeNative
              style={StyleSheet.absoluteFillObject}
              videoId={track.youtubeVideoId}
              command={command}
              customInjectedJS={YT_OTA_FIX_JS}
              trackTitle={cleanTrackTitle(track.title)}
              trackArtist={track.artist || 'YouTube Music'}
              artworkURL={track.artworkURL || ''}
              onYTEvent={(e) => {
                const ev = e?.nativeEvent;
                if (!ev) return;
                if (ev.type === 'remote') {
                  if (ev.command === 'next' && nextTrack && onSelectUpNext) {
                    onSelectUpNext(nextTrack);
                  } else if (ev.command === 'prev' && prevTrack && onSelectUpNext) {
                    onSelectUpNext(prevTrack);
                  }
                  return;
                }
                if (ev.type === 'progress') {
                  if (typeof ev.currentTime === 'number') {
                    const guard = seekGuardRef.current;
                    if (Date.now() < guard.until) {
                      if (Math.abs(ev.currentTime - guard.target) <= 2.5) {
                        guard.until = 0;
                        anchorRef.current = { base: ev.currentTime, at: Date.now() };
                        setCurrentTime(ev.currentTime);
                        setSmoothTime(ev.currentTime);
                        onProgress?.(ev.currentTime, isYTPlaying);
                      }
                    } else {
                      anchorRef.current = { base: ev.currentTime, at: Date.now() };
                      setCurrentTime(ev.currentTime);
                      setSmoothTime(ev.currentTime);
                      onProgress?.(ev.currentTime, isYTPlaying);
                    }
                  }
                  if (typeof ev.duration === 'number' && ev.duration > 0) setDuration(ev.duration);
                } else if (ev.type === 'state') {
                  if (ev.state === 'playing') {
                    setIsYTPlaying(true);
                    setIsYTAdvancing(true);
                    onProgress?.(anchorRef.current.base, true);
                    fadeOutPoster();
                  } else if (ev.state === 'buffering') {
                    setIsYTPlaying(true);
                    setIsYTAdvancing(false);
                    onProgress?.(anchorRef.current.base, true);
                  } else if (ev.state === 'paused' || ev.state === 'ended') {
                    setIsYTPlaying(false);
                    setIsYTAdvancing(false);
                    onProgress?.(anchorRef.current.base, false);
                    if (ev.state === 'ended' && nextTrack && onSelectUpNext && autoEndedVidRef.current !== (track.youtubeVideoId || '')) {
                      autoEndedVidRef.current = track.youtubeVideoId || '';
                      onSelectUpNext(nextTrack);
                    }
                  }
                } else if (ev.type === 'error') {
                  setIsYTAdvancing(false);
                  setYtError(Number(ev.code || 0));
                  fadeOutPoster();
                }
              }}
            />
          </View>
        ) : (
          <View style={styles.fallbackBox}>
            <Text numberOfLines={expanded ? 3 : 2} style={[styles.fallbackTxt, !expanded && { fontSize: 9.5 }]}>
              {expanded
                ? isRTL
                  ? 'يتطلب المشغّل المدمج تحديث نسخة التطبيق.'
                  : 'Built-in YouTube player requires an updated binary.'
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
        {expanded && playerMode === 'song' && (
          <View
            style={{
              ...StyleSheet.absoluteFillObject,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            {IDAppleSpringView ? (
              <IDAppleSpringView
                targetScale={isYTPlaying ? 1.0 : 0.86}
                dampingRatio={0.84}
                durationSec={0.44}
                style={{
                  borderRadius: 16,
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 14 },
                  shadowOpacity: 0.48,
                  shadowRadius: 24,
                  elevation: 14,
                }}>
                <Artwork
                  uri={track.artworkURL}
                  width={songArtSize}
                  height={songArtSize}
                  radius={16}
                  accent={accent}
                  iconSize={52}
                  highRes={true}
                />
              </IDAppleSpringView>
            ) : (
              <View
                style={{
                  borderRadius: 16,
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 14 },
                  shadowOpacity: 0.48,
                  shadowRadius: 24,
                  elevation: 14,
                }}>
                <Artwork
                  uri={track.artworkURL}
                  width={songArtSize}
                  height={songArtSize}
                  radius={16}
                  accent={accent}
                  iconSize={52}
                  highRes={true}
                />
              </View>
            )}
          </View>
        )}
        {IDYouTubeNative && (!expanded || playerMode === 'video') && (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFillObject, { opacity: posterOpacity, backgroundColor: '#0A0A0E', alignItems: 'center', justifyContent: 'center' }]}>
            <Artwork
              uri={track.artworkURL}
              width={expanded ? videoW : 104}
              height={expanded ? videoH : 58}
              radius={12}
              accent={accent}
              iconSize={expanded ? 42 : 20}
              highRes={expanded}
            />
          </Animated.View>
        )}
        {expanded && playerMode === 'video' && IDYouTubeNative && (
          <>
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => {
                if (controlsVisible) {
                  hideYTControls();
                } else {
                  revealYTControls(true);
                }
              }}
              style={StyleSheet.absoluteFillObject}
              accessibilityLabel={controlsVisible ? 'Hide video controls' : 'Show video controls'}
            />
            <Animated.View
              pointerEvents={controlsVisible ? 'box-none' : 'none'}
              style={[
                StyleSheet.absoluteFillObject,
                {
                  opacity: controlsOpacity,
                  backgroundColor: 'rgba(0,0,0,0.32)',
                  alignItems: 'center',
                  justifyContent: 'center',
                },
              ]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 26 }}>
                <TouchableOpacity
                  onPress={() => {
                    seekBy(-10);
                    scheduleYTControlsHide(3500);
                  }}
                  activeOpacity={0.75}
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: 'rgba(18,18,22,0.58)',
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: 'rgba(255,255,255,0.22)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  accessibilityLabel="Seek backward 10 seconds">
                  <SeekBack10Icon size={20} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    const willPlay = !isYTPlaying;
                    togglePlayPause();
                    if (willPlay) {
                      scheduleYTControlsHide(3500);
                    } else {
                      clearYTControlsTimer();
                    }
                  }}
                  activeOpacity={0.82}
                  style={{
                    width: 58,
                    height: 58,
                    borderRadius: 29,
                    backgroundColor: 'rgba(18,18,22,0.72)',
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: 'rgba(255,255,255,0.28)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  accessibilityLabel={isYTPlaying ? 'Pause' : 'Play'}>
                  {isYTPlaying ? <PauseIcon size={26} color="#FFFFFF" /> : <PlayIcon size={26} color="#FFFFFF" />}
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    seekBy(10);
                    scheduleYTControlsHide(3500);
                  }}
                  activeOpacity={0.75}
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: 'rgba(18,18,22,0.58)',
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: 'rgba(255,255,255,0.22)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  accessibilityLabel="Seek forward 10 seconds">
                  <SeekForward10Icon size={20} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            </Animated.View>
          </>
        )}
      </View>

      {/* Slot 2: Redesigned Expanded Controls & Tabbed Lyrics / Up Next */}
      {expanded ? (
        <View style={styles.expandedBody}>
          {/* Separate Full-Width Title + Artist Row */}
          <View style={[styles.titleBlock, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
              <Text
                numberOfLines={2}
                style={[styles.title, { textAlign: isRTL ? 'right' : 'left' }]}>
                {cleanTrackTitle(track.title)}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.sub, { textAlign: isRTL ? 'right' : 'left' }]}>
                {track.artist || 'YouTube'}
              </Text>
            </View>
            {onMorePress && (
              <TouchableOpacity
                onPress={() => onMorePress(track)}
                style={styles.moreBtn}
                accessibilityLabel="More options">
                <SFSymbol
                  name="ellipsis"
                  size={18}
                  weight="bold"
                  color="#FFFFFFEE"
                  fallback={<Text style={{ color: '#FFFFFFEE', fontSize: 18, fontWeight: '800', marginTop: -2 }}>⋯</Text>}
                />
              </TouchableOpacity>
            )}
          </View>

          {/* Full-Width Progress / Scrubber Bar */}
          <View style={styles.scrubberWrap}>
            <View
              onLayout={(e) => { if (e.nativeEvent.layout.width > 40) barWidthRef.current = e.nativeEvent.layout.width; }}
              {...scrubberResponder.panHandlers}
              style={styles.scrubberTouch}>
              <View style={styles.scrubberTrack}>
                <View style={[styles.scrubberFill, { width: `${displayFrac * 100}%`, backgroundColor: accent }]} />
              </View>
              <View
                pointerEvents="none"
                style={[styles.scrubberThumb, { left: `${displayFrac * 100}%`, backgroundColor: '#FFFFFF' }]}
              />
            </View>
            <View style={styles.timeRow}>
              <Text style={styles.timeTxt}>{fmtTime(scrubFrac !== null ? scrubFrac * totalDur : currentTime)}</Text>
              <Text style={styles.timeTxt}>{fmtTime(duration || track.duration || 0)}</Text>
            </View>
          </View>

          {/* Centered Transport Row: Prev, -10s, Play/Pause, +10s, Next */}
          <View style={styles.transportRow}>
            <TouchableOpacity
              onPress={() => prevTrack && onSelectUpNext?.(prevTrack)}
              disabled={!prevTrack}
              style={[styles.transportSideBtn, !prevTrack && { opacity: 0.35 }]}
              accessibilityLabel="Previous">
              <PrevIcon size={20} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => seekBy(-10)}
              style={styles.transportSkipBtn}
              accessibilityLabel="Seek backward 10 seconds">
              <SeekBack10Icon size={21} color="#FFFFFFDD" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={togglePlayPause}
              activeOpacity={0.82}
              style={[styles.playCircleBtn, { backgroundColor: '#FFFFFF' }]}
              accessibilityLabel={isYTPlaying ? 'Pause' : 'Play'}>
              {isYTPlaying ? <PauseIcon size={24} color="#0A0A0E" /> : <PlayIcon size={24} color="#0A0A0E" />}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => seekBy(10)}
              style={styles.transportSkipBtn}
              accessibilityLabel="Seek forward 10 seconds">
              <SeekForward10Icon size={21} color="#FFFFFFDD" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => nextTrack && onSelectUpNext?.(nextTrack)}
              disabled={!nextTrack}
              style={[styles.transportSideBtn, !nextTrack && { opacity: 0.35 }]}
              accessibilityLabel="Next">
              <NextIcon size={20} color="#FFFFFF" />
            </TouchableOpacity>
            {IDRoutePickerView ? (
              <View style={{ marginLeft: 4, width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}>
                <IDRoutePickerView
                  style={{ width: 24, height: 24 }}
                  tintColor="rgba(255,255,255,0.82)"
                  activeTintColor={accent}
                />
              </View>
            ) : null}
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

          {/* Segmented Pill Toggle: Lyrics | Up Next */}
          <View style={styles.segWrap}>
            <View style={styles.segBar}>
              <TouchableOpacity
                onPress={() => setBottomTab('lyrics')}
                style={[styles.segBtn, bottomTab === 'lyrics' && { backgroundColor: 'rgba(255,255,255,0.18)' }]}>
                <Text style={[styles.segTxt, bottomTab === 'lyrics' && { color: '#FFFFFF' }]}>
                  {isRTL ? 'الكلمات' : 'Lyrics'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setBottomTab('upnext')}
                style={[styles.segBtn, bottomTab === 'upnext' && { backgroundColor: 'rgba(255,255,255,0.18)' }]}>
                <Text style={[styles.segTxt, bottomTab === 'upnext' && { color: '#FFFFFF' }]}>
                  {isRTL ? `التالي (${filteredUpNext.length})` : `Up Next (${filteredUpNext.length})`}
                </Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              onPress={handleGeminiTranscribeLyrics}
              disabled={transcribingLyrics}
              accessibilityLabel="Transcribe lyrics with Gemini"
              style={[
                styles.offsetChip,
                {
                  borderColor: accent,
                  backgroundColor: transcribingLyrics ? 'rgba(255,255,255,0.20)' : 'rgba(255,255,255,0.10)',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                },
              ]}>
              {transcribingLyrics ? (
                <ActivityIndicator size="small" color="#FFFFFF" style={{ transform: [{ scale: 0.7 }] }} />
              ) : null}
              <Text style={styles.offsetChipTxt}>lyrics</Text>
            </TouchableOpacity>
            {bottomTab === 'lyrics' && syncedLines.length > 0 && (
              <TouchableOpacity
                onPress={() => setShowOffsetBar((v) => !v)}
                style={[
                  styles.offsetChip,
                  (showOffsetBar || Math.round(lyricOffsetSec * 1000) !== 0) && {
                    borderColor: accent,
                    backgroundColor: 'rgba(255,255,255,0.16)',
                  },
                ]}>
                <Text style={styles.offsetChipTxt}>
                  {Math.round(lyricOffsetSec * 1000) > 0
                    ? `+${Math.round(lyricOffsetSec * 1000)}ms`
                    : `${Math.round(lyricOffsetSec * 1000)}ms`}
                </Text>
              </TouchableOpacity>
            )}
          </View>
          {transcribeMsg && bottomTab === 'lyrics' ? (
            <Text style={{ color: '#FFBF69', fontSize: 12, textAlign: 'center', marginBottom: 6, paddingHorizontal: 16 }}>
              {transcribeMsg}
            </Text>
          ) : null}

          {/* Expandable Offset Bar */}
          {bottomTab === 'lyrics' && syncedLines.length > 0 && showOffsetBar && (
            <View style={styles.offsetExpandBar}>
              {[
                { label: '−0.5s', delta: -0.5 },
                { label: '−50ms', delta: -0.05 },
                { label: '0ms', reset: true },
                { label: '+50ms', delta: 0.05 },
                { label: '+0.5s', delta: 0.5 },
              ].map((b) => (
                <TouchableOpacity
                  key={b.label}
                  onPress={() => {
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
                  style={styles.offsetStepBtn}>
                  <Text style={styles.offsetStepTxt}>{b.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Tab Body */}
          {bottomTab === 'lyrics' ? (
            <View style={styles.lyricsWrap}>
              {loadingLyrics && syncedLines.length === 0 && !plainLyrics ? (
                <ActivityIndicator color="#FFF" style={{ marginTop: 22 }} />
              ) : syncedLines.length > 0 ? (
                <ScrollView
                  ref={scrollRef}
                  keyboardShouldPersistTaps="handled"
                  onLayout={(e) => { scrollViewH.current = e.nativeEvent.layout.height; }}
                  onScrollBeginDrag={handleUserScrollStart}
                  onScrollEndDrag={handleUserScrollEnd}
                  onMomentumScrollEnd={handleUserScrollEnd}
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{ paddingVertical: 10, paddingBottom: 60, gap: 13 }}>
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
                          userScrolling.current = false;
                          seekTo(Math.max(0, line.timeSec - lyricOffsetSec));
                        }}>
                        {isActive ? (
                          <GlowingLyricLine
                            text={line.text}
                            startSec={line.timeSec}
                            endSec={syncedLines[i + 1]?.timeSec ?? (duration || track.duration || line.timeSec + 4)}
                            currentTime={effectiveLyricTime}
                            isRTL={rtlLine}
                            fontSize={22}
                            lineHeight={33}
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
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 48 }}>
                  <Text style={[styles.plainLyrics, { textAlign: isArabicLine(plainLyrics) ? 'right' : 'left' }]}>
                    {plainLyrics}
                  </Text>
                </ScrollView>
              ) : (
                <View style={styles.emptyLyricsCard}>
                  <Text style={styles.noLyrics}>
                    {isRTL ? 'لا تتوفر كلمات مطابقة لهذا المقطع حالياً.' : 'No matching lyrics found for this track yet.'}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <TouchableOpacity
                      onPress={() => loadLyricsForTrack(track, customLyrics)}
                      style={[styles.emptyPillBtn, { borderColor: accent }]}>
                      <Text style={styles.emptyPillTxt}>{isRTL ? 'بحث عن كلمات' : 'Search Lyrics'}</Text>
                    </TouchableOpacity>
                    {filteredUpNext.length > 0 && (
                      <TouchableOpacity
                        onPress={() => setBottomTab('upnext')}
                        style={styles.emptyPillBtn}>
                        <Text style={styles.emptyPillTxt}>{isRTL ? 'عرض التالي' : 'View Up Next'}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}
            </View>
          ) : (
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 48, gap: 8 }}>
              {filteredUpNext.length === 0 ? (
                <Text style={styles.noLyrics}>
                  {isRTL ? 'لا توجد مقاطع أخرى في القائمة حالياً.' : 'No other tracks in Up Next right now.'}
                </Text>
              ) : (
                filteredUpNext.slice(0, 20).map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    activeOpacity={0.75}
                    onPress={() => onSelectUpNext?.(item)}
                    style={[styles.upNextRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                    <Artwork uri={item.artworkURL} size={46} radius={8} accent={accent} iconSize={18} />
                    <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                      <Text numberOfLines={1} style={[styles.upNextTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
                        {cleanTrackTitle(item.title)}
                      </Text>
                      <Text numberOfLines={1} style={[styles.upNextSub, { textAlign: isRTL ? 'right' : 'left' }]}>
                        {item.artist || 'YouTube'}
                      </Text>
                    </View>
                    <PlayIcon size={16} color="rgba(255,255,255,0.65)" />
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          )}
        </View>
      ) : (
        <View style={[styles.miniControls, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <TouchableOpacity
            onPressIn={() => triggerTapHaptic()}
            onPress={onExpand}
            activeOpacity={0.75}
            style={{ flex: 1, justifyContent: 'center', alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
            <Text numberOfLines={1} style={[styles.miniTitle, { color: colors.text }]}>{cleanTrackTitle(track.title)}</Text>
            <Text numberOfLines={1} style={[styles.miniSub, { color: colors.textSecondary }]}>
              {track.artist} · {fmtTime(currentTime)}
            </Text>
          </TouchableOpacity>
          <MiniShazamBars active={isYTPlaying} color={accent} />
          <TouchableOpacity
            onPressIn={() => triggerTapHaptic()}
            onPress={togglePlayPause}
            hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
            style={[styles.miniBtn, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {isYTPlaying ? <PauseIcon size={17} color={colors.text} /> : <PlayIcon size={17} color={colors.text} />}
          </TouchableOpacity>
          <TouchableOpacity onPress={handleCloseStop} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={[styles.miniBtn, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={{ color: colors.text, fontSize: 19, fontWeight: '700', marginTop: -2 }}>×</Text>
          </TouchableOpacity>
        </View>
      )}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  rootFull: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#0A0A0E',
    zIndex: 80,
  },
  miniDock: {
    position: 'absolute',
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
  topBar: { alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  circleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeSwitchPill: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderRadius: 18,
    padding: 3,
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  modeSwitchBtn: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 15,
  },
  modeSwitchBtnActive: {
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  modeSwitchTxt: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 12.5,
    fontWeight: '700',
  },
  modeSwitchTxtActive: {
    color: '#FFFFFF',
  },
  songStageFull: {
    marginHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  playerWrapFull: {
    marginHorizontal: 8,
    aspectRatio: 16 / 9,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#000',
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  playerWrapMini: { width: 104, height: 58, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000', borderWidth: 0.7, borderColor: 'rgba(255,255,255,0.22)' },
  expandedBody: { flex: 1 },
  titleBlock: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 6, alignItems: 'center', gap: 10 },
  title: { color: '#FFFFFF', fontSize: 19, fontWeight: '800', lineHeight: 25 },
  sub: { color: 'rgba(255,255,255,0.68)', fontSize: 13.5, fontWeight: '600', marginTop: 2 },
  moreBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,0.20)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrubberWrap: { paddingHorizontal: 18, paddingTop: 6 },
  scrubberTouch: { height: 24, justifyContent: 'center' },
  scrubberTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' },
  scrubberFill: { height: '100%', borderRadius: 2 },
  scrubberThumb: { position: 'absolute', width: 12, height: 12, borderRadius: 6, marginLeft: -6, top: 6 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  timeTxt: { color: 'rgba(255,255,255,0.62)', fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  transportRow: {
    flexDirection: 'row',
    direction: 'ltr',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    paddingVertical: 10,
  },
  transportSideBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  transportSkipBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.09)', alignItems: 'center', justifyContent: 'center' },
  playCircleBtn: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  segWrap: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8, gap: 8 },
  segBar: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.09)', borderRadius: 18, padding: 3, gap: 2, flex: 1 },
  segBtn: { flex: 1, paddingVertical: 7, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  segTxt: { color: 'rgba(255,255,255,0.62)', fontSize: 12.5, fontWeight: '700' },
  offsetChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  offsetChipTxt: { color: '#FFFFFFEE', fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  offsetExpandBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 4,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,0.16)',
    gap: 6,
  },
  offsetStepBtn: { flex: 1, minHeight: 34, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  offsetStepTxt: { color: '#FFF', fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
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
  errCard: { marginHorizontal: 18, marginBottom: 8, padding: 12, backgroundColor: '#261416', borderRadius: 12, alignItems: 'center', gap: 8 },
  errTxt: { color: '#FF99A2', fontSize: 12.5, textAlign: 'center' },
  lyricsWrap: { flex: 1, paddingHorizontal: 18 },
  lyricLine: { fontWeight: '800', lineHeight: 31 },
  lyricNear: { color: 'rgba(255,255,255,0.45)', fontSize: 18 },
  lyricDim: { color: 'rgba(255,255,255,0.24)', fontSize: 17 },
  plainLyrics: { color: '#FFFFFFEE', fontSize: 17.5, lineHeight: 30, fontWeight: '600' },
  emptyLyricsCard: {
    marginTop: 12,
    padding: 18,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    gap: 14,
  },
  noLyrics: { color: 'rgba(255,255,255,0.62)', fontSize: 13.5, textAlign: 'center' },
  emptyPillBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 0.9,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  emptyPillTxt: { color: '#FFF', fontSize: 12.5, fontWeight: '700' },
  upNextRow: {
    alignItems: 'center',
    gap: 12,
    padding: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 0.7,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  upNextTitle: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  upNextSub: { color: 'rgba(255,255,255,0.60)', fontSize: 12, marginTop: 2 },
});
