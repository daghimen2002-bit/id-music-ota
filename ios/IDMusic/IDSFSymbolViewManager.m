#import "IDSFSymbolViewManager.h"
#import <UIKit/UIKit.h>

@interface IDSFSymbolContainerView : UIView
@property (nonatomic, strong) UIImageView *imageView;
@property (nonatomic, copy) NSString *name;
@property (nonatomic, assign) CGFloat size;
@property (nonatomic, copy) NSString *weight;
@property (nonatomic, copy) NSString *renderingMode;
@property (nonatomic, copy) NSString *scale;
@property (nonatomic, strong) UIColor *symbolColor;
@end

@implementation IDSFSymbolContainerView

- (instancetype)initWithFrame:(CGRect)frame {
  self = [super initWithFrame:frame];
  if (self) {
    self.backgroundColor = [UIColor clearColor];
    self.clipsToBounds = NO;
    _size = 20.0;
    _weight = @"regular";
    _renderingMode = @"monochrome";
    _scale = @"medium";
    _symbolColor = [UIColor labelColor];

    _imageView = [[UIImageView alloc] initWithFrame:self.bounds];
    _imageView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _imageView.contentMode = UIViewContentModeScaleAspectFit;
    _imageView.clipsToBounds = NO;
    _imageView.tintColor = _symbolColor;
    [self addSubview:_imageView];
  }
  return self;
}

- (void)layoutSubviews {
  [super layoutSubviews];
  _imageView.frame = self.bounds;
}

- (UIImageSymbolWeight)resolvedWeight {
  NSString *w = [_weight lowercaseString] ?: @"regular";
  if ([w isEqualToString:@"ultralight"]) return UIImageSymbolWeightUltraLight;
  if ([w isEqualToString:@"thin"]) return UIImageSymbolWeightThin;
  if ([w isEqualToString:@"light"]) return UIImageSymbolWeightLight;
  if ([w isEqualToString:@"medium"]) return UIImageSymbolWeightMedium;
  if ([w isEqualToString:@"semibold"]) return UIImageSymbolWeightSemibold;
  if ([w isEqualToString:@"bold"]) return UIImageSymbolWeightBold;
  if ([w isEqualToString:@"heavy"]) return UIImageSymbolWeightHeavy;
  if ([w isEqualToString:@"black"]) return UIImageSymbolWeightBlack;
  return UIImageSymbolWeightRegular;
}

- (UIImageSymbolScale)resolvedScale {
  NSString *s = [_scale lowercaseString] ?: @"medium";
  if ([s isEqualToString:@"small"]) return UIImageSymbolScaleSmall;
  if ([s isEqualToString:@"large"]) return UIImageSymbolScaleLarge;
  return UIImageSymbolScaleMedium;
}

- (void)updateSymbol {
  if (_name.length == 0) {
    _imageView.image = nil;
    return;
  }

  CGFloat ptSize = _size > 0.0 ? _size : 20.0;
  UIImageSymbolConfiguration *config =
    [UIImageSymbolConfiguration configurationWithPointSize:ptSize
                                                    weight:[self resolvedWeight]
                                                     scale:[self resolvedScale]];

  UIColor *tint = _symbolColor ?: [UIColor labelColor];
  NSString *mode = [_renderingMode lowercaseString] ?: @"monochrome";

  if ([mode isEqualToString:@"hierarchical"]) {
    if (@available(iOS 15.0, *)) {
      UIImageSymbolConfiguration *hier = [UIImageSymbolConfiguration configurationWithHierarchicalColor:tint];
      config = [config configurationByApplyingConfiguration:hier];
    }
    UIImage *img = [UIImage systemImageNamed:_name withConfiguration:config];
    _imageView.tintColor = tint;
    _imageView.image = img;
    return;
  }

  if ([mode isEqualToString:@"multicolor"]) {
    if (@available(iOS 15.0, *)) {
      UIImageSymbolConfiguration *mc = [UIImageSymbolConfiguration configurationPreferringMulticolor];
      config = [config configurationByApplyingConfiguration:mc];
    }
    UIImage *img = [UIImage systemImageNamed:_name withConfiguration:config];
    _imageView.tintColor = tint;
    _imageView.image = img;
    return;
  }

  UIImage *img = [UIImage systemImageNamed:_name withConfiguration:config];
  if (img) {
    img = [img imageWithRenderingMode:UIImageRenderingModeAlwaysTemplate];
  }
  _imageView.tintColor = tint;
  _imageView.image = img;
}

- (void)setName:(NSString *)name {
  _name = [name copy] ?: @"";
  [self updateSymbol];
}

- (void)setSize:(CGFloat)size {
  _size = size > 0.0 ? size : 20.0;
  [self updateSymbol];
}

- (void)setWeight:(NSString *)weight {
  _weight = [weight copy] ?: @"regular";
  [self updateSymbol];
}

- (void)setRenderingMode:(NSString *)renderingMode {
  _renderingMode = [renderingMode copy] ?: @"monochrome";
  [self updateSymbol];
}

- (void)setScale:(NSString *)scale {
  _scale = [scale copy] ?: @"medium";
  [self updateSymbol];
}

- (void)setSymbolColor:(UIColor *)symbolColor {
  _symbolColor = symbolColor ?: [UIColor labelColor];
  [self updateSymbol];
}

@end

@implementation IDSFSymbolViewManager

RCT_EXPORT_MODULE(IDSFSymbolView);

- (UIView *)view {
  return [[IDSFSymbolContainerView alloc] initWithFrame:CGRectZero];
}

RCT_EXPORT_VIEW_PROPERTY(name, NSString)
RCT_EXPORT_VIEW_PROPERTY(size, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(weight, NSString)
RCT_EXPORT_VIEW_PROPERTY(renderingMode, NSString)
RCT_EXPORT_VIEW_PROPERTY(scale, NSString)
RCT_CUSTOM_VIEW_PROPERTY(color, UIColor, IDSFSymbolContainerView) {
  view.symbolColor = json ? [RCTConvert UIColor:json] : [UIColor labelColor];
}

@end
