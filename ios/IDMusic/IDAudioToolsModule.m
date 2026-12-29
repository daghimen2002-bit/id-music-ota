#import "IDAudioToolsModule.h"
#import <AVFoundation/AVFoundation.h>
#import <CoreImage/CoreImage.h>
#import <CoreGraphics/CoreGraphics.h>
#import <UIKit/UIKit.h>

@interface IDAudioToolsModule ()
@property (nonatomic, strong) AVAudioRecorder *recorder;
@property (nonatomic, copy) NSString *recordingPath;
@property (nonatomic, assign) NSTimeInterval recordingStartTime;
@end

@implementation IDAudioToolsModule

RCT_EXPORT_MODULE(IDAudioToolsModule);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

+ (NSString *)normalizePath:(NSString *)raw {
  if (![raw isKindOfClass:[NSString class]] || raw.length == 0) return nil;
  if ([raw hasPrefix:@"file://"]) return [NSURL URLWithString:raw].path;
  return raw;
}

+ (NSURL *)clipsTempDir {
  NSURL *d = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:@"idmusic_clips"] isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:d withIntermediateDirectories:YES attributes:nil error:nil];
  return d;
}

+ (NSURL *)artworkCacheDir {
  NSURL *caches = [[[NSFileManager defaultManager] URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *d = [caches URLByAppendingPathComponent:@"idmusic_artwork" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:d withIntermediateDirectories:YES attributes:nil error:nil];
  return d;
}

+ (NSURL *)downloadsDir {
  NSURL *docs = [[[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *d = [docs URLByAppendingPathComponent:@"Downloads" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:d withIntermediateDirectories:YES attributes:nil error:nil];
  return d;
}

// MARK: - Trim Audio Clip (.m4a)
RCT_EXPORT_METHOD(trimAudioClip:(NSString *)inputPathRaw
                   startSeconds:(double)startSeconds
                durationSeconds:(double)durationSeconds
                       resolver:(RCTPromiseResolveBlock)resolve
                       rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *inputPath = [IDAudioToolsModule normalizePath:inputPathRaw];
  if (!inputPath || ![[NSFileManager defaultManager] fileExistsAtPath:inputPath]) {
    reject(@"FILE_NOT_FOUND", @"Input audio file not found", nil);
    return;
  }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:[NSURL fileURLWithPath:inputPath]
                                            options:@{ AVURLAssetPreferPreciseDurationAndTimingKey: @YES }];
    double total = CMTimeGetSeconds(asset.duration);
    double start = MAX(0.0, startSeconds);
    double dur = MAX(1.0, durationSeconds > 0 ? durationSeconds : 15.0);
    if (isfinite(total) && total > 0) {
      if (start >= total - 1.0) start = MAX(0.0, total - dur);
      dur = MIN(dur, MAX(0.5, total - start));
    }

    AVAssetExportSession *exporter = [[AVAssetExportSession alloc] initWithAsset:asset presetName:AVAssetExportPresetAppleM4A];
    if (!exporter) {
      reject(@"EXPORT_INIT_FAILED", @"Unable to create M4A export session", nil);
      return;
    }
    NSURL *outURL = [[IDAudioToolsModule clipsTempDir] URLByAppendingPathComponent:
                     [NSString stringWithFormat:@"clip_%@.m4a", [[NSUUID UUID] UUIDString]]];
    exporter.outputURL = outURL;
    exporter.outputFileType = AVFileTypeAppleM4A;
    exporter.timeRange = CMTimeRangeMake(CMTimeMakeWithSeconds(start, 600), CMTimeMakeWithSeconds(dur, 600));
    exporter.shouldOptimizeForNetworkUse = YES;

    [exporter exportAsynchronouslyWithCompletionHandler:^{
      if (exporter.status == AVAssetExportSessionStatusCompleted) {
        NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:outURL.path error:nil];
        resolve(@{
          @"path": outURL.path,
          @"uri": outURL.absoluteString,
          @"size": attrs[NSFileSize] ?: @0,
          @"duration": @(dur)
        });
      } else {
        [[NSFileManager defaultManager] removeItemAtURL:outURL error:nil];
        reject(@"TRIM_FAILED", exporter.error.localizedDescription ?: @"Audio clip export failed", exporter.error);
      }
    }];
  });
}

RCT_EXPORT_METHOD(cleanupTempClips:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [[NSFileManager defaultManager] removeItemAtURL:[IDAudioToolsModule clipsTempDir] error:nil];
  resolve(@{ @"ok": @YES });
}

// MARK: - Extract Audio from Video (.m4a)
RCT_EXPORT_METHOD(extractAudioFromVideo:(NSString *)videoPathRaw
                             outputName:(NSString *)outputName
                               resolver:(RCTPromiseResolveBlock)resolve
                               rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *videoPath = [IDAudioToolsModule normalizePath:videoPathRaw];
  if (!videoPath || ![[NSFileManager defaultManager] fileExistsAtPath:videoPath]) {
    reject(@"FILE_NOT_FOUND", @"Video file not found", nil);
    return;
  }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:[NSURL fileURLWithPath:videoPath]
                                            options:@{ AVURLAssetPreferPreciseDurationAndTimingKey: @YES }];
    if ([asset tracksWithMediaType:AVMediaTypeAudio].count == 0) {
      reject(@"NO_AUDIO", @"Video contains no audio track", nil);
      return;
    }

    NSString *base = (outputName.length > 0) ? [outputName stringByDeletingPathExtension] : [[videoPath lastPathComponent] stringByDeletingPathExtension];
    NSCharacterSet *illegal = [NSCharacterSet characterSetWithCharactersInString:@"/\\?%*|\"<>:"];
    base = [[base componentsSeparatedByCharactersInSet:illegal] componentsJoinedByString:@"_"];
    if (base.length == 0) base = [NSString stringWithFormat:@"audio_%lld", (long long)[[NSDate date] timeIntervalSince1970]];

    NSURL *dlDir = [IDAudioToolsModule downloadsDir];
    NSURL *outURL = [dlDir URLByAppendingPathComponent:[NSString stringWithFormat:@"%@.m4a", base]];
    NSInteger idx = 2;
    while ([[NSFileManager defaultManager] fileExistsAtPath:outURL.path]) {
      outURL = [dlDir URLByAppendingPathComponent:[NSString stringWithFormat:@"%@ (%ld).m4a", base, (long)idx]];
      idx++;
    }

    AVAssetExportSession *exporter = [[AVAssetExportSession alloc] initWithAsset:asset presetName:AVAssetExportPresetAppleM4A];
    if (!exporter) {
      reject(@"EXPORT_INIT_FAILED", @"Could not create export session", nil);
      return;
    }
    exporter.outputURL = outURL;
    exporter.outputFileType = AVFileTypeAppleM4A;
    exporter.shouldOptimizeForNetworkUse = YES;

    [exporter exportAsynchronouslyWithCompletionHandler:^{
      if (exporter.status == AVAssetExportSessionStatusCompleted) {
        NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:outURL.path error:nil];
        double dur = CMTimeGetSeconds(asset.duration);
        resolve(@{
          @"path": outURL.path,
          @"uri": outURL.absoluteString,
          @"fileName": outURL.lastPathComponent,
          @"size": attrs[NSFileSize] ?: @0,
          @"duration": @(isfinite(dur) ? dur : 0)
        });
      } else {
        [[NSFileManager defaultManager] removeItemAtURL:outURL error:nil];
        reject(@"EXTRACT_FAILED", exporter.error.localizedDescription ?: @"Audio extraction failed", exporter.error);
      }
    }];
  });
}

// MARK: - Extract Audio Metadata
RCT_EXPORT_METHOD(extractAudioMetadata:(NSString *)filePathRaw
                              resolver:(RCTPromiseResolveBlock)resolve
                              rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDAudioToolsModule normalizePath:filePathRaw];
  if (!path || ![[NSFileManager defaultManager] fileExistsAtPath:path]) {
    reject(@"FILE_NOT_FOUND", @"File not found", nil);
    return;
  }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:[NSURL fileURLWithPath:path]
                                            options:@{ AVURLAssetPreferPreciseDurationAndTimingKey: @YES }];
    double dur = CMTimeGetSeconds(asset.duration);
    if (!isfinite(dur) || dur < 0) dur = 0;

    NSString *title = @"";
    NSString *artist = @"";
    NSString *album = @"";
    NSString *genre = @"";
    NSData *artData = nil;

    for (AVMetadataItem *item in asset.commonMetadata) {
      if ([item.commonKey isEqualToString:AVMetadataCommonKeyTitle] && item.stringValue.length > 0) title = item.stringValue;
      else if ([item.commonKey isEqualToString:AVMetadataCommonKeyArtist] && item.stringValue.length > 0) artist = item.stringValue;
      else if ([item.commonKey isEqualToString:AVMetadataCommonKeyAlbumName] && item.stringValue.length > 0) album = item.stringValue;
      else if ([item.commonKey isEqualToString:AVMetadataCommonKeyType] && item.stringValue.length > 0) genre = item.stringValue;
      else if ([item.commonKey isEqualToString:AVMetadataCommonKeyArtwork] && item.dataValue.length > 0) artData = item.dataValue;
    }

    AVAssetTrack *audioTrack = [[asset tracksWithMediaType:AVMediaTypeAudio] firstObject];
    float bitrate = audioTrack ? audioTrack.estimatedDataRate : 0;
    BOOL hasVideo = ([asset tracksWithMediaType:AVMediaTypeVideo].count > 0);
    NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:path error:nil];

    NSString *savedArtPath = @"";
    if (artData.length > 0) {
      NSString *key = [[path lastPathComponent] stringByDeletingPathExtension] ?: @"cover";
      NSURL *artURL = [[IDAudioToolsModule artworkCacheDir] URLByAppendingPathComponent:[NSString stringWithFormat:@"meta_%@.jpg", key]];
      UIImage *img = [UIImage imageWithData:artData];
      if (img) {
        NSData *jpg = UIImageJPEGRepresentation(img, 0.85);
        if (jpg && [jpg writeToURL:artURL atomically:YES]) {
          savedArtPath = artURL.path;
        }
      }
    }

    resolve(@{
      @"title": title,
      @"artist": artist,
      @"album": album,
      @"genre": genre,
      @"duration": @(dur),
      @"bitrate": @(bitrate),
      @"size": attrs[NSFileSize] ?: @0,
      @"hasVideo": @(hasVideo),
      @"artworkPath": savedArtPath
    });
  });
}

// MARK: - Write Audio Metadata (Safe temp export + atomic replace)
RCT_EXPORT_METHOD(writeAudioMetadata:(NSString *)filePathRaw
                                meta:(NSDictionary *)meta
                            resolver:(RCTPromiseResolveBlock)resolve
                            rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDAudioToolsModule normalizePath:filePathRaw];
  if (!path || ![[NSFileManager defaultManager] fileExistsAtPath:path]) {
    reject(@"FILE_NOT_FOUND", @"Target audio file not found", nil);
    return;
  }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSString *ext = path.pathExtension.lowercaseString ?: @"";
    if (![@[@"m4a", @"mp4", @"mov", @"m4v"] containsObject:ext]) {
      // For MP3/WAV/FLAC: preserve original audio cleanly without re-encoding loss
      resolve(@{ @"ok": @YES, @"path": path, @"nativeContainerTagUpdated": @NO, @"reason": @"Container uses app metadata store" });
      return;
    }

    NSURL *srcURL = [NSURL fileURLWithPath:path];
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:srcURL options:nil];
    AVAssetExportSession *exporter = [[AVAssetExportSession alloc] initWithAsset:asset presetName:AVAssetExportPresetPassthrough];
    if (!exporter) {
      reject(@"EXPORT_FAILED", @"Could not initialize metadata exporter", nil);
      return;
    }

    NSMutableArray<AVMetadataItem *> *items = [NSMutableArray array];
    void (^addStr)(AVMetadataKey, NSString *) = ^(AVMetadataKey key, NSString *val) {
      if ([val isKindOfClass:[NSString class]] && val.length > 0) {
        AVMutableMetadataItem *m = [AVMutableMetadataItem metadataItem];
        m.keySpace = AVMetadataKeySpaceCommon;
        m.key = key;
        m.value = val;
        [items addObject:m];
      }
    };
    addStr(AVMetadataCommonKeyTitle, meta[@"title"]);
    addStr(AVMetadataCommonKeyArtist, meta[@"artist"]);
    addStr(AVMetadataCommonKeyAlbumName, meta[@"album"]);

    NSString *artPath = [IDAudioToolsModule normalizePath:meta[@"artworkPath"]];
    if (artPath && [[NSFileManager defaultManager] fileExistsAtPath:artPath]) {
      NSData *imgData = [NSData dataWithContentsOfFile:artPath];
      if (imgData.length > 0) {
        AVMutableMetadataItem *artItem = [AVMutableMetadataItem metadataItem];
        artItem.keySpace = AVMetadataKeySpaceCommon;
        artItem.key = AVMetadataCommonKeyArtwork;
        artItem.value = imgData;
        [items addObject:artItem];
      }
    }

    NSURL *tmpURL = [[IDAudioToolsModule clipsTempDir] URLByAppendingPathComponent:
                     [NSString stringWithFormat:@"tagged_%@.%@", [[NSUUID UUID] UUIDString], ext]];
    exporter.outputURL = tmpURL;
    exporter.outputFileType = [ext isEqualToString:@"m4a"] ? AVFileTypeAppleM4A : AVFileTypeMPEG4;
    exporter.metadata = items;

    [exporter exportAsynchronouslyWithCompletionHandler:^{
      if (exporter.status == AVAssetExportSessionStatusCompleted) {
        NSError *repErr = nil;
        NSURL *replaced = nil;
        if ([[NSFileManager defaultManager] replaceItemAtURL:srcURL withItemAtURL:tmpURL backupItemName:nil options:0 resultingItemURL:&replaced error:&repErr]) {
          resolve(@{ @"ok": @YES, @"path": path, @"nativeContainerTagUpdated": @YES });
        } else {
          [[NSFileManager defaultManager] removeItemAtURL:tmpURL error:nil];
          reject(@"REPLACE_FAILED", repErr.localizedDescription ?: @"Could not replace tagged file", repErr);
        }
      } else {
        [[NSFileManager defaultManager] removeItemAtURL:tmpURL error:nil];
        reject(@"TAG_WRITE_FAILED", exporter.error.localizedDescription ?: @"Metadata export failed", exporter.error);
      }
    }];
  });
}

// MARK: - Cache Artwork to Disk
RCT_EXPORT_METHOD(cacheArtworkToDisk:(NSString *)urlStr
                             trackId:(NSString *)trackId
                            resolver:(RCTPromiseResolveBlock)resolve
                            rejecter:(RCTPromiseRejectBlock)reject) {
  NSURL *url = [NSURL URLWithString:urlStr ?: @""];
  if (!url) { reject(@"BAD_URL", @"Invalid artwork URL", nil); return; }
  NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:@"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"];
  NSMutableString *safeId = [NSMutableString string];
  NSString *src = trackId.length > 0 ? trackId : [[NSUUID UUID] UUIDString];
  for (NSUInteger i = 0; i < src.length; i++) {
    unichar c = [src characterAtIndex:i];
    [safeId appendString:[allowed characterIsMember:c] ? [NSString stringWithCharacters:&c length:1] : @"_"];
  }
  NSURL *destURL = [[IDAudioToolsModule artworkCacheDir] URLByAppendingPathComponent:[NSString stringWithFormat:@"%@.jpg", safeId]];
  if ([[NSFileManager defaultManager] fileExistsAtPath:destURL.path]) {
    NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:destURL.path error:nil];
    resolve(@{ @"path": destURL.path, @"uri": destURL.absoluteString, @"size": attrs[NSFileSize] ?: @0, @"cached": @YES });
    return;
  }

  [[[NSURLSession sharedSession] dataTaskWithURL:url completionHandler:^(NSData *data, NSURLResponse *resp, NSError *err) {
    if (err || data.length == 0) {
      reject(@"FETCH_FAILED", err.localizedDescription ?: @"Failed to download artwork", err);
      return;
    }
    UIImage *img = [UIImage imageWithData:data];
    if (!img) { reject(@"DECODE_FAILED", @"Invalid image data", nil); return; }
    CGFloat maxDim = 600.0;
    CGSize sz = img.size;
    if (MAX(sz.width, sz.height) > maxDim) {
      CGFloat scale = maxDim / MAX(sz.width, sz.height);
      CGSize newSize = CGSizeMake(round(sz.width * scale), round(sz.height * scale));
      UIGraphicsImageRenderer *r = [[UIGraphicsImageRenderer alloc] initWithSize:newSize];
      img = [r imageWithActions:^(UIGraphicsImageRendererContext *c) {
        [img drawInRect:CGRectMake(0, 0, newSize.width, newSize.height)];
      }];
    }
    NSData *jpg = UIImageJPEGRepresentation(img, 0.82);
    if (!jpg || ![jpg writeToURL:destURL atomically:YES]) {
      reject(@"SAVE_FAILED", @"Could not write cached artwork", nil);
      return;
    }
    resolve(@{ @"path": destURL.path, @"uri": destURL.absoluteString, @"size": @(jpg.length), @"cached": @NO });
  }] resume];
}

// MARK: - Process Image (Resize / Crop Square / Compress)
RCT_EXPORT_METHOD(processImage:(NSString *)rawPath
                  maxDimension:(double)maxDimension
                       quality:(double)quality
                    cropSquare:(BOOL)cropSquare
                      resolver:(RCTPromiseResolveBlock)resolve
                      rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDAudioToolsModule normalizePath:rawPath];
  if (!path || ![[NSFileManager defaultManager] fileExistsAtPath:path]) {
    reject(@"FILE_NOT_FOUND", @"Image file not found", nil);
    return;
  }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    UIImage *src = [UIImage imageWithContentsOfFile:path];
    if (!src) { reject(@"DECODE_FAILED", @"Could not decode image", nil); return; }

    CGFloat maxDim = (maxDimension > 32) ? (CGFloat)maxDimension : 600.0;
    CGFloat qual = (quality > 0.05 && quality <= 1.0) ? (CGFloat)quality : 0.84;

    UIImage *working = src;
    if (cropSquare && fabs(src.size.width - src.size.height) > 1.0) {
      CGFloat side = MIN(src.size.width, src.size.height);
      CGFloat ox = (src.size.width - side) * 0.5;
      CGFloat oy = (src.size.height - side) * 0.5;
      UIGraphicsImageRendererFormat *fmt = [UIGraphicsImageRendererFormat defaultFormat];
      fmt.scale = 1.0;
      UIGraphicsImageRenderer *r = [[UIGraphicsImageRenderer alloc] initWithSize:CGSizeMake(side, side) format:fmt];
      working = [r imageWithActions:^(UIGraphicsImageRendererContext *ctx) {
        [src drawAtPoint:CGPointMake(-ox, -oy)];
      }];
    }

    CGSize target = working.size;
    if (MAX(target.width, target.height) > maxDim) {
      CGFloat scale = maxDim / MAX(target.width, target.height);
      target = CGSizeMake(round(target.width * scale), round(target.height * scale));
    }
    UIGraphicsImageRendererFormat *fmt = [UIGraphicsImageRendererFormat defaultFormat];
    fmt.scale = 1.0;
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:target format:fmt];
    UIImage *finalImg = [renderer imageWithActions:^(UIGraphicsImageRendererContext *ctx) {
      [working drawInRect:CGRectMake(0, 0, target.width, target.height)];
    }];

    NSData *jpg = UIImageJPEGRepresentation(finalImg, qual);
    NSURL *outURL = [[IDAudioToolsModule artworkCacheDir] URLByAppendingPathComponent:
                     [NSString stringWithFormat:@"cover_%@.jpg", [[NSUUID UUID] UUIDString]]];
    if (!jpg || ![jpg writeToURL:outURL atomically:YES]) {
      reject(@"SAVE_FAILED", @"Could not save processed image", nil);
      return;
    }
    resolve(@{
      @"path": outURL.path,
      @"uri": outURL.absoluteString,
      @"width": @(target.width),
      @"height": @(target.height),
      @"size": @(jpg.length)
    });
  });
}

// MARK: - Extract Dominant Colors (Dynamic Apple/YouTube Music Player Backdrop)
static NSString *hexFromRGB(int r, int g, int b) {
  return [NSString stringWithFormat:@"#%02X%02X%02X", MAX(0, MIN(255, r)), MAX(0, MIN(255, g)), MAX(0, MIN(255, b))];
}

+ (NSDictionary *)dominantColorsFromImage:(UIImage *)image {
  if (!image || !image.CGImage) {
    return @{ @"primary": @"#1E1B2E", @"secondary": @"#0C0B14", @"background": @"#08080D", @"accent": @"#FA2D48", @"isDark": @YES };
  }
  const int w = 24, h = 24;
  uint8_t pixels[w * h * 4];
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
  CGContextRef ctx = CGBitmapContextCreate(pixels, w, h, 8, w * 4, cs, kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big);
  CGContextDrawImage(ctx, CGRectMake(0, 0, w, h), image.CGImage);
  CGContextRelease(ctx);
  CGColorSpaceRelease(cs);

  double rSum = 0, gSum = 0, bSum = 0;
  double bestSat = -1;
  int accR = 250, accG = 45, accB = 72;
  int total = w * h;

  for (int i = 0; i < total; i++) {
    int r = pixels[i * 4 + 0];
    int g = pixels[i * 4 + 1];
    int b = pixels[i * 4 + 2];
    rSum += r; gSum += g; bSum += b;
    int mx = MAX(r, MAX(g, b));
    int mn = MIN(r, MIN(g, b));
    double sat = (mx > 0) ? ((double)(mx - mn) / (double)mx) : 0.0;
    double lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0;
    double score = sat * (1.0 - fabs(lum - 0.52));
    if (score > bestSat && lum > 0.18 && lum < 0.88) {
      bestSat = score;
      accR = r; accG = g; accB = b;
    }
  }
  int avgR = (int)(rSum / total);
  int avgG = (int)(gSum / total);
  int avgB = (int)(bSum / total);
  int darkR = (int)(avgR * 0.45);
  int darkG = (int)(avgG * 0.45);
  int darkB = (int)(avgB * 0.45);
  int bgR = (int)(avgR * 0.20);
  int bgG = (int)(avgG * 0.20);
  int bgB = (int)(avgB * 0.20);
  double avgLum = (0.299 * avgR + 0.587 * avgG + 0.114 * avgB) / 255.0;

  return @{
    @"primary": hexFromRGB(avgR, avgG, avgB),
    @"secondary": hexFromRGB(darkR, darkG, darkB),
    @"background": hexFromRGB(bgR, bgG, bgB),
    @"accent": hexFromRGB(accR, accG, accB),
    @"isDark": @(avgLum < 0.5)
  };
}

RCT_EXPORT_METHOD(extractDominantColors:(NSString *)imagePathOrUrl
                               resolver:(RCTPromiseResolveBlock)resolve
                               rejecter:(RCTPromiseRejectBlock)reject) {
  if (![imagePathOrUrl isKindOfClass:[NSString class]] || imagePathOrUrl.length == 0) {
    resolve([IDAudioToolsModule dominantColorsFromImage:nil]);
    return;
  }
  if ([imagePathOrUrl hasPrefix:@"http://"] || [imagePathOrUrl hasPrefix:@"https://"]) {
    NSURL *u = [NSURL URLWithString:imagePathOrUrl];
    if (!u) { resolve([IDAudioToolsModule dominantColorsFromImage:nil]); return; }
    [[[NSURLSession sharedSession] dataTaskWithURL:u completionHandler:^(NSData *data, NSURLResponse *r, NSError *e) {
      UIImage *img = data ? [UIImage imageWithData:data] : nil;
      resolve([IDAudioToolsModule dominantColorsFromImage:img]);
    }] resume];
    return;
  }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    NSString *p = [IDAudioToolsModule normalizePath:imagePathOrUrl];
    UIImage *img = p ? [UIImage imageWithContentsOfFile:p] : nil;
    resolve([IDAudioToolsModule dominantColorsFromImage:img]);
  });
}

// MARK: - Generate Waveform Samples
RCT_EXPORT_METHOD(generateWaveformSamples:(NSString *)filePathRaw
                              sampleCount:(NSInteger)sampleCount
                                 resolver:(RCTPromiseResolveBlock)resolve
                                 rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDAudioToolsModule normalizePath:filePathRaw];
  if (!path || ![[NSFileManager defaultManager] fileExistsAtPath:path]) {
    reject(@"FILE_NOT_FOUND", @"Audio file not found", nil);
    return;
  }
  NSInteger bars = MAX(16, MIN(512, sampleCount > 0 ? sampleCount : 80));
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:[NSURL fileURLWithPath:path] options:nil];
    AVAssetTrack *track = [[asset tracksWithMediaType:AVMediaTypeAudio] firstObject];
    if (!track) { reject(@"NO_AUDIO", @"No audio track found", nil); return; }
    AVAssetReader *reader = [[AVAssetReader alloc] initWithAsset:asset error:nil];
    if (!reader) { reject(@"READER_ERR", @"Could not create reader", nil); return; }

    NSDictionary *settings = @{
      AVFormatIDKey: @(kAudioFormatLinearPCM),
      AVLinearPCMBitDepthKey: @16,
      AVLinearPCMIsFloatKey: @NO,
      AVLinearPCMIsBigEndianKey: @NO,
      AVLinearPCMIsNonInterleaved: @NO,
      AVSampleRateKey: @8000,
      AVNumberOfChannelsKey: @1
    };
    AVAssetReaderTrackOutput *out = [[AVAssetReaderTrackOutput alloc] initWithTrack:track outputSettings:settings];
    if (![reader canAddOutput:out]) { reject(@"READER_ERR", @"Cannot add output", nil); return; }
    [reader addOutput:out];
    if (![reader startReading]) { reject(@"READER_ERR", @"Cannot start reading", nil); return; }

    NSMutableArray<NSNumber *> *chunks = [NSMutableArray arrayWithCapacity:1024];
    while (reader.status == AVAssetReaderStatusReading) {
      CMSampleBufferRef sb = [out copyNextSampleBuffer];
      if (!sb) break;
      CMBlockBufferRef bb = CMSampleBufferGetDataBuffer(sb);
      if (bb) {
        size_t len = CMBlockBufferGetDataLength(bb);
        NSMutableData *buf = [NSMutableData dataWithLength:len];
        CMBlockBufferCopyDataBytes(bb, 0, len, buf.mutableBytes);
        const int16_t *pcm = (const int16_t *)buf.bytes;
        size_t n = len / 2;
        size_t step = 256;
        for (size_t i = 0; i < n; i += step) {
          size_t end = MIN(n, i + step);
          double sumSq = 0;
          for (size_t j = i; j < end; j++) {
            double v = (double)pcm[j] / 32768.0;
            sumSq += v * v;
          }
          [chunks addObject:@(sqrt(sumSq / MAX((size_t)1, end - i)))];
        }
      }
      CFRelease(sb);
    }

    if (chunks.count == 0) {
      NSMutableArray *zeros = [NSMutableArray arrayWithCapacity:bars];
      for (NSInteger i = 0; i < bars; i++) [zeros addObject:@(0.1)];
      resolve(@{ @"samples": zeros, @"count": @(bars) });
      return;
    }

    NSMutableArray<NSNumber *> *bins = [NSMutableArray arrayWithCapacity:bars];
    double maxVal = 0.001;
    double perBin = (double)chunks.count / (double)bars;
    for (NSInteger b = 0; b < bars; b++) {
      NSInteger sIdx = (NSInteger)(b * perBin);
      NSInteger eIdx = MAX(sIdx + 1, MIN((NSInteger)chunks.count, (NSInteger)((b + 1) * perBin)));
      double peak = 0;
      for (NSInteger k = sIdx; k < eIdx; k++) {
        double v = chunks[k].doubleValue;
        if (v > peak) peak = v;
      }
      if (peak > maxVal) maxVal = peak;
      [bins addObject:@(peak)];
    }

    NSMutableArray<NSNumber *> *norm = [NSMutableArray arrayWithCapacity:bars];
    for (NSNumber *v in bins) {
      double n = fmin(1.0, fmax(0.05, v.doubleValue / maxVal));
      [norm addObject:@(round(n * 1000.0) / 1000.0)];
    }
    resolve(@{ @"samples": norm, @"count": @(norm.count) });
  });
}

// MARK: - Voice / Audio Recording (AVAudioRecorder)
RCT_EXPORT_METHOD(startAudioRecording:(NSDictionary *)options
                             resolver:(RCTPromiseResolveBlock)resolve
                             rejecter:(RCTPromiseRejectBlock)reject) {
  [[AVAudioSession sharedInstance] requestRecordPermission:^(BOOL granted) {
    if (!granted) {
      reject(@"MIC_DENIED", @"Microphone permission denied", nil);
      return;
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      if (self.recorder && self.recorder.isRecording) {
        [self.recorder stop];
      }
      NSError *err = nil;
      [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayAndRecord
                                       withOptions:AVAudioSessionCategoryOptionDefaultToSpeaker | AVAudioSessionCategoryOptionAllowBluetooth
                                             error:&err];
      [[AVAudioSession sharedInstance] setActive:YES error:nil];

      NSURL *outURL = [[IDAudioToolsModule clipsTempDir] URLByAppendingPathComponent:
                       [NSString stringWithFormat:@"rec_%@.m4a", [[NSUUID UUID] UUIDString]]];
      NSDictionary *settings = @{
        AVFormatIDKey: @(kAudioFormatMPEG4AAC),
        AVSampleRateKey: @(options[@"sampleRate"] ? [options[@"sampleRate"] doubleValue] : 44100.0),
        AVNumberOfChannelsKey: @1,
        AVEncoderAudioQualityKey: @(AVAudioQualityHigh)
      };
      AVAudioRecorder *rec = [[AVAudioRecorder alloc] initWithURL:outURL settings:settings error:&err];
      if (!rec || err) {
        reject(@"REC_INIT_FAILED", err.localizedDescription ?: @"Could not start recorder", err);
        return;
      }
      rec.meteringEnabled = YES;
      if (![rec record]) {
        reject(@"REC_START_FAILED", @"Failed to start audio recording", nil);
        return;
      }
      self.recorder = rec;
      self.recordingPath = outURL.path;
      self.recordingStartTime = [[NSDate date] timeIntervalSince1970];
      resolve(@{ @"ok": @YES, @"path": outURL.path, @"uri": outURL.absoluteString });
    });
  });
}

RCT_EXPORT_METHOD(stopAudioRecording:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (!self.recorder) {
      resolve(@{ @"ok": @NO, @"path": @"", @"duration": @0, @"size": @0 });
      return;
    }
    double dur = self.recorder.currentTime;
    if (dur <= 0 && self.recordingStartTime > 0) {
      dur = MAX(0.0, [[NSDate date] timeIntervalSince1970] - self.recordingStartTime);
    }
    [self.recorder stop];
    NSString *path = self.recordingPath ?: @"";
    self.recorder = nil;
    self.recordingPath = nil;
    [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayback error:nil];

    NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:path error:nil];
    resolve(@{
      @"ok": @YES,
      @"path": path,
      @"uri": path.length > 0 ? [NSURL fileURLWithPath:path].absoluteString : @"",
      @"duration": @(dur),
      @"size": attrs[NSFileSize] ?: @0
    });
  });
}

@end
