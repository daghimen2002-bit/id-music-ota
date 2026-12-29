#import "IDVideoCoverViewManager.h"
#import "IDDeviceModule.h"
#import <AVFoundation/AVFoundation.h>
#import <AVKit/AVKit.h>

@interface IDFullScreenPlayerVC : AVPlayerViewController
@end

@implementation IDFullScreenPlayerVC
- (void)viewWillAppear:(BOOL)animated {
  [super viewWillAppear:animated];
  [IDDeviceModule setVideoFullScreenActive:YES];
}
- (void)viewDidDisappear:(BOOL)animated {
  [super viewDidDisappear:animated];
  if (self.isBeingDismissed || self.movingFromParentViewController) {
    [IDDeviceModule setVideoFullScreenActive:NO];
  }
}
@end

@interface IDVideoCoverView : UIView <AVPictureInPictureControllerDelegate>
@property (nonatomic, strong) AVPlayer *player;
@property (nonatomic, strong) AVPlayerLayer *playerLayer;
@property (nonatomic, strong) AVPictureInPictureController *pipController;
@property (nonatomic, strong) id endObserver;
@property (nonatomic, copy) NSDictionary *source;
@property (nonatomic, assign) BOOL paused;
@property (nonatomic, assign) BOOL muted;
@property (nonatomic, assign) BOOL loop;
@property (nonatomic, assign) float rate;
@property (nonatomic, copy) NSString *resizeMode;
@property (nonatomic, assign) BOOL pictureInPicture;
@end

@implementation IDVideoCoverView

- (instancetype)initWithFrame:(CGRect)frame {
  self = [super initWithFrame:frame];
  if (self) {
    _player = [[AVPlayer alloc] init];
    _playerLayer = [AVPlayerLayer playerLayerWithPlayer:_player];
    _playerLayer.videoGravity = AVLayerVideoGravityResizeAspectFill;
    _rate = 1.0f;
    _loop = YES;
    _muted = YES;
    _player.muted = YES;
    [self.layer addSublayer:_playerLayer];
    if ([AVPictureInPictureController isPictureInPictureSupported]) {
      _pipController = [[AVPictureInPictureController alloc] initWithPlayerLayer:_playerLayer];
      _pipController.delegate = self;
    }
  }
  return self;
}

- (void)dealloc {
  if (_endObserver) [[NSNotificationCenter defaultCenter] removeObserver:_endObserver];
  [_player pause];
}

- (void)layoutSubviews {
  [super layoutSubviews];
  _playerLayer.frame = self.bounds;
}

- (void)setSource:(NSDictionary *)source {
  _source = [source copy];
  if (_endObserver) {
    [[NSNotificationCenter defaultCenter] removeObserver:_endObserver];
    _endObserver = nil;
  }
  NSString *uri = [source[@"uri"] isKindOfClass:[NSString class]] ? source[@"uri"] : nil;
  if (uri.length == 0) {
    [_player replaceCurrentItemWithPlayerItem:nil];
    return;
  }
  NSURL *url = [uri hasPrefix:@"/"] ? [NSURL fileURLWithPath:uri] : [NSURL URLWithString:uri];
  if (!url) return;

  NSMutableDictionary *opts = [NSMutableDictionary dictionary];
  NSDictionary *headers = [source[@"headers"] isKindOfClass:[NSDictionary class]] ? source[@"headers"] : nil;
  if (!url.isFileURL && headers.count > 0) {
    opts[@"AVURLAssetHTTPHeaderFieldsKey"] = headers;
  }
  AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:opts];
  AVPlayerItem *item = [AVPlayerItem playerItemWithAsset:asset];
  [_player replaceCurrentItemWithPlayerItem:item];

  __weak typeof(self) weakSelf = self;
  _endObserver = [[NSNotificationCenter defaultCenter] addObserverForName:AVPlayerItemDidPlayToEndTimeNotification
                                                                   object:item
                                                                    queue:[NSOperationQueue mainQueue]
                                                               usingBlock:^(NSNotification *note) {
    __strong typeof(weakSelf) s = weakSelf;
    if (s && s.loop) {
      [s.player seekToTime:kCMTimeZero];
      if (!s.paused) {
        [s.player play];
        s.player.rate = s.rate;
      }
    }
  }];

  _player.muted = _muted;
  if (!_paused) {
    [_player play];
    if (_rate != 1.0f) _player.rate = _rate;
  }
}

- (void)setPaused:(BOOL)paused {
  _paused = paused;
  if (paused) {
    [_player pause];
  } else {
    [_player play];
    if (_rate != 1.0f) _player.rate = _rate;
  }
}

- (void)setMuted:(BOOL)muted {
  _muted = muted;
  _player.muted = muted;
}

- (void)setRate:(float)rate {
  _rate = MAX(0.25f, MIN(2.5f, rate));
  if (!_paused) _player.rate = _rate;
}

- (void)setResizeMode:(NSString *)resizeMode {
  _resizeMode = [resizeMode copy];
  if ([resizeMode isEqualToString:@"contain"]) {
    _playerLayer.videoGravity = AVLayerVideoGravityResizeAspect;
  } else if ([resizeMode isEqualToString:@"stretch"]) {
    _playerLayer.videoGravity = AVLayerVideoGravityResize;
  } else {
    _playerLayer.videoGravity = AVLayerVideoGravityResizeAspectFill;
  }
}

- (void)setPictureInPicture:(BOOL)pictureInPicture {
  _pictureInPicture = pictureInPicture;
  if (!_pipController) return;
  if (pictureInPicture && !_pipController.isPictureInPictureActive && _pipController.isPictureInPicturePossible) {
    [_pipController startPictureInPicture];
  } else if (!pictureInPicture && _pipController.isPictureInPictureActive) {
    [_pipController stopPictureInPicture];
  }
}

@end

@implementation IDVideoCoverViewManager

RCT_EXPORT_MODULE(IDVideoCoverView);

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

- (UIView *)view {
  return [[IDVideoCoverView alloc] initWithFrame:CGRectZero];
}

RCT_EXPORT_VIEW_PROPERTY(source, NSDictionary)
RCT_EXPORT_VIEW_PROPERTY(paused, BOOL)
RCT_EXPORT_VIEW_PROPERTY(muted, BOOL)
RCT_EXPORT_VIEW_PROPERTY(loop, BOOL)
RCT_EXPORT_VIEW_PROPERTY(rate, float)
RCT_EXPORT_VIEW_PROPERTY(resizeMode, NSString)
RCT_EXPORT_VIEW_PROPERTY(pictureInPicture, BOOL)

RCT_EXPORT_METHOD(presentFullScreenVideo:(NSString *)urlStr
                                 headers:(NSDictionary *)headers
                                   title:(NSString *)title
                                resolver:(RCTPromiseResolveBlock)resolve
                                rejecter:(RCTPromiseRejectBlock)reject) {
  if (![urlStr isKindOfClass:[NSString class]] || urlStr.length == 0) {
    reject(@"BAD_URL", @"Video URL is empty", nil);
    return;
  }
  NSURL *url = [urlStr hasPrefix:@"/"] ? [NSURL fileURLWithPath:urlStr] : [NSURL URLWithString:urlStr];
  if (!url) { reject(@"BAD_URL", @"Invalid video URL", nil); return; }

  dispatch_async(dispatch_get_main_queue(), ^{
    UIWindow *keyWin = nil;
    for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
      if ([s isKindOfClass:[UIWindowScene class]]) {
        for (UIWindow *w in ((UIWindowScene *)s).windows) {
          if (w.isKeyWindow) { keyWin = w; break; }
        }
      }
      if (keyWin) break;
    }
    UIViewController *topVC = keyWin.rootViewController;
    while (topVC.presentedViewController) topVC = topVC.presentedViewController;
    if (!topVC) { reject(@"NO_VC", @"No active view controller", nil); return; }

    NSMutableDictionary *opts = [NSMutableDictionary dictionary];
    if (!url.isFileURL && [headers isKindOfClass:[NSDictionary class]] && headers.count > 0) {
      opts[@"AVURLAssetHTTPHeaderFieldsKey"] = headers;
    }
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:opts];
    AVPlayerItem *item = [AVPlayerItem playerItemWithAsset:asset];
    if (title.length > 0) {
      AVMutableMetadataItem *m = [AVMutableMetadataItem metadataItem];
      m.keySpace = AVMetadataKeySpaceCommon;
      m.key = AVMetadataCommonKeyTitle;
      m.value = title;
      item.externalMetadata = @[m];
    }

    AVPlayer *player = [AVPlayer playerWithPlayerItem:item];
    IDFullScreenPlayerVC *pvc = [[IDFullScreenPlayerVC alloc] init];
    pvc.player = player;
    pvc.allowsPictureInPicturePlayback = YES;
    if (@available(iOS 14.2, *)) {
      pvc.canStartPictureInPictureAutomaticallyFromInline = YES;
    }
    pvc.modalPresentationStyle = UIModalPresentationFullScreen;

    [IDDeviceModule setVideoFullScreenActive:YES];
    [topVC presentViewController:pvc animated:YES completion:^{
      [player play];
      resolve(@{ @"ok": @YES });
    }];
  });
}

@end
