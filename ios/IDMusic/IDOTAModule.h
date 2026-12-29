#import <React/RCTBridgeModule.h>

@interface IDOTAModule : NSObject <RCTBridgeModule>

/// Returns the active JS bundle URL: verified Documents/OTA/main.jsbundle if newer, channel-matched, & healthy/first-boot pending; otherwise automatically rolls back to last known good or embedded bundle.
+ (NSURL *)activeBundleURL;

/// Embedded JS bundle version shipped inside the IPA.
+ (NSInteger)embeddedOTAVersion;

/// OTA channel identifier for this binary (e.g. @"v3").
+ (NSString *)otaChannel;

@end
