#import "IDAudioModule.h"
#import <AVFoundation/AVFoundation.h>
#import <MediaPlayer/MediaPlayer.h>
#import <AVKit/AVKit.h>
#import <CoreHaptics/CoreHaptics.h>
#import <CoreMedia/CoreMedia.h>
#import <UIKit/UIKit.h>

@interface IDAudioModule ()
@property (nonatomic, strong) AVPlayer *player;
@property (nonatomic, strong) id timeObserver;
@property (nonatomic, strong) id endObserver;
@property (nonatomic, strong) NSDictionary *currentMeta;
@property (nonatomic, strong) UIImage *cachedArtwork;
@property (nonatomic, copy) NSString *cachedArtworkURL;
@property (nonatomic, assign) BOOL isPlaying;
@property (nonatomic, assign) BOOL isBuffering;
@property (nonatomic, assign) float playbackRate;
@property (nonatomic, assign) BOOL hasListeners;
// CoreHaptics Music Haptics
@property (nonatomic, strong) CHHapticEngine *hapticEngine;
@property (nonatomic, assign) BOOL hapticsEnabled;
@property (nonatomic, assign) float hapticsIntensity;
@property (nonatomic, assign) double currentBPM;
@property (nonatomic, strong) NSTimer *beatTimer;
@property (nonatomic, assign) NSInteger beatCount;
@property (nonatomic, strong) NSArray<NSNumber *> *beatPeaks;
@property (nonatomic, assign) NSInteger lastPeakIdx;
@property (nonatomic, copy) NSString *analyzedTrackKey;
@end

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
    _player = [[AVPlayer alloc] init];
    _player.automaticallyWaitsToMinimizeStalling = YES;
    _playbackRate = 1.0f;
    _hapticsEnabled = YES;
    _hapticsIntensity = 0.8f;
    _currentBPM = 116.0;
    _lastPeakIdx = -1;
    [self setupAudioSession];
    [self setupRemoteCommands];
    [self observeSystemEvents];
    [self setupTimeObserver];
    [self setupHaptics];
  }
  return self;
}

- (void)setupAudioSession {
  AVAudioSession *session = [AVAudioSession sharedInstance];
  NSError *err = nil;
  [session setCategory:AVAudioSessionCategoryPlayback
                  mode:AVAudioSessionModeDefault
                policy:AVAudioSessionRouteSharingPolicyLongFormAudio
               options:0
                 error:&err];
  if (err) {
    [session setCategory:AVAudioSessionCategoryPlayback error:nil];
  }
  [session setActive:YES error:nil];
}

- (void)setupHaptics {
  if (![CHHapticEngine capabilitiesForHardware].supportsHaptics) return;
  NSError *err = nil;
  _hapticEngine = [[CHHapticEngine alloc] initAndReturnError:&err];
  if (_hapticEngine) {
    _hapticEngine.autoShutdownEnabled = YES;
    __weak typeof(self) weakSelf = self;
    _hapticEngine.resetHandler = ^{
      [weakSelf.hapticEngine startAndReturnError:nil];
    };
    [_hapticEngine startAndReturnError:nil];
  }
}

- (void)observeSystemEvents {
  NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
  [nc addObserver:self selector:@selector(handleInterruption:) name:AVAudioSessionInterruptionNotification object:nil];
  [nc addObserver:self selector:@selector(handleRouteChange:) name:AVAudioSessionRouteChangeNotification object:nil];
}

- (void)handleInterruption:(NSNotification *)note {
  NSNumber *typeNum = note.userInfo[AVAudioSessionInterruptionTypeKey];
  if (!typeNum) return;
  AVAudioSessionInterruptionType type = (AVAudioSessionInterruptionType)typeNum.unsignedIntegerValue;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (type == AVAudioSessionInterruptionTypeBegan) {
      [self pauseInternal];
    } else if (type == AVAudioSessionInterruptionTypeEnded) {
      NSNumber *optsNum = note.userInfo[AVAudioSessionInterruptionOptionKey];
      if (optsNum && (optsNum.unsignedIntegerValue & AVAudioSessionInterruptionOptionShouldResume)) {
        [self resumeInternal];
      }
    }
  });
}

- (void)handleRouteChange:(NSNotification *)note {
  NSNumber *reasonNum = note.userInfo[AVAudioSessionRouteChangeReasonKey];
  if (reasonNum && reasonNum.unsignedIntegerValue == AVAudioSessionRouteChangeReasonOldDeviceUnavailable) {
    dispatch_async(dispatch_get_main_queue(), ^{
      [self pauseInternal];
    });
  }
}

- (void)setupRemoteCommands {
  MPRemoteCommandCenter *cc = [MPRemoteCommandCenter sharedCommandCenter];
  __weak typeof(self) weakSelf = self;

  cc.playCommand.enabled = YES;
  [cc.playCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    [weakSelf resumeInternal];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  cc.pauseCommand.enabled = YES;
  [cc.pauseCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    [weakSelf pauseInternal];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  cc.togglePlayPauseCommand.enabled = YES;
  [cc.togglePlayPauseCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    if (weakSelf.isPlaying) { [weakSelf pauseInternal]; } else { [weakSelf resumeInternal]; }
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  cc.nextTrackCommand.enabled = YES;
  [cc.nextTrackCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    if (weakSelf.hasListeners) [weakSelf sendEventWithName:@"onRemoteCommand" body:@{ @"command": @"next" }];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  cc.previousTrackCommand.enabled = YES;
  [cc.previousTrackCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    if (weakSelf.hasListeners) [weakSelf sendEventWithName:@"onRemoteCommand" body:@{ @"command": @"prev" }];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
  cc.changePlaybackPositionCommand.enabled = YES;
  [cc.changePlaybackPositionCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *e) {
    MPChangePlaybackPositionCommandEvent *pe = (MPChangePlaybackPositionCommandEvent *)e;
    [weakSelf seekInternal:pe.positionTime];
    return MPRemoteCommandHandlerStatusSuccess;
  }];
}

- (void)setupTimeObserver {
  __weak typeof(self) weakSelf = self;
  CMTime interval = CMTimeMakeWithSeconds(0.15, 600);
  _timeObserver = [_player addPeriodicTimeObserverForInterval:interval queue:dispatch_get_main_queue() usingBlock:^(CMTime time) {
    __strong typeof(weakSelf) s = weakSelf;
    if (!s || !s.currentMeta) return;
    double cur = CMTimeGetSeconds(time);
    double dur = CMTimeGetSeconds(s.player.currentItem.duration);
    if (!isfinite(cur) || cur < 0) cur = 0;
    if (!isfinite(dur) || dur < 0) dur = [s.currentMeta[@"duration"] doubleValue];
    BOOL buff = (s.player.timeControlStatus == AVPlayerTimeControlStatusWaitingToPlayAtSpecifiedRate);
    s.isBuffering = buff;
    if (s.isPlaying && s.hapticsEnabled) {
      [s tickHapticsAtTime:cur];
    }
    if (s.hasListeners) {
      [s sendEventWithName:@"onPlaybackState" body:@{
        @"isPlaying": @(s.isPlaying),
        @"isBuffering": @(buff),
        @"currentTime": @(cur),
        @"duration": @(dur)
      }];
    }
  }];
}

- (void)updateNowPlaying {
  if (!_currentMeta) {
    [MPNowPlayingInfoCenter defaultCenter].nowPlayingInfo = nil;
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
    MPMediaItemPropertyPlaybackDuration: @(dur)
  } mutableCopy];
  if (_cachedArtwork) {
    UIImage *img = _cachedArtwork;
    info[MPMediaItemPropertyArtwork] = [[MPMediaItemArtwork alloc] initWithBoundsSize:img.size requestHandler:^UIImage *(CGSize size) {
      return img;
    }];
  }
  [MPNowPlayingInfoCenter defaultCenter].nowPlayingInfo = info;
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

// MARK: - CoreHaptics Music Haptics
- (void)stopBeatTimer {
  [_beatTimer invalidate];
  _beatTimer = nil;
}

- (void)startBeatTimer {
  [self stopBeatTimer];
  if (!_hapticsEnabled || !_hapticEngine || !_isPlaying) return;
  double bpm = (_currentBPM >= 60 && _currentBPM <= 200) ? _currentBPM : 116.0;
  double interval = MAX(0.30, MIN(1.05, 60.0 / bpm));
  __weak typeof(self) weakSelf = self;
  _beatTimer = [NSTimer scheduledTimerWithTimeInterval:interval repeats:YES block:^(NSTimer *t) {
    if (!weakSelf.isPlaying || !weakSelf.hapticsEnabled) {
      [weakSelf stopBeatTimer];
      return;
    }
    weakSelf.beatCount += 1;
    [weakSelf fireHapticPulse:(weakSelf.beatCount % 4 == 1)];
  }];
}

- (void)tickHapticsAtTime:(double)cur {
  if (_beatPeaks.count > 0) {
    [self stopBeatTimer];
    for (NSInteger i = 0; i < (NSInteger)_beatPeaks.count; i++) {
      double pk = _beatPeaks[i].doubleValue;
      if (pk >= cur - 0.10 && pk <= cur + 0.16) {
        if (i != _lastPeakIdx) {
          _lastPeakIdx = i;
          [self fireHapticPulse:(i % 2 == 0)];
        }
        break;
      }
    }
  } else if (!_beatTimer) {
    [self startBeatTimer];
  }
}

- (void)fireHapticPulse:(BOOL)strong {
  if (!_hapticEngine || !_hapticsEnabled) return;
  float level = (strong ? 0.85f : 0.45f) * _hapticsIntensity;
  float sharp = strong ? 0.65f : 0.30f;
  CHHapticEvent *ev = [[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticTransient
                                                    parameters:@[
    [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:level],
    [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:sharp]
                                                    ]
                                                  relativeTime:0];
  NSMutableArray *events = [@[ev] mutableCopy];
  if (strong) {
    CHHapticEvent *decay = [[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticContinuous
                                                         parameters:@[
      [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:level * 0.42f],
      [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:0.15f]
                                                         ]
                                                       relativeTime:0.02
                                                           duration:0.08];
    [events addObject:decay];
  }
  [_hapticEngine startAndReturnError:nil];
  CHHapticPattern *pat = [[CHHapticPattern alloc] initWithEvents:events parameters:@[] error:nil];
  if (!pat) return;
  id<CHHapticPatternPlayer> pl = [_hapticEngine createPlayerWithPattern:pat error:nil];
  [pl startAtTime:0 error:nil];
}

- (void)analyzeLocalBeatPeaks:(NSURL *)fileURL trackKey:(NSString *)key {
  if (!_hapticEngine || !fileURL.isFileURL) return;
  __weak typeof(self) weakSelf = self;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:fileURL options:nil];
    AVAssetTrack *track = [[asset tracksWithMediaType:AVMediaTypeAudio] firstObject];
    if (!track) return;
    NSError *err = nil;
    AVAssetReader *reader = [[AVAssetReader alloc] initWithAsset:asset error:&err];
    if (!reader) return;
    NSDictionary *settings = @{
      AVFormatIDKey: @(kAudioFormatLinearPCM),
      AVLinearPCMBitDepthKey: @16,
      AVLinearPCMIsFloatKey: @NO,
      AVLinearPCMIsBigEndianKey: @NO,
      AVLinearPCMIsNonInterleaved: @NO,
      AVSampleRateKey: @11025,
      AVNumberOfChannelsKey: @1
    };
    AVAssetReaderTrackOutput *out = [[AVAssetReaderTrackOutput alloc] initWithTrack:track outputSettings:settings];
    if (![reader canAddOutput:out]) return;
    [reader addOutput:out];
    if (![reader startReading]) return;

    const int win = 1102;
    NSMutableArray<NSNumber *> *energies = [NSMutableArray array];
    NSMutableData *acc = [NSMutableData data];
    int totalSamples = 0;
    const int maxSamples = 11025 * 300;
    while (reader.status == AVAssetReaderStatusReading && totalSamples < maxSamples) {
      CMSampleBufferRef sb = [out copyNextSampleBuffer];
      if (!sb) break;
      CMBlockBufferRef bb = CMSampleBufferGetDataBuffer(sb);
      if (bb) {
        size_t len = CMBlockBufferGetDataLength(bb);
        NSMutableData *chunk = [NSMutableData dataWithLength:len];
        CMBlockBufferCopyDataBytes(bb, 0, len, chunk.mutableBytes);
        [acc appendData:chunk];
        totalSamples += (int)(len / 2);
        while (acc.length >= win * 2) {
          const int16_t *samples = (const int16_t *)acc.bytes;
          double sum = 0;
          for (int i = 0; i < win; i++) {
            double v = samples[i] / 32768.0;
            sum += v * v;
          }
          [energies addObject:@(sqrt(sum / win))];
          [acc replaceBytesInRange:NSMakeRange(0, win * 2) withBytes:NULL length:0];
        }
      }
      CFRelease(sb);
    }

    NSMutableArray<NSNumber *> *peaks = [NSMutableArray array];
    double lastT = -1.0;
    for (NSInteger i = 7; i < (NSInteger)energies.count - 7; i++) {
      double cur = energies[i].doubleValue;
      if (cur < 0.06) continue;
      double sum = 0;
      for (NSInteger j = i - 7; j <= i + 7; j++) sum += energies[j].doubleValue;
      double avg = sum / 15.0;
      double t = i * (win / 11025.0);
      if (cur >= energies[i - 1].doubleValue && cur >= energies[i + 1].doubleValue && cur > avg * 1.28 && (t - lastT) >= 0.28) {
        [peaks addObject:@(t)];
        lastT = t;
      }
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      if ([weakSelf.analyzedTrackKey isEqualToString:key]) {
        weakSelf.beatPeaks = peaks;
      }
    });
  });
}

// MARK: - Internal Controls
- (void)pauseInternal {
  [_player pause];
  _isPlaying = NO;
  [self stopBeatTimer];
  [self updateNowPlaying];
}

- (void)resumeInternal {
  [[AVAudioSession sharedInstance] setActive:YES error:nil];
  [_player playImmediatelyAtRate:_playbackRate];
  _isPlaying = YES;
  [self updateNowPlaying];
}

- (void)seekInternal:(double)seconds {
  if (seconds < 0) seconds = 0;
  CMTime t = CMTimeMakeWithSeconds(seconds, 600);
  __weak typeof(self) weakSelf = self;
  [_player seekToTime:t toleranceBefore:kCMTimeZero toleranceAfter:kCMTimeZero completionHandler:^(BOOL finished) {
    dispatch_async(dispatch_get_main_queue(), ^{
      weakSelf.lastPeakIdx = -1;
      [weakSelf updateNowPlaying];
    });
  }];
}

// MARK: - Exported JS Methods
RCT_EXPORT_METHOD(play:(NSString *)urlStr meta:(NSDictionary *)meta) {
  dispatch_async(dispatch_get_main_queue(), ^{
    NSURL *url = nil;
    if ([urlStr hasPrefix:@"/"]) {
      url = [NSURL fileURLWithPath:urlStr];
    } else {
      url = [NSURL URLWithString:urlStr ?: @""];
    }
    if (!url) return;

    if (self->_endObserver) {
      [[NSNotificationCenter defaultCenter] removeObserver:self->_endObserver];
    }

    self->_currentMeta = meta ?: @{};
    self->_beatPeaks = @[];
    self->_lastPeakIdx = -1;
    NSString *key = meta[@"id"] ?: urlStr;
    self->_analyzedTrackKey = key;
    double bpm = [meta[@"bpm"] doubleValue];
    self->_currentBPM = (bpm >= 60 && bpm <= 200) ? bpm : 116.0;

    AVPlayerItem *item = [AVPlayerItem playerItemWithURL:url];
    __weak typeof(self) weakSelf = self;
    self->_endObserver = [[NSNotificationCenter defaultCenter]
      addObserverForName:AVPlayerItemDidPlayToEndTimeNotification
                  object:item
                   queue:[NSOperationQueue mainQueue]
              usingBlock:^(NSNotification *n) {
      if (weakSelf.hasListeners) {
        [weakSelf sendEventWithName:@"onTrackEnded" body:@{}];
      }
    }];

    [[AVAudioSession sharedInstance] setActive:YES error:nil];
    [self->_player replaceCurrentItemWithPlayerItem:item];
    [self->_player playImmediatelyAtRate:self->_playbackRate];
    self->_isPlaying = YES;
    [self loadArtworkForMeta:self->_currentMeta];
    [self updateNowPlaying];
    if (url.isFileURL && self->_hapticsEnabled) {
      [self analyzeLocalBeatPeaks:url trackKey:key];
    }
  });
}

RCT_EXPORT_METHOD(pause) { dispatch_async(dispatch_get_main_queue(), ^{ [self pauseInternal]; }); }
RCT_EXPORT_METHOD(resume) { dispatch_async(dispatch_get_main_queue(), ^{ [self resumeInternal]; }); }
RCT_EXPORT_METHOD(seek:(double)seconds) { dispatch_async(dispatch_get_main_queue(), ^{ [self seekInternal:seconds]; }); }
RCT_EXPORT_METHOD(setRate:(double)rate) {
  dispatch_async(dispatch_get_main_queue(), ^{
    self->_playbackRate = (float)rate;
    if (self->_isPlaying) self->_player.rate = (float)rate;
    [self updateNowPlaying];
  });
}
RCT_EXPORT_METHOD(setHaptics:(BOOL)enabled intensity:(double)intensity) {
  dispatch_async(dispatch_get_main_queue(), ^{
    self->_hapticsEnabled = enabled;
    self->_hapticsIntensity = (float)MAX(0.2, MIN(1.0, intensity));
    if (!enabled) [self stopBeatTimer];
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
