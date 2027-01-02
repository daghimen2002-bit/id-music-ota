#import "IDBlurViewManager.h"
#import "IDMusic-Swift.h"
#import <UIKit/UIKit.h>
#import <objc/message.h>

@interface IDBlurContainerView : UIView
@property (nonatomic, strong) UIVisualEffectView *effectView;
@property (nonatomic, strong) UIVisualEffectView *vibrancyView;
@property (nonatomic, copy) NSString *blurType;
@property (nonatomic, assign) CGFloat blurAlpha;
@property (nonatomic, copy) NSString *glassStyle;
@property (nonatomic, assign) BOOL interactive;
@property (nonatomic, assign) BOOL useVibrancy;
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
    _useVibrancy = NO;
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
  if (_vibrancyView) {
    _vibrancyView.frame = _effectView.contentView.bounds;
  }
}

- (nullable UIVisualEffect *)createRuntimeiOS26GlassEffectWithStyleName:(NSString *)gs {
  // Runtime reflection so UIGlassEffect activates on iOS 26+ even when built with Xcode 16.x SDK
  Class glassCls = NSClassFromString(@"UIGlassEffect");
  if (!glassCls) return nil;
  SEL sel = NSSelectorFromString(@"effectWithStyle:");
  if (![glassCls respondsToSelector:sel]) return nil;

  NSInteger gStyle = [gs isEqualToString:@"clear"] ? 1 : 0; // 0 = regular, 1 = clear
  id (*msgSendStyle)(id, SEL, NSInteger) = (id (*)(id, SEL, NSInteger))objc_msgSend;
  id glass = msgSendStyle(glassCls, sel, gStyle);
  if (![glass isKindOfClass:[UIVisualEffect class]]) return nil;

  SEL setInteractiveSel = NSSelectorFromString(@"setInteractive:");
  if ([glass respondsToSelector:setInteractiveSel]) {
    void (*msgSendBool)(id, SEL, BOOL) = (void (*)(id, SEL, BOOL))objc_msgSend;
    msgSendBool(glass, setInteractiveSel, _interactive);
  }
  if (_glassTintColor) {
    SEL setTintSel = NSSelectorFromString(@"setTintColor:");
    if ([glass respondsToSelector:setTintSel]) {
      void (*msgSendColor)(id, SEL, UIColor *) = (void (*)(id, SEL, UIColor *))objc_msgSend;
      msgSendColor(glass, setTintSel, _glassTintColor);
    }
  }
  return (UIVisualEffect *)glass;
}

- (void)applyEffect {
  NSString *gs = _glassStyle ?: @"none";
  BOOL wantsGlass = ([gs isEqualToString:@"regular"] || [gs isEqualToString:@"clear"]);
  if (wantsGlass) {
    UIVisualEffect *glass = [self createRuntimeiOS26GlassEffectWithStyleName:gs];
    if (glass) {
      if (_vibrancyView) {
        [_vibrancyView removeFromSuperview];
        _vibrancyView = nil;
      }
      _effectView.effect = glass;
      return;
    }
  }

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

  UIBlurEffect *blurEffect = [UIBlurEffect effectWithStyle:style];
  _effectView.effect = blurEffect;

  if (_useVibrancy) {
    UIVibrancyEffect *vib = [UIVibrancyEffect effectForBlurEffect:blurEffect style:UIVibrancyEffectStyleFill];
    if (!_vibrancyView) {
      _vibrancyView = [[UIVisualEffectView alloc] initWithEffect:vib];
      _vibrancyView.frame = _effectView.contentView.bounds;
      _vibrancyView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
      [_effectView.contentView addSubview:_vibrancyView];
    } else {
      _vibrancyView.effect = vib;
    }
  } else if (_vibrancyView) {
    [_vibrancyView removeFromSuperview];
    _vibrancyView = nil;
  }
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

- (void)setUseVibrancy:(BOOL)useVibrancy {
  _useVibrancy = useVibrancy;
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
RCT_EXPORT_VIEW_PROPERTY(useVibrancy, BOOL)
RCT_CUSTOM_VIEW_PROPERTY(tintColor, UIColor, IDBlurContainerView) {
  view.glassTintColor = json ? [RCTConvert UIColor:json] : nil;
}

@end

@interface IDAppleSpringViewManager : RCTViewManager
@end

@implementation IDAppleSpringViewManager

RCT_EXPORT_MODULE(IDAppleSpringView);

- (UIView *)view {
  return [[IDAppleSpringView alloc] initWithFrame:CGRectZero];
}

RCT_EXPORT_VIEW_PROPERTY(targetScale, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(dampingRatio, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(durationSec, CGFloat)

@end
