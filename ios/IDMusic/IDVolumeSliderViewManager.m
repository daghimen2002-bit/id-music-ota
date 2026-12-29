#import "IDVolumeSliderViewManager.h"
#import <MediaPlayer/MediaPlayer.h>

@interface IDVolumeSliderContainer : UIView
@property (nonatomic, strong) MPVolumeView *volumeView;
@property (nonatomic, strong) UIColor *tintHexColor;
@end

@implementation IDVolumeSliderContainer

- (instancetype)initWithFrame:(CGRect)frame {
  self = [super initWithFrame:frame];
  if (self) {
    _volumeView = [[MPVolumeView alloc] initWithFrame:self.bounds];
    _volumeView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    _volumeView.showsRouteButton = NO;
#pragma clang diagnostic pop
    [self addSubview:_volumeView];
  }
  return self;
}

- (void)layoutSubviews {
  [super layoutSubviews];
  _volumeView.frame = self.bounds;
}

- (void)setTintHexColor:(UIColor *)tintHexColor {
  _tintHexColor = tintHexColor;
  if (tintHexColor) {
    _volumeView.tintColor = tintHexColor;
  }
}

@end

@implementation IDVolumeSliderViewManager

RCT_EXPORT_MODULE(IDVolumeSliderView);

- (UIView *)view {
  return [[IDVolumeSliderContainer alloc] initWithFrame:CGRectZero];
}

RCT_CUSTOM_VIEW_PROPERTY(tintColor, UIColor, IDVolumeSliderContainer) {
  view.tintHexColor = json ? [RCTConvert UIColor:json] : [UIColor whiteColor];
}

@end
