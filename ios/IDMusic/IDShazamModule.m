#import "IDShazamModule.h"
#import <AVFoundation/AVFoundation.h>
#import <ShazamKit/ShazamKit.h>

API_AVAILABLE(ios(15.0))
@interface IDShazamSessionHelper : NSObject <SHSessionDelegate>
@property (nonatomic, strong) SHSession *session;
@property (nonatomic, copy) void (^completion)(NSDictionary *result);
@property (nonatomic, assign) BOOL finished;
@property (nonatomic, strong) dispatch_source_t timeoutTimer;
@end

@implementation IDShazamSessionHelper

- (void)finishWithResult:(NSDictionary *)res {
  @synchronized (self) {
    if (self.finished) return;
    self.finished = YES;
  }
  if (self.timeoutTimer) {
    dispatch_source_cancel(self.timeoutTimer);
    self.timeoutTimer = nil;
  }
  void (^cb)(NSDictionary *) = self.completion;
  self.completion = nil;
  if (cb) cb(res);
}

- (void)session:(SHSession *)session didFindMatch:(SHMatch *)match {
  SHMatchedMediaItem *item = match.mediaItems.firstObject;
  if (!item) {
    [self finishWithResult:@{ @"matched": @NO, @"errorCode": @"NO_MATCH", @"errorMessage": @"No matching song found" }];
    return;
  }
  [self finishWithResult:@{
    @"matched": @YES,
    @"title": item.title ?: @"",
    @"artist": item.artist ?: @"",
    @"subtitle": item.subtitle ?: @"",
    @"artworkUrl": item.artworkURL.absoluteString ?: @"",
    @"isrc": item.isrc ?: @"",
    @"shazamID": item.shazamID ?: @"",
    @"appleMusicURL": item.appleMusicURL.absoluteString ?: @"",
    @"webURL": item.webURL.absoluteString ?: @"",
    @"genres": item.genres ?: @[],
    @"matchOffset": @(item.matchOffset)
  }];
}

- (void)session:(SHSession *)session didNotFindMatchForSignature:(SHSignature *)signature error:(NSError *)error {
  NSString *code = @"NO_MATCH";
  NSString *msg = error.localizedDescription ?: @"No match found";
  if (error) {
    if ([error.domain isEqualToString:SHErrorDomain]) {
      code = [NSString stringWithFormat:@"SHAZAM_%ld", (long)error.code];
    } else {
      code = [NSString stringWithFormat:@"ERR_%ld", (long)error.code];
    }
  }
  [self finishWithResult:@{
    @"matched": @NO,
    @"title": @"",
    @"artist": @"",
    @"artworkUrl": @"",
    @"isrc": @"",
    @"errorCode": code,
    @"errorMessage": msg
  }];
}

@end

@interface IDShazamModule ()
@property (nonatomic, strong) id activeHelper;
@property (nonatomic, strong) AVAudioEngine *micEngine;
@end

@implementation IDShazamModule

RCT_EXPORT_MODULE(IDShazamModule);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

+ (NSString *)normalizePath:(NSString *)raw {
  if (![raw isKindOfClass:[NSString class]] || raw.length == 0) return nil;
  if ([raw hasPrefix:@"file://"]) return [NSURL URLWithString:raw].path;
  return raw;
}

- (void)stopMicEngine {
  if (_micEngine) {
    @try {
      [_micEngine.inputNode removeTapOnBus:0];
      [_micEngine stop];
    } @catch (NSException *ex) {}
    _micEngine = nil;
  }
}

RCT_EXPORT_METHOD(recognizeFile:(NSString *)rawPath
                  offsetSeconds:(double)offsetSeconds
                durationSeconds:(double)durationSeconds
                       resolver:(RCTPromiseResolveBlock)resolve
                       rejecter:(RCTPromiseRejectBlock)reject) {
  if (@available(iOS 15.0, *)) {
    if (!NSClassFromString(@"SHSession") || !NSClassFromString(@"SHSignatureGenerator")) {
      resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"SHAZAM_UNAVAILABLE", @"errorMessage": @"ShazamKit framework unavailable" });
      return;
    }
    NSString *path = [IDShazamModule normalizePath:rawPath];
    if (!path || ![[NSFileManager defaultManager] fileExistsAtPath:path]) {
      resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"FILE_NOT_FOUND", @"errorMessage": @"Audio file does not exist" });
      return;
    }

    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      @try {
        NSURL *fileURL = [NSURL fileURLWithPath:path];
        AVURLAsset *asset = [AVURLAsset URLAssetWithURL:fileURL options:@{ AVURLAssetPreferPreciseDurationAndTimingKey: @YES }];
        AVAssetTrack *audioTrack = [[asset tracksWithMediaType:AVMediaTypeAudio] firstObject];
        if (!audioTrack) {
          resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"NO_AUDIO_TRACK", @"errorMessage": @"No audio track in file" });
          return;
        }

        double totalDur = CMTimeGetSeconds(asset.duration);
        double start = MAX(0.0, offsetSeconds);
        double dur = (durationSeconds > 0) ? MIN(12.0, MAX(3.0, durationSeconds)) : 8.0;
        if (isfinite(totalDur) && totalDur > 0 && start >= totalDur - 1.0) {
          start = MAX(0.0, totalDur * 0.25);
        }

        NSError *readerErr = nil;
        AVAssetReader *reader = [[AVAssetReader alloc] initWithAsset:asset error:&readerErr];
        if (!reader || readerErr) {
          resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"READER_ERROR", @"errorMessage": readerErr.localizedDescription ?: @"Could not open audio reader" });
          return;
        }
        reader.timeRange = CMTimeRangeMake(CMTimeMakeWithSeconds(start, 44100), CMTimeMakeWithSeconds(dur, 44100));

        const double sr = 44100.0;
        NSDictionary *pcmSettings = @{
          AVFormatIDKey: @(kAudioFormatLinearPCM),
          AVLinearPCMBitDepthKey: @32,
          AVLinearPCMIsFloatKey: @YES,
          AVLinearPCMIsBigEndianKey: @NO,
          AVLinearPCMIsNonInterleaved: @NO,
          AVSampleRateKey: @(sr),
          AVNumberOfChannelsKey: @1
        };
        AVAssetReaderTrackOutput *output = [[AVAssetReaderTrackOutput alloc] initWithTrack:audioTrack outputSettings:pcmSettings];
        if (![reader canAddOutput:output]) {
          resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"OUTPUT_ERROR", @"errorMessage": @"Cannot read PCM from file" });
          return;
        }
        [reader addOutput:output];
        if (![reader startReading]) {
          resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"START_READ_ERROR", @"errorMessage": @"Could not start reading audio" });
          return;
        }

        AVAudioFormat *fmt = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:sr channels:1];
        SHSignatureGenerator *gen = [[SHSignatureGenerator alloc] init];
        AVAudioFramePosition framePos = 0;

        while (reader.status == AVAssetReaderStatusReading) {
          CMSampleBufferRef sb = [output copyNextSampleBuffer];
          if (!sb) break;
          CMBlockBufferRef bb = CMSampleBufferGetDataBuffer(sb);
          if (bb) {
            size_t len = CMBlockBufferGetDataLength(bb);
            AVAudioFrameCount frames = (AVAudioFrameCount)(len / sizeof(float));
            if (frames > 0) {
              AVAudioPCMBuffer *pcm = [[AVAudioPCMBuffer alloc] initWithPCMFormat:fmt frameCapacity:frames];
              pcm.frameLength = frames;
              CMBlockBufferCopyDataBytes(bb, 0, frames * sizeof(float), pcm.floatChannelData[0]);
              AVAudioTime *atTime = [AVAudioTime timeWithSampleTime:framePos atRate:sr];
              NSError *appErr = nil;
              [gen appendBuffer:pcm atTime:atTime error:&appErr];
              framePos += frames;
            }
          }
          CFRelease(sb);
        }

        SHSignature *sig = [gen signature];
        if (!sig || sig.duration < 1.0) {
          resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"SIGNATURE_TOO_SHORT", @"errorMessage": @"Could not generate audio fingerprint" });
          return;
        }

        IDShazamSessionHelper *helper = [[IDShazamSessionHelper alloc] init];
        SHSession *session = [[SHSession alloc] init];
        session.delegate = helper;
        helper.session = session;
        self.activeHelper = helper;

        __weak typeof(self) weakSelf = self;
        helper.completion = ^(NSDictionary *res) {
          weakSelf.activeHelper = nil;
          resolve(res);
        };

        dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_global_queue(QOS_CLASS_UTILITY, 0));
        dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(12.0 * NSEC_PER_SEC)), DISPATCH_TIME_FOREVER, (int64_t)(0.5 * NSEC_PER_SEC));
        dispatch_source_set_event_handler(timer, ^{
          [helper finishWithResult:@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"TIMEOUT", @"errorMessage": @"Shazam recognition timed out" }];
        });
        helper.timeoutTimer = timer;
        dispatch_resume(timer);

        [session matchSignature:sig];
      } @catch (NSException *ex) {
        resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"EXCEPTION", @"errorMessage": ex.reason ?: @"ShazamKit exception" });
      }
    });
  } else {
    resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"IOS_VERSION", @"errorMessage": @"Requires iOS 15+" });
  }
}

RCT_EXPORT_METHOD(recognizeMic:(double)durationSeconds
                      resolver:(RCTPromiseResolveBlock)resolve
                      rejecter:(RCTPromiseRejectBlock)reject) {
  if (@available(iOS 15.0, *)) {
    if (!NSClassFromString(@"SHSession")) {
      resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"SHAZAM_UNAVAILABLE", @"errorMessage": @"ShazamKit unavailable" });
      return;
    }
    [[AVAudioSession sharedInstance] requestRecordPermission:^(BOOL granted) {
      if (!granted) {
        resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"MIC_DENIED", @"errorMessage": @"Microphone permission denied" });
        return;
      }
      dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        @try {
          [self stopMicEngine];
          NSError *sessErr = nil;
          [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayAndRecord
                                           withOptions:AVAudioSessionCategoryOptionDefaultToSpeaker | AVAudioSessionCategoryOptionAllowBluetooth
                                                 error:&sessErr];
          [[AVAudioSession sharedInstance] setActive:YES error:nil];

          AVAudioEngine *engine = [[AVAudioEngine alloc] init];
          AVAudioInputNode *input = engine.inputNode;
          AVAudioFormat *format = [input outputFormatForBus:0];
          if (!format || format.sampleRate <= 0 || format.channelCount == 0) {
            resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"NO_MIC_INPUT", @"errorMessage": @"No microphone input format available" });
            return;
          }

          IDShazamSessionHelper *helper = [[IDShazamSessionHelper alloc] init];
          SHSession *session = [[SHSession alloc] init];
          session.delegate = helper;
          helper.session = session;
          self.activeHelper = helper;
          self.micEngine = engine;

          __weak typeof(self) weakSelf = self;
          helper.completion = ^(NSDictionary *res) {
            [weakSelf stopMicEngine];
            // Restore playback audio session cleanly
            [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayback error:nil];
            weakSelf.activeHelper = nil;
            resolve(res);
          };

          [input installTapOnBus:0 bufferSize:2048 format:format block:^(AVAudioPCMBuffer *buffer, AVAudioTime *when) {
            [session matchStreamingBuffer:buffer atTime:when];
          }];

          NSError *startErr = nil;
          if (![engine startAndReturnError:&startErr]) {
            [helper finishWithResult:@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"ENGINE_START_FAILED", @"errorMessage": startErr.localizedDescription ?: @"Could not start microphone engine" }];
            return;
          }

          double dur = (durationSeconds > 0) ? MIN(20.0, MAX(4.0, durationSeconds)) : 10.0;
          dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_global_queue(QOS_CLASS_UTILITY, 0));
          dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(dur * NSEC_PER_SEC)), DISPATCH_TIME_FOREVER, (int64_t)(0.5 * NSEC_PER_SEC));
          dispatch_source_set_event_handler(timer, ^{
            [helper finishWithResult:@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"TIMEOUT", @"errorMessage": @"No match detected within time limit" }];
          });
          helper.timeoutTimer = timer;
          dispatch_resume(timer);
        } @catch (NSException *ex) {
          [self stopMicEngine];
          resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"EXCEPTION", @"errorMessage": ex.reason ?: @"Shazam mic exception" });
        }
      });
    }];
  } else {
    resolve(@{ @"matched": @NO, @"title": @"", @"artist": @"", @"artworkUrl": @"", @"isrc": @"", @"errorCode": @"IOS_VERSION", @"errorMessage": @"Requires iOS 15+" });
  }
}

@end
