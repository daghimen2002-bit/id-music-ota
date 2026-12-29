#import "IDBlurViewManager.h"
#import <UIKit/UIKit.h>

@interface IDBlurContainerView : UIView
@property (nonatomic, strong) UIVisualEffectView *effectView;
@property (nonatomic, copy) NSString *blurType;
@property (nonatomic, assign) CGFloat blurAlpha;
@end

@implementation IDBlurContainerView

- (instancetype)initWithFrame:(CGRect)frame {
  self = [super initWithFrame:frame];
  if (self) {
    _blurType = @"chromeMaterialDark";
    _blurAlpha = 1.0;
    _effectView = [[UIVisualEffectView alloc] initWithEffect:[UIBlurEffect effectWithStyle:UIBlurEffectStyleSystemChromeMaterialDark]];
    _effectView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [self addSubview:_effectView];
  }
  return self;
}

- (void)layoutSubviews {
  [super layoutSubviews];
  _effectView.frame = self.bounds;
}

- (void)setBlurType:(NSString *)blurType {
  _blurType = blurType ?: @"chromeMaterialDark";
  UIBlurEffectStyle style = UIBlurEffectStyleSystemChromeMaterialDark;
  if ([_blurType isEqualToString:@"ultraThinMaterialDark"]) style = UIBlurEffectStyleSystemUltraThinMaterialDark;
  else if ([_blurType isEqualToString:@"thinMaterialDark"]) style = UIBlurEffectStyleSystemThinMaterialDark;
  else if ([_blurType isEqualToString:@"materialDark"]) style = UIBlurEffectStyleSystemMaterialDark;
  else if ([_blurType isEqualToString:@"thickMaterialDark"]) style = UIBlurEffectStyleSystemThickMaterialDark;
  else if ([_blurType isEqualToString:@"dark"]) style = UIBlurEffectStyleDark;
  else if ([_blurType isEqualToString:@"light"]) style = UIBlurEffectStyleLight;
  else if ([_blurType isEqualToString:@"extraLight"]) style = UIBlurEffectStyleExtraLight;
  else if ([_blurType isEqualToString:@"regular"]) style = UIBlurEffectStyleRegular;
  else if ([_blurType isEqualToString:@"prominent"]) style = UIBlurEffectStyleProminent;
  else if ([_blurType isEqualToString:@"systemMaterial"]) style = UIBlurEffectStyleSystemMaterial;
  _effectView.effect = [UIBlurEffect effectWithStyle:style];
}

- (void)setBlurAlpha:(CGFloat)blurAlpha {
  _blurAlpha = MAX(0.0, MIN(1.0, blurAlpha));
  _effectView.alpha = _blurAlpha;
}

@end

@implementation IDBlurViewManager

RCT_EXPORT_MODULE(IDBlurView);

- (UIView *)view {
  return [[IDBlurContainerView alloc] initWithFrame:CGRectZero];
}

RCT_EXPORT_VIEW_PROPERTY(blurType, NSString)
RCT_EXPORT_VIEW_PROPERTY(blurAlpha, CGFloat)

@end
