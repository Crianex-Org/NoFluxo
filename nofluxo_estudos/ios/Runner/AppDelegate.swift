import Flutter
import UIKit
import AuthenticationServices

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  private var appleSessionChannel: FlutterMethodChannel?

  @objc private func appleCredentialRevoked(_ notification: Notification) {
    DispatchQueue.main.async { [weak self] in
      self?.appleSessionChannel?.invokeMethod("credentialRevoked", arguments: nil)
    }
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    if let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "NoFluxoAppleSession") {
      appleSessionChannel = FlutterMethodChannel(name: "com.crianex.nofluxoestudos/apple-session", binaryMessenger: registrar.messenger())
      NotificationCenter.default.addObserver(self, selector: #selector(appleCredentialRevoked(_:)), name: ASAuthorizationAppleIDProvider.credentialRevokedNotification, object: nil)
    }
  }
}
