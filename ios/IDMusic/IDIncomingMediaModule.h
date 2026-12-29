#import <React/RCTEventEmitter.h>

@interface IDIncomingMediaModule : RCTEventEmitter

/// Called by AppDelegate openURL / launchOptions / Spotlight deep links.
+ (void)handleIncomingURL:(NSURL *)url;

@end
