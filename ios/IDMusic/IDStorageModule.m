#import "IDStorageModule.h"
#import <AVFoundation/AVFoundation.h>
#import <SafariServices/SafariServices.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <UIKit/UIKit.h>
#include <string.h>
#import <QuartzCore/QuartzCore.h>
#include <math.h>

@interface IDStorageModule () <NSURLSessionDownloadDelegate, UIDocumentPickerDelegate>
@property (nonatomic, strong) NSURLSession *dlSession;
@property (nonatomic, strong) NSMutableDictionary<NSNumber *, NSDictionary *> *taskMap;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSURLSessionDownloadTask *> *activeTasks;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSNumber *> *lastProgressTime;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSNumber *> *lastProgressPct;
@property (nonatomic, copy) RCTPromiseResolveBlock pickerResolve;
@property (nonatomic, assign) BOOL pickerIsBackup;
@property (nonatomic, assign) BOOL hasListeners;
@end

@implementation IDStorageModule

RCT_EXPORT_MODULE(IDStorageModule);

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

- (NSArray<NSString *> *)supportedEvents {
  return @[@"onDownloadProgress", @"onDownloadComplete", @"onDownloadError"];
}

- (void)startObserving { _hasListeners = YES; }
- (void)stopObserving { _hasListeners = NO; }

- (instancetype)init {
  self = [super init];
  if (self) {
    _taskMap = [NSMutableDictionary dictionary];
    _activeTasks = [NSMutableDictionary dictionary];
    _lastProgressTime = [NSMutableDictionary dictionary];
    _lastProgressPct = [NSMutableDictionary dictionary];
    NSURLSessionConfiguration *cfg = [NSURLSessionConfiguration defaultSessionConfiguration];
    cfg.discretionary = NO;
    cfg.waitsForConnectivity = YES;
    cfg.timeoutIntervalForRequest = 30.0;
    cfg.timeoutIntervalForResource = 600.0;
    cfg.HTTPMaximumConnectionsPerHost = 6;
    cfg.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
    cfg.networkServiceType = NSURLNetworkServiceTypeResponsiveData;
    cfg.HTTPCookieAcceptPolicy = NSHTTPCookieAcceptPolicyNever;
    cfg.HTTPShouldSetCookies = NO;
    _dlSession = [NSURLSession sessionWithConfiguration:cfg delegate:self delegateQueue:nil];
  }
  return self;
}

- (void)invalidate {
  [_dlSession invalidateAndCancel];
  _dlSession = nil;
  [super invalidate];
}

+ (NSURL *)docsDir {
  return [[[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
}

+ (NSURL *)downloadsDir {
  NSURL *d = [[self docsDir] URLByAppendingPathComponent:@"Downloads" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:d withIntermediateDirectories:YES attributes:nil error:nil];
  return d;
}

+ (NSURL *)kvFileURL {
  return [[self docsDir] URLByAppendingPathComponent:@"idmusic_rn_kv.json"];
}

- (NSMutableDictionary *)readKV {
  NSData *d = [NSData dataWithContentsOfURL:[IDStorageModule kvFileURL]];
  if (!d) return [NSMutableDictionary dictionary];
  id obj = [NSJSONSerialization JSONObjectWithData:d options:NSJSONReadingMutableContainers error:nil];
  return [obj isKindOfClass:[NSMutableDictionary class]] ? obj : [NSMutableDictionary dictionary];
}

- (void)writeKV:(NSDictionary *)dict {
  NSData *d = [NSJSONSerialization dataWithJSONObject:dict options:0 error:nil];
  [d writeToURL:[IDStorageModule kvFileURL] atomically:YES];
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

- (NSString *)safeFileKey:(NSString *)raw {
  NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:@"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"];
  NSMutableString *out = [NSMutableString string];
  for (NSUInteger i = 0; i < raw.length; i++) {
    unichar c = [raw characterAtIndex:i];
    [out appendString:[allowed characterIsMember:c] ? [NSString stringWithCharacters:&c length:1] : @"_"];
  }
  return out.length > 0 ? out : [[NSUUID UUID] UUIDString];
}

// MARK: - Persistent KV Storage
RCT_EXPORT_METHOD(getItem:(NSString *)key resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSDictionary *kv = [self readKV];
  resolve(kv[key] ?: [NSNull null]);
}

RCT_EXPORT_METHOD(setItem:(NSString *)key value:(NSString *)value resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSMutableDictionary *kv = [self readKV];
  kv[key] = value ?: @"";
  [self writeKV:kv];
  resolve(@YES);
}

// MARK: - Background Offline Downloads
- (void)startDownloadTrack:(NSString *)trackID
                       url:(NSString *)urlStr
                       ext:(NSString *)ext
                   headers:(NSDictionary *)headers
              retriedRange:(BOOL)retriedRange {
  NSURL *url = [NSURL URLWithString:urlStr ?: @""];
  if (!url) {
    dispatch_async(dispatch_get_main_queue(), ^{
      if (self->_hasListeners) {
        [self sendEventWithName:@"onDownloadError" body:@{ @"id": trackID ?: @"", @"error": @"Invalid download URL" }];
      }
    });
    return;
  }
  NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url];
  req.HTTPShouldHandleCookies = NO;
  [req setValue:@"iDMusic/2.0 iOS" forHTTPHeaderField:@"User-Agent"];
  NSMutableDictionary<NSString *, NSString *> *cleanHeaders = [NSMutableDictionary dictionary];
  cleanHeaders[@"User-Agent"] = @"iDMusic/2.0 iOS";
  if ([headers isKindOfClass:[NSDictionary class]]) {
    for (id k in headers) {
      id v = headers[k];
      if ([k isKindOfClass:[NSString class]] && [v isKindOfClass:[NSString class]]) {
        NSString *ks = (NSString *)k;
        NSString *vs = (NSString *)v;
        if (ks.length > 0 && vs.length > 0) {
          [req setValue:vs forHTTPHeaderField:ks];
          cleanHeaders[ks] = vs;
        }
      }
    }
  }
  if (retriedRange && !cleanHeaders[@"Range"]) {
    [req setValue:@"bytes=0-" forHTTPHeaderField:@"Range"];
    cleanHeaders[@"Range"] = @"bytes=0-";
  }
  NSURLSessionDownloadTask *task = [_dlSession downloadTaskWithRequest:req];
  task.taskDescription = trackID;
  @synchronized(_taskMap) {
    _taskMap[@(task.taskIdentifier)] = @{
      @"id": trackID ?: @"",
      @"url": urlStr ?: @"",
      @"ext": (ext.length > 0 ? ext : @"mp3"),
      @"headers": [cleanHeaders copy],
      @"retriedRange": @(retriedRange),
    };
  }
  _activeTasks[trackID] = task;
  [task resume];
}

RCT_EXPORT_METHOD(downloadTrack:(NSString *)trackID url:(NSString *)urlStr ext:(NSString *)ext) {
  if (_activeTasks[trackID]) return;
  [self startDownloadTrack:trackID url:urlStr ext:ext headers:nil retriedRange:NO];
}

RCT_EXPORT_METHOD(downloadTrackWithHeaders:(NSString *)trackID url:(NSString *)urlStr ext:(NSString *)ext headers:(NSDictionary *)headers) {
  if (_activeTasks[trackID]) return;
  [self startDownloadTrack:trackID url:urlStr ext:ext headers:headers retriedRange:NO];
}

RCT_EXPORT_METHOD(cancelDownload:(NSString *)trackID) {
  [_activeTasks[trackID] cancel];
  [_activeTasks removeObjectForKey:trackID];
}

RCT_EXPORT_METHOD(deleteFile:(NSString *)fileName resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSURL *f = [[IDStorageModule downloadsDir] URLByAppendingPathComponent:fileName ?: @""];
  [[NSFileManager defaultManager] removeItemAtURL:f error:nil];
  resolve(@YES);
}

RCT_EXPORT_METHOD(deleteAllDownloads:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSFileManager *fm = [NSFileManager defaultManager];
  NSArray<NSURL *> *files = [fm contentsOfDirectoryAtURL:[IDStorageModule downloadsDir] includingPropertiesForKeys:nil options:0 error:nil];
  for (NSURL *f in files) [fm removeItemAtURL:f error:nil];
  resolve(@YES);
}

RCT_EXPORT_METHOD(getStorageUsage:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSFileManager *fm = [NSFileManager defaultManager];
  long long total = 0;
  NSArray<NSURL *> *files = [fm contentsOfDirectoryAtURL:[IDStorageModule downloadsDir] includingPropertiesForKeys:@[NSURLFileSizeKey] options:0 error:nil];
  for (NSURL *f in files) {
    NSNumber *sz = nil;
    [f getResourceValue:&sz forKey:NSURLFileSizeKey error:nil];
    total += sz.longLongValue;
  }
  resolve(@(total));
}

RCT_EXPORT_METHOD(getDownloadsPath:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  resolve([IDStorageModule downloadsDir].path);
}

// MARK: - Files Importer & Backup Share/Import
RCT_EXPORT_METHOD(importAudioFiles:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    self->_pickerResolve = resolve;
    self->_pickerIsBackup = NO;
    UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:@[UTTypeAudio] asCopy:YES];
    picker.allowsMultipleSelection = YES;
    picker.delegate = self;
    [[self topVC] presentViewController:picker animated:YES completion:nil];
  });
}

RCT_EXPORT_METHOD(importBackupJSON:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    self->_pickerResolve = resolve;
    self->_pickerIsBackup = YES;
    UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:@[UTTypeJSON] asCopy:YES];
    picker.allowsMultipleSelection = NO;
    picker.delegate = self;
    [[self topVC] presentViewController:picker animated:YES completion:nil];
  });
}

RCT_EXPORT_METHOD(exportBackupJSON:(NSString *)jsonString resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    NSURL *tmp = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:@"iD-Music-Backup.json"]];
    [jsonString writeToURL:tmp atomically:YES encoding:NSUTF8StringEncoding error:nil];
    UIActivityViewController *vc = [[UIActivityViewController alloc] initWithActivityItems:@[tmp] applicationActivities:nil];
    UIViewController *top = [self topVC];
    if (vc.popoverPresentationController) {
      vc.popoverPresentationController.sourceView = top.view;
      vc.popoverPresentationController.sourceRect = CGRectMake(CGRectGetMidX(top.view.bounds), CGRectGetMidY(top.view.bounds), 1, 1);
    }
    [top presentViewController:vc animated:YES completion:nil];
    resolve(@YES);
  });
}

RCT_EXPORT_METHOD(openInAppBrowser:(NSString *)urlStr) {
  dispatch_async(dispatch_get_main_queue(), ^{
    NSURL *url = [NSURL URLWithString:urlStr ?: @""];
    if (!url) return;
    NSString *scheme = url.scheme.lowercaseString;
    if (![scheme isEqualToString:@"https"] && ![scheme isEqualToString:@"http"]) {
      [[UIApplication sharedApplication] openURL:url options:@{} completionHandler:nil];
      return;
    }
    UIViewController *top = [self topVC];
    if (!top) return;
    SFSafariViewControllerConfiguration *cfg = [[SFSafariViewControllerConfiguration alloc] init];
    cfg.entersReaderIfAvailable = NO;
    cfg.barCollapsingEnabled = YES;
    SFSafariViewController *safari = [[SFSafariViewController alloc] initWithURL:url configuration:cfg];
    safari.preferredBarTintColor = [UIColor colorWithRed:0.05 green:0.05 blue:0.07 alpha:1.0];
    safari.preferredControlTintColor = [UIColor colorWithRed:0.98 green:0.18 blue:0.28 alpha:1.0];
    safari.dismissButtonStyle = SFSafariViewControllerDismissButtonStyleDone;
    safari.modalPresentationStyle = UIModalPresentationPageSheet;
    [top presentViewController:safari animated:YES completion:nil];
  });
}

RCT_EXPORT_METHOD(openExternalURL:(NSString *)urlStr) {
  dispatch_async(dispatch_get_main_queue(), ^{
    NSURL *url = [NSURL URLWithString:urlStr ?: @""];
    if (url) [[UIApplication sharedApplication] openURL:url options:@{} completionHandler:nil];
  });
}

- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
  if (!_pickerResolve) return;
  RCTPromiseResolveBlock res = _pickerResolve;
  _pickerResolve = nil;

  if (_pickerIsBackup) {
    NSURL *u = urls.firstObject;
    BOOL scoped = u ? [u startAccessingSecurityScopedResource] : NO;
    NSString *text = u ? [NSString stringWithContentsOfURL:u encoding:NSUTF8StringEncoding error:nil] : nil;
    if (scoped) [u stopAccessingSecurityScopedResource];
    res(text ?: [NSNull null]);
    return;
  }

  NSMutableArray *imported = [NSMutableArray array];
  NSFileManager *fm = [NSFileManager defaultManager];
  for (NSURL *src in urls) {
    BOOL scoped = [src startAccessingSecurityScopedResource];
    NSString *rawExt = src.pathExtension.lowercaseString;
    NSString *ext = [IDStorageModule detectTrueAudioExtensionAtURL:src mimeType:nil fallback:(rawExt.length > 0 ? rawExt : @"mp3")];
    NSString *tid = [NSString stringWithFormat:@"local-%@", [[NSUUID UUID] UUIDString]];
    NSString *fileName = [NSString stringWithFormat:@"%@.%@", tid, ext];
    NSURL *dest = [[IDStorageModule downloadsDir] URLByAppendingPathComponent:fileName];
    [fm removeItemAtURL:dest error:nil];
    BOOL copied = [fm copyItemAtURL:src toURL:dest error:nil];
    if (scoped) [src stopAccessingSecurityScopedResource];
    if (!copied) continue;

    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:dest options:nil];
    double dur = CMTimeGetSeconds(asset.duration);
    if (!isfinite(dur) || dur < 0) dur = 0;
    NSString *title = [src.lastPathComponent stringByDeletingPathExtension];
    NSString *artist = @"Local File";
    for (AVMetadataItem *item in asset.commonMetadata) {
      if ([item.commonKey isEqualToString:AVMetadataCommonKeyTitle] && item.stringValue.length > 0) title = item.stringValue;
      if ([item.commonKey isEqualToString:AVMetadataCommonKeyArtist] && item.stringValue.length > 0) artist = item.stringValue;
    }
    [imported addObject:@{
      @"id": tid,
      @"title": title ?: @"Audio",
      @"artist": artist,
      @"duration": @(dur),
      @"localFileName": fileName,
      @"localPath": dest.path
    }];
  }
  res(imported);
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
  if (_pickerResolve) {
    RCTPromiseResolveBlock res = _pickerResolve;
    _pickerResolve = nil;
    res(_pickerIsBackup ? [NSNull null] : @[]);
  }
}

// MARK: - NSURLSessionDownloadDelegate
- (void)URLSession:(NSURLSession *)session downloadTask:(NSURLSessionDownloadTask *)downloadTask didWriteData:(int64_t)bytesWritten totalBytesWritten:(int64_t)totalBytesWritten totalBytesExpectedToWrite:(int64_t)totalBytesExpectedToWrite {
  if (!_hasListeners) return;
  double p;
  if (totalBytesExpectedToWrite > 0) {
    p = (double)totalBytesWritten / (double)totalBytesExpectedToWrite;
  } else {
    // Unknown Content-Length (chunked): show smooth progressive estimate up to 90%
    p = 0.05 + 0.85 * (1.0 - exp(-(double)totalBytesWritten / (6.0 * 1024.0 * 1024.0)));
  }
  double clamped = MIN(MAX(p, 0.02), 0.99);
  NSInteger intPct = (NSInteger)llround(clamped * 100.0);
  NSString *tid = downloadTask.taskDescription ?: @"";
  NSTimeInterval now = CACurrentMediaTime();

  BOOL shouldEmit = NO;
  @synchronized(_lastProgressTime) {
    NSNumber *prevTime = _lastProgressTime[tid];
    NSNumber *prevPct = _lastProgressPct[tid];
    double dt = prevTime ? (now - prevTime.doubleValue) : 999.0;
    NSInteger dp = prevPct ? llabs(intPct - prevPct.integerValue) : 100;
    if (dt >= 0.30 || dp >= 3 || intPct >= 99) {
      _lastProgressTime[tid] = @(now);
      _lastProgressPct[tid] = @(intPct);
      shouldEmit = YES;
    }
  }
  if (!shouldEmit) return;

  dispatch_async(dispatch_get_main_queue(), ^{
    [self sendEventWithName:@"onDownloadProgress" body:@{ @"id": tid, @"progress": @(clamped) }];
  });
}

+ (NSString *)detectTrueAudioExtensionAtURL:(NSURL *)fileURL mimeType:(NSString *)mime fallback:(NSString *)fallback {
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
    if (memcmp(b + 4, "ftyp", 4) == 0) return @"m4a";
    if (memcmp(b, "fLaC", 4) == 0) return @"flac";
    if (memcmp(b, "RIFF", 4) == 0 && memcmp(b + 8, "WAVE", 4) == 0) return @"wav";
    if (memcmp(b, "OggS", 4) == 0) return @"ogg";
    if (b[0] == 0x1A && b[1] == 0x45 && b[2] == 0xDF && b[3] == 0xA3) return @"webm";
    if (memcmp(b, "ID3", 3) == 0) return @"mp3";
    if (b[0] == 0xFF && (b[1] & 0xE0) == 0xE0) {
      uint8_t layer = (b[1] >> 1) & 0x03;
      return (layer == 0) ? @"aac" : @"mp3";
    }
  }
  NSString *m = (mime ?: @"").lowercaseString;
  if ([m containsString:@"mp4"] || [m containsString:@"m4a"] || [m containsString:@"x-m4a"]) return @"m4a";
  if ([m containsString:@"aac"]) return @"aac";
  if ([m containsString:@"flac"]) return @"flac";
  if ([m containsString:@"wav"]) return @"wav";
  if ([m containsString:@"webm"]) return @"webm";
  if ([m containsString:@"ogg"] || [m containsString:@"opus"]) return @"ogg";
  if ([m containsString:@"mpeg"] || [m containsString:@"mp3"]) return @"mp3";
  return fallback.length > 0 ? fallback.lowercaseString : @"mp3";
}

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

- (void)URLSession:(NSURLSession *)session downloadTask:(NSURLSessionDownloadTask *)downloadTask didFinishDownloadingToURL:(NSURL *)location {
  NSDictionary *info = nil;
  @synchronized(_taskMap) {
    info = _taskMap[@(downloadTask.taskIdentifier)];
    [_taskMap removeObjectForKey:@(downloadTask.taskIdentifier)];
  }
  if (!info) return;
  NSString *tid = info[@"id"];
  NSString *requestedExt = info[@"ext"] ?: @"mp3";
  NSString *origURL = info[@"url"];
  NSDictionary *headers = info[@"headers"];
  BOOL retriedRange = [info[@"retriedRange"] boolValue];
  @synchronized(_lastProgressTime) {
    [_lastProgressTime removeObjectForKey:tid];
    [_lastProgressPct removeObjectForKey:tid];
  }

  NSHTTPURLResponse *http = [downloadTask.response isKindOfClass:[NSHTTPURLResponse class]] ? (NSHTTPURLResponse *)downloadTask.response : nil;
  if (http && (http.statusCode < 200 || http.statusCode >= 300)) {
    if (http.statusCode == 403 && !retriedRange && origURL.length > 0) {
      dispatch_async(dispatch_get_main_queue(), ^{
        [self->_activeTasks removeObjectForKey:tid];
        [self startDownloadTrack:tid url:origURL ext:requestedExt headers:headers retriedRange:YES];
      });
      return;
    }
    NSString *msg = [NSString stringWithFormat:@"HTTP %ld", (long)http.statusCode];
    dispatch_async(dispatch_get_main_queue(), ^{
      [self->_activeTasks removeObjectForKey:tid];
      if (self->_hasListeners) {
        [self sendEventWithName:@"onDownloadError" body:@{ @"id": tid, @"error": msg }];
      }
    });
    return;
  }

  NSString *ext = [IDStorageModule detectTrueAudioExtensionAtURL:location mimeType:downloadTask.response.MIMEType fallback:requestedExt];
  NSString *fileName = [NSString stringWithFormat:@"%@.%@", [self safeFileKey:tid], ext];
  NSURL *dest = [[IDStorageModule downloadsDir] URLByAppendingPathComponent:fileName];
  NSFileManager *fm = [NSFileManager defaultManager];
  [fm removeItemAtURL:dest error:nil];
  NSError *err = nil;
  [fm moveItemAtURL:location toURL:dest error:&err];
  dispatch_async(dispatch_get_main_queue(), ^{
    [self->_activeTasks removeObjectForKey:tid];
    if (self->_hasListeners) {
      if (err) {
        [self sendEventWithName:@"onDownloadError" body:@{ @"id": tid, @"error": err.localizedDescription ?: @"Save failed" }];
      } else {
        [self sendEventWithName:@"onDownloadComplete" body:@{ @"id": tid, @"localFileName": fileName, @"localPath": dest.path }];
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
    [self->_activeTasks removeObjectForKey:tid];
    if (self->_hasListeners && error.code != NSURLErrorCancelled) {
      [self sendEventWithName:@"onDownloadError" body:@{ @"id": tid, @"error": error.localizedDescription ?: @"Download error" }];
    }
  });
}

@end
