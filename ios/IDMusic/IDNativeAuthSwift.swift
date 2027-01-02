import Foundation
import UIKit
import AuthenticationServices

@objc(IDNativeAuthHelper)
@objcMembers
final class IDNativeAuthHelper: NSObject, ASWebAuthenticationPresentationContextProviding, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
  @objc public static let shared = IDNativeAuthHelper()

  // Strictly separated Apple state (accessed only on DispatchQueue.main)
  private var appleAuthController: ASAuthorizationController?
  private var appleResolve: (([String: Any]) -> Void)?
  private var appleReject: ((String, String, Error?) -> Void)?
  private var appleHasResolved: Bool = false

  // Strictly separated Google state (accessed only on DispatchQueue.main)
  private var googleAuthSession: ASWebAuthenticationSession?
  private var googleResolve: (([String: Any]) -> Void)?
  private var googleReject: ((String, String, Error?) -> Void)?
  private var googleHasResolved: Bool = false

  /// Scene-prioritized presentationAnchor for iPhone and iPad Stage Manager / Split View.
  /// NEVER returns a detached UIWindow().
  private func findActivePresentationWindow() -> UIWindow? {
    let windowScenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }

    // 1. .foregroundActive -> first isKeyWindow && windowLevel == .normal && !isHidden
    for scene in windowScenes where scene.activationState == .foregroundActive {
      if let key = scene.windows.first(where: { $0.isKeyWindow && $0.windowLevel == .normal && !$0.isHidden }) {
        return key
      }
    }

    // 2. .foregroundActive or .foregroundInactive -> first windowLevel == .normal && !isHidden
    for scene in windowScenes where scene.activationState == .foregroundActive || scene.activationState == .foregroundInactive {
      if let normal = scene.windows.first(where: { $0.windowLevel == .normal && !$0.isHidden }) {
        return normal
      }
    }

    // 3. First window attached to any existing scene
    for scene in windowScenes {
      if let first = scene.windows.first {
        return first
      }
    }

    return nil
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    return findActivePresentationWindow() ?? ASPresentationAnchor(frame: .zero)
  }

  func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
    return findActivePresentationWindow() ?? ASPresentationAnchor(frame: .zero)
  }

  private func resolveGoogle(_ payload: [String: Any]) {
    guard !googleHasResolved else { return }
    googleHasResolved = true
    let cb = googleResolve
    googleResolve = nil
    googleReject = nil
    googleAuthSession = nil
    cb?(payload)
  }

  private func rejectGoogle(_ code: String, _ message: String, _ error: Error?) {
    guard !googleHasResolved else { return }
    googleHasResolved = true
    let cb = googleReject
    googleResolve = nil
    googleReject = nil
    googleAuthSession = nil
    cb?(code, message, error)
  }

  private func resolveApple(_ payload: [String: Any]) {
    guard !appleHasResolved else { return }
    appleHasResolved = true
    let cb = appleResolve
    appleResolve = nil
    appleReject = nil
    appleAuthController = nil
    cb?(payload)
  }

  private func rejectApple(_ code: String, _ message: String, _ error: Error?) {
    guard !appleHasResolved else { return }
    appleHasResolved = true
    let cb = appleReject
    appleResolve = nil
    appleReject = nil
    appleAuthController = nil
    cb?(code, message, error)
  }

  @objc func startGoogleAuthSession(
    _ authURLString: String,
    callbackScheme: String,
    resolve: @escaping ([String: Any]) -> Void,
    reject: @escaping (String, String, Error?) -> Void
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }

      // Cancel any stale Google session before starting a new one
      if let prev = self.googleAuthSession {
        prev.cancel()
        self.rejectGoogle("GOOGLE_AUTH_REPLACED", "Cancelled by newer request", nil)
      }

      guard self.findActivePresentationWindow() != nil else {
        reject("NO_WINDOW", "No active window scene available to present Google Sign-In.", nil)
        return
      }

      guard let url = URL(string: authURLString) else {
        reject("INVALID_URL", "Invalid Google OAuth URL", nil)
        return
      }

      var cleanScheme = callbackScheme.trimmingCharacters(in: .whitespacesAndNewlines)
      if let range = cleanScheme.range(of: "://") {
        cleanScheme = String(cleanScheme[..<range.lowerBound])
      }
      if cleanScheme.isEmpty {
        cleanScheme = "idmusic"
      }

      self.googleResolve = resolve
      self.googleReject = reject
      self.googleHasResolved = false

      let session = ASWebAuthenticationSession(url: url, callbackURLScheme: cleanScheme) { [weak self] callbackURL, error in
        DispatchQueue.main.async {
          guard let self = self else { return }
          if let err = error as NSError? {
            if err.domain == ASWebAuthenticationSessionErrorDomain && err.code == ASWebAuthenticationSessionError.canceledLogin.rawValue {
              self.rejectGoogle("GOOGLE_AUTH_CANCELLED", "User cancelled Google sign-in", err)
            } else {
              let detail = "[\(err.domain) (\(err.code))] \(err.localizedDescription)"
              self.rejectGoogle("GOOGLE_AUTH_ERROR", detail, err)
            }
            return
          }
          guard let cb = callbackURL else {
            self.rejectGoogle("GOOGLE_AUTH_EMPTY", "No callback URL returned", nil)
            return
          }
          self.resolveGoogle(["url": cb.absoluteString])
        }
      }
      session.presentationContextProvider = self
      session.prefersEphemeralWebBrowserSession = false
      self.googleAuthSession = session

      let started = session.start()
      if !started {
        self.rejectGoogle("GOOGLE_AUTH_START_FAILED", "Failed to start ASWebAuthenticationSession", nil)
      }
    }
  }

  @objc func signInWithApple(
    _ resolve: @escaping ([String: Any]) -> Void,
    reject: @escaping (String, String, Error?) -> Void
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }

      if self.appleReject != nil && !self.appleHasResolved {
        self.rejectApple("APPLE_AUTH_REPLACED", "Cancelled by newer request", nil)
      }

      guard self.findActivePresentationWindow() != nil else {
        reject("NO_WINDOW", "No active window scene available to present Sign in with Apple.", nil)
        return
      }

      self.appleResolve = resolve
      self.appleReject = reject
      self.appleHasResolved = false

      let provider = ASAuthorizationAppleIDProvider()
      let request = provider.createRequest()
      request.requestedScopes = [.fullName, .email]

      let controller = ASAuthorizationController(authorizationRequests: [request])
      controller.delegate = self
      controller.presentationContextProvider = self
      self.appleAuthController = controller
      controller.performRequests()
    }
  }

  private static func extractEmailFromJWT(_ jwt: String) -> String {
    let parts = jwt.split(separator: ".")
    guard parts.count >= 2 else { return "" }
    var base64 = String(parts[1])
      .replacingOccurrences(of: "-", with: "+")
      .replacingOccurrences(of: "_", with: "/")
    let remainder = base64.count % 4
    if remainder > 0 {
      base64 += String(repeating: "=", count: 4 - remainder)
    }
    guard let data = Data(base64Encoded: base64),
          let obj = try? JSONSerialization.jsonObject(with: data, options: []) as? [String: Any],
          let email = obj["email"] as? String else {
      return ""
    }
    return email
  }

  func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      guard let cred = authorization.credential as? ASAuthorizationAppleIDCredential else {
        self.rejectApple("APPLE_AUTH_INVALID", "Unexpected Apple credential type", nil)
        return
      }
      let user = cred.user
      let identityToken = cred.identityToken.flatMap { String(data: $0, encoding: .utf8) } ?? ""
      let authorizationCode = cred.authorizationCode.flatMap { String(data: $0, encoding: .utf8) } ?? ""

      let defaults = UserDefaults.standard
      let emailKey = "IDAppleAuth_email_\(user)"
      let nameKey = "IDAppleAuth_name_\(user)"

      var email = (cred.email ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      if email.isEmpty && !identityToken.isEmpty {
        email = Self.extractEmailFromJWT(identityToken)
      }
      if email.isEmpty {
        email = defaults.string(forKey: emailKey) ?? ""
      } else {
        defaults.set(email, forKey: emailKey)
      }

      var fullName = ""
      if let fn = cred.fullName {
        let formatter = PersonNameComponentsFormatter()
        fullName = formatter.string(from: fn).trimmingCharacters(in: .whitespacesAndNewlines)
      }
      if fullName.isEmpty {
        fullName = defaults.string(forKey: nameKey) ?? ""
      } else {
        defaults.set(fullName, forKey: nameKey)
      }
      defaults.synchronize()

      let res: [String: Any] = [
        "user": user,
        "email": email,
        "fullName": fullName,
        "identityToken": identityToken,
        "authorizationCode": authorizationCode
      ]
      self.resolveApple(res)
    }
  }

  func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      let nsErr = error as NSError
      if nsErr.domain == ASAuthorizationError.errorDomain && nsErr.code == ASAuthorizationError.canceled.rawValue {
        self.rejectApple("APPLE_AUTH_CANCELLED", "User cancelled Sign in with Apple", error)
      } else {
        let detail = "[\(nsErr.domain) (\(nsErr.code))] \(nsErr.localizedDescription)"
        self.rejectApple("APPLE_AUTH_ERROR", detail, error)
      }
    }
  }
}
