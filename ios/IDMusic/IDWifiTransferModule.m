#import "IDWifiTransferModule.h"
#import <Network/Network.h>
#include <ifaddrs.h>
#include <arpa/inet.h>
#include <net/if.h>

@interface IDWifiTransferModule ()
@property (nonatomic, strong) dispatch_queue_t serverQueue;
@property (nonatomic, strong) nw_listener_t listener;
@property (nonatomic, assign) uint16_t activePort;
@property (nonatomic, assign) BOOL running;
@property (nonatomic, assign) NSInteger uploadedCount;
@property (nonatomic, assign) BOOL hasListeners;
@end

@implementation IDWifiTransferModule

RCT_EXPORT_MODULE(IDWifiTransferModule);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

- (NSArray<NSString *> *)supportedEvents {
  return @[@"onWifiFileReceived", @"onWifiServerState"];
}

- (void)startObserving { _hasListeners = YES; }
- (void)stopObserving { _hasListeners = NO; }

- (instancetype)init {
  self = [super init];
  if (self) {
    _serverQueue = dispatch_queue_create("com.idaghamin.music.wifitransfer", DISPATCH_QUEUE_SERIAL);
  }
  return self;
}

- (void)invalidate {
  [self stopServerInternal];
  [super invalidate];
}

+ (NSString *)localWiFiIPAddress {
  NSString *address = @"127.0.0.1";
  struct ifaddrs *interfaces = NULL;
  if (getifaddrs(&interfaces) == 0) {
    for (struct ifaddrs *ifa = interfaces; ifa != NULL; ifa = ifa->ifa_next) {
      if (!ifa->ifa_addr || ifa->ifa_addr->sa_family != AF_INET) continue;
      if ((ifa->ifa_flags & IFF_LOOPBACK) != 0) continue;
      NSString *name = [NSString stringWithUTF8String:ifa->ifa_name];
      char ipBuf[INET_ADDRSTRLEN];
      struct sockaddr_in *sin = (struct sockaddr_in *)ifa->ifa_addr;
      if (inet_ntop(AF_INET, &sin->sin_addr, ipBuf, sizeof(ipBuf))) {
        NSString *ip = [NSString stringWithUTF8String:ipBuf];
        if ([name isEqualToString:@"en0"] || [name isEqualToString:@"en1"]) {
          address = ip;
          break;
        }
        address = ip;
      }
    }
    freeifaddrs(interfaces);
  }
  return address;
}

+ (NSURL *)downloadsDir {
  NSURL *docs = [[[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask] firstObject];
  NSURL *d = [docs URLByAppendingPathComponent:@"Downloads" isDirectory:YES];
  [[NSFileManager defaultManager] createDirectoryAtURL:d withIntermediateDirectories:YES attributes:nil error:nil];
  return d;
}

+ (NSString *)uploadPageHTML {
  return @"<!DOCTYPE html><html lang='ar'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
         @"<title>ID Music Wi-Fi Transfer</title>"
         @"<style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#08080D;color:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh}"
         @".card{width:min(92vw,480px);background:#12121A;border:1px solid rgba(255,255,255,.15);border-radius:20px;padding:28px;text-align:center}"
         @"h1{margin:0 0 6px;font-size:24px}p{color:#9aa;font-size:14px;margin:0 0 20px}"
         @".drop{border:2px dashed #FA2D48;border-radius:16px;padding:34px 16px;cursor:pointer;background:rgba(250,45,72,.08)}"
         @".btn{margin-top:16px;background:#FA2D48;color:#fff;border:0;border-radius:12px;padding:12px 22px;font-size:15px;font-weight:700;cursor:pointer}"
         @"#log{margin-top:16px;text-align:left;font-size:13px;color:#cde;max-height:180px;overflow:auto}</style></head><body>"
         @"<div class='card'><h1>iD Music Wi-Fi Transfer</h1><p>اسحب وأفلت ملفات الصوت أو الفيديو هنا / Drag & drop MP3, M4A, FLAC, WAV, MP4 files</p>"
         @"<div class='drop' id='drop'>Click or Drop Audio/Video Files<input id='inp' type='file' multiple accept='audio/*,video/*' style='display:none'></div>"
         @"<div id='log'></div></div><script>"
         @"const drop=document.getElementById('drop'),inp=document.getElementById('inp'),log=document.getElementById('log');"
         @"drop.onclick=()=>inp.click();drop.ondragover=e=>{e.preventDefault();};"
         @"drop.ondrop=e=>{e.preventDefault();sendFiles(e.dataTransfer.files);};inp.onchange=()=>sendFiles(inp.files);"
         @"async function sendFiles(files){for(const f of files){const p=document.createElement('div');p.textContent='Uploading '+f.name+'...';log.prepend(p);"
         @"try{const r=await fetch('/upload?name='+encodeURIComponent(f.name),{method:'POST',body:f});const j=await r.json();"
         @"p.textContent=j.ok?('✅ '+j.fileName):('❌ '+f.name);}catch(err){p.textContent='❌ '+f.name;}}}"
         @"</script></body></html>";
}

- (void)sendHTTPResponse:(nw_connection_t)conn status:(NSString *)status contentType:(NSString *)ct body:(NSData *)body {
  NSString *header = [NSString stringWithFormat:@"HTTP/1.1 %@\r\nContent-Type: %@\r\nContent-Length: %lu\r\nConnection: close\r\nAccess-Control-Allow-Origin: *\r\n\r\n",
                      status, ct, (unsigned long)body.length];
  NSMutableData *resp = [[header dataUsingEncoding:NSUTF8StringEncoding] mutableCopy];
  if (body) [resp appendData:body];
  dispatch_data_t d = dispatch_data_create(resp.bytes, resp.length, _serverQueue, DISPATCH_DATA_DESTRUCTOR_DEFAULT);
  nw_connection_send(conn, d, NW_CONNECTION_FINAL_MESSAGE_CONTEXT, true, ^(nw_error_t error) {
    nw_connection_cancel(conn);
  });
}

- (void)handleConnection:(nw_connection_t)conn {
  nw_connection_set_queue(conn, _serverQueue);
  NSMutableData *buffer = [NSMutableData data];
  __block NSInteger headerEnd = -1;
  __block NSInteger expectedContentLength = -1;
  __block NSString *requestMethod = nil;
  __block NSString *requestPath = nil;

  __weak typeof(self) weakSelf = self;
  __block void (^receiveNext)(void) = nil;
  __weak __block void (^weakReceive)(void) = nil;

  receiveNext = ^{
    nw_connection_receive(conn, 1, 65536, ^(dispatch_data_t content, nw_content_context_t context, bool is_complete, nw_error_t error) {
      __strong typeof(weakSelf) s = weakSelf;
      if (!s) { nw_connection_cancel(conn); return; }
      if (content) {
        dispatch_data_apply(content, ^bool(dispatch_data_t region, size_t offset, const void *bytes, size_t size) {
          [buffer appendBytes:bytes length:size];
          return true;
        });
      }

      if (headerEnd < 0) {
        NSData *sep = [@"\r\n\r\n" dataUsingEncoding:NSUTF8StringEncoding];
        NSRange rng = [buffer rangeOfData:sep options:0 range:NSMakeRange(0, buffer.length)];
        if (rng.location != NSNotFound) {
          headerEnd = (NSInteger)(rng.location + rng.length);
          NSString *hdrStr = [[NSString alloc] initWithBytes:buffer.bytes length:rng.location encoding:NSUTF8StringEncoding] ?: @"";
          NSArray<NSString *> *lines = [hdrStr componentsSeparatedByString:@"\r\n"];
          if (lines.count > 0) {
            NSArray<NSString *> *reqParts = [lines[0] componentsSeparatedByString:@" "];
            if (reqParts.count >= 2) {
              requestMethod = reqParts[0].uppercaseString;
              requestPath = reqParts[1];
            }
          }
          expectedContentLength = 0;
          for (NSUInteger i = 1; i < lines.count; i++) {
            NSString *low = lines[i].lowercaseString;
            if ([low hasPrefix:@"content-length:"]) {
              expectedContentLength = [[lines[i] substringFromIndex:15] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceCharacterSet]].integerValue;
            }
          }
        }
      }

      BOOL doneReading = (headerEnd >= 0 && ((NSInteger)buffer.length - headerEnd >= expectedContentLength));
      if (doneReading || is_complete || error) {
        if ([requestMethod isEqualToString:@"POST"] && [requestPath hasPrefix:@"/upload"]) {
          NSString *rawName = @"upload.mp3";
          NSURLComponents *comps = [NSURLComponents componentsWithString:[@"http://localhost" stringByAppendingString:requestPath ?: @"/upload"]];
          for (NSURLQueryItem *qi in comps.queryItems) {
            if ([qi.name isEqualToString:@"name"] && qi.value.length > 0) {
              rawName = qi.value;
              break;
            }
          }
          NSCharacterSet *illegal = [NSCharacterSet characterSetWithCharactersInString:@"/\\?%*|\"<>:"];
          NSString *safeName = [[rawName componentsSeparatedByCharactersInSet:illegal] componentsJoinedByString:@"_"];
          if (safeName.length == 0) safeName = @"wifi_track.mp3";

          NSData *body = (headerEnd >= 0 && buffer.length > (NSUInteger)headerEnd)
            ? [buffer subdataWithRange:NSMakeRange((NSUInteger)headerEnd, buffer.length - (NSUInteger)headerEnd)]
            : [NSData data];

          NSURL *dlDir = [IDWifiTransferModule downloadsDir];
          NSString *base = [safeName stringByDeletingPathExtension];
          NSString *ext = safeName.pathExtension.lowercaseString.length > 0 ? safeName.pathExtension.lowercaseString : @"mp3";
          NSURL *dest = [dlDir URLByAppendingPathComponent:[NSString stringWithFormat:@"%@.%@", base, ext]];
          NSInteger idx = 2;
          while ([[NSFileManager defaultManager] fileExistsAtPath:dest.path]) {
            dest = [dlDir URLByAppendingPathComponent:[NSString stringWithFormat:@"%@ (%ld).%@", base, (long)idx, ext]];
            idx++;
          }

          BOOL ok = [body writeToURL:dest atomically:YES];
          if (ok) {
            s.uploadedCount += 1;
            if (s.hasListeners) {
              [s sendEventWithName:@"onWifiFileReceived" body:@{
                @"fileName": dest.lastPathComponent,
                @"path": dest.path,
                @"uri": dest.absoluteString,
                @"size": @(body.length)
              }];
            }
          }
          NSDictionary *jsonResp = @{ @"ok": @(ok), @"fileName": dest.lastPathComponent ?: safeName, @"size": @(body.length) };
          NSData *respData = [NSJSONSerialization dataWithJSONObject:jsonResp options:0 error:nil];
          [s sendHTTPResponse:conn status:ok ? @"200 OK" : @"500 Internal Server Error" contentType:@"application/json" body:respData];
        } else {
          NSData *html = [[IDWifiTransferModule uploadPageHTML] dataUsingEncoding:NSUTF8StringEncoding];
          [s sendHTTPResponse:conn status:@"200 OK" contentType:@"text/html; charset=utf-8" body:html];
        }
        return;
      }

      void (^nextBlock)(void) = weakReceive;
      if (nextBlock) nextBlock();
    });
  };
  weakReceive = receiveNext;

  nw_connection_set_state_changed_handler(conn, ^(nw_connection_state_t state, nw_error_t error) {
    if (state == nw_connection_state_ready) {
      receiveNext();
    } else if (state == nw_connection_state_failed || state == nw_connection_state_cancelled) {
      // Connection closed
    }
  });
  nw_connection_start(conn);
}

- (void)stopServerInternal {
  if (_listener) {
    nw_listener_cancel(_listener);
    _listener = nil;
  }
  _running = NO;
  _activePort = 0;
}

RCT_EXPORT_METHOD(startServer:(NSInteger)requestedPort
                     resolver:(RCTPromiseResolveBlock)resolve
                     rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(_serverQueue, ^{
    [self stopServerInternal];
    uint16_t portNum = (requestedPort >= 1024 && requestedPort <= 65535) ? (uint16_t)requestedPort : 8088;
    nw_parameters_t params = nw_parameters_create_secure_tcp(NW_PARAMETERS_DISABLE_PROTOCOL, NW_PARAMETERS_DEFAULT_CONFIGURATION);
    nw_parameters_set_reuse_local_address(params, true);

    char portStr[16];
    snprintf(portStr, sizeof(portStr), "%u", portNum);
    nw_listener_t listener = nw_listener_create_with_port(portStr, params);
    if (!listener) {
      listener = nw_listener_create(params);
    }
    if (!listener) {
      reject(@"LISTEN_FAILED", @"Could not create local Wi-Fi listener", nil);
      return;
    }

    self.listener = listener;
    __block BOOL didResolve = NO;
    __weak typeof(self) weakSelf = self;

    nw_listener_set_queue(listener, self.serverQueue);
    nw_listener_set_new_connection_handler(listener, ^(nw_connection_t connection) {
      [weakSelf handleConnection:connection];
    });
    nw_listener_set_state_changed_handler(listener, ^(nw_listener_state_t state, nw_error_t error) {
      __strong typeof(weakSelf) s = weakSelf;
      if (!s) return;
      if (state == nw_listener_state_ready) {
        s.running = YES;
        s.activePort = nw_listener_get_port(listener);
        NSString *ip = [IDWifiTransferModule localWiFiIPAddress];
        NSString *url = [NSString stringWithFormat:@"http://%@:%u", ip, s.activePort];
        if (!didResolve) {
          didResolve = YES;
          resolve(@{ @"running": @YES, @"url": url, @"ip": ip, @"port": @(s.activePort) });
        }
        if (s.hasListeners) {
          [s sendEventWithName:@"onWifiServerState" body:@{ @"running": @YES, @"url": url }];
        }
      } else if (state == nw_listener_state_failed) {
        s.running = NO;
        if (!didResolve) {
          didResolve = YES;
          reject(@"LISTEN_FAILED", @"Wi-Fi transfer server failed to bind", nil);
        }
      }
    });
    nw_listener_start(listener);
  });
}

RCT_EXPORT_METHOD(stopServer:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(_serverQueue, ^{
    [self stopServerInternal];
    if (self.hasListeners) {
      [self sendEventWithName:@"onWifiServerState" body:@{ @"running": @NO, @"url": @"" }];
    }
    resolve(@{ @"ok": @YES, @"running": @NO });
  });
}

RCT_EXPORT_METHOD(getServerStatus:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(_serverQueue, ^{
    NSString *ip = [IDWifiTransferModule localWiFiIPAddress];
    NSString *url = self.running ? [NSString stringWithFormat:@"http://%@:%u", ip, self.activePort] : @"";
    resolve(@{
      @"running": @(self.running),
      @"url": url,
      @"ip": ip,
      @"port": @(self.activePort),
      @"uploadedCount": @(self.uploadedCount)
    });
  });
}

@end
