#import <React/RCTEventEmitter.h>

@interface IDBackgroundDownloadModule : RCTEventEmitter

/// Called from AppDelegate when iOS wakes the app for completed background downloads.
+ (void)handleEventsForBackgroundURLSession:(NSString *)identifier
                          completionHandler:(void (^)(void))completionHandler;

@end
