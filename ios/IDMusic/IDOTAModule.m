#import "IDOTAModule.h"
#import <React/RCTReloadCommand.h>
#import <CommonCrypto/CommonDigest.h>

#define ID_NATIVE_OTA_EPOCH @"3.0.0-beta.310"

static NSString * const kIDOTAChannel = @"v3";
static NSString * const kIDOTAManifestURL = @"https://raw.githubusercontent.com/daghimen2002-bit/id-music-updates/main/ota/v3/ota-manifest.json";
static NSInteger const kIDEmbeddedOTAVersion = 310;
static NSString * const kIDOTAEpochDefaultsKey = @"IDOTA_NativeEpoch";

@implementation IDOTAModule

RCT_EXPORT_MODULE(IDOTAModule);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

+ (NSInteger)embeddedOTAVersion {
  return kIDEmbeddedOTAVersion;
}

+ (NSString *)otaChannel {
  return kIDOTAChannel;
}

+ (NSURL *)otaDirectory {
  NSURL *docs = [[[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *dir = [docs URLByAppendingPathComponent:@"OTA_v3" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:nil error:nil];
  return dir;
}

+ (NSURL *)otaBundleURL {
  return [[self otaDirectory] URLByAppendingPathComponent:@"main.jsbundle"];
}

+ (NSURL *)otaMetaURL {
  return [[self otaDirectory] URLByAppendingPathComponent:@"ota_meta.json"];
}

+ (NSURL *)lastGoodBundleURL {
  return [[self otaDirectory] URLByAppendingPathComponent:@"last_good.jsbundle"];
}

+ (NSURL *)lastGoodMetaURL {
  return [[self otaDirectory] URLByAppendingPathComponent:@"last_good_meta.json"];
}

+ (NSURL *)rollbackLogURL {
  return [[self otaDirectory] URLByAppendingPathComponent:@"rollback_state.json"];
}

+ (NSDictionary *)readJSONAtURL:(NSURL *)url {
  NSData *data = [NSData dataWithContentsOfURL:url];
  if (!data) return nil;
  id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  return [json isKindOfClass:[NSDictionary class]] ? json : nil;
}

+ (void)writeJSON:(NSDictionary *)dict toURL:(NSURL *)url {
  if (!dict || !url) return;
  NSData *data = [NSJSONSerialization dataWithJSONObject:dict options:0 error:nil];
  if (data) {
    [data writeToURL:url atomically:YES];
  }
}

+ (NSDictionary *)readMeta {
  return [self readJSONAtURL:[self otaMetaURL]];
}

+ (NSString *)currentBinaryVersion {
  NSString *v = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
  return v ?: @"3.0.0";
}

+ (BOOL)isMetaValidForCurrentBinary:(NSDictionary *)meta bundleURL:(NSURL *)bundleURL {
  if (![meta isKindOfClass:[NSDictionary class]]) return NO;
  NSString *bin = [meta[@"binaryVersion"] isKindOfClass:[NSString class]] ? meta[@"binaryVersion"] : nil;
  if (!bin || ![bin isEqualToString:[self currentBinaryVersion]]) return NO;
  NSString *chan = [meta[@"channel"] isKindOfClass:[NSString class]] ? meta[@"channel"] : nil;
  if (!chan || ![chan isEqualToString:kIDOTAChannel]) return NO;
  NSInteger ver = [meta[@"otaVersion"] integerValue];
  if (ver <= kIDEmbeddedOTAVersion) return NO;
  if (!bundleURL || ![[NSFileManager defaultManager] fileExistsAtPath:bundleURL.path]) return NO;
  NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:bundleURL.path error:nil];
  if ([attrs[NSFileSize] unsignedLongLongValue] < 1024) return NO;
  return YES;
}

+ (NSInteger)activeOTAVersion {
  NSDictionary *meta = [self readMeta];
  if ([self isMetaValidForCurrentBinary:meta bundleURL:[self otaBundleURL]]) {
    return [meta[@"otaVersion"] integerValue];
  }
  return kIDEmbeddedOTAVersion;
}

+ (BOOL)isUsingDownloadedOTA {
  NSDictionary *meta = [self readMeta];
  return [self isMetaValidForCurrentBinary:meta bundleURL:[self otaBundleURL]];
}

+ (void)performAutomaticRollbackFromMeta:(NSDictionary *)failedMeta reason:(NSString *)reason {
  NSFileManager *fm = [NSFileManager defaultManager];
  NSURL *activeBundle = [self otaBundleURL];
  NSURL *activeMeta = [self otaMetaURL];
  NSURL *goodBundle = [self lastGoodBundleURL];
  NSURL *goodMetaURL = [self lastGoodMetaURL];

  NSDictionary *goodMeta = [self readJSONAtURL:goodMetaURL];
  NSString *restoredTarget = @"embedded";

  [fm removeItemAtURL:activeBundle error:nil];
  [fm removeItemAtURL:activeMeta error:nil];

  if ([self isMetaValidForCurrentBinary:goodMeta bundleURL:goodBundle]) {
    NSError *cpErr = nil;
    if ([fm copyItemAtURL:goodBundle toURL:activeBundle error:&cpErr]) {
      NSMutableDictionary *restored = [goodMeta mutableCopy];
      restored[@"status"] = @"healthy";
      restored[@"launchAttempts"] = @0;
      [self writeJSON:restored toURL:activeMeta];
      restoredTarget = [NSString stringWithFormat:@"ota_%ld", (long)[goodMeta[@"otaVersion"] integerValue]];
    }
  }

  [self writeJSON:@{
    @"rolledBackVersion": failedMeta[@"otaVersion"] ?: @0,
    @"rolledBackLabel": failedMeta[@"label"] ?: @"",
    @"restoredTarget": restoredTarget,
    @"reason": reason ?: @"crash_before_confirmBundleHealthy",
    @"timestamp": @([[NSDate date] timeIntervalSince1970])
  } toURL:[self rollbackLogURL]];
}

+ (NSURL *)activeBundleURL {
  NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
  NSString *savedEpoch = [ud stringForKey:kIDOTAEpochDefaultsKey];
  if (![savedEpoch isEqualToString:ID_NATIVE_OTA_EPOCH]) {
    // New native IPA installed over an older build: purge ONLY cached OTA files, never user data
    NSFileManager *fm = [NSFileManager defaultManager];
    [fm removeItemAtURL:[self otaBundleURL] error:nil];
    [fm removeItemAtURL:[self otaMetaURL] error:nil];
    [fm removeItemAtURL:[self lastGoodBundleURL] error:nil];
    [fm removeItemAtURL:[self lastGoodMetaURL] error:nil];
    [fm removeItemAtURL:[[self otaDirectory] URLByAppendingPathComponent:@"staging.jsbundle"] error:nil];
    [ud removeObjectForKey:@"IDOTA_WatchVersion"];
    [ud removeObjectForKey:@"IDOTA_WatchStartedAt"];
    [ud setBool:NO forKey:@"IDOTA_WatchConfirmed"];
    [ud setInteger:0 forKey:@"IDOTA_WatchCrashCount"];
    [ud setObject:ID_NATIVE_OTA_EPOCH forKey:kIDOTAEpochDefaultsKey];
    [ud synchronize];
    return [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"jsbundle"];
  }

  NSDictionary *meta = [self readMeta];
  NSURL *otaBundle = [self otaBundleURL];
  if ([self isMetaValidForCurrentBinary:meta bundleURL:otaBundle]) {
    NSInteger otaVer = [meta[@"otaVersion"] integerValue];
    NSInteger watchedVer = [ud integerForKey:@"IDOTA_WatchVersion"];
    BOOL watchedConfirmed = [ud boolForKey:@"IDOTA_WatchConfirmed"];
    NSTimeInterval prevStart = [ud doubleForKey:@"IDOTA_WatchStartedAt"];
    NSTimeInterval now = [[NSDate date] timeIntervalSince1970];
    NSInteger crashCount = [ud integerForKey:@"IDOTA_WatchCrashCount"];

    if (watchedVer == otaVer && !watchedConfirmed && prevStart > 0) {
      crashCount += 1;
      if (crashCount >= 2) {
        [ud removeObjectForKey:@"IDOTA_WatchVersion"];
        [ud removeObjectForKey:@"IDOTA_WatchStartedAt"];
        [ud setBool:NO forKey:@"IDOTA_WatchConfirmed"];
        [ud setInteger:0 forKey:@"IDOTA_WatchCrashCount"];
        [ud synchronize];
        [self performAutomaticRollbackFromMeta:meta reason:@"two_consecutive_crashes_within_5s"];
        NSDictionary *afterMeta = [self readMeta];
        if ([self isMetaValidForCurrentBinary:afterMeta bundleURL:otaBundle]) {
          return otaBundle;
        }
        return [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"jsbundle"];
      }
    } else if (watchedVer != otaVer) {
      crashCount = 0;
    }

    [ud setInteger:otaVer forKey:@"IDOTA_WatchVersion"];
    [ud setDouble:now forKey:@"IDOTA_WatchStartedAt"];
    [ud setBool:NO forKey:@"IDOTA_WatchConfirmed"];
    [ud setInteger:crashCount forKey:@"IDOTA_WatchCrashCount"];
    [ud synchronize];

    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(5.0 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
      NSUserDefaults *d = [NSUserDefaults standardUserDefaults];
      if ([d integerForKey:@"IDOTA_WatchVersion"] == otaVer) {
        [d setBool:YES forKey:@"IDOTA_WatchConfirmed"];
        [d setInteger:0 forKey:@"IDOTA_WatchCrashCount"];
        [d synchronize];
      }
    });

    NSString *status = [meta[@"status"] isKindOfClass:[NSString class]] ? meta[@"status"] : @"healthy";
    if ([status isEqualToString:@"pending"]) {
      NSInteger attempts = [meta[@"launchAttempts"] integerValue];
      if (attempts >= 2) {
        [self performAutomaticRollbackFromMeta:meta reason:@"pending_bundle_did_not_confirm_healthy"];
        NSDictionary *afterMeta = [self readMeta];
        if ([self isMetaValidForCurrentBinary:afterMeta bundleURL:otaBundle]) {
          return otaBundle;
        }
        return [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"jsbundle"];
      }
      NSMutableDictionary *updated = [meta mutableCopy];
      updated[@"launchAttempts"] = @(attempts + 1);
      updated[@"lastLaunchAttemptAt"] = @(now);
      [self writeJSON:updated toURL:[self otaMetaURL]];
    }
    return otaBundle;
  }
  return [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"jsbundle"];
}

+ (NSURLSession *)ephemeralNoCacheSession {
  NSURLSessionConfiguration *cfg = [NSURLSessionConfiguration ephemeralSessionConfiguration];
  cfg.URLCache = nil;
  cfg.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
  cfg.timeoutIntervalForRequest = 15.0;
  cfg.timeoutIntervalForResource = 90.0;
  return [NSURLSession sessionWithConfiguration:cfg];
}

+ (NSURL *)cacheBustedURLFromString:(NSString *)rawStr {
  if (![rawStr isKindOfClass:[NSString class]] || rawStr.length == 0) return nil;
  NSURLComponents *comps = [NSURLComponents componentsWithString:rawStr];
  if (!comps) return [NSURL URLWithString:rawStr];
  NSMutableArray<NSURLQueryItem *> *items = [comps.queryItems mutableCopy] ?: [NSMutableArray array];
  NSString *nonce = [NSString stringWithFormat:@"%lld-%u",
                     (long long)([[NSDate date] timeIntervalSince1970] * 1000.0),
                     arc4random_uniform(100000)];
  [items addObject:[NSURLQueryItem queryItemWithName:@"_ota_cb" value:nonce]];
  comps.queryItems = items;
  return comps.URL ?: [NSURL URLWithString:rawStr];
}

+ (NSString *)sha256ForFileAtURL:(NSURL *)url {
  NSInputStream *stream = [NSInputStream inputStreamWithURL:url];
  if (!stream) return nil;
  [stream open];
  CC_SHA256_CTX ctx;
  CC_SHA256_Init(&ctx);
  uint8_t buffer[32768];
  while (stream.hasBytesAvailable) {
    NSInteger readBytes = [stream read:buffer maxLength:sizeof(buffer)];
    if (readBytes < 0) {
      [stream close];
      return nil;
    }
    if (readBytes == 0) break;
    CC_SHA256_Update(&ctx, buffer, (CC_LONG)readBytes);
  }
  [stream close];
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256_Final(digest, &ctx);
  NSMutableString *hex = [NSMutableString stringWithCapacity:CC_SHA256_DIGEST_LENGTH * 2];
  for (int i = 0; i < CC_SHA256_DIGEST_LENGTH; i++) {
    [hex appendFormat:@"%02x", digest[i]];
  }
  return hex;
}

+ (NSString *)extractBundleURLFromManifest:(NSDictionary *)manifest {
  if (![manifest isKindOfClass:[NSDictionary class]]) return nil;
  // Honor commit-pinned bundleUrl / bundleURL from manifest
  id u1 = manifest[@"bundleUrl"];
  if ([u1 isKindOfClass:[NSString class]] && ((NSString *)u1).length > 0) return u1;
  id u2 = manifest[@"bundleURL"];
  if ([u2 isKindOfClass:[NSString class]] && ((NSString *)u2).length > 0) return u2;
  return nil;
}

+ (BOOL)isManifestAllowedForV3Channel:(NSDictionary *)manifest reasonOut:(NSString **)reasonOut {
  if (![manifest isKindOfClass:[NSDictionary class]]) {
    if (reasonOut) *reasonOut = @"Invalid manifest object";
    return NO;
  }
  NSString *chan = [manifest[@"channel"] isKindOfClass:[NSString class]] ? manifest[@"channel"] : nil;
  if (![chan isEqualToString:kIDOTAChannel]) {
    if (reasonOut) *reasonOut = [NSString stringWithFormat:@"Channel guard blocked manifest (expected '%@', got '%@')", kIDOTAChannel, chan ?: @"v2/none"];
    return NO;
  }
  NSString *minBinary = [manifest[@"minBinaryVersion"] isKindOfClass:[NSString class]] ? manifest[@"minBinaryVersion"] : nil;
  if (minBinary.length > 0) {
    if ([minBinary compare:@"3.0.0" options:NSNumericSearch] == NSOrderedAscending) {
      if (reasonOut) *reasonOut = [NSString stringWithFormat:@"Channel guard blocked pre-v3 minBinaryVersion (%@)", minBinary];
      return NO;
    }
    if ([[self currentBinaryVersion] compare:minBinary options:NSNumericSearch] == NSOrderedAscending) {
      if (reasonOut) *reasonOut = [NSString stringWithFormat:@"Requires newer binary (%@)", minBinary];
      return NO;
    }
  }
  return YES;
}

RCT_EXPORT_METHOD(getInfo:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSDictionary *meta = [IDOTAModule readMeta];
  BOOL usingOTA = [IDOTAModule isUsingDownloadedOTA];
  NSDictionary *rollbackLog = [IDOTAModule readJSONAtURL:[IDOTAModule rollbackLogURL]];
  NSString *status = usingOTA ? (meta[@"status"] ?: @"healthy") : @"embedded";
  NSMutableDictionary *res = [@{
    @"binaryVersion": [IDOTAModule currentBinaryVersion],
    @"embeddedVersion": @(kIDEmbeddedOTAVersion),
    @"otaVersion": @([IDOTAModule activeOTAVersion]),
    @"isUsingOTA": @(usingOTA),
    @"channel": kIDOTAChannel,
    @"bundleStatus": status,
    @"otaLabel": (usingOTA && meta[@"label"]) ? meta[@"label"] : [NSString stringWithFormat:@"v%@-beta", [IDOTAModule currentBinaryVersion]],
    @"manifestURL": kIDOTAManifestURL
  } mutableCopy];
  if (rollbackLog) {
    res[@"lastRollback"] = rollbackLog;
  }
  resolve(res);
}

RCT_EXPORT_METHOD(confirmBundleHealthy:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSDictionary *meta = [IDOTAModule readMeta];
  NSURL *activeBundle = [IDOTAModule otaBundleURL];
  if (![IDOTAModule isMetaValidForCurrentBinary:meta bundleURL:activeBundle]) {
    resolve(@{ @"ok": @YES, @"status": @"embedded", @"otaVersion": @(kIDEmbeddedOTAVersion) });
    return;
  }

  NSMutableDictionary *healthyMeta = [meta mutableCopy];
  healthyMeta[@"status"] = @"healthy";
  healthyMeta[@"launchAttempts"] = @0;
  healthyMeta[@"confirmedHealthyAt"] = @([[NSDate date] timeIntervalSince1970]);
  [IDOTAModule writeJSON:healthyMeta toURL:[IDOTAModule otaMetaURL]];

  NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
  [ud setInteger:[healthyMeta[@"otaVersion"] integerValue] forKey:@"IDOTA_WatchVersion"];
  [ud setBool:YES forKey:@"IDOTA_WatchConfirmed"];
  [ud setInteger:0 forKey:@"IDOTA_WatchCrashCount"];
  [ud synchronize];

  // Promote to last_good backup so future bad OTAs roll back here instead of embedded
  NSFileManager *fm = [NSFileManager defaultManager];
  NSURL *goodBundle = [IDOTAModule lastGoodBundleURL];
  [fm removeItemAtURL:goodBundle error:nil];
  [fm copyItemAtURL:activeBundle toURL:goodBundle error:nil];
  [IDOTAModule writeJSON:healthyMeta toURL:[IDOTAModule lastGoodMetaURL]];

  resolve(@{
    @"ok": @YES,
    @"status": @"healthy",
    @"otaVersion": @([healthyMeta[@"otaVersion"] integerValue])
  });
}

RCT_EXPORT_METHOD(checkForUpdate:(NSString *)customURL
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  // Always scope to v3 manifest unless a v3 customURL is explicitly passed
  NSString *rawURL = kIDOTAManifestURL;
  if ([customURL isKindOfClass:[NSString class]] && customURL.length > 0 && [customURL containsString:@"/v3/"]) {
    rawURL = customURL;
  }
  NSURL *url = [IDOTAModule cacheBustedURLFromString:rawURL];
  if (!url) {
    resolve(@{ @"available": @NO, @"channel": kIDOTAChannel, @"error": @"Invalid manifest URL" });
    return;
  }

  NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url
                                                     cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                 timeoutInterval:12];
  [req setValue:@"iDMusic-OTA/3.0" forHTTPHeaderField:@"User-Agent"];
  [req setValue:@"no-cache, no-store, max-age=0" forHTTPHeaderField:@"Cache-Control"];
  [req setValue:@"no-cache" forHTTPHeaderField:@"Pragma"];

  NSURLSession *session = [IDOTAModule ephemeralNoCacheSession];
  [[session dataTaskWithRequest:req completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
    [session finishTasksAndInvalidate];
    if (error || !data) {
      resolve(@{ @"available": @NO, @"channel": kIDOTAChannel, @"error": error.localizedDescription ?: @"No data" });
      return;
    }
    NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
    if (http.statusCode == 404) {
      // No v3 OTA published yet -> cleanly report up-to-date
      resolve(@{ @"available": @NO, @"channel": kIDOTAChannel, @"otaVersion": @([IDOTAModule activeOTAVersion]) });
      return;
    }
    if (http.statusCode != 200) {
      resolve(@{ @"available": @NO, @"channel": kIDOTAChannel, @"error": [NSString stringWithFormat:@"HTTP %ld", (long)http.statusCode] });
      return;
    }
    NSDictionary *manifest = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if (![manifest isKindOfClass:[NSDictionary class]]) {
      resolve(@{ @"available": @NO, @"channel": kIDOTAChannel, @"error": @"Invalid JSON" });
      return;
    }

    NSString *blockReason = nil;
    if (![IDOTAModule isManifestAllowedForV3Channel:manifest reasonOut:&blockReason]) {
      resolve(@{
        @"available": @NO,
        @"channel": kIDOTAChannel,
        @"otaVersion": @([IDOTAModule activeOTAVersion]),
        @"blockedReason": blockReason ?: @"Channel mismatch"
      });
      return;
    }

    NSInteger remoteVer = [manifest[@"otaVersion"] integerValue];
    NSInteger currentVer = [IDOTAModule activeOTAVersion];
    NSString *bundleURLStr = [IDOTAModule extractBundleURLFromManifest:manifest];

    if (remoteVer > currentVer && bundleURLStr.length > 0) {
      resolve(@{
        @"available": @YES,
        @"channel": kIDOTAChannel,
        @"otaVersion": @(remoteVer),
        @"label": manifest[@"label"] ?: [NSString stringWithFormat:@"OTA v3 #%ld", (long)remoteVer],
        @"notesAr": manifest[@"notesAr"] ?: @"",
        @"notesEn": manifest[@"notesEn"] ?: @"",
        @"bundleURL": bundleURLStr,
        @"bundleUrl": bundleURLStr,
        @"sha256": manifest[@"sha256"] ?: @"",
        @"mandatory": manifest[@"mandatory"] ?: @NO
      });
    } else {
      resolve(@{
        @"available": @NO,
        @"channel": kIDOTAChannel,
        @"otaVersion": @(currentVer)
      });
    }
  }] resume];
}

RCT_EXPORT_METHOD(downloadAndInstall:(NSDictionary *)manifest
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *blockReason = nil;
  if (![IDOTAModule isManifestAllowedForV3Channel:manifest reasonOut:&blockReason]) {
    reject(@"CHANNEL_MISMATCH", blockReason ?: @"Blocked non-v3 OTA manifest", nil);
    return;
  }

  NSString *bundleURLStr = [IDOTAModule extractBundleURLFromManifest:manifest];
  NSString *rawHash = [manifest[@"sha256"] isKindOfClass:[NSString class]] ? manifest[@"sha256"] : @"";
  NSString *expectedHash = [rawHash lowercaseString];
  NSInteger remoteVer = [manifest[@"otaVersion"] integerValue];
  NSURL *url = [IDOTAModule cacheBustedURLFromString:bundleURLStr];
  if (!url) {
    reject(@"BAD_URL", @"Invalid bundle URL", nil);
    return;
  }

  NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url
                                                     cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                 timeoutInterval:60];
  [req setValue:@"iDMusic-OTA/3.0" forHTTPHeaderField:@"User-Agent"];
  [req setValue:@"no-cache, no-store, max-age=0" forHTTPHeaderField:@"Cache-Control"];

  NSURLSession *session = [IDOTAModule ephemeralNoCacheSession];
  [[session downloadTaskWithRequest:req completionHandler:^(NSURL *location, NSURLResponse *response, NSError *error) {
    [session finishTasksAndInvalidate];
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
    if (expectedHash.length == 64 && ![expectedHash isEqualToString:actualHash]) {
      reject(@"HASH_MISMATCH", [NSString stringWithFormat:@"Bundle SHA-256 checksum mismatch (expected %@, got %@)", expectedHash, actualHash ?: @"nil"], nil);
      return;
    }

    NSFileManager *fm = [NSFileManager defaultManager];
    NSURL *dest = [IDOTAModule otaBundleURL];

    // Snapshot currently healthy bundle to last_good before overwriting
    NSDictionary *curMeta = [IDOTAModule readMeta];
    NSString *curStatus = [curMeta[@"status"] isKindOfClass:[NSString class]] ? curMeta[@"status"] : @"healthy";
    if ([IDOTAModule isMetaValidForCurrentBinary:curMeta bundleURL:dest] &&
        [curStatus isEqualToString:@"healthy"]) {
      NSURL *goodBundle = [IDOTAModule lastGoodBundleURL];
      [fm removeItemAtURL:goodBundle error:nil];
      [fm copyItemAtURL:dest toURL:goodBundle error:nil];
      [IDOTAModule writeJSON:curMeta toURL:[IDOTAModule lastGoodMetaURL]];
    }

    NSURL *staging = [[IDOTAModule otaDirectory] URLByAppendingPathComponent:@"staging.jsbundle"];
    [fm removeItemAtURL:staging error:nil];
    NSError *moveErr = nil;
    if (![fm moveItemAtURL:location toURL:staging error:&moveErr]) {
      reject(@"SAVE_FAILED", moveErr.localizedDescription ?: @"Could not stage bundle", moveErr);
      return;
    }
    [fm removeItemAtURL:dest error:nil];
    if (![fm moveItemAtURL:staging toURL:dest error:&moveErr]) {
      reject(@"SAVE_FAILED", moveErr.localizedDescription ?: @"Could not install bundle", moveErr);
      return;
    }

    NSDictionary *meta = @{
      @"otaVersion": @(remoteVer),
      @"channel": kIDOTAChannel,
      @"status": @"pending",
      @"launchAttempts": @0,
      @"label": manifest[@"label"] ?: [NSString stringWithFormat:@"OTA v3 #%ld", (long)remoteVer],
      @"binaryVersion": [IDOTAModule currentBinaryVersion],
      @"bundleURL": bundleURLStr ?: @"",
      @"sha256": actualHash ?: @"",
      @"installedAt": @([[NSDate date] timeIntervalSince1970])
    };
    [IDOTAModule writeJSON:meta toURL:[IDOTAModule otaMetaURL]];

    resolve(@{
      @"ok": @YES,
      @"channel": kIDOTAChannel,
      @"status": @"pending",
      @"otaVersion": @(remoteVer),
      @"sha256": actualHash ?: @""
    });
  }] resume];
}

RCT_EXPORT_METHOD(reloadApp) {
  dispatch_async(dispatch_get_main_queue(), ^{
    RCTTriggerReloadCommandListeners(@"iD Music v3 OTA Update");
  });
}

RCT_EXPORT_METHOD(rollback:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSFileManager *fm = [NSFileManager defaultManager];
  [fm removeItemAtURL:[IDOTAModule otaBundleURL] error:nil];
  [fm removeItemAtURL:[IDOTAModule otaMetaURL] error:nil];
  [fm removeItemAtURL:[IDOTAModule lastGoodBundleURL] error:nil];
  [fm removeItemAtURL:[IDOTAModule lastGoodMetaURL] error:nil];
  dispatch_async(dispatch_get_main_queue(), ^{
    RCTTriggerReloadCommandListeners(@"iD Music v3 OTA Rollback");
  });
  resolve(@{ @"ok": @YES });
}

#pragma mark - Gemini Native Audio File Upload (Zero-RAM disk streaming)

+ (NSURLSession *)geminiUploadSession {
  static NSURLSession *session = nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    NSURLSessionConfiguration *cfg = [NSURLSessionConfiguration defaultSessionConfiguration];
    cfg.timeoutIntervalForRequest = 300.0;
    cfg.timeoutIntervalForResource = 600.0;
    cfg.URLCache = nil;
    cfg.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
    session = [NSURLSession sessionWithConfiguration:cfg];
  });
  return session;
}

+ (NSString *)normalizedAudioMimeTypeForPath:(NSString *)path requested:(NSString *)requested {
  NSString *ext = [[path pathExtension] lowercaseString];
  if ([ext isEqualToString:@"m4a"] || [ext isEqualToString:@"mp4"] || [ext isEqualToString:@"aac"]) {
    return @"audio/mp4";
  }
  if ([ext isEqualToString:@"mp3"]) {
    return @"audio/mpeg";
  }
  if ([ext isEqualToString:@"webm"]) {
    return @"audio/webm";
  }
  if ([ext isEqualToString:@"ogg"] || [ext isEqualToString:@"opus"]) {
    return @"audio/ogg";
  }
  if ([ext isEqualToString:@"wav"]) {
    return @"audio/wav";
  }
  if ([ext isEqualToString:@"flac"]) {
    return @"audio/flac";
  }
  if ([requested isKindOfClass:[NSString class]] && requested.length > 0 &&
      ![requested isEqualToString:@"application/octet-stream"]) {
    return requested;
  }
  return @"audio/mp4";
}

RCT_EXPORT_METHOD(uploadFileToGemini:(NSString *)filePath
                  apiKey:(NSString *)apiKey
                  mimeType:(NSString *)mimeType
                  displayName:(NSString *)displayName
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  if (![filePath isKindOfClass:[NSString class]] || filePath.length == 0) {
    reject(@"FILE_NOT_FOUND", @"Empty audio file path", nil);
    return;
  }
  if (![apiKey isKindOfClass:[NSString class]] || [apiKey stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]].length == 0) {
    reject(@"MISSING_API_KEY", @"Gemini API key is missing", nil);
    return;
  }

  NSString *rawPath = [filePath copy];
  if ([rawPath hasPrefix:@"file://"]) {
    rawPath = [rawPath substringFromIndex:7];
  }

  NSFileManager *fm = [NSFileManager defaultManager];
  NSString *resolvedPath = rawPath;
  if (![fm fileExistsAtPath:resolvedPath]) {
    NSString *decoded = [rawPath stringByRemovingPercentEncoding];
    if (decoded != nil && decoded.length > 0 && [fm fileExistsAtPath:decoded]) {
      resolvedPath = decoded;
    }
  }

  if (![fm fileExistsAtPath:resolvedPath]) {
    reject(@"FILE_NOT_FOUND", [NSString stringWithFormat:@"Audio file not found: %@", resolvedPath.lastPathComponent ?: rawPath], nil);
    return;
  }

  NSError *attrErr = nil;
  NSDictionary *attrs = [fm attributesOfItemAtPath:resolvedPath error:&attrErr];
  unsigned long long fileSize = [attrs[NSFileSize] unsignedLongLongValue];
  if (attrErr || fileSize == 0) {
    reject(@"FILE_NOT_FOUND", @"Audio file is empty or unreadable", attrErr);
    return;
  }

  NSString *contentType = [IDOTAModule normalizedAudioMimeTypeForPath:resolvedPath requested:mimeType];
  NSURL *uploadURL = [NSURL URLWithString:@"https://generativelanguage.googleapis.com/upload/v1beta/files?uploadType=media"];
  if (!uploadURL) {
    reject(@"BAD_URL", @"Invalid Gemini upload URL", nil);
    return;
  }

  NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:uploadURL
                                                     cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                 timeoutInterval:300.0];
  req.HTTPMethod = @"POST";
  [req setValue:[apiKey stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] forHTTPHeaderField:@"x-goog-api-key"];
  [req setValue:contentType forHTTPHeaderField:@"Content-Type"];
  [req setValue:[NSString stringWithFormat:@"%llu", fileSize] forHTTPHeaderField:@"Content-Length"];
  if ([displayName isKindOfClass:[NSString class]] && displayName.length > 0) {
    [req setValue:displayName forHTTPHeaderField:@"X-Goog-Upload-Header-File-Name"];
  }

  NSURL *fileURL = [NSURL fileURLWithPath:resolvedPath];
  NSURLSession *session = [IDOTAModule geminiUploadSession];
  NSURLSessionUploadTask *task = [session uploadTaskWithRequest:req
                                                       fromFile:fileURL
                                              completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
    if (error) {
      reject(@"UPLOAD_FAILED", error.localizedDescription ?: @"Network upload error", error);
      return;
    }
    NSHTTPURLResponse *http = [response isKindOfClass:[NSHTTPURLResponse class]] ? (NSHTTPURLResponse *)response : nil;
    NSInteger statusCode = http ? http.statusCode : 0;
    NSString *bodyStr = (data && data.length > 0) ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : @"";

    if (statusCode < 200 || statusCode >= 300) {
      NSString *msg = [NSString stringWithFormat:@"Gemini upload HTTP %ld: %@", (long)statusCode, bodyStr.length > 300 ? [bodyStr substringToIndex:300] : (bodyStr ?: @"")];
      reject([NSString stringWithFormat:@"HTTP_%ld", (long)statusCode], msg, nil);
      return;
    }

    if (!data || data.length == 0) {
      reject(@"EMPTY_RESPONSE", @"Gemini upload returned empty body", nil);
      return;
    }

    NSError *jsonErr = nil;
    id parsed = [NSJSONSerialization JSONObjectWithData:data options:0 error:&jsonErr];
    if (jsonErr || ![parsed isKindOfClass:[NSDictionary class]]) {
      reject(@"INVALID_JSON", jsonErr.localizedDescription ?: @"Invalid Gemini upload response JSON", jsonErr);
      return;
    }

    NSDictionary *dict = (NSDictionary *)parsed;
    NSDictionary *fileObj = [dict[@"file"] isKindOfClass:[NSDictionary class]] ? dict[@"file"] : dict;
    NSString *fileUri = [fileObj[@"uri"] isKindOfClass:[NSString class]] ? fileObj[@"uri"] : @"";
    NSString *fileName = [fileObj[@"name"] isKindOfClass:[NSString class]] ? fileObj[@"name"] : @"";
    NSString *state = [fileObj[@"state"] isKindOfClass:[NSString class]] ? fileObj[@"state"] : @"ACTIVE";
    NSString *respMime = [fileObj[@"mimeType"] isKindOfClass:[NSString class]] ? fileObj[@"mimeType"] : contentType;

    if (fileUri.length == 0) {
      reject(@"MISSING_FILE_URI", @"Gemini upload response missing file.uri", nil);
      return;
    }

    resolve(@{
      @"fileUri": fileUri,
      @"fileName": fileName ?: @"",
      @"mimeType": respMime ?: contentType,
      @"state": state ?: @"ACTIVE",
      @"sizeBytes": @(fileSize)
    });
  }];
  [task resume];
}

@end
