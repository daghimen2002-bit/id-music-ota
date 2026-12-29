#import "AppDelegate.h"
#import "IDOTAModule.h"
#import "IDIncomingMediaModule.h"
#import "IDBackgroundDownloadModule.h"
#import "IDDeviceModule.h"
#import <React/RCTBundleURLProvider.h>
#import <React/RCTLinkingManager.h>
#import <CoreSpotlight/CoreSpotlight.h>

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions
{
  self.moduleName = @"IDMusic";
  self.initialProps = @{};

  // Capture cold-start incoming file or deep link if launched via Open-In / URL
  NSURL *launchURL = launchOptions[UIApplicationLaunchOptionsURLKey];
  if ([launchURL isKindOfClass:[NSURL class]]) {
    [IDIncomingMediaModule handleIncomingURL:launchURL];
  }

  return [super application:application didFinishLaunchingWithOptions:launchOptions];
}

- (NSURL *)sourceURLForBridge:(RCTBridge *)bridge
{
  return [self bundleURL];
}

- (NSURL *)bundleURL
{
#if DEBUG
  return [[RCTBundleURLProvider sharedSettings] jsBundleURLForBundleRoot:@"index"];
#else
  return [IDOTAModule activeBundleURL];
#endif
}

- (BOOL)application:(UIApplication *)app
            openURL:(NSURL *)url
            options:(NSDictionary<UIApplicationOpenURLOptionsKey, id> *)options
{
  if (url) {
    [IDIncomingMediaModule handleIncomingURL:url];
  }
  BOOL handled = [RCTLinkingManager application:app openURL:url options:options];
  return handled || (url != nil);
}

- (BOOL)application:(UIApplication *)application
continueUserActivity:(NSUserActivity *)userActivity
 restorationHandler:(void (^)(NSArray<id<UIUserActivityRestoring>> * _Nullable))restorationHandler
{
  if ([userActivity.activityType isEqualToString:CSSearchableItemActionType]) {
    NSString *trackId = userActivity.userInfo[CSSearchableItemActivityIdentifier];
    if ([trackId isKindOfClass:[NSString class]] && trackId.length > 0) {
      NSURL *deepLink = [NSURL URLWithString:[NSString stringWithFormat:@"idmusic://spotlight/%@",
                                              [trackId stringByAddingPercentEncodingWithAllowedCharacters:[NSCharacterSet URLPathAllowedCharacterSet]]]];
      if (deepLink) {
        [IDIncomingMediaModule handleIncomingURL:deepLink];
      }
      return YES;
    }
  }
  return [RCTLinkingManager application:application
                       continueUserActivity:userActivity
                         restorationHandler:restorationHandler];
}

- (UIInterfaceOrientationMask)application:(UIApplication *)application
  supportedInterfaceOrientationsForWindow:(UIWindow *)window
{
  return [IDDeviceModule supportedInterfaceOrientationsForWindow:window];
}

- (void)application:(UIApplication *)application
handleEventsForBackgroundURLSession:(NSString *)identifier
  completionHandler:(void (^)(void))completionHandler
{
  [IDBackgroundDownloadModule handleEventsForBackgroundURLSession:identifier
                                                completionHandler:completionHandler];
}

@end
