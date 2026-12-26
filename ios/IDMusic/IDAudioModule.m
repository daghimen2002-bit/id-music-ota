#import "IDAudioModule.h"
#import <AVFoundation/AVFoundation.h>
#import <MediaPlayer/MediaPlayer.h>
#import <AVKit/AVKit.h>
#import <CoreHaptics/CoreHaptics.h>
#import <CoreMedia/CoreMedia.h>
#import <CommonCrypto/CommonDigest.h>
#import <QuartzCore/QuartzCore.h>
#import <UIKit/UIKit.h>
#import <dlfcn.h>
#import <objc/message.h>
#include <string.h>

@interface IDAudioModule ()
@property (nonatomic, strong) AVPlayer *player;
@property (nonatomic, strong) id timeObserver;
@property (nonatomic, strong) id endObserver;
@property (nonatomic, strong) id failedObserver;
@property (nonatomic, strong) id stalledObserver;
@property (nonatomic, assign) NSInteger seekSeq;
@property (atomic, copy) NSString *lastDebugReason;
@property (atomic, strong) NSDictionary *currentMeta;
@property (nonatomic, strong) UIImage *cachedArtwork;
@property (nonatomic, copy) NSString *cachedArtworkURL;
@property (atomic, copy) NSString *cachedISRC;
@property (atomic, copy) NSString *isrcTrackKey;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSString *> *isrcCache;
@property (atomic, assign) BOOL systemHapticsActive;
@property (atomic, assign) BOOL systemHapticsAvailableForTrack;
@property (atomic, assign) BOOL systemHapticsHandlesTrack;
@property (atomic, assign) BOOL isPlaying;
@property (atomic, assign) BOOL isBuffering;
@property (atomic, assign) float playbackRate;
@property (atomic, assign) BOOL hasListeners;

// Apple Music-style Dual-Band CoreHaptics Engine (strictly confined to hapticsQueue!)
@property (nonatomic, strong) dispatch_queue_t hapticsQueue;
@property (nonatomic, strong) CHHapticEngine *hapticEngine;
@property (nonatomic, strong) id<CHHapticPatternPlayer> continuousPlayer;
@property (nonatomic, strong) id<CHHapticPatternPlayer> activeTransientPlayer;
@property (nonatomic, assign) BOOL hapticsEngineRunning;
@property (atomic, assign) BOOL hapticsEnabled;
@property (atomic, assign) float hapticsIntensity;
@property (atomic, copy) NSString *hapticsState; // "idle" | "analyzing" | "synced"
@property (atomic, copy) NSString *analyzedTrackKey;
@property (nonatomic, strong) NSURLSessionDataTask *hapticsDownloadTask;

// 25 Hz (40ms per frame) real audio waveform envelope arrays
@property (atomic, strong) NSArray<NSNumber *> *bassEnv;     // 0..1 normalized low-frequency (<180Hz) energy
@property (atomic, strong) NSArray<NSNumber *> *melodyEnv;   // 0..1 normalized mid/high melody/vocal energy
@property (atomic, strong) NSArray<NSNumber *> *kickFlags;   // 1 = strong kick/drum onset, 0 = none
@property (atomic, strong) NSArray<NSNumber *> *snareFlags;  // 1 = crisp snare/clap/vocal accent, 0 = none
@property (atomic, assign) NSInteger lastFrameIdx;
@property (atomic, assign) double lastKickTime;
@property (atomic, assign) double lastSnareTime;
@property (atomic, assign) double cachedOutputLatency;
@property (atomic, assign) BOOL isInBackground;
@property (atomic, assign) BOOL invalidated;
@property (nonatomic, assign) BOOL wasPlayingBeforeInterruption;
@property (nonatomic, assign) NSTimeInterval interruptionBeganAt;
@property (nonatomic, assign) NSInteger lastObservedTCS;
@property (nonatomic, strong) NSMutableArray<NSDictionary *> *remoteCommandTargets;
@property (nonatomic, assign) NSTimeInterval lastHapticStartAttempt;
@property (nonatomic, assign) NSTimeInterval lastJSEmit;
@end

static const double kHapticsFrameRate = 25.0; // 40ms resolution -> tight Apple Music sync!
static const double kHapticsFrameSec  = 1.0 / kHapticsFrameRate;

@implementation IDAudioModule

RCT_EXPORT_MODULE(IDAudioModule);

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

- (NSArray<NSString *> *)supportedEvents {
  return @[@"onPlaybackState", @"onTrackEnded", @"onRemoteCommand"];
}

- (void)startObserving { _hasListeners = YES; }
- (void)stopObserving { _hasListeners = NO; }

- (instancetype)init {
  self = [super init];
  if (self) {
    dispatch_queue_attr_t attr = dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0);
    _hapticsQueue = dispatch_queue_create("com.idaghamin.music.haptics", attr);
    _isrcCache = [NSMutableDictionary dictionary];
    _player = [[AVPlayer alloc] init];
    _player.automaticallyWaitsToMinimizeStalling = YES;
    _playbackRate = 1.0f;
    _hapticsEnabled = YES;
    _hapticsIntensity = 1.0f; // Full crisp Taptic Engine punch by default!
    _hapticsState = @"idle";
    _lastFrameIdx = -1;
    _lastKickTime = -1.0;
    _lastSnareTime = -1.0;
    _lastJSEmit = 0;
    _remoteCommandTargets = [NSMutableArray array];
    [self setupAudioSession];
    [self setupRemoteCommands];
    [self observeSystemEvents];
    [self setupHaptics];
    [self setupSystemMusicHapticsObserver];
    [self setupTimeObserver];
  }
  return self;
}

- (void)invalidate {
  self.invalidated = YES;
  self.isPlaying = NO;
  self.hasListeners = NO;

  void (^cleanupMain)(void) = ^{
    [self->_hapticsDownloadTask cancel];
    self->_hapticsDownloadTask = nil;

    NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
    [nc removeObserver:self];
    if (self->_endObserver) { [nc removeObserver:self->_endObserver]; self->_endObserver = nil; }
    if (self->_failedObserver) { [nc removeObserver:self->_failedObserver]; self->_failedObserver = nil; }
    if (self->_stalledObserver) { [nc removeObserver:self->_stalledObserver]; self->_stalledObserver = nil; }

    for (NSDictionary *entry in self->_remoteCommandTargets) {
      MPRemoteCommand *cmd = entry[@"cmd"];
      id token = entry[@"token"];
      if (cmd && token) {
        [cmd removeTarget:token];
      }
    }
    [self->_remoteCommandTargets removeAllObjects];

    if (self->_timeObserver && self->_player) {
      [self->_player removeTimeObserver:self->_timeObserver];
      self->_timeObserver = nil;
    }
    if (self->_player) {
      [self->_player pause];
      [self->_player replaceCurrentItemWithPlayerItem:nil];
    }
  };

  if ([NSThread isMainThread]) {
    cleanupMain();
  } else {
    dispatch_async(dispatch_get_main_queue(), cleanupMain);
  }

  dispatch_async(self.hapticsQueue, ^{
    [self stopHapticsEngine];
  });
  [super invalidate];
}

- (void)setupAudioSession {
  AVAudioSession *session = [AVAudioSession sharedInstance];
  NSError *err = nil;
  [session setCategory:AVAudioSessionCategoryPlayback
                  mode:AVAudioSessionModeDefault
               options:0
                 error:&err];
  if (err) {
    [session setCategory:AVAudioSessionCategoryPlayback error:nil];
  }
  [session setActive:YES error:nil];
  [self refreshOutputLatency];
}

- (void)refreshOutputLatency {
  AVAudioSession *session = [AVAudioSession sharedInstance];
  double lat = session.outputLatency;
  if (!isfinite(lat) || lat < 0.0) lat = 0.0;
  // AirPods/A2DP typically add 0.12-0.25s; clamp safely to [0, 0.45]s.
  self.cachedOutputLatency = fmin(0.45, lat);
}

- (void)setupHaptics {
  if (![CHHapticEngine capabilitiesForHardware].supportsHaptics) return;
  NSError *err = nil;
  _hapticEngine = [[CHHapticEngine alloc] initWithAudioSession:[AVAudioSession sharedInstance] error:&err];
  if (!_hapticEngine) return;

  _hapticEngine.playsHapticsOnly = YES; // Never duck or interfere with music audio!
  _hapticEngine.autoShutdownEnabled = NO;
  __weak typeof(self) weakSelf = self;
  _hapticEngine.stoppedHandler = ^(CHHapticEngineStoppedReason reason) {
    __strong typeof(weakSelf) s = weakSelf;
    if (!s) return;
    dispatch_async(s.hapticsQueue, ^{
      s.hapticsEngineRunning = NO;
      s.continuousPlayer = nil;
      s.activeTransientPlayer = nil;
    });
  };
  _hapticEngine.resetHandler = ^{
    __strong typeof(weakSelf) s = weakSelf;
    if (!s) return;
    dispatch_async(s.hapticsQueue, ^{
      s.hapticsEngineRunning = NO;
      s.continuousPlayer = nil;
      s.activeTransientPlayer = nil;
      if (s.isPlaying && s.hapticsEnabled && s.bassEnv.count > 0) {
        [s ensureHapticsRunning];
      }
    });
  };
}

- (void)ensureHapticsRunning {
  if (!_hapticEngine || !_hapticsEnabled || _systemHapticsHandlesTrack || _invalidated) return;
  if (!_hapticsEngineRunning) {
    if (self.isInBackground) return;
    NSTimeInterval now = CACurrentMediaTime();
    if (_lastHapticStartAttempt > 0 && (now - _lastHapticStartAttempt < 1.2)) {
      return;
    }
    _lastHapticStartAttempt = now;
    NSError *err = nil;
    if ([_hapticEngine startAndReturnError:&err]) {
      _hapticsEngineRunning = YES;
      _lastHapticStartAttempt = 0;
    } else {
      return;
    }
  }
  if (!_continuousPlayer) {
    // CRITICAL: CHHapticDynamicParameterIDHapticIntensityControl is a MULTIPLIER on base intensity!
    // Base intensity MUST be 1.0f (not 0.0f) so dynamic values 0..1 actually drive the Taptic Engine!
    // CHHapticDynamicParameterIDHapticSharpnessControl is ADDITIVE (-1..+1) on base sharpness 0.50f.
    CHHapticEvent *base = [[CHHapticEvent alloc]
      initWithEventType:CHHapticEventTypeHapticContinuous
             parameters:@[
      [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:1.0f],
      [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:0.50f]
             ]
           relativeTime:0
               duration:3600.0];
    CHHapticPattern *pat = [[CHHapticPattern alloc] initWithEvents:@[base] parameters:@[] error:nil];
    if (pat) {
      id<CHHapticPatternPlayer> pl = [_hapticEngine createPlayerWithPattern:pat error:nil];
      if (pl) {
        [pl startAtTime:CHHapticTimeImmediate error:nil];
        // Immediately mute until the first real waveform frame updates it
        [pl sendParameters:@[
          [[CHHapticDynamicParameter alloc] initWithParameterID:CHHapticDynamicParameterIDHapticIntensityControl value:0.0f relativeTime:0],
          [[CHHapticDynamicParameter alloc] initWithParameterID:CHHapticDynamicParameterIDHapticSharpnessControl value:-0.25f relativeTime:0]
        ] atTime:CHHapticTimeImmediate error:nil];
        _continuousPlayer = pl;
      }
    }
  }
}

- (void)silenceHaptics {
  if (_continuousPlayer) {
    NSArray *params = @[
      [[CHHapticDynamicParameter alloc] initWithParameterID:CHHapticDynamicParameterIDHapticIntensityControl value:0.0f relativeTime:0],
      [[CHHapticDynamicParameter alloc] initWithParameterID:CHHapticDynamicParameterIDHapticSharpnessControl value:-0.25f relativeTime:0]
    ];
    [_continuousPlayer sendParameters:params atTime:CHHapticTimeImmediate error:nil];
  }
}

- (void)stopHapticsEngine {
  [self silenceHaptics];
  if (_continuousPlayer) {
    [_continuousPlayer stopAtTime:CHHapticTimeImmediate error:nil];
    _continuousPlayer = nil;
  }
  if (_activeTransientPlayer) {
    [_activeTransientPlayer stopAtTime:CHHapticTimeImmediate error:nil];
    _activeTransientPlayer = nil;
  }
  if (_hapticEngine && _hapticsEngineRunning) {
    [_hapticEngine stopWithCompletionHandler:nil];
    _hapticsEngineRunning = NO;
  }
}

- (void)observeSystemEvents {
  NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
  [nc addObserver:self selector:@selector(handleInterruption:) name:AVAudioSessionInterruptionNotification object:nil];
  [nc addObserver:self selector:@selector(handleRouteChange:) name:AVAudioSessionRouteChangeNotification object:nil];
  [nc addObserver:self selector:@selector(handleAppBackground:) name:UIApplicationDidEnterBackgroundNotification object:nil];
  [nc addObserver:self selector:@selector(handleAppForeground:) name:UIApplicationWillEnterForegroundNotification object:nil];
}

- (void)handleAppBackground:(NSNotification *)note {
  self.isInBackground = YES;
  dispatch_async(self.hapticsQueue, ^{
    [self stopHapticsEngine];
  });
}

- (void)handleAppForeground:(NSNotification *)note {
  self.isInBackground = NO;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.invalidated) return;
    [self refreshSystemMusicHapticsState];
    [self reconcileActiveHapticsEngine];
  });
  dispatch_async(self.hapticsQueue, ^{
    if (self.invalidated) return;
    self.lastHapticStartAttempt = 0;
    if (self.isPlaying && self.hapticsEnabled && !self.systemHapticsHandlesTrack && self.bassEnv.count > 0) {
      [self ensureHapticsRunning];
    }
  });
}

- (void)handleInterruption:(NSNotification *)note {
  NSNumber *typeNum = note.userInfo[AVAudioSessionInterruptionTypeKey];
  if (!typeNum) return;
  AVAudioSessionInterruptionType type = (AVAudioSessionInterruptionType)typeNum.unsignedIntegerValue;
  NSNumber *reasonNum = nil;
  if (@available(iOS 14.5, *)) {
    reasonNum = note.userInfo[AVAudioSessionInterruptionReasonKey];
  }
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.invalidated) return;
    if (type == AVAudioSessionInterruptionTypeBegan) {
      BOOL wasPlaying = self.isPlaying;
      self.wasPlayingBeforeInterruption = wasPlaying;
      self.interruptionBeganAt = CACurrentMediaTime();
      if (!wasPlaying) return;
      double cur = CMTimeGetSeconds(self.player.currentTime);
      BOOL bg = ([UIApplication sharedApplication].applicationState != UIApplicationStateActive);
      long rCode = reasonNum ? reasonNum.longValue : -1;
      self.lastDebugReason = [NSString stringWithFormat:@"interruptionBegan(r=%ld,bg=%d)@%.0fs", rCode, bg ? 1 : 0, isfinite(cur) ? cur : 0];
      [self pauseInternal];
    } else if (type == AVAudioSessionInterruptionTypeEnded) {
      NSNumber *optsNum = note.userInfo[AVAudioSessionInterruptionOptionKey];
      BOOL flagResume = (optsNum && (optsNum.unsignedIntegerValue & AVAudioSessionInterruptionOptionShouldResume));
      BOOL fgQuick = ([UIApplication sharedApplication].applicationState == UIApplicationStateActive)
        && (self.interruptionBeganAt > 0 && (CACurrentMediaTime() - self.interruptionBeganAt) < 30.0);
      if (self.wasPlayingBeforeInterruption && (flagResume || fgQuick)) {
        self.wasPlayingBeforeInterruption = NO;
        [self resumeInternal];
      } else {
        self.wasPlayingBeforeInterruption = NO;
      }
    }
  });
}

- (void)handleRouteChange:(NSNotification *)note {
  NSNumber *reasonNum = note.userInfo[AVAudioSessionRouteChangeReasonKey];
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.invalidated) return;
    [self refreshOutputLatency];
    if (reasonNum && reasonNum.unsignedIntegerValue == AVAudioSessionRouteChangeReasonOldDeviceUnavailable) {
      self.wasPlayingBeforeInterruption = NO;
      self.lastDebugReason = @"routeOldDevice";
      [self pauseInternal];
    }
  });
}

- (void)addRemoteTarget:(MPRemoteCommand *)cmd handler:(MPRemoteCommandHandlerStatus (^)(MPRemoteCommandEvent *))handler {
  cmd.enabled = YES;
  id token = [cmd addTargetWithHandler:handler];
  if (token) {
    [_remoteCommandTargets addObject:@{ @"cmd": cmd, @"token": token }];
  }
}

- (NSString *)currentRoutePortName {
  AVAudioSessionPortDescription *outPort = [AVAudioSession sharedInstance].currentRoute.outputs.firstObject;
  return outPort.portType ?: @"none";
}

- (void)setupRemoteCommands {
  MPRemoteCommandCenter *cc = [MPRemoteCommandCenter sharedCommandCenter];
  __weak typeof(self) weakSelf = self;

  [self addRemoteTarget:cc.playCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    if (!weakSelf || weakSelf.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    [weakSelf resumeInternal];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  [self addRemoteTarget:cc.pauseCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    __strong typeof(weakSelf) s = weakSelf;
    if (!s || s.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    s.wasPlayingBeforeInterruption = NO;
    double cur = CMTimeGetSeconds(s.player.currentTime);
    BOOL bg = ([UIApplication sharedApplication].applicationState != UIApplicationStateActive);
    s.lastDebugReason = [NSString stringWithFormat:@"remotePause(bg=%d,%@)@%.0fs", bg ? 1 : 0, [s currentRoutePortName], isfinite(cur) ? cur : 0];
    [s pauseInternal];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  [self addRemoteTarget:cc.togglePlayPauseCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    __strong typeof(weakSelf) s = weakSelf;
    if (!s || s.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    if (s.isPlaying) {
      s.wasPlayingBeforeInterruption = NO;
      double cur = CMTimeGetSeconds(s.player.currentTime);
      BOOL bg = ([UIApplication sharedApplication].applicationState != UIApplicationStateActive);
      s.lastDebugReason = [NSString stringWithFormat:@"remoteTogglePause(bg=%d,%@)@%.0fs", bg ? 1 : 0, [s currentRoutePortName], isfinite(cur) ? cur : 0];
      [s pauseInternal];
    } else {
      [s resumeInternal];
    }
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  [self addRemoteTarget:cc.nextTrackCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    if (!weakSelf || weakSelf.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    if (weakSelf.hasListeners) [weakSelf sendEventWithName:@"onRemoteCommand" body:@{ @"command": @"next" }];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  [self addRemoteTarget:cc.previousTrackCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    if (!weakSelf || weakSelf.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    if (weakSelf.hasListeners) [weakSelf sendEventWithName:@"onRemoteCommand" body:@{ @"command": @"prev" }];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  [self addRemoteTarget:cc.changePlaybackPositionCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    if (!weakSelf || weakSelf.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    MPChangePlaybackPositionCommandEvent *pe = (MPChangePlaybackPositionCommandEvent *)e;
    [weakSelf seekInternal:pe.positionTime];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
}

static NSString *tcsToString(AVPlayerTimeControlStatus tcs) {
  if (tcs == AVPlayerTimeControlStatusPlaying) return @"playing";
  if (tcs == AVPlayerTimeControlStatusWaitingToPlayAtSpecifiedRate) return @"waiting";
  return @"paused";
}

// High-precision 25 Hz (40ms) AVPlayer observer runs on main queue (Apple thread-safety contract),
// while ALL CoreHaptics XPC calls dispatch asynchronously onto dedicated serial hapticsQueue!
- (void)setupTimeObserver {
  __weak typeof(self) weakSelf = self;
  CMTime interval = CMTimeMakeWithSeconds(kHapticsFrameSec, 600);
  _timeObserver = [_player addPeriodicTimeObserverForInterval:interval queue:dispatch_get_main_queue() usingBlock:^(CMTime time) {
    __strong typeof(weakSelf) s = weakSelf;
    if (!s || s.invalidated || !s.currentMeta) return;
    AVPlayerItem *curItem = s.player.currentItem;
    if (curItem && curItem.status == AVPlayerItemStatusFailed && s.isPlaying) {
      NSError *err = curItem.error;
      s.lastDebugReason = [NSString stringWithFormat:@"itemFailed(%ld):%@", (long)err.code, err.localizedDescription ?: @"decode"];
      s.isPlaying = NO;
      dispatch_async(s.hapticsQueue, ^{ [s silenceHaptics]; });
      [s updateNowPlaying];
      [s emitPlaybackStateNow];
      return;
    }

    double cur = CMTimeGetSeconds(time);
    double dur = CMTimeGetSeconds(curItem.duration);
    if (!isfinite(cur) || cur < 0) cur = 0;
    if (!isfinite(dur) || dur < 0) dur = [s.currentMeta[@"duration"] doubleValue];
    AVPlayerTimeControlStatus tcs = s.player.timeControlStatus;
    if ((NSInteger)tcs != s.lastObservedTCS) {
      s.lastObservedTCS = (NSInteger)tcs;
      if (tcs == AVPlayerTimeControlStatusPlaying) {
        if ([s.lastDebugReason hasPrefix:@"tcsPaused"] || [s.lastDebugReason hasPrefix:@"itemStalled"] || [s.lastDebugReason hasPrefix:@"seekCancelled"]) {
          s.lastDebugReason = @"";
        }
        [s updateNowPlaying];
      }
    }
    BOOL buff = (tcs == AVPlayerTimeControlStatusWaitingToPlayAtSpecifiedRate);
    BOOL intentPlaying = s.isPlaying;
    s.isBuffering = buff;

    if (intentPlaying && !buff && s.hapticsEnabled && !s.systemHapticsHandlesTrack && s.bassEnv.count > 0) {
      dispatch_async(s.hapticsQueue, ^{
        [s tickDualBandHapticsAtTime:cur];
      });
    } else if (!intentPlaying || buff || !s.hapticsEnabled) {
      dispatch_async(s.hapticsQueue, ^{
        [s silenceHaptics];
      });
    }

    NSTimeInterval now = CACurrentMediaTime();
    NSTimeInterval minEmit = (tcs == AVPlayerTimeControlStatusPlaying || intentPlaying) ? 0.065 : 0.25;
    if (s.hasListeners && (now - s.lastJSEmit >= minEmit)) {
      s.lastJSEmit = now;
      NSString *reason = s.lastDebugReason ?: @"";
      if (tcs == AVPlayerTimeControlStatusPaused && intentPlaying && reason.length == 0) {
        reason = [NSString stringWithFormat:@"tcsPaused@%.1fs r=%.2f", cur, s.player.rate];
      }
      [s sendEventWithName:@"onPlaybackState" body:@{
        @"isPlaying": @(intentPlaying),
        @"tcs": tcsToString(tcs),
        @"isBuffering": @(buff),
        @"currentTime": @(cur),
        @"duration": @(dur),
        @"hapticsState": s.hapticsState ?: @"idle",
        @"outputLatency": @(s.cachedOutputLatency),
        @"debugReason": reason
      }];
    }
  }];
}

- (void)emitPlaybackStateNow {
  if (_invalidated || !_hasListeners || !_currentMeta) return;
  double cur = CMTimeGetSeconds(_player.currentTime);
  double dur = CMTimeGetSeconds(_player.currentItem.duration);
  if (!isfinite(cur) || cur < 0) cur = 0;
  if (!isfinite(dur) || dur < 0) dur = [_currentMeta[@"duration"] doubleValue];
  AVPlayerTimeControlStatus tcs = _player.timeControlStatus;
  BOOL buff = (tcs == AVPlayerTimeControlStatusWaitingToPlayAtSpecifiedRate);
  BOOL intentPlaying = _isPlaying;
  [self sendEventWithName:@"onPlaybackState" body:@{
    @"isPlaying": @(intentPlaying),
    @"tcs": tcsToString(tcs),
    @"isBuffering": @(buff),
    @"currentTime": @(cur),
    @"duration": @(dur),
    @"hapticsState": _hapticsState ?: @"idle",
    @"outputLatency": @(self.cachedOutputLatency),
    @"debugReason": _lastDebugReason ?: @""
  }];
}

// MARK: - Dual-Band Real-Time Music Haptics Rendering
- (void)tickDualBandHapticsAtTime:(double)cur {
  if (!_hapticEngine || !_hapticsEnabled || _systemHapticsHandlesTrack || _bassEnv.count == 0) return;

  // Delay haptic frame lookup by active Bluetooth/AirPods outputLatency so taps arrive with the audio!
  double syncCur = fmax(0.0, cur - self.cachedOutputLatency);
  NSInteger idx = (NSInteger)(syncCur * kHapticsFrameRate);
  if (idx < 0 || idx >= (NSInteger)_bassEnv.count) {
    [self silenceHaptics];
    return;
  }
  if (idx == _lastFrameIdx) return;
  _lastFrameIdx = idx;

  [self ensureHapticsRunning];
  if (!_continuousPlayer) return;

  float bass = _bassEnv[idx].floatValue;
  float melody = (idx < (NSInteger)_melodyEnv.count) ? _melodyEnv[idx].floatValue : 0.0f;
  BOOL isKick = (idx < (NSInteger)_kickFlags.count) && (_kickFlags[idx].boolValue);
  BOOL isSnare = (idx < (NSInteger)_snareFlags.count) && (_snareFlags[idx].boolValue);

  float scale = _hapticsIntensity; // 0.60..1.0

  // Continuous wave tracks the REAL song melody + bass bed smoothly (goes completely quiet during silences!)
  float combined = fminf(1.0f, (bass * 0.60f + melody * 0.56f));
  float contIntensity = 0.0f;
  if (combined > 0.06f) {
    // Non-linear perceptual boost so quiet intros feel delicate and choruses feel rich & strong!
    contIntensity = fminf(1.0f, powf(combined, 0.70f) * scale);
  }
  // Sharpness follows melody-vs-bass balance: bass feels warm/deep (0.14), vocals/snare feel crisp (0.90).
  // Remember: CHHapticDynamicParameterIDHapticSharpnessControl is ADDITIVE onto base 0.50f!
  float denom = fmaxf(0.05f, bass + melody);
  float targetSharpness = fminf(0.95f, fmaxf(0.12f, 0.14f + (melody / denom) * 0.78f));
  float sharpDelta = fminf(0.50f, fmaxf(-0.45f, targetSharpness - 0.50f));

  NSArray *params = @[
    [[CHHapticDynamicParameter alloc] initWithParameterID:CHHapticDynamicParameterIDHapticIntensityControl value:contIntensity relativeTime:0],
    [[CHHapticDynamicParameter alloc] initWithParameterID:CHHapticDynamicParameterIDHapticSharpnessControl value:sharpDelta relativeTime:0]
  ];
  NSError *sendErr = nil;
  if (![_continuousPlayer sendParameters:params atTime:CHHapticTimeImmediate error:&sendErr] && sendErr) {
    _continuousPlayer = nil;
    _hapticsEngineRunning = NO;
    return;
  }

  // Punchy Taptic Engine kick transient + warm sub-bass tail directly on real drum/bass onsets!
  if (isKick && (cur - _lastKickTime >= 0.14)) {
    _lastKickTime = cur;
    float punch = fminf(1.0f, fmaxf(0.62f, 0.70f + bass * 0.30f) * scale);
    float kickSharp = fminf(0.55f, 0.22f + melody * 0.28f);
    CHHapticEvent *kick = [[CHHapticEvent alloc]
      initWithEventType:CHHapticEventTypeHapticTransient
             parameters:@[
      [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:punch],
      [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:kickSharp]
             ]
           relativeTime:0];
    CHHapticEvent *sub = [[CHHapticEvent alloc]
      initWithEventType:CHHapticEventTypeHapticContinuous
             parameters:@[
      [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:punch * 0.74f],
      [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:0.16f]
             ]
           relativeTime:0.012
               duration:0.068];
    CHHapticPattern *pat = [[CHHapticPattern alloc] initWithEvents:@[kick, sub] parameters:@[] error:nil];
    if (pat) {
      id<CHHapticPatternPlayer> pl = [_hapticEngine createPlayerWithPattern:pat error:nil];
      if (pl) {
        _activeTransientPlayer = pl; // Retain so ARC never cuts off kick/sub-bass mid-play!
        NSError *kickErr = nil;
        if (![pl startAtTime:CHHapticTimeImmediate error:&kickErr] && kickErr) {
          _activeTransientPlayer = nil;
          _continuousPlayer = nil;
          _hapticsEngineRunning = NO;
        }
      }
    }
  } else if (isSnare && (cur - _lastSnareTime >= 0.16) && (cur - _lastKickTime >= 0.08)) {
    // Crisp high-sharpness snap on snares, claps, and sharp vocal accents (just like Apple Music!)
    _lastSnareTime = cur;
    float snap = fminf(1.0f, fmaxf(0.42f, 0.50f + melody * 0.48f) * scale);
    CHHapticEvent *snare = [[CHHapticEvent alloc]
      initWithEventType:CHHapticEventTypeHapticTransient
             parameters:@[
      [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:snap],
      [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:0.86f]
             ]
           relativeTime:0];
    CHHapticPattern *pat = [[CHHapticPattern alloc] initWithEvents:@[snare] parameters:@[] error:nil];
    if (pat) {
      id<CHHapticPatternPlayer> pl = [_hapticEngine createPlayerWithPattern:pat error:nil];
      if (pl) {
        _activeTransientPlayer = pl;
        NSError *snareErr = nil;
        if (![pl startAtTime:CHHapticTimeImmediate error:&snareErr] && snareErr) {
          _activeTransientPlayer = nil;
          _continuousPlayer = nil;
          _hapticsEngineRunning = NO;
        }
      }
    }
  }
}

// MARK: - Real Audio Caching (enables true waveform-synced haptics for remote streams too!)
+ (NSURL *)hapticsCacheDir {
  NSURL *caches = [[[NSFileManager defaultManager] URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *dir = [caches URLByAppendingPathComponent:@"idmusic_haptics" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:nil error:nil];
  return dir;
}

+ (NSString *)sha1Hex:(NSString *)str {
  NSData *d = [str dataUsingEncoding:NSUTF8StringEncoding];
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(d.bytes, (CC_LONG)d.length, digest);
  NSMutableString *hex = [NSMutableString stringWithCapacity:24];
  for (int i = 0; i < 12; i++) [hex appendFormat:@"%02x", digest[i]];
  return hex;
}

+ (NSString *)extForURL:(NSURL *)url mime:(NSString *)mime {
  NSString *m = (mime ?: @"").lowercaseString;
  if ([m containsString:@"mp4"] || [m containsString:@"m4a"] || [m containsString:@"aac"]) return @"m4a";
  if ([m containsString:@"flac"]) return @"flac";
  if ([m containsString:@"wav"]) return @"wav";
  if ([m containsString:@"mpeg"] || [m containsString:@"mp3"]) return @"mp3";
  NSString *ext = url.pathExtension.lowercaseString;
  if ([@[@"mp3", @"m4a", @"aac", @"wav", @"flac"] containsObject:ext]) return ext;
  return @"mp3";
}

+ (void)trimHapticsCache {
  NSFileManager *fm = [NSFileManager defaultManager];
  NSURL *dir = [self hapticsCacheDir];
  NSArray<NSURL *> *files = [fm contentsOfDirectoryAtURL:dir includingPropertiesForKeys:@[NSURLFileSizeKey, NSURLContentModificationDateKey] options:0 error:nil];
  if (files.count <= 8) return;
  NSArray<NSURL *> *sorted = [files sortedArrayUsingComparator:^NSComparisonResult(NSURL *a, NSURL *b) {
    NSDate *da = nil, *db = nil;
    [a getResourceValue:&da forKey:NSURLContentModificationDateKey error:nil];
    [b getResourceValue:&db forKey:NSURLContentModificationDateKey error:nil];
    return [db compare:da ?: [NSDate distantPast]];
  }];
  for (NSUInteger i = 8; i < sorted.count; i++) {
    [fm removeItemAtURL:sorted[i] error:nil];
  }
}

- (void)prepareHapticsForURL:(NSURL *)url trackKey:(NSString *)key {
  [_hapticsDownloadTask cancel];
  _hapticsDownloadTask = nil;
  _bassEnv = @[];
  _melodyEnv = @[];
  _kickFlags = @[];
  _snareFlags = @[];
  _lastFrameIdx = -1;
  _lastKickTime = -1.0;
  _lastSnareTime = -1.0;
  _analyzedTrackKey = key;

  if (!_hapticEngine || !_hapticsEnabled) {
    _hapticsState = @"idle";
    [self emitPlaybackStateNow];
    return;
  }

  _hapticsState = @"analyzing";
  [self emitPlaybackStateNow];
  if (url.isFileURL) {
    [self analyzeDualBandAudioFile:url trackKey:key];
    return;
  }

  // Check if we already cached this stream under any supported audio extension
  NSString *baseHex = [IDAudioModule sha1Hex:key];
  NSURL *dir = [IDAudioModule hapticsCacheDir];
  for (NSString *candExt in @[@"mp3", @"m4a", @"flac", @"wav", @"aac"]) {
    NSURL *cand = [dir URLByAppendingPathComponent:[NSString stringWithFormat:@"%@.%@", baseHex, candExt]];
    if ([[NSFileManager defaultManager] fileExistsAtPath:cand.path]) {
      [self analyzeDualBandAudioFile:cand trackKey:key];
      return;
    }
  }

  // Silently fetch stream in background (max ~22 MB so it never eats cellular data or RAM)
  NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url cachePolicy:NSURLRequestUseProtocolCachePolicy timeoutInterval:25];
  [req setValue:@"iDMusic/2.1 iOS" forHTTPHeaderField:@"User-Agent"];
  __weak typeof(self) weakSelf = self;
  _hapticsDownloadTask = [[NSURLSession sharedSession] dataTaskWithRequest:req completionHandler:^(NSData *data, NSURLResponse *resp, NSError *err) {
    if (err || !data || data.length < 4096 || data.length > 22 * 1024 * 1024) {
      dispatch_async(dispatch_get_main_queue(), ^{
        if ([weakSelf.analyzedTrackKey isEqualToString:key]) {
          weakSelf.hapticsState = @"idle";
          [weakSelf emitPlaybackStateNow];
        }
      });
      return;
    }
    NSString *ext = [IDAudioModule extForURL:resp.URL ?: url mime:resp.MIMEType];
    NSURL *cached = [dir URLByAppendingPathComponent:[NSString stringWithFormat:@"%@.%@", baseHex, ext]];
    [data writeToURL:cached atomically:YES];
    [IDAudioModule trimHapticsCache];
    dispatch_async(dispatch_get_main_queue(), ^{
      if ([weakSelf.analyzedTrackKey isEqualToString:key]) {
        [weakSelf analyzeDualBandAudioFile:cached trackKey:key];
      }
    });
  }];
  [_hapticsDownloadTask resume];
}

// Dual-band IIR DSP extractor (Bass <180Hz + Melody >=180Hz + adaptive kick & snare onset detection)
- (void)analyzeDualBandAudioFile:(NSURL *)fileURL trackKey:(NSString *)key {
  __weak typeof(self) weakSelf = self;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    void (^resetIdle)(void) = ^{
      dispatch_async(dispatch_get_main_queue(), ^{
        __strong typeof(weakSelf) s = weakSelf;
        if (!s || s.invalidated) return;
        if ([s.analyzedTrackKey isEqualToString:key]) {
          s.hapticsState = s.systemHapticsHandlesTrack ? @"apple" : @"idle";
          [s emitPlaybackStateNow];
        }
      });
    };

    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:fileURL options:nil];
    AVAssetTrack *track = [[asset tracksWithMediaType:AVMediaTypeAudio] firstObject];
    if (!track) { resetIdle(); return; }
    AVAssetReader *reader = [[AVAssetReader alloc] initWithAsset:asset error:nil];
    if (!reader) { resetIdle(); return; }

    const double sr = 11025.0;
    NSDictionary *settings = @{
      AVFormatIDKey: @(kAudioFormatLinearPCM),
      AVLinearPCMBitDepthKey: @16,
      AVLinearPCMIsFloatKey: @NO,
      AVLinearPCMIsBigEndianKey: @NO,
      AVLinearPCMIsNonInterleaved: @NO,
      AVSampleRateKey: @(sr),
      AVNumberOfChannelsKey: @1
    };
    AVAssetReaderTrackOutput *out = [[AVAssetReaderTrackOutput alloc] initWithTrack:track outputSettings:settings];
    if (![reader canAddOutput:out]) { resetIdle(); return; }
    [reader addOutput:out];
    if (![reader startReading]) { resetIdle(); return; }

    const int hop = (int)(sr / kHapticsFrameRate); // 441 samples = 40ms
    const double alphaLP = 0.097; // 1-pole low-pass cutoff ~180Hz at 11025Hz sample rate
    double lpState = 0.0;
    double bassSumSq = 0.0;
    double melSumSq = 0.0;
    int countInHop = 0;

    NSMutableArray<NSNumber *> *rawBass = [NSMutableArray arrayWithCapacity:4500];
    NSMutableArray<NSNumber *> *rawMel = [NSMutableArray arrayWithCapacity:4500];
    const long maxSamples = (long)(sr * 480); // up to 8 minutes per song!
    long totalSamples = 0;

    while (reader.status == AVAssetReaderStatusReading && totalSamples < maxSamples) {
      if (!weakSelf || weakSelf.invalidated) {
        [reader cancelReading];
        return;
      }
      CMSampleBufferRef sb = [out copyNextSampleBuffer];
      if (!sb) break;
      CMBlockBufferRef bb = CMSampleBufferGetDataBuffer(sb);
      if (bb) {
        size_t len = CMBlockBufferGetDataLength(bb);
        NSMutableData *buf = [NSMutableData dataWithLength:len];
        CMBlockBufferCopyDataBytes(bb, 0, len, buf.mutableBytes);
        const int16_t *pcm = (const int16_t *)buf.bytes;
        size_t n = len / 2;
        for (size_t i = 0; i < n; i++) {
          double x = (double)pcm[i] / 32768.0;
          lpState += alphaLP * (x - lpState);
          double bass = lpState;
          double mel = x - lpState;
          bassSumSq += bass * bass;
          melSumSq += mel * mel;
          countInHop++;
          if (countInHop >= hop) {
            [rawBass addObject:@(sqrt(bassSumSq / hop))];
            [rawMel addObject:@(sqrt(melSumSq / hop))];
            bassSumSq = 0.0;
            melSumSq = 0.0;
            countInHop = 0;
          }
        }
        totalSamples += (long)n;
      }
      CFRelease(sb);
    }

    NSInteger frames = rawBass.count;
    if (frames < 12) {
      resetIdle();
      return;
    }

    // Adaptive percentile normalization so both soft ballads and loud pop tracks feel crisp & dynamic!
    NSArray<NSNumber *> *sortedBass = [rawBass sortedArrayUsingSelector:@selector(compare:)];
    NSArray<NSNumber *> *sortedMel = [rawMel sortedArrayUsingSelector:@selector(compare:)];
    double bassLo = sortedBass[(NSInteger)(frames * 0.12)].doubleValue;
    double bassHi = fmax(bassLo + 0.02, sortedBass[(NSInteger)(frames * 0.96)].doubleValue);
    double melLo = sortedMel[(NSInteger)(frames * 0.12)].doubleValue;
    double melHi = fmax(melLo + 0.02, sortedMel[(NSInteger)(frames * 0.96)].doubleValue);

    NSMutableArray<NSNumber *> *normBass = [NSMutableArray arrayWithCapacity:frames];
    NSMutableArray<NSNumber *> *normMel = [NSMutableArray arrayWithCapacity:frames];
    for (NSInteger i = 0; i < frames; i++) {
      double nb = fmin(1.0, fmax(0.0, (rawBass[i].doubleValue - bassLo) / (bassHi - bassLo)));
      double nm = fmin(1.0, fmax(0.0, (rawMel[i].doubleValue - melLo) / (melHi - melLo)));
      [normBass addObject:@(nb)];
      [normMel addObject:@(nm)];
    }

    // Dual onset detectors: Kick (low <180Hz) + Snare/Clap/Vocal Accent (mid/high >=180Hz)
    NSMutableArray<NSNumber *> *kicks = [NSMutableArray arrayWithCapacity:frames];
    NSMutableArray<NSNumber *> *snares = [NSMutableArray arrayWithCapacity:frames];
    NSInteger lastKickFrame = -10;
    NSInteger lastSnareFrame = -10;
    for (NSInteger i = 0; i < frames; i++) {
      BOOL kHit = NO;
      BOOL sHit = NO;
      if (i >= 3 && i < frames - 1) {
        double curB = normBass[i].doubleValue;
        double avgB = (normBass[i-1].doubleValue + normBass[i-2].doubleValue + normBass[i-3].doubleValue) / 3.0;
        if (curB >= 0.40 && (curB - avgB) >= 0.15 && curB >= normBass[i+1].doubleValue && (i - lastKickFrame) >= 4) {
          kHit = YES;
          lastKickFrame = i;
        }
        double curM = normMel[i].doubleValue;
        double avgM = (normMel[i-1].doubleValue + normMel[i-2].doubleValue + normMel[i-3].doubleValue) / 3.0;
        if (curM >= 0.46 && (curM - avgM) >= 0.18 && curM >= normMel[i+1].doubleValue && (i - lastSnareFrame) >= 4) {
          sHit = YES;
          lastSnareFrame = i;
        }
      }
      [kicks addObject:@(kHit)];
      [snares addObject:@(sHit)];
    }

    dispatch_async(dispatch_get_main_queue(), ^{
      if ([weakSelf.analyzedTrackKey isEqualToString:key]) {
        weakSelf.bassEnv = normBass;
        weakSelf.melodyEnv = normMel;
        weakSelf.kickFlags = kicks;
        weakSelf.snareFlags = snares;
        weakSelf.lastFrameIdx = -1;
        if (weakSelf.systemHapticsHandlesTrack) {
          weakSelf.hapticsState = @"apple";
        } else {
          weakSelf.hapticsState = @"synced";
          if (weakSelf.isPlaying && weakSelf.hapticsEnabled) {
            dispatch_async(weakSelf.hapticsQueue, ^{
              [weakSelf ensureHapticsRunning];
            });
          }
        }
        [weakSelf emitPlaybackStateNow];
      }
    });
  });
}

// MARK: - Now Playing Info & Artwork
- (void)updateNowPlaying {
  if (_invalidated) return;
  MPNowPlayingInfoCenter *center = [MPNowPlayingInfoCenter defaultCenter];
  if (!_currentMeta) {
    center.nowPlayingInfo = nil;
    center.playbackState = MPNowPlayingPlaybackStateStopped;
    return;
  }
  double cur = CMTimeGetSeconds(_player.currentTime);
  double dur = CMTimeGetSeconds(_player.currentItem.duration);
  if (!isfinite(cur) || cur < 0) cur = 0;
  if (!isfinite(dur) || dur <= 0) dur = [_currentMeta[@"duration"] doubleValue];
  NSMutableDictionary *info = [@{
    MPMediaItemPropertyTitle: _currentMeta[@"title"] ?: @"iD Music",
    MPMediaItemPropertyArtist: _currentMeta[@"artist"] ?: @"",
    MPMediaItemPropertyAlbumTitle: _currentMeta[@"album"] ?: @"",
    MPNowPlayingInfoPropertyElapsedPlaybackTime: @(cur),
    MPNowPlayingInfoPropertyPlaybackRate: _isPlaying ? @(_playbackRate) : @0,
    MPMediaItemPropertyPlaybackDuration: @(dur),
    MPNowPlayingInfoPropertyMediaType: @(MPNowPlayingInfoMediaTypeAudio),
    MPNowPlayingInfoPropertyIsLiveStream: @NO
  } mutableCopy];
  if (_cachedArtwork) {
    UIImage *img = _cachedArtwork;
    info[MPMediaItemPropertyArtwork] = [[MPMediaItemArtwork alloc] initWithBoundsSize:img.size requestHandler:^UIImage *(CGSize size) {
      return img;
    }];
  }
  if (@available(iOS 18.0, *)) {
    NSString *isrc = _cachedISRC;
    if (isrc.length > 0) {
      NSString *cleanISRC = [[[isrc stringByReplacingOccurrencesOfString:@"-" withString:@""]
        stringByReplacingOccurrencesOfString:@" " withString:@""] uppercaseString];
      if (cleanISRC.length >= 10) {
        info[MPNowPlayingInfoPropertyInternationalStandardRecordingCode] = cleanISRC;
      }
    }
  }
  center.nowPlayingInfo = info;
  center.playbackState = _isPlaying ? MPNowPlayingPlaybackStatePlaying : MPNowPlayingPlaybackStatePaused;
}

- (id)systemMusicHapticsManager {
  return nil; // Disabled: private MAMusicHapticsManager conflicts with AVAudioSession/Core Haptics
  if (@available(iOS 18.0, *)) {
    static dispatch_once_t onceToken;
    static Class mgrCls = Nil;
    dispatch_once(&onceToken, ^{
      dlopen("/System/Library/Frameworks/MediaAccessibility.framework/MediaAccessibility", RTLD_LAZY);
      mgrCls = NSClassFromString(@"MAMusicHapticsManager");
    });
    if (!mgrCls) return nil;
    SEL sharedSel = NSSelectorFromString(@"sharedManager");
    if (![mgrCls respondsToSelector:sharedSel]) {
      sharedSel = NSSelectorFromString(@"shared");
    }
    if (![mgrCls respondsToSelector:sharedSel]) return nil;
    return ((id (*)(id, SEL))objc_msgSend)(mgrCls, sharedSel);
  }
  return nil;
}

- (void)setupSystemMusicHapticsObserver {
  if (@available(iOS 18.0, *)) {
    id mgr = [self systemMusicHapticsManager];
    if (!mgr) return;
    [self refreshSystemMusicHapticsState];
    void *handle = dlopen("/System/Library/Frameworks/MediaAccessibility.framework/MediaAccessibility", RTLD_LAZY);
    if (handle) {
      NSString * __unsafe_unretained *notifPtr = (NSString * __unsafe_unretained *)dlsym(handle, "MAMusicHapticsManagerActiveStatusDidChangeNotification");
      if (notifPtr && *notifPtr) {
        [[NSNotificationCenter defaultCenter] addObserver:self
                                                 selector:@selector(handleSystemMusicHapticsChanged:)
                                                     name:*notifPtr
                                                   object:nil];
      }
    }
  }
}

- (void)refreshSystemMusicHapticsState {
  if (@available(iOS 18.0, *)) {
    id mgr = [self systemMusicHapticsManager];
    SEL activeSel = NSSelectorFromString(@"isActive");
    if (mgr && [mgr respondsToSelector:activeSel]) {
      BOOL active = ((BOOL (*)(id, SEL))objc_msgSend)(mgr, activeSel);
      self.systemHapticsActive = active;
      return;
    }
  }
  self.systemHapticsActive = NO;
}

- (void)handleSystemMusicHapticsChanged:(NSNotification *)note {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self refreshSystemMusicHapticsState];
    if (self.systemHapticsActive && self.cachedISRC.length >= 10 && self.isrcTrackKey.length > 0) {
      [self checkAppleHapticsAvailabilityForISRC:self.cachedISRC trackKey:self.isrcTrackKey];
    } else {
      [self reconcileActiveHapticsEngine];
    }
  });
}

- (void)reconcileActiveHapticsEngine {
  BOOL shouldUseApple = (self.systemHapticsActive && self.systemHapticsAvailableForTrack && self.hapticsEnabled);
  if (shouldUseApple != self.systemHapticsHandlesTrack) {
    self.systemHapticsHandlesTrack = shouldUseApple;
    if (shouldUseApple) {
      dispatch_async(self.hapticsQueue, ^{
        [self stopHapticsEngine];
      });
      self.hapticsState = @"apple";
      [self emitPlaybackStateNow];
    } else {
      self.hapticsState = (self.bassEnv.count > 0 && self.hapticsEnabled) ? @"synced" : @"idle";
      if (self.isPlaying && self.hapticsEnabled && self.bassEnv.count > 0) {
        dispatch_async(self.hapticsQueue, ^{
          self.lastHapticStartAttempt = 0;
          [self ensureHapticsRunning];
        });
      }
      [self emitPlaybackStateNow];
    }
  }
}

- (void)checkAppleHapticsAvailabilityForISRC:(NSString *)isrc trackKey:(NSString *)key {
  if (@available(iOS 18.0, *)) {
    if (isrc.length < 10) {
      self.systemHapticsAvailableForTrack = NO;
      [self reconcileActiveHapticsEngine];
      return;
    }
    id mgr = [self systemMusicHapticsManager];
    SEL checkSel = NSSelectorFromString(@"checkHapticTrackAvailabilityForMediaMatchingCode:completionHandler:");
    if (!mgr || ![mgr respondsToSelector:checkSel]) {
      self.systemHapticsAvailableForTrack = NO;
      [self reconcileActiveHapticsEngine];
      return;
    }
    __weak typeof(self) weakSelf = self;
    void (^handler)(BOOL) = ^(BOOL available) {
      dispatch_async(dispatch_get_main_queue(), ^{
        __strong typeof(weakSelf) s = weakSelf;
        if (!s || ![s.isrcTrackKey isEqualToString:key]) return;
        s.systemHapticsAvailableForTrack = available;
        [s refreshSystemMusicHapticsState];
        [s reconcileActiveHapticsEngine];
      });
    };
    ((void (*)(id, SEL, NSString *, void (^)(BOOL)))objc_msgSend)(mgr, checkSel, isrc, handler);
  }
}

- (NSString *)cleanTitleForLookup:(NSString *)raw {
  if (![raw isKindOfClass:[NSString class]] || raw.length == 0) return @"";
  NSString *s = [raw stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  NSRegularExpression *extRe = [NSRegularExpression regularExpressionWithPattern:@"\\.(mp3|m4a|aac|wav|flac|ogg|opus|mp4|mov|webm)$"
                                                                         options:NSRegularExpressionCaseInsensitive
                                                                           error:nil];
  if (extRe) {
    s = [extRe stringByReplacingMatchesInString:s options:0 range:NSMakeRange(0, s.length) withTemplate:@""];
  }
  s = [[s stringByReplacingOccurrencesOfString:@"_" withString:@" "]
         stringByReplacingOccurrencesOfString:@"…" withString:@" "];
  s = [s stringByReplacingOccurrencesOfString:@"..." withString:@" "];
  NSRegularExpression *pipeRe = [NSRegularExpression regularExpressionWithPattern:@"\\s*\\|.*$" options:0 error:nil];
  if (pipeRe) {
    s = [pipeRe stringByReplacingMatchesInString:s options:0 range:NSMakeRange(0, s.length) withTemplate:@""];
  }
  NSRegularExpression *noiseRe = [NSRegularExpression regularExpressionWithPattern:@"[\\(\\[][^\\)\\]]*(?:official|video|audio|lyric|hd|hq|4k|visualizer| حصري|حصري|رسمي|كليب|فيديو|اوديو|أوديو|كلمات|نسخة|جديد)[^\\)\\]]*[\\)\\]]?"
                                                                           options:NSRegularExpressionCaseInsensitive
                                                                             error:nil];
  if (noiseRe) {
    s = [noiseRe stringByReplacingMatchesInString:s options:0 range:NSMakeRange(0, s.length) withTemplate:@" "];
  }
  NSRegularExpression *yearRe = [NSRegularExpression regularExpressionWithPattern:@"\\b(?:19|20)\\d{2}\\b" options:0 error:nil];
  if (yearRe) {
    s = [yearRe stringByReplacingMatchesInString:s options:0 range:NSMakeRange(0, s.length) withTemplate:@" "];
  }
  NSRegularExpression *dashRe = [NSRegularExpression regularExpressionWithPattern:@"[-–—]+" options:0 error:nil];
  if (dashRe) {
    s = [dashRe stringByReplacingMatchesInString:s options:0 range:NSMakeRange(0, s.length) withTemplate:@" "];
  }
  NSRegularExpression *spRe = [NSRegularExpression regularExpressionWithPattern:@"\\s+" options:0 error:nil];
  if (spRe) {
    s = [spRe stringByReplacingMatchesInString:s options:0 range:NSMakeRange(0, s.length) withTemplate:@" "];
  }
  return [s stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
}

- (void)resolveISRCForMeta:(NSDictionary *)meta trackKey:(NSString *)key {
  if (self.invalidated) return;
  self.isrcTrackKey = key;
  self.systemHapticsAvailableForTrack = NO;
  [self reconcileActiveHapticsEngine];

  NSString *direct = [meta[@"isrc"] isKindOfClass:[NSString class]] ? meta[@"isrc"] : @"";
  if (direct.length >= 10) {
    self.cachedISRC = direct;
    [self updateNowPlaying];
    [self checkAppleHapticsAvailabilityForISRC:direct trackKey:key];
    return;
  }
  NSString *cached = nil;
  @synchronized(self.isrcCache) {
    cached = self.isrcCache[key];
  }
  if (cached) {
    self.cachedISRC = cached.length > 0 ? cached : nil;
    [self updateNowPlaying];
    if (cached.length >= 10) {
      [self checkAppleHapticsAvailabilityForISRC:cached trackKey:key];
    }
    return;
  }
  self.cachedISRC = nil;

  NSString *rawTitle = [meta[@"title"] isKindOfClass:[NSString class]] ? meta[@"title"] : @"";
  NSString *title = [self cleanTitleForLookup:rawTitle];
  NSString *artist = [meta[@"artist"] isKindOfClass:[NSString class]] ? meta[@"artist"] : @"";
  NSString *lowerA = [[artist lowercaseString] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  NSArray<NSString *> *containsPlaceholders = @[
    @"ملف محلي", @"رابط مباشر", @"غير معروف", @"تم التنزيل",
    @"local file", @"unknown artist", @"direct audio", @"internet archive"
  ];
  NSArray<NSString *> *exactPlaceholders = @[
    @"local", @"imported", @"downloaded", @"unknown", @"direct", @"archive", @"youtube"
  ];
  BOOL isPlaceholder = [exactPlaceholders containsObject:lowerA]
    || [lowerA hasPrefix:@"downloaded ("]
    || [lowerA hasPrefix:@"direct ("]
    || [lowerA hasPrefix:@"local ("];
  if (!isPlaceholder) {
    for (NSString *ph in containsPlaceholders) {
      if ([lowerA containsString:ph]) {
        isPlaceholder = YES;
        break;
      }
    }
  }
  if (isPlaceholder) {
    artist = @"";
  } else {
    artist = [self cleanTitleForLookup:artist];
  }

  // Avoid duplicating artist when title already includes artist name (e.g. "مشعل الشراري ابتسم حظي")
  BOOL artistInTitle = (artist.length >= 2 && [[title lowercaseString] containsString:[artist lowercaseString]]);
  NSString *query = artistInTitle
    ? title
    : [[NSString stringWithFormat:@"%@ %@", title, artist] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  if (query.length < 2) return;

  NSString *enc = [query stringByAddingPercentEncodingWithAllowedCharacters:[NSCharacterSet URLQueryAllowedCharacterSet]];
  NSURL *searchURL = [NSURL URLWithString:[NSString stringWithFormat:@"https://api.deezer.com/search?q=%@&limit=1", enc ?: @""]];
  if (!searchURL) return;

  __weak typeof(self) weakSelf = self;
  void (^fetchDeezerISRC)(NSNumber *) = ^(NSNumber *trackId) {
    NSURL *detailURL = [NSURL URLWithString:[NSString stringWithFormat:@"https://api.deezer.com/track/%@", trackId]];
    if (!detailURL) return;
    [[[NSURLSession sharedSession] dataTaskWithURL:detailURL completionHandler:^(NSData *d2, NSURLResponse *r2, NSError *e2) {
      __strong typeof(weakSelf) s2 = weakSelf;
      if (!s2 || s2.invalidated || e2 != nil || !d2 || ![s2.isrcTrackKey isEqualToString:key]) return;
      NSDictionary *tj = [NSJSONSerialization JSONObjectWithData:d2 options:0 error:nil];
      if (![tj isKindOfClass:[NSDictionary class]] || tj[@"error"] != nil) return;
      NSString *isrc = [tj[@"isrc"] isKindOfClass:[NSString class]] ? tj[@"isrc"] : @"";
      @synchronized(s2.isrcCache) { s2.isrcCache[key] = isrc; }
      if (isrc.length >= 10) {
        dispatch_async(dispatch_get_main_queue(), ^{
          if (!s2.invalidated && [s2.isrcTrackKey isEqualToString:key]) {
            s2.cachedISRC = isrc;
            [s2 updateNowPlaying];
            [s2 checkAppleHapticsAvailabilityForISRC:isrc trackKey:key];
          }
        });
      }
    }] resume];
  };

  void (^fallbackITunes)(NSString *) = ^(NSString *encodedTerm) {
    NSURL *itURL = [NSURL URLWithString:[NSString stringWithFormat:@"https://itunes.apple.com/search?term=%@&media=music&entity=song&limit=1", encodedTerm ?: @""]];
    if (!itURL) return;
    [[[NSURLSession sharedSession] dataTaskWithURL:itURL completionHandler:^(NSData *itData, NSURLResponse *itResp, NSError *itErr) {
      __strong typeof(weakSelf) s3 = weakSelf;
      if (!s3 || s3.invalidated || itErr != nil || !itData || ![s3.isrcTrackKey isEqualToString:key]) return;
      NSDictionary *itJson = [NSJSONSerialization JSONObjectWithData:itData options:0 error:nil];
      if (![itJson isKindOfClass:[NSDictionary class]]) return;
      NSArray *itRes = [itJson[@"results"] isKindOfClass:[NSArray class]] ? itJson[@"results"] : nil;
      NSDictionary *first = itRes.count > 0 ? itRes[0] : nil;
      NSString *tName = [first[@"trackName"] isKindOfClass:[NSString class]] ? first[@"trackName"] : @"";
      NSString *aName = [first[@"artistName"] isKindOfClass:[NSString class]] ? first[@"artistName"] : @"";
      NSString *q2 = [[NSString stringWithFormat:@"%@ %@", aName, tName] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
      if (q2.length < 2) {
        @synchronized(s3.isrcCache) { s3.isrcCache[key] = @""; }
        return;
      }
      NSString *enc2 = [q2 stringByAddingPercentEncodingWithAllowedCharacters:[NSCharacterSet URLQueryAllowedCharacterSet]];
      NSURL *dz2 = [NSURL URLWithString:[NSString stringWithFormat:@"https://api.deezer.com/search?q=%@&limit=1", enc2 ?: @""]];
      if (!dz2) return;
      [[[NSURLSession sharedSession] dataTaskWithURL:dz2 completionHandler:^(NSData *d3, NSURLResponse *r3, NSError *e3) {
        __strong typeof(weakSelf) s4 = weakSelf;
        if (!s4 || s4.invalidated || e3 != nil || !d3 || ![s4.isrcTrackKey isEqualToString:key]) return;
        NSDictionary *j3 = [NSJSONSerialization JSONObjectWithData:d3 options:0 error:nil];
        if (![j3 isKindOfClass:[NSDictionary class]] || j3[@"error"] != nil) return;
        NSArray *a3 = [j3[@"data"] isKindOfClass:[NSArray class]] ? j3[@"data"] : nil;
        NSNumber *id2 = a3.count > 0 ? a3[0][@"id"] : nil;
        if (!id2) {
          @synchronized(s4.isrcCache) { s4.isrcCache[key] = @""; }
          return;
        }
        fetchDeezerISRC(id2);
      }] resume];
    }] resume];
  };

  [[[NSURLSession sharedSession] dataTaskWithURL:searchURL completionHandler:^(NSData *data, NSURLResponse *r, NSError *e) {
    __strong typeof(weakSelf) s = weakSelf;
    if (!s || s.invalidated || e != nil || !data || ![s.isrcTrackKey isEqualToString:key]) return;
    NSDictionary *json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if (![json isKindOfClass:[NSDictionary class]] || json[@"error"] != nil) return;
    NSArray *arr = [json[@"data"] isKindOfClass:[NSArray class]] ? json[@"data"] : nil;
    NSNumber *trackId = arr.count > 0 ? arr[0][@"id"] : nil;
    if (trackId) {
      fetchDeezerISRC(trackId);
      return;
    }
    // If artist was an uploader label (e.g. "Eko Sinta" on Archive) while title has the real song, retry title-only!
    if (artist.length > 0 && !artistInTitle && title.length >= 3) {
      NSString *encTitle = [title stringByAddingPercentEncodingWithAllowedCharacters:[NSCharacterSet URLQueryAllowedCharacterSet]];
      NSURL *dzTitleURL = [NSURL URLWithString:[NSString stringWithFormat:@"https://api.deezer.com/search?q=%@&limit=1", encTitle ?: @""]];
      if (dzTitleURL) {
        [[[NSURLSession sharedSession] dataTaskWithURL:dzTitleURL completionHandler:^(NSData *dt, NSURLResponse *rt, NSError *et) {
          __strong typeof(weakSelf) st = weakSelf;
          if (!st || st.invalidated || et != nil || !dt || ![st.isrcTrackKey isEqualToString:key]) return;
          NSDictionary *jt = [NSJSONSerialization JSONObjectWithData:dt options:0 error:nil];
          if (![jt isKindOfClass:[NSDictionary class]] || jt[@"error"] != nil) return;
          NSArray *at = [jt[@"data"] isKindOfClass:[NSArray class]] ? jt[@"data"] : nil;
          NSNumber *tidT = at.count > 0 ? at[0][@"id"] : nil;
          if (tidT) {
            fetchDeezerISRC(tidT);
            return;
          }
          fallbackITunes(encTitle ?: enc);
        }] resume];
        return;
      }
    }
    fallbackITunes(enc);
  }] resume];
}

- (void)loadArtworkForMeta:(NSDictionary *)meta {
  NSString *art = meta[@"artworkURL"];
  if (![art isKindOfClass:[NSString class]] || art.length == 0) {
    _cachedArtwork = nil;
    _cachedArtworkURL = nil;
    [self updateNowPlaying];
    return;
  }
  if ([art isEqualToString:_cachedArtworkURL]) return;
  _cachedArtworkURL = art;
  if ([art hasPrefix:@"file://"]) {
    NSURL *furl = [NSURL URLWithString:art];
    UIImage *img = [UIImage imageWithContentsOfFile:furl.path];
    if (img) { _cachedArtwork = img; [self updateNowPlaying]; }
    return;
  }
  NSURL *url = [NSURL URLWithString:art];
  if (!url) return;
  __weak typeof(self) weakSelf = self;
  [[[NSURLSession sharedSession] dataTaskWithURL:url completionHandler:^(NSData *data, NSURLResponse *r, NSError *e) {
    if (!data) return;
    UIImage *img = [UIImage imageWithData:data];
    if (!img) return;
    dispatch_async(dispatch_get_main_queue(), ^{
      if ([weakSelf.cachedArtworkURL isEqualToString:art]) {
        weakSelf.cachedArtwork = img;
        [weakSelf updateNowPlaying];
      }
    });
  }] resume];
}

// MARK: - Magic-Byte Local Audio Container Auto-Healer
+ (NSURL *)healedAudioCacheDir {
  NSURL *caches = [[[NSFileManager defaultManager] URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *dir = [caches URLByAppendingPathComponent:@"idmusic_healed" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:nil error:nil];
  return dir;
}

+ (NSString *)detectMagicContainerAtURL:(NSURL *)fileURL {
  if (!fileURL.isFileURL) return nil;
  NSData *head = nil;
  NSFileHandle *fh = [NSFileHandle fileHandleForReadingFromURL:fileURL error:nil];
  if (fh) {
    if (@available(iOS 13.4, *)) {
      head = [fh readDataUpToLength:16 error:nil];
      [fh closeAndReturnError:nil];
    } else {
      head = [fh readDataOfLength:16];
      [fh closeFile];
    }
  }
  if (head.length < 12) return nil;
  const uint8_t *b = (const uint8_t *)head.bytes;
  if (memcmp(b + 4, "ftyp", 4) == 0) return @"m4a";
  if (memcmp(b, "fLaC", 4) == 0) return @"flac";
  if (memcmp(b, "RIFF", 4) == 0 && memcmp(b + 8, "WAVE", 4) == 0) return @"wav";
  if (memcmp(b, "OggS", 4) == 0) return @"ogg";
  if (b[0] == 0x1A && b[1] == 0x45 && b[2] == 0xDF && b[3] == 0xA3) return @"webm";
  if (memcmp(b, "ID3", 3) == 0) return @"mp3";
  if (b[0] == 0xFF && (b[1] & 0xE0) == 0xE0) {
    uint8_t layer = (b[1] >> 1) & 0x03;
    return (layer == 0) ? @"aac" : @"mp3";
  }
  return nil;
}

- (NSURL *)resolvedPlayableURLForURL:(NSURL *)url unsupportedOut:(NSString **)unsupportedOut {
  if (!url.isFileURL) return url;
  NSString *realExt = [IDAudioModule detectMagicContainerAtURL:url];
  if (!realExt) return url;
  if ([realExt isEqualToString:@"webm"] || [realExt isEqualToString:@"ogg"]) {
    if (unsupportedOut) *unsupportedOut = [realExt uppercaseString];
    return nil;
  }
  NSString *curExt = url.pathExtension.lowercaseString ?: @"";
  BOOL sameFamily = [curExt isEqualToString:realExt]
    || ([realExt isEqualToString:@"m4a"] && ([curExt isEqualToString:@"mp4"] || [curExt isEqualToString:@"m4a"]));
  if (sameFamily) return url;

  // Misnamed local container (e.g. ftyp M4A saved as .mp3) -> zero-copy hardlink with true extension!
  NSString *hash = [IDAudioModule sha1Hex:url.path ?: @"file"];
  NSURL *healed = [[IDAudioModule healedAudioCacheDir] URLByAppendingPathComponent:[NSString stringWithFormat:@"%@.%@", hash, realExt]];
  NSFileManager *fm = [NSFileManager defaultManager];
  if ([fm fileExistsAtPath:healed.path]) {
    NSDictionary *srcAttr = [fm attributesOfItemAtPath:url.path error:nil];
    NSDictionary *dstAttr = [fm attributesOfItemAtPath:healed.path error:nil];
    if ([srcAttr[NSFileSize] isEqual:dstAttr[NSFileSize]] && [srcAttr[NSFileSize] unsignedLongLongValue] > 0) {
      return healed;
    }
    [fm removeItemAtURL:healed error:nil];
  }
  if ([fm linkItemAtURL:url toURL:healed error:nil] || [fm copyItemAtURL:url toURL:healed error:nil]) {
    return healed;
  }
  return url;
}

// MARK: - Internal Controls
- (void)pauseInternal {
  if (self.invalidated) return;
  [_player pause];
  _isPlaying = NO;
  dispatch_async(self.hapticsQueue, ^{
    [self silenceHaptics];
  });
  [self updateNowPlaying];
  [self emitPlaybackStateNow];
}

- (void)resumeInternal {
  if (self.invalidated) return;
  self.wasPlayingBeforeInterruption = NO;
  AVPlayerItem *curItem = _player.currentItem;
  if (curItem && curItem.status == AVPlayerItemStatusFailed) {
    NSError *err = curItem.error;
    self.lastDebugReason = [NSString stringWithFormat:@"itemFailed(%ld):%@", (long)err.code, err.localizedDescription ?: @"decode"];
    _isPlaying = NO;
    [self updateNowPlaying];
    [self emitPlaybackStateNow];
    return;
  }
  self.lastDebugReason = @"";
  [[AVAudioSession sharedInstance] setActive:YES error:nil];
  [_player play];
  if (_playbackRate != 1.0f) _player.rate = _playbackRate;
  _isPlaying = YES;
  if (_hapticsEnabled && _bassEnv.count > 0 && !_systemHapticsHandlesTrack) {
    dispatch_async(self.hapticsQueue, ^{
      [self ensureHapticsRunning];
    });
  }
  [self updateNowPlaying];
  [self emitPlaybackStateNow];
}

- (void)seekInternal:(double)seconds {
  if (self.invalidated) return;
  if (!isfinite(seconds) || seconds < 0) seconds = 0;
  AVPlayerItem *curItem = _player.currentItem;
  if (!curItem) return;
  double dur = CMTimeGetSeconds(curItem.duration);
  if (!isfinite(dur) || dur <= 0) dur = [_currentMeta[@"duration"] doubleValue];
  if (isfinite(dur) && dur > 2.0 && seconds > dur - 1.0) {
    seconds = dur - 1.0;
  } else if (isfinite(dur) && dur > 1.0 && seconds > dur - 0.5) {
    seconds = dur - 0.5;
  }
  [curItem cancelPendingSeeks];
  self.seekSeq += 1;
  NSInteger mySeq = self.seekSeq;
  BOOL isLocal = ([curItem.asset isKindOfClass:[AVURLAsset class]] && ((AVURLAsset *)curItem.asset).URL.isFileURL);
  CMTime t = CMTimeMakeWithSeconds(seconds, 600);
  CMTime tol = isLocal ? kCMTimeZero : CMTimeMakeWithSeconds(0.15, 600);
  __weak typeof(self) weakSelf = self;
  [_player seekToTime:t toleranceBefore:tol toleranceAfter:tol completionHandler:^(BOOL finished) {
    dispatch_async(dispatch_get_main_queue(), ^{
      __strong typeof(weakSelf) s = weakSelf;
      if (!s || s.invalidated || mySeq != s.seekSeq || s.player.currentItem != curItem) return;
      dispatch_async(s.hapticsQueue, ^{
        s.lastFrameIdx = -1;
        s.lastKickTime = -1.0;
        s.lastSnareTime = -1.0;
      });
      if (s.isPlaying) {
        s.lastDebugReason = finished ? @"" : [NSString stringWithFormat:@"seekCancelled(retry)@%.1fs", seconds];
        [[AVAudioSession sharedInstance] setActive:YES error:nil];
        [s.player play];
        if (s.playbackRate != 1.0f) s.player.rate = s.playbackRate;
        // Post-seek watchdog: if AVPlayer decoder paused transiently after seek, kick once at 350ms
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.35 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
          if (!s || s.invalidated || mySeq != s.seekSeq || s.player.currentItem != curItem || !s.isPlaying) return;
          if (curItem.status == AVPlayerItemStatusFailed) {
            NSError *err = curItem.error;
            s.lastDebugReason = [NSString stringWithFormat:@"itemFailed(%ld):%@", (long)err.code, err.localizedDescription ?: @"seek"];
            s.isPlaying = NO;
            dispatch_async(s.hapticsQueue, ^{ [s silenceHaptics]; });
            [s updateNowPlaying];
            [s emitPlaybackStateNow];
          } else if (s.player.timeControlStatus == AVPlayerTimeControlStatusPaused) {
            [[AVAudioSession sharedInstance] setActive:YES error:nil];
            [s.player play];
            if (s.playbackRate != 1.0f) s.player.rate = s.playbackRate;
            [s updateNowPlaying];
            [s emitPlaybackStateNow];
          }
        });
      } else if (!finished) {
        s.lastDebugReason = [NSString stringWithFormat:@"seekCancelled@%.1fs", seconds];
      }
      [s updateNowPlaying];
      [s emitPlaybackStateNow];
    });
  }];
}

// MARK: - Exported JS Methods
RCT_EXPORT_METHOD(play:(NSString *)urlStr meta:(NSDictionary *)meta) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.invalidated) return;
    NSURL *rawURL = nil;
    if ([urlStr hasPrefix:@"/"]) {
      rawURL = [NSURL fileURLWithPath:urlStr];
    } else {
      rawURL = [NSURL URLWithString:urlStr ?: @""];
    }
    if (!rawURL) return;
    if (rawURL.isFileURL && ![[NSFileManager defaultManager] fileExistsAtPath:rawURL.path]) {
      NSString *fname = rawURL.lastPathComponent;
      if (fname.length > 0) {
        NSArray *docs = NSSearchPathForDirectoriesInDomains(NSDocumentDirectory, NSUserDomainMask, YES);
        if (docs.count > 0) {
          NSString *fallbackPath = [[docs.firstObject stringByAppendingPathComponent:@"Downloads"] stringByAppendingPathComponent:fname];
          if ([[NSFileManager defaultManager] fileExistsAtPath:fallbackPath]) {
            rawURL = [NSURL fileURLWithPath:fallbackPath];
          }
        }
      }
    }

    if (self->_endObserver) {
      [[NSNotificationCenter defaultCenter] removeObserver:self->_endObserver];
      self->_endObserver = nil;
    }
    if (self->_failedObserver) {
      [[NSNotificationCenter defaultCenter] removeObserver:self->_failedObserver];
      self->_failedObserver = nil;
    }
    if (self->_stalledObserver) {
      [[NSNotificationCenter defaultCenter] removeObserver:self->_stalledObserver];
      self->_stalledObserver = nil;
    }

    self->_currentMeta = meta ?: @{};
    self->_lastDebugReason = @"";
    self->_wasPlayingBeforeInterruption = NO;
    self->_lastObservedTCS = -1;
    self->_seekSeq += 1;
    NSInteger myPlaySeq = self->_seekSeq;
    NSString *key = meta[@"id"] ?: urlStr;

    NSString *unsup = nil;
    NSURL *url = [self resolvedPlayableURLForURL:rawURL unsupportedOut:&unsup];
    if (!url) {
      [self->_player pause];
      self->_isPlaying = NO;
      self->_lastDebugReason = [NSString stringWithFormat:@"unsupportedFormat(%@)", unsup ?: @"container"];
      [self updateNowPlaying];
      [self emitPlaybackStateNow];
      return;
    }

    NSDictionary *assetOpts = url.isFileURL ? @{ AVURLAssetPreferPreciseDurationAndTimingKey: @YES } : nil;
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:assetOpts];
    AVPlayerItem *item = [AVPlayerItem playerItemWithAsset:asset];
    __weak typeof(self) weakSelf = self;
    self->_endObserver = [[NSNotificationCenter defaultCenter]
      addObserverForName:AVPlayerItemDidPlayToEndTimeNotification
                  object:item
                   queue:[NSOperationQueue mainQueue]
              usingBlock:^(NSNotification *n) {
      __strong typeof(weakSelf) s = weakSelf;
      if (!s || s.invalidated || s.player.currentItem != item) return;
      double cur = CMTimeGetSeconds(s.player.currentTime);
      double dur = CMTimeGetSeconds(s.player.currentItem.duration);
      s.lastDebugReason = [NSString stringWithFormat:@"itemEnded@%.1f/%.1fs", isfinite(cur) ? cur : 0, isfinite(dur) ? dur : 0];
      if (s.hasListeners) {
        [s sendEventWithName:@"onTrackEnded" body:@{}];
      }
    }];
    self->_failedObserver = [[NSNotificationCenter defaultCenter]
      addObserverForName:AVPlayerItemFailedToPlayToEndTimeNotification
                  object:item
                   queue:[NSOperationQueue mainQueue]
              usingBlock:^(NSNotification *n) {
      __strong typeof(weakSelf) s = weakSelf;
      if (!s || s.invalidated || s.player.currentItem != item) return;
      NSError *err = n.userInfo[AVPlayerItemFailedToPlayToEndTimeErrorKey];
      s.lastDebugReason = [NSString stringWithFormat:@"itemFailed(%ld):%@", (long)err.code, err.localizedDescription ?: @"unknown"];
      s.isPlaying = NO;
      dispatch_async(s.hapticsQueue, ^{
        [s silenceHaptics];
      });
      [s updateNowPlaying];
      [s emitPlaybackStateNow];
    }];
    self->_stalledObserver = [[NSNotificationCenter defaultCenter]
      addObserverForName:AVPlayerItemPlaybackStalledNotification
                  object:item
                   queue:[NSOperationQueue mainQueue]
              usingBlock:^(NSNotification *n) {
      __strong typeof(weakSelf) s = weakSelf;
      if (!s || s.invalidated || s.player.currentItem != item) return;
      s.lastDebugReason = @"itemStalled(retrying)";
      [s emitPlaybackStateNow];
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.9 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        if (!s.invalidated && s.player.currentItem == item && s.isPlaying) {
          [s.player play];
          if (s.playbackRate != 1.0f) s.player.rate = s.playbackRate;
        }
      });
    }];

    [[AVAudioSession sharedInstance] setActive:YES error:nil];
    [self refreshOutputLatency];
    // ALWAYS keep automaticallyWaitsToMinimizeStalling = YES so post-seek audio frame priming never drops rate to 0!
    self->_player.automaticallyWaitsToMinimizeStalling = YES;
    [self->_player replaceCurrentItemWithPlayerItem:item];
    [self->_player play];
    if (self->_playbackRate != 1.0f) self->_player.rate = self->_playbackRate;
    self->_isPlaying = YES;
    [self loadArtworkForMeta:self->_currentMeta];
    [self resolveISRCForMeta:self->_currentMeta trackKey:key];
    [self updateNowPlaying];
    [self emitPlaybackStateNow];
    [self prepareHapticsForURL:url trackKey:key];

    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.75 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
      __strong typeof(weakSelf) s = weakSelf;
      if (!s || s.invalidated || myPlaySeq != s.seekSeq || s.player.currentItem != item || !s.isPlaying) return;
      if (item.status == AVPlayerItemStatusFailed) {
        NSError *err = item.error;
        s.lastDebugReason = [NSString stringWithFormat:@"itemFailed(%ld):%@", (long)err.code, err.localizedDescription ?: @"open"];
        s.isPlaying = NO;
        dispatch_async(s.hapticsQueue, ^{ [s silenceHaptics]; });
        [s updateNowPlaying];
        [s emitPlaybackStateNow];
      } else if (item.status == AVPlayerItemStatusReadyToPlay && s.player.timeControlStatus == AVPlayerTimeControlStatusPaused) {
        [s.player play];
        if (s.playbackRate != 1.0f) s.player.rate = s.playbackRate;
      }
    });
  });
}

RCT_EXPORT_METHOD(updateMeta:(NSDictionary *)meta) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.invalidated || ![meta isKindOfClass:[NSDictionary class]] || !self->_currentMeta) return;
    NSString *curId = [self->_currentMeta[@"id"] isKindOfClass:[NSString class]] ? self->_currentMeta[@"id"] : nil;
    NSString *newId = [meta[@"id"] isKindOfClass:[NSString class]] ? meta[@"id"] : nil;
    if (curId && newId && ![curId isEqualToString:newId]) return;

    NSMutableDictionary *merged = [self->_currentMeta mutableCopy];
    BOOL lookupChanged = NO;
    for (NSString *k in @[@"title", @"artist", @"album", @"artworkURL", @"duration", @"isrc"]) {
      id val = meta[k];
      if (!val || val == [NSNull null]) continue;
      if ([k isEqualToString:@"title"] || [k isEqualToString:@"artist"] || [k isEqualToString:@"isrc"]) {
        if (![merged[k] isEqual:val]) lookupChanged = YES;
      }
      merged[k] = val;
    }
    self->_currentMeta = merged;
    [self loadArtworkForMeta:merged];
    [self updateNowPlaying];
    NSString *key = merged[@"id"] ?: self->_isrcTrackKey;
    BOOL hasDirectISRC = ([meta[@"isrc"] isKindOfClass:[NSString class]] && ((NSString *)meta[@"isrc"]).length >= 10);
    if (key && lookupChanged && (hasDirectISRC || self->_cachedISRC.length < 10)) {
      @synchronized(self.isrcCache) {
        [self.isrcCache removeObjectForKey:key];
      }
      [self resolveISRCForMeta:merged trackKey:key];
    }
  });
}

RCT_EXPORT_METHOD(pause) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.invalidated) return;
    self.wasPlayingBeforeInterruption = NO;
    [self pauseInternal];
  });
}
RCT_EXPORT_METHOD(resume) { dispatch_async(dispatch_get_main_queue(), ^{ [self resumeInternal]; }); }
RCT_EXPORT_METHOD(seek:(double)seconds) { dispatch_async(dispatch_get_main_queue(), ^{ [self seekInternal:seconds]; }); }
RCT_EXPORT_METHOD(setRate:(double)rate) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.invalidated) return;
    self->_playbackRate = (float)rate;
    if (self->_isPlaying) self->_player.rate = (float)rate;
    [self updateNowPlaying];
  });
}
RCT_EXPORT_METHOD(setHaptics:(BOOL)enabled intensity:(double)intensity) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.invalidated) return;
    self->_hapticsEnabled = enabled;
    self->_hapticsIntensity = (float)MAX(0.35, MIN(1.0, intensity));
    if (!enabled) {
      self->_systemHapticsHandlesTrack = NO;
      dispatch_async(self.hapticsQueue, ^{
        [self silenceHaptics];
      });
      self->_hapticsState = @"idle";
      [self emitPlaybackStateNow];
    } else {
      [self reconcileActiveHapticsEngine];
      if (self->_systemHapticsHandlesTrack) {
        self->_hapticsState = @"apple";
        [self emitPlaybackStateNow];
      } else if (self->_bassEnv.count > 0) {
        if (self->_isPlaying) {
          dispatch_async(self.hapticsQueue, ^{
            [self ensureHapticsRunning];
          });
        }
        self->_hapticsState = @"synced";
        [self emitPlaybackStateNow];
      } else if ([self->_player.currentItem.asset isKindOfClass:[AVURLAsset class]] && self->_currentMeta) {
        NSURL *curURL = ((AVURLAsset *)self->_player.currentItem.asset).URL;
        NSString *key = self->_analyzedTrackKey ?: (self->_currentMeta[@"id"] ?: curURL.absoluteString);
        if (curURL && key) {
          [self prepareHapticsForURL:curURL trackKey:key];
        }
      }
    }
  });
}
RCT_EXPORT_METHOD(supportsHaptics:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  resolve(@([CHHapticEngine capabilitiesForHardware].supportsHaptics));
}
RCT_EXPORT_METHOD(openAirPlayPicker) {
  dispatch_async(dispatch_get_main_queue(), ^{
    AVRoutePickerView *picker = [[AVRoutePickerView alloc] initWithFrame:CGRectZero];
    picker.prioritizesVideoDevices = NO;
    UIWindow *win = nil;
    for (UIScene *scene in [UIApplication sharedApplication].connectedScenes) {
      if ([scene isKindOfClass:[UIWindowScene class]]) {
        win = ((UIWindowScene *)scene).windows.firstObject;
        if (win) break;
      }
    }
    if (!win) return;
    [win addSubview:picker];
    for (UIView *sub in picker.subviews) {
      if ([sub isKindOfClass:[UIButton class]]) {
        [(UIButton *)sub sendActionsForControlEvents:UIControlEventTouchUpInside];
        break;
      }
    }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.5 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
      [picker removeFromSuperview];
    });
  });
}

@end
