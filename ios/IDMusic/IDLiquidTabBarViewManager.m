#import <React/RCTViewManager.h>
#import <React/RCTConvert.h>
#import "IDMusic-Swift.h"

@interface IDLiquidTabBarViewManager : RCTViewManager
@end

@implementation IDLiquidTabBarViewManager

RCT_EXPORT_MODULE(IDLiquidTabBar)

- (UIView *)view {
  return [[IDLiquidTabBarView alloc] initWithFrame:CGRectZero];
}

RCT_EXPORT_VIEW_PROPERTY(items, NSArray)
RCT_EXPORT_VIEW_PROPERTY(selectedIndex, NSInteger)
RCT_EXPORT_VIEW_PROPERTY(isRTL, BOOL)
RCT_EXPORT_VIEW_PROPERTY(accentColor, NSString)
RCT_EXPORT_VIEW_PROPERTY(onSelectTab, RCTDirectEventBlock)

@end
