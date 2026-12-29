#import "IDFileSystemModule.h"
#import <CommonCrypto/CommonDigest.h>
#import <zlib.h>

@implementation IDFileSystemModule

RCT_EXPORT_MODULE(IDFileSystemModule);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

+ (NSString *)normalizePath:(NSString *)raw {
  if (![raw isKindOfClass:[NSString class]] || raw.length == 0) return nil;
  if ([raw hasPrefix:@"file://"]) {
    NSURL *u = [NSURL URLWithString:raw];
    return u.path;
  }
  return raw;
}

+ (NSURL *)docsDir {
  return [[[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
}

+ (NSURL *)cachesDir {
  return [[[NSFileManager defaultManager] URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask] firstObject];
}

+ (unsigned long long)directorySizeAtPath:(NSString *)path {
  NSFileManager *fm = [NSFileManager defaultManager];
  unsigned long long total = 0;
  NSDirectoryEnumerator *en = [fm enumeratorAtPath:path];
  NSString *rel = nil;
  while ((rel = [en nextObject])) {
    NSDictionary *attrs = [fm attributesOfItemAtPath:[path stringByAppendingPathComponent:rel] error:nil];
    if ([attrs[NSFileType] isEqualToString:NSFileTypeRegular]) {
      total += [attrs[NSFileSize] unsignedLongLongValue];
    }
  }
  return total;
}

RCT_EXPORT_METHOD(getDirectories:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *docs = [IDFileSystemModule docsDir].path ?: @"";
  NSString *dl = [docs stringByAppendingPathComponent:@"Downloads"];
  [[NSFileManager defaultManager] createDirectoryAtPath:dl withIntermediateDirectories:YES attributes:nil error:nil];
  resolve(@{
    @"documents": docs,
    @"downloads": dl,
    @"caches": [IDFileSystemModule cachesDir].path ?: @"",
    @"temp": NSTemporaryDirectory() ?: @""
  });
}

RCT_EXPORT_METHOD(exists:(NSString *)rawPath resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDFileSystemModule normalizePath:rawPath];
  if (!path) { resolve(@NO); return; }
  resolve(@([[NSFileManager defaultManager] fileExistsAtPath:path]));
}

RCT_EXPORT_METHOD(statFile:(NSString *)rawPath resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDFileSystemModule normalizePath:rawPath];
  if (!path) { resolve(@{ @"exists": @NO }); return; }
  BOOL isDir = NO;
  NSFileManager *fm = [NSFileManager defaultManager];
  if (![fm fileExistsAtPath:path isDirectory:&isDir]) {
    resolve(@{ @"exists": @NO });
    return;
  }
  NSDictionary *attrs = [fm attributesOfItemAtPath:path error:nil];
  NSDate *mtime = attrs[NSFileModificationDate];
  NSDate *ctime = attrs[NSFileCreationDate];
  resolve(@{
    @"exists": @YES,
    @"path": path,
    @"isDir": @(isDir),
    @"size": attrs[NSFileSize] ?: @0,
    @"mtime": @(mtime ? [mtime timeIntervalSince1970] * 1000.0 : 0),
    @"ctime": @(ctime ? [ctime timeIntervalSince1970] * 1000.0 : 0),
    @"ext": path.pathExtension.lowercaseString ?: @""
  });
}

RCT_EXPORT_METHOD(listDir:(NSString *)rawPath resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDFileSystemModule normalizePath:rawPath];
  if (!path) { reject(@"INVALID_PATH", @"Path is empty", nil); return; }
  NSFileManager *fm = [NSFileManager defaultManager];
  NSError *err = nil;
  NSArray<NSString *> *items = [fm contentsOfDirectoryAtPath:path error:&err];
  if (err) { reject(@"LIST_FAILED", err.localizedDescription, err); return; }
  NSMutableArray *out = [NSMutableArray arrayWithCapacity:items.count];
  for (NSString *name in items) {
    NSString *full = [path stringByAppendingPathComponent:name];
    BOOL isDir = NO;
    [fm fileExistsAtPath:full isDirectory:&isDir];
    NSDictionary *attrs = [fm attributesOfItemAtPath:full error:nil];
    NSDate *mtime = attrs[NSFileModificationDate];
    [out addObject:@{
      @"name": name,
      @"path": full,
      @"isDir": @(isDir),
      @"size": attrs[NSFileSize] ?: @0,
      @"mtime": @(mtime ? [mtime timeIntervalSince1970] * 1000.0 : 0)
    }];
  }
  resolve(out);
}

RCT_EXPORT_METHOD(readFileBase64:(NSString *)rawPath resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDFileSystemModule normalizePath:rawPath];
  if (!path) { reject(@"INVALID_PATH", @"Path is empty", nil); return; }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSError *err = nil;
    NSData *data = [NSData dataWithContentsOfFile:path options:NSDataReadingMappedIfSafe error:&err];
    if (!data) { reject(@"READ_FAILED", err.localizedDescription ?: @"Could not read file", err); return; }
    resolve([data base64EncodedStringWithOptions:0]);
  });
}

RCT_EXPORT_METHOD(readFileChunk:(NSString *)rawPath
                         offset:(double)offset
                         length:(double)length
                       resolver:(RCTPromiseResolveBlock)resolve
                       rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDFileSystemModule normalizePath:rawPath];
  if (!path) { reject(@"INVALID_PATH", @"Path is empty", nil); return; }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSFileManager *fm = [NSFileManager defaultManager];
    NSDictionary *attrs = [fm attributesOfItemAtPath:path error:nil];
    if (!attrs) { reject(@"NOT_FOUND", @"File does not exist", nil); return; }
    unsigned long long fileSize = [attrs[NSFileSize] unsignedLongLongValue];
    unsigned long long off = (offset > 0) ? (unsigned long long)offset : 0;
    NSUInteger len = (length > 0) ? (NSUInteger)MIN(length, 16 * 1024 * 1024) : 65536;
    if (off >= fileSize) {
      resolve(@{ @"base64": @"", @"bytesRead": @0, @"fileSize": @(fileSize), @"eof": @YES });
      return;
    }
    NSFileHandle *fh = [NSFileHandle fileHandleForReadingAtPath:path];
    if (!fh) { reject(@"OPEN_FAILED", @"Unable to open file", nil); return; }
    NSError *err = nil;
    NSData *chunk = nil;
    if (@available(iOS 13.4, *)) {
      [fh seekToOffset:off error:&err];
      if (!err) chunk = [fh readDataUpToLength:len error:&err];
      [fh closeAndReturnError:nil];
    } else {
      [fh seekToFileOffset:off];
      chunk = [fh readDataOfLength:len];
      [fh closeFile];
    }
    if (err) { reject(@"READ_FAILED", err.localizedDescription, err); return; }
    NSUInteger got = chunk.length;
    BOOL eof = (off + got >= fileSize);
    resolve(@{
      @"base64": chunk ? [chunk base64EncodedStringWithOptions:0] : @"",
      @"bytesRead": @(got),
      @"fileSize": @(fileSize),
      @"eof": @(eof)
    });
  });
}

RCT_EXPORT_METHOD(writeFileBase64:(NSString *)rawPath
                           base64:(NSString *)base64
                           append:(BOOL)append
                         resolver:(RCTPromiseResolveBlock)resolve
                         rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDFileSystemModule normalizePath:rawPath];
  if (!path) { reject(@"INVALID_PATH", @"Path is empty", nil); return; }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSData *data = [[NSData alloc] initWithBase64EncodedString:base64 ?: @"" options:NSDataBase64DecodingIgnoreUnknownCharacters];
    if (!data) { reject(@"BAD_BASE64", @"Invalid base64 payload", nil); return; }
    NSString *parent = [path stringByDeletingLastPathComponent];
    [[NSFileManager defaultManager] createDirectoryAtPath:parent withIntermediateDirectories:YES attributes:nil error:nil];
    NSError *err = nil;
    if (append && [[NSFileManager defaultManager] fileExistsAtPath:path]) {
      NSFileHandle *fh = [NSFileHandle fileHandleForWritingAtPath:path];
      if (!fh) { reject(@"OPEN_FAILED", @"Cannot open file for append", nil); return; }
      if (@available(iOS 13.4, *)) {
        [fh seekToEndReturningOffset:nil error:&err];
        if (!err) [fh writeData:data error:&err];
        [fh closeAndReturnError:nil];
      } else {
        [fh seekToEndOfFile];
        [fh writeData:data];
        [fh closeFile];
      }
      if (err) { reject(@"WRITE_FAILED", err.localizedDescription, err); return; }
    } else {
      if (![data writeToFile:path options:NSDataWritingAtomic error:&err]) {
        reject(@"WRITE_FAILED", err.localizedDescription ?: @"Write failed", err);
        return;
      }
    }
    resolve(@{ @"ok": @YES, @"path": path, @"bytesWritten": @(data.length) });
  });
}

RCT_EXPORT_METHOD(moveFile:(NSString *)srcRaw
                       dst:(NSString *)dstRaw
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *src = [IDFileSystemModule normalizePath:srcRaw];
  NSString *dst = [IDFileSystemModule normalizePath:dstRaw];
  if (!src || !dst) { reject(@"INVALID_PATH", @"Source or destination empty", nil); return; }
  NSFileManager *fm = [NSFileManager defaultManager];
  [fm createDirectoryAtPath:[dst stringByDeletingLastPathComponent] withIntermediateDirectories:YES attributes:nil error:nil];
  [fm removeItemAtPath:dst error:nil];
  NSError *err = nil;
  if (![fm moveItemAtPath:src toPath:dst error:&err]) {
    reject(@"MOVE_FAILED", err.localizedDescription ?: @"Move failed", err);
    return;
  }
  resolve(@{ @"ok": @YES, @"path": dst });
}

RCT_EXPORT_METHOD(copyFile:(NSString *)srcRaw
                       dst:(NSString *)dstRaw
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *src = [IDFileSystemModule normalizePath:srcRaw];
  NSString *dst = [IDFileSystemModule normalizePath:dstRaw];
  if (!src || !dst) { reject(@"INVALID_PATH", @"Source or destination empty", nil); return; }
  NSFileManager *fm = [NSFileManager defaultManager];
  [fm createDirectoryAtPath:[dst stringByDeletingLastPathComponent] withIntermediateDirectories:YES attributes:nil error:nil];
  [fm removeItemAtPath:dst error:nil];
  NSError *err = nil;
  if (![fm copyItemAtPath:src toPath:dst error:&err]) {
    reject(@"COPY_FAILED", err.localizedDescription ?: @"Copy failed", err);
    return;
  }
  resolve(@{ @"ok": @YES, @"path": dst });
}

RCT_EXPORT_METHOD(deleteFile:(NSString *)rawPath resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDFileSystemModule normalizePath:rawPath];
  if (!path) { resolve(@{ @"ok": @NO }); return; }
  NSFileManager *fm = [NSFileManager defaultManager];
  if (![fm fileExistsAtPath:path]) { resolve(@{ @"ok": @YES, @"deleted": @NO }); return; }
  NSError *err = nil;
  if (![fm removeItemAtPath:path error:&err]) {
    reject(@"DELETE_FAILED", err.localizedDescription ?: @"Delete failed", err);
    return;
  }
  resolve(@{ @"ok": @YES, @"deleted": @YES });
}

RCT_EXPORT_METHOD(hashFileSHA256:(NSString *)rawPath resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *path = [IDFileSystemModule normalizePath:rawPath];
  if (!path) { reject(@"INVALID_PATH", @"Path is empty", nil); return; }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSInputStream *stream = [NSInputStream inputStreamWithFileAtPath:path];
    if (!stream) { reject(@"OPEN_FAILED", @"Cannot open file", nil); return; }
    [stream open];
    CC_SHA256_CTX ctx;
    CC_SHA256_Init(&ctx);
    uint8_t buf[32768];
    while (stream.hasBytesAvailable) {
      NSInteger n = [stream read:buf maxLength:sizeof(buf)];
      if (n < 0) {
        [stream close];
        reject(@"HASH_FAILED", @"Error reading file stream", nil);
        return;
      }
      if (n == 0) break;
      CC_SHA256_Update(&ctx, buf, (CC_LONG)n);
    }
    [stream close];
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256_Final(digest, &ctx);
    NSMutableString *hex = [NSMutableString stringWithCapacity:CC_SHA256_DIGEST_LENGTH * 2];
    for (int i = 0; i < CC_SHA256_DIGEST_LENGTH; i++) {
      [hex appendFormat:@"%02x", digest[i]];
    }
    resolve(hex);
  });
}

RCT_EXPORT_METHOD(getStorageUsage:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    NSString *docs = [IDFileSystemModule docsDir].path ?: @"";
    NSString *dl = [docs stringByAppendingPathComponent:@"Downloads"];
    NSString *caches = [IDFileSystemModule cachesDir].path ?: @"";
    unsigned long long docsBytes = [IDFileSystemModule directorySizeAtPath:docs];
    unsigned long long dlBytes = [IDFileSystemModule directorySizeAtPath:dl];
    unsigned long long cacheBytes = [IDFileSystemModule directorySizeAtPath:caches];
    NSDictionary *fsAttrs = [[NSFileManager defaultManager] attributesOfFileSystemForPath:docs error:nil];
    resolve(@{
      @"totalBytes": @(docsBytes + cacheBytes),
      @"documentsBytes": @(docsBytes),
      @"downloadsBytes": @(dlBytes),
      @"cacheBytes": @(cacheBytes),
      @"freeDiskBytes": fsAttrs[NSFileSystemFreeSize] ?: @0,
      @"totalDiskBytes": fsAttrs[NSFileSystemSize] ?: @0
    });
  });
}

RCT_EXPORT_METHOD(clearCache:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    NSFileManager *fm = [NSFileManager defaultManager];
    NSString *caches = [IDFileSystemModule cachesDir].path;
    unsigned long long before = [IDFileSystemModule directorySizeAtPath:caches];
    for (NSString *entry in [fm contentsOfDirectoryAtPath:caches error:nil] ?: @[]) {
      [fm removeItemAtPath:[caches stringByAppendingPathComponent:entry] error:nil];
    }
    NSString *tmp = NSTemporaryDirectory();
    for (NSString *entry in [fm contentsOfDirectoryAtPath:tmp error:nil] ?: @[]) {
      [fm removeItemAtPath:[tmp stringByAppendingPathComponent:entry] error:nil];
    }
    unsigned long long after = [IDFileSystemModule directorySizeAtPath:caches];
    resolve(@{ @"ok": @YES, @"freedBytes": @(before > after ? before - after : 0) });
  });
}

// MARK: - Pure zlib PKZIP Archive Support (Zero Extra Pods)
static void appendLE16(NSMutableData *d, uint16_t v) { uint8_t b[2] = { (uint8_t)(v & 0xFF), (uint8_t)((v >> 8) & 0xFF) }; [d appendBytes:b length:2]; }
static void appendLE32(NSMutableData *d, uint32_t v) { uint8_t b[4] = { (uint8_t)(v & 0xFF), (uint8_t)((v >> 8) & 0xFF), (uint8_t)((v >> 16) & 0xFF), (uint8_t)((v >> 24) & 0xFF) }; [d appendBytes:b length:4]; }
static uint16_t readLE16(const uint8_t *p) { return (uint16_t)p[0] | ((uint16_t)p[1] << 8); }
static uint32_t readLE32(const uint8_t *p) { return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24); }

static NSData *deflateRawData(NSData *src) {
  if (src.length == 0) return [NSData data];
  z_stream strm;
  memset(&strm, 0, sizeof(strm));
  if (deflateInit2(&strm, Z_DEFAULT_COMPRESSION, Z_DEFLATED, -MAX_WBITS, 8, Z_DEFAULT_STRATEGY) != Z_OK) return nil;
  strm.next_in = (Bytef *)src.bytes;
  strm.avail_in = (uInt)src.length;
  NSMutableData *out = [NSMutableData dataWithLength:deflateBound(&strm, (uLong)src.length)];
  strm.next_out = (Bytef *)out.mutableBytes;
  strm.avail_out = (uInt)out.length;
  int res = deflate(&strm, Z_FINISH);
  deflateEnd(&strm);
  if (res != Z_STREAM_END) return nil;
  out.length = strm.total_out;
  return out;
}

static NSData *inflateRawData(const uint8_t *bytes, size_t len, uint32_t expectedLen) {
  z_stream strm;
  memset(&strm, 0, sizeof(strm));
  if (inflateInit2(&strm, -MAX_WBITS) != Z_OK) return nil;
  strm.next_in = (Bytef *)bytes;
  strm.avail_in = (uInt)len;
  NSMutableData *out = [NSMutableData dataWithLength:MAX((size_t)expectedLen, (size_t)4096)];
  int status = Z_OK;
  while (status == Z_OK) {
    if (strm.total_out >= out.length) {
      [out increaseLengthBy:MAX((size_t)expectedLen, (size_t)65536)];
    }
    strm.next_out = (Bytef *)out.mutableBytes + strm.total_out;
    strm.avail_out = (uInt)(out.length - strm.total_out);
    status = inflate(&strm, Z_NO_FLUSH);
  }
  inflateEnd(&strm);
  if (status != Z_STREAM_END) return nil;
  out.length = strm.total_out;
  return out;
}

RCT_EXPORT_METHOD(zipPaths:(NSArray<NSString *> *)rawPaths
               destZipPath:(NSString *)destZipRaw
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *destZip = [IDFileSystemModule normalizePath:destZipRaw];
  if (!destZip || rawPaths.count == 0) {
    reject(@"BAD_ARGS", @"Paths and destZipPath are required", nil);
    return;
  }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSFileManager *fm = [NSFileManager defaultManager];
    NSMutableArray<NSDictionary *> *filesToPack = [NSMutableArray array];
    for (id item in rawPaths) {
      NSString *p = [IDFileSystemModule normalizePath:[item isKindOfClass:[NSString class]] ? item : nil];
      if (!p) continue;
      BOOL isDir = NO;
      if (![fm fileExistsAtPath:p isDirectory:&isDir]) continue;
      if (!isDir) {
        [filesToPack addObject:@{ @"fullPath": p, @"entryName": p.lastPathComponent }];
      } else {
        NSString *rootName = p.lastPathComponent;
        NSDirectoryEnumerator *en = [fm enumeratorAtPath:p];
        NSString *rel = nil;
        while ((rel = [en nextObject])) {
          NSString *full = [p stringByAppendingPathComponent:rel];
          BOOL subDir = NO;
          if ([fm fileExistsAtPath:full isDirectory:&subDir] && !subDir) {
            [filesToPack addObject:@{ @"fullPath": full, @"entryName": [rootName stringByAppendingPathComponent:rel] }];
          }
        }
      }
    }

    NSMutableData *archive = [NSMutableData data];
    NSMutableData *centralDir = [NSMutableData data];
    uint16_t count = 0;

    for (NSDictionary *entry in filesToPack) {
      NSData *raw = [NSData dataWithContentsOfFile:entry[@"fullPath"]];
      if (!raw) continue;
      NSData *nameData = [entry[@"entryName"] dataUsingEncoding:NSUTF8StringEncoding];
      uint32_t crc = (uint32_t)crc32(0L, Z_NULL, 0);
      if (raw.length > 0) crc = (uint32_t)crc32(crc, (const Bytef *)raw.bytes, (uInt)raw.length);
      NSData *compressed = deflateRawData(raw);
      uint16_t method = 8; // Deflate
      NSData *payload = compressed;
      if (!compressed || compressed.length >= raw.length) {
        method = 0; // Store
        payload = raw;
      }
      uint32_t localOffset = (uint32_t)archive.length;

      // Local File Header
      appendLE32(archive, 0x04034b50);
      appendLE16(archive, 20);
      appendLE16(archive, 0x0800); // UTF-8
      appendLE16(archive, method);
      appendLE16(archive, 0);
      appendLE16(archive, 0);
      appendLE32(archive, crc);
      appendLE32(archive, (uint32_t)payload.length);
      appendLE32(archive, (uint32_t)raw.length);
      appendLE16(archive, (uint16_t)nameData.length);
      appendLE16(archive, 0);
      [archive appendData:nameData];
      [archive appendData:payload];

      // Central Directory Header
      appendLE32(centralDir, 0x02014b50);
      appendLE16(centralDir, 20);
      appendLE16(centralDir, 20);
      appendLE16(centralDir, 0x0800);
      appendLE16(centralDir, method);
      appendLE16(centralDir, 0);
      appendLE16(centralDir, 0);
      appendLE32(centralDir, crc);
      appendLE32(centralDir, (uint32_t)payload.length);
      appendLE32(centralDir, (uint32_t)raw.length);
      appendLE16(centralDir, (uint16_t)nameData.length);
      appendLE16(centralDir, 0);
      appendLE16(centralDir, 0);
      appendLE16(centralDir, 0);
      appendLE16(centralDir, 0);
      appendLE32(centralDir, 0);
      appendLE32(centralDir, localOffset);
      [centralDir appendData:nameData];
      count++;
    }

    uint32_t cdOffset = (uint32_t)archive.length;
    [archive appendData:centralDir];

    // End of Central Directory Record
    appendLE32(archive, 0x06054b50);
    appendLE16(archive, 0);
    appendLE16(archive, 0);
    appendLE16(archive, count);
    appendLE16(archive, count);
    appendLE32(archive, (uint32_t)centralDir.length);
    appendLE32(archive, cdOffset);
    appendLE16(archive, 0);

    [fm createDirectoryAtPath:[destZip stringByDeletingLastPathComponent] withIntermediateDirectories:YES attributes:nil error:nil];
    NSError *err = nil;
    if (![archive writeToFile:destZip options:NSDataWritingAtomic error:&err]) {
      reject(@"ZIP_FAILED", err.localizedDescription ?: @"Could not write zip", err);
      return;
    }
    resolve(@{ @"ok": @YES, @"path": destZip, @"fileCount": @(count), @"size": @(archive.length) });
  });
}

RCT_EXPORT_METHOD(unzipFile:(NSString *)zipPathRaw
                destDirPath:(NSString *)destDirRaw
                   resolver:(RCTPromiseResolveBlock)resolve
                   rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *zipPath = [IDFileSystemModule normalizePath:zipPathRaw];
  NSString *destDir = [IDFileSystemModule normalizePath:destDirRaw];
  if (!zipPath || !destDir) { reject(@"BAD_ARGS", @"zipPath and destDirPath required", nil); return; }
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSData *data = [NSData dataWithContentsOfFile:zipPath];
    if (!data || data.length < 22) { reject(@"BAD_ZIP", @"Invalid or missing zip archive", nil); return; }
    const uint8_t *bytes = (const uint8_t *)data.bytes;
    size_t total = data.length;

    // Locate EOCD
    ssize_t eocdPos = -1;
    ssize_t minPos = MAX((ssize_t)0, (ssize_t)total - 65557);
    for (ssize_t i = (ssize_t)total - 22; i >= minPos; i--) {
      if (readLE32(bytes + i) == 0x06054b50) { eocdPos = i; break; }
    }
    if (eocdPos < 0) { reject(@"BAD_ZIP", @"ZIP end-of-central-directory not found", nil); return; }

    uint16_t entries = readLE16(bytes + eocdPos + 10);
    uint32_t cdOffset = readLE32(bytes + eocdPos + 16);
    if (cdOffset >= total) { reject(@"BAD_ZIP", @"Corrupt ZIP directory offset", nil); return; }

    NSFileManager *fm = [NSFileManager defaultManager];
    [fm createDirectoryAtPath:destDir withIntermediateDirectories:YES attributes:nil error:nil];
    NSString *canonicalDest = [destDir stringByStandardizingPath];
    NSMutableArray<NSString *> *extracted = [NSMutableArray array];

    size_t pos = cdOffset;
    for (uint16_t idx = 0; idx < entries; idx++) {
      if (pos + 46 > total || readLE32(bytes + pos) != 0x02014b50) break;
      uint16_t method = readLE16(bytes + pos + 10);
      uint32_t compSize = readLE32(bytes + pos + 20);
      uint32_t uncompSize = readLE32(bytes + pos + 24);
      uint16_t nameLen = readLE16(bytes + pos + 28);
      uint16_t extraLen = readLE16(bytes + pos + 30);
      uint16_t commentLen = readLE16(bytes + pos + 32);
      uint32_t localOff = readLE32(bytes + pos + 42);
      if (pos + 46 + nameLen > total) break;
      NSString *name = [[NSString alloc] initWithBytes:bytes + pos + 46 length:nameLen encoding:NSUTF8StringEncoding];
      pos += 46 + nameLen + extraLen + commentLen;
      if (!name || name.length == 0 || [name hasSuffix:@"/"]) continue;

      // Guard against Zip Slip path traversal
      NSString *targetPath = [[canonicalDest stringByAppendingPathComponent:name] stringByStandardizingPath];
      if (![targetPath hasPrefix:canonicalDest]) continue;

      if (localOff + 30 > total || readLE32(bytes + localOff) != 0x04034b50) continue;
      uint16_t lNameLen = readLE16(bytes + localOff + 26);
      uint16_t lExtraLen = readLE16(bytes + localOff + 28);
      size_t dataStart = localOff + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize > total) continue;

      NSData *outData = nil;
      if (method == 0) {
        outData = [NSData dataWithBytes:bytes + dataStart length:compSize];
      } else if (method == 8) {
        outData = inflateRawData(bytes + dataStart, compSize, uncompSize);
      }
      if (!outData) continue;

      [fm createDirectoryAtPath:[targetPath stringByDeletingLastPathComponent] withIntermediateDirectories:YES attributes:nil error:nil];
      if ([outData writeToFile:targetPath atomically:YES]) {
        [extracted addObject:targetPath];
      }
    }
    resolve(@{ @"ok": @YES, @"destDir": destDir, @"files": extracted, @"count": @(extracted.count) });
  });
}

@end
