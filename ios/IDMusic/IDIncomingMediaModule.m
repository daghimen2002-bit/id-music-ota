#import "IDIncomingMediaModule.h"
#import <AVFoundation/AVFoundation.h>

static NSMutableArray<NSDictionary *> *gPendingImports = nil;
static NSMutableArray<NSString *> *gPendingDeepLinks = nil;
static __weak IDIncomingMediaModule *gActiveInstance = nil;

@interface IDIncomingMediaModule ()
@property (nonatomic, assign) BOOL hasListeners;
@end

@implementation IDIncomingMediaModule

RCT_EXPORT_MODULE(IDIncomingMediaModule);

+ (void)initialize {
  if (self == [IDIncomingMediaModule class]) {
    gPendingImports = [NSMutableArray array];
    gPendingDeepLinks = [NSMutableArray array];
  }
}

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

- (instancetype)init {
  self = [super init];
  if (self) {
    gActiveInstance = self;
  }
  return self;
}

- (void)invalidate {
  if (gActiveInstance == self) {
    gActiveInstance = nil;
  }
  [super invalidate];
}

- (NSArray<NSString *> *)supportedEvents {
  return @[@"onIncomingMedia", @"onIncomingMediaError", @"onDeepLink"];
}

- (void)startObserving {
  _hasListeners = YES;
}

- (void)stopObserving {
  _hasListeners = NO;
}

+ (NSURL *)downloadsDir {
  NSURL *docs = [[[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *dir = [docs URLByAppendingPathComponent:@"Downloads" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:nil error:nil];
  return dir;
}

+ (NSString *)sanitizedFileName:(NSString *)raw {
  if (raw.length == 0) return [NSString stringWithFormat:@"import_%lld.mp3", (long long)[[NSDate date] timeIntervalSince1970]];
  NSCharacterSet *illegal = [NSCharacterSet characterSetWithCharactersInString:@"/\\?%*|\"<>:"];
  NSArray<NSString *> *parts = [raw componentsSeparatedByCharactersInSet:illegal];
  NSString *clean = [[parts componentsJoinedByString:@"_"] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  return clean.length > 0 ? clean : @"imported_media.mp3";
}

+ (BOOL)isVideoExtension:(NSString *)ext {
  NSString *l = ext.lowercaseString ?: @"";
  return [@[@"mp4", @"mov", @"m4v", @"mkv", @"webm", @"avi", @"3gp"] containsObject:l];
}

+ (void)handleIncomingURL:(NSURL *)url {
  if (!url) return;

  if (!url.isFileURL) {
    NSString *urlStr = url.absoluteString ?: @"";
    if (urlStr.length == 0) return;
    @synchronized (gPendingDeepLinks) {
      [gPendingDeepLinks addObject:urlStr];
    }
    IDIncomingMediaModule *inst = gActiveInstance;
    if (inst && inst.hasListeners) {
      dispatch_async(dispatch_get_main_queue(), ^{
        [inst sendEventWithName:@"onDeepLink" body:@{ @"url": urlStr }];
      });
    }
    return;
  }

  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    BOOL scoped = [url startAccessingSecurityScopedResource];
    @try {
      NSFileManager *fm = [NSFileManager defaultManager];
      NSString *origName = [self sanitizedFileName:url.lastPathComponent];
      NSString *baseName = [origName stringByDeletingPathExtension];
      NSString *ext = origName.pathExtension.lowercaseString;
      if (ext.length == 0) ext = @"mp3";

      NSURL *dlDir = [self downloadsDir];
      NSURL *destURL = [dlDir URLByAppendingPathComponent:[NSString stringWithFormat:@"%@.%@", baseName, ext]];
      NSInteger suffix = 2;
      while ([fm fileExistsAtPath:destURL.path]) {
        destURL = [dlDir URLByAppendingPathComponent:[NSString stringWithFormat:@"%@ (%ld).%@", baseName, (long)suffix, ext]];
        suffix++;
      }

      __block NSError *copyErr = nil;
      __block BOOL copyOK = NO;
      NSError *coordErr = nil;
      NSFileCoordinator *coordinator = [[NSFileCoordinator alloc] initWithFilePresenter:nil];
      [coordinator coordinateReadingItemAtURL:url
                                      options:NSFileCoordinatorReadingWithoutChanges
                                        error:&coordErr
                                   byAccessor:^(NSURL *newURL) {
        if ([fm copyItemAtURL:newURL toURL:destURL error:&copyErr]) {
          copyOK = YES;
        } else {
          NSError *readErr = nil;
          NSData *data = [NSData dataWithContentsOfURL:newURL options:NSDataReadingMappedIfSafe error:&readErr];
          if (data && data.length > 0 && [data writeToURL:destURL options:NSDataWritingAtomic error:&copyErr]) {
            copyOK = YES;
          } else if (readErr) {
            copyErr = readErr;
          }
        }
      }];
      if (!copyOK && ![fm fileExistsAtPath:destURL.path]) {
        NSError *finalErr = coordErr ?: copyErr;
        NSString *errMsg = finalErr ? [NSString stringWithFormat:@"%@ (%@ %ld)", finalErr.localizedDescription ?: @"Copy failed", finalErr.domain ?: @"ERR", (long)finalErr.code] : @"Copy failed (empty or denied)";
        IDIncomingMediaModule *inst = gActiveInstance;
        if (inst && inst.hasListeners) {
          dispatch_async(dispatch_get_main_queue(), ^{
            [inst sendEventWithName:@"onIncomingMediaError" body:@{ @"fileName": origName ?: @"", @"error": errMsg }];
          });
        }
        return;
      }

      // Extract lightweight media metadata
      AVURLAsset *asset = [AVURLAsset URLAssetWithURL:destURL options:nil];
      double duration = CMTimeGetSeconds(asset.duration);
      if (!isfinite(duration) || duration < 0) duration = 0;

      NSString *title = baseName;
      NSString *artist = @"";
      NSString *album = @"";
      for (AVMetadataItem *item in asset.commonMetadata) {
        if ([item.commonKey isEqualToString:AVMetadataCommonKeyTitle] && item.stringValue.length > 0) {
          title = item.stringValue;
        } else if ([item.commonKey isEqualToString:AVMetadataCommonKeyArtist] && item.stringValue.length > 0) {
          artist = item.stringValue;
        } else if ([item.commonKey isEqualToString:AVMetadataCommonKeyAlbumName] && item.stringValue.length > 0) {
          album = item.stringValue;
        }
      }

      NSDictionary *attrs = [fm attributesOfItemAtPath:destURL.path error:nil];
      unsigned long long fileSize = [attrs[NSFileSize] unsignedLongLongValue];
      BOOL isVideo = [self isVideoExtension:ext] || ([asset tracksWithMediaType:AVMediaTypeVideo].count > 0);

      NSDictionary *payload = @{
        @"fileName": destURL.lastPathComponent ?: origName,
        @"path": destURL.path ?: @"",
        @"uri": destURL.absoluteString ?: @"",
        @"ext": ext,
        @"title": title ?: baseName,
        @"artist": artist ?: @"",
        @"album": album ?: @"",
        @"duration": @(duration),
        @"size": @(fileSize),
        @"isVideo": @(isVideo),
        @"importedAt": @([[NSDate date] timeIntervalSince1970] * 1000.0)
      };

      @synchronized (gPendingImports) {
        [gPendingImports addObject:payload];
      }

      IDIncomingMediaModule *inst = gActiveInstance;
      if (inst && inst.hasListeners) {
        dispatch_async(dispatch_get_main_queue(), ^{
          [inst sendEventWithName:@"onIncomingMedia" body:payload];
        });
      }
    } @finally {
      if (scoped) {
        [url stopAccessingSecurityScopedResource];
      }
    }
  });
}

RCT_EXPORT_METHOD(getPendingImports:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSArray *items = @[];
  @synchronized (gPendingImports) {
    items = [gPendingImports copy];
    [gPendingImports removeAllObjects];
  }
  resolve(items);
}

RCT_EXPORT_METHOD(peekPendingImports:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSArray *items = @[];
  @synchronized (gPendingImports) {
    items = [gPendingImports copy];
  }
  resolve(items);
}

RCT_EXPORT_METHOD(getPendingDeepLinks:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSArray *links = @[];
  @synchronized (gPendingDeepLinks) {
    links = [gPendingDeepLinks copy];
    [gPendingDeepLinks removeAllObjects];
  }
  resolve(links);
}

@end
