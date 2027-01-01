import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Easing,
  InteractionManager,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { fmtTime } from '../types';
import { AudioEvents, NativeAudio } from '../services/native';
import { IDVideoCoverNativeView, NativeAudioTools, NativeVideoCover } from '../services/nativeV3';
import { useAppTheme } from '../theme/ThemeContext';
import { LiquidGlassLayer } from './LiquidGlass';
import { NextIcon, PauseIcon, PlayIcon, PrevIcon } from './PlayerIcons';
import type { GalleryVideoItem } from './VideosTab';

interface Props {
  video: GalleryVideoItem | null;
  expanded: boolean;
  accent: string;
  isRTL: boolean;
  bottomOffset?: number;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onExpand: () => void;
  onCollapse: () => void;
  onClose: () => void;
}

export const LocalVideoPlayerOverlay: React.FC<Props> = React.memo(({
  video,
  expanded,
  accent,
  isRTL,
  bottomOffset = 8,
  hasPrev = true,
  hasNext = true,
  onPrev,
  onNext,
  onExpand,
  onCollapse,
  onClose,
}) => {
  const { colors, isDark } = useAppTheme();
  const { width: winW, height: winH } = useWindowDimensions();
  const isIPad = Platform.OS === 'ios' && (Platform.isPad || winW >= 768);
  const safeTopPad = Platform.OS === 'ios' ? (isIPad ? 28 : 54) : 20;

  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(false);
  const [pip, setPip] = useState(false);
  const [isAppActive, setIsAppActive] = useState(() => AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      setIsAppActive(nextState === 'active');
    });
    return () => sub.remove();
  }, []);
  const [resizeMode, setResizeMode] = useState<'contain' | 'cover'>('contain');
  const [controlsVisible, setControlsVisible] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const controlsOpacity = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const onCollapseRef = useRef(onCollapse);
  const onExpandRef = useRef(onExpand);
  const expandedRef = useRef(expanded);
  const pausedRef = useRef(paused);

  onCollapseRef.current = onCollapse;
  onExpandRef.current = onExpand;
  expandedRef.current = expanded;
  pausedRef.current = paused;

  const clearHideTimer = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const hideControls = () => {
    clearHideTimer();
    setControlsVisible(false);
    Animated.timing(controlsOpacity, {
      toValue: 0,
      duration: 220,
      useNativeDriver: true,
    }).start();
  };

  const scheduleHideControls = (delayMs = 3500) => {
    clearHideTimer();
    if (!expandedRef.current || pausedRef.current) return;
    hideTimerRef.current = setTimeout(() => {
      if (expandedRef.current && !pausedRef.current) {
        hideControls();
      }
    }, delayMs);
  };

  const revealControls = (autoHide = true) => {
    clearHideTimer();
    setControlsVisible(true);
    Animated.timing(controlsOpacity, {
      toValue: 1,
      duration: 160,
      useNativeDriver: true,
    }).start();
    if (autoHide && expandedRef.current && !pausedRef.current) {
      scheduleHideControls(3500);
    }
  };

  useEffect(() => {
    if (video?.id) {
      setPaused(false);
      setMuted(false);
      setPip(false);
      setCurrentTime(0);
      setDuration(Number(video.duration || 0));
      dragY.setValue(0);
      pausedRef.current = false;
      clearHideTimer();
      setControlsVisible(false);
      controlsOpacity.setValue(0);

      const playUri =
        video.uri ||
        (video.path.startsWith('file://') ? video.path : `file://${video.path}`);
      try {
        NativeAudio.setVolume(1);
        NativeAudio.play(playUri, {
          id: video.id,
          title: video.title,
          artist: isRTL ? 'فيديو محفوظ' : 'Saved Video',
          album: 'Downloads',
          duration: Number(video.duration || 0),
          artworkURL: video.artworkURL || '',
        });
      } catch {}

      if (!video.artworkURL && NativeAudioTools?.extractAudioMetadata && video.path) {
        NativeAudioTools.extractAudioMetadata(video.path.replace(/^file:\/\//i, ''))
          .then((meta: any) => {
            const art = meta?.artworkURL || (meta?.artworkPath ? `file://${String(meta.artworkPath).replace(/^file:\/\//i, '')}` : '');
            if (art) {
              try {
                NativeAudio.updateMeta({ id: video.id, artworkURL: art });
              } catch {}
            }
          })
          .catch(() => {});
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video?.id, dragY]);

  const loopRef = useRef(loop);
  loopRef.current = loop;
  const hasNextRef = useRef(hasNext);
  hasNextRef.current = hasNext;
  const onNextRef = useRef(onNext);
  onNextRef.current = onNext;

  // Keep video overlay Play/Pause & live timeline synced with IDAudioModule
  useEffect(() => {
    if (!video?.id || !AudioEvents) return;
    const sub = AudioEvents.addListener('onPlaybackState', (ev: any) => {
      if (typeof ev?.currentTime === 'number' && Number.isFinite(ev.currentTime) && ev.currentTime >= 0) {
        setCurrentTime(ev.currentTime);
      }
      if (typeof ev?.duration === 'number' && Number.isFinite(ev.duration) && ev.duration > 0) {
        setDuration(ev.duration);
      }
      const playing = Boolean(ev?.isPlaying);
      const reason = typeof ev?.debugReason === 'string' ? ev.debugReason : '';
      if (!playing && /^(?:remote|interruption|route)/.test(reason)) {
        pausedRef.current = true;
        setPaused(true);
      } else if (playing && pausedRef.current && reason.startsWith('remote')) {
        pausedRef.current = false;
        setPaused(false);
      }
    });
    const endSub = AudioEvents.addListener('onTrackEnded', () => {
      if (loopRef.current) {
        try {
          NativeAudio.seek(0);
          NativeAudio.resume();
          pausedRef.current = false;
          setPaused(false);
          setCurrentTime(0);
        } catch {}
      } else if (hasNextRef.current && onNextRef.current) {
        onNextRef.current();
      } else {
        pausedRef.current = true;
        setPaused(true);
      }
    });
    return () => {
      sub.remove();
      endSub.remove();
    };
  }, [video?.id]);

  const miniAnim = useRef(new Animated.Value(expanded ? 0 : 1)).current;
  const closingPlayerRef = useRef(false);
  const collapsingRef = useRef(false);

  useEffect(() => {
    collapsingRef.current = false;
    closingPlayerRef.current = false;
    if (expanded) {
      clearHideTimer();
      dragY.setValue(winH);
      Animated.timing(dragY, {
        toValue: 0,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        if (expandedRef.current && !pausedRef.current) {
          scheduleHideControls(3500);
        }
      });
      revealControls(!pausedRef.current);
    } else {
      clearHideTimer();
      dragY.setValue(0);
      miniAnim.setValue(0);
      Animated.timing(miniAnim, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    if (paused) {
      clearHideTimer();
      revealControls(false);
    } else {
      scheduleHideControls(2000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, expanded]);

  useEffect(() => {
    return () => {
      clearHideTimer();
    };
  }, []);

  const collapseWithSpring = () => {
    if (collapsingRef.current || closingPlayerRef.current) return;
    collapsingRef.current = true;
    clearHideTimer();
    // Hide floating header/controls immediately so no text bleeds during slide
    controlsOpacity.setValue(0);
    Animated.timing(dragY, {
      toValue: winH,
      duration: 230,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      dragY.setValue(0);
      collapsingRef.current = false;
      onCollapseRef.current();
    });
  };

  const handleCloseAnimated = () => {
    if (closingPlayerRef.current) return;
    closingPlayerRef.current = true;
    clearHideTimer();
    const finishTeardown = () => {
      InteractionManager.runAfterInteractions(() => {
        setPaused(true);
        pausedRef.current = true;
        try {
          NativeAudio.pause();
          NativeAudio.setVolume(1);
        } catch {}
        closingPlayerRef.current = false;
        onClose();
      });
    };
    if (expandedRef.current) {
      controlsOpacity.setValue(0);
      Animated.timing(dragY, {
        toValue: winH,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(finishTeardown);
    } else {
      Animated.timing(miniAnim, {
        toValue: 0,
        duration: 160,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(finishTeardown);
    }
  };

  // Swipe down in expanded mode -> clean GPU-only slide down to mini-player (never close!)
  const fullPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, g) =>
        expandedRef.current && g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.15,
      onMoveShouldSetPanResponderCapture: (_evt, g) =>
        expandedRef.current && g.dy > 14 && Math.abs(g.dy) > Math.abs(g.dx) * 1.25,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_evt, g) => {
        dragY.setValue(g.dy > 0 ? g.dy : 0);
      },
      onPanResponderRelease: (_evt, g) => {
        if (g.dy > 75 || g.vy > 0.55) {
          collapseWithSpring();
        } else {
          Animated.timing(dragY, {
            toValue: 0,
            duration: 180,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
          if (!pausedRef.current) scheduleHideControls(2000);
        }
      },
      onPanResponderTerminate: () => {
        Animated.timing(dragY, {
          toValue: 0,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
    }),
  ).current;

  // Swipe up in mini mode -> expand back to full-screen
  const miniPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, g) =>
        !expandedRef.current && g.dy < -8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2,
      onPanResponderRelease: (_evt, g) => {
        if (g.dy < -28 || g.vy < -0.45) {
          onExpandRef.current();
        }
      },
    }),
  ).current;

  if (!video) return null;

  const videoUri = video.uri || (video.path.startsWith('file://') ? video.path : `file://${video.path}`);
  const VideoView: any = IDVideoCoverNativeView;

  const miniTranslateY = miniAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [16, 0],
    extrapolate: 'clamp',
  });

  const togglePlayPause = () => {
    setPaused((p) => {
      const next = !p;
      pausedRef.current = next;
      try {
        if (next) NativeAudio.pause();
        else NativeAudio.resume();
      } catch {}
      if (next) {
        revealControls(false);
      } else {
        revealControls(true);
      }
      return next;
    });
  };

  const isWideDock = isIPad || winW >= 768;
  const dockW = isWideDock ? Math.min(560, winW - 32) : winW - 24;
  const dockLeft = isWideDock ? Math.round((winW - dockW) / 2) : 12;

  return (
    <Animated.View
      {...(expanded ? fullPanResponder.panHandlers : miniPanResponder.panHandlers)}
      style={[
        expanded
          ? [
              styles.rootFull,
              {
                transform: [{ translateY: dragY }],
              },
            ]
          : [
              styles.miniDock,
              {
                bottom: bottomOffset,
                left: dockLeft,
                width: dockW,
                opacity: miniAnim,
                transform: [{ translateY: miniTranslateY }],
                shadowOpacity: isDark ? 0.34 : 0.11,
                flexDirection: isRTL ? 'row-reverse' : 'row',
              },
            ],
      ]}>
      {expanded ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: '#050608' }]} />
      ) : (
        <LiquidGlassLayer isDark={isDark} radius={22} variant="pill" />
      )}

      {/* Persistent Native Video Surface (Full edge-to-edge when expanded, never unmounts between Full <-> Mini!) */}
      <View style={expanded ? styles.videoStageFull : styles.videoThumbMini}>
        {VideoView ? (
          <VideoView
            source={{ uri: videoUri }}
            paused={paused || (!isAppActive && !pip)}
            muted={true}
            loop={loop}
            rate={1}
            resizeMode={expanded ? resizeMode : 'cover'}
            pictureInPicture={pip}
            style={StyleSheet.absoluteFillObject}
          />
        ) : (
          <View style={[StyleSheet.absoluteFillObject, styles.fallbackBox]}>
            <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13 }}>
              {isRTL ? 'مشغّل الفيديو غير متاح' : 'Video player unavailable'}
            </Text>
          </View>
        )}

        {expanded && (
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => {
              if (controlsVisible) {
                hideControls();
              } else {
                revealControls(true);
              }
            }}
            style={StyleSheet.absoluteFillObject}
          />
        )}
      </View>

      {/* Expanded Header Bar (Auto-hides after 2s of no touch while playing) */}
      {expanded && (
        <Animated.View
          pointerEvents={controlsVisible ? 'auto' : 'none'}
          style={[
            styles.topBarOverlay,
            { paddingTop: safeTopPad, opacity: controlsOpacity },
          ]}>
          <View style={styles.grabber} />
          <View style={[styles.headerRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              onPress={() => collapseWithSpring()}
              activeOpacity={0.78}
              style={styles.circleBtn}
              accessibilityLabel={isRTL ? 'تصغير للمشغل المصغر' : 'Minimize to mini player'}>
              <Text style={{ color: '#FFF', fontSize: 22, fontWeight: '700', marginTop: -4 }}>⌄</Text>
            </TouchableOpacity>
            <View style={{ flex: 1, paddingHorizontal: 10, alignItems: 'center' }}>
              <Text numberOfLines={1} style={styles.headerTitle}>
                {video.title}
              </Text>
              <Text style={styles.headerHint}>
                {isRTL ? 'اسحب للأسفل للمشغل المصغر' : 'Swipe down for mini player'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={handleCloseAnimated}
              activeOpacity={0.78}
              style={styles.circleBtn}
              accessibilityLabel={isRTL ? 'إغلاق الفيديو' : 'Close video'}>
              <Text style={{ color: '#FFF', fontSize: 20, fontWeight: '700', marginTop: -1 }}>×</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      )}

      {/* Expanded Bottom Controls (Auto-hides after 2s of no touch while playing) */}
      {expanded ? (
        <Animated.View
          pointerEvents={controlsVisible ? 'auto' : 'none'}
          style={[
            styles.bottomControlsOverlay,
            { paddingBottom: Platform.OS === 'ios' ? 40 : 24, opacity: controlsOpacity },
          ]}>
          {/* Live Video Timeline / Progress Bar (read-only until native seek is added to IDVideoCoverView) */}
          {(() => {
            const totalDur = duration > 0 ? duration : Number(video.duration || 0);
            const pct = totalDur > 0 ? Math.max(0, Math.min(1, currentTime / totalDur)) : 0;
            return (
              <View style={styles.timelineWrap}>
                <View style={styles.timelineTrack}>
                  <View
                    style={[
                      styles.timelineFill,
                      { width: `${(pct * 100).toFixed(2)}%` as any, backgroundColor: accent },
                    ]}
                  />
                </View>
                <View style={[styles.timelineLabels, { flexDirection: 'row' }]}>
                  <Text style={styles.timelineTxt}>{fmtTime(currentTime)}</Text>
                  <Text style={styles.timelineTxt}>{totalDur > 0 ? fmtTime(totalDur) : '--:--'}</Text>
                </View>
              </View>
            );
          })()}
          <View style={[styles.controlBar, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              onPress={() => {
                setMuted((m) => {
                  const next = !m;
                  try { NativeAudio.setVolume(next ? 0 : 1); } catch {}
                  return next;
                });
                scheduleHideControls(3500);
              }}
              activeOpacity={0.78}
              style={[styles.pillAction, muted && { backgroundColor: 'rgba(239,68,68,0.28)' }]}>
              <Text style={styles.pillActionTxt}>
                {muted ? (isRTL ? 'مكتوم' : 'Muted') : (isRTL ? 'الصوت' : 'Sound')}
              </Text>
            </TouchableOpacity>

            <View style={styles.transportRow}>
              <TouchableOpacity
                disabled={!hasPrev || !onPrev}
                onPress={() => {
                  onPrev?.();
                  scheduleHideControls(3500);
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                activeOpacity={0.75}
                accessibilityLabel={isRTL ? 'السابق' : 'Previous'}
                style={[styles.skipBtn, (!hasPrev || !onPrev) && { opacity: 0.35 }]}>
                <PrevIcon size={22} color="#FFFFFF" />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={togglePlayPause}
                activeOpacity={0.85}
                style={[styles.mainPlayBtn, { backgroundColor: accent }]}>
                {paused ? (
                  <PlayIcon size={24} color="#FFFFFF" />
                ) : (
                  <PauseIcon size={24} color="#FFFFFF" />
                )}
              </TouchableOpacity>

              <TouchableOpacity
                disabled={!hasNext || !onNext}
                onPress={() => {
                  onNext?.();
                  scheduleHideControls(3500);
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                activeOpacity={0.75}
                accessibilityLabel={isRTL ? 'التالي' : 'Next'}
                style={[styles.skipBtn, (!hasNext || !onNext) && { opacity: 0.35 }]}>
                <NextIcon size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={() => {
                setResizeMode((r) => (r === 'contain' ? 'cover' : 'contain'));
                scheduleHideControls(3500);
              }}
              activeOpacity={0.78}
              style={styles.pillAction}>
              <Text style={styles.pillActionTxt}>
                {resizeMode === 'contain'
                  ? (isRTL ? 'ملء' : 'Fill')
                  : (isRTL ? 'ملاءمة' : 'Fit')}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.secondaryRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              onPress={() => {
                setLoop((l) => !l);
                scheduleHideControls(3500);
              }}
              activeOpacity={0.78}
              style={[styles.chipBtn, loop && { borderColor: accent, backgroundColor: accent + '30' }]}>
              <Text style={[styles.chipTxt, loop && { color: '#FFFFFF' }]}>
                {isRTL ? 'تكرار' : 'Loop'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setPip((p) => !p);
                scheduleHideControls(3500);
              }}
              activeOpacity={0.78}
              style={styles.chipBtn}>
              <Text style={styles.chipTxt}>PiP</Text>
            </TouchableOpacity>
            {NativeVideoCover?.presentFullScreenVideo ? (
              <TouchableOpacity
                onPress={() => {
                  try { NativeAudio.pause(); } catch {}
                  pausedRef.current = true;
                  setPaused(true);
                  NativeVideoCover.presentFullScreenVideo(videoUri, {}, video.title).catch(() => {});
                }}
                activeOpacity={0.78}
                style={styles.chipBtn}>
                <Text style={styles.chipTxt}>
                  {isRTL ? 'تقديم / ملء الشاشة' : 'Full Player'}
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={() => collapseWithSpring()}
              activeOpacity={0.78}
              style={styles.chipBtn}>
              <Text style={styles.chipTxt}>
                {isRTL ? 'تصغير ⌄' : 'Mini ⌄'}
              </Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      ) : (
        /* Minimized Dock Controls */
        <View style={[styles.miniControls, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <TouchableOpacity
            onPress={onExpand}
            activeOpacity={0.78}
            style={{ flex: 1, justifyContent: 'center', alignItems: isRTL ? 'flex-end' : 'flex-start' }}>
            <Text numberOfLines={1} style={[styles.miniTitle, { color: isDark ? '#FFFFFF' : '#000000' }]}>
              {video.title}
            </Text>
            <Text numberOfLines={1} style={[styles.miniSub, { color: isDark ? 'rgba(255,255,255,0.78)' : '#374151' }]}>
              {paused ? (isRTL ? 'متوقف مؤقتاً' : 'Paused') : (isRTL ? 'فيديو يعمل' : 'Playing')}
              {(duration > 0 || video.duration > 0)
                ? ` · ${fmtTime(currentTime)} / ${fmtTime(duration > 0 ? duration : video.duration)}`
                : ''}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={togglePlayPause}
            hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
            style={[styles.miniBtn, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {paused ? <PlayIcon size={17} color={colors.text} /> : <PauseIcon size={17} color={colors.text} />}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleCloseAnimated}
            hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
            style={[styles.miniBtn, { backgroundColor: colors.card, borderColor: colors.border }]}>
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
    zIndex: 9998,
    backgroundColor: '#000000',
    justifyContent: 'space-between',
  },
  topBarOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    paddingBottom: 14,
    backgroundColor: 'rgba(0,0,0,0.42)',
    alignItems: 'center',
    zIndex: 10,
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.34)',
    marginBottom: 10,
  },
  headerRow: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  headerHint: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 11.5,
    marginTop: 2,
  },
  circleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoStageFull: {
    flex: 1,
    width: '100%',
    backgroundColor: '#000000',
    overflow: 'hidden',
  },
  centerPlayWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  centerPlayCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(0,0,0,0.56)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackBox: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#111318',
  },
  bottomControlsOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 16,
    backgroundColor: 'rgba(0,0,0,0.48)',
    gap: 12,
    zIndex: 10,
  },
  timelineWrap: {
    width: '100%',
    gap: 6,
  },
  timelineTrack: {
    width: '100%',
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
    overflow: 'hidden',
  },
  timelineFill: {
    height: '100%',
    borderRadius: 2,
  },
  timelineLabels: {
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  timelineTxt: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  controlBar: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  transportRow: {
    flexDirection: 'row',
    direction: 'ltr',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  skipBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainPlayBtn: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
  },
  pillAction: {
    minWidth: 64,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillActionTxt: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  secondaryRow: {
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  chipBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.24)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  chipTxt: {
    color: 'rgba(255,255,255,0.86)',
    fontSize: 12,
    fontWeight: '600',
  },
  miniDock: {
    position: 'absolute',
    height: 66,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 7,
    alignItems: 'center',
    gap: 10,
    zIndex: 42,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 10,
    overflow: 'hidden',
  },
  videoThumbMini: {
    width: 78,
    height: 48,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  miniControls: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  miniTitle: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  miniSub: {
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  miniBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
