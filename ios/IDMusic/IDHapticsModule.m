#import "IDHapticsModule.h"
#import <UIKit/UIKit.h>

@implementation IDHapticsModule

RCT_EXPORT_MODULE(IDHapticsModule);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

RCT_EXPORT_METHOD(impact:(NSString *)style) {
  dispatch_async(dispatch_get_main_queue(), ^{
    UIImpactFeedbackStyle s = UIImpactFeedbackStyleMedium;
    NSString *l = style.lowercaseString ?: @"medium";
    if ([l isEqualToString:@"light"]) s = UIImpactFeedbackStyleLight;
    else if ([l isEqualToString:@"heavy"]) s = UIImpactFeedbackStyleHeavy;
    else if ([l isEqualToString:@"soft"]) s = UIImpactFeedbackStyleSoft;
    else if ([l isEqualToString:@"rigid"]) s = UIImpactFeedbackStyleRigid;
    UIImpactFeedbackGenerator *gen = [[UIImpactFeedbackGenerator alloc] initWithStyle:s];
    [gen prepare];
    [gen impactOccurred];
  });
}

RCT_EXPORT_METHOD(notification:(NSString *)type) {
  dispatch_async(dispatch_get_main_queue(), ^{
    UINotificationFeedbackType t = UINotificationFeedbackTypeSuccess;
    NSString *l = type.lowercaseString ?: @"success";
    if ([l isEqualToString:@"warning"]) t = UINotificationFeedbackTypeWarning;
    else if ([l isEqualToString:@"error"]) t = UINotificationFeedbackTypeError;
    UINotificationFeedbackGenerator *gen = [[UINotificationFeedbackGenerator alloc] init];
    [gen prepare];
    [gen notificationOccurred:t];
  });
}

RCT_EXPORT_METHOD(selection) {
  dispatch_async(dispatch_get_main_queue(), ^{
    UISelectionFeedbackGenerator *gen = [[UISelectionFeedbackGenerator alloc] init];
    [gen prepare];
    [gen selectionChanged];
  });
}

@end
