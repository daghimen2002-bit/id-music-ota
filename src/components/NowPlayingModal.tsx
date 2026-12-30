import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Easing,
  Image,
  InputAccessoryView,
  Keyboard,
  PanResponder,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { Artwork } from './Artwork';
import { MiniShazamBars } from './MiniShazamBars';
import { setActiveLyricTimestamps } from '../services/audioEnergy';
import { GlowingLyricLine } from './GlowingLyricLine';
import { GeminiLyricsModal } from './GeminiLyricsModal';
import { LyricsShareModal } from './LyricsShareModal';
import { GlobeSvgIcon, WaveformSvgIcon } from './SettingsIcons';
import { HapticsWaveIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon, SeekBack10Icon, SeekForward10Icon, SleepMoonIcon } from './PlayerIcons';
import { cleanTrackTitle, fmtTime, getTrackVideoThumbUri, isCleanArtworkURL, type RepeatMode, type Track } from '../types';
import { autoSyncLyricsWithGemini } from '../services/autoSyncLyrics';
import { getAutoSyncEnabled, loadGeminiApiKey } from '../services/geminiLyrics';
import { autoFetchLyricsCascade, cleanLyricsText, fetchSyncedLyrics, findActiveLyricIndex, listenAndGetLyrics, parseLRC, saveLyricOffset, searchLRCLIBManual, type LRCLIBSearchCandidate, type LyricLine, type LyricsResult } from '../services/lyrics';
import { getPlaybackTime, subscribePlaybackTime } from '../services/playbackProgress';
import { getContrastTextColor } from '../theme/ThemeContext';
import LinearGradient from 'react-native-linear-gradient';
import {
  IDBlurView,
  IDRoutePickerView,
  NativeAudioEngine,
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
  onSaveIdentifiedTrack?: (track: Track, info: { title: string; artist: string; coverUrl?: string | null }) => void;
  onSetSleep: (min: number) => void;
  sleepMinLeft: number;
  onOpenVideo?: (track: Track) => void;
  onOpenGeminiSettings?: () => void;
}

const isArabicLine = (text: string) => /[\u0600-\u06FF]/.test(text);

export const NowPlayingModal: React.FC<Props> = ({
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
  onSaveIdentifiedTrack,
  onSetSleep,
  sleepMinLeft,
  onOpenVideo,
  onOpenGeminiSettings,
}) => {
  const [panel, setPanel] = useState<'lyrics' | 'art' | 'queue'>('lyrics');
  const [editingLyrics, setEditingLyrics] = useState(false);
  const [showShareLyrics, setShowShareLyrics] = useState(false);
  const [showGeminiLyrics, setShowGeminiLyrics] = useState(false);
  const [autoSyncing, setAutoSyncing] = useState(false);
  const [autoSyncProgress, setAutoSyncProgress] = useState('');
  const [autoSyncStatusMsg, setAutoSyncStatusMsg] = useState<string | null>(null);
  const [cascadeStatusText, setCascadeStatusText] = useState<string | null>(null);
  const [cascadeRetryNonce, setCascadeRetryNonce] = useState(0);
  const syncRunIdRef = useRef(0);
  const lastSyncHashRef = useRef('');
  const pasteDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevDraftRef = useRef('');
  const trackRef = useRef(track);
  trackRef.current = track;
  const [showHapticPicker, setShowHapticPicker] = useState(false);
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

  // v3: Dynamic artwork colors, EQ/Bass Boost sheet, Keep-Awake & Haptics
  const [domColors, setDomColors] = useState<{ primary: string; secondary: string; background: string } | null>(null);
  const [showEQ, setShowEQ] = useState(false);
  const [eqEnabled, setEqEnabled] = useState(false);
  const [eqPreset, setEqPreset] = useState<'flat' | 'bass' | 'vocal' | 'treble' | 'night'>('flat');
  const [bassBoostDb, setBassBoostDb] = useState(0);
  const [showToolsBar, setShowToolsBar] = useState(false);
  const [showSyncBar, setShowSyncBar] = useState(false);
  const toolsAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setShowSyncBar(false);
  }, [track?.id, panel]);

  useEffect(() => {
    setAutoSyncStatusMsg(null);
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
    Animated.spring(sheetAnim, {
      toValue: 0,
      velocity: Math.max(0.4, Math.min(3.5, Math.abs(vel))),
      damping: 28,
      stiffness: 320,
      mass: 0.78,
      overshootClamping: true,
      restDisplacementThreshold: 0.015,
      restSpeedThreshold: 0.015,
      useNativeDriver: true,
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
      Animated.spring(sheetAnim, {
        toValue: 1,
        damping: 26,
        stiffness: 270,
        mass: 0.82,
        restDisplacementThreshold: 0.008,
        restSpeedThreshold: 0.008,
        useNativeDriver: true,
      }).start();
    } else if (mounted && !closingRef.current) {
      closingRef.current = true;
      Animated.spring(sheetAnim, {
        toValue: 0,
        damping: 28,
        stiffness: 320,
        mass: 0.78,
        overshootClamping: true,
        restDisplacementThreshold: 0.015,
        restSpeedThreshold: 0.015,
        useNativeDriver: true,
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
          Animated.spring(dragY, {
            toValue: 0,
            damping: 22,
            stiffness: 280,
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(dragY, {
          toValue: 0,
          damping: 22,
          stiffness: 280,
          useNativeDriver: true,
        }).start();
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
        setAutoSyncStatusMsg(isRTL ? 'أضف كلمات الأغنية أولاً' : 'Add plain lyrics first');
      }
      return;
    }

    const syncHash = `${targetTrack.id}:${cleanedPlain.length}:${cleanedPlain.slice(0, 48)}`;
    if (!manualTrigger && lastSyncHashRef.current === syncHash) {
      return;
    }

    const key = await loadGeminiApiKey();
    if (!key) {
      if (manualTrigger) {
        if (onOpenGeminiSettings) {
          handleDismissAnimated();
          onOpenGeminiSettings();
        } else {
          setAutoSyncStatusMsg(isRTL ? 'أضف مفتاح Gemini في الإعدادات' : 'Add Gemini API key in Settings');
        }
      }
      return;
    }

    if (!manualTrigger && !getAutoSyncEnabled()) {
      return;
    }

    lastSyncHashRef.current = syncHash;
    const runId = ++syncRunIdRef.current;
    setAutoSyncing(true);
    setAutoSyncStatusMsg(null);
    setAutoSyncProgress(isRTL ? 'جاري تجهيز المقاطع...' : 'Preparing audio...');

    try {
      const res = await autoSyncLyricsWithGemini({
        track: targetTrack,
        plainLyrics: cleanedPlain,
        apiKey: key,
        onProgress: (done, total) => {
          if (syncRunIdRef.current === runId && trackRef.current?.id === targetTrack.id) {
            setAutoSyncProgress(
              isRTL
                ? `جاري مزامنة الصوت (${done}/${total})...`
                : `Syncing vocals (${done}/${total})...`,
            );
          }
        },
        isCancelled: () => syncRunIdRef.current !== runId,
      });

      if (syncRunIdRef.current !== runId && !res.ok) return;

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
              setAutoSyncStatusMsg(
                isRTL
                  ? 'نزّل الأغنية أولاً لتفعيل المزامنة التلقائية'
                  : 'Download the track first to auto-sync lyrics',
              );
            }
          } else {
            setAutoSyncStatusMsg(
              res.error || (isRTL ? 'تعذرت المزامنة التلقائية' : 'Auto-sync failed'),
            );
          }
        }
      }
    } finally {
      if (syncRunIdRef.current === runId) {
        setAutoSyncing(false);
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
    setShowToolsBar(next);
    Animated.spring(toolsAnim, {
      toValue: next ? 1 : 0,
      useNativeDriver: true,
      damping: 18,
      stiffness: 240,
      mass: 0.7,
    }).start();
  };

  const cycleSpeed = () => {
    const speeds = [1, 1.25, 1.5, 2, 0.75];
    const idx = speeds.findIndex((x) => Math.abs(x - playbackSpeed) < 0.01);
    const next = speeds[(idx + 1) % speeds.length];
    hapticTap('selection');
    onChangeSpeed(next);
  };

  const hapticTap = (kind: 'light' | 'medium' | 'selection' = 'light') => {
    try {
      if (kind === 'selection') {
        NativeHaptics?.selection?.();
      } else {
        NativeHaptics?.impact?.(kind);
      }
    } catch {}
  };

  useEffect(() => {
    let active = true;
    const art = track?.artworkURL;
    if (!visible || !art || !isCleanArtworkURL(art) || !NativeAudioTools?.extractDominantColors) {
      setDomColors(null);
      return;
    }
    NativeAudioTools.extractDominantColors(art)
      .then((res: any) => {
        if (!active || !res) return;
        if (typeof res.primary === 'string' && typeof res.secondary === 'string' && typeof res.background === 'string') {
          setDomColors({ primary: res.primary, secondary: res.secondary, background: res.background });
        }
      })
      .catch(() => {});
    return () => { active = false; };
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

  const applyEQPreset = (preset: 'flat' | 'bass' | 'vocal' | 'treble' | 'night') => {
    hapticTap('selection');
    setEqPreset(preset);
    const map: Record<string, number[]> = {
      flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      bass: [6, 5, 4, 2, 0, 0, 0, 1, 2, 2],
      vocal: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1],
      treble: [-1, 0, 0, 0, 1, 2, 4, 5, 5, 4],
      night: [2, 1, 0, -1, -1, 0, 1, 2, 1, 0],
    };
    const gains = map[preset] || map.flat;
    const nextEnabled = preset !== 'flat' || bassBoostDb > 0;
    setEqEnabled(nextEnabled);
    try {
      NativeAudioEngine?.setEQEnabled?.(nextEnabled);
      NativeAudioEngine?.setEQBands?.(gains);
    } catch {}
  };

  const applyBassBoost = (db: number) => {
    hapticTap('light');
    setBassBoostDb(db);
    const nextEnabled = db > 0 || eqPreset !== 'flat';
    setEqEnabled(nextEnabled);
    try {
      NativeAudioEngine?.setEQEnabled?.(nextEnabled);
      NativeAudioEngine?.setBassBoost?.(db);
    } catch {}
  };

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

  useEffect(() => {
    ambientFade.setValue(0.35);
    Animated.timing(ambientFade, {
      toValue: 1,
      duration: 520,
      useNativeDriver: true,
    }).start();
  }, [track?.id, track?.artworkURL, ambientFade]);
  const [barWidth, setBarWidth] = useState(300);
  const [scrubPreview, setScrubPreview] = useState<number | null>(null);
  const scrubTargetRef = useRef<number | null>(null);
  const barOriginXRef = useRef<number>(0);

  // Synced multi-source lyrics state (LRCLIB + Kugou LRC + lyrics.ovh + Listen)
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [syncedLines, setSyncedLines] = useState<LyricLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState('');
  const [lyricsSource, setLyricsSource] = useState<LyricsResult['source']>('none');
  const [lyricOffsetSec, setLyricOffsetSec] = useState(0);

  const scrollRef = useRef<ScrollView>(null);
  const lineLayouts = useRef<Record<number, { y: number; h: number }>>({});
  const scrollViewH = useRef<number>(360);
  const lastScrolledIdx = useRef<number>(-1);
  const userScrolling = useRef<boolean>(false);
  const resumeScrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Open straight onto Lyrics whenever a new song starts!
  useEffect(() => {
    if (!track) return;
    setPanel('lyrics');
    setEditingLyrics(false);
    setShowLrcSearch(false);
    setListenStatusMsg('');
    setIdentifiedTrack(null);
    setLyricOffsetSec(0);
    setScrubPreview(null);
    scrubTargetRef.current = null;
    lineLayouts.current = {};
    lastScrolledIdx.current = -1;
  }, [track?.id]);

  // Auto-fetch time-synced LRC lyrics via multi-source background cascade (or use saved custom lyrics)
  useEffect(() => {
    if (!track) return;
    let alive = true;
    const targetTrack = track;
    setLoadingLyrics(true);
    setCascadeStatusText(null);
    setSyncedLines([]);
    setPlainLyrics('');
    setLyricsSource('none');
    lineLayouts.current = {};
    lastScrolledIdx.current = -1;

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
        if (res.synced.length === 0 && res.plain && res.plain.trim().length > 0 && res.source !== 'custom') {
          onSaveLyrics(res.plain, targetTrack.id);
          void runAutoSync(targetTrack, res.plain, false);
        }
      })
      .finally(() => {
        if (alive) {
          setLoadingLyrics(false);
          setCascadeStatusText(null);
        }
      });

    return () => {
      alive = false;
    };
  }, [track?.id, track?.title, track?.artist, lyrics, cascadeRetryNonce]);

  const [doubleTapSide, setDoubleTapSide] = useState<'left' | 'right' | null>(null);
  const lastTapRef = useRef<{ side: 'left' | 'right'; at: number }>({ side: 'left', at: 0 });
  const doubleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (doubleTapTimerRef.current) clearTimeout(doubleTapTimerRef.current);
    };
  }, []);

  const [liveTime, setLiveTime] = useState(() => propCurrentTime ?? getPlaybackTime());
  useEffect(() => {
    if (!visible) return;
    setLiveTime(getPlaybackTime());
    return subscribePlaybackTime(setLiveTime);
  }, [visible]);
  const currentTime = propCurrentTime !== undefined ? propCurrentTime : liveTime;

  const [smoothTime, setSmoothTime] = useState(currentTime);
  const anchorRef = useRef({ base: currentTime, at: Date.now() });

  useEffect(() => {
    anchorRef.current = { base: currentTime, at: Date.now() };
    setSmoothTime(currentTime);
  }, [currentTime, track?.id]);

  useEffect(() => {
    if (!visible || !isPlaying || isBuffering || panel !== 'lyrics' || syncedLines.length === 0) return;
    const iv = setInterval(() => {
      const dt = (Date.now() - anchorRef.current.at) / 1000;
      // Never extrapolate more than 0.45s past the last real native playback tick!
      setSmoothTime(anchorRef.current.base + Math.max(0, Math.min(dt, 0.45)) * playbackSpeed);
    }, 50);
    return () => clearInterval(iv);
  }, [visible, isPlaying, isBuffering, panel, playbackSpeed, syncedLines.length]);

  const effectiveLyricTime = Math.max(0, smoothTime - outputLatency + lyricOffsetSec);
  const activeIdx = useMemo(
    () => findActiveLyricIndex(syncedLines, effectiveLyricTime),
    [syncedLines, effectiveLyricTime],
  );

  useEffect(() => {
    setActiveLyricTimestamps(
      track?.id || null,
      syncedLines.length > 0 ? syncedLines.map((l) => l.timeSec) : [],
    );
  }, [track?.id, syncedLines]);

  // Smoothly auto-scroll to keep the active line centered!
  useEffect(() => {
    if (!visible || panel !== 'lyrics' || editingLyrics) return;
    if (activeIdx < 0 || activeIdx === lastScrolledIdx.current) return;
    if (userScrolling.current) return;
    const layout = lineLayouts.current[activeIdx];
    if (!layout || !scrollRef.current) return;
    lastScrolledIdx.current = activeIdx;
    const targetY = Math.max(0, layout.y - scrollViewH.current * 0.36 + layout.h * 0.5);
    scrollRef.current.scrollTo({ y: targetY, animated: true });
  }, [activeIdx, visible, panel, editingLyrics]);

  useEffect(() => {
    return () => {
      if (resumeScrollTimer.current) clearTimeout(resumeScrollTimer.current);
    };
  }, []);

  if (!track) return null;
  const total = Math.max(duration || track.duration || 1, 1);
  const shownTime = scrubPreview !== null ? scrubPreview : currentTime;
  const pct = Math.min(Math.max(shownTime / total, 0), 1);
  const artSize = Math.min(Dimensions.get('window').width - 72, 330);

  const computeScrubSecFromX = (x: number): number => {
    const ratio = Math.min(Math.max(x / Math.max(barWidth, 1), 0), 1);
    return ratio * total;
  };

  const handleScrubGrant = (e: any) => {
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
    const pageX = Number(e?.nativeEvent?.pageX);
    const fallbackX = Number.isFinite(pageX)
      ? pageX - barOriginXRef.current
      : Number(e?.nativeEvent?.locationX ?? 0);
    const targetSec = scrubTargetRef.current !== null ? scrubTargetRef.current : computeScrubSecFromX(fallbackX);
    scrubTargetRef.current = null;
    setScrubPreview(null);
    userScrolling.current = false;
    lastScrolledIdx.current = -1;
    anchorRef.current = { base: targetSec, at: Date.now() };
    setSmoothTime(targetSec);
    onSeek(targetSec, false);
  };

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

  const seekBy = (deltaSeconds: number) => {
    const base = scrubPreview !== null ? scrubPreview : currentTime;
    const maxDur = total > 0 ? total : duration || track.duration || 0;
    const rawTarget = Math.max(0, base + deltaSeconds);
    const targetSec = maxDur > 0 ? Math.min(maxDur, rawTarget) : rawTarget;
    userScrolling.current = false;
    lastScrolledIdx.current = -1;
    anchorRef.current = { base: targetSec, at: Date.now() };
    setSmoothTime(targetSec);
    onSeek(targetSec, false);
  };

  const handleCoverSideTap = (side: 'left' | 'right') => {
    const now = Date.now();
    if (lastTapRef.current.side === side && now - lastTapRef.current.at <= 320) {
      lastTapRef.current = { side, at: 0 };
      seekBy(side === 'left' ? -10 : 10);
      setDoubleTapSide(side);
      if (doubleTapTimerRef.current) clearTimeout(doubleTapTimerRef.current);
      doubleTapTimerRef.current = setTimeout(() => setDoubleTapSide(null), 650);
    } else {
      lastTapRef.current = { side, at: now };
    }
  };

  if (!mounted || !track) return null;

  const overlayTranslateY = Animated.add(
    sheetAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [winH * 0.42, 0],
    }),
    dragY,
  );
  const overlayScale = sheetAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.78, 1],
  });
  const overlayOpacity = sheetAnim.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [0, 0.94, 1],
  });

  return (
    <Animated.View
      style={[
        styles.modalHost,
        {
          opacity: overlayOpacity,
          transform: [{ translateY: overlayTranslateY }, { scale: overlayScale }],
        },
      ]}>
      <View style={styles.root}>
        {/* Dynamic Cover-Art Ambient Background (Apple Music Style) */}
        {isCleanArtworkURL(track.artworkURL) && (
          <Animated.View style={[StyleSheet.absoluteFillObject, { opacity: ambientFade }]} pointerEvents="none">
            <Image
              source={{ uri: track.artworkURL }}
              style={[StyleSheet.absoluteFillObject, { transform: [{ scale: 1.18 }] }]}
              blurRadius={60}
              resizeMode="cover"
            />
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
        <View style={styles.scrim} pointerEvents="none" />

        <SafeAreaView style={styles.safe}>
          {/* Top Dismiss Bar (tap chevron or swipe down to minimize instantly onto Mini-Player) */}
          <View {...topBarPan.panHandlers} style={[styles.topBar, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity onPress={() => handleDismissAnimated()} style={styles.closeBtn}>
              <Text style={styles.closeTxt}>⌄</Text>
            </TouchableOpacity>
            <View style={[styles.switcher, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <TouchableOpacity
                onPress={() => setPanel('lyrics')}
                style={[styles.switchPill, panel === 'lyrics' && styles.switchActive]}>
                <Text numberOfLines={1} style={[styles.switchTxt, panel === 'lyrics' && styles.switchTxtActive]}>
                  {isRTL ? 'الكلمات' : 'Lyrics'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setPanel('art')}
                style={[styles.switchPill, panel === 'art' && styles.switchActive]}>
                <Text numberOfLines={1} style={[styles.switchTxt, panel === 'art' && styles.switchTxtActive]}>
                  {isRTL ? 'الغلاف' : 'Cover'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setPanel('queue')}
                style={[styles.switchPill, panel === 'queue' && styles.switchActive]}>
                <Text numberOfLines={1} style={[styles.switchTxt, panel === 'queue' && styles.switchTxtActive]}>
                  {isRTL ? 'الانتظار' : 'Queue'}
                </Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity onPress={onToggleFavorite} style={styles.closeBtn}>
              <Text style={{ fontSize: 20, color: isFavorite ? accent : '#FFFFFFDD' }}>
                {isFavorite ? '♥' : '♡'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Compact Header when viewing Lyrics or Queue */}
          {panel !== 'art' && (
            <TouchableOpacity
              onPress={() => setPanel('art')}
              style={[styles.compactHead, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <Artwork uri={track.artworkURL} videoUri={getTrackVideoThumbUri(track)} size={50} radius={10} accent={accent} iconSize={22} />
              <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                <Text numberOfLines={1} style={styles.compactTitle}>
                  {cleanTrackTitle(track.title)}
                </Text>
                <Text numberOfLines={1} style={styles.compactSub}>
                  {track.artist} · {isDownloaded ? 'OFFLINE' : track.source.toUpperCase()}
                </Text>
              </View>
              <MiniShazamBars
                active={isPlaying}
                color="#FFFFFF"
                trackId={track.id}
                localPath={track.localPath}
                duration={duration || track.duration || 0}
              />
              {!isDownloaded && (track.isDownloadable || track.downloadURL) && (
                <TouchableOpacity onPress={onDownload} style={styles.circleBtn}>
                  <Text style={styles.circleIcon}>↓</Text>
                </TouchableOpacity>
              )}
            </TouchableOpacity>
          )}

          {/* MAIN CONTENT: Synced Glowing Lyrics */}
          {panel === 'lyrics' && (
            <View style={styles.midPanel}>
              <View style={{ marginBottom: 8 }}>
                <View style={[styles.panelHeader, { marginBottom: 0, flexDirection: isRTL ? 'row-reverse' : 'row', paddingHorizontal: 2 }]}>
                  <Text numberOfLines={1} style={[styles.syncBadge, { flexShrink: 1, marginRight: isRTL ? 0 : 8, marginLeft: isRTL ? 8 : 0 }]}>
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
                  <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                    {syncedLines.length > 0 && !editingLyrics && (
                      <TouchableOpacity
                        onPress={() => {
                          hapticTap('selection');
                          setShowSyncBar((v) => !v);
                        }}
                        style={[
                          styles.pillBtn,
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
                        <Text style={[styles.pillTxt, { fontSize: 11.5, fontVariant: ['tabular-nums'] }]}>
                          {`⏱ ${
                            Math.round(lyricOffsetSec * 1000) > 0
                              ? `+${Math.round(lyricOffsetSec * 1000)}ms`
                              : `${Math.round(lyricOffsetSec * 1000)}ms`
                          }`}
                        </Text>
                      </TouchableOpacity>
                    )}
                    {!editingLyrics && (syncedLines.length > 0 || plainLyrics.trim().length > 0) && (
                      <>
                        <TouchableOpacity
                          disabled={autoSyncing}
                          onPress={() => {
                            const raw = syncedLines.length > 0
                              ? syncedLines.map((l) => l.text).join('\n')
                              : (plainLyrics || lyrics || '');
                            void runAutoSync(track, raw, true);
                          }}
                          style={[
                            styles.pillBtn,
                            {
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 5,
                              borderWidth: 0.8,
                              borderColor: autoSyncing ? accent : 'rgba(255,255,255,0.22)',
                              backgroundColor: autoSyncing ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.12)',
                              opacity: autoSyncing ? 0.78 : 1,
                            },
                          ]}>
                          <WaveformSvgIcon size={13} color={autoSyncing ? accent : '#FFFFFF'} />
                          <Text style={styles.pillTxt}>
                            {autoSyncing
                              ? (isRTL ? 'جاري المزامنة...' : 'Syncing...')
                              : (isRTL ? 'مزامنة تلقائية' : 'Auto-Sync')}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setShowShareLyrics(true)}
                          style={[styles.pillBtn, { borderWidth: 0.8, borderColor: 'rgba(255,255,255,0.22)', backgroundColor: 'rgba(255,255,255,0.12)' }]}>
                          <Text style={styles.pillTxt}>{isRTL ? 'مشاركة' : 'Share'}</Text>
                        </TouchableOpacity>
                      </>
                    )}
                    {editingLyrics ? (
                      <TouchableOpacity
                        onPress={saveDraftAndClose}
                        style={[
                          styles.pillBtn,
                          {
                            backgroundColor: accent,
                            borderWidth: 0.8,
                            borderColor: accent,
                            paddingHorizontal: 14,
                          },
                        ]}>
                        <Text style={[styles.pillTxt, { color: getContrastTextColor(accent), fontWeight: '800' }]}>
                          {s.save}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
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
                      style={[styles.pillBtn, { borderWidth: 0.8, borderColor: 'rgba(255,255,255,0.22)', backgroundColor: 'rgba(255,255,255,0.12)' }]}>
                      <Text style={styles.pillTxt}>{editingLyrics ? s.cancel : isRTL ? 'تعديل' : 'Edit'}</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {(autoSyncing || autoSyncStatusMsg) && !editingLyrics && (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginTop: 8,
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 12,
                      backgroundColor: 'rgba(255,255,255,0.10)',
                      borderWidth: 0.8,
                      borderColor: 'rgba(255,255,255,0.16)',
                      gap: 8,
                    }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
                      {autoSyncing ? (
                        <ActivityIndicator size="small" color={accent} />
                      ) : (
                        <WaveformSvgIcon size={14} color={accent} />
                      )}
                      <Text
                        numberOfLines={2}
                        style={{
                          flex: 1,
                          color: 'rgba(255,255,255,0.9)',
                          fontSize: 12,
                          fontWeight: '600',
                        }}>
                        {autoSyncing ? autoSyncProgress : autoSyncStatusMsg}
                      </Text>
                    </View>
                    {!autoSyncing && autoSyncStatusMsg && (
                      <TouchableOpacity
                        onPress={() => setAutoSyncStatusMsg(null)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                        <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '700' }}>✕</Text>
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
                          styles.pillBtn,
                          { borderColor: accent },
                        ]}>
                        <Text style={styles.pillTxt}>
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
                          styles.pillBtn,
                          {
                            flexDirection: isRTL ? 'row-reverse' : 'row',
                            alignItems: 'center',
                            gap: 5,
                            borderWidth: 0.8,
                            borderColor: 'rgba(255,255,255,0.22)',
                          },
                        ]}>
                        <GlobeSvgIcon size={13} color="#FFFFFF" />
                        <Text style={styles.pillTxt}>
                          {isRTL ? 'بحث جوجل' : 'Search Google'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setShowLrcSearch((v) => !v)}
                        style={[
                          styles.pillBtn,
                          showLrcSearch && { backgroundColor: accent, borderColor: accent },
                        ]}>
                        <Text style={[styles.pillTxt, showLrcSearch && { color: getContrastTextColor(accent) }]}>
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

                  {editingLyrics && autoSyncing ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        marginBottom: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 10,
                        backgroundColor: 'rgba(255,255,255,0.10)',
                        alignSelf: isRTL ? 'flex-end' : 'flex-start',
                      }}>
                      <ActivityIndicator size="small" color={accent} />
                      <Text style={{ color: 'rgba(255,255,255,0.88)', fontSize: 12, fontWeight: '600' }}>
                        {autoSyncProgress || (isRTL ? 'جاري المزامنة التلقائية...' : 'Auto-syncing...')}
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
                <View style={{ flex: 1 }}>
                  <ScrollView
                    ref={scrollRef}
                    keyboardShouldPersistTaps="handled"
                    onLayout={(e) => {
                      scrollViewH.current = e.nativeEvent.layout.height;
                    }}
                    onScrollBeginDrag={handleUserScrollStart}
                    onScrollEndDrag={handleUserScrollEnd}
                    onMomentumScrollEnd={handleUserScrollEnd}
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={{ paddingTop: 28, paddingBottom: 180, gap: 16 }}>
                    {syncedLines.map((line, i) => {
                      const isActive = i === activeIdx;
                      const isPast = activeIdx >= 0 && i < activeIdx;
                      const isNear = Math.abs(i - activeIdx) === 1;
                      const rtlLine = isArabicLine(line.text);
                      return (
                        <TouchableOpacity
                          key={`${i}-${line.timeSec}`}
                          activeOpacity={0.75}
                          hitSlop={{ top: 4, bottom: 4, left: 8, right: 8 }}
                          onLayout={(e) => {
                            lineLayouts.current[i] = {
                              y: e.nativeEvent.layout.y,
                              h: e.nativeEvent.layout.height,
                            };
                          }}
                          onPress={() => {
                            hapticTap('selection');
                            const targetSec = Math.max(0, line.timeSec + outputLatency - lyricOffsetSec);
                            userScrolling.current = false;
                            lastScrolledIdx.current = -1;
                            anchorRef.current = { base: targetSec, at: Date.now() };
                            setSmoothTime(targetSec);
                            onSeek(targetSec, true);
                          }}
                          style={styles.lyricRow}>
                          {isActive ? (
                            <GlowingLyricLine
                              text={line.text}
                              startSec={line.timeSec}
                              endSec={syncedLines[i + 1]?.timeSec ?? total}
                              currentTime={effectiveLyricTime}
                              isRTL={rtlLine}
                              fontSize={26}
                              lineHeight={39}
                              words={line.words}
                            />
                          ) : (
                            <Text
                              style={[
                                styles.syncedLine,
                                { textAlign: rtlLine ? 'right' : 'left' },
                                isPast
                                  ? styles.syncedLinePast
                                  : isNear
                                  ? styles.syncedLineNear
                                  : styles.syncedLineFar,
                              ]}>
                              {line.text}
                            </Text>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                    <Text style={styles.lrcCredit}>LRCLIB / Kugou Synced Lyrics · {isRTL ? 'اضغط أي سطر للقفز إليه' : 'Tap any line to jump'}</Text>
                  </ScrollView>
                  <LinearGradient
                    colors={[(domColors?.background || '#0A0A0E') + 'E6', 'transparent']}
                    style={styles.lyricFadeTop}
                    pointerEvents="none"
                  />
                  <LinearGradient
                    colors={['transparent', (domColors?.background || '#0A0A0E') + 'E6']}
                    style={styles.lyricFadeBottom}
                    pointerEvents="none"
                  />
                </View>
              ) : plainLyrics ? (
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 14, paddingBottom: 60 }}>
                  <Text style={[styles.lyricsBody, { textAlign: isArabicLine(plainLyrics) ? 'right' : 'left' }]}>
                    {plainLyrics}
                  </Text>
                </ScrollView>
              ) : (
                <View style={styles.centerEmpty}>
                  <Text style={{ fontSize: 38, color: 'rgba(255,255,255,0.28)' }}>❞</Text>
                  <Text style={styles.emptyTxt}>
                    {listeningAudio
                      ? isRTL ? 'جاري التعرّف عبر Shazam...' : 'Recognizing with Shazam...'
                      : isRTL ? 'لم يتم العثور على كلمات تلقائياً — جرب بحث Google' : "Couldn't find matching lyrics automatically"}
                  </Text>
                  {listenStatusMsg ? (
                    <Text style={{ color: identifiedTrack ? '#FFFFFFDD' : '#FFBF69', fontSize: 12.5, textAlign: 'center', paddingHorizontal: 14 }}>
                      {listenStatusMsg}
                    </Text>
                  ) : null}
                  {identifiedTrack ? (
                    <TouchableOpacity
                      onPress={() => openLyricsEditor(lyrics || '', identifiedTrack)}
                      style={[
                        styles.pillBtn,
                        {
                          marginTop: 6,
                          paddingHorizontal: 18,
                          paddingVertical: 10,
                          backgroundColor: accent,
                          borderColor: accent,
                        },
                      ]}>
                      <Text style={[styles.pillTxt, { fontSize: 13, color: getContrastTextColor(accent) }]}>
                        {isRTL ? 'ابحث في LRCLIB عن هذه الأغنية' : 'Search LRCLIB for this song'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    onPress={handleListenForLyrics}
                    disabled={listeningAudio}
                    style={[
                      styles.pillBtn,
                      {
                        marginTop: 8,
                        paddingHorizontal: 20,
                        paddingVertical: 11,
                        backgroundColor: identifiedTrack ? 'rgba(255,255,255,0.12)' : accent,
                        borderColor: accent,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                      },
                    ]}>
                    {listeningAudio ? (
                      <ActivityIndicator size="small" color={getContrastTextColor(accent)} />
                    ) : null}
                    <Text
                      style={[
                        styles.pillTxt,
                        { fontSize: 13.5, color: identifiedTrack ? '#FFFFFF' : getContrastTextColor(accent) },
                      ]}>
                      {listeningAudio
                        ? isRTL ? 'جاري التعرّف عبر Shazam...' : 'Recognizing with Shazam...'
                        : isRTL ? 'اسمع الأغنية وجيب الكلمات' : 'Listen & Get Lyrics'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => openLyricsEditor(lyrics || '')}
                    style={[styles.pillBtn, { marginTop: 4, paddingHorizontal: 18, paddingVertical: 10 }]}>
                    <Text style={[styles.pillTxt, { fontSize: 13 }]}>
                      {isRTL ? '+ إضافة كلمات يدوياً' : '+ Add Lyrics Manually'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      Keyboard.dismiss();
                      setShowGeminiLyrics(true);
                    }}
                    style={[
                      styles.pillBtn,
                      {
                        marginTop: 4,
                        paddingHorizontal: 18,
                        paddingVertical: 10,
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                        gap: 6,
                        borderWidth: 0.8,
                        borderColor: 'rgba(255,255,255,0.24)',
                      },
                    ]}>
                    <GlobeSvgIcon size={14} color="#FFFFFF" />
                    <Text style={[styles.pillTxt, { fontSize: 13 }]}>
                      {isRTL ? 'بحث جوجل' : 'Search Google'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      Keyboard.dismiss();
                      setCascadeRetryNonce((n) => n + 1);
                    }}
                    style={[
                      styles.pillBtn,
                      {
                        marginTop: 2,
                        paddingHorizontal: 16,
                        paddingVertical: 8,
                        backgroundColor: 'rgba(255,255,255,0.06)',
                        borderWidth: 0.6,
                        borderColor: 'rgba(255,255,255,0.16)',
                      },
                    ]}>
                    <Text style={[styles.pillTxt, { fontSize: 12.5, color: 'rgba(255,255,255,0.78)' }]}>
                      {isRTL ? 'إعادة البحث التلقائي' : 'Retry Auto Search'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {/* Artwork View */}
          {panel === 'art' && (
            <>
              <View style={[styles.artWrap, { direction: 'ltr' }]}>
                <View style={{ transform: [{ scale: isPlaying ? 1 : 0.90 }] }}>
                  <Artwork uri={track.artworkURL} videoUri={getTrackVideoThumbUri(track)} size={artSize} radius={20} accent={accent} iconSize={72} />
                </View>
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
                    <View style={{ backgroundColor: 'rgba(0,0,0,0.68)', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <SeekBack10Icon size={18} color="#FFFFFF" />
                      <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>-10s</Text>
                    </View>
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
                    <View style={{ backgroundColor: 'rgba(0,0,0,0.68)', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <SeekForward10Icon size={18} color="#FFFFFF" />
                      <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>+10s</Text>
                    </View>
                  )}
                </TouchableOpacity>
              </View>
              <View style={[styles.titleRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                  <Text numberOfLines={1} style={styles.mainTitle}>{cleanTrackTitle(track.title)}</Text>
                  <Text numberOfLines={1} style={styles.mainSub}>
                    {track.artist} · {isDownloaded ? 'OFFLINE' : track.source.toUpperCase()}
                  </Text>
                </View>
                <MiniShazamBars
                  active={isPlaying}
                  color="#FFFFFF"
                  trackId={track.id}
                  localPath={track.localPath}
                  duration={duration || track.duration || 0}
                />
                {!isDownloaded && (track.isDownloadable || track.downloadURL) && (
                  <TouchableOpacity onPress={onDownload} style={styles.circleBtn}>
                    <Text style={styles.circleIcon}>↓</Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}

          {/* Queue View */}
          {panel === 'queue' && (
            <View style={styles.midPanel}>
              <View style={[styles.panelHeader, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                <Text style={styles.panelTitle}>{s.playingNext}</Text>
                {queue.length > 1 && (
                  <TouchableOpacity onPress={onClearQueue} style={styles.pillBtn}>
                    <Text style={styles.pillTxt}>{s.clearQueue}</Text>
                  </TouchableOpacity>
                )}
              </View>
              <ScrollView showsVerticalScrollIndicator={false}>
                {queue.map((item, idx) => (
                  <View
                    key={`${item.id}-${idx}`}
                    style={[styles.queueRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                    <TouchableOpacity
                      onPress={() => onSelectTrack(item)}
                      style={{ flex: 1, flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
                      <Artwork uri={item.artworkURL} videoUri={getTrackVideoThumbUri(item)} size={44} radius={8} accent={accent} iconSize={16} />
                      <View style={{ flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: idx === currentIndex ? '#FFFFFF' : '#DDDDDD',
                            fontWeight: idx === currentIndex ? '800' : '500',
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
                          onPress={() => onMoveQueueItem(idx, idx - 1)}
                          hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                          style={styles.syncStepBtn}>
                          <Text style={{ color: '#FFFFFFCC', fontSize: 12, fontWeight: '800' }}>↑</Text>
                        </TouchableOpacity>
                      )}
                      {onMoveQueueItem && idx < queue.length - 1 && (
                        <TouchableOpacity
                          onPress={() => onMoveQueueItem(idx, idx + 1)}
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
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Scrubber (hidden while typing in lyrics editor so TextInput sits cleanly above keyboard) */}
          {!(editingLyrics && keyboardHeight > 0) && (
          <>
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
              <View style={[styles.barTrack, scrubPreview !== null && { height: 8, borderRadius: 4 }]} pointerEvents="none">
                <View style={[styles.barFill, scrubPreview !== null && { height: 8, borderRadius: 4 }, { width: `${pct * 100}%`, backgroundColor: '#FFF' }]} />
              </View>
            </View>
            <View style={styles.timeRow}>
              <Text style={styles.timeTxt}>{fmtTime(shownTime)}</Text>
              <Text style={styles.timeTxt}>
                {isBuffering ? '•••' : playbackSpeed !== 1 ? `${playbackSpeed}×` : ''}
              </Text>
              <Text style={styles.timeTxt}>-{fmtTime(Math.max(0, total - shownTime))}</Text>
            </View>
            {Boolean(audioDebug) && (
              <Text numberOfLines={1} style={styles.debugPill}>
                {audioDebug}
              </Text>
            )}
          </View>

          {/* Clean Transport Controls (strict LTR: Shuffle | Prev | Play/Pause | Next | Repeat) */}
          <View style={[styles.transport, { direction: 'ltr', flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingHorizontal: 6 }]}>
            <TouchableOpacity onPress={() => { hapticTap('selection'); onToggleShuffle(); }} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={{ width: 34, alignItems: 'center' }}>
              <Text style={[styles.sideIcon, { fontSize: 19, padding: 4, color: isShuffle ? accent : '#FFFFFF99' }]}>⇄</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { hapticTap('light'); onPrev(); }} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center' }}>
              <PrevIcon size={26} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { hapticTap('medium'); onTogglePlay(); }} activeOpacity={0.82} style={[styles.playBtn, { width: 64, height: 64, borderRadius: 32 }]}>
              {isPlaying ? <PauseIcon size={28} color="#FFFFFF" /> : <PlayIcon size={28} color="#FFFFFF" />}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { hapticTap('light'); onNext(); }} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center' }}>
              <NextIcon size={26} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { hapticTap('selection'); onCycleRepeat(); }} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={{ width: 34, alignItems: 'center' }}>
              <Text style={[styles.sideIcon, { fontSize: 19, padding: 4, color: repeatMode !== 'off' ? accent : '#FFFFFF99' }]}>
                {repeatMode === 'one' ? '↻1' : '↻'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Single Sleek Expandable Tools Trigger (Default Minimal View) */}
          <View style={styles.toolsAnchor}>
            <TouchableOpacity
              onPress={() => toggleToolsBar()}
              activeOpacity={0.8}
              accessibilityLabel={isRTL ? 'الأدوات' : 'Player Tools'}
              hitSlop={{ top: 10, bottom: 10, left: 16, right: 16 }}
              style={[
                styles.toolsToggleBtn,
                showToolsBar && { backgroundColor: accent + '38', borderColor: accent },
              ]}>
              <Text style={{ color: showToolsBar ? '#FFFFFF' : 'rgba(255,255,255,0.85)', fontSize: 18, fontWeight: '700', letterSpacing: 1 }}>
                {showToolsBar ? '✕' : '⋯'}
              </Text>
            </TouchableOpacity>
          </View>
          </>
          )}
        </SafeAreaView>

        {/* Compact Floating Glass Icon Pill Bar (Tap outside or toggle to collapse) */}
        {showToolsBar && (
          <View style={styles.toolsBackdrop} pointerEvents="box-none">
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => toggleToolsBar(false)}
              style={StyleSheet.absoluteFillObject}
            />
            <Animated.View
              style={[
                styles.toolsFloatingPill,
                {
                  opacity: toolsAnim,
                  transform: [
                    { translateY: toolsAnim.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
                    { scale: toolsAnim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
                  ],
                },
              ]}>
              {IDBlurView ? (
                <IDBlurView
                  blurType="ultraThinMaterialDark"
                  style={[StyleSheet.absoluteFillObject, { borderRadius: 28 }]}
                />
              ) : null}
              <TouchableOpacity
                onPress={() => { hapticTap('selection'); onToggleHaptics(); }}
                onLongPress={() => { toggleToolsBar(false); hapticTap('medium'); setShowHapticPicker(true); }}
                delayLongPress={260}
                activeOpacity={0.78}
                accessibilityLabel={isRTL ? 'الاهتزاز' : 'Beat / Haptics'}
                style={[styles.toolPillIcon, hapticsEnabled && { backgroundColor: accent + '40', borderColor: accent }]}>
                <HapticsWaveIcon
                  size={20}
                  color={hapticsEnabled ? accent : 'rgba(255,255,255,0.82)'}
                  active={hapticsEnabled}
                />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => { hapticTap('selection'); onSetSleep(sleepMinLeft > 0 ? 0 : 30); }}
                activeOpacity={0.78}
                accessibilityLabel={isRTL ? 'مؤقت النوم' : 'Sleep Timer'}
                style={[styles.toolPillIcon, sleepMinLeft > 0 && { backgroundColor: accent + '40', borderColor: accent }]}>
                <SleepMoonIcon
                  size={19}
                  color={sleepMinLeft > 0 ? accent : 'rgba(255,255,255,0.82)'}
                  bgColor={sleepMinLeft > 0 ? '#1A1A22' : '#181820'}
                />
                {sleepMinLeft > 0 && (
                  <View style={[styles.sleepBadge, { backgroundColor: accent }]}>
                    <Text style={[styles.sleepBadgeTxt, { color: getContrastTextColor(accent) }]}>
                      {isRTL ? `${sleepMinLeft}د` : `${sleepMinLeft}m`}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>

              {NativeAudioEngine ? (
                <TouchableOpacity
                  onPress={() => { toggleToolsBar(false); hapticTap('selection'); setShowEQ(true); }}
                  activeOpacity={0.78}
                  accessibilityLabel={isRTL ? 'معادل الصوت' : 'EQ'}
                  style={[styles.toolPillIcon, eqEnabled && { backgroundColor: accent + '40', borderColor: accent }]}>
                  <Text style={{ color: eqEnabled ? accent : 'rgba(255,255,255,0.88)', fontSize: 12, fontWeight: '900' }}>
                    EQ
                  </Text>
                </TouchableOpacity>
              ) : null}

              {IDRoutePickerView ? (
                <View style={styles.toolPillIcon}>
                  <IDRoutePickerView style={{ width: 24, height: 24 }} tintColor="#FFFFFFDD" activeTintColor={accent} />
                </View>
              ) : null}

              <TouchableOpacity
                onPress={cycleSpeed}
                activeOpacity={0.78}
                accessibilityLabel={isRTL ? 'سرعة التشغيل' : 'Playback Speed'}
                style={[styles.toolPillIcon, Math.abs(playbackSpeed - 1) > 0.01 && { backgroundColor: accent + '40', borderColor: accent }]}>
                <Text style={{ color: Math.abs(playbackSpeed - 1) > 0.01 ? accent : '#FFFFFFEE', fontSize: 12, fontWeight: '800' }}>
                  {playbackSpeed}×
                </Text>
              </TouchableOpacity>

              {isVideoTrack && NativeVideoCover?.presentFullScreenVideo ? (
                <TouchableOpacity
                  onPress={() => { toggleToolsBar(false); openVideoFullScreen(); }}
                  activeOpacity={0.78}
                  accessibilityLabel={isRTL ? 'عرض الفيديو' : 'Full-Screen Video'}
                  style={styles.toolPillIcon}>
                  <Text style={{ color: '#FFFFFFEE', fontSize: 15 }}>⛶</Text>
                </TouchableOpacity>
              ) : null}
            </Animated.View>
          </View>
        )}

        {/* Compact Frosted Haptic Intensity Picker Popover (Long-Press) */}
        {showHapticPicker && (
          <View style={styles.hapticOverlay}>
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => setShowHapticPicker(false)}
              style={StyleSheet.absoluteFillObject}
            />
            <View style={[styles.hapticPopover, { borderColor: accent + '55' }]}>
              <Text style={styles.hapticPopTitle}>
                {isRTL ? 'شدة الاهتزاز' : 'Haptic Intensity'}
              </Text>
              <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', gap: 8 }}>
                {([
                  { key: 'light' as const, labelAr: 'خفيف', labelEn: 'Light', ms: 12 },
                  { key: 'medium' as const, labelAr: 'متوسط', labelEn: 'Medium', ms: 24 },
                  { key: 'strong' as const, labelAr: 'قوي', labelEn: 'Strong', ms: 42 },
                ]).map((item) => {
                  const active = hapticsIntensity === item.key;
                  return (
                    <TouchableOpacity
                      key={item.key}
                      activeOpacity={0.8}
                      onPress={() => {
                        Vibration.vibrate(item.ms);
                        onChangeHapticsIntensity?.(item.key);
                        setShowHapticPicker(false);
                      }}
                      style={[
                        styles.hapticOpt,
                        active && { backgroundColor: accent, borderColor: accent },
                      ]}>
                      <Text
                        style={[
                          styles.hapticOptTxt,
                          active && { color: getContrastTextColor(accent), fontWeight: '800' },
                        ]}>
                        {isRTL ? item.labelAr : item.labelEn}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>
        )}

        {/* Compact EQ & Bass Boost Popover (v3 IDAudioEngineModule) */}
        {showEQ && (
          <View style={styles.hapticOverlay}>
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => setShowEQ(false)}
              style={StyleSheet.absoluteFillObject}
            />
            <View style={[styles.hapticPopover, { borderColor: accent + '55', maxWidth: 360 }]}>
              <Text style={styles.hapticPopTitle}>
                {isRTL ? 'معادل الصوت وزيادة البيس (EQ)' : 'Equalizer & Bass Boost'}
              </Text>
              <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 6 }}>
                {([
                  { key: 'flat' as const, labelAr: 'طبيعي', labelEn: 'Flat' },
                  { key: 'bass' as const, labelAr: 'بيس', labelEn: 'Bass' },
                  { key: 'vocal' as const, labelAr: 'صوت', labelEn: 'Vocal' },
                  { key: 'treble' as const, labelAr: 'حاد', labelEn: 'Treble' },
                  { key: 'night' as const, labelAr: 'ليلي', labelEn: 'Night' },
                ]).map((p) => {
                  const active = eqPreset === p.key;
                  return (
                    <TouchableOpacity
                      key={p.key}
                      activeOpacity={0.8}
                      onPress={() => applyEQPreset(p.key)}
                      style={[
                        styles.hapticOpt,
                        { minWidth: 58 },
                        active && { backgroundColor: accent, borderColor: accent },
                      ]}>
                      <Text
                        style={[
                          styles.hapticOptTxt,
                          { fontSize: 12 },
                          active && { color: getContrastTextColor(accent), fontWeight: '800' },
                        ]}>
                        {isRTL ? p.labelAr : p.labelEn}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={[styles.hapticPopTitle, { fontSize: 12.5, opacity: 0.8 }]}>
                {isRTL ? `تعزيز البيس: +${bassBoostDb} dB` : `Bass Boost: +${bassBoostDb} dB`}
              </Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {[0, 3, 6, 9, 12].map((db) => {
                  const active = bassBoostDb === db;
                  return (
                    <TouchableOpacity
                      key={db}
                      activeOpacity={0.8}
                      onPress={() => applyBassBoost(db)}
                      style={[
                        styles.hapticOpt,
                        { paddingVertical: 8 },
                        active && { backgroundColor: accent, borderColor: accent },
                      ]}>
                      <Text
                        style={[
                          styles.hapticOptTxt,
                          { fontSize: 12 },
                          active && { color: getContrastTextColor(accent), fontWeight: '800' },
                        ]}>
                        +{db}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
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
  topBar: { alignItems: 'center', justifyContent: 'space-between', paddingTop: 6, paddingBottom: 8, gap: 8 },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.24)',
    borderTopColor: 'rgba(255,255,255,0.44)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeTxt: { color: '#FFF', fontSize: 22, fontWeight: '700', marginTop: -6 },
  switcher: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.10)', borderRadius: 20, padding: 3, gap: 2 },
  switchPill: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 16 },
  switchActive: { backgroundColor: 'rgba(255,255,255,0.26)' },
  switchTxt: { color: 'rgba(255,255,255,0.68)', fontSize: 12.5, fontWeight: '700' },
  switchTxtActive: { color: '#FFFFFF' },
  artWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  compactHead: { alignItems: 'center', gap: 12, paddingVertical: 8 },
  compactTitle: { fontSize: 17, fontWeight: '800', color: '#FFF' },
  compactSub: { fontSize: 12.5, color: '#CCCCDD', marginTop: 1 },
  midPanel: { flex: 1, marginTop: 6, marginBottom: 6 },
  panelHeader: { alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  panelTitle: { fontSize: 17, fontWeight: '700', color: '#FFF' },
  syncBadge: { color: 'rgba(255,255,255,0.78)', fontSize: 12.5, fontWeight: '700' },
  pillBtn: { backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  pillTxt: { color: '#FFF', fontSize: 12, fontWeight: '600' },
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
  titleRow: { alignItems: 'center', gap: 10, marginTop: 8 },
  mainTitle: { fontSize: 22, fontWeight: '800', color: '#FFF' },
  mainSub: { fontSize: 14, color: '#CCCCDD', marginTop: 2 },
  circleBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  circleIcon: { fontSize: 19, color: '#FFF', fontWeight: '700' },
  scrubWrap: { marginTop: 6 },
  barTouch: { paddingVertical: 10 },
  barTrack: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' },
  barFill: { height: 5, borderRadius: 3 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  timeTxt: { fontSize: 12, color: '#FFFFFFAA', fontVariant: ['tabular-nums'] },
  debugPill: {
    marginTop: 4,
    textAlign: 'center',
    fontSize: 10.5,
    color: '#FFBF69',
    backgroundColor: 'rgba(255,159,28,0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', marginVertical: 10 },
  sideIcon: { fontSize: 21, fontWeight: '700', padding: 8 },
  stepTouch: { padding: 10, alignItems: 'center', justifyContent: 'center' },
  stepIcon: { fontSize: 30, color: '#FFF', padding: 8 },
  playBtn: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  playIcon: { fontSize: 30, color: '#FFF' },
  utilRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 10 },
  tinyPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)' },
  tinyTxt: { color: '#FFF', fontSize: 11.5, fontWeight: '700' },
  bottomBar: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 18, paddingTop: 4 },
  iconCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.11)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.20)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sleepBadge: {
    position: 'absolute',
    top: -5,
    right: -8,
    minWidth: 26,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sleepBadgeTxt: {
    fontSize: 9.5,
    fontWeight: '900',
  },
  modePill: {
    flex: 1,
    maxWidth: 180,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.11)',
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTxt: { color: '#FFFFFFEE', fontSize: 13, fontWeight: '700' },
  hapticOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 96,
    paddingHorizontal: 24,
    zIndex: 40,
  },
  hapticPopover: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: 'rgba(24, 24, 30, 0.94)',
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  hapticPopTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
    textAlign: 'center',
  },
  hapticOpt: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hapticOptTxt: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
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
  volumeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 6,
    marginBottom: 8,
    height: 28,
  },
  volumeSlider: {
    flex: 1,
    height: 26,
  },
  volGlyph: {
    fontSize: 12,
    opacity: 0.72,
  },
  toolsAnchor: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 2,
    paddingBottom: 4,
  },
  toolsToggleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolsBackdrop: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 92,
    zIndex: 35,
  },
  toolsFloatingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 28,
    backgroundColor: 'rgba(20, 20, 28, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 18,
  },
  toolPillIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
