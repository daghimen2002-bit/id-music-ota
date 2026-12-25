#import <React/RCTBridgeModule.h>

@interface IDOTAModule : NSObject <RCTBridgeModule>

/// Returns the active JS bundle URL: verified Documents/OTA/main.jsbundle if newer & valid, otherwise embedded bundle.
+ (NSURL *)activeBundleURL;

/// Embedded JS bundle version shipped inside the IPA.
+ (NSInteger)embeddedOTAVersion;

@end
