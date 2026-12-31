#import "IDBlurViewManager.h"
#import <UIKit/UIKit.h>

@interface IDBlurContainerView : UIView
@property (nonatomic, strong) UIVisualEffectView *effectView;
@property (nonatomic, copy) NSString *blurType;
@property (nonatomic, assign) CGFloat blurAlpha;
@property (nonatomic, copy) NSString *glassStyle;
@property (nonatomic, assign) BOOL interactive;
@property (nonatomic, strong, nullable) UIColor *glassTintColor;
@end

@implementation IDBlurContainerView

- (instancetype)initWithFrame:(CGRect)frame {
  self = [super initWithFrame:frame];
  if (self) {
    self.backgroundColor = [UIColor clearColor];
    _blurType = @"chromeMaterialDark";
    _blurAlpha = 1.0;
    _glassStyle = @"none";
    _interactive = YES;
    _glassTintColor = nil;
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

- (void)applyEffect {
  NSString *gs = _glassStyle ?: @"none";
  BOOL wantsGlass = ([gs isEqualToString:@"regular"] || [gs isEqualToString:@"clear"]);
#if defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 260000
  if (wantsGlass) {
    if (@available(iOS 26.0, *)) {
      Class glassCls = NSClassFromString(@"UIGlassEffect");
      if (glassCls && [glassCls respondsToSelector:@selector(effectWithStyle:)]) {
        UIGlassEffectStyle gStyle = [gs isEqualToString:@"clear"]
          ? UIGlassEffectStyleClear
          : UIGlassEffectStyleRegular;
        UIGlassEffect *glass = [UIGlassEffect effectWithStyle:gStyle];
        if ([glass respondsToSelector:@selector(setInteractive:)]) {
          glass.interactive = _interactive;
        }
        if (_glassTintColor && [glass respondsToSelector:@selector(setTintColor:)]) {
          glass.tintColor = _glassTintColor;
        }
        _effectView.effect = glass;
        return;
      }
    }
  }
#endif
  UIBlurEffectStyle style = UIBlurEffectStyleSystemChromeMaterialDark;
  if ([_blurType isEqualToString:@"ultraThinMaterialDark"]) style = UIBlurEffectStyleSystemUltraThinMaterialDark;
  else if ([_blurType isEqualToString:@"thinMaterialDark"]) style = UIBlurEffectStyleSystemThinMaterialDark;
  else if ([_blurType isEqualToString:@"materialDark"]) style = UIBlurEffectStyleSystemMaterialDark;
  else if ([_blurType isEqualToString:@"thickMaterialDark"]) style = UIBlurEffectStyleSystemThickMaterialDark;
  else if ([_blurType isEqualToString:@"ultraThinMaterialLight"]) style = UIBlurEffectStyleSystemUltraThinMaterialLight;
  else if ([_blurType isEqualToString:@"thinMaterialLight"]) style = UIBlurEffectStyleSystemThinMaterialLight;
  else if ([_blurType isEqualToString:@"systemUltraThinMaterial"]) style = UIBlurEffectStyleSystemUltraThinMaterial;
  else if ([_blurType isEqualToString:@"systemThinMaterial"]) style = UIBlurEffectStyleSystemThinMaterial;
  else if ([_blurType isEqualToString:@"dark"]) style = UIBlurEffectStyleDark;
  else if ([_blurType isEqualToString:@"light"]) style = UIBlurEffectStyleLight;
  else if ([_blurType isEqualToString:@"extraLight"]) style = UIBlurEffectStyleExtraLight;
  else if ([_blurType isEqualToString:@"regular"]) style = UIBlurEffectStyleRegular;
  else if ([_blurType isEqualToString:@"prominent"]) style = UIBlurEffectStyleProminent;
  else if ([_blurType isEqualToString:@"systemMaterial"]) style = UIBlurEffectStyleSystemMaterial;
  _effectView.effect = [UIBlurEffect effectWithStyle:style];
}

- (void)setBlurType:(NSString *)blurType {
  _blurType = [blurType copy] ?: @"chromeMaterialDark";
  [self applyEffect];
}

- (void)setGlassStyle:(NSString *)glassStyle {
  _glassStyle = [glassStyle copy] ?: @"none";
  [self applyEffect];
}

- (void)setInteractive:(BOOL)interactive {
  _interactive = interactive;
  [self applyEffect];
}

- (void)setGlassTintColor:(UIColor *)glassTintColor {
  _glassTintColor = glassTintColor;
  [self applyEffect];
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
RCT_EXPORT_VIEW_PROPERTY(glassStyle, NSString)
RCT_EXPORT_VIEW_PROPERTY(interactive, BOOL)
RCT_CUSTOM_VIEW_PROPERTY(tintColor, UIColor, IDBlurContainerView) {
  view.glassTintColor = json ? [RCTConvert UIColor:json] : nil;
}

@end
