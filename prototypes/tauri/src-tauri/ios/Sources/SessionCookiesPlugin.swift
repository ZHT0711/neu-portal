import Foundation
import Security
import UIKit
import WebKit
import Tauri

private struct SessionWriteArgs: Decodable {
  let session: String
}

private final class SessionLoginController: UIViewController {
  let webView: WKWebView
  let close: UIButton
  private let back = UIButton(type: .system)
  private let forward = UIButton(type: .system)
  private let reload = UIButton(type: .system)
  private let more = UIButton(type: .system)
  private var desktopMode = false
  private let progress = UIProgressView(progressViewStyle: .default)
  private let status = UILabel()
  private var observations: [NSKeyValueObservation] = []
  var canOpenExternally: ((URL) -> Bool)?
  var onClose: (() -> Void)?

  init(webView: WKWebView, close: UIButton) {
    self.webView = webView
    self.close = close
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) { nil }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    back.setTitle("‹", for: .normal)
    forward.setTitle("›", for: .normal)
    reload.setTitle("↻", for: .normal)
    back.isEnabled = false
    forward.isEnabled = false
    close.addTarget(self, action: #selector(closeTapped), for: .touchUpInside)
    back.addTarget(self, action: #selector(backTapped), for: .touchUpInside)
    forward.addTarget(self, action: #selector(forwardTapped), for: .touchUpInside)
    reload.addTarget(self, action: #selector(reloadTapped), for: .touchUpInside)
    more.setTitle("⋯", for: .normal)
    more.accessibilityLabel = "浏览器工具"
    more.addTarget(self, action: #selector(moreTapped), for: .touchUpInside)
    let controls = UIStackView(arrangedSubviews: [close, back, forward, reload] + (canOpenExternally == nil ? [] : [more]))
    controls.axis = .horizontal
    controls.spacing = 8
    controls.distribution = .fill
    close.setContentHuggingPriority(.defaultLow, for: .horizontal)
    back.setContentHuggingPriority(.required, for: .horizontal)
    forward.setContentHuggingPriority(.required, for: .horizontal)
    reload.setContentHuggingPriority(.required, for: .horizontal)
    more.setContentHuggingPriority(.required, for: .horizontal)
    controls.translatesAutoresizingMaskIntoConstraints = false
    webView.translatesAutoresizingMaskIntoConstraints = false
    progress.translatesAutoresizingMaskIntoConstraints = false
    status.translatesAutoresizingMaskIntoConstraints = false
    status.numberOfLines = 0
    status.font = .preferredFont(forTextStyle: .footnote)
    status.textColor = .systemRed
    status.isHidden = true
    status.accessibilityIdentifier = "browser-load-error"
    progress.accessibilityLabel = "网页加载进度"
    view.addSubview(controls)
    view.addSubview(progress)
    view.addSubview(status)
    view.addSubview(webView)
    observations = [
      webView.observe(\.estimatedProgress, options: [.initial, .new]) { [weak self] view, _ in
        self?.progress.progress = Float(view.estimatedProgress)
      },
      webView.observe(\.isLoading, options: [.initial, .new]) { [weak self] view, _ in
        self?.progress.isHidden = !view.isLoading
        self?.updateNavigation()
      },
    ]
    NSLayoutConstraint.activate([
      controls.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 8),
      controls.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
      controls.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
      controls.heightAnchor.constraint(equalToConstant: 44),
      progress.topAnchor.constraint(equalTo: controls.bottomAnchor, constant: 4),
      progress.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      progress.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      status.topAnchor.constraint(equalTo: progress.bottomAnchor, constant: 4),
      status.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
      status.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
      webView.topAnchor.constraint(equalTo: status.bottomAnchor, constant: 4),
      webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
    ])
  }

  func updateNavigation() {
    back.isEnabled = webView.canGoBack
    forward.isEnabled = webView.canGoForward
  }

  func showError(_ message: String?) {
    status.text = message.map { "\($0) · 点击 ↻ 重试" }
    status.isHidden = message == nil
    if message != nil { progress.isHidden = true }
  }

  func stopMediaCapture() {
    if #available(iOS 15.0, *) {
      webView.setCameraCaptureState(.none, completionHandler: nil)
      webView.setMicrophoneCaptureState(.none, completionHandler: nil)
    }
  }

  @objc private func closeTapped() {
    stopMediaCapture()
    dismiss(animated: true) { self.onClose?() }
  }

  @objc private func backTapped() { if webView.canGoBack { webView.goBack() } }
  @objc private func forwardTapped() { if webView.canGoForward { webView.goForward() } }
  @objc private func reloadTapped() { webView.reload() }

  @objc private func moreTapped() {
    guard let allowed = canOpenExternally, let url = webView.url, allowed(url) else { return }
    let menu = UIAlertController(title: "浏览器工具", message: nil, preferredStyle: .actionSheet)
    menu.addAction(UIAlertAction(title: desktopMode ? "恢复手机版网站" : "请求桌面版网站", style: .default) { [weak self] _ in
      guard let self = self else { return }
      self.desktopMode.toggle()
      self.webView.customUserAgent = self.desktopMode
        ? "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15" : nil
      self.webView.reload()
    })
    menu.addAction(UIAlertAction(title: "复制链接", style: .default) { [weak self] _ in
      guard let target = self?.webView.url, allowed(target) else { return }
      UIPasteboard.general.url = target
    })
    menu.addAction(UIAlertAction(title: "用系统浏览器打开", style: .default) { [weak self] _ in
      guard let target = self?.webView.url, allowed(target) else { return }
      UIApplication.shared.open(target, options: [:]) { [weak self] success in
        guard !success, let self = self else { return }
        let alert = UIAlertController(title: "无法打开系统浏览器", message: nil, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "好", style: .default))
        self.present(alert, animated: true)
      }
    })
    menu.addAction(UIAlertAction(title: "取消", style: .cancel))
    menu.popoverPresentationController?.sourceView = more
    menu.popoverPresentationController?.sourceRect = more.bounds
    present(menu, animated: true)
  }
}

@objc public final class SessionCookiesPlugin: Plugin, WKNavigationDelegate, WKUIDelegate {
  private var loginWebView: WKWebView?
  private var loginController: SessionLoginController?
  private var serviceWebView: WKWebView?
  private var serviceController: SessionLoginController?
  private let keychainService = Bundle.main.bundleIdentifier ?? "cn.neu.portal.desktop"
  private let keychainAccount = "encrypted-session-v1"

  public override func load(webview: WKWebView) {
    if ProcessInfo.processInfo.environment["NEU_IOS_STARTUP_DIAGNOSTICS"] == "1" {
      recordStartup(webview: webview, remaining: 30)
    }
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: keychainAccount,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    guard status == errSecSuccess else { return }
    guard var data = result as? Data, data.count <= 1_048_576 else { return }
    defer { data.resetBytes(in: 0..<data.count) }
    guard let session = String(data: data, encoding: .utf8),
          let sessionData = session.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: sessionData) as? [String: Any],
          let cookies = object["cookies"] as? [[String: Any]] else { return }
    setCookies(cookies.compactMap(makeCookie), in: webview.configuration.websiteDataStore.httpCookieStore) {}
  }

  // Opt-in, fixed diagnostics for the disposable simulator. No page content or
  // credentials are recorded, and callers cannot provide a script.
  private func recordStartup(webview: WKWebView, remaining: Int) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self, weak webview] in
      guard let self = self, let webview = webview else { return }
      webview.evaluateJavaScript("""
        ({ ready: document.readyState === 'complete' && !!document.querySelector('.app-shell .main-content h1') && !!document.querySelector('.topbar input'),
           documentState: document.readyState, appChildren: document.getElementById('app')?.childElementCount || 0,
           mainPresent: !!document.querySelector('.main-content'), protocol: location.protocol })
        """) { value, error in
          var report = value as? [String: Any] ?? [:]
          report["ready"] = (report["ready"] as? Bool ?? false) && error == nil
          report["evaluationError"] = error != nil
          report["attempt"] = 31 - remaining
          if let data = try? JSONSerialization.data(withJSONObject: report, options: [.sortedKeys]) {
            let path = FileManager.default.temporaryDirectory.appendingPathComponent("neu-startup-diagnostics.json")
            try? data.write(to: path, options: .atomic)
          }
          if report["ready"] as? Bool != true && remaining > 1 {
            self.recordStartup(webview: webview, remaining: remaining - 1)
          }
      }
    }
  }

  @objc public func systemAccent(_ invoke: Invoke) {
    DispatchQueue.main.async {
      let color = (invoke.presentingViewController()?.view.tintColor ?? .systemBlue)
        .resolvedColor(with: UITraitCollection.current)
      var red: CGFloat = 0
      var green: CGFloat = 0
      var blue: CGFloat = 0
      guard color.getRed(&red, green: &green, blue: &blue, alpha: nil) else {
        invoke.resolve(["accent": "#3553A2"] as [String: Any?])
        return
      }
      let hex = String(format: "#%02X%02X%02X", Int(red * 255), Int(green * 255), Int(blue * 255))
      invoke.resolve(["accent": hex] as [String: Any?])
    }
  }

  @objc public func openLogin(_ invoke: Invoke) {
    do {
      let args = try invoke.getArgs()
      guard let urlString = args["url"] as? String,
            let url = URL(string: urlString), isTrustedLoginURL(url) else {
        invoke.reject("认证地址不受信任")
        return
      }
      DispatchQueue.main.async {
        guard let presenter = invoke.presentingViewController() else {
          invoke.reject("认证窗口已关闭")
          return
        }
        self.loginController?.stopMediaCapture()
        self.loginWebView?.stopLoading()
        let webView = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        webView.navigationDelegate = self
        webView.uiDelegate = self
        let controller = SessionLoginController(webView: webView, close: UIButton(type: .system))
        controller.close.setTitle("完成并返回应用", for: .normal)
        controller.modalPresentationStyle = .fullScreen
        self.loginWebView = webView
        self.loginController = controller
        presenter.present(controller, animated: true) {
          webView.load(URLRequest(url: url))
          invoke.resolve()
        }
      }
    } catch {
      invoke.reject("无法打开学校认证页")
    }
  }

  @objc public func openService(_ invoke: Invoke) {
    do {
      let args = try invoke.getArgs()
      guard let urlString = args["url"] as? String,
            let url = URL(string: urlString), Self.isAllowedServiceURL(url) else {
        invoke.reject("该服务地址不受信任"); return
      }
      let title = args["name"] as? String ?? "校园服务"
      DispatchQueue.main.async {
        guard let presenter = invoke.presentingViewController() else { invoke.reject("服务窗口已关闭"); return }
        self.serviceController?.stopMediaCapture()
        self.serviceWebView?.stopLoading()
        self.serviceController?.dismiss(animated: false)
        let webView = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        webView.navigationDelegate = self
        webView.uiDelegate = self
        let close = UIButton(type: .system)
        let controller = SessionLoginController(webView: webView, close: close)
        controller.canOpenExternally = Self.isAllowedServiceURL
        controller.modalPresentationStyle = .fullScreen
        // Keep the authenticated document available after returning to the app
        // for fixed-script sync. Replacement/closeService releases the view.
        close.setTitle("返回智慧东大 · \(title)", for: .normal)
        self.serviceWebView = webView; self.serviceController = controller
        presenter.present(controller, animated: true) { webView.load(URLRequest(url: url)); invoke.resolve() }
      }
    } catch { invoke.reject("无法打开校园服务页面") }
  }

  @objc public func serviceInfo(_ invoke: Invoke) {
    DispatchQueue.main.async {
      guard let url = self.serviceWebView?.url, Self.isAllowedServiceURL(url) else {
        invoke.reject("业务窗口已关闭或地址不受信任"); return
      }
      invoke.resolve(["url": url.absoluteString] as [String: Any?])
    }
  }

  @objc public func evaluateService(_ invoke: Invoke) {
    do {
      let args = try invoke.getArgs()
      guard let script = args["script"] as? String,
            !script.isEmpty, script.utf8.count <= 17 * 1024 * 1024 else {
        invoke.reject("固定采集脚本尺寸异常"); return
      }
      DispatchQueue.main.async {
        guard let view = self.serviceWebView, let url = view.url,
              Self.isAllowedServiceURL(url) else {
          invoke.reject("业务窗口已关闭或地址不受信任"); return
        }
        view.evaluateJavaScript(script) { value, error in
          guard self.serviceWebView === view, error == nil else {
            invoke.reject("业务窗口已替换或采集脚本执行失败"); return
          }
          guard let data = try? JSONSerialization.data(withJSONObject: value ?? NSNull(), options: [.fragmentsAllowed]),
                data.count <= 8 * 1024 * 1024 + 4096,
                let raw = String(data: data, encoding: .utf8) else {
            invoke.reject("网页返回格式异常或超过同步上限"); return
          }
          invoke.resolve(["value": raw] as [String: Any?])
        }
      }
    } catch { invoke.reject("无法执行固定采集脚本") }
  }

  @objc public func closeService(_ invoke: Invoke) {
    DispatchQueue.main.async { self.serviceController?.stopMediaCapture(); self.serviceWebView?.stopLoading(); self.serviceController?.dismiss(animated: true); self.serviceController = nil; self.serviceWebView = nil; invoke.resolve() }
  }

  @objc public func readCookies(_ invoke: Invoke) {
    guard let webView = serviceWebView ?? loginWebView ?? contextualWebView(invoke) else {
      invoke.reject("认证 WebView 不可用")
      return
    }
    webView.configuration.websiteDataStore.httpCookieStore.getAllCookies { cookies in
      let records = cookies.filter { Self.allowedDomain($0.domain) }.compactMap(Self.record)
      invoke.resolve(["cookies": records] as [String: Any?])
    }
  }

  @objc public func restoreCookies(_ invoke: Invoke) {
    do {
      let payload = try JSONSerialization.jsonObject(with: Data(invoke.getRawArgs().utf8)) as? [String: Any]
      let records = payload?["cookies"] as? [[String: Any]] ?? []
      let cookies = records.compactMap(makeCookie)
      guard let webView = contextualWebView(invoke) else {
        invoke.reject("本地 WebView 不可用")
        return
      }
      setCookies(cookies, in: webView.configuration.websiteDataStore.httpCookieStore) {
        invoke.resolve()
      }
    } catch {
      invoke.reject("无法恢复校园 Cookie")
    }
  }

  @objc public func clearCookies(_ invoke: Invoke) {
    DispatchQueue.main.async {
      // All app service/login WebViews use the default store. Clear Cookies
      // that webpages acquired even if Rust never captured them into a snapshot.
      let store = WKWebsiteDataStore.default().httpCookieStore
      store.getAllCookies { current in
        let group = DispatchGroup()
        for cookie in current {
          group.enter()
          store.delete(cookie) { group.leave() }
        }
        group.notify(queue: .main) { invoke.resolve() }
      }
    }
  }

  @objc public func writeSession(_ invoke: Invoke) {
    do {
      let args = try JSONDecoder().decode(SessionWriteArgs.self, from: Data(invoke.getRawArgs().utf8))
      guard !args.session.isEmpty, args.session.utf8.count <= 1_048_576,
            let data = args.session.data(using: .utf8) else {
        invoke.reject("设备会话数据超出安全上限")
        return
      }
      let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: keychainService,
        kSecAttrAccount as String: keychainAccount,
      ]
      var item = query
      item[kSecValueData as String] = data
      item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
      var update = item
      update.removeValue(forKey: kSecClass as String)
      update.removeValue(forKey: kSecAttrService as String)
      update.removeValue(forKey: kSecAttrAccount as String)
      let status = SecItemUpdate(query as CFDictionary, update as CFDictionary)
      let saved = status == errSecItemNotFound ? SecItemAdd(item as CFDictionary, nil) : status
      guard saved == errSecSuccess else {
        invoke.reject("iOS Keychain 加密保存失败")
        return
      }
      invoke.resolve()
    } catch {
      invoke.reject("iOS Keychain 加密保存失败")
    }
  }

  @objc public func readSession(_ invoke: Invoke) {
    do {
      guard let session = try readEncryptedSession() else {
        invoke.resolve(["session": Optional<String>.none] as [String: Any?])
        return
      }
      invoke.resolve(["session": session] as [String: Any?])
    } catch {
      invoke.reject("无法读取设备加密会话")
    }
  }

  @objc public func clearSession(_ invoke: Invoke) {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: keychainAccount,
    ]
    let status = SecItemDelete(query as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else {
      invoke.reject("无法清除 iOS Keychain 会话")
      return
    }
    invoke.resolve()
  }

  @objc public func closeLogin(_ invoke: Invoke) {
    DispatchQueue.main.async {
      self.loginController?.stopMediaCapture()
      self.loginWebView?.stopLoading()
      self.loginController?.dismiss(animated: true)
      self.loginController = nil
      self.loginWebView = nil
      invoke.resolve()
    }
  }

  private func controller(for webView: WKWebView) -> SessionLoginController? {
    if webView === serviceWebView { return serviceController }
    if webView === loginWebView { return loginController }
    return nil
  }

  public func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    controller(for: webView)?.showError(nil)
  }

  public func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    if (error as NSError).code != NSURLErrorCancelled { controller(for: webView)?.showError("网页加载失败") }
  }

  public func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    if (error as NSError).code != NSURLErrorCancelled { controller(for: webView)?.showError("网页加载失败") }
  }

  public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    controller(for: webView)?.showError("网页进程已退出")
  }

  public func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                      decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    if navigationResponse.isForMainFrame, let response = navigationResponse.response as? HTTPURLResponse, response.statusCode >= 400 {
      controller(for: webView)?.showError("网页返回 HTTP \(response.statusCode)")
    }
    decisionHandler(.allow)
  }

  @available(iOS 15.0, *)
  public func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                      initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                      decisionHandler: @escaping (WKPermissionDecision) -> Void) {
    // WebKit presents the site's permission prompt and then asks for system
    // camera/microphone access. Never grant based solely on app-level consent.
    guard let url = webView.url, url.scheme == "https", url.user == nil, url.password == nil,
          url.port == nil || url.port == 443,
          origin.protocol == "https", origin.host.lowercased() == url.host?.lowercased(),
          origin.port == 0 || origin.port == 443,
          frame.securityOrigin.protocol == origin.protocol,
          frame.securityOrigin.host.lowercased() == origin.host.lowercased(),
          frame.securityOrigin.port == origin.port,
          let controller = controller(for: webView), controller.viewIfLoaded?.window != nil,
          (webView === loginWebView ? Self.isTrustedPortalURL(url) : webView === serviceWebView && Self.isAllowedServiceURL(url)) else {
      decisionHandler(.deny)
      return
    }
    decisionHandler(.prompt)
  }

  public func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                      for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    guard navigationAction.targetFrame == nil, let url = navigationAction.request.url else { return nil }
    let allowed = webView === loginWebView ? Self.isTrustedPortalURL(url)
      : webView === serviceWebView && Self.isAllowedServiceURL(url)
    if allowed { webView.load(navigationAction.request) }
    return nil
  }

  public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    if webView === serviceWebView { serviceController?.updateNavigation() }
    if webView === loginWebView { loginController?.updateNavigation() }
  }

  public func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                      decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let url = navigationAction.request.url else {
      decisionHandler(.cancel)
      return
    }
    let allowed = webView === loginWebView ? Self.isTrustedPortalURL(url)
      : webView === serviceWebView && Self.isAllowedServiceURL(url)
    decisionHandler(allowed ? .allow : .cancel)
  }

  private func contextualWebView(_ invoke: Invoke) -> WKWebView? {
    guard let controller = invoke.viewController else { return nil }
    return Self.findWebView(in: controller.view)
  }

  private static func findWebView(in view: UIView) -> WKWebView? {
    if let webView = view as? WKWebView { return webView }
    for child in view.subviews {
      if let found = findWebView(in: child) { return found }
    }
    return nil
  }

  private func readEncryptedSession() throws -> String? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: keychainAccount,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, var data = result as? Data,
          data.count <= 1_048_576 else {
      throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
    }
    defer { data.resetBytes(in: 0..<data.count) }
    guard let session = String(data: data, encoding: .utf8) else {
      throw NSError(domain: "SessionCookiesPlugin", code: -1)
    }
    return session
  }

  private func setCookies(_ cookies: [HTTPCookie], in store: WKHTTPCookieStore, completion: @escaping () -> Void) {
    let group = DispatchGroup()
    for cookie in cookies {
      group.enter()
      store.setCookie(cookie) { group.leave() }
    }
    group.notify(queue: .main, execute: completion)
  }

  private func makeCookie(_ record: [String: Any]) -> HTTPCookie? {
    guard let name = record["name"] as? String,
          let value = record["value"] as? String,
          let rawDomain = record["domain"] as? String,
          let path = record["path"] as? String,
          let hostScope = record["host_scope"] as? String,
          Self.allowedDomain(rawDomain), Self.allowedDomain(hostScope),
          rawDomain.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased() ==
            hostScope.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased(),
          name.utf8.count <= 256, !name.isEmpty,
          name.utf8.allSatisfy({ $0 < 128 && (CharacterSet.alphanumerics.contains(UnicodeScalar($0)) || "!#$%&'*+-.^_`|~".utf8.contains($0)) }),
          value.utf8.count <= 16_384, !value.contains(";"),
          !value.contains("\r"), !value.contains("\n"), path.hasPrefix("/"),
          !path.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains) else { return nil }
    var properties: [HTTPCookiePropertyKey: Any] = [
      .name: name,
      .value: value,
      .domain: rawDomain,
      .path: path,
      HTTPCookiePropertyKey(rawValue: "HttpOnly"): (record["http_only"] as? Bool ?? false) ? "TRUE" : "FALSE",
      .secure: (record["secure"] as? Bool ?? false) ? "TRUE" : "FALSE",
    ]
    if let expiry = record["expires"] as? TimeInterval {
      properties[.expires] = Date(timeIntervalSince1970: expiry)
    }
    if let sameSite = record["same_site"] as? String {
      properties[HTTPCookiePropertyKey(rawValue: "SameSite")] = sameSite
    }
    return HTTPCookie(properties: properties)
  }

  private static func record(_ cookie: HTTPCookie) -> [String: Any] {
    [
      "name": cookie.name,
      "value": cookie.value,
      "domain": cookie.domain,
      "path": cookie.path,
      "secure": cookie.isSecure,
      "http_only": cookie.isHTTPOnly,
      "host_scope": cookie.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased(),
      "host_only": !cookie.domain.hasPrefix("."),
      "expires": cookie.expiresDate.map { $0.timeIntervalSince1970 } as Any? ?? NSNull(),
      "same_site": cookie.properties?[HTTPCookiePropertyKey(rawValue: "SameSite")] as? String as Any? ?? NSNull(),
    ]
  }

  private static func allowedDomain(_ raw: String) -> Bool {
    let domain = raw.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased()
    return domain == "neu.edu.cn" || domain.hasSuffix(".neu.edu.cn") ||
      domain == "icourse163.org" || domain.hasSuffix(".icourse163.org") ||
      domain == "chaoxing.com" || domain.hasSuffix(".chaoxing.com")
  }

  private static func isAllowedServiceURL(_ url: URL) -> Bool {
    guard let host = url.host?.lowercased(), url.user == nil, url.password == nil else { return false }
    if ["pass.neu.edu.cn", "personal.neu.edu.cn", "webvpn.neu.edu.cn"].contains(host), url.scheme != "https" { return false }
    let standardPort = (url.scheme == "https" && (url.port == nil || url.port == 443)) || (url.scheme == "http" && (url.port == nil || url.port == 80))
    let neu = host == "neu.edu.cn" || host.hasSuffix(".neu.edu.cn")
    let roots = ["icourse163.org", "chaoxing.com", "moe.gov.cn", "most.gov.cn", "nsfc.gov.cn", "scholar.edu.cn"]
    let approved = roots.contains { host == $0 || host.hasSuffix("." + $0) }
    let legacyPorts: [String: Int] = ["210.30.206.130": -1, "219.216.96.91": -1, "210.30.202.96": 8080, "219.216.96.64": -1, "210.30.202.99": -1, "210.30.206.223": 8088, "219.216.96.4": -1, "210.30.200.57": -1]
    let legacy = url.scheme == "http" && legacyPorts[host] == (url.port ?? -1)
    let gateway = host == "ipgw.neu.edu.cn" && url.scheme == "http" && url.port == 8800
    return standardPort && (neu || approved) || gateway || legacy
  }

  private static func isTrustedPortalURL(_ url: URL) -> Bool {
    guard url.scheme?.lowercased() == "https", url.port == nil || url.port == 443,
          url.user == nil, url.password == nil,
          let host = url.host?.lowercased() else { return false }
    return host == "neu.edu.cn" || host.hasSuffix(".neu.edu.cn")
  }

  private func isTrustedLoginURL(_ url: URL) -> Bool {
    url.scheme?.lowercased() == "https" && (url.port == nil || url.port == 443) &&
      url.host?.lowercased() == "pass.neu.edu.cn" && url.path == "/tpass/login" &&
      url.user == nil && url.password == nil
  }
}

@_cdecl("init_plugin_session_cookies")
public func initPluginSessionCookies() -> UnsafeMutableRawPointer {
  Unmanaged.passRetained(SessionCookiesPlugin()).toOpaque()
}
