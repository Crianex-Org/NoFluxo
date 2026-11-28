import AuthenticationServices
import Flutter
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let portalIntegrations = PortalIntegrations()
  private let portalPush = PortalBackgroundPush()
  private let oauth = OAuthBrowserSession()

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    let channel = FlutterMethodChannel(
      name: "br.unb.nofluxo/portal_integrations",
      binaryMessenger: engineBridge.applicationRegistrar.messenger()
    )
    channel.setMethodCallHandler(portalIntegrations.handle)
    portalPush.attach(to: engineBridge.applicationRegistrar.messenger())
    let oauthChannel = FlutterMethodChannel(
      name: "br.unb.nofluxo/oauth",
      binaryMessenger: engineBridge.applicationRegistrar.messenger()
    )
    oauthChannel.setMethodCallHandler(oauth.handle)
  }

  override func application(
    _ application: UIApplication,
    didReceiveRemoteNotification userInfo: [AnyHashable: Any],
    fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
  ) {
    guard userInfo["type"] as? String == "portal_refresh" else {
      super.application(
        application,
        didReceiveRemoteNotification: userInfo,
        fetchCompletionHandler: completionHandler
      )
      return
    }
    guard let aps = userInfo["aps"] as? [String: Any],
          (aps["content-available"] as? NSNumber)?.intValue == 1,
          aps["alert"] == nil, aps["sound"] == nil, aps["badge"] == nil,
          let version = userInfo["v"] as? String,
          let requestedAt = userInfo["requested_at"] as? String else {
      completionHandler(.noData)
      return
    }
    portalPush.receive(
      ["type": "portal_refresh", "v": version, "requested_at": requestedAt],
      completion: completionHandler
    )
  }
}

private final class OAuthBrowserSession {
  private var presentation: Presentation?
  private var session: ASWebAuthenticationSession?

  func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    guard call.method == "authenticate" else {
      result(FlutterMethodNotImplemented)
      return
    }
    guard session == nil,
          let rawURL = call.arguments as? String,
          let url = URL(string: rawURL), url.scheme == "https",
          let window = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive })?.keyWindow else {
      result(FlutterError(code: "oauth_unavailable", message: nil, details: nil))
      return
    }

    let presentation = Presentation(window: window)
    let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "nofluxo") {
      [weak self, weak presentation] callback, error in
      DispatchQueue.main.async {
        guard let self, let presentation, self.presentation === presentation else { return }
        self.session = nil
        self.presentation = nil
        if let callback {
          result(callback.absoluteString)
        } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
          result(nil)
        } else {
          result(FlutterError(code: "oauth_browser_failed", message: nil, details: nil))
        }
      }
    }
    session.presentationContextProvider = presentation
    self.presentation = presentation
    self.session = session
    if !session.start() {
      self.session = nil
      self.presentation = nil
      result(FlutterError(code: "oauth_start_failed", message: nil, details: nil))
    }
  }

  private final class Presentation: NSObject, ASWebAuthenticationPresentationContextProviding {
    private let window: UIWindow

    init(window: UIWindow) {
      self.window = window
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
      window
    }
  }
}

private final class PortalBackgroundPush {
  private var channel: FlutterMethodChannel?
  private var ready = false
  private var pending: (
    id: UUID, signal: [String: String], receivedAt: TimeInterval,
    completion: (UIBackgroundFetchResult) -> Void
  )?

  func attach(to messenger: FlutterBinaryMessenger) {
    let input = FlutterMethodChannel(
      name: "br.unb.nofluxo/portal_work", binaryMessenger: messenger
    )
    channel = input
    input.setMethodCallHandler { [weak self] call, result in
      guard call.method == "ready" else {
        result(FlutterMethodNotImplemented)
        return
      }
      self?.ready = true
      result(nil)
      self?.send()
      let options = call.arguments as? [String: Any]
      if options?["register_for_remote_notifications"] as? Bool == true {
        UIApplication.shared.registerForRemoteNotifications()
      }
    }
  }

  func receive(
    _ signal: [String: String],
    completion: @escaping (UIBackgroundFetchResult) -> Void
  ) {
    guard pending == nil else {
      completion(.noData)
      return
    }
    let id = UUID()
    pending = (id, signal, ProcessInfo.processInfo.systemUptime, completion)
    DispatchQueue.main.asyncAfter(deadline: .now() + 26) { [weak self] in
      self?.finish(id, .noData)
    }
    send()
  }

  private func send() {
    guard ready, let pending, let channel else { return }
    let elapsed = ProcessInfo.processInfo.systemUptime - pending.receivedAt
    let remaining = min(22, 24 - elapsed)
    guard remaining >= 1 else {
      finish(pending.id, .noData)
      return
    }
    var arguments = pending.signal
    arguments["budget_ms"] = String(Int(remaining * 1000))
    channel.invokeMethod("refresh", arguments: arguments) { [weak self] result in
      self?.finish(pending.id, result as? Bool == true ? .newData : .noData)
    }
  }

  private func finish(_ id: UUID, _ outcome: UIBackgroundFetchResult) {
    guard let pending, pending.id == id else { return }
    self.pending = nil
    pending.completion(outcome)
  }
}

private final class PortalIntegrations {
  private let work = DispatchQueue(label: "br.unb.nofluxo.portal-integrations")
  private let files = FileManager.default
  private var leases: [Int: UIBackgroundTaskIdentifier] = [:]
  private var nextLease = 0

  func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    let arguments = call.arguments as? [String: Any]
    if call.method == "beginTest" {
      nextLease += 1
      let lease = nextLease
      let task = UIApplication.shared.beginBackgroundTask(withName: "NoFluxo Portal Test") {
        [weak self] in self?.endTest(lease)
      }
      guard task != .invalid else {
        result(nil)
        return
      }
      leases[lease] = task
      result(lease)
      return
    }
    if call.method == "endTest" {
      if let lease = arguments?["id"] as? Int { endTest(lease) }
      result(nil)
      return
    }
    guard ["has", "read", "save", "remove", "readSnapshot", "writeSnapshot", "removeSnapshot"].contains(call.method) else {
      result(FlutterMethodNotImplemented)
      return
    }
    guard let id = arguments?["id"] as? String,
          id.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil else {
      result(FlutterError(code: "invalid_slot", message: nil, details: nil))
      return
    }

    work.async {
      do {
        let value = try self.perform(call.method, id: id, arguments: arguments)
        DispatchQueue.main.async { result(value) }
      } catch {
        DispatchQueue.main.async {
          result(FlutterError(code: "local_storage", message: nil, details: nil))
        }
      }
    }
  }

  private func endTest(_ lease: Int) {
    if let task = leases.removeValue(forKey: lease) {
      UIApplication.shared.endBackgroundTask(task)
    }
  }

  private func perform(_ method: String, id: String, arguments: [String: Any]?) throws -> Any? {
    let folder = method.hasSuffix("Snapshot") ? "PortalSnapshots" : "PortalCredentials"
    var directory = try files.url(
      for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: false
    ).appendingPathComponent(folder, isDirectory: true)
    let file = directory.appendingPathComponent(id)
    switch method {
    case "has":
      return files.fileExists(atPath: file.path)
    case "read":
      guard files.fileExists(atPath: file.path) else { return nil }
      return try JSONSerialization.jsonObject(with: Data(contentsOf: file))
    case "save":
      guard let username = arguments?["username"] as? String, !username.isEmpty,
            let password = arguments?["password"] as? String, !password.isEmpty else {
        throw CocoaError(.fileWriteInvalidFileName)
      }
      try files.createDirectory(
        at: directory, withIntermediateDirectories: true,
        attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
      )
      var flags = URLResourceValues()
      flags.isExcludedFromBackup = true
      try directory.setResourceValues(flags)
      let data = try JSONSerialization.data(withJSONObject: [
        "username": username, "password": password
      ])
      try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
      return nil
    case "readSnapshot":
      guard files.fileExists(atPath: file.path) else { return nil }
      return try String(contentsOf: file, encoding: .utf8)
    case "writeSnapshot":
      guard let payload = arguments?["payload"] as? String, !payload.isEmpty,
            payload.utf8.count <= 2_000_000 else {
        throw CocoaError(.fileWriteInvalidFileName)
      }
      try files.createDirectory(
        at: directory, withIntermediateDirectories: true,
        attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
      )
      var flags = URLResourceValues()
      flags.isExcludedFromBackup = true
      try directory.setResourceValues(flags)
      try Data(payload.utf8).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
      return nil
    case "remove", "removeSnapshot":
      if files.fileExists(atPath: file.path) { try files.removeItem(at: file) }
      return nil
    default:
      return nil
    }
  }
}
