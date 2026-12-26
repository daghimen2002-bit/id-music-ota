#import "IDBrowserModule.h"
#import <AVFoundation/AVFoundation.h>
#import <QuartzCore/QuartzCore.h>
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#include <math.h>
#include <string.h>

// Weak proxy to prevent WKUserContentController retain cycles
@interface IDWeakScriptMessageHandler : NSObject <WKScriptMessageHandler>
@property (nonatomic, weak) id<WKScriptMessageHandler> delegate;
- (instancetype)initWithDelegate:(id<WKScriptMessageHandler>)delegate;
@end

@implementation IDWeakScriptMessageHandler
- (instancetype)initWithDelegate:(id<WKScriptMessageHandler>)delegate {
  self = [super init];
  if (self) { _delegate = delegate; }
  return self;
}
- (void)userContentController:(WKUserContentController *)userContentController
      didReceiveScriptMessage:(WKScriptMessage *)message {
  [self.delegate userContentController:userContentController didReceiveScriptMessage:message];
}
@end

// MARK: - Native Format Picker Sheet (2-column grid for Audio & Video)
@interface IDFormatPickerSheet : UIViewController
@property (nonatomic, copy) NSString *mediaTitle;
@property (nonatomic, copy) NSString *mediaArtist;
@property (nonatomic, copy) NSArray<NSDictionary *> *formats;
@property (nonatomic, copy) void (^onSelectFormat)(NSDictionary *fmt);
@end

@implementation IDFormatPickerSheet

- (void)viewDidLoad {
  [super viewDidLoad];
  self.view.backgroundColor = [UIColor colorWithRed:0.07 green:0.09 blue:0.14 alpha:1.0];

  UILabel *titleLbl = [[UILabel alloc] init];
  titleLbl.translatesAutoresizingMaskIntoConstraints = NO;
  titleLbl.text = self.mediaTitle.length > 0 ? self.mediaTitle : @"اختر الصيغة للتنزيل";
  titleLbl.textColor = [UIColor whiteColor];
  titleLbl.font = [UIFont boldSystemFontOfSize:16];
  titleLbl.numberOfLines = 2;
  titleLbl.textAlignment = NSTextAlignmentRight;

  UIButton *closeBtn = [UIButton buttonWithType:UIButtonTypeSystem];
  closeBtn.translatesAutoresizingMaskIntoConstraints = NO;
  [closeBtn setTitle:@"✕" forState:UIControlStateNormal];
  [closeBtn setTitleColor:[UIColor colorWithWhite:0.85 alpha:1.0] forState:UIControlStateNormal];
  closeBtn.titleLabel.font = [UIFont boldSystemFontOfSize:18];
  closeBtn.backgroundColor = [UIColor colorWithWhite:1.0 alpha:0.10];
  closeBtn.layer.cornerRadius = 16;
  [closeBtn addTarget:self action:@selector(dismissSelf) forControlEvents:UIControlEventTouchUpInside];

  UIScrollView *scroll = [[UIScrollView alloc] init];
  scroll.translatesAutoresizingMaskIntoConstraints = NO;
  scroll.alwaysBounceVertical = YES;

  UIStackView *stack = [[UIStackView alloc] init];
  stack.translatesAutoresizingMaskIntoConstraints = NO;
  stack.axis = UILayoutConstraintAxisVertical;
  stack.spacing = 10;

  [self.view addSubview:titleLbl];
  [self.view addSubview:closeBtn];
  [self.view addSubview:scroll];
  [scroll addSubview:stack];

  [NSLayoutConstraint activateConstraints:@[
    [closeBtn.topAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.topAnchor constant:14],
    [closeBtn.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor constant:16],
    [closeBtn.widthAnchor constraintEqualToConstant:32],
    [closeBtn.heightAnchor constraintEqualToConstant:32],

    [titleLbl.topAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.topAnchor constant:14],
    [titleLbl.leadingAnchor constraintEqualToAnchor:closeBtn.trailingAnchor constant:10],
    [titleLbl.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor constant:-16],

    [scroll.topAnchor constraintEqualToAnchor:titleLbl.bottomAnchor constant:14],
    [scroll.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor constant:14],
    [scroll.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor constant:-14],
    [scroll.bottomAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.bottomAnchor constant:-12],

    [stack.topAnchor constraintEqualToAnchor:scroll.topAnchor],
    [stack.leadingAnchor constraintEqualToAnchor:scroll.leadingAnchor],
    [stack.trailingAnchor constraintEqualToAnchor:scroll.trailingAnchor],
    [stack.bottomAnchor constraintEqualToAnchor:scroll.bottomAnchor constant:-16],
    [stack.widthAnchor constraintEqualToAnchor:scroll.widthAnchor],
  ]];

  // Build 2-column grid rows
  for (NSUInteger i = 0; i < self.formats.count; i += 2) {
    UIStackView *row = [[UIStackView alloc] init];
    row.axis = UILayoutConstraintAxisHorizontal;
    row.distribution = UIStackViewDistributionFillEqually;
    row.spacing = 10;

    for (NSUInteger j = 0; j < 2; j++) {
      NSUInteger idx = i + j;
      if (idx < self.formats.count) {
        NSDictionary *f = self.formats[idx];
        UIButton *card = [self makeFormatCard:f tag:(NSInteger)idx];
        [row addArrangedSubview:card];
      } else {
        UIView *spacer = [[UIView alloc] init];
        [row addArrangedSubview:spacer];
      }
    }
    [stack addArrangedSubview:row];
  }
}

- (UIButton *)makeFormatCard:(NSDictionary *)fmt tag:(NSInteger)tag {
  UIButton *btn = [UIButton buttonWithType:UIButtonTypeSystem];
  btn.tag = tag;
  btn.backgroundColor = [UIColor colorWithWhite:1.0 alpha:0.08];
  btn.layer.cornerRadius = 14;
  btn.layer.borderWidth = 1.0;
  NSString *ext = [[fmt[@"ext"] isKindOfClass:[NSString class]] ? fmt[@"ext"] : @"m4a" uppercaseString];
  BOOL isAudio = ([ext isEqualToString:@"M4A"] || [ext isEqualToString:@"MP3"] || [ext isEqualToString:@"OPUS"] ||
                  [ext isEqualToString:@"AAC"] || [ext isEqualToString:@"WAV"] || [ext isEqualToString:@"FLAC"]);
  btn.layer.borderColor = (isAudio
    ? [UIColor colorWithRed:0.19 green:0.82 blue:0.35 alpha:0.45]
    : [UIColor colorWithRed:0.04 green:0.52 blue:1.0 alpha:0.45]).CGColor;
  [btn.heightAnchor constraintEqualToConstant:72].active = YES;
  [btn addTarget:self action:@selector(handleCardTap:) forControlEvents:UIControlEventTouchUpInside];

  NSString *quality = [fmt[@"quality"] isKindOfClass:[NSString class]] ? fmt[@"quality"] : ext;
  double fsize = [fmt[@"filesize"] respondsToSelector:@selector(doubleValue)] ? [fmt[@"filesize"] doubleValue] : 0;
  NSString *sizeStr = @"";
  if (fsize >= 1024.0 * 1024.0) {
    sizeStr = [NSString stringWithFormat:@"%.1f MB", fsize / (1024.0 * 1024.0)];
  } else if (fsize > 0) {
    sizeStr = [NSString stringWithFormat:@"%.0f KB", MAX(1.0, fsize / 1024.0)];
  }

  UILabel *top = [[UILabel alloc] init];
  top.translatesAutoresizingMaskIntoConstraints = NO;
  top.text = [NSString stringWithFormat:@"%@  %@", isAudio ? @"🎵" : @"🎬", ext];
  top.textColor = isAudio
    ? [UIColor colorWithRed:0.35 green:0.92 blue:0.52 alpha:1.0]
    : [UIColor colorWithRed:0.42 green:0.75 blue:1.0 alpha:1.0];
  top.font = [UIFont boldSystemFontOfSize:13];
  top.userInteractionEnabled = NO;

  UILabel *mid = [[UILabel alloc] init];
  mid.translatesAutoresizingMaskIntoConstraints = NO;
  mid.text = quality;
  mid.textColor = [UIColor whiteColor];
  mid.font = [UIFont systemFontOfSize:12 weight:UIFontWeightSemibold];
  mid.lineBreakMode = NSLineBreakByTruncatingTail;
  mid.userInteractionEnabled = NO;

  UILabel *bot = [[UILabel alloc] init];
  bot.translatesAutoresizingMaskIntoConstraints = NO;
  bot.text = sizeStr.length > 0 ? sizeStr : @"تنزيل مباشر";
  bot.textColor = [UIColor colorWithWhite:0.70 alpha:1.0];
  bot.font = [UIFont systemFontOfSize:11];
  bot.userInteractionEnabled = NO;

  [btn addSubview:top];
  [btn addSubview:mid];
  [btn addSubview:bot];

  [NSLayoutConstraint activateConstraints:@[
    [top.topAnchor constraintEqualToAnchor:btn.topAnchor constant:10],
    [top.leadingAnchor constraintEqualToAnchor:btn.leadingAnchor constant:10],
    [top.trailingAnchor constraintEqualToAnchor:btn.trailingAnchor constant:-10],
    [mid.topAnchor constraintEqualToAnchor:top.bottomAnchor constant:4],
    [mid.leadingAnchor constraintEqualToAnchor:btn.leadingAnchor constant:10],
    [mid.trailingAnchor constraintEqualToAnchor:btn.trailingAnchor constant:-10],
    [bot.topAnchor constraintEqualToAnchor:mid.bottomAnchor constant:3],
    [bot.leadingAnchor constraintEqualToAnchor:btn.leadingAnchor constant:10],
    [bot.trailingAnchor constraintEqualToAnchor:btn.trailingAnchor constant:-10],
  ]];

  return btn;
}

- (void)handleCardTap:(UIButton *)sender {
  NSInteger idx = sender.tag;
  if (idx >= 0 && (NSUInteger)idx < self.formats.count) {
    NSDictionary *chosen = self.formats[(NSUInteger)idx];
    void (^cb)(NSDictionary *) = self.onSelectFormat;
    [self dismissViewControllerAnimated:YES completion:^{
      if (cb) cb(chosen);
    }];
  }
}

- (void)dismissSelf {
  [self dismissViewControllerAnimated:YES completion:nil];
}

@end

// MARK: - Full-Screen Native In-App Browser (WKWebView + WKDownload + Media Sniffer)
@interface IDBrowserViewController : UIViewController <WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, UITextFieldDelegate, WKDownloadDelegate>
@property (nonatomic, copy) NSString *initialURL;
@property (nonatomic, copy) void (^onDownloadFormat)(NSDictionary *payload);
@property (nonatomic, copy) void (^onWKDownloadComplete)(NSDictionary *fileInfo);
@property (nonatomic, copy) void (^onWKDownloadError)(NSString *errorMsg);
@property (nonatomic, strong) WKWebView *webView;
@property (nonatomic, strong) UITextField *urlField;
@property (nonatomic, strong) UIButton *backBtn;
@property (nonatomic, strong) UIButton *fwdBtn;
@property (nonatomic, strong) UIProgressView *progressBar;
@property (nonatomic, strong) UIButton *sniffBtn;
@property (nonatomic, strong) UILabel *toastLabel;
@property (nonatomic, strong) NSDictionary *latestSniffed;
@property (nonatomic, strong) NSMutableDictionary<NSValue *, NSDictionary *> *wkDownloads;
- (void)showToast:(NSString *)text isError:(BOOL)isError;
@end

// Shared JS sniffer script injected into both visible & background WKWebViews
static NSString *IDBrowserSnifferScript(void) {
  return @"(function(){\n"
    "if (window.__idMusicSnifferInstalled) return;\n"
    "window.__idMusicSnifferInstalled = true;\n"
    "var lastPlayerResp = null;\n"
    "function tryCapture(obj){\n"
    "  if (obj && typeof obj === 'object' && (obj.streamingData || obj.playabilityStatus)) {\n"
    "    lastPlayerResp = obj;\n"
    "    setTimeout(scan, 60);\n"
    "  }\n"
    "}\n"
    "var origFetch = window.fetch;\n"
    "if (typeof origFetch === 'function') {\n"
    "  window.fetch = function(){\n"
    "    var p = origFetch.apply(this, arguments);\n"
    "    try {\n"
    "      var u = typeof arguments[0] === 'string' ? arguments[0] : (arguments[0] && arguments[0].url) || '';\n"
    "      if (u.indexOf('/youtubei/v1/player') !== -1) {\n"
    "        p.then(function(r){ try { r.clone().json().then(tryCapture).catch(function(){}); } catch(e){} }).catch(function(){});\n"
    "      }\n"
    "    } catch(e){}\n"
    "    return p;\n"
    "  };\n"
    "}\n"
    "var origOpen = XMLHttpRequest.prototype.open;\n"
    "XMLHttpRequest.prototype.open = function(m, u){\n"
    "  this.__idUrl = String(u || '');\n"
    "  return origOpen.apply(this, arguments);\n"
    "};\n"
    "var origSend = XMLHttpRequest.prototype.send;\n"
    "XMLHttpRequest.prototype.send = function(){\n"
    "  if (this.__idUrl && this.__idUrl.indexOf('/youtubei/v1/player') !== -1) {\n"
    "    this.addEventListener('load', function(){\n"
    "      try { tryCapture(JSON.parse(this.responseText)); } catch(e){}\n"
    "    });\n"
    "  }\n"
    "  return origSend.apply(this, arguments);\n"
    "};\n"
    "function extractFromYT(resp){\n"
    "  if (!resp || typeof resp !== 'object') return null;\n"
    "  var ps = resp.playabilityStatus || {};\n"
    "  var vd = resp.videoDetails || {};\n"
    "  var sd = resp.streamingData || {};\n"
    "  var formats = [];\n"
    "  var seen = {};\n"
    "  var adaptive = Array.isArray(sd.adaptiveFormats) ? sd.adaptiveFormats : [];\n"
    "  for (var i = 0; i < adaptive.length; i++) {\n"
    "    var f = adaptive[i];\n"
    "    var url = typeof f.url === 'string' ? f.url.trim() : '';\n"
    "    var mime = String(f.mimeType || '').toLowerCase();\n"
    "    if (!url || url.indexOf('http') !== 0 || mime.indexOf('audio') === -1) continue;\n"
    "    var id = String(f.itag || ('a' + i));\n"
    "    if (seen[id]) continue;\n"
    "    seen[id] = 1;\n"
    "    var ext = mime.indexOf('mp4') !== -1 ? 'm4a' : (mime.indexOf('opus') !== -1 ? 'opus' : (mime.indexOf('webm') !== -1 ? 'webm' : 'm4a'));\n"
    "    var br = Number(f.averageBitrate || f.bitrate || 0);\n"
    "    var kbps = br > 0 ? Math.round(br / 1000) + ' kbps' : 'Audio';\n"
    "    var sz = Number(f.contentLength || 0);\n"
    "    formats.push({ id: id, ext: ext, quality: kbps + ' · ' + ext.toUpperCase(), download_url: url, filesize: sz > 0 ? sz : 0 });\n"
    "  }\n"
    "  var muxed = Array.isArray(sd.formats) ? sd.formats : [];\n"
    "  for (var j = 0; j < muxed.length; j++) {\n"
    "    var v = muxed[j];\n"
    "    var vurl = typeof v.url === 'string' ? v.url.trim() : '';\n"
    "    var vmime = String(v.mimeType || '').toLowerCase();\n"
    "    if (!vurl || vurl.indexOf('http') !== 0) continue;\n"
    "    var vid = String(v.itag || ('v' + j));\n"
    "    if (seen[vid]) continue;\n"
    "    seen[vid] = 1;\n"
    "    var vext = vmime.indexOf('mp4') !== -1 ? 'mp4' : (vmime.indexOf('webm') !== -1 ? 'webm' : 'mp4');\n"
    "    var vsz = Number(v.contentLength || 0);\n"
    "    formats.push({ id: vid, ext: vext, quality: String(v.qualityLabel || v.quality || 'MP4'), download_url: vurl, filesize: vsz > 0 ? vsz : 0 });\n"
    "  }\n"
    "  var thumbs = (vd.thumbnail && Array.isArray(vd.thumbnail.thumbnails)) ? vd.thumbnail.thumbnails : [];\n"
    "  var thumb = thumbs.length ? (thumbs[thumbs.length - 1].url || '') : '';\n"
    "  var reason = String(ps.reason || '');\n"
    "  var loginReq = (ps.status === 'LOGIN_REQUIRED') || /sign in|bot/i.test(reason);\n"
    "  return {\n"
    "    title: String(vd.title || document.title || ''),\n"
    "    artist: String(vd.author || ''),\n"
    "    thumbnail: thumb,\n"
    "    duration: Number(vd.lengthSeconds || 0) || 0,\n"
    "    formats: formats,\n"
    "    playabilityStatus: String(ps.status || ''),\n"
    "    reason: reason,\n"
    "    loginRequired: loginReq,\n"
    "    userAgent: navigator.userAgent || '',\n"
    "    pageUrl: location.href || ''\n"
    "  };\n"
    "}\n"
    "function scan(){\n"
    "  try {\n"
    "    var yt = lastPlayerResp || window.ytInitialPlayerResponse;\n"
    "    if (!yt && window.ytplayer && window.ytplayer.config && window.ytplayer.config.args && window.ytplayer.config.args.raw_player_response) {\n"
    "      yt = window.ytplayer.config.args.raw_player_response;\n"
    "    }\n"
    "    var out = yt ? extractFromYT(yt) : null;\n"
    "    if (!out || out.formats.length === 0) {\n"
    "      var domFormats = [];\n"
    "      var seenUrl = {};\n"
    "      var els = document.querySelectorAll('audio, video');\n"
    "      for (var k = 0; k < els.length; k++) {\n"
    "        var el = els[k];\n"
    "        var src = el.currentSrc || el.src || '';\n"
    "        if (!src || src.indexOf('http') !== 0 || seenUrl[src]) continue;\n"
    "        seenUrl[src] = 1;\n"
    "        var isVid = el.tagName.toLowerCase() === 'video';\n"
    "        var ext = isVid ? 'mp4' : 'mp3';\n"
    "        var m = /\\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(src);\n"
    "        if (m) ext = m[1].toLowerCase();\n"
    "        domFormats.push({ id: 'dom-' + k, ext: ext, quality: (isVid ? 'Video' : 'Audio') + ' · ' + ext.toUpperCase(), download_url: src, filesize: 0 });\n"
    "      }\n"
    "      if (domFormats.length > 0) {\n"
    "        out = { title: document.title || 'Media', artist: location.hostname || '', thumbnail: '', duration: 0, formats: domFormats, playabilityStatus: 'OK', reason: '', loginRequired: false, userAgent: navigator.userAgent || '', pageUrl: location.href || '' };\n"
    "      }\n"
    "    }\n"
    "    if (out && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.idSniff) {\n"
    "      window.webkit.messageHandlers.idSniff.postMessage(out);\n"
    "    }\n"
    "  } catch(e){}\n"
    "}\n"
    "window.addEventListener('yt-navigate-finish', function(){ lastPlayerResp = null; setTimeout(scan, 400); });\n"
    "window.addEventListener('load', function(){ setTimeout(scan, 350); });\n"
    "setInterval(scan, 1600);\n"
    "setTimeout(scan, 300);\n"
    "})();";
}

static NSURL *IDBrowserDownloadsDir(void) {
  NSURL *docs = [[[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *d = [docs URLByAppendingPathComponent:@"Downloads" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:d withIntermediateDirectories:YES attributes:nil error:nil];
  return d;
}

static NSString *IDBrowserSafeFileKey(NSString *raw) {
  NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:@"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"];
  NSMutableString *out = [NSMutableString string];
  for (NSUInteger i = 0; i < raw.length; i++) {
    unichar c = [raw characterAtIndex:i];
    [out appendString:[allowed characterIsMember:c] ? [NSString stringWithCharacters:&c length:1] : @"_"];
  }
  return out.length > 0 ? out : [[NSUUID UUID] UUIDString];
}

static NSString *IDBrowserDetectExt(NSURL *fileURL, NSString *mime, NSString *fallback) {
  NSData *head = nil;
  NSFileHandle *fh = [NSFileHandle fileHandleForReadingFromURL:fileURL error:nil];
  if (fh) {
    if (@available(iOS 13.4, *)) {
      head = [fh readDataUpToLength:16 error:nil];
      [fh closeAndReturnError:nil];
    } else {
      head = [fh readDataOfLength:16];
      [fh closeFile];
    }
  }
  if (head.length >= 12) {
    const uint8_t *b = (const uint8_t *)head.bytes;
    if (memcmp(b + 4, "ftyp", 4) == 0) {
      NSString *fb = (fallback ?: @"").lowercaseString;
      if ([fb isEqualToString:@"mp4"] || [fb isEqualToString:@"mov"] || [fb isEqualToString:@"m4v"]) return fb;
      return @"m4a";
    }
    if (memcmp(b, "fLaC", 4) == 0) return @"flac";
    if (memcmp(b, "RIFF", 4) == 0 && memcmp(b + 8, "WAVE", 4) == 0) return @"wav";
    if (memcmp(b, "OggS", 4) == 0) return @"ogg";
    if (b[0] == 0x1A && b[1] == 0x45 && b[2] == 0xDF && b[3] == 0xA3) return @"webm";
    if (memcmp(b, "ID3", 3) == 0) return @"mp3";
    if (b[0] == 0xFF && (b[1] & 0xE0) == 0xE0) return @"mp3";
  }
  NSString *m = (mime ?: @"").lowercaseString;
  if ([m containsString:@"mp4"] || [m containsString:@"m4a"]) return ([fallback.lowercaseString isEqualToString:@"mp4"] ? @"mp4" : @"m4a");
  if ([m containsString:@"mpeg"] || [m containsString:@"mp3"]) return @"mp3";
  if ([m containsString:@"webm"]) return @"webm";
  if ([m containsString:@"opus"] || [m containsString:@"ogg"]) return @"opus";
  return fallback.length > 0 ? fallback.lowercaseString : @"m4a";
}

@implementation IDBrowserViewController

- (void)viewDidLoad {
  [super viewDidLoad];
  self.view.backgroundColor = [UIColor colorWithRed:0.05 green:0.06 blue:0.09 alpha:1.0];
  self.wkDownloads = [NSMutableDictionary dictionary];

  // Top navigation bar
  UIView *topBar = [[UIView alloc] init];
  topBar.translatesAutoresizingMaskIntoConstraints = NO;
  topBar.backgroundColor = [UIColor colorWithRed:0.08 green:0.10 blue:0.15 alpha:1.0];

  UIButton *closeBtn = [self makeNavButton:@"✕" action:@selector(handleClose)];
  self.backBtn = [self makeNavButton:@"‹" action:@selector(handleBack)];
  self.fwdBtn = [self makeNavButton:@"›" action:@selector(handleForward)];
  UIButton *reloadBtn = [self makeNavButton:@"↻" action:@selector(handleReload)];

  self.urlField = [[UITextField alloc] init];
  self.urlField.translatesAutoresizingMaskIntoConstraints = NO;
  self.urlField.backgroundColor = [UIColor colorWithWhite:1.0 alpha:0.10];
  self.urlField.textColor = [UIColor whiteColor];
  self.urlField.font = [UIFont systemFontOfSize:13.5];
  self.urlField.layer.cornerRadius = 10;
  self.urlField.autocapitalizationType = UITextAutocapitalizationTypeNone;
  self.urlField.autocorrectionType = UITextAutocorrectionTypeNo;
  self.urlField.keyboardType = UIKeyboardTypeWebSearch;
  self.urlField.returnKeyType = UIReturnKeyGo;
  self.urlField.clearButtonMode = UITextFieldViewModeWhileEditing;
  self.urlField.leftView = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 10, 1)];
  self.urlField.leftViewMode = UITextFieldViewModeAlways;
  self.urlField.attributedPlaceholder = [[NSAttributedString alloc]
    initWithString:@"ابحث أو أدخل رابطاً..."
        attributes:@{ NSForegroundColorAttributeName: [UIColor colorWithWhite:0.6 alpha:1.0] }];
  self.urlField.delegate = self;

  self.progressBar = [[UIProgressView alloc] initWithProgressViewStyle:UIProgressViewStyleBar];
  self.progressBar.translatesAutoresizingMaskIntoConstraints = NO;
  self.progressBar.progressTintColor = [UIColor colorWithRed:0.98 green:0.18 blue:0.28 alpha:1.0];
  self.progressBar.trackTintColor = [UIColor clearColor];

  // Configure WKWebView with shared persistent WKWebsiteDataStore.defaultDataStore
  WKWebViewConfiguration *cfg = [[WKWebViewConfiguration alloc] init];
  cfg.websiteDataStore = [WKWebsiteDataStore defaultDataStore];
  cfg.allowsInlineMediaPlayback = YES;
  cfg.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;

  WKUserScript *sniffScript = [[WKUserScript alloc]
    initWithSource:IDBrowserSnifferScript()
     injectionTime:WKUserScriptInjectionTimeAtDocumentStart
  forMainFrameOnly:YES];
  [cfg.userContentController addUserScript:sniffScript];
  IDWeakScriptMessageHandler *weakHandler = [[IDWeakScriptMessageHandler alloc] initWithDelegate:self];
  [cfg.userContentController addScriptMessageHandler:weakHandler name:@"idSniff"];

  self.webView = [[WKWebView alloc] initWithFrame:CGRectZero configuration:cfg];
  self.webView.translatesAutoresizingMaskIntoConstraints = NO;
  self.webView.navigationDelegate = self;
  self.webView.UIDelegate = self;
  self.webView.allowsBackForwardNavigationGestures = YES;
  self.webView.backgroundColor = [UIColor blackColor];
  [self.webView addObserver:self forKeyPath:@"estimatedProgress" options:NSKeyValueObservingOptionNew context:nil];

  // Floating "تنزيل الوسائط" pill button
  self.sniffBtn = [UIButton buttonWithType:UIButtonTypeSystem];
  self.sniffBtn.translatesAutoresizingMaskIntoConstraints = NO;
  self.sniffBtn.backgroundColor = [UIColor colorWithRed:0.98 green:0.18 blue:0.28 alpha:0.96];
  [self.sniffBtn setTitle:@"⬇ تنزيل الوسائط" forState:UIControlStateNormal];
  [self.sniffBtn setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
  self.sniffBtn.titleLabel.font = [UIFont boldSystemFontOfSize:14.5];
  self.sniffBtn.layer.cornerRadius = 24;
  self.sniffBtn.layer.shadowColor = [UIColor blackColor].CGColor;
  self.sniffBtn.layer.shadowOpacity = 0.45;
  self.sniffBtn.layer.shadowRadius = 10;
  self.sniffBtn.layer.shadowOffset = CGSizeMake(0, 4);
  self.sniffBtn.contentEdgeInsets = UIEdgeInsetsMake(0, 18, 0, 18);
  self.sniffBtn.hidden = YES;
  [self.sniffBtn addTarget:self action:@selector(openSniffedPicker) forControlEvents:UIControlEventTouchUpInside];

  // Toast banner
  self.toastLabel = [[UILabel alloc] init];
  self.toastLabel.translatesAutoresizingMaskIntoConstraints = NO;
  self.toastLabel.backgroundColor = [UIColor colorWithRed:0.10 green:0.65 blue:0.35 alpha:0.95];
  self.toastLabel.textColor = [UIColor whiteColor];
  self.toastLabel.font = [UIFont boldSystemFontOfSize:13];
  self.toastLabel.textAlignment = NSTextAlignmentCenter;
  self.toastLabel.layer.cornerRadius = 16;
  self.toastLabel.clipsToBounds = YES;
  self.toastLabel.alpha = 0.0;

  [self.view addSubview:topBar];
  [topBar addSubview:closeBtn];
  [topBar addSubview:self.backBtn];
  [topBar addSubview:self.fwdBtn];
  [topBar addSubview:self.urlField];
  [topBar addSubview:reloadBtn];
  [self.view addSubview:self.progressBar];
  [self.view addSubview:self.webView];
  [self.view addSubview:self.sniffBtn];
  [self.view addSubview:self.toastLabel];

  [NSLayoutConstraint activateConstraints:@[
    [topBar.topAnchor constraintEqualToAnchor:self.view.topAnchor],
    [topBar.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
    [topBar.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor],
    [topBar.bottomAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.topAnchor constant:52],

    [closeBtn.leadingAnchor constraintEqualToAnchor:topBar.leadingAnchor constant:8],
    [closeBtn.bottomAnchor constraintEqualToAnchor:topBar.bottomAnchor constant:-8],
    [closeBtn.widthAnchor constraintEqualToConstant:34],
    [closeBtn.heightAnchor constraintEqualToConstant:34],

    [self.backBtn.leadingAnchor constraintEqualToAnchor:closeBtn.trailingAnchor constant:4],
    [self.backBtn.bottomAnchor constraintEqualToAnchor:topBar.bottomAnchor constant:-8],
    [self.backBtn.widthAnchor constraintEqualToConstant:30],
    [self.backBtn.heightAnchor constraintEqualToConstant:34],

    [self.fwdBtn.leadingAnchor constraintEqualToAnchor:self.backBtn.trailingAnchor constant:2],
    [self.fwdBtn.bottomAnchor constraintEqualToAnchor:topBar.bottomAnchor constant:-8],
    [self.fwdBtn.widthAnchor constraintEqualToConstant:30],
    [self.fwdBtn.heightAnchor constraintEqualToConstant:34],

    [reloadBtn.trailingAnchor constraintEqualToAnchor:topBar.trailingAnchor constant:-8],
    [reloadBtn.bottomAnchor constraintEqualToAnchor:topBar.bottomAnchor constant:-8],
    [reloadBtn.widthAnchor constraintEqualToConstant:34],
    [reloadBtn.heightAnchor constraintEqualToConstant:34],

    [self.urlField.leadingAnchor constraintEqualToAnchor:self.fwdBtn.trailingAnchor constant:6],
    [self.urlField.trailingAnchor constraintEqualToAnchor:reloadBtn.leadingAnchor constant:-6],
    [self.urlField.bottomAnchor constraintEqualToAnchor:topBar.bottomAnchor constant:-8],
    [self.urlField.heightAnchor constraintEqualToConstant:34],

    [self.progressBar.topAnchor constraintEqualToAnchor:topBar.bottomAnchor],
    [self.progressBar.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
    [self.progressBar.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor],
    [self.progressBar.heightAnchor constraintEqualToConstant:2],

    [self.webView.topAnchor constraintEqualToAnchor:self.progressBar.bottomAnchor],
    [self.webView.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
    [self.webView.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor],
    [self.webView.bottomAnchor constraintEqualToAnchor:self.view.bottomAnchor],

    [self.sniffBtn.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor constant:-18],
    [self.sniffBtn.bottomAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.bottomAnchor constant:-18],
    [self.sniffBtn.heightAnchor constraintEqualToConstant:48],

    [self.toastLabel.centerXAnchor constraintEqualToAnchor:self.view.centerXAnchor],
    [self.toastLabel.topAnchor constraintEqualToAnchor:topBar.bottomAnchor constant:12],
    [self.toastLabel.widthAnchor constraintLessThanOrEqualToAnchor:self.view.widthAnchor constant:-32],
    [self.toastLabel.heightAnchor constraintEqualToConstant:34],
  ]];

  NSString *start = self.initialURL.length > 0 ? self.initialURL : @"https://m.youtube.com";
  [self navigateToInput:start];
}

- (void)dealloc {
  @try {
    [self.webView removeObserver:self forKeyPath:@"estimatedProgress"];
    [self.webView.configuration.userContentController removeScriptMessageHandlerForName:@"idSniff"];
  } @catch (__unused NSException *e) {}
}

- (UIButton *)makeNavButton:(NSString *)title action:(SEL)sel {
  UIButton *b = [UIButton buttonWithType:UIButtonTypeSystem];
  b.translatesAutoresizingMaskIntoConstraints = NO;
  [b setTitle:title forState:UIControlStateNormal];
  [b setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
  b.titleLabel.font = [UIFont boldSystemFontOfSize:19];
  [b addTarget:self action:sel forControlEvents:UIControlEventTouchUpInside];
  return b;
}

- (void)navigateToInput:(NSString *)raw {
  NSString *trimmed = [raw stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  if (trimmed.length == 0) return;
  NSURL *url = nil;
  if ([trimmed hasPrefix:@"http://"] || [trimmed hasPrefix:@"https://"]) {
    url = [NSURL URLWithString:trimmed];
  } else if ([trimmed containsString:@"."] && ![trimmed containsString:@" "]) {
    url = [NSURL URLWithString:[@"https://" stringByAppendingString:trimmed]];
  } else {
    NSString *q = [trimmed stringByAddingPercentEncodingWithAllowedCharacters:[NSCharacterSet URLQueryAllowedCharacterSet]];
    url = [NSURL URLWithString:[NSString stringWithFormat:@"https://www.google.com/search?q=%@", q ?: @""]];
  }
  if (url) {
    self.urlField.text = url.absoluteString;
    [self.webView loadRequest:[NSURLRequest requestWithURL:url]];
  }
}

- (BOOL)textFieldShouldReturn:(UITextField *)textField {
  [textField resignFirstResponder];
  [self navigateToInput:textField.text ?: @""];
  return YES;
}

- (void)handleClose { [self dismissViewControllerAnimated:YES completion:nil]; }
- (void)handleBack { if (self.webView.canGoBack) [self.webView goBack]; }
- (void)handleForward { if (self.webView.canGoForward) [self.webView goForward]; }
- (void)handleReload { [self.webView reload]; }

- (void)observeValueForKeyPath:(NSString *)keyPath ofObject:(id)object change:(NSDictionary *)change context:(void *)context {
  if ([keyPath isEqualToString:@"estimatedProgress"]) {
    float p = (float)self.webView.estimatedProgress;
    self.progressBar.hidden = (p >= 1.0);
    [self.progressBar setProgress:p animated:YES];
  }
}

- (void)showToast:(NSString *)text isError:(BOOL)isError {
  dispatch_async(dispatch_get_main_queue(), ^{
    self.toastLabel.text = [NSString stringWithFormat:@"  %@  ", text ?: @""];
    self.toastLabel.backgroundColor = isError
      ? [UIColor colorWithRed:0.85 green:0.18 blue:0.22 alpha:0.95]
      : [UIColor colorWithRed:0.10 green:0.65 blue:0.35 alpha:0.95];
    [UIView animateWithDuration:0.2 animations:^{ self.toastLabel.alpha = 1.0; }];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(2.8 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
      [UIView animateWithDuration:0.25 animations:^{ self.toastLabel.alpha = 0.0; }];
    });
  });
}

// MARK: WKScriptMessageHandler (Media Sniffer)
- (void)userContentController:(WKUserContentController *)userContentController
      didReceiveScriptMessage:(WKScriptMessage *)message {
  if (![message.name isEqualToString:@"idSniff"]) return;
  if (![message.body isKindOfClass:[NSDictionary class]]) return;
  NSDictionary *body = (NSDictionary *)message.body;
  NSArray *fmts = [body[@"formats"] isKindOfClass:[NSArray class]] ? body[@"formats"] : @[];
  if (fmts.count > 0) {
    self.latestSniffed = body;
    dispatch_async(dispatch_get_main_queue(), ^{
      [self.sniffBtn setTitle:[NSString stringWithFormat:@"⬇ تنزيل الوسائط (%lu)", (unsigned long)fmts.count]
                     forState:UIControlStateNormal];
      self.sniffBtn.hidden = NO;
    });
  }
}

- (void)openSniffedPicker {
  NSDictionary *snap = self.latestSniffed;
  NSArray *fmts = [snap[@"formats"] isKindOfClass:[NSArray class]] ? snap[@"formats"] : @[];
  if (fmts.count == 0) return;

  IDFormatPickerSheet *sheet = [[IDFormatPickerSheet alloc] init];
  sheet.mediaTitle = [snap[@"title"] isKindOfClass:[NSString class]] ? snap[@"title"] : @"";
  sheet.mediaArtist = [snap[@"artist"] isKindOfClass:[NSString class]] ? snap[@"artist"] : @"";
  sheet.formats = fmts;
  __weak typeof(self) weakSelf = self;
  sheet.onSelectFormat = ^(NSDictionary *fmt) {
    __strong typeof(weakSelf) s = weakSelf;
    if (!s || !s.onDownloadFormat) return;
    [s showToast:@"جاري التنزيل في الخلفية..." isError:NO];
    s.onDownloadFormat(@{
      @"format": fmt,
      @"title": snap[@"title"] ?: @"Media",
      @"artist": snap[@"artist"] ?: @"",
      @"thumbnail": snap[@"thumbnail"] ?: @"",
      @"duration": snap[@"duration"] ?: @(0),
      @"userAgent": snap[@"userAgent"] ?: @"",
    });
  };
  sheet.modalPresentationStyle = UIModalPresentationPageSheet;
  [self presentViewController:sheet animated:YES completion:nil];
}

// MARK: WKNavigationDelegate + Direct Download Interception (iOS 15+)
- (void)webView:(WKWebView *)webView didCommitNavigation:(WKNavigation *)navigation {
  if (!self.urlField.isFirstResponder && webView.URL.absoluteString.length > 0) {
    self.urlField.text = webView.URL.absoluteString;
  }
  self.backBtn.alpha = webView.canGoBack ? 1.0 : 0.35;
  self.fwdBtn.alpha = webView.canGoForward ? 1.0 : 0.35;
  self.sniffBtn.hidden = YES;
  self.latestSniffed = nil;
}

- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
  if (!self.urlField.isFirstResponder && webView.URL.absoluteString.length > 0) {
    self.urlField.text = webView.URL.absoluteString;
  }
  self.backBtn.alpha = webView.canGoBack ? 1.0 : 0.35;
  self.fwdBtn.alpha = webView.canGoForward ? 1.0 : 0.35;
}

- (WKWebView *)webView:(WKWebView *)webView
createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration
   forNavigationAction:(WKNavigationAction *)navigationAction
        windowFeatures:(WKWindowFeatures *)windowFeatures {
  if (!navigationAction.targetFrame.isMainFrame && navigationAction.request.URL) {
    [webView loadRequest:navigationAction.request];
  }
  return nil;
}

- (void)webView:(WKWebView *)webView
decidePolicyForNavigationResponse:(WKNavigationResponse *)navigationResponse
decisionHandler:(void (^)(WKNavigationResponsePolicy))decisionHandler {
  NSURLResponse *resp = navigationResponse.response;
  NSString *mime = (resp.MIMEType ?: @"").lowercaseString;
  NSString *ext = (resp.URL.pathExtension ?: @"").lowercaseString;
  BOOL isMediaExt = [@[@"mp3", @"m4a", @"aac", @"wav", @"flac", @"ogg", @"opus", @"mp4", @"mov", @"webm", @"mkv"] containsObject:ext];
  BOOL isMediaMime = ([mime hasPrefix:@"audio/"] || [mime hasPrefix:@"video/"]);
  BOOL isAttachment = NO;
  if ([resp isKindOfClass:[NSHTTPURLResponse class]]) {
    NSString *cd = [[(NSHTTPURLResponse *)resp valueForHTTPHeaderField:@"Content-Disposition"] lowercaseString];
    if ([cd containsString:@"attachment"]) isAttachment = YES;
  }
  if (!navigationResponse.canShowMIMEType || isMediaExt || isMediaMime || isAttachment) {
    if (@available(iOS 14.5, *)) {
      [self showToast:@"جاري تنزيل الملف..." isError:NO];
      decisionHandler(WKNavigationResponsePolicyDownload);
      return;
    }
  }
  decisionHandler(WKNavigationResponsePolicyAllow);
}

- (void)webView:(WKWebView *)webView navigationResponse:(WKNavigationResponse *)navigationResponse didBecomeDownload:(WKDownload *)download API_AVAILABLE(ios(14.5)) {
  download.delegate = self;
}

- (void)webView:(WKWebView *)webView navigationAction:(WKNavigationAction *)navigationAction didBecomeDownload:(WKDownload *)download API_AVAILABLE(ios(14.5)) {
  download.delegate = self;
}

- (void)download:(WKDownload *)download
decideDestinationUsingResponse:(NSURLResponse *)response
suggestedFilename:(NSString *)suggestedFilename
completionHandler:(void (^)(NSURL * _Nullable))completionHandler API_AVAILABLE(ios(14.5)) {
  NSString *tid = [NSString stringWithFormat:@"web-%lld", (long long)([[NSDate date] timeIntervalSince1970] * 1000.0)];
  NSString *rawExt = suggestedFilename.pathExtension.lowercaseString;
  if (rawExt.length == 0) rawExt = response.URL.pathExtension.lowercaseString;
  if (rawExt.length == 0) rawExt = @"mp3";
  NSString *fileName = [NSString stringWithFormat:@"%@.%@", IDBrowserSafeFileKey(tid), rawExt];
  NSURL *dest = [IDBrowserDownloadsDir() URLByAppendingPathComponent:fileName];
  [[NSFileManager defaultManager] removeItemAtURL:dest error:nil];

  NSString *cleanTitle = [suggestedFilename stringByDeletingPathExtension];
  if (cleanTitle.length == 0) cleanTitle = @"Downloaded Media";
  self.wkDownloads[[NSValue valueWithNonretainedObject:download]] = @{
    @"id": tid,
    @"title": cleanTitle,
    @"artist": response.URL.host ?: @"Web",
    @"ext": rawExt,
    @"mime": response.MIMEType ?: @"",
    @"dest": dest,
    @"fileName": fileName,
  };
  completionHandler(dest);
}

- (void)downloadDidFinish:(WKDownload *)download API_AVAILABLE(ios(14.5)) {
  NSValue *key = [NSValue valueWithNonretainedObject:download];
  NSDictionary *info = self.wkDownloads[key];
  [self.wkDownloads removeObjectForKey:key];
  if (!info) return;

  NSURL *dest = info[@"dest"];
  NSString *trueExt = IDBrowserDetectExt(dest, info[@"mime"], info[@"ext"]);
  NSString *fileName = info[@"fileName"];
  if (![trueExt isEqualToString:info[@"ext"]]) {
    NSString *newName = [NSString stringWithFormat:@"%@.%@", IDBrowserSafeFileKey(info[@"id"]), trueExt];
    NSURL *newDest = [IDBrowserDownloadsDir() URLByAppendingPathComponent:newName];
    [[NSFileManager defaultManager] removeItemAtURL:newDest error:nil];
    if ([[NSFileManager defaultManager] moveItemAtURL:dest toURL:newDest error:nil]) {
      dest = newDest;
      fileName = newName;
    }
  }

  AVURLAsset *asset = [AVURLAsset URLAssetWithURL:dest options:nil];
  double dur = CMTimeGetSeconds(asset.duration);
  if (!isfinite(dur) || dur < 0) dur = 0;

  [self showToast:@"✓ تم الحفظ في ملفاتي بدون إنترنت" isError:NO];
  if (self.onWKDownloadComplete) {
    self.onWKDownloadComplete(@{
      @"id": info[@"id"],
      @"title": info[@"title"],
      @"artist": info[@"artist"],
      @"duration": @(dur),
      @"thumbnail": @"",
      @"localFileName": fileName,
      @"localPath": dest.path,
      @"ext": trueExt,
    });
  }
}

- (void)download:(WKDownload *)download didFailWithError:(NSError *)error resumeData:(NSData *)resumeData API_AVAILABLE(ios(14.5)) {
  NSValue *key = [NSValue valueWithNonretainedObject:download];
  [self.wkDownloads removeObjectForKey:key];
  [self showToast:@"تعذّر تنزيل الملف" isError:YES];
  if (self.onWKDownloadError) {
    self.onWKDownloadError(error.localizedDescription ?: @"Download failed");
  }
}

@end

// MARK: - IDBrowserModule (React Native Bridge + Background WKWebView Extractor + Session Downloader)
@interface IDBrowserModule () <WKNavigationDelegate, WKScriptMessageHandler, NSURLSessionDownloadDelegate>
@property (nonatomic, assign) BOOL hasListeners;
@property (nonatomic, weak) IDBrowserViewController *activeBrowserVC;

// Hidden background WKWebView extractor state
@property (nonatomic, strong) WKWebView *hiddenWebView;
@property (nonatomic, copy) RCTPromiseResolveBlock extractResolve;
@property (nonatomic, copy) RCTPromiseRejectBlock extractReject;
@property (nonatomic, strong) NSTimer *extractTimeout;
@property (nonatomic, strong) NSDictionary *lastHiddenResult;

// Cookie-aware NSURLSession downloader
@property (nonatomic, strong) NSURLSession *dlSession;
@property (nonatomic, strong) NSMutableDictionary<NSNumber *, NSDictionary *> *taskMap;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSNumber *> *lastProgressEmit;
@end

@implementation IDBrowserModule

RCT_EXPORT_MODULE(IDBrowserModule);

+ (BOOL)requiresMainQueueSetup { return YES; }

- (NSArray<NSString *> *)supportedEvents {
  return @[@"onBrowserDownloadProgress", @"onBrowserDownloadComplete", @"onBrowserDownloadError"];
}

- (void)startObserving { _hasListeners = YES; }
- (void)stopObserving { _hasListeners = NO; }

- (instancetype)init {
  self = [super init];
  if (self) {
    _taskMap = [NSMutableDictionary dictionary];
    _lastProgressEmit = [NSMutableDictionary dictionary];
    NSURLSessionConfiguration *cfg = [NSURLSessionConfiguration defaultSessionConfiguration];
    cfg.discretionary = NO;
    cfg.waitsForConnectivity = YES;
    cfg.timeoutIntervalForRequest = 30.0;
    cfg.timeoutIntervalForResource = 600.0;
    cfg.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
    cfg.HTTPCookieAcceptPolicy = NSHTTPCookieAcceptPolicyNever;
    cfg.HTTPShouldSetCookies = NO;
    _dlSession = [NSURLSession sessionWithConfiguration:cfg delegate:self delegateQueue:nil];
  }
  return self;
}

- (void)invalidate {
  [_dlSession invalidateAndCancel];
  _dlSession = nil;
  dispatch_async(dispatch_get_main_queue(), ^{
    [self cleanupHiddenWebView];
  });
  [super invalidate];
}

- (UIViewController *)topVC {
  UIWindow *win = nil;
  for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
    if ([s isKindOfClass:[UIWindowScene class]]) {
      for (UIWindow *w in ((UIWindowScene *)s).windows) {
        if (w.isKeyWindow) { win = w; break; }
      }
    }
    if (win) break;
  }
  UIViewController *vc = win.rootViewController;
  while (vc.presentedViewController) vc = vc.presentedViewController;
  return vc;
}

- (UIWindow *)keyWindow {
  for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
    if ([s isKindOfClass:[UIWindowScene class]]) {
      for (UIWindow *w in ((UIWindowScene *)s).windows) {
        if (w.isKeyWindow) return w;
      }
    }
  }
  return nil;
}

// MARK: 1. Present Visible Full-Screen In-App Browser
RCT_EXPORT_METHOD(openBrowser:(NSString *)urlStr) {
  dispatch_async(dispatch_get_main_queue(), ^{
    UIViewController *top = [self topVC];
    if (!top) return;

    IDBrowserViewController *vc = [[IDBrowserViewController alloc] init];
    vc.initialURL = urlStr.length > 0 ? urlStr : @"https://m.youtube.com";
    vc.modalPresentationStyle = UIModalPresentationFullScreen;
    self.activeBrowserVC = vc;

    __weak typeof(self) weakSelf = self;
    vc.onDownloadFormat = ^(NSDictionary *payload) {
      __strong typeof(weakSelf) s = weakSelf;
      if (!s) return;
      NSDictionary *fmt = payload[@"format"];
      NSString *dlUrl = [fmt[@"download_url"] isKindOfClass:[NSString class]] ? fmt[@"download_url"] : @"";
      NSString *ext = [fmt[@"ext"] isKindOfClass:[NSString class]] ? fmt[@"ext"] : @"m4a";
      double fsize = [fmt[@"filesize"] respondsToSelector:@selector(doubleValue)] ? [fmt[@"filesize"] doubleValue] : 0;
      double dur = [payload[@"duration"] respondsToSelector:@selector(doubleValue)] ? [payload[@"duration"] doubleValue] : 0;
      NSString *tid = [NSString stringWithFormat:@"web-%lld", (long long)([[NSDate date] timeIntervalSince1970] * 1000.0)];
      [s startSessionDownload:tid
                          url:dlUrl
                          ext:ext
                        title:payload[@"title"] ?: @"Media"
                       artist:payload[@"artist"] ?: @""
                    thumbnail:payload[@"thumbnail"] ?: @""
                     duration:dur
                     filesize:fsize
                    userAgent:payload[@"userAgent"] ?: @""];
    };
    vc.onWKDownloadComplete = ^(NSDictionary *fileInfo) {
      __strong typeof(weakSelf) s = weakSelf;
      if (s && s->_hasListeners) {
        [s sendEventWithName:@"onBrowserDownloadComplete" body:fileInfo];
      }
    };
    vc.onWKDownloadError = ^(NSString *errMsg) {
      __strong typeof(weakSelf) s = weakSelf;
      if (s && s->_hasListeners) {
        [s sendEventWithName:@"onBrowserDownloadError" body:@{ @"id": @"web", @"title": @"", @"error": errMsg ?: @"Error" }];
      }
    };

    [top presentViewController:vc animated:YES completion:nil];
  });
}

// MARK: 2. Hidden/Background WKWebView Extractor (Uses Shared WKWebsiteDataStore Cookies)
RCT_EXPORT_METHOD(extractURLFormats:(NSString *)urlStr
                           resolver:(RCTPromiseResolveBlock)resolve
                           rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self cleanupHiddenWebView];
    NSURL *url = [NSURL URLWithString:urlStr ?: @""];
    if (!url) {
      resolve(@{ @"ok": @NO, @"error": @"Invalid URL", @"formats": @[] });
      return;
    }

    self.extractResolve = resolve;
    self.extractReject = reject;
    self.lastHiddenResult = nil;

    WKWebViewConfiguration *cfg = [[WKWebViewConfiguration alloc] init];
    cfg.websiteDataStore = [WKWebsiteDataStore defaultDataStore];
    cfg.allowsInlineMediaPlayback = YES;
    cfg.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeAll;

    WKUserScript *sniffScript = [[WKUserScript alloc]
      initWithSource:IDBrowserSnifferScript()
       injectionTime:WKUserScriptInjectionTimeAtDocumentStart
    forMainFrameOnly:YES];
    [cfg.userContentController addUserScript:sniffScript];
    IDWeakScriptMessageHandler *weakHandler = [[IDWeakScriptMessageHandler alloc] initWithDelegate:self];
    [cfg.userContentController addScriptMessageHandler:weakHandler name:@"idSniff"];

    WKWebView *wv = [[WKWebView alloc] initWithFrame:CGRectMake(-10, -10, 1, 1) configuration:cfg];
    wv.navigationDelegate = self;
    wv.alpha = 0.01;
    wv.userInteractionEnabled = NO;
    self.hiddenWebView = wv;

    UIWindow *win = [self keyWindow];
    if (win) [win addSubview:wv];

    self.extractTimeout = [NSTimer scheduledTimerWithTimeInterval:16.0
                                                           target:self
                                                         selector:@selector(handleHiddenExtractTimeout)
                                                         userInfo:nil
                                                          repeats:NO];
    [wv loadRequest:[NSURLRequest requestWithURL:url]];
  });
}

- (void)cleanupHiddenWebView {
  [self.extractTimeout invalidate];
  self.extractTimeout = nil;
  if (self.hiddenWebView) {
    @try {
      [self.hiddenWebView.configuration.userContentController removeScriptMessageHandlerForName:@"idSniff"];
    } @catch (__unused NSException *e) {}
    [self.hiddenWebView stopLoading];
    [self.hiddenWebView removeFromSuperview];
    self.hiddenWebView = nil;
  }
}

- (void)finishHiddenExtractWithPayload:(NSDictionary *)payload {
  RCTPromiseResolveBlock res = self.extractResolve;
  self.extractResolve = nil;
  self.extractReject = nil;
  [self cleanupHiddenWebView];
  if (res) res(payload);
}

- (void)handleHiddenExtractTimeout {
  NSDictionary *last = self.lastHiddenResult;
  if (last) {
    [self finishHiddenExtractWithPayload:last];
  } else {
    [self finishHiddenExtractWithPayload:@{
      @"ok": @NO,
      @"error": @"timeout",
      @"formats": @[],
      @"loginRequired": @NO,
    }];
  }
}

- (void)userContentController:(WKUserContentController *)userContentController
      didReceiveScriptMessage:(WKScriptMessage *)message {
  if (![message.name isEqualToString:@"idSniff"]) return;
  if (!self.extractResolve || ![message.body isKindOfClass:[NSDictionary class]]) return;

  NSDictionary *body = (NSDictionary *)message.body;
  NSArray *fmts = [body[@"formats"] isKindOfClass:[NSArray class]] ? body[@"formats"] : @[];
  BOOL loginReq = [body[@"loginRequired"] boolValue];

  NSMutableDictionary *result = [body mutableCopy];
  result[@"ok"] = @(fmts.count > 0);
  self.lastHiddenResult = result;

  if (fmts.count > 0 || loginReq) {
    [self finishHiddenExtractWithPayload:result];
  }
}

- (void)webView:(WKWebView *)webView didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
  if (webView == self.hiddenWebView && self.extractResolve) {
    [self finishHiddenExtractWithPayload:@{
      @"ok": @NO,
      @"error": error.localizedDescription ?: @"Navigation failed",
      @"formats": @[],
      @"loginRequired": @NO,
    }];
  }
}

// MARK: 3. Download Using Shared WKWebView Cookies + Exact User-Agent + Bounded Range
RCT_EXPORT_METHOD(downloadWithBrowserSession:(NSString *)trackID
                                         url:(NSString *)urlStr
                                         ext:(NSString *)ext
                                       title:(NSString *)title
                                      artist:(NSString *)artist
                                   thumbnail:(NSString *)thumbnail
                                    duration:(double)duration
                                    filesize:(double)filesize
                                   userAgent:(NSString *)userAgent) {
  [self startSessionDownload:trackID
                         url:urlStr
                         ext:ext
                       title:title
                      artist:artist
                   thumbnail:thumbnail
                    duration:duration
                    filesize:filesize
                   userAgent:userAgent];
}

- (void)startSessionDownload:(NSString *)trackID
                         url:(NSString *)urlStr
                         ext:(NSString *)ext
                       title:(NSString *)title
                      artist:(NSString *)artist
                   thumbnail:(NSString *)thumbnail
                    duration:(double)duration
                    filesize:(double)filesize
                   userAgent:(NSString *)userAgent {
  NSURL *url = [NSURL URLWithString:urlStr ?: @""];
  if (!url) {
    dispatch_async(dispatch_get_main_queue(), ^{
      if (self->_hasListeners) {
        [self sendEventWithName:@"onBrowserDownloadError" body:@{ @"id": trackID ?: @"", @"title": title ?: @"", @"error": @"Invalid URL" }];
      }
    });
    return;
  }

  dispatch_async(dispatch_get_main_queue(), ^{
    [[WKWebsiteDataStore defaultDataStore].httpCookieStore getAllCookies:^(NSArray<NSHTTPCookie *> *cookies) {
      NSString *host = (url.host ?: @"").lowercaseString;
      NSMutableArray<NSString *> *pairs = [NSMutableArray array];
      for (NSHTTPCookie *c in cookies) {
        NSString *dom = (c.domain ?: @"").lowercaseString;
        if ([dom hasPrefix:@"."]) dom = [dom substringFromIndex:1];
        BOOL matchHost = (host.length > 0 && ([host isEqualToString:dom] || [host hasSuffix:[@"." stringByAppendingString:dom]]));
        BOOL matchYT = ([host containsString:@"googlevideo.com"] && ([dom isEqualToString:@"youtube.com"] || [dom isEqualToString:@"google.com"]));
        if (matchHost || matchYT) {
          [pairs addObject:[NSString stringWithFormat:@"%@=%@", c.name, c.value]];
        }
      }

      NSMutableDictionary<NSString *, NSString *> *hdrs = [NSMutableDictionary dictionary];
      if (userAgent.length > 0) {
        hdrs[@"User-Agent"] = userAgent;
      }
      if (pairs.count > 0) {
        hdrs[@"Cookie"] = [pairs componentsJoinedByString:@"; "];
      }
      if ([host containsString:@"googlevideo.com"] || [host containsString:@"youtube.com"]) {
        hdrs[@"Origin"] = @"https://m.youtube.com";
        hdrs[@"Referer"] = @"https://m.youtube.com/";
      }
      if (filesize > 1.0) {
        long long endByte = (long long)llround(filesize) - 1;
        if (endByte > 0) {
          hdrs[@"Range"] = [NSString stringWithFormat:@"bytes=0-%lld", endByte];
        }
      }

      NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url];
      req.HTTPShouldHandleCookies = NO;
      for (NSString *k in hdrs) {
        [req setValue:hdrs[k] forHTTPHeaderField:k];
      }

      NSURLSessionDownloadTask *task = [self->_dlSession downloadTaskWithRequest:req];
      task.taskDescription = trackID;
      @synchronized(self->_taskMap) {
        self->_taskMap[@(task.taskIdentifier)] = @{
          @"id": trackID ?: @"",
          @"ext": ext.length > 0 ? ext : @"m4a",
          @"title": title ?: @"Media",
          @"artist": artist ?: @"",
          @"thumbnail": thumbnail ?: @"",
          @"duration": @(duration),
          @"headers": [hdrs copy],
        };
      }
      [task resume];
    }];
  });
}

// Preserve Cookie, User-Agent, Origin, Referer, and Range across 302 redirects
- (void)URLSession:(NSURLSession *)session
              task:(NSURLSessionTask *)task
willPerformHTTPRedirection:(NSHTTPURLResponse *)response
        newRequest:(NSURLRequest *)request
 completionHandler:(void (^)(NSURLRequest * _Nullable))completionHandler {
  NSDictionary *info = nil;
  @synchronized(_taskMap) {
    info = _taskMap[@(task.taskIdentifier)];
  }
  NSDictionary *hdrs = info[@"headers"];
  if ([hdrs isKindOfClass:[NSDictionary class]] && hdrs.count > 0) {
    NSMutableURLRequest *mut = [request mutableCopy];
    mut.HTTPShouldHandleCookies = NO;
    for (NSString *k in hdrs) {
      NSString *v = hdrs[k];
      if ([k isKindOfClass:[NSString class]] && [v isKindOfClass:[NSString class]] && k.length > 0 && v.length > 0) {
        [mut setValue:v forHTTPHeaderField:k];
      }
    }
    completionHandler(mut);
    return;
  }
  completionHandler(request);
}

- (void)URLSession:(NSURLSession *)session
      downloadTask:(NSURLSessionDownloadTask *)downloadTask
      didWriteData:(int64_t)bytesWritten
 totalBytesWritten:(int64_t)totalBytesWritten
totalBytesExpectedToWrite:(int64_t)totalBytesExpectedToWrite {
  if (!_hasListeners) return;
  NSDictionary *info = nil;
  @synchronized(_taskMap) {
    info = _taskMap[@(downloadTask.taskIdentifier)];
  }
  if (!info) return;
  NSString *tid = info[@"id"];
  double p = totalBytesExpectedToWrite > 0
    ? (double)totalBytesWritten / (double)totalBytesExpectedToWrite
    : (0.05 + 0.85 * (1.0 - exp(-(double)totalBytesWritten / (5.0 * 1024.0 * 1024.0))));
  double clamped = MIN(MAX(p, 0.02), 0.99);
  NSTimeInterval now = CACurrentMediaTime();
  @synchronized(_lastProgressEmit) {
    NSNumber *prev = _lastProgressEmit[tid];
    if (prev && (now - prev.doubleValue) < 0.35 && clamped < 0.99) return;
    _lastProgressEmit[tid] = @(now);
  }
  dispatch_async(dispatch_get_main_queue(), ^{
    [self sendEventWithName:@"onBrowserDownloadProgress" body:@{
      @"id": tid,
      @"title": info[@"title"] ?: @"",
      @"progress": @(clamped),
    }];
  });
}

- (void)URLSession:(NSURLSession *)session
      downloadTask:(NSURLSessionDownloadTask *)downloadTask
didFinishDownloadingToURL:(NSURL *)location {
  NSDictionary *info = nil;
  @synchronized(_taskMap) {
    info = _taskMap[@(downloadTask.taskIdentifier)];
    [_taskMap removeObjectForKey:@(downloadTask.taskIdentifier)];
  }
  if (!info) return;
  NSString *tid = info[@"id"];
  @synchronized(_lastProgressEmit) {
    [_lastProgressEmit removeObjectForKey:tid];
  }

  NSHTTPURLResponse *http = [downloadTask.response isKindOfClass:[NSHTTPURLResponse class]] ? (NSHTTPURLResponse *)downloadTask.response : nil;
  if (http && (http.statusCode < 200 || http.statusCode >= 300)) {
    NSString *msg = [NSString stringWithFormat:@"HTTP %ld", (long)http.statusCode];
    dispatch_async(dispatch_get_main_queue(), ^{
      [self.activeBrowserVC showToast:[NSString stringWithFormat:@"فشل التنزيل (%@)", msg] isError:YES];
      if (self->_hasListeners) {
        [self sendEventWithName:@"onBrowserDownloadError" body:@{ @"id": tid, @"title": info[@"title"] ?: @"", @"error": msg }];
      }
    });
    return;
  }

  NSString *ext = IDBrowserDetectExt(location, downloadTask.response.MIMEType, info[@"ext"]);
  NSString *fileName = [NSString stringWithFormat:@"%@.%@", IDBrowserSafeFileKey(tid), ext];
  NSURL *dest = [IDBrowserDownloadsDir() URLByAppendingPathComponent:fileName];
  NSFileManager *fm = [NSFileManager defaultManager];
  [fm removeItemAtURL:dest error:nil];
  NSError *err = nil;
  [fm moveItemAtURL:location toURL:dest error:&err];

  double dur = [info[@"duration"] doubleValue];
  if (!err && dur <= 0) {
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:dest options:nil];
    double d = CMTimeGetSeconds(asset.duration);
    if (isfinite(d) && d > 0) dur = d;
  }

  dispatch_async(dispatch_get_main_queue(), ^{
    if (err) {
      [self.activeBrowserVC showToast:@"تعذّر حفظ الملف" isError:YES];
      if (self->_hasListeners) {
        [self sendEventWithName:@"onBrowserDownloadError" body:@{ @"id": tid, @"title": info[@"title"] ?: @"", @"error": err.localizedDescription ?: @"Save failed" }];
      }
    } else {
      [self.activeBrowserVC showToast:@"✓ تم الحفظ في ملفاتي بدون إنترنت" isError:NO];
      if (self->_hasListeners) {
        [self sendEventWithName:@"onBrowserDownloadComplete" body:@{
          @"id": tid,
          @"title": info[@"title"] ?: @"Media",
          @"artist": info[@"artist"] ?: @"",
          @"thumbnail": info[@"thumbnail"] ?: @"",
          @"duration": @(dur),
          @"localFileName": fileName,
          @"localPath": dest.path,
          @"ext": ext,
        }];
      }
    }
  });
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
  if (!error) return;
  NSDictionary *info = nil;
  @synchronized(_taskMap) {
    info = _taskMap[@(task.taskIdentifier)];
    [_taskMap removeObjectForKey:@(task.taskIdentifier)];
  }
  if (!info) return;
  NSString *tid = info[@"id"];
  dispatch_async(dispatch_get_main_queue(), ^{
    if (error.code != NSURLErrorCancelled) {
      [self.activeBrowserVC showToast:@"تعذّر التنزيل" isError:YES];
      if (self->_hasListeners) {
        [self sendEventWithName:@"onBrowserDownloadError" body:@{
          @"id": tid,
          @"title": info[@"title"] ?: @"",
          @"error": error.localizedDescription ?: @"Download error",
        }];
      }
    }
  });
}

@end
