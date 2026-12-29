#import "IDShareModule.h"
#import <UIKit/UIKit.h>
#import <Photos/Photos.h>

@implementation IDShareModule

RCT_EXPORT_MODULE(IDShareModule);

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
  if (!keyWin) {
    for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
      if ([s isKindOfClass:[UIWindowScene class]]) {
        keyWin = ((UIWindowScene *)s).windows.firstObject;
        if (keyWin) break;
      }
    }
  }
  UIViewController *vc = keyWin.rootViewController;
  while (vc.presentedViewController) vc = vc.presentedViewController;
  return vc;
}

+ (NSString *)normalizePath:(NSString *)raw {
  if (![raw isKindOfClass:[NSString class]] || raw.length == 0) return nil;
  if ([raw hasPrefix:@"file://"]) return [NSURL URLWithString:raw].path;
  return raw;
}

+ (NSString *)sanitizeComponent:(NSString *)raw {
  if (![raw isKindOfClass:[NSString class]]) return @"";
  NSCharacterSet *illegal = [NSCharacterSet characterSetWithCharactersInString:@"/\\?%*|\"<>:\n\r\t"];
  NSString *clean = [[raw componentsSeparatedByCharactersInSet:illegal] componentsJoinedByString:@" "];
  while ([clean containsString:@"  "]) {
    clean = [clean stringByReplacingOccurrencesOfString:@"  " withString:@" "];
  }
  clean = [clean stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  if (clean.length > 90) clean = [clean substringToIndex:90];
  return clean;
}

+ (UIColor *)colorFromHex:(NSString *)hex fallback:(UIColor *)fallback {
  if (![hex isKindOfClass:[NSString class]] || hex.length < 6) return fallback;
  NSString *c = [[hex stringByReplacingOccurrencesOfString:@"#" withString:@""] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  unsigned int rgb = 0;
  if (![[NSScanner scannerWithString:c] scanHexInt:&rgb]) return fallback;
  return [UIColor colorWithRed:((rgb >> 16) & 0xFF) / 255.0
                         green:((rgb >> 8) & 0xFF) / 255.0
                          blue:(rgb & 0xFF) / 255.0
                         alpha:1.0];
}

+ (void)presentActivityControllerWithItems:(NSArray *)items
                              tempDirToClean:(NSURL *)tempDir
                                    resolver:(RCTPromiseResolveBlock)resolve
                                    rejecter:(RCTPromiseRejectBlock)reject {
  dispatch_async(dispatch_get_main_queue(), ^{
    UIViewController *vc = [IDShareModule topViewController];
    if (!vc) {
      if (tempDir) [[NSFileManager defaultManager] removeItemAtURL:tempDir error:nil];
      reject(@"NO_VC", @"No active view controller for sharing", nil);
      return;
    }
    UIActivityViewController *avc = [[UIActivityViewController alloc] initWithActivityItems:items applicationActivities:nil];
    if (avc.popoverPresentationController) {
      avc.popoverPresentationController.sourceView = vc.view;
      avc.popoverPresentationController.sourceRect = CGRectMake(CGRectGetMidX(vc.view.bounds), CGRectGetMidY(vc.view.bounds), 1, 1);
      avc.popoverPresentationController.permittedArrowDirections = 0;
    }
    avc.completionWithItemsHandler = ^(UIActivityType activityType, BOOL completed, NSArray *returnedItems, NSError *activityError) {
      if (tempDir) {
        [[NSFileManager defaultManager] removeItemAtURL:tempDir error:nil];
      }
      if (activityError) {
        resolve(@{ @"completed": @NO, @"error": activityError.localizedDescription ?: @"Share failed" });
      } else {
        resolve(@{ @"completed": @(completed), @"activityType": activityType ?: @"" });
      }
    };
    [vc presentViewController:avc animated:YES completion:nil];
  });
}

RCT_EXPORT_METHOD(shareAudioWithTitle:(NSString *)filePath
                                title:(NSString *)title
                               artist:(NSString *)artist
                             resolver:(RCTPromiseResolveBlock)resolve
                             rejecter:(RCTPromiseRejectBlock)reject) {
  NSDictionary *item = @{
    @"filePath": filePath ?: @"",
    @"title": title ?: @"",
    @"artist": artist ?: @""
  };
  [self shareMultipleAudioWithTitles:@[item] resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(shareMultipleAudioWithTitles:(NSArray<NSDictionary *> *)items
                                      resolver:(RCTPromiseResolveBlock)resolve
                                      rejecter:(RCTPromiseRejectBlock)reject) {
  if (![items isKindOfClass:[NSArray class]] || items.count == 0) {
    reject(@"EMPTY_ITEMS", @"No files provided to share", nil);
    return;
  }

  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSFileManager *fm = [NSFileManager defaultManager];
    NSURL *tmpRoot = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:
                                             [NSString stringWithFormat:@"idshare_%@", [[NSUUID UUID] UUIDString]]]
                                isDirectory:YES];
    [fm createDirectoryAtURL:tmpRoot withIntermediateDirectories:YES attributes:nil error:nil];

    NSMutableArray<NSURL *> *shareURLs = [NSMutableArray array];
    NSMutableSet<NSString *> *usedNames = [NSMutableSet set];

    for (NSDictionary *item in items) {
      if (![item isKindOfClass:[NSDictionary class]]) continue;
      NSString *srcPath = [IDShareModule normalizePath:item[@"filePath"]];
      if (!srcPath || ![fm fileExistsAtPath:srcPath]) continue;

      NSString *ext = srcPath.pathExtension.lowercaseString;
      if (ext.length == 0) ext = @"mp3";
      NSString *cleanTitle = [IDShareModule sanitizeComponent:item[@"title"]];
      NSString *cleanArtist = [IDShareModule sanitizeComponent:item[@"artist"]];
      NSString *baseName = nil;
      if (cleanTitle.length > 0 && cleanArtist.length > 0) {
        baseName = [NSString stringWithFormat:@"%@ - %@", cleanTitle, cleanArtist];
      } else if (cleanTitle.length > 0) {
        baseName = cleanTitle;
      } else {
        baseName = [[srcPath lastPathComponent] stringByDeletingPathExtension] ?: @"Track";
      }

      NSString *candidate = [NSString stringWithFormat:@"%@.%@", baseName, ext];
      NSInteger dup = 2;
      while ([usedNames containsObject:candidate.lowercaseString]) {
        candidate = [NSString stringWithFormat:@"%@ (%ld).%@", baseName, (long)dup, ext];
        dup++;
      }
      [usedNames addObject:candidate.lowercaseString];

      NSURL *destURL = [tmpRoot URLByAppendingPathComponent:candidate];
      if ([fm linkItemAtPath:srcPath toPath:destURL.path error:nil] ||
          [fm copyItemAtPath:srcPath toPath:destURL.path error:nil]) {
        [shareURLs addObject:destURL];
      }
    }

    if (shareURLs.count == 0) {
      [fm removeItemAtURL:tmpRoot error:nil];
      reject(@"NO_VALID_FILES", @"None of the requested files exist on disk", nil);
      return;
    }

    [IDShareModule presentActivityControllerWithItems:shareURLs tempDirToClean:tmpRoot resolver:resolve rejecter:reject];
  });
}

RCT_EXPORT_METHOD(shareLyricsCardImage:(NSDictionary *)options
                              resolver:(RCTPromiseResolveBlock)resolve
                              rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSString *lyrics = [options[@"lyrics"] isKindOfClass:[NSString class]] ? options[@"lyrics"] : @"";
    NSString *title = [options[@"title"] isKindOfClass:[NSString class]] ? options[@"title"] : @"iD Music";
    NSString *artist = [options[@"artist"] isKindOfClass:[NSString class]] ? options[@"artist"] : @"";
    NSString *watermark = [options[@"watermark"] isKindOfClass:[NSString class]] ? options[@"watermark"] : @"iD Music";
    NSString *artPath = [IDShareModule normalizePath:options[@"artworkPath"]];
    NSArray *bgColors = [options[@"bgColors"] isKindOfClass:[NSArray class]] ? options[@"bgColors"] : nil;
    BOOL shouldShare = (options[@"share"] == nil) ? YES : [options[@"share"] boolValue];

    UIColor *c1 = bgColors.count > 0 ? [IDShareModule colorFromHex:bgColors[0] fallback:[UIColor colorWithRed:0.14 green:0.06 blue:0.18 alpha:1]] : [UIColor colorWithRed:0.14 green:0.06 blue:0.18 alpha:1];
    UIColor *c2 = bgColors.count > 1 ? [IDShareModule colorFromHex:bgColors[1] fallback:[UIColor colorWithRed:0.03 green:0.03 blue:0.06 alpha:1]] : [UIColor colorWithRed:0.03 green:0.03 blue:0.06 alpha:1];

    CGSize size = CGSizeMake(1080, 1350);
    UIGraphicsImageRendererFormat *fmt = [UIGraphicsImageRendererFormat defaultFormat];
    fmt.scale = 1.0;
    fmt.opaque = YES;
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:size format:fmt];
    UIImage *card = [renderer imageWithActions:^(UIGraphicsImageRendererContext *ctx) {
      CGContextRef cg = ctx.CGContext;
      CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
      NSArray *colors = @[(__bridge id)c1.CGColor, (__bridge id)c2.CGColor];
      CGFloat locs[2] = {0.0, 1.0};
      CGGradientRef grad = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)colors, locs);
      CGContextDrawLinearGradient(cg, grad, CGPointMake(0, 0), CGPointMake(size.width, size.height), 0);
      CGGradientRelease(grad);
      CGColorSpaceRelease(cs);

      // Header artwork + title/artist
      CGFloat pad = 80;
      CGFloat artSize = 132;
      CGRect artRect = CGRectMake(pad, pad, artSize, artSize);
      UIImage *artImg = artPath ? [UIImage imageWithContentsOfFile:artPath] : nil;
      CGContextSaveGState(cg);
      [[UIBezierPath bezierPathWithRoundedRect:artRect cornerRadius:24] addClip];
      if (artImg) {
        [artImg drawInRect:artRect];
      } else {
        [[UIColor colorWithWhite:1 alpha:0.12] setFill];
        UIRectFill(artRect);
      }
      CGContextRestoreGState(cg);

      CGFloat tx = pad + artSize + 32;
      CGFloat tw = size.width - tx - pad;
      [title drawInRect:CGRectMake(tx, pad + 20, tw, 52)
         withAttributes:@{
           NSFontAttributeName: [UIFont boldSystemFontOfSize:38],
           NSForegroundColorAttributeName: [UIColor whiteColor]
         }];
      [artist drawInRect:CGRectMake(tx, pad + 78, tw, 40)
          withAttributes:@{
            NSFontAttributeName: [UIFont systemFontOfSize:28 weight:UIFontWeightMedium],
            NSForegroundColorAttributeName: [UIColor colorWithWhite:1.0 alpha:0.75]
          }];

      // Lyrics body
      NSMutableParagraphStyle *ps = [[NSMutableParagraphStyle alloc] init];
      ps.lineSpacing = 18;
      ps.alignment = NSTextAlignmentNatural;
      [lyrics drawInRect:CGRectMake(pad, pad + artSize + 72, size.width - pad * 2, size.height - (pad + artSize + 210))
          withAttributes:@{
            NSFontAttributeName: [UIFont systemFontOfSize:48 weight:UIFontWeightBold],
            NSForegroundColorAttributeName: [UIColor whiteColor],
            NSParagraphStyleAttributeName: ps
          }];

      // Footer watermark
      [watermark drawInRect:CGRectMake(pad, size.height - 96, size.width - pad * 2, 40)
             withAttributes:@{
               NSFontAttributeName: [UIFont systemFontOfSize:26 weight:UIFontWeightSemibold],
               NSForegroundColorAttributeName: [UIColor colorWithWhite:1.0 alpha:0.55]
             }];
    }];

    NSData *png = UIImagePNGRepresentation(card);
    if (!png) { reject(@"RENDER_FAILED", @"Failed to render lyrics card", nil); return; }

    NSURL *tmpDir = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:
                                            [NSString stringWithFormat:@"idlyrics_%@", [[NSUUID UUID] UUIDString]]]
                               isDirectory:YES];
    [[NSFileManager defaultManager] createDirectoryAtURL:tmpDir withIntermediateDirectories:YES attributes:nil error:nil];
    NSURL *fileURL = [tmpDir URLByAppendingPathComponent:@"lyrics_card.png"];
    [png writeToURL:fileURL atomically:YES];

    if (!shouldShare) {
      resolve(@{ @"ok": @YES, @"path": fileURL.path, @"uri": fileURL.absoluteString });
      return;
    }
    [IDShareModule presentActivityControllerWithItems:@[fileURL] tempDirToClean:tmpDir resolver:resolve rejecter:reject];
  });
}

RCT_EXPORT_METHOD(saveMediaToPhotos:(NSString *)rawPath
                            isVideo:(BOOL)isVideo
                           resolver:(RCTPromiseResolveBlock)resolve
                           rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDShareModule normalizePath:rawPath];
  if (!path || ![[NSFileManager defaultManager] fileExistsAtPath:path]) {
    reject(@"FILE_NOT_FOUND", @"Media file does not exist", nil);
    return;
  }
  NSURL *fileURL = [NSURL fileURLWithPath:path];

  void (^saveBlock)(void) = ^{
    [[PHPhotoLibrary sharedPhotoLibrary] performChanges:^{
      if (isVideo) {
        [PHAssetChangeRequest creationRequestForAssetFromVideoAtFileURL:fileURL];
      } else {
        [PHAssetChangeRequest creationRequestForAssetFromImageAtFileURL:fileURL];
      }
    } completionHandler:^(BOOL success, NSError *error) {
      if (success) {
        resolve(@{ @"ok": @YES, @"saved": @YES });
      } else {
        reject(@"PHOTOS_SAVE_FAILED", error.localizedDescription ?: @"Could not save media to Photos", error);
      }
    }];
  };

  if (@available(iOS 14.0, *)) {
    [PHPhotoLibrary requestAuthorizationForAccessLevel:PHAccessLevelAddOnly handler:^(PHAuthorizationStatus status) {
      if (status == PHAuthorizationStatusAuthorized || status == PHAuthorizationStatusLimited) {
        saveBlock();
      } else {
        reject(@"PERMISSION_DENIED", @"Photo Library add permission denied", nil);
      }
    }];
  } else {
    [PHPhotoLibrary requestAuthorization:^(PHAuthorizationStatus status) {
      if (status == PHAuthorizationStatusAuthorized) {
        saveBlock();
      } else {
        reject(@"PERMISSION_DENIED", @"Photo Library permission denied", nil);
      }
    }];
  }
}

@end
