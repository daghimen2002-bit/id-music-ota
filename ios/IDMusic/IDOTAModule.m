#import "IDOTAModule.h"
#import <React/RCTReloadCommand.h>
#import <CommonCrypto/CommonDigest.h>

static NSString * const kIDOTAManifestURL = @"https://raw.githubusercontent.com/daghimen2002-bit/id-music-updates/main/ota/ota-manifest.json";
static NSInteger const kIDEmbeddedOTAVersion = 1;

@implementation IDOTAModule

RCT_EXPORT_MODULE(IDOTAModule);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

+ (NSInteger)embeddedOTAVersion {
  return kIDEmbeddedOTAVersion;
}

+ (NSURL *)otaDirectory {
  NSURL *docs = [[[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *dir = [docs URLByAppendingPathComponent:@"OTA" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:nil error:nil];
  return dir;
}

+ (NSURL *)otaBundleURL {
  return [[self otaDirectory] URLByAppendingPathComponent:@"main.jsbundle"];
}

+ (NSURL *)otaMetaURL {
  return [[self otaDirectory] URLByAppendingPathComponent:@"ota_meta.json"];
}

+ (NSDictionary *)readMeta {
  NSData *data = [NSData dataWithContentsOfURL:[self otaMetaURL]];
  if (!data) return nil;
  id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  return [json isKindOfClass:[NSDictionary class]] ? json : nil;
}

+ (NSString *)currentBinaryVersion {
  NSString *v = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
  return v ?: @"2.0.0";
}

+ (NSInteger)activeOTAVersion {
  NSDictionary *meta = [self readMeta];
  if (meta) {
    NSString *bin = meta[@"binaryVersion"];
    if (!bin || [bin isEqualToString:[self currentBinaryVersion]]) {
      NSInteger ver = [meta[@"otaVersion"] integerValue];
      if (ver >= kIDEmbeddedOTAVersion && [[NSFileManager defaultManager] fileExistsAtPath:[self otaBundleURL].path]) {
        return ver;
      }
    }
  }
  return kIDEmbeddedOTAVersion;
}

+ (BOOL)isUsingDownloadedOTA {
  NSDictionary *meta = [self readMeta];
  if (!meta) return NO;
  NSString *bin = meta[@"binaryVersion"];
  if (bin && ![bin isEqualToString:[self currentBinaryVersion]]) return NO;
  NSInteger ver = [meta[@"otaVersion"] integerValue];
  return ver > kIDEmbeddedOTAVersion && [[NSFileManager defaultManager] fileExistsAtPath:[self otaBundleURL].path];
}

+ (NSURL *)activeBundleURL {
  if ([self isUsingDownloadedOTA]) {
    return [self otaBundleURL];
  }
  return [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"jsbundle"];
}

+ (NSString *)sha256ForFileAtURL:(NSURL *)url {
  NSData *data = [NSData dataWithContentsOfURL:url];
  if (!data) return nil;
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
  NSMutableString *hex = [NSMutableString stringWithCapacity:CC_SHA256_DIGEST_LENGTH * 2];
  for (int i = 0; i < CC_SHA256_DIGEST_LENGTH; i++) {
    [hex appendFormat:@"%02x", digest[i]];
  }
  return hex;
}

RCT_EXPORT_METHOD(getInfo:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSDictionary *meta = [IDOTAModule readMeta];
  resolve(@{
    @"binaryVersion": [IDOTAModule currentBinaryVersion],
    @"embeddedVersion": @(kIDEmbeddedOTAVersion),
    @"otaVersion": @([IDOTAModule activeOTAVersion]),
    @"isUsingOTA": @([IDOTAModule isUsingDownloadedOTA]),
    @"otaLabel": meta[@"label"] ?: [NSString stringWithFormat:@"v2.0.%ld", (long)[IDOTAModule activeOTAVersion]],
    @"manifestURL": kIDOTAManifestURL
  });
}

RCT_EXPORT_METHOD(checkForUpdate:(NSString *)customURL
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *urlStr = (customURL && customURL.length > 0) ? customURL : kIDOTAManifestURL;
  NSURL *url = [NSURL URLWithString:urlStr];
  if (!url) {
    resolve(@{ @"available": @NO, @"error": @"Invalid manifest URL" });
    return;
  }

  NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url
                                                     cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                 timeoutInterval:10];
  [req setValue:@"iDMusic-OTA/2.0" forHTTPHeaderField:@"User-Agent"];

  [[[NSURLSession sharedSession] dataTaskWithRequest:req completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
    if (error || !data) {
      resolve(@{ @"available": @NO, @"error": error.localizedDescription ?: @"No data" });
      return;
    }
    NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
    if (http.statusCode != 200) {
      resolve(@{ @"available": @NO, @"error": [NSString stringWithFormat:@"HTTP %ld", (long)http.statusCode] });
      return;
    }
    NSDictionary *manifest = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if (![manifest isKindOfClass:[NSDictionary class]]) {
      resolve(@{ @"available": @NO, @"error": @"Invalid JSON" });
      return;
    }
    NSInteger remoteVer = [manifest[@"otaVersion"] integerValue];
    NSInteger currentVer = [IDOTAModule activeOTAVersion];
    NSString *minBinary = manifest[@"minBinaryVersion"];
    BOOL binaryOK = YES;
    if (minBinary && minBinary.length > 0) {
      binaryOK = ([[IDOTAModule currentBinaryVersion] compare:minBinary options:NSNumericSearch] != NSOrderedAscending);
    }
    if (remoteVer > currentVer && binaryOK && [manifest[@"bundleURL"] isKindOfClass:[NSString class]]) {
      resolve(@{
        @"available": @YES,
        @"otaVersion": @(remoteVer),
        @"label": manifest[@"label"] ?: [NSString stringWithFormat:@"OTA #%ld", (long)remoteVer],
        @"notesAr": manifest[@"notesAr"] ?: @"",
        @"notesEn": manifest[@"notesEn"] ?: @"",
        @"bundleURL": manifest[@"bundleURL"],
        @"sha256": manifest[@"sha256"] ?: @"",
        @"mandatory": manifest[@"mandatory"] ?: @NO
      });
    } else {
      resolve(@{
        @"available": @NO,
        @"otaVersion": @(currentVer)
      });
    }
  }] resume];
}

RCT_EXPORT_METHOD(downloadAndInstall:(NSDictionary *)manifest
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *bundleURLStr = manifest[@"bundleURL"];
  NSString *expectedHash = [manifest[@"sha256"] lowercaseString];
  NSInteger remoteVer = [manifest[@"otaVersion"] integerValue];
  NSURL *url = [NSURL URLWithString:bundleURLStr ?: @""];
  if (!url) {
    reject(@"BAD_URL", @"Invalid bundle URL", nil);
    return;
  }

  NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url
                                                     cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                 timeoutInterval:60];
  [[[NSURLSession sharedSession] downloadTaskWithRequest:req completionHandler:^(NSURL *location, NSURLResponse *response, NSError *error) {
    if (error || !location) {
      reject(@"DOWNLOAD_FAILED", error.localizedDescription ?: @"Download failed", error);
      return;
    }
    NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
    if (http.statusCode != 200) {
      reject(@"HTTP_ERROR", [NSString stringWithFormat:@"HTTP %ld", (long)http.statusCode], nil);
      return;
    }
    NSString *actualHash = [[IDOTAModule sha256ForFileAtURL:location] lowercaseString];
    if (expectedHash && expectedHash.length == 64 && ![expectedHash isEqualToString:actualHash]) {
      reject(@"HASH_MISMATCH", @"Bundle SHA-256 checksum mismatch", nil);
      return;
    }

    NSFileManager *fm = [NSFileManager defaultManager];
    NSURL *dest = [IDOTAModule otaBundleURL];
    NSError *moveErr = nil;
    [fm removeItemAtURL:dest error:nil];
    if (![fm moveItemAtURL:location toURL:dest error:&moveErr]) {
      reject(@"SAVE_FAILED", moveErr.localizedDescription ?: @"Could not save bundle", moveErr);
      return;
    }

    NSDictionary *meta = @{
      @"otaVersion": @(remoteVer),
      @"label": manifest[@"label"] ?: [NSString stringWithFormat:@"OTA #%ld", (long)remoteVer],
      @"binaryVersion": [IDOTAModule currentBinaryVersion],
      @"sha256": actualHash ?: @"",
      @"installedAt": @([[NSDate date] timeIntervalSince1970])
    };
    NSData *metaData = [NSJSONSerialization dataWithJSONObject:meta options:0 error:nil];
    [metaData writeToURL:[IDOTAModule otaMetaURL] atomically:YES];

    resolve(@{ @"ok": @YES, @"otaVersion": @(remoteVer), @"sha256": actualHash ?: @"" });
  }] resume];
}

RCT_EXPORT_METHOD(reloadApp) {
  dispatch_async(dispatch_get_main_queue(), ^{
    RCTTriggerReloadCommandListeners(@"iD Music OTA Update");
  });
}

RCT_EXPORT_METHOD(rollback:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSFileManager *fm = [NSFileManager defaultManager];
  [fm removeItemAtURL:[IDOTAModule otaBundleURL] error:nil];
  [fm removeItemAtURL:[IDOTAModule otaMetaURL] error:nil];
  dispatch_async(dispatch_get_main_queue(), ^{
    RCTTriggerReloadCommandListeners(@"iD Music OTA Rollback");
  });
  resolve(@{ @"ok": @YES });
}

@end
