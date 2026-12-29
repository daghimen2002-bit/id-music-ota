#import "IDSpeechModule.h"
#import <Speech/Speech.h>
#import <AVFoundation/AVFoundation.h>

@interface IDSpeechModule ()
@property (nonatomic, strong) SFSpeechRecognizer *recognizer;
@property (nonatomic, strong) SFSpeechAudioBufferRecognitionRequest *request;
@property (nonatomic, strong) SFSpeechRecognitionTask *task;
@property (nonatomic, strong) AVAudioEngine *audioEngine;
@property (nonatomic, assign) BOOL hasListeners;
@end

@implementation IDSpeechModule

RCT_EXPORT_MODULE(IDSpeechModule);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

- (NSArray<NSString *> *)supportedEvents {
  return @[@"onSpeechPartial", @"onSpeechFinal", @"onSpeechError"];
}

- (void)startObserving { _hasListeners = YES; }
- (void)stopObserving { _hasListeners = NO; }

- (void)cleanupEngine {
  if (_audioEngine) {
    @try {
      [_audioEngine stop];
      [_audioEngine.inputNode removeTapOnBus:0];
    } @catch (NSException *ex) {}
    _audioEngine = nil;
  }
  [_request endAudio];
  _request = nil;
  [_task cancel];
  _task = nil;
}

- (void)invalidate {
  [self cleanupEngine];
  [super invalidate];
}

RCT_EXPORT_METHOD(isAvailable:(NSString *)localeId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSLocale *loc = (localeId.length > 0) ? [NSLocale localeWithLocaleIdentifier:localeId] : [NSLocale currentLocale];
  SFSpeechRecognizer *r = [[SFSpeechRecognizer alloc] initWithLocale:loc];
  resolve(@{ @"available": @(r != nil && r.isAvailable), @"locale": loc.localeIdentifier ?: @"" });
}

RCT_EXPORT_METHOD(requestPermission:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [SFSpeechRecognizer requestAuthorization:^(SFSpeechRecognizerAuthorizationStatus status) {
    [[AVAudioSession sharedInstance] requestRecordPermission:^(BOOL micGranted) {
      resolve(@{
        @"speechAuthorized": @(status == SFSpeechRecognizerAuthorizationStatusAuthorized),
        @"micAuthorized": @(micGranted),
        @"granted": @(status == SFSpeechRecognizerAuthorizationStatusAuthorized && micGranted)
      });
    }];
  }];
}

RCT_EXPORT_METHOD(startListening:(NSString *)localeId
                        resolver:(RCTPromiseResolveBlock)resolve
                        rejecter:(RCTPromiseRejectBlock)reject) {
  [SFSpeechRecognizer requestAuthorization:^(SFSpeechRecognizerAuthorizationStatus status) {
    if (status != SFSpeechRecognizerAuthorizationStatusAuthorized) {
      reject(@"SPEECH_DENIED", @"Speech recognition permission denied", nil);
      return;
    }
    [[AVAudioSession sharedInstance] requestRecordPermission:^(BOOL micGranted) {
      if (!micGranted) {
        reject(@"MIC_DENIED", @"Microphone permission denied", nil);
        return;
      }
      dispatch_async(dispatch_get_main_queue(), ^{
        [self cleanupEngine];
        NSLocale *loc = (localeId.length > 0) ? [NSLocale localeWithLocaleIdentifier:localeId] : [NSLocale localeWithLocaleIdentifier:@"ar-SA"];
        SFSpeechRecognizer *rec = [[SFSpeechRecognizer alloc] initWithLocale:loc];
        if (!rec || !rec.isAvailable) {
          rec = [[SFSpeechRecognizer alloc] initWithLocale:[NSLocale localeWithLocaleIdentifier:@"en-US"]];
        }
        if (!rec || !rec.isAvailable) {
          reject(@"UNAVAILABLE", @"Speech recognizer unavailable", nil);
          return;
        }
        self.recognizer = rec;

        NSError *err = nil;
        [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayAndRecord
                                         withOptions:AVAudioSessionCategoryOptionDefaultToSpeaker | AVAudioSessionCategoryOptionAllowBluetooth
                                               error:&err];
        [[AVAudioSession sharedInstance] setActive:YES error:nil];

        AVAudioEngine *engine = [[AVAudioEngine alloc] init];
        SFSpeechAudioBufferRecognitionRequest *req = [[SFSpeechAudioBufferRecognitionRequest alloc] init];
        req.shouldReportPartialResults = YES;
        self.request = req;
        self.audioEngine = engine;

        AVAudioInputNode *input = engine.inputNode;
        AVAudioFormat *fmt = [input outputFormatForBus:0];
        if (!fmt || fmt.sampleRate <= 0 || fmt.channelCount == 0) {
          [self cleanupEngine];
          reject(@"NO_INPUT", @"No audio input available", nil);
          return;
        }

        [input installTapOnBus:0 bufferSize:1024 format:fmt block:^(AVAudioPCMBuffer *buffer, AVAudioTime *when) {
          [req appendAudioPCMBuffer:buffer];
        }];

        __weak typeof(self) weakSelf = self;
        self.task = [rec recognitionTaskWithRequest:req resultHandler:^(SFSpeechRecognitionResult *result, NSError *error) {
          __strong typeof(weakSelf) s = weakSelf;
          if (!s) return;
          if (result) {
            NSString *text = result.bestTranscription.formattedString ?: @"";
            if (s.hasListeners) {
              [s sendEventWithName:result.isFinal ? @"onSpeechFinal" : @"onSpeechPartial"
                              body:@{ @"text": text, @"isFinal": @(result.isFinal) }];
            }
            if (result.isFinal) {
              [s cleanupEngine];
              [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayback error:nil];
            }
          } else if (error) {
            if (s.hasListeners) {
              [s sendEventWithName:@"onSpeechError" body:@{ @"error": error.localizedDescription ?: @"Speech error" }];
            }
            [s cleanupEngine];
            [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayback error:nil];
          }
        }];

        [engine prepare];
        if (![engine startAndReturnError:&err]) {
          [self cleanupEngine];
          reject(@"ENGINE_FAILED", err.localizedDescription ?: @"Could not start speech engine", err);
          return;
        }
        resolve(@{ @"ok": @YES, @"locale": rec.locale.localeIdentifier ?: @"" });
      });
    }];
  }];
}

RCT_EXPORT_METHOD(stopListening:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self cleanupEngine];
    [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayback error:nil];
    resolve(@{ @"ok": @YES });
  });
}

@end
