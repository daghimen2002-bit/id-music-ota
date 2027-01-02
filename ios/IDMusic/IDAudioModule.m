#import "IDAudioModule.h"
#import "IDDeviceModule.h"
#import <AVFoundation/AVFoundation.h>
#import <MediaPlayer/MediaPlayer.h>
#import <AVKit/AVKit.h>
#import <CoreHaptics/CoreHaptics.h>
#import <CoreMedia/CoreMedia.h>
#import <CommonCrypto/CommonDigest.h>
#import <QuartzCore/QuartzCore.h>
#import <UIKit/UIKit.h>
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
    routeSharingPolicy:AVAudioSessionRouteSharingPolicyLongFormAudio
               options:0
                 error:&err];
  if (err) {
    err = nil;
    [session setCategory:AVAudioSessionCategoryPlayback
                    mode:AVAudioSessionModeDefault
                 options:0
                   error:&err];
    if (err) {
      [session setCategory:AVAudioSessionCategoryPlayback error:nil];
    }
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
      if (s.isPlaying && s.hapticsEnabled && !s.isInBackground && s.bassEnv.count > 0) {
        [s ensureHapticsRunning];
      }
    });
  };
}

- (void)ensureHapticsRunning {
  if (!_hapticEngine || !_hapticsEnabled || _invalidated || self.isInBackground) return;
  if (!_hapticsEngineRunning) {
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
  [nc addObserver:self selector:@selector(handleSleepTimerFade:) name:@"IDMusicSleepTimerFadeNotification" object:nil];
  [nc addObserver:self selector:@selector(handleSleepTimerPause:) name:@"IDMusicSleepTimerPauseNotification" object:nil];
}

- (void)handleSleepTimerFade:(NSNotification *)note {
  NSNumber *vol = note.userInfo[@"volume"];
  if (!vol) return;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.invalidated) return;
    self.player.volume = fminf(1.0f, fmaxf(0.0f, vol.floatValue));
  });
}

- (void)handleSleepTimerPause:(NSNotification *)note {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.invalidated) return;
    self.wasPlayingBeforeInterruption = NO;
    [self pauseInternal];
    self.player.volume = 1.0f;
  });
}

- (void)handleAppBackground:(NSNotification *)note {
  self.isInBackground = YES;
  dispatch_async(self.hapticsQueue, ^{
    [self stopHapticsEngine];
  });
}

- (void)handleAppForeground:(NSNotification *)note {
  self.isInBackground = NO;
  dispatch_async(self.hapticsQueue, ^{
    if (self.invalidated) return;
    self.lastHapticStartAttempt = 0;
    if (self.isPlaying && self.hapticsEnabled && self.bassEnv.count > 0) {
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
  NSArray<MPRemoteCommand *> *cmds = @[
    cc.playCommand, cc.pauseCommand, cc.togglePlayPauseCommand,
    cc.nextTrackCommand, cc.previousTrackCommand, cc.changePlaybackPositionCommand,
    cc.skipForwardCommand, cc.skipBackwardCommand, cc.likeCommand,
    cc.changeRepeatModeCommand, cc.changeShuffleModeCommand, cc.changePlaybackRateCommand
  ];
  for (MPRemoteCommand *cmd in cmds) {
    [cmd removeTarget:nil];
    cmd.enabled = YES;
  }
  [_remoteCommandTargets removeAllObjects];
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
  cc.skipForwardCommand.preferredIntervals = @[@10];
  [self addRemoteTarget:cc.skipForwardCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    __strong typeof(weakSelf) s = weakSelf;
    if (!s || s.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    MPSkipIntervalCommandEvent *se = (MPSkipIntervalCommandEvent *)e;
    double step = (se.interval > 0) ? se.interval : 10.0;
    double cur = CMTimeGetSeconds(s.player.currentTime);
    if (!isfinite(cur)) cur = 0;
    [s seekInternal:cur + step];
    if (s.hasListeners) [s sendEventWithName:@"onRemoteCommand" body:@{ @"command": @"skipForward", @"interval": @(step) }];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  cc.skipBackwardCommand.preferredIntervals = @[@10];
  [self addRemoteTarget:cc.skipBackwardCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    __strong typeof(weakSelf) s = weakSelf;
    if (!s || s.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    MPSkipIntervalCommandEvent *se = (MPSkipIntervalCommandEvent *)e;
    double step = (se.interval > 0) ? se.interval : 10.0;
    double cur = CMTimeGetSeconds(s.player.currentTime);
    if (!isfinite(cur)) cur = 0;
    [s seekInternal:MAX(0.0, cur - step)];
    if (s.hasListeners) [s sendEventWithName:@"onRemoteCommand" body:@{ @"command": @"skipBackward", @"interval": @(step) }];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  [self addRemoteTarget:cc.likeCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    if (!weakSelf || weakSelf.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    if (weakSelf.hasListeners) [weakSelf sendEventWithName:@"onRemoteCommand" body:@{ @"command": @"like" }];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  [self addRemoteTarget:cc.changeRepeatModeCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    if (!weakSelf || weakSelf.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    if (weakSelf.hasListeners) [weakSelf sendEventWithName:@"onRemoteCommand" body:@{ @"command": @"repeat" }];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  [self addRemoteTarget:cc.changeShuffleModeCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    if (!weakSelf || weakSelf.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    if (weakSelf.hasListeners) [weakSelf sendEventWithName:@"onRemoteCommand" body:@{ @"command": @"shuffle" }];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  cc.changePlaybackRateCommand.supportedPlaybackRates = @[@0.75, @1.0, @1.25, @1.5, @1.75, @2.0];
  [self addRemoteTarget:cc.changePlaybackRateCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    __strong typeof(weakSelf) s = weakSelf;
    if (!s || s.invalidated) return MPRemoteCommandHandlerStatusCommandFailed;
    MPChangePlaybackRateCommandEvent *re = (MPChangePlaybackRateCommandEvent *)e;
    float rate = re.playbackRate > 0 ? re.playbackRate : 1.0f;
    s.playbackRate = rate;
    if (s.isPlaying) s.player.rate = rate;
    [s updateNowPlaying];
    if (s.hasListeners) [s sendEventWithName:@"onRemoteCommand" body:@{ @"command": @"rate", @"rate": @(rate) }];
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

    if (intentPlaying && !buff && s.hapticsEnabled && !s.isInBackground && s.bassEnv.count > 0) {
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
  if (!_hapticEngine || !_hapticsEnabled || self.isInBackground || _bassEnv.count == 0) return;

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
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    void (^resetIdle)(void) = ^{
      dispatch_async(dispatch_get_main_queue(), ^{
        __strong typeof(weakSelf) s = weakSelf;
        if (!s || s.invalidated) return;
        if ([s.analyzedTrackKey isEqualToString:key]) {
          s.hapticsState = @"idle";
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
      __strong typeof(weakSelf) s = weakSelf;
      if (!s || s.invalidated) return;
      if ([s.analyzedTrackKey isEqualToString:key]) {
        s.bassEnv = normBass;
        s.melodyEnv = normMel;
        s.kickFlags = kicks;
        s.snareFlags = snares;
        s.lastFrameIdx = -1;
        s.hapticsState = s.hapticsEnabled ? @"synced" : @"idle";
        if (s.isPlaying && s.hapticsEnabled && !s.isInBackground) {
          dispatch_async(s.hapticsQueue, ^{
            [s ensureHapticsRunning];
          });
        }
        [s emitPlaybackStateNow];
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
  center.nowPlayingInfo = info;
  center.playbackState = _isPlaying ? MPNowPlayingPlaybackStatePlaying : MPNowPlayingPlaybackStatePaused;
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
  [self setupRemoteCommands];
  [[AVAudioSession sharedInstance] setActive:YES error:nil];
  [_player play];
  if (_playbackRate != 1.0f) _player.rate = _playbackRate;
  _isPlaying = YES;
  if (_hapticsEnabled && _bassEnv.count > 0 && !self.isInBackground) {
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
    [self setupRemoteCommands];
    NSURL *rawURL = nil;
    if ([urlStr hasPrefix:@"/"]) {
      rawURL = [NSURL fileURLWithPath:urlStr];
    } else {
      rawURL = [NSURL URLWithString:urlStr ?: @""];
    }
    if (!rawURL) return;

    // Resilient local file resolution if iOS sandbox container UUID changed across IPA updates
    if (rawURL.isFileURL && ![[NSFileManager defaultManager] fileExistsAtPath:rawURL.path]) {
      NSString *lastName = rawURL.lastPathComponent;
      if (lastName.length > 0) {
        NSURL *docs = [[[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
        NSURL *fallbackURL = [[docs URLByAppendingPathComponent:@"Downloads" isDirectory:YES] URLByAppendingPathComponent:lastName];
        if ([[NSFileManager defaultManager] fileExistsAtPath:fallbackURL.path]) {
          rawURL = fallbackURL;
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

    NSMutableDictionary *assetOpts = [NSMutableDictionary dictionary];
    if (url.isFileURL) {
      assetOpts[AVURLAssetPreferPreciseDurationAndTimingKey] = @YES;
    } else if ([meta[@"headers"] isKindOfClass:[NSDictionary class]] && ((NSDictionary *)meta[@"headers"]).count > 0) {
      assetOpts[@"AVURLAssetHTTPHeaderFieldsKey"] = meta[@"headers"];
    }
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:assetOpts.count > 0 ? assetOpts : nil];
    self->_player.volume = 1.0f;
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
        [[AVAudioSession sharedInstance] setActive:YES error:nil];
        [s.player play];
        if (s.playbackRate != 1.0f) s.player.rate = s.playbackRate;
        [s updateNowPlaying];
        [s emitPlaybackStateNow];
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
    for (NSString *k in @[@"title", @"artist", @"album", @"artworkURL", @"duration"]) {
      id val = meta[k];
      if (!val || val == [NSNull null]) continue;
      merged[k] = val;
    }
    self->_currentMeta = merged;
    [self loadArtworkForMeta:merged];
    [self updateNowPlaying];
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
      dispatch_async(self.hapticsQueue, ^{
        [self silenceHaptics];
      });
      self->_hapticsState = @"idle";
      [self emitPlaybackStateNow];
    } else if (self->_bassEnv.count > 0) {
      if (self->_isPlaying && !self.isInBackground) {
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
  });
}
RCT_EXPORT_METHOD(supportsHaptics:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  resolve(@([CHHapticEngine capabilitiesForHardware].supportsHaptics));
}
RCT_EXPORT_METHOD(openAirPlayPicker) {
  dispatch_async(dispatch_get_main_queue(), ^{
    UIWindow *win = nil;
    for (UIScene *scene in [UIApplication sharedApplication].connectedScenes) {
      if ([scene isKindOfClass:[UIWindowScene class]]) {
        UIWindowScene *ws = (UIWindowScene *)scene;
        for (UIWindow *w in ws.windows) {
          if (w.isKeyWindow && !w.isHidden) { win = w; break; }
        }
        if (!win) win = ws.windows.firstObject;
        if (win) break;
      }
    }
    if (!win) return;
    CGRect anchor = CGRectMake(CGRectGetMidX(win.bounds) - 1.0, CGRectGetMidY(win.bounds) - 1.0, 2.0, 2.0);
    AVRoutePickerView *picker = [[AVRoutePickerView alloc] initWithFrame:anchor];
    picker.prioritizesVideoDevices = NO;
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

RCT_EXPORT_METHOD(setVolume:(double)volume) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.invalidated) return;
    self->_player.volume = fminf(1.0f, fmaxf(0.0f, (float)volume));
  });
}

RCT_EXPORT_METHOD(presentFullScreenVideo:(NSString *)urlStr
                                 headers:(NSDictionary *)headers
                                   title:(NSString *)title
                                resolver:(RCTPromiseResolveBlock)resolve
                                rejecter:(RCTPromiseRejectBlock)reject) {
  if (![urlStr isKindOfClass:[NSString class]] || urlStr.length == 0) {
    reject(@"BAD_URL", @"Video URL is empty", nil);
    return;
  }
  NSURL *url = [urlStr hasPrefix:@"/"] ? [NSURL fileURLWithPath:urlStr] : [NSURL URLWithString:urlStr];
  if (!url) { reject(@"BAD_URL", @"Invalid video URL", nil); return; }

  dispatch_async(dispatch_get_main_queue(), ^{
    UIWindow *win = nil;
    for (UIScene *scene in [UIApplication sharedApplication].connectedScenes) {
      if ([scene isKindOfClass:[UIWindowScene class]]) {
        for (UIWindow *w in ((UIWindowScene *)scene).windows) {
          if (w.isKeyWindow) { win = w; break; }
        }
      }
      if (win) break;
    }
    UIViewController *topVC = win.rootViewController;
    while (topVC.presentedViewController) topVC = topVC.presentedViewController;
    if (!topVC) { reject(@"NO_VC", @"No active view controller", nil); return; }

    NSMutableDictionary *opts = [NSMutableDictionary dictionary];
    if (!url.isFileURL && [headers isKindOfClass:[NSDictionary class]] && headers.count > 0) {
      opts[@"AVURLAssetHTTPHeaderFieldsKey"] = headers;
    }
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:opts];
    AVPlayerItem *item = [AVPlayerItem playerItemWithAsset:asset];
    if (title.length > 0) {
      AVMutableMetadataItem *m = [AVMutableMetadataItem metadataItem];
      m.keySpace = AVMetadataKeySpaceCommon;
      m.key = AVMetadataCommonKeyTitle;
      m.value = title;
      item.externalMetadata = @[m];
    }
    AVPlayer *vidPlayer = [AVPlayer playerWithPlayerItem:item];
    AVPlayerViewController *pvc = [[AVPlayerViewController alloc] init];
    pvc.player = vidPlayer;
    pvc.allowsPictureInPicturePlayback = YES;
    if (@available(iOS 14.2, *)) {
      pvc.canStartPictureInPictureAutomaticallyFromInline = YES;
    }
    pvc.modalPresentationStyle = UIModalPresentationFullScreen;
    [IDDeviceModule setVideoFullScreenActive:YES];
    [topVC presentViewController:pvc animated:YES completion:^{
      [vidPlayer play];
      resolve(@{ @"ok": @YES });
    }];
  });
}

@end
