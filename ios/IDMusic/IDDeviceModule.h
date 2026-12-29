#import <React/RCTBridgeModule.h>
#import <UIKit/UIKit.h>

@interface IDDeviceModule : NSObject <RCTBridgeModule>

/// Consulted by AppDelegate supportedInterfaceOrientationsForWindow:.
+ (UIInterfaceOrientationMask)supportedInterfaceOrientationsForWindow:(UIWindow *)window;

/// Temporarily allow landscape while presenting full-screen video (AVPlayerViewController).
+ (void)setVideoFullScreenActive:(BOOL)active;

@end
