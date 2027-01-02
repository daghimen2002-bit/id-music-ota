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
RCT_EXPORT_VIEW_PROPERTY(trackTitle, NSString);
RCT_EXPORT_VIEW_PROPERTY(trackArtist, NSString);
RCT_EXPORT_VIEW_PROPERTY(artworkURL, NSString);
RCT_EXPORT_VIEW_PROPERTY(onYTEvent, RCTBubblingEventBlock);

@end
