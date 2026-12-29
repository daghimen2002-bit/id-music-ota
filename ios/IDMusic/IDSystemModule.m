#import "IDSystemModule.h"
#import <CoreSpotlight/CoreSpotlight.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <UserNotifications/UserNotifications.h>
#import <React/RCTBridge.h>
#import <React/RCTViewManager.h>

static NSString * const kIDSpotlightDomain = @"com.idaghamin.music.beta.tracks";

@implementation IDSystemModule

@synthesize bridge = _bridge;

RCT_EXPORT_MODULE(IDSystemModule);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

// MARK: - CoreSpotlight Song Indexing
RCT_EXPORT_METHOD(indexTracksInSpotlight:(NSArray<NSDictionary *> *)tracks
                                resolver:(RCTPromiseResolveBlock)resolve
                                rejecter:(RCTPromiseRejectBlock)reject) {
  if (![tracks isKindOfClass:[NSArray class]]) {
    resolve(@{ @"ok": @YES, @"indexed": @0 });
    return;
  }
  NSMutableArray<CSSearchableItem *> *items = [NSMutableArray arrayWithCapacity:tracks.count];
  for (NSDictionary *t in tracks) {
    if (![t isKindOfClass:[NSDictionary class]]) continue;
    NSString *tid = [t[@"id"] isKindOfClass:[NSString class]] ? t[@"id"] : nil;
    NSString *title = [t[@"title"] isKindOfClass:[NSString class]] ? t[@"title"] : nil;
    if (tid.length == 0 || title.length == 0) continue;

    CSSearchableItemAttributeSet *attr = nil;
    if (@available(iOS 14.0, *)) {
      attr = [[CSSearchableItemAttributeSet alloc] initWithContentType:UTTypeAudio];
    } else {
      attr = [[CSSearchableItemAttributeSet alloc] initWithItemContentType:@"public.audio"];
    }
    attr.title = title;
    NSString *artist = [t[@"artist"] isKindOfClass:[NSString class]] ? t[@"artist"] : @"";
    NSString *album = [t[@"album"] isKindOfClass:[NSString class]] ? t[@"album"] : @"";
    attr.contentDescription = artist.length > 0 ? artist : @"ID Music";
    attr.artist = artist;
    attr.album = album;
    NSMutableArray *kw = [NSMutableArray arrayWithObject:title];
    if (artist.length > 0) [kw addObject:artist];
    if (album.length > 0) [kw addObject:album];
    attr.keywords = kw;

    NSString *artPath = [t[@"artworkPath"] isKindOfClass:[NSString class]] ? t[@"artworkPath"] : nil;
    if (artPath.length > 0 && [[NSFileManager defaultManager] fileExistsAtPath:artPath]) {
      attr.thumbnailData = [NSData dataWithContentsOfFile:artPath];
    }

    CSSearchableItem *si = [[CSSearchableItem alloc] initWithUniqueIdentifier:tid
                                                             domainIdentifier:kIDSpotlightDomain
                                                                 attributeSet:attr];
    [items addObject:si];
  }

  [[CSSearchableIndex defaultSearchableIndex] indexSearchableItems:items completionHandler:^(NSError *error) {
    if (error) {
      resolve(@{ @"ok": @NO, @"indexed": @0, @"error": error.localizedDescription ?: @"Spotlight error" });
    } else {
      resolve(@{ @"ok": @YES, @"indexed": @(items.count) });
    }
  }];
}

RCT_EXPORT_METHOD(removeSpotlightTrack:(NSString *)trackId
                              resolver:(RCTPromiseResolveBlock)resolve
                              rejecter:(RCTPromiseRejectBlock)reject) {
  if (trackId.length == 0) { resolve(@{ @"ok": @YES }); return; }
  [[CSSearchableIndex defaultSearchableIndex] deleteSearchableItemsWithIdentifiers:@[trackId] completionHandler:^(NSError *error) {
    resolve(@{ @"ok": @(error == nil) });
  }];
}

RCT_EXPORT_METHOD(clearSpotlightIndex:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [[CSSearchableIndex defaultSearchableIndex] deleteSearchableItemsWithDomainIdentifiers:@[kIDSpotlightDomain] completionHandler:^(NSError *error) {
    resolve(@{ @"ok": @(error == nil) });
  }];
}

// MARK: - Local Notifications (UNUserNotificationCenter)
RCT_EXPORT_METHOD(requestNotificationPermission:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  UNUserNotificationCenter *center = [UNUserNotificationCenter currentNotificationCenter];
  [center requestAuthorizationWithOptions:(UNAuthorizationOptionAlert | UNAuthorizationOptionSound | UNAuthorizationOptionBadge)
                        completionHandler:^(BOOL granted, NSError *error) {
    resolve(@{ @"granted": @(granted), @"error": error.localizedDescription ?: @"" });
  }];
}

RCT_EXPORT_METHOD(scheduleLocalNotification:(NSDictionary *)options
                                   resolver:(RCTPromiseResolveBlock)resolve
                                   rejecter:(RCTPromiseRejectBlock)reject) {
  NSString *nid = [options[@"id"] isKindOfClass:[NSString class]] ? options[@"id"] : [[NSUUID UUID] UUIDString];
  NSString *title = [options[@"title"] isKindOfClass:[NSString class]] ? options[@"title"] : @"ID Music";
  NSString *body = [options[@"body"] isKindOfClass:[NSString class]] ? options[@"body"] : @"";
  double delay = [options[@"delaySeconds"] doubleValue];
  if (delay < 1.0) delay = 1.0;

  UNMutableNotificationContent *content = [[UNMutableNotificationContent alloc] init];
  content.title = title;
  content.body = body;
  content.sound = [UNNotificationSound defaultSound];
  if ([options[@"userInfo"] isKindOfClass:[NSDictionary class]]) {
    content.userInfo = options[@"userInfo"];
  }

  UNTimeIntervalNotificationTrigger *trigger = [UNTimeIntervalNotificationTrigger triggerWithTimeInterval:delay repeats:NO];
  UNNotificationRequest *req = [UNNotificationRequest requestWithIdentifier:nid content:content trigger:trigger];
  [[UNUserNotificationCenter currentNotificationCenter] addNotificationRequest:req withCompletionHandler:^(NSError *error) {
    if (error) {
      reject(@"NOTIF_ERROR", error.localizedDescription ?: @"Could not schedule notification", error);
    } else {
      resolve(@{ @"ok": @YES, @"id": nid });
    }
  }];
}

RCT_EXPORT_METHOD(cancelNotification:(NSString *)nid resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  if (nid.length > 0) {
    [[UNUserNotificationCenter currentNotificationCenter] removePendingNotificationRequestsWithIdentifiers:@[nid]];
  }
  resolve(@{ @"ok": @YES });
}

RCT_EXPORT_METHOD(cancelAllNotifications:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [[UNUserNotificationCenter currentNotificationCenter] removeAllPendingNotificationRequests];
  resolve(@{ @"ok": @YES });
}

// MARK: - Runtime Native Modules & View Managers Diagnostics
RCT_EXPORT_METHOD(getInstalledNativeModules:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSMutableArray<NSString *> *modules = [NSMutableArray array];
  NSMutableArray<NSString *> *viewManagers = [NSMutableArray array];

  NSArray<Class> *classes = self.bridge.moduleClasses ?: @[];
  for (Class cls in classes) {
    NSString *name = nil;
    if ([cls respondsToSelector:@selector(moduleName)]) {
      name = [cls moduleName];
    }
    if (name.length == 0) {
      name = NSStringFromClass(cls);
    }
    if (name.length > 0) {
      [modules addObject:name];
      if ([cls isSubclassOfClass:[RCTViewManager class]]) {
        NSString *vmName = [name hasSuffix:@"Manager"] ? [name substringToIndex:name.length - 7] : name;
        [viewManagers addObject:vmName];
      }
    }
  }

  [modules sortUsingSelector:@selector(compare:)];
  [viewManagers sortUsingSelector:@selector(compare:)];

  NSBundle *mb = [NSBundle mainBundle];
  resolve(@{
    @"modules": modules,
    @"viewManagers": viewManagers,
    @"moduleCount": @(modules.count),
    @"viewManagerCount": @(viewManagers.count),
    @"bundleId": mb.bundleIdentifier ?: @"",
    @"version": [mb objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"",
    @"build": [mb objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @""
  });
}

@end
