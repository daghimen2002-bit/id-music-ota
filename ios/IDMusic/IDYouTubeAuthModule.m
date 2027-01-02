#import "IDYouTubeAuthModule.h"
#import "IDMusic-Swift.h"
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

@interface IDYouTubeAuthViewController : UIViewController <WKNavigationDelegate>
@property (nonatomic, strong) WKWebView *webView;
@property (nonatomic, copy) void (^onDismiss)(void);
@end

@implementation IDYouTubeAuthViewController

- (void)viewDidLoad {
  [super viewDidLoad];
  self.view.backgroundColor = [UIColor colorWithRed:0.05 green:0.05 blue:0.08 alpha:1.0];
  self.title = @"YouTube Music";

  self.navigationItem.leftBarButtonItem = [[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemCancel target:self action:@selector(onClose)];
  self.navigationItem.rightBarButtonItem = [[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemDone target:self action:@selector(onClose)];

  WKWebViewConfiguration *cfg = [[WKWebViewConfiguration alloc] init];
  cfg.websiteDataStore = [WKWebsiteDataStore defaultDataStore];
  cfg.allowsInlineMediaPlayback = YES;

  _webView = [[WKWebView alloc] initWithFrame:self.view.bounds configuration:cfg];
  _webView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
  _webView.navigationDelegate = self;
  [self.view addSubview:_webView];

  NSURL *url = [NSURL URLWithString:@"https://music.youtube.com"];
  [_webView loadRequest:[NSURLRequest requestWithURL:url]];
}

- (void)onClose {
  void (^cb)(void) = _onDismiss;
  _onDismiss = nil;
  [self dismissViewControllerAnimated:YES completion:cb];
}

@end

@implementation IDYouTubeAuthModule

RCT_EXPORT_MODULE(IDYouTubeAuthModule);

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

+ (UIViewController *)topViewController {
  UIWindow *keyWin = nil;
  for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
    if ([s isKindOfClass:[UIWindowScene class]]) {
      for (UIWindow *w in ((UIWindowScene *)s).windows) {
        if (w.isKeyWindow) { keyWin = w; break; }
      }
    }
    if (keyWin) break;
  }
  UIViewController *vc = keyWin.rootViewController;
  while (vc.presentedViewController) vc = vc.presentedViewController;
  return vc;
}

+ (void)collectCookiesWithCompletion:(void (^)(NSDictionary *res))completion {
  dispatch_async(dispatch_get_main_queue(), ^{
    WKHTTPCookieStore *store = [WKWebsiteDataStore defaultDataStore].httpCookieStore;
    [store getAllCookies:^(NSArray<NSHTTPCookie *> *cookies) {
      NSMutableDictionary<NSString *, NSString *> *ytCookies = [NSMutableDictionary dictionary];
      NSMutableArray<NSString *> *pairs = [NSMutableArray array];
      BOOL hasAuth = NO;
      for (NSHTTPCookie *c in cookies) {
        NSString *dom = c.domain.lowercaseString ?: @"";
        if ([dom containsString:@"youtube.com"] || [dom containsString:@"google.com"]) {
          ytCookies[c.name] = c.value;
          [pairs addObject:[NSString stringWithFormat:@"%@=%@", c.name, c.value]];
          if ([c.name isEqualToString:@"SAPISID"] || [c.name isEqualToString:@"__Secure-3PAPISID"] || [c.name isEqualToString:@"SID"]) {
            hasAuth = YES;
          }
        }
      }
      completion(@{
        @"signedIn": @(hasAuth),
        @"cookieCount": @(ytCookies.count),
        @"cookieHeader": [pairs componentsJoinedByString:@"; "],
        @"cookies": ytCookies
      });
    }];
  });
}

RCT_EXPORT_METHOD(presentYouTubeMusicLogin:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    UIViewController *vc = [IDYouTubeAuthModule topViewController];
    if (!vc) { reject(@"NO_VC", @"No active view controller", nil); return; }
    IDYouTubeAuthViewController *authVC = [[IDYouTubeAuthViewController alloc] init];
    authVC.onDismiss = ^{
      [IDYouTubeAuthModule collectCookiesWithCompletion:^(NSDictionary *res) {
        resolve(res);
      }];
    };
    UINavigationController *nav = [[UINavigationController alloc] initWithRootViewController:authVC];
    nav.modalPresentationStyle = UIModalPresentationPageSheet;
    [vc presentViewController:nav animated:YES completion:nil];
  });
}

RCT_EXPORT_METHOD(getYouTubeMusicCookies:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [IDYouTubeAuthModule collectCookiesWithCompletion:^(NSDictionary *res) {
    resolve(res);
  }];
}

RCT_EXPORT_METHOD(signOutYouTubeMusic:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    WKHTTPCookieStore *store = [WKWebsiteDataStore defaultDataStore].httpCookieStore;
    [store getAllCookies:^(NSArray<NSHTTPCookie *> *cookies) {
      dispatch_group_t grp = dispatch_group_create();
      NSInteger removed = 0;
      for (NSHTTPCookie *c in cookies) {
        NSString *dom = c.domain.lowercaseString ?: @"";
        if ([dom containsString:@"youtube.com"] || [dom containsString:@"google.com"]) {
          removed++;
          dispatch_group_enter(grp);
          [store deleteCookie:c completionHandler:^{
            dispatch_group_leave(grp);
          }];
        }
      }
      dispatch_group_notify(grp, dispatch_get_main_queue(), ^{
        resolve(@{ @"ok": @YES, @"removedCookies": @(removed) });
      });
    }];
  });
}

RCT_EXPORT_METHOD(startGoogleAuthSession:(NSString *)authUrl
                  callbackScheme:(NSString *)callbackScheme
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  [[IDNativeAuthHelper shared] startGoogleAuthSession:authUrl
                                       callbackScheme:callbackScheme ?: @"idmusic"
                                              resolve:^(NSDictionary<NSString *,id> * _Nonnull res) {
    resolve(res);
  }
                                               reject:^(NSString * _Nonnull code, NSString * _Nonnull msg, NSError * _Nullable err) {
    reject(code, msg, err);
  }];
}

RCT_EXPORT_METHOD(signInWithApple:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  [[IDNativeAuthHelper shared] signInWithApple:^(NSDictionary<NSString *,id> * _Nonnull res) {
    resolve(res);
  }
                                        reject:^(NSString * _Nonnull code, NSString * _Nonnull msg, NSError * _Nullable err) {
    reject(code, msg, err);
  }];
}

@end
