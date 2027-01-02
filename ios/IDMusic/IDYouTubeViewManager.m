#import "IDYouTubeViewManager.h"
#import "IDMusic-Swift.h"

@implementation IDYouTubeViewManager

RCT_EXPORT_MODULE(IDYouTubeView);

- (UIView *)view {
  return [[IDYouTubeView alloc] initWithFrame:CGRectZero];
}

RCT_EXPORT_VIEW_PROPERTY(videoId, NSString);
RCT_EXPORT_VIEW_PROPERTY(command, NSString);
RCT_EXPORT_VIEW_PROPERTY(customInjectedJS, NSString);
RCT_EXPORT_VIEW_PROPERTY(guardJSOverride, NSString);
RCT_EXPORT_VIEW_PROPERTY(trackTitle, NSString);
RCT_EXPORT_VIEW_PROPERTY(trackArtist, NSString);
RCT_EXPORT_VIEW_PROPERTY(artworkURL, NSString);
RCT_EXPORT_VIEW_PROPERTY(onYTEvent, RCTBubblingEventBlock);

@end

@interface IDYouTubeControl : NSObject <RCTBridgeModule>
@end

@implementation IDYouTubeControl

RCT_EXPORT_MODULE(IDYouTubeControl);

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

- (dispatch_queue_t)methodQueue {
  return dispatch_get_main_queue();
}

RCT_EXPORT_METHOD(play) {
  [[IDYouTubeView activeInstance] controlPlay];
}

RCT_EXPORT_METHOD(pause) {
  [[IDYouTubeView activeInstance] controlPause];
}

RCT_EXPORT_METHOD(togglePlayPause) {
  [[IDYouTubeView activeInstance] controlTogglePlayPause];
}

RCT_EXPORT_METHOD(seekBy:(double)seconds) {
  [[IDYouTubeView activeInstance] controlSeekBy:seconds];
}

RCT_EXPORT_METHOD(seekTo:(double)seconds) {
  [[IDYouTubeView activeInstance] controlSeekTo:seconds];
}

RCT_EXPORT_METHOD(stopAndRelinquish) {
  [[IDYouTubeView activeInstance] controlStopAndRelinquish];
}

@end
