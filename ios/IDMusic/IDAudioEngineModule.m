#import "IDAudioEngineModule.h"
#import <AVFoundation/AVFoundation.h>
#import <Accelerate/Accelerate.h>
#import <QuartzCore/QuartzCore.h>

static const float kEQFrequencies[10] = { 32.0f, 64.0f, 125.0f, 250.0f, 500.0f, 1000.0f, 2000.0f, 4000.0f, 8000.0f, 16000.0f };

@interface IDAudioEngineModule ()
@property (nonatomic, strong) AVAudioEngine *engine;
@property (nonatomic, strong) AVAudioPlayerNode *playerNode;
@property (nonatomic, strong) AVAudioUnitTimePitch *timePitchNode;
@property (nonatomic, strong) AVAudioUnitEQ *eqNode;
@property (nonatomic, strong) AVAudioUnitEQ *bassBoostNode;
@property (nonatomic, strong) AVAudioFile *currentAudioFile;
@property (nonatomic, strong) AVURLAsset *preloadedAsset;
@property (nonatomic, copy) NSString *preloadedURL;
@property (nonatomic, assign) BOOL eqEnabled;
@property (nonatomic, assign) float bassBoostDb;
@property (nonatomic, assign) float loudnessGainDb;
@property (nonatomic, assign) float pitchCents;
@property (nonatomic, assign) float playbackRate;
@property (nonatomic, assign) BOOL vocalReductionEnabled;
@property (nonatomic, assign) double crossfadeSeconds;
@property (nonatomic, assign) BOOL levelMeterEnabled;
@property (nonatomic, assign) BOOL hasListeners;
@property (nonatomic, assign) NSTimeInterval lastLevelEmit;

// Native Background Sleep Timer
@property (nonatomic, strong) dispatch_source_t sleepTimer;
@property (nonatomic, assign) NSTimeInterval sleepTargetTimestamp;
@property (nonatomic, assign) double sleepFadeOutSeconds;
@property (nonatomic, assign) float preFadeVolume;
@end

@implementation IDAudioEngineModule

RCT_EXPORT_MODULE(IDAudioEngineModule);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

- (NSArray<NSString *> *)supportedEvents {
  return @[@"onAudioLevels", @"onSleepTimerTick", @"onSleepTimerExpired", @"onEnginePlaybackEnded"];
}

- (void)startObserving { _hasListeners = YES; }
- (void)stopObserving { _hasListeners = NO; }

- (instancetype)init {
  self = [super init];
  if (self) {
    _eqEnabled = NO;
    _bassBoostDb = 0.0f;
    _loudnessGainDb = 0.0f;
    _pitchCents = 0.0f;
    _playbackRate = 1.0f;
    _vocalReductionEnabled = NO;
    _crossfadeSeconds = 0.0;
    _preFadeVolume = 1.0f;
    [self setupEngineGraph];
  }
  return self;
}

- (void)setupEngineGraph {
  _engine = [[AVAudioEngine alloc] init];
  _playerNode = [[AVAudioPlayerNode alloc] init];
  _timePitchNode = [[AVAudioUnitTimePitch alloc] init];
  _eqNode = [[AVAudioUnitEQ alloc] initWithNumberOfBands:10];
  _bassBoostNode = [[AVAudioUnitEQ alloc] initWithNumberOfBands:1];

  for (NSUInteger i = 0; i < 10; i++) {
    AVAudioUnitEQFilterParameters *band = _eqNode.bands[i];
    band.filterType = AVAudioUnitEQFilterTypeParametric;
    band.frequency = kEQFrequencies[i];
    band.bandwidth = 1.0f;
    band.gain = 0.0f;
    band.bypass = NO;
  }
  _eqNode.bypass = YES;

  AVAudioUnitEQFilterParameters *bassBand = _bassBoostNode.bands[0];
  bassBand.filterType = AVAudioUnitEQFilterTypeLowShelf;
  bassBand.frequency = 95.0f;
  bassBand.gain = 0.0f;
  bassBand.bypass = NO;
  _bassBoostNode.bypass = YES;

  [_engine attachNode:_playerNode];
  [_engine attachNode:_timePitchNode];
  [_engine attachNode:_eqNode];
  [_engine attachNode:_bassBoostNode];

  AVAudioMixerNode *mixer = _engine.mainMixerNode;
  [_engine connect:_playerNode to:_timePitchNode format:nil];
  [_engine connect:_timePitchNode to:_eqNode format:nil];
  [_engine connect:_eqNode to:_bassBoostNode format:nil];
  [_engine connect:_bassBoostNode to:mixer format:nil];
}

- (void)invalidate {
  [self cancelSleepTimerInternal];
  if (_engine) {
    @try {
      [_engine.mainMixerNode removeTapOnBus:0];
      [_playerNode stop];
      [_engine stop];
    } @catch (NSException *ex) {}
  }
  [super invalidate];
}

- (void)applyMixerGain {
  // Convert dB (-18..+12) to linear gain safely
  float linear = powf(10.0f, _loudnessGainDb / 20.0f);
  _engine.mainMixerNode.outputVolume = fminf(2.0f, fmaxf(0.0f, linear));
}

- (void)installLevelTapIfNeeded {
  AVAudioMixerNode *mixer = _engine.mainMixerNode;
  @try { [mixer removeTapOnBus:0]; } @catch (NSException *ex) {}
  if (!_levelMeterEnabled && !_vocalReductionEnabled) return;

  AVAudioFormat *fmt = [mixer outputFormatForBus:0];
  if (!fmt || fmt.sampleRate <= 0 || fmt.channelCount == 0) return;

  __weak typeof(self) weakSelf = self;
  [mixer installTapOnBus:0 bufferSize:1024 format:fmt block:^(AVAudioPCMBuffer *buffer, AVAudioTime *when) {
    __strong typeof(weakSelf) s = weakSelf;
    if (!s || !buffer.floatChannelData) return;

    AVAudioFrameCount frames = buffer.frameLength;
    if (frames == 0) return;

    // Optional vocal reduction (L-R side signal subtraction for stereo channels)
    if (s.vocalReductionEnabled && buffer.format.channelCount >= 2) {
      float *left = buffer.floatChannelData[0];
      float *right = buffer.floatChannelData[1];
      for (AVAudioFrameCount i = 0; i < frames; i++) {
        float side = (left[i] - right[i]) * 0.707f;
        left[i] = side;
        right[i] = -side;
      }
    }

    if (!s.levelMeterEnabled || !s.hasListeners) return;
    NSTimeInterval now = CACurrentMediaTime();
    if (now - s.lastLevelEmit < 0.05) return; // ~20Hz smooth UI meter
    s.lastLevelEmit = now;

    const float *samples = buffer.floatChannelData[0];
    float rms = 0.0f;
    vDSP_rmsqv(samples, 1, &rms, frames);
    float peak = 0.0f;
    vDSP_maxmgv(samples, 1, &peak, frames);

    // 8-band spectral energy summary via simple windowed sub-band energy
    NSMutableArray<NSNumber *> *bands = [NSMutableArray arrayWithCapacity:8];
    NSUInteger step = MAX((NSUInteger)1, frames / 8);
    for (NSUInteger b = 0; b < 8; b++) {
      NSUInteger start = b * step;
      NSUInteger count = MIN(step, frames - start);
      float bandRms = 0.0f;
      if (count > 0) vDSP_rmsqv(samples + start, 1, &bandRms, count);
      [bands addObject:@(fminf(1.0f, bandRms * 3.0f))];
    }

    [s sendEventWithName:@"onAudioLevels" body:@{
      @"rms": @(fminf(1.0f, rms * 2.5f)),
      @"peak": @(fminf(1.0f, peak)),
      @"bands": bands
    }];
  }];
}

// MARK: - 10-Band EQ, Bass Boost, Pitch/Speed, Vocal Reduction, Loudness
RCT_EXPORT_METHOD(setEQEnabled:(BOOL)enabled resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  _eqEnabled = enabled;
  _eqNode.bypass = !enabled;
  resolve(@{ @"ok": @YES, @"enabled": @(enabled) });
}

RCT_EXPORT_METHOD(setEQBand:(NSInteger)bandIndex
                     gainDb:(double)gainDb
                   resolver:(RCTPromiseResolveBlock)resolve
                   rejecter:(RCTPromiseRejectBlock)reject) {
  if (bandIndex < 0 || bandIndex >= 10) {
    reject(@"BAD_BAND", @"Band index must be 0..9", nil);
    return;
  }
  float g = fminf(12.0f, fmaxf(-12.0f, (float)gainDb));
  _eqNode.bands[bandIndex].gain = g;
  resolve(@{ @"ok": @YES, @"band": @(bandIndex), @"gainDb": @(g) });
}

RCT_EXPORT_METHOD(setEQBands:(NSArray<NSNumber *> *)gains
                    resolver:(RCTPromiseResolveBlock)resolve
                    rejecter:(RCTPromiseRejectBlock)reject) {
  NSUInteger count = MIN((NSUInteger)10, gains.count);
  for (NSUInteger i = 0; i < count; i++) {
    float g = fminf(12.0f, fmaxf(-12.0f, gains[i].floatValue));
    _eqNode.bands[i].gain = g;
  }
  resolve(@{ @"ok": @YES, @"bandsUpdated": @(count) });
}

RCT_EXPORT_METHOD(setBassBoost:(double)gainDb resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  float g = fminf(12.0f, fmaxf(0.0f, (float)gainDb));
  _bassBoostDb = g;
  _bassBoostNode.bands[0].gain = g;
  _bassBoostNode.bypass = (g <= 0.05f);
  resolve(@{ @"ok": @YES, @"bassBoostDb": @(g) });
}

RCT_EXPORT_METHOD(setPitchAndRate:(double)pitchCents
                             rate:(double)rate
                         resolver:(RCTPromiseResolveBlock)resolve
                         rejecter:(RCTPromiseRejectBlock)reject) {
  _pitchCents = fminf(2400.0f, fmaxf(-2400.0f, (float)pitchCents));
  _playbackRate = fminf(2.5f, fmaxf(0.5f, (float)rate));
  _timePitchNode.pitch = _pitchCents;
  _timePitchNode.rate = _playbackRate;
  resolve(@{ @"ok": @YES, @"pitchCents": @(_pitchCents), @"rate": @(_playbackRate) });
}

RCT_EXPORT_METHOD(setVocalReduction:(BOOL)enabled resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  _vocalReductionEnabled = enabled;
  [self installLevelTapIfNeeded];
  resolve(@{ @"ok": @YES, @"vocalReduction": @(enabled) });
}

RCT_EXPORT_METHOD(setLoudnessGain:(double)gainDb resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  _loudnessGainDb = fminf(12.0f, fmaxf(-18.0f, (float)gainDb));
  [self applyMixerGain];
  resolve(@{ @"ok": @YES, @"loudnessGainDb": @(_loudnessGainDb) });
}

RCT_EXPORT_METHOD(setLevelMeterEnabled:(BOOL)enabled resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  _levelMeterEnabled = enabled;
  [self installLevelTapIfNeeded];
  resolve(@{ @"ok": @YES, @"levelMeterEnabled": @(enabled) });
}

// MARK: - Crossfade / Gapless Preloader Hook
RCT_EXPORT_METHOD(setCrossfadeDuration:(double)seconds resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  _crossfadeSeconds = fmin(12.0, fmax(0.0, seconds));
  resolve(@{ @"ok": @YES, @"crossfadeSeconds": @(_crossfadeSeconds) });
}

RCT_EXPORT_METHOD(preloadNextTrack:(NSString *)urlStr
                           headers:(NSDictionary *)headers
                          resolver:(RCTPromiseResolveBlock)resolve
                          rejecter:(RCTPromiseRejectBlock)reject) {
  if (![urlStr isKindOfClass:[NSString class]] || urlStr.length == 0) {
    _preloadedAsset = nil;
    _preloadedURL = nil;
    resolve(@{ @"ok": @YES, @"preloaded": @NO });
    return;
  }
  NSURL *url = [urlStr hasPrefix:@"/"] ? [NSURL fileURLWithPath:urlStr] : [NSURL URLWithString:urlStr];
  if (!url) { reject(@"BAD_URL", @"Invalid preload URL", nil); return; }

  NSMutableDictionary *opts = [NSMutableDictionary dictionary];
  if (url.isFileURL) {
    opts[AVURLAssetPreferPreciseDurationAndTimingKey] = @YES;
  } else if ([headers isKindOfClass:[NSDictionary class]] && headers.count > 0) {
    opts[@"AVURLAssetHTTPHeaderFieldsKey"] = headers;
  }
  AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:opts];
  _preloadedAsset = asset;
  _preloadedURL = urlStr;

  [asset loadValuesAsynchronouslyForKeys:@[@"playable", @"duration", @"tracks"] completionHandler:^{
    double dur = CMTimeGetSeconds(asset.duration);
    resolve(@{
      @"ok": @YES,
      @"preloaded": @YES,
      @"playable": @(asset.isPlayable),
      @"duration": @(isfinite(dur) ? dur : 0)
    });
  }];
}

// MARK: - Optional Engine Local File Playback (for full DSP chain)
RCT_EXPORT_METHOD(playFileWithEngine:(NSString *)filePathRaw
                        startSeconds:(double)startSeconds
                            resolver:(RCTPromiseResolveBlock)resolve
                            rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [filePathRaw hasPrefix:@"file://"] ? [NSURL URLWithString:filePathRaw].path : filePathRaw;
  if (!path || ![[NSFileManager defaultManager] fileExistsAtPath:path]) {
    reject(@"FILE_NOT_FOUND", @"Audio file not found", nil);
    return;
  }
  NSError *err = nil;
  AVAudioFile *file = [[AVAudioFile alloc] initForReading:[NSURL fileURLWithPath:path] error:&err];
  if (!file || err) {
    reject(@"OPEN_FAILED", err.localizedDescription ?: @"Cannot open audio file for engine", err);
    return;
  }
  [_playerNode stop];
  _currentAudioFile = file;

  if (!_engine.isRunning) {
    [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayback error:nil];
    [[AVAudioSession sharedInstance] setActive:YES error:nil];
    if (![_engine startAndReturnError:&err]) {
      reject(@"ENGINE_START_FAILED", err.localizedDescription ?: @"Could not start AVAudioEngine", err);
      return;
    }
  }
  [self installLevelTapIfNeeded];
  [self applyMixerGain];

  AVAudioFramePosition startFrame = (AVAudioFramePosition)(MAX(0.0, startSeconds) * file.processingFormat.sampleRate);
  AVAudioFrameCount remaining = (startFrame < file.length) ? (AVAudioFrameCount)(file.length - startFrame) : 0;
  if (remaining == 0) {
    startFrame = 0;
    remaining = (AVAudioFrameCount)file.length;
  }

  __weak typeof(self) weakSelf = self;
  [_playerNode scheduleSegment:file startingFrame:startFrame frameCount:remaining atTime:nil completionHandler:^{
    __strong typeof(weakSelf) s = weakSelf;
    if (s && s.hasListeners) {
      [s sendEventWithName:@"onEnginePlaybackEnded" body:@{ @"path": path }];
    }
  }];
  [_playerNode play];
  resolve(@{ @"ok": @YES, @"duration": @((double)file.length / file.processingFormat.sampleRate) });
}

RCT_EXPORT_METHOD(pauseEngine) { [_playerNode pause]; }
RCT_EXPORT_METHOD(resumeEngine) {
  if (!_engine.isRunning) [_engine startAndReturnError:nil];
  [_playerNode play];
}
RCT_EXPORT_METHOD(stopEngine) { [_playerNode stop]; }

// MARK: - Native Background Sleep Timer with Smooth Volume Fade-Out
- (void)cancelSleepTimerInternal {
  if (_sleepTimer) {
    dispatch_source_cancel(_sleepTimer);
    _sleepTimer = nil;
  }
  _sleepTargetTimestamp = 0;
  _engine.mainMixerNode.outputVolume = _preFadeVolume;
}

RCT_EXPORT_METHOD(setSleepTimer:(double)seconds
                 fadeOutSeconds:(double)fadeOutSeconds
                       resolver:(RCTPromiseResolveBlock)resolve
                       rejecter:(RCTPromiseRejectBlock)reject) {
  [self cancelSleepTimerInternal];
  if (seconds <= 0) {
    resolve(@{ @"ok": @YES, @"active": @NO, @"remainingSeconds": @0 });
    return;
  }
  _preFadeVolume = _engine.mainMixerNode.outputVolume;
  _sleepFadeOutSeconds = fmax(0.0, fmin(seconds, fadeOutSeconds > 0 ? fadeOutSeconds : 10.0));
  _sleepTargetTimestamp = [[NSDate date] timeIntervalSince1970] + seconds;

  dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
  dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.5 * NSEC_PER_SEC)), (uint64_t)(0.5 * NSEC_PER_SEC), (uint64_t)(0.1 * NSEC_PER_SEC));

  __weak typeof(self) weakSelf = self;
  dispatch_source_set_event_handler(timer, ^{
    __strong typeof(weakSelf) s = weakSelf;
    if (!s) return;
    double rem = s.sleepTargetTimestamp - [[NSDate date] timeIntervalSince1970];
    if (rem <= 0) {
      [s cancelSleepTimerInternal];
      [s.playerNode pause];
      // Notify IDAudioModule via NSNotification so main AVPlayer also pauses smoothly in background!
      [[NSNotificationCenter defaultCenter] postNotificationName:@"IDMusicSleepTimerPauseNotification" object:nil userInfo:@{ @"volume": @0.0, @"expired": @YES }];
      if (s.hasListeners) {
        [s sendEventWithName:@"onSleepTimerExpired" body:@{ @"expired": @YES }];
      }
      return;
    }
    float volFactor = 1.0f;
    if (s.sleepFadeOutSeconds > 0 && rem <= s.sleepFadeOutSeconds) {
      volFactor = (float)fmax(0.0, fmin(1.0, rem / s.sleepFadeOutSeconds));
      s.engine.mainMixerNode.outputVolume = s.preFadeVolume * volFactor;
      [[NSNotificationCenter defaultCenter] postNotificationName:@"IDMusicSleepTimerFadeNotification" object:nil userInfo:@{ @"volume": @(volFactor) }];
    }
    if (s.hasListeners) {
      [s sendEventWithName:@"onSleepTimerTick" body:@{ @"remainingSeconds": @(rem), @"volumeFactor": @(volFactor) }];
    }
  });
  _sleepTimer = timer;
  dispatch_resume(timer);

  resolve(@{ @"ok": @YES, @"active": @YES, @"remainingSeconds": @(seconds), @"fadeOutSeconds": @(_sleepFadeOutSeconds) });
}

RCT_EXPORT_METHOD(cancelSleepTimer:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [self cancelSleepTimerInternal];
  [[NSNotificationCenter defaultCenter] postNotificationName:@"IDMusicSleepTimerFadeNotification" object:nil userInfo:@{ @"volume": @1.0 }];
  resolve(@{ @"ok": @YES, @"active": @NO });
}

RCT_EXPORT_METHOD(getSleepTimerStatus:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  double rem = _sleepTargetTimestamp > 0 ? MAX(0.0, _sleepTargetTimestamp - [[NSDate date] timeIntervalSince1970]) : 0.0;
  resolve(@{ @"active": @(rem > 0 && _sleepTimer != nil), @"remainingSeconds": @(rem) });
}

RCT_EXPORT_METHOD(getEngineState:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSMutableArray<NSNumber *> *gains = [NSMutableArray arrayWithCapacity:10];
  for (NSUInteger i = 0; i < 10; i++) [gains addObject:@(_eqNode.bands[i].gain)];
  resolve(@{
    @"eqEnabled": @(_eqEnabled),
    @"eqBands": gains,
    @"bassBoostDb": @(_bassBoostDb),
    @"pitchCents": @(_pitchCents),
    @"rate": @(_playbackRate),
    @"vocalReduction": @(_vocalReductionEnabled),
    @"loudnessGainDb": @(_loudnessGainDb),
    @"crossfadeSeconds": @(_crossfadeSeconds),
    @"levelMeterEnabled": @(_levelMeterEnabled),
    @"preloadedURL": _preloadedURL ?: @""
  });
}

@end
