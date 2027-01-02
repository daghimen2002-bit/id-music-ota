#import "IDMediaPickerModule.h"
#import <UIKit/UIKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <PhotosUI/PhotosUI.h>
#import <AVFoundation/AVFoundation.h>
#import <MediaPlayer/MediaPlayer.h>

@interface IDQRScannerViewController : UIViewController <AVCaptureMetadataOutputObjectsDelegate>
@property (nonatomic, strong) AVCaptureSession *session;
@property (nonatomic, strong) AVCaptureVideoPreviewLayer *previewLayer;
@property (nonatomic, copy) void (^onResult)(NSString * _Nullable code, BOOL cancelled);
@property (nonatomic, assign) BOOL resolved;
@end

@implementation IDQRScannerViewController

- (void)viewDidLoad {
  [super viewDidLoad];
  self.view.backgroundColor = [UIColor blackColor];

  AVCaptureDevice *device = [AVCaptureDevice defaultDeviceWithMediaType:AVMediaTypeVideo];
  if (!device) {
    [self finishWithCode:nil cancelled:YES];
    return;
  }
  NSError *err = nil;
  AVCaptureDeviceInput *input = [AVCaptureDeviceInput deviceInputWithDevice:device error:&err];
  if (!input || err) {
    [self finishWithCode:nil cancelled:YES];
    return;
  }

  _session = [[AVCaptureSession alloc] init];
  if ([_session canAddInput:input]) [_session addInput:input];

  AVCaptureMetadataOutput *output = [[AVCaptureMetadataOutput alloc] init];
  if ([_session canAddOutput:output]) {
    [_session addOutput:output];
    [output setMetadataObjectsDelegate:self queue:dispatch_get_main_queue()];
    output.metadataObjectTypes = @[AVMetadataObjectTypeQRCode];
  }

  _previewLayer = [AVCaptureVideoPreviewLayer layerWithSession:_session];
  _previewLayer.frame = self.view.bounds;
  _previewLayer.videoGravity = AVLayerVideoGravityResizeAspectFill;
  [self.view.layer addSublayer:_previewLayer];

  UIButton *closeBtn = [UIButton buttonWithType:UIButtonTypeSystem];
  [closeBtn setTitle:@"Close" forState:UIControlStateNormal];
  [closeBtn setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
  closeBtn.backgroundColor = [UIColor colorWithWhite:0 alpha:0.65];
  closeBtn.layer.cornerRadius = 18;
  closeBtn.titleLabel.font = [UIFont boldSystemFontOfSize:15];
  closeBtn.translatesAutoresizingMaskIntoConstraints = NO;
  [closeBtn addTarget:self action:@selector(onCancelTap) forControlEvents:UIControlEventTouchUpInside];
  [self.view addSubview:closeBtn];
  [NSLayoutConstraint activateConstraints:@[
    [closeBtn.topAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.topAnchor constant:16],
    [closeBtn.trailingAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.trailingAnchor constant:-16],
    [closeBtn.widthAnchor constraintEqualToConstant:82],
    [closeBtn.heightAnchor constraintEqualToConstant:36]
  ]];

  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    [self.session startRunning];
  });
}

- (void)viewDidLayoutSubviews {
  [super viewDidLayoutSubviews];
  _previewLayer.frame = self.view.bounds;
}

- (void)onCancelTap {
  [self finishWithCode:nil cancelled:YES];
}

- (void)finishWithCode:(NSString * _Nullable)code cancelled:(BOOL)cancelled {
  if (_resolved) return;
  _resolved = YES;
  if (_session.isRunning) {
    AVCaptureSession *s = _session;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{ [s stopRunning]; });
  }
  void (^cb)(NSString *, BOOL) = _onResult;
  _onResult = nil;
  [self dismissViewControllerAnimated:YES completion:^{
    if (cb) cb(code, cancelled);
  }];
}

- (void)captureOutput:(AVCaptureOutput *)output didOutputMetadataObjects:(NSArray<__kindof AVMetadataObject *> *)metadataObjects fromConnection:(AVCaptureConnection *)connection {
  for (AVMetadataObject *obj in metadataObjects) {
    if ([obj isKindOfClass:[AVMetadataMachineReadableCodeObject class]]) {
      NSString *val = ((AVMetadataMachineReadableCodeObject *)obj).stringValue;
      if (val.length > 0) {
        [self finishWithCode:val cancelled:NO];
        return;
      }
    }
  }
}

@end

@interface IDMediaPickerModule () <UIDocumentPickerDelegate, PHPickerViewControllerDelegate, UIImagePickerControllerDelegate, UINavigationControllerDelegate>
@property (nonatomic, copy) RCTPromiseResolveBlock docResolve;
@property (nonatomic, copy) RCTPromiseResolveBlock photoResolve;
@property (nonatomic, copy) RCTPromiseResolveBlock cameraResolve;
@end

@implementation IDMediaPickerModule

RCT_EXPORT_MODULE(IDMediaPickerModule);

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

+ (NSURL *)downloadsDir {
  NSURL *docs = [[[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *d = [docs URLByAppendingPathComponent:@"Downloads" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:d withIntermediateDirectories:YES attributes:nil error:nil];
  return d;
}

+ (NSURL *)pickedMediaDir {
  NSURL *caches = [[[NSFileManager defaultManager] URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *d = [caches URLByAppendingPathComponent:@"idmusic_picked" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:d withIntermediateDirectories:YES attributes:nil error:nil];
  return d;
}

// Detects the real container of a picked file (audio magic bytes) while keeping video extensions intact
+ (NSString *)safeExtensionForURL:(NSURL *)url {
  NSString *raw = url.pathExtension.lowercaseString ?: @"";
  NSSet *videoExts = [NSSet setWithArray:@[@"mp4", @"mov", @"m4v"]];
  if ([videoExts containsObject:raw]) return raw;
  NSData *head = nil;
  NSFileHandle *fh = [NSFileHandle fileHandleForReadingFromURL:url error:nil];
  if (fh) {
    head = [fh readDataUpToLength:16 error:nil];
    [fh closeAndReturnError:nil];
  }
  if (head.length >= 12) {
    const uint8_t *b = (const uint8_t *)head.bytes;
    if (memcmp(b + 4, "ftyp", 4) == 0) return @"m4a";
    if (memcmp(b, "fLaC", 4) == 0) return @"flac";
    if (memcmp(b, "RIFF", 4) == 0 && memcmp(b + 8, "WAVE", 4) == 0) return @"wav";
    if (memcmp(b, "OggS", 4) == 0) return @"ogg";
    if (memcmp(b, "ID3", 3) == 0) return @"mp3";
    if (b[0] == 0xFF && (b[1] & 0xE0) == 0xE0) {
      uint8_t layer = (b[1] >> 1) & 0x03;
      return (layer == 0) ? @"aac" : @"mp3";
    }
  }
  return raw.length > 0 ? raw : @"mp3";
}

// MARK: - 1. UIDocumentPickerViewController (Audio & Video Multi-Select)
RCT_EXPORT_METHOD(pickAudioAndVideoFiles:(BOOL)allowMultiple
                                resolver:(RCTPromiseResolveBlock)resolve
                                rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    UIViewController *vc = [IDMediaPickerModule topViewController];
    if (!vc) { resolve(@[]); return; }
    self.docResolve = resolve;

    NSMutableArray<UTType *> *types = [@[UTTypeAudio, UTTypeMP3, UTTypeMPEG4Audio, UTTypeWAV, UTTypeMovie, UTTypeVideo, UTTypeMPEG4Movie, UTTypeQuickTimeMovie] mutableCopy];
    UTType *flac = [UTType typeWithIdentifier:@"org.xiph.flac"];
    if (flac) [types addObject:flac];
    UTType *m4a = [UTType typeWithIdentifier:@"com.apple.m4a-audio"];
    if (m4a) [types addObject:m4a];

    UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:types asCopy:YES];
    picker.allowsMultipleSelection = allowMultiple;
    picker.delegate = self;
    [vc presentViewController:picker animated:YES completion:nil];
  });
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
  RCTPromiseResolveBlock cb = self.docResolve;
  self.docResolve = nil;
  if (cb) cb(@[]);
}

- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
  RCTPromiseResolveBlock cb = self.docResolve;
  self.docResolve = nil;
  if (!cb) return;

  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSFileManager *fm = [NSFileManager defaultManager];
    NSURL *dlDir = [IDMediaPickerModule downloadsDir];
    NSMutableArray *imported = [NSMutableArray array];

    for (NSURL *u in urls) {
      BOOL scoped = [u startAccessingSecurityScopedResource];
      @try {
        NSString *origName = u.lastPathComponent ?: @"Audio";
        NSString *origBase = [origName stringByDeletingPathExtension];
        if (origBase.length == 0) origBase = @"Audio";
        NSString *ext = [IDMediaPickerModule safeExtensionForURL:u];
        // Safe ASCII file name (no spaces/Arabic/special chars) so playback never fails to resolve the path
        NSString *tid = [NSString stringWithFormat:@"local-%@", [[NSUUID UUID] UUIDString]];
        NSString *fileName = [NSString stringWithFormat:@"%@.%@", tid, ext];
        NSURL *dest = [dlDir URLByAppendingPathComponent:fileName];
        [fm removeItemAtURL:dest error:nil];
        NSError *copyErr = nil;
        BOOL copied = [fm copyItemAtURL:u toURL:dest error:&copyErr];
        if (!copied) {
          NSData *data = [NSData dataWithContentsOfURL:u options:NSDataReadingMappedIfSafe error:nil];
          copied = (data.length > 0) && [data writeToURL:dest atomically:YES];
        }
        if (copied) {
          AVURLAsset *asset = [AVURLAsset URLAssetWithURL:dest options:nil];
          double dur = CMTimeGetSeconds(asset.duration);
          BOOL isVideo = ([asset tracksWithMediaType:AVMediaTypeVideo].count > 0);
          NSDictionary *attrs = [fm attributesOfItemAtPath:dest.path error:nil];
          [imported addObject:@{
            @"id": tid,
            @"title": origBase,
            @"fileName": dest.lastPathComponent,
            @"originalName": origName,
            @"path": dest.path,
            @"uri": dest.absoluteString,
            @"ext": ext,
            @"duration": @(isfinite(dur) && dur > 0 ? dur : 0),
            @"size": attrs[NSFileSize] ?: @0,
            @"isVideo": @(isVideo)
          }];
        }
      } @finally {
        if (scoped) [u stopAccessingSecurityScopedResource];
      }
    }
    cb(imported);
  });
}

// MARK: - 2. PHPickerViewController (Cover Images & Videos from Photos)
RCT_EXPORT_METHOD(pickPhotoOrVideo:(NSDictionary *)options
                          resolver:(RCTPromiseResolveBlock)resolve
                          rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    UIViewController *vc = [IDMediaPickerModule topViewController];
    if (!vc) { resolve(@[]); return; }
    self.photoResolve = resolve;

    PHPickerConfiguration *cfg = [[PHPickerConfiguration alloc] init];
    NSString *mediaType = [options[@"mediaType"] isKindOfClass:[NSString class]] ? options[@"mediaType"] : @"image";
    if ([mediaType isEqualToString:@"video"]) {
      cfg.filter = [PHPickerFilter videosFilter];
    } else if ([mediaType isEqualToString:@"any"]) {
      cfg.filter = [PHPickerFilter anyFilterMatchingSubfilters:@[[PHPickerFilter imagesFilter], [PHPickerFilter videosFilter]]];
    } else {
      cfg.filter = [PHPickerFilter imagesFilter];
    }
    NSInteger limit = options[@"selectionLimit"] ? [options[@"selectionLimit"] integerValue] : 1;
    cfg.selectionLimit = MAX(0, limit);

    PHPickerViewController *picker = [[PHPickerViewController alloc] initWithConfiguration:cfg];
    picker.delegate = self;
    [vc presentViewController:picker animated:YES completion:nil];
  });
}

- (void)picker:(PHPickerViewController *)picker didFinishPicking:(NSArray<PHPickerResult *> *)results {
  [picker dismissViewControllerAnimated:YES completion:nil];
  RCTPromiseResolveBlock cb = self.photoResolve;
  self.photoResolve = nil;
  if (!cb) return;
  if (results.count == 0) { cb(@[]); return; }

  dispatch_group_t grp = dispatch_group_create();
  NSMutableArray *out = [NSMutableArray array];

  for (PHPickerResult *r in results) {
    NSItemProvider *prov = r.itemProvider;
    if ([prov hasItemConformingToTypeIdentifier:UTTypeMovie.identifier]) {
      dispatch_group_enter(grp);
      [prov loadFileRepresentationForTypeIdentifier:UTTypeMovie.identifier completionHandler:^(NSURL *url, NSError *error) {
        if (url && !error) {
          NSString *ext = url.pathExtension.lowercaseString.length > 0 ? url.pathExtension.lowercaseString : @"mov";
          NSURL *dest = [[IDMediaPickerModule downloadsDir] URLByAppendingPathComponent:[NSString stringWithFormat:@"video_%@.%@", [[NSUUID UUID] UUIDString], ext]];
          if ([[NSFileManager defaultManager] copyItemAtURL:url toURL:dest error:nil]) {
            AVURLAsset *asset = [AVURLAsset URLAssetWithURL:dest options:nil];
            double dur = CMTimeGetSeconds(asset.duration);
            @synchronized (out) {
              [out addObject:@{
                @"path": dest.path,
                @"uri": dest.absoluteString,
                @"fileName": dest.lastPathComponent,
                @"isVideo": @YES,
                @"duration": @(isfinite(dur) ? dur : 0)
              }];
            }
          }
        }
        dispatch_group_leave(grp);
      }];
    } else if ([prov canLoadObjectOfClass:[UIImage class]]) {
      dispatch_group_enter(grp);
      [prov loadObjectOfClass:[UIImage class] completionHandler:^(id<NSItemProviderReading> object, NSError *error) {
        UIImage *img = (UIImage *)object;
        if ([img isKindOfClass:[UIImage class]]) {
          NSData *jpg = UIImageJPEGRepresentation(img, 0.88);
          NSURL *dest = [[IDMediaPickerModule pickedMediaDir] URLByAppendingPathComponent:[NSString stringWithFormat:@"photo_%@.jpg", [[NSUUID UUID] UUIDString]]];
          if (jpg && [jpg writeToURL:dest atomically:YES]) {
            @synchronized (out) {
              [out addObject:@{
                @"path": dest.path,
                @"uri": dest.absoluteString,
                @"fileName": dest.lastPathComponent,
                @"isVideo": @NO,
                @"width": @(img.size.width),
                @"height": @(img.size.height)
              }];
            }
          }
        }
        dispatch_group_leave(grp);
      }];
    }
  }

  dispatch_group_notify(grp, dispatch_get_main_queue(), ^{
    cb(out);
  });
}

// MARK: - 3. Camera Capture Photo
RCT_EXPORT_METHOD(captureCameraPhoto:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (![UIImagePickerController isSourceTypeAvailable:UIImagePickerControllerSourceTypeCamera]) {
      resolve(@{ @"cancelled": @YES, @"error": @"Camera not available on this device" });
      return;
    }
    UIViewController *vc = [IDMediaPickerModule topViewController];
    if (!vc) { resolve(@{ @"cancelled": @YES }); return; }
    self.cameraResolve = resolve;
    UIImagePickerController *cam = [[UIImagePickerController alloc] init];
    cam.sourceType = UIImagePickerControllerSourceTypeCamera;
    cam.delegate = self;
    [vc presentViewController:cam animated:YES completion:nil];
  });
}

- (void)imagePickerControllerDidCancel:(UIImagePickerController *)picker {
  [picker dismissViewControllerAnimated:YES completion:nil];
  RCTPromiseResolveBlock cb = self.cameraResolve;
  self.cameraResolve = nil;
  if (cb) cb(@{ @"cancelled": @YES });
}

- (void)imagePickerController:(UIImagePickerController *)picker didFinishPickingMediaWithInfo:(NSDictionary<UIImagePickerControllerInfoKey,id> *)info {
  [picker dismissViewControllerAnimated:YES completion:nil];
  RCTPromiseResolveBlock cb = self.cameraResolve;
  self.cameraResolve = nil;
  if (!cb) return;
  UIImage *img = info[UIImagePickerControllerEditedImage] ?: info[UIImagePickerControllerOriginalImage];
  if (!img) { cb(@{ @"cancelled": @YES }); return; }
  NSData *jpg = UIImageJPEGRepresentation(img, 0.86);
  NSURL *dest = [[IDMediaPickerModule pickedMediaDir] URLByAppendingPathComponent:[NSString stringWithFormat:@"cam_%@.jpg", [[NSUUID UUID] UUIDString]]];
  if (jpg && [jpg writeToURL:dest atomically:YES]) {
    cb(@{ @"cancelled": @NO, @"path": dest.path, @"uri": dest.absoluteString, @"width": @(img.size.width), @"height": @(img.size.height) });
  } else {
    cb(@{ @"cancelled": @YES, @"error": @"Failed to save camera photo" });
  }
}

// MARK: - 4. Native QR Code Scanner
RCT_EXPORT_METHOD(scanQRCode:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL granted) {
    if (!granted) {
      resolve(@{ @"cancelled": @YES, @"error": @"Camera permission denied" });
      return;
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      if (![AVCaptureDevice defaultDeviceWithMediaType:AVMediaTypeVideo]) {
        resolve(@{ @"cancelled": @YES, @"error": @"Camera hardware unavailable" });
        return;
      }
      UIViewController *vc = [IDMediaPickerModule topViewController];
      if (!vc) { resolve(@{ @"cancelled": @YES }); return; }
      IDQRScannerViewController *scanner = [[IDQRScannerViewController alloc] init];
      scanner.modalPresentationStyle = UIModalPresentationFullScreen;
      scanner.onResult = ^(NSString *code, BOOL cancelled) {
        resolve(@{ @"cancelled": @(cancelled), @"code": code ?: @"" });
      };
      [vc presentViewController:scanner animated:YES completion:nil];
    });
  }];
}

// MARK: - 5. Apple Music Local Library (DRM-Free Songs)
RCT_EXPORT_METHOD(importAppleMusicLibrary:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [MPMediaLibrary requestAuthorization:^(MPMediaLibraryAuthorizationStatus status) {
    if (status != MPMediaLibraryAuthorizationStatusAuthorized) {
      resolve(@{ @"authorized": @NO, @"tracks": @[], @"error": @"Apple Music library access denied" });
      return;
    }
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      MPMediaQuery *query = [MPMediaQuery songsQuery];
      NSMutableArray *tracks = [NSMutableArray array];
      for (MPMediaItem *item in query.items) {
        NSURL *assetURL = item.assetURL;
        if (!assetURL || item.hasProtectedAsset) continue; // Only DRM-free local songs
        [tracks addObject:@{
          @"persistentId": [NSString stringWithFormat:@"%llu", item.persistentID],
          @"title": item.title ?: @"Unknown",
          @"artist": item.artist ?: @"",
          @"album": item.albumTitle ?: @"",
          @"duration": @(item.playbackDuration),
          @"assetURL": assetURL.absoluteString ?: @""
        }];
        if (tracks.count >= 500) break;
      }
      resolve(@{ @"authorized": @YES, @"tracks": tracks, @"count": @(tracks.count) });
    });
  }];
}

RCT_EXPORT_METHOD(importAppleMusicTrack:(NSString *)persistentId
                               resolver:(RCTPromiseResolveBlock)resolve
                               rejecter:(RCTPromiseRejectBlock)reject) {
  unsigned long long pid = strtoull(persistentId.UTF8String ?: "0", NULL, 10);
  if (pid == 0) { reject(@"BAD_ID", @"Invalid persistentId", nil); return; }
  MPMediaPropertyPredicate *pred = [MPMediaPropertyPredicate predicateWithValue:@(pid) forProperty:MPMediaItemPropertyPersistentID];
  MPMediaQuery *q = [[MPMediaQuery alloc] initWithFilterPredicates:[NSSet setWithObject:pred]];
  MPMediaItem *item = q.items.firstObject;
  if (!item || !item.assetURL || item.hasProtectedAsset) {
    reject(@"UNAVAILABLE", @"Track is unavailable or DRM-protected", nil);
    return;
  }
  AVURLAsset *asset = [AVURLAsset URLAssetWithURL:item.assetURL options:nil];
  AVAssetExportSession *exporter = [[AVAssetExportSession alloc] initWithAsset:asset presetName:AVAssetExportPresetAppleM4A];
  if (!exporter) { reject(@"EXPORT_ERR", @"Could not create M4A exporter", nil); return; }

  NSString *safeTitle = [[(item.title ?: @"song") componentsSeparatedByCharactersInSet:[NSCharacterSet characterSetWithCharactersInString:@"/\\?%*|\"<>:"]] componentsJoinedByString:@"_"];
  NSURL *dest = [[IDMediaPickerModule downloadsDir] URLByAppendingPathComponent:[NSString stringWithFormat:@"%@_%llu.m4a", safeTitle, pid]];
  [[NSFileManager defaultManager] removeItemAtURL:dest error:nil];
  exporter.outputURL = dest;
  exporter.outputFileType = AVFileTypeAppleM4A;

  [exporter exportAsynchronouslyWithCompletionHandler:^{
    if (exporter.status == AVAssetExportSessionStatusCompleted) {
      resolve(@{
        @"ok": @YES,
        @"path": dest.path,
        @"uri": dest.absoluteString,
        @"fileName": dest.lastPathComponent,
        @"title": item.title ?: @"",
        @"artist": item.artist ?: @"",
        @"album": item.albumTitle ?: @"",
        @"duration": @(item.playbackDuration)
      });
    } else {
      reject(@"EXPORT_FAILED", exporter.error.localizedDescription ?: @"Export failed", exporter.error);
    }
  }];
}

@end
