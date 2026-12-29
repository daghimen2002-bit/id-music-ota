#import "IDBackgroundDownloadModule.h"

static NSString * const kIDBgSessionIdentifier = @"com.idaghamin.music.beta.bgdownloads";
static void (^gBgSessionCompletionHandler)(void) = nil;

@interface IDBackgroundDownloadModule () <NSURLSessionDownloadDelegate>
@property (nonatomic, strong) NSURLSession *bgSession;
@property (nonatomic, strong) NSMutableDictionary<NSNumber *, NSDictionary *> *taskMeta;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSURLSessionDownloadTask *> *tasksById;
@property (nonatomic, assign) BOOL hasListeners;
@end

@implementation IDBackgroundDownloadModule

RCT_EXPORT_MODULE(IDBackgroundDownloadModule);

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

+ (void)handleEventsForBackgroundURLSession:(NSString *)identifier
                          completionHandler:(void (^)(void))completionHandler {
  if ([identifier isEqualToString:kIDBgSessionIdentifier]) {
    gBgSessionCompletionHandler = [completionHandler copy];
  } else if (completionHandler) {
    completionHandler();
  }
}

- (NSArray<NSString *> *)supportedEvents {
  return @[@"onBgDownloadProgress", @"onBgDownloadComplete", @"onBgDownloadError"];
}

- (void)startObserving { _hasListeners = YES; }
- (void)stopObserving { _hasListeners = NO; }

- (instancetype)init {
  self = [super init];
  if (self) {
    _taskMeta = [NSMutableDictionary dictionary];
    _tasksById = [NSMutableDictionary dictionary];
    NSURLSessionConfiguration *cfg = [NSURLSessionConfiguration backgroundSessionConfigurationWithIdentifier:kIDBgSessionIdentifier];
    cfg.sessionSendsLaunchEvents = YES;
    cfg.discretionary = NO;
    cfg.waitsForConnectivity = YES;
    cfg.timeoutIntervalForResource = 3600.0;
    _bgSession = [NSURLSession sessionWithConfiguration:cfg delegate:self delegateQueue:nil];
  }
  return self;
}

+ (NSURL *)downloadsDir {
  NSURL *docs = [[[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *d = [docs URLByAppendingPathComponent:@"Downloads" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:d withIntermediateDirectories:YES attributes:nil error:nil];
  return d;
}

+ (NSString *)safeId:(NSString *)raw {
  NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:@"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"];
  NSMutableString *out = [NSMutableString string];
  for (NSUInteger i = 0; i < raw.length; i++) {
    unichar c = [raw characterAtIndex:i];
    [out appendString:[allowed characterIsMember:c] ? [NSString stringWithCharacters:&c length:1] : @"_"];
  }
  return out.length > 0 ? out : [[NSUUID UUID] UUIDString];
}

RCT_EXPORT_METHOD(startDownload:(NSString *)downloadId
                            url:(NSString *)urlStr
                            ext:(NSString *)ext
                        headers:(NSDictionary *)headers
                       resolver:(RCTPromiseResolveBlock)resolve
                       rejecter:(RCTPromiseRejectBlock)reject) {
  NSURL *url = [NSURL URLWithString:urlStr ?: @""];
  if (!url) { reject(@"BAD_URL", @"Invalid download URL", nil); return; }
  NSString *did = downloadId.length > 0 ? downloadId : [[NSUUID UUID] UUIDString];
  NSString *cleanExt = (ext.length > 0) ? ext.lowercaseString : @"mp3";

  NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url];
  if ([headers isKindOfClass:[NSDictionary class]]) {
    for (NSString *k in headers) {
      id v = headers[k];
      if ([k isKindOfClass:[NSString class]] && [v isKindOfClass:[NSString class]]) {
        [req setValue:v forHTTPHeaderField:k];
      }
    }
  }

  NSURLSessionDownloadTask *task = [_bgSession downloadTaskWithRequest:req];
  @synchronized (self) {
    _taskMeta[@(task.taskIdentifier)] = @{ @"id": did, @"ext": cleanExt, @"url": urlStr };
    _tasksById[did] = task;
  }
  [task resume];
  resolve(@{ @"ok": @YES, @"id": did, @"taskIdentifier": @(task.taskIdentifier) });
}

RCT_EXPORT_METHOD(cancelDownload:(NSString *)downloadId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSURLSessionDownloadTask *task = nil;
  @synchronized (self) {
    task = _tasksById[downloadId ?: @""];
    if (task) {
      [_tasksById removeObjectForKey:downloadId];
      [_taskMeta removeObjectForKey:@(task.taskIdentifier)];
    }
  }
  [task cancel];
  resolve(@{ @"ok": @YES });
}

RCT_EXPORT_METHOD(getActiveDownloads:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSArray *keys = @[];
  @synchronized (self) {
    keys = [_tasksById allKeys];
  }
  resolve(keys);
}

// MARK: - NSURLSessionDownloadDelegate
- (void)URLSession:(NSURLSession *)session
      downloadTask:(NSURLSessionDownloadTask *)downloadTask
      didWriteData:(int64_t)bytesWritten
 totalBytesWritten:(int64_t)totalBytesWritten
totalBytesExpectedToWrite:(int64_t)totalBytesExpectedToWrite {
  NSDictionary *meta = nil;
  @synchronized (self) { meta = _taskMeta[@(downloadTask.taskIdentifier)]; }
  if (!meta || !_hasListeners) return;
  double pct = (totalBytesExpectedToWrite > 0) ? ((double)totalBytesWritten / (double)totalBytesExpectedToWrite) : 0.0;
  [self sendEventWithName:@"onBgDownloadProgress" body:@{
    @"id": meta[@"id"],
    @"progress": @(fmin(1.0, fmax(0.0, pct))),
    @"written": @(totalBytesWritten),
    @"total": @(totalBytesExpectedToWrite)
  }];
}

- (void)URLSession:(NSURLSession *)session
      downloadTask:(NSURLSessionDownloadTask *)downloadTask
didFinishDownloadingToURL:(NSURL *)location {
  NSDictionary *meta = nil;
  @synchronized (self) {
    meta = _taskMeta[@(downloadTask.taskIdentifier)];
    [_taskMeta removeObjectForKey:@(downloadTask.taskIdentifier)];
    if (meta[@"id"]) [_tasksById removeObjectForKey:meta[@"id"]];
  }
  if (!meta) return;

  NSString *did = meta[@"id"];
  NSString *ext = meta[@"ext"] ?: @"mp3";
  NSString *fileName = [NSString stringWithFormat:@"%@.%@", [IDBackgroundDownloadModule safeId:did], ext];
  NSURL *dest = [[IDBackgroundDownloadModule downloadsDir] URLByAppendingPathComponent:fileName];
  NSFileManager *fm = [NSFileManager defaultManager];
  [fm removeItemAtURL:dest error:nil];
  NSError *moveErr = nil;
  BOOL ok = [fm moveItemAtURL:location toURL:dest error:&moveErr];
  if (ok) {
    NSDictionary *attrs = [fm attributesOfItemAtPath:dest.path error:nil];
    if (_hasListeners) {
      [self sendEventWithName:@"onBgDownloadComplete" body:@{
        @"id": did,
        @"fileName": fileName,
        @"path": dest.path,
        @"uri": dest.absoluteString,
        @"size": attrs[NSFileSize] ?: @0
      }];
    }
  } else if (_hasListeners) {
    [self sendEventWithName:@"onBgDownloadError" body:@{
      @"id": did,
      @"error": moveErr.localizedDescription ?: @"Failed to save downloaded file"
    }];
  }
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
  if (!error) return;
  NSDictionary *meta = nil;
  @synchronized (self) {
    meta = _taskMeta[@(task.taskIdentifier)];
    [_taskMeta removeObjectForKey:@(task.taskIdentifier)];
    if (meta[@"id"]) [_tasksById removeObjectForKey:meta[@"id"]];
  }
  if (meta && _hasListeners) {
    [self sendEventWithName:@"onBgDownloadError" body:@{
      @"id": meta[@"id"],
      @"error": error.localizedDescription ?: @"Background download failed"
    }];
  }
}

- (void)URLSessionDidFinishEventsForBackgroundURLSession:(NSURLSession *)session {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (gBgSessionCompletionHandler) {
      void (^handler)(void) = gBgSessionCompletionHandler;
      gBgSessionCompletionHandler = nil;
      handler();
    }
  });
}

@end
