#import "IDRoutePickerViewManager.h"
#import <AVKit/AVKit.h>

@implementation IDRoutePickerViewManager

RCT_EXPORT_MODULE(IDRoutePickerView);

- (UIView *)view {
  AVRoutePickerView *picker = [[AVRoutePickerView alloc] initWithFrame:CGRectZero];
  picker.tintColor = [UIColor whiteColor];
  picker.activeTintColor = [UIColor colorWithRed:0.98 green:0.18 blue:0.28 alpha:1.0];
  picker.prioritizesVideoDevices = NO;
  return picker;
}

RCT_EXPORT_VIEW_PROPERTY(prioritizesVideoDevices, BOOL)

RCT_CUSTOM_VIEW_PROPERTY(tintColor, UIColor, AVRoutePickerView) {
  view.tintColor = json ? [RCTConvert UIColor:json] : [UIColor whiteColor];
}

RCT_CUSTOM_VIEW_PROPERTY(activeTintColor, UIColor, AVRoutePickerView) {
  view.activeTintColor = json ? [RCTConvert UIColor:json] : [UIColor colorWithRed:0.98 green:0.18 blue:0.28 alpha:1.0];
}

@end
