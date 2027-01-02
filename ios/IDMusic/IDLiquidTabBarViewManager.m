#import <React/RCTViewManager.h>
#import <React/RCTConvert.h>
#import "IDMusic-Swift.h"

@interface IDLiquidTabBarViewManager : RCTViewManager
@end

@implementation IDLiquidTabBarViewManager

RCT_EXPORT_MODULE(IDLiquidTabBarView)

- (UIView *)view {
  return [[IDLiquidTabBarView alloc] initWithFrame:CGRectZero];
}

RCT_EXPORT_VIEW_PROPERTY(variant, NSString)
RCT_EXPORT_VIEW_PROPERTY(isDarkMode, BOOL)
RCT_EXPORT_VIEW_PROPERTY(interactive, BOOL)
RCT_EXPORT_VIEW_PROPERTY(lifted, BOOL)
RCT_REMAP_VIEW_PROPERTY(glassTintColor, glassTint, UIColor)
RCT_REMAP_VIEW_PROPERTY(glassCornerRadius, cornerRadiusValue, CGFloat)

@end
