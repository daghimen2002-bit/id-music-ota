#import "IDYouTubeViewManager.h"
#import <React/RCTComponent.h>
#import <WebKit/WebKit.h>
#import <UIKit/UIKit.h>

@interface IDYTWeakHandler : NSObject <WKScriptMessageHandler>
@property (nonatomic, weak) id<WKScriptMessageHandler> delegate;
- (instancetype)initWithDelegate:(id<WKScriptMessageHandler>)delegate;
@end

@implementation IDYTWeakHandler
- (instancetype)initWithDelegate:(id<WKScriptMessageHandler>)delegate {
  self = [super init];
  if (self) { _delegate = delegate; }
  return self;
}
- (void)userContentController:(WKUserContentController *)ucc didReceiveScriptMessage:(WKScriptMessage *)msg {
  [_delegate userContentController:ucc didReceiveScriptMessage:msg];
}
@end

@interface IDYouTubeView : UIView <WKScriptMessageHandler, WKNavigationDelegate>
@property (nonatomic, strong) WKWebView *webView;
@property (nonatomic, copy) NSString *videoId;
@property (nonatomic, copy) NSString *command;
@property (nonatomic, copy) RCTBubblingEventBlock onYTEvent;
@property (nonatomic, copy) NSString *loadedVideoId;
@end

@implementation IDYouTubeView

- (instancetype)initWithFrame:(CGRect)frame {
  self = [super initWithFrame:frame];
  if (self) {
    self.backgroundColor = [UIColor blackColor];
    WKWebViewConfiguration *cfg = [[WKWebViewConfiguration alloc] init];
    cfg.allowsInlineMediaPlayback = YES;
    cfg.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    cfg.allowsAirPlayForMediaPlayback = YES;
    WKUserContentController *ucc = [[WKUserContentController alloc] init];
    [ucc addScriptMessageHandler:[[IDYTWeakHandler alloc] initWithDelegate:self] name:@"idyt"];
    cfg.userContentController = ucc;

    _webView = [[WKWebView alloc] initWithFrame:self.bounds configuration:cfg];
    _webView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _webView.backgroundColor = [UIColor blackColor];
    _webView.opaque = NO;
    _webView.scrollView.scrollEnabled = NO;
    _webView.scrollView.bounces = NO;
    _webView.navigationDelegate = self;
    [self addSubview:_webView];
  }
  return self;
}

- (void)dealloc {
  [_webView.configuration.userContentController removeScriptMessageHandlerForName:@"idyt"];
  [_webView stopLoading];
}

- (NSString *)sanitizedVideoId:(NSString *)raw {
  if (![raw isKindOfClass:[NSString class]]) return @"";
  NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:@"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"];
  NSMutableString *out = [NSMutableString string];
  for (NSUInteger i = 0; i < raw.length && i < 20; i++) {
    unichar c = [raw characterAtIndex:i];
    if ([allowed characterIsMember:c]) {
      [out appendFormat:@"%C", c];
    }
  }
  return out;
}

- (void)setVideoId:(NSString *)videoId {
  NSString *clean = [self sanitizedVideoId:videoId];
  _videoId = [clean copy];
  if (clean.length == 0 || [clean isEqualToString:_loadedVideoId]) return;
  _loadedVideoId = [clean copy];
  [self loadOfficialIFramePlayer:clean];
}

- (void)loadOfficialIFramePlayer:(NSString *)vid {
  NSString *html = [NSString stringWithFormat:
    @"<!DOCTYPE html><html><head>"
     "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no\">"
     "<meta name=\"referrer\" content=\"strict-origin-when-cross-origin\">"
     "<style>"
     "html,body{margin:0;padding:0;width:100%%;height:100%%;background:#000;overflow:hidden;}"
     "#player{position:fixed;inset:0;width:100%%;height:100%%;}"
     "</style></head><body>"
     "<div id=\"player\"></div>"
     "<script src=\"https://www.youtube.com/iframe_api\"></script>"
     "<script>"
     "var player=null,timer=null;"
     "function post(o){try{window.webkit.messageHandlers.idyt.postMessage(o);}catch(e){}}"
     "function onYouTubeIframeAPIReady(){"
     "  player=new YT.Player('player',{"
     "    width:'100%%',height:'100%%',"
     "    videoId:'%@',"
     "    playerVars:{autoplay:1,playsinline:1,controls:1,rel:0,modestbranding:1,origin:'https://idaghamin.app',enablejsapi:1},"
     "    events:{"
     "      onReady:function(e){post({type:'ready'});try{e.target.playVideo();}catch(err){};startTick();},"
     "      onStateChange:function(e){"
     "        var s='unknown';"
     "        if(e.data===1)s='playing';"
     "        else if(e.data===2)s='paused';"
     "        else if(e.data===3)s='buffering';"
     "        else if(e.data===0)s='ended';"
     "        post({type:'state',state:s});"
     "      },"
     "      onError:function(e){post({type:'error',code:e.data||0});}"
     "    }"
     "  });"
     "}"
     "function startTick(){"
     "  if(timer)clearInterval(timer);"
     "  timer=setInterval(function(){"
     "    if(!player||typeof player.getCurrentTime!=='function')return;"
     "    var c=player.getCurrentTime()||0;"
     "    var d=player.getDuration()||0;"
     "    post({type:'progress',currentTime:c,duration:d});"
     "  },250);"
     "}"
     "window.idytCmd=function(cmd){"
     "  if(!player)return;"
     "  if(cmd==='play'&&player.playVideo)player.playVideo();"
     "  else if(cmd==='pause'&&player.pauseVideo)player.pauseVideo();"
     "  else if(cmd==='stop'&&player.stopVideo)player.stopVideo();"
     "  else if(cmd.indexOf('seek:')===0&&player.seekTo){"
     "    var t=parseFloat(cmd.slice(5));if(isFinite(t))player.seekTo(t,true);"
     "  }"
     "};"
     "</script></body></html>", vid];

  [_webView loadHTMLString:html baseURL:[NSURL URLWithString:@"https://idaghamin.app"]];
}

- (void)setCommand:(NSString *)command {
  _command = [command copy];
  if (![command isKindOfClass:[NSString class]] || command.length == 0) return;
  // Format: "<seq>|<cmd>" e.g. "12|pause", "13|play", "14|seek:45.2"
  NSRange sep = [command rangeOfString:@"|"];
  NSString *cmd = (sep.location != NSNotFound) ? [command substringFromIndex:sep.location + 1] : command;
  NSString *safeCmd = [cmd stringByReplacingOccurrencesOfString:@"'" withString:@""];
  safeCmd = [safeCmd stringByReplacingOccurrencesOfString:@"\\" withString:@""];
  NSString *js = [NSString stringWithFormat:@"if(window.idytCmd)window.idytCmd('%@');", safeCmd];
  dispatch_async(dispatch_get_main_queue(), ^{
    [self->_webView evaluateJavaScript:js completionHandler:nil];
  });
}

- (void)userContentController:(WKUserContentController *)ucc didReceiveScriptMessage:(WKScriptMessage *)msg {
  if (!_onYTEvent || ![msg.body isKindOfClass:[NSDictionary class]]) return;
  _onYTEvent((NSDictionary *)msg.body);
}

@end

@implementation IDYouTubeViewManager

RCT_EXPORT_MODULE(IDYouTubeView);

- (UIView *)view {
  return [[IDYouTubeView alloc] init];
}

RCT_EXPORT_VIEW_PROPERTY(videoId, NSString);
RCT_EXPORT_VIEW_PROPERTY(command, NSString);
RCT_EXPORT_VIEW_PROPERTY(onYTEvent, RCTBubblingEventBlock);

@end
