import Foundation
import UIKit
import AuthenticationServices

@objc(IDNativeAuthHelper)
@objcMembers
final class IDNativeAuthHelper: NSObject, ASWebAuthenticationPresentationContextProviding, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
  @objc static let shared = IDNativeAuthHelper()

  private var webSession: ASWebAuthenticationSession?
  private var appleController: ASAuthorizationController?
  private var appleResolve: (([String: Any]) -> Void)?
  private var appleReject: ((String, String, Error?) -> Void)?

  private func activeWindow() -> UIWindow {
    for scene in UIApplication.shared.connectedScenes {
      if let ws = scene as? UIWindowScene {
        if let key = ws.windows.first(where: { $0.isKeyWindow }) {
          return key
        }
        if let first = ws.windows.first {
          return first
        }
      }
    }
    return UIWindow()
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    return activeWindow()
  }

  func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
    return activeWindow()
  }

  @objc func startGoogleAuthSession(
    _ authURLString: String,
    callbackScheme: String,
    resolve: @escaping ([String: Any]) -> Void,
    reject: @escaping (String, String, Error?) -> Void
  ) {
    DispatchQueue.main.async {
      guard let url = URL(string: authURLString) else {
        reject("INVALID_URL", "Invalid Google OAuth URL", nil)
        return
      }
      let scheme = callbackScheme.isEmpty ? "idmusic" : callbackScheme
      let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] callbackURL, error in
        self?.webSession = nil
        if let err = error as NSError? {
          if err.domain == ASWebAuthenticationSessionErrorDomain && err.code == ASWebAuthenticationSessionError.canceledLogin.rawValue {
            reject("GOOGLE_AUTH_CANCELLED", "User cancelled Google sign-in", err)
          } else {
            reject("GOOGLE_AUTH_ERROR", err.localizedDescription, err)
          }
          return
        }
        guard let cb = callbackURL else {
          reject("GOOGLE_AUTH_EMPTY", "No callback URL returned", nil)
          return
        }
        resolve(["url": cb.absoluteString])
      }
      session.presentationContextProvider = self
      session.prefersEphemeralWebBrowserSession = false
      self.webSession = session
      if !session.start() {
        self.webSession = nil
        reject("GOOGLE_AUTH_START_FAILED", "Failed to start ASWebAuthenticationSession", nil)
      }
    }
  }

  @objc func signInWithApple(
    _ resolve: @escaping ([String: Any]) -> Void,
    reject: @escaping (String, String, Error?) -> Void
  ) {
    DispatchQueue.main.async {
      if self.appleReject != nil {
        self.appleReject?("APPLE_AUTH_REPLACED", "Cancelled by newer request", nil)
        self.appleResolve = nil
        self.appleReject = nil
      }
      self.appleResolve = resolve
      self.appleReject = reject

      let provider = ASAuthorizationAppleIDProvider()
      let request = provider.createRequest()
      request.requestedScopes = [.fullName, .email]

      let controller = ASAuthorizationController(authorizationRequests: [request])
      controller.delegate = self
      controller.presentationContextProvider = self
      self.appleController = controller
      controller.performRequests()
    }
  }

  func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
    guard let cred = authorization.credential as? ASAuthorizationAppleIDCredential else {
      appleReject?("APPLE_AUTH_INVALID", "Unexpected Apple credential type", nil)
      appleResolve = nil
      appleReject = nil
      return
    }
    let user = cred.user
    let email = cred.email ?? ""
    var fullName = ""
    if let fn = cred.fullName {
      let formatter = PersonNameComponentsFormatter()
      fullName = formatter.string(from: fn).trimmingCharacters(in: .whitespacesAndNewlines)
    }
    let identityToken = cred.identityToken.flatMap { String(data: $0, encoding: .utf8) } ?? ""
    let authorizationCode = cred.authorizationCode.flatMap { String(data: $0, encoding: .utf8) } ?? ""

    let res: [String: Any] = [
      "user": user,
      "email": email,
      "fullName": fullName,
      "identityToken": identityToken,
      "authorizationCode": authorizationCode
    ]
    appleController = nil
    appleResolve?(res)
    appleResolve = nil
    appleReject = nil
  }

  func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
    let nsErr = error as NSError
    if nsErr.domain == ASAuthorizationError.errorDomain && nsErr.code == ASAuthorizationError.canceled.rawValue {
      appleReject?("APPLE_AUTH_CANCELLED", "User cancelled Sign in with Apple", error)
    } else {
      appleReject?("APPLE_AUTH_ERROR", error.localizedDescription, error)
    }
    appleController = nil
    appleResolve = nil
    appleReject = nil
  }
}
