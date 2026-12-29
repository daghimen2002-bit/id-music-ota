#import "IDDeviceModule.h"
#import <LocalAuthentication/LocalAuthentication.h>
#import <SafariServices/SafariServices.h>
#import <AVKit/AVKit.h>

static NSString *gOrientationMode = @"portrait"; // portrait | landscape | landscapeLeft | landscapeRight | auto
static BOOL gVideoFullScreenActive = NO;

@implementation IDDeviceModule

RCT_EXPORT_MODULE(IDDeviceModule);

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

+ (void)setVideoFullScreenActive:(BOOL)active {
  gVideoFullScreenActive = active;
}

+ (UIViewController *)topViewController {
  UIWindow *keyWin = nil;
  for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
    if ([s isKindOfClass:[UIWindowScene class]]) {
      for (UIWindow *w in ((UIWindowScene *)s).windows) {
        if (w.isKeyWindow) { keyWin = w; break; }
      }
    }
    if (keyWin) break;
  }
  UIViewController *vc = keyWin.rootViewController;
  while (vc.presentedViewController) vc = vc.presentedViewController;
  return vc;
}

+ (UIInterfaceOrientationMask)supportedInterfaceOrientationsForWindow:(UIWindow *)window {
  if (gVideoFullScreenActive) {
    return UIInterfaceOrientationMaskAllButUpsideDown;
  }
  UIViewController *top = [self topViewController];
  if ([top isKindOfClass:[AVPlayerViewController class]]) {
    return UIInterfaceOrientationMaskAllButUpsideDown;
  }
  if ([gOrientationMode isEqualToString:@"auto"]) {
    return ([UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPad)
      ? UIInterfaceOrientationMaskAll
      : UIInterfaceOrientationMaskAllButUpsideDown;
  }
  if ([gOrientationMode isEqualToString:@"landscape"]) {
    return UIInterfaceOrientationMaskLandscape;
  }
  if ([gOrientationMode isEqualToString:@"landscapeLeft"]) {
    return UIInterfaceOrientationMaskLandscapeLeft;
  }
  if ([gOrientationMode isEqualToString:@"landscapeRight"]) {
    return UIInterfaceOrientationMaskLandscapeRight;
  }
  // Default: iPad allows all orientations; iPhone stays portrait unless unlocked
  if ([UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPad) {
    return UIInterfaceOrientationMaskAll;
  }
  return UIInterfaceOrientationMaskPortrait;
}

RCT_EXPORT_METHOD(setOrientationLock:(NSString *)mode
                            resolver:(RCTPromiseResolveBlock)resolve
                            rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    NSString *m = ([mode isKindOfClass:[NSString class]] && mode.length > 0) ? mode : @"portrait";
    gOrientationMode = m;
    if (@available(iOS 16.0, *)) {
      UIInterfaceOrientationMask mask = [IDDeviceModule supportedInterfaceOrientationsForWindow:nil];
      for (UIScene *scene in [UIApplication sharedApplication].connectedScenes) {
        if ([scene isKindOfClass:[UIWindowScene class]]) {
          UIWindowScene *ws = (UIWindowScene *)scene;
          UIWindowSceneGeometryPreferencesIOS *prefs = [[UIWindowSceneGeometryPreferencesIOS alloc] initWithInterfaceOrientations:mask];
          [ws requestGeometryUpdateWithPreferences:prefs errorHandler:^(NSError *error) {}];
          [ws.keyWindow.rootViewController setNeedsUpdateOfSupportedInterfaceOrientations];
        }
      }
    } else {
      [UIViewController attemptRotationToDeviceOrientation];
    }
    resolve(@{ @"ok": @YES, @"mode": gOrientationMode });
  });
}

RCT_EXPORT_METHOD(getOrientationLock:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  resolve(gOrientationMode ?: @"portrait");
}

RCT_EXPORT_METHOD(getBrightness:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    resolve(@([UIScreen mainScreen].brightness));
  });
}

RCT_EXPORT_METHOD(setBrightness:(double)value resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    CGFloat clamped = (CGFloat)MAX(0.0, MIN(1.0, value));
    [UIScreen mainScreen].brightness = clamped;
    resolve(@(clamped));
  });
}

RCT_EXPORT_METHOD(setKeepAwake:(BOOL)enabled) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [UIApplication sharedApplication].idleTimerDisabled = enabled;
  });
}

RCT_EXPORT_METHOD(getBatteryInfo:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    UIDevice *dev = [UIDevice currentDevice];
    dev.batteryMonitoringEnabled = YES;
    NSString *state = @"unknown";
    switch (dev.batteryState) {
      case UIDeviceBatteryStateUnplugged: state = @"unplugged"; break;
      case UIDeviceBatteryStateCharging: state = @"charging"; break;
      case UIDeviceBatteryStateFull: state = @"full"; break;
      default: break;
    }
    resolve(@{
      @"level": @(dev.batteryLevel),
      @"state": state,
      @"lowPowerMode": @([NSProcessInfo processInfo].isLowPowerModeEnabled)
    });
  });
}

RCT_EXPORT_METHOD(getClipboard:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    UIPasteboard *pb = [UIPasteboard generalPasteboard];
    resolve(@{
      @"text": pb.string ?: @"",
      @"url": pb.URL.absoluteString ?: @"",
      @"hasImage": @(pb.hasImages)
    });
  });
}

RCT_EXPORT_METHOD(setClipboardText:(NSString *)text resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [UIPasteboard generalPasteboard].string = text ?: @"";
    resolve(@{ @"ok": @YES });
  });
}

RCT_EXPORT_METHOD(setClipboardURL:(NSString *)urlStr resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    NSURL *u = [NSURL URLWithString:urlStr ?: @""];
    if (u) {
      [UIPasteboard generalPasteboard].URL = u;
      resolve(@{ @"ok": @YES });
    } else {
      reject(@"BAD_URL", @"Invalid URL", nil);
    }
  });
}

RCT_EXPORT_METHOD(setClipboardImage:(NSString *)rawPath resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    NSString *p = [rawPath hasPrefix:@"file://"] ? [NSURL URLWithString:rawPath].path : rawPath;
    UIImage *img = p ? [UIImage imageWithContentsOfFile:p] : nil;
    if (!img) {
      reject(@"BAD_IMAGE", @"Could not load image", nil);
      return;
    }
    [UIPasteboard generalPasteboard].image = img;
    resolve(@{ @"ok": @YES });
  });
}

RCT_EXPORT_METHOD(authenticateBiometrics:(NSString *)reason
                                resolver:(RCTPromiseResolveBlock)resolve
                                rejecter:(RCTPromiseRejectBlock)reject) {
  LAContext *ctx = [[LAContext alloc] init];
  NSError *evalErr = nil;
  LAPolicy policy = LAPolicyDeviceOwnerAuthentication;
  if (![ctx canEvaluatePolicy:policy error:&evalErr]) {
    resolve(@{
      @"success": @NO,
      @"biometryType": @"none",
      @"error": evalErr.localizedDescription ?: @"Biometrics unavailable"
    });
    return;
  }
  NSString *bioType = @"passcode";
  if (ctx.biometryType == LABiometryTypeFaceID) bioType = @"faceID";
  else if (ctx.biometryType == LABiometryTypeTouchID) bioType = @"touchID";

  NSString *prompt = (reason.length > 0) ? reason : @"Unlock ID Music";
  [ctx evaluatePolicy:policy localizedReason:prompt reply:^(BOOL success, NSError *error) {
    resolve(@{
      @"success": @(success),
      @"biometryType": bioType,
      @"error": error.localizedDescription ?: @""
    });
  }];
}

RCT_EXPORT_METHOD(openInAppBrowser:(NSString *)urlStr resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSURL *u = [NSURL URLWithString:urlStr ?: @""];
  if (!u || !([u.scheme.lowercaseString isEqualToString:@"http"] || [u.scheme.lowercaseString isEqualToString:@"https"])) {
    reject(@"BAD_URL", @"SFSafariViewController requires http or https URL", nil);
    return;
  }
  dispatch_async(dispatch_get_main_queue(), ^{
    UIViewController *vc = [IDDeviceModule topViewController];
    if (!vc) { reject(@"NO_VC", @"No active view controller", nil); return; }
    SFSafariViewController *sf = [[SFSafariViewController alloc] initWithURL:u];
    sf.preferredBarTintColor = [UIColor colorWithRed:0.05 green:0.05 blue:0.08 alpha:1.0];
    sf.preferredControlTintColor = [UIColor colorWithRed:0.98 green:0.18 blue:0.28 alpha:1.0];
    [vc presentViewController:sf animated:YES completion:^{
      resolve(@{ @"ok": @YES });
    }];
  });
}

RCT_EXPORT_METHOD(getDeviceInfo:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  UIDevice *dev = [UIDevice currentDevice];
  NSBundle *mb = [NSBundle mainBundle];
  resolve(@{
    @"model": dev.model ?: @"",
    @"systemName": dev.systemName ?: @"iOS",
    @"systemVersion": dev.systemVersion ?: @"",
    @"isPad": @(dev.userInterfaceIdiom == UIUserInterfaceIdiomPad),
    @"bundleId": mb.bundleIdentifier ?: @"",
    @"version": [mb objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"",
    @"build": [mb objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @""
  });
}

@end
