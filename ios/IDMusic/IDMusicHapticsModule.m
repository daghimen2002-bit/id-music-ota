#import <React/RCTBridgeModule.h>

// Objective-C bridge for the Swift CoreHaptics engine (IDMusicHapticsSwift.swift).
@interface RCT_EXTERN_REMAP_MODULE(IDMusicHaptics, IDMusicHaptics, NSObject)

RCT_EXTERN_METHOD(prepare:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(isSupported:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(playBeat:(double)intensity sharpness:(double)sharpness)
RCT_EXTERN_METHOD(playRhythm:(double)bpm durationSec:(double)durationSec intensity:(double)intensity sharpness:(double)sharpness)
RCT_EXTERN_METHOD(playContinuous:(double)intensity sharpness:(double)sharpness durationSec:(double)durationSec)
RCT_EXTERN_METHOD(stop)

@end
