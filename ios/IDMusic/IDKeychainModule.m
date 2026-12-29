#import "IDKeychainModule.h"
#import <Security/Security.h>

static NSString * const kIDKeychainService = @"com.idaghamin.music.beta.keychain";

@implementation IDKeychainModule

RCT_EXPORT_MODULE(IDKeychainModule);

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

RCT_EXPORT_METHOD(setSecret:(NSString *)key
                      value:(NSString *)value
                   resolver:(RCTPromiseResolveBlock)resolve
                   rejecter:(RCTPromiseRejectBlock)reject) {
  if (![key isKindOfClass:[NSString class]] || key.length == 0) {
    reject(@"BAD_KEY", @"Key cannot be empty", nil);
    return;
  }
  NSData *data = [(value ?: @"") dataUsingEncoding:NSUTF8StringEncoding];
  NSDictionary *query = @{
    (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
    (__bridge id)kSecAttrService: kIDKeychainService,
    (__bridge id)kSecAttrAccount: key
  };
  SecItemDelete((__bridge CFDictionaryRef)query);
  NSMutableDictionary *add = [query mutableCopy];
  add[(__bridge id)kSecValueData] = data;
  add[(__bridge id)kSecAttrAccessible] = (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly;
  OSStatus status = SecItemAdd((__bridge CFDictionaryRef)add, NULL);
  if (status != errSecSuccess) {
    reject(@"KEYCHAIN_ERROR", [NSString stringWithFormat:@"SecItemAdd failed (%d)", (int)status], nil);
    return;
  }
  resolve(@{ @"ok": @YES });
}

RCT_EXPORT_METHOD(getSecret:(NSString *)key
                   resolver:(RCTPromiseResolveBlock)resolve
                   rejecter:(RCTPromiseRejectBlock)reject) {
  if (![key isKindOfClass:[NSString class]] || key.length == 0) {
    resolve([NSNull null]);
    return;
  }
  NSDictionary *query = @{
    (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
    (__bridge id)kSecAttrService: kIDKeychainService,
    (__bridge id)kSecAttrAccount: key,
    (__bridge id)kSecReturnData: @YES,
    (__bridge id)kSecMatchLimit: (__bridge id)kSecMatchLimitOne
  };
  CFTypeRef result = NULL;
  OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &result);
  if (status == errSecSuccess && result != NULL) {
    NSData *data = (__bridge_transfer NSData *)result;
    NSString *str = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    resolve(str ?: [NSNull null]);
  } else {
    resolve([NSNull null]);
  }
}

RCT_EXPORT_METHOD(deleteSecret:(NSString *)key
                      resolver:(RCTPromiseResolveBlock)resolve
                      rejecter:(RCTPromiseRejectBlock)reject) {
  if (![key isKindOfClass:[NSString class]] || key.length == 0) {
    resolve(@{ @"ok": @YES });
    return;
  }
  NSDictionary *query = @{
    (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
    (__bridge id)kSecAttrService: kIDKeychainService,
    (__bridge id)kSecAttrAccount: key
  };
  SecItemDelete((__bridge CFDictionaryRef)query);
  resolve(@{ @"ok": @YES });
}

RCT_EXPORT_METHOD(getAllKeys:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  NSDictionary *query = @{
    (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
    (__bridge id)kSecAttrService: kIDKeychainService,
    (__bridge id)kSecReturnAttributes: @YES,
    (__bridge id)kSecMatchLimit: (__bridge id)kSecMatchLimitAll
  };
  CFTypeRef result = NULL;
  OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &result);
  NSMutableArray<NSString *> *keys = [NSMutableArray array];
  if (status == errSecSuccess && result != NULL) {
    NSArray *items = (__bridge_transfer NSArray *)result;
    for (NSDictionary *dict in items) {
      NSString *acct = dict[(__bridge id)kSecAttrAccount];
      if ([acct isKindOfClass:[NSString class]]) [keys addObject:acct];
    }
  }
  resolve(keys);
}

@end
