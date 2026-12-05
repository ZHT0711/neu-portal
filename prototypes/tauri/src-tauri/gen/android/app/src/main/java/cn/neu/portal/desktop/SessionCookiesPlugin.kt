package cn.neu.portal.desktop

import android.app.Activity
import android.app.Dialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceResponse
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Button
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.Toast
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import org.json.JSONObject
import java.net.URI
import java.nio.ByteBuffer
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class ReadCookiesArgs {
  var urls: List<String> = emptyList()
}

@InvokeArg
class SessionArgs {
  var session: String = ""
}

@InvokeArg
class CookieListArgs {
  var cookies: List<Map<String, Any?>> = emptyList()
}

@TauriPlugin
class SessionCookiesPlugin(
  private val activity: Activity,
) : Plugin(activity) {
  private val ui = Handler(Looper.getMainLooper())
  private var loginDialog: Dialog? = null
  private var loginWebView: WebView? = null
  private var serviceDialog: Dialog? = null
  private var serviceWebView: WebView? = null
  private val loginPermissions = BrowserPermissions(activity, ::isTrustedPortalUrl)
  private val servicePermissions = BrowserPermissions(activity, ::isAllowedServiceUrl)
  private val toolbarHeight: Int get() = (48 * activity.resources.displayMetrics.density).toInt()

  private external fun initializeTls(context: android.content.Context)

  override fun load(webView: WebView) {
    initializeTls(activity.applicationContext)
    restorePersistedCookies()
  }

  @Command
  fun systemAccent(invoke: Invoke) {
    try {
      val colorId = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) activity.resources.getIdentifier("system_accent1_600", "color", "android") else 0
      val color = if (colorId != 0) activity.getColor(colorId) else Color.rgb(53, 83, 162)
      invoke.resolveObject(mapOf("accent" to String.format(java.util.Locale.ROOT, "#%06X", 0xFFFFFF and color)))
    } catch (_: Exception) {
      invoke.resolveObject(mapOf("accent" to "#3553A2"))
    }
  }

  @Command
  fun openLogin(invoke: Invoke) {
    val requested = invoke.getArgs().optString("url")
    if (!isTrustedLoginUrl(requested)) {
      invoke.reject("认证地址不受信任")
      return
    }
    ui.post {
      try {
        loginDialog?.dismiss()
        val webView =
          WebView(activity).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            webViewClient =
              object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                  view: WebView,
                  request: WebResourceRequest,
                ): Boolean = !isTrustedPortalUrl(request.url.toString())
                override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) { loginPermissions.cancel() }
              }
            webChromeClient = object : WebChromeClient() {
              override fun onPermissionRequest(request: PermissionRequest) {
                loginPermissions.media(this@apply, request) { loginWebView === this@apply && loginDialog?.isShowing == true }
              }
              override fun onPermissionRequestCanceled(request: PermissionRequest) { loginPermissions.cancel(request) }
            }
          }
        val close = Button(activity).apply { text = "完成并返回应用" }
        val layout =
          LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.WHITE)
            addView(close, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, toolbarHeight))
            addView(webView, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
          }
        val dialog =
          Dialog(activity).apply {
            setContentView(layout)
            window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setOnDismissListener {
              loginPermissions.cancel()
              if (loginWebView === webView) { loginWebView = null; loginDialog = null }
              layout.removeView(webView)
              webView.stopLoading()
              webView.destroy()
            }
          }
        close.setOnClickListener { dialog.dismiss() }
        loginWebView = webView
        loginDialog = dialog
        dialog.show()
        dialog.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        webView.loadUrl(requested)
        invoke.resolve()
      } catch (_: Exception) {
        invoke.reject("无法打开学校认证页")
      }
    }
  }

  @Command
  fun openService(invoke: Invoke) {
    val url = invoke.getArgs().optString("url")
    val title = invoke.getArgs().optString("name", "校园服务")
    if (!isAllowedServiceUrl(url)) { invoke.reject("该服务地址不受信任"); return }
    ui.post {
      try {
        serviceDialog?.dismiss()
        val webView = WebView(activity).apply {
          settings.javaScriptEnabled = true
          settings.domStorageEnabled = true
          settings.setGeolocationEnabled(true)
          CookieManager.getInstance().setAcceptCookie(true)
          webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = !isAllowedServiceUrl(request.url.toString())
          }
        }
        val close = Button(activity).apply { text = "返回智慧东大 · $title" }
        val back = Button(activity).apply { text = "‹"; contentDescription = "后退"; isEnabled = false }
        val forward = Button(activity).apply { text = "›"; contentDescription = "前进"; isEnabled = false }
        val reload = Button(activity).apply { text = "↻"; contentDescription = "重新加载" }
        val more = Button(activity).apply { text = "⋯"; contentDescription = "浏览器工具" }
        val loading = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; contentDescription = "网页加载进度" }
        val errorMessage = TextView(activity).apply { visibility = android.view.View.GONE; setTextColor(Color.rgb(162, 84, 71)); setPadding(16, 8, 16, 8) }
        var failedDocumentUrl: String? = null
        fun clearLoadError() {
          failedDocumentUrl = null
          errorMessage.visibility = android.view.View.GONE
        }
        val mobileUserAgent = webView.settings.userAgentString
        var desktopMode = false
        more.setOnClickListener {
          PopupMenu(activity, more).apply {
            menu.add(0, 1, 0, "桌面版网站").apply { isCheckable = true; isChecked = desktopMode }
            menu.add(0, 2, 1, "复制链接")
            menu.add(0, 3, 2, "用系统浏览器打开")
            setOnMenuItemClickListener { item ->
              val current = webView.url
              if (serviceWebView !== webView || current == null || !isAllowedServiceUrl(current)) return@setOnMenuItemClickListener false
              when (item.itemId) {
                1 -> {
                  clearLoadError()
                  desktopMode = !desktopMode
                  webView.settings.userAgentString = if (desktopMode) "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36" else mobileUserAgent
                  webView.reload()
                }
                2 -> {
                  (activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("校园服务链接", current))
                  Toast.makeText(activity, "链接已复制", Toast.LENGTH_SHORT).show()
                }
                3 -> {
                  try { activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(current)).addCategory(Intent.CATEGORY_BROWSABLE)) }
                  catch (_: Exception) { Toast.makeText(activity, "无法打开系统浏览器", Toast.LENGTH_SHORT).show() }
                }
                else -> return@setOnMenuItemClickListener false
              }
              true
            }
          }.show()
        }
        val controls = LinearLayout(activity).apply {
          orientation = LinearLayout.HORIZONTAL
          addView(close, LinearLayout.LayoutParams(0, toolbarHeight, 4f))
          addView(back, LinearLayout.LayoutParams(0, toolbarHeight, 1f))
          addView(forward, LinearLayout.LayoutParams(0, toolbarHeight, 1f))
          addView(reload, LinearLayout.LayoutParams(0, toolbarHeight, 1f))
          addView(more, LinearLayout.LayoutParams(0, toolbarHeight, 1f))
        }
        val popups = mutableSetOf<WebView>()
        val layout = LinearLayout(activity).apply {
          orientation = LinearLayout.VERTICAL
          setBackgroundColor(Color.WHITE)
          addView(controls, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, toolbarHeight))
          addView(loading, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (3 * activity.resources.displayMetrics.density).toInt().coerceAtLeast(1)))
          addView(errorMessage, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
          addView(webView, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        }
        val dialog = object : Dialog(activity) {
          @Suppress("DEPRECATION")
          override fun onBackPressed() {
            if (webView.canGoBack()) { servicePermissions.cancel(); webView.goBack() } else { servicePermissions.cancel(); hide() }
          }
        }.apply {
          setContentView(layout)
          window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
          setOnDismissListener {
            servicePermissions.cancel()
            if (serviceWebView === webView) { serviceWebView = null; serviceDialog = null }
            popups.toList().forEach { it.stopLoading(); it.destroy() }
            popups.clear()
            layout.removeView(webView)
            webView.stopLoading()
            webView.destroy()
          }
        }
        // Retain the authenticated document while the user returns to the app
        // to request its fixed-script sync; closeService/replacement releases it.
        close.setOnClickListener { servicePermissions.cancel(); dialog.hide() }
        back.setOnClickListener { if (webView.canGoBack()) { clearLoadError(); webView.goBack() } }
        forward.setOnClickListener { if (webView.canGoForward()) { clearLoadError(); webView.goForward() } }
        reload.setOnClickListener { clearLoadError(); webView.reload() }
        fun showLoadError(message: String, url: String) {
          if (serviceWebView !== webView) return
          failedDocumentUrl = url
          errorMessage.text = "$message · 点击 ↻ 重试"
          errorMessage.visibility = android.view.View.VISIBLE
          loading.visibility = android.view.View.GONE
        }
        webView.settings.setSupportMultipleWindows(true)
        webView.webChromeClient = object : WebChromeClient() {
          override fun onPermissionRequest(request: PermissionRequest) {
            servicePermissions.media(webView, request) { serviceWebView === webView && dialog.isShowing }
          }
          override fun onPermissionRequestCanceled(request: PermissionRequest) { servicePermissions.cancel(request) }
          override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
            servicePermissions.location(webView, origin, callback) { serviceWebView === webView && dialog.isShowing }
          }
          override fun onGeolocationPermissionsHidePrompt() { servicePermissions.cancelLocation() }
          override fun onProgressChanged(view: WebView, progress: Int) {
            if (serviceWebView !== view) return
            loading.progress = progress
            loading.visibility = if (progress < 100) android.view.View.VISIBLE else android.view.View.GONE
          }
          override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            if (serviceWebView !== view || !isUserGesture || popups.size >= 4) return false
            val popup = WebView(activity)
            popups.add(popup)
            fun finishPopup(destination: String?) {
              if (!popups.remove(popup)) return
              if (serviceWebView === view && destination != null && isAllowedServiceUrl(destination)) { clearLoadError(); view.loadUrl(destination) }
              ui.post { popup.stopLoading(); popup.destroy() }
            }
            popup.webViewClient = object : WebViewClient() {
              override fun shouldInterceptRequest(child: WebView, request: WebResourceRequest): WebResourceResponse {
                if (request.isForMainFrame) ui.post { finishPopup(request.url.toString()) }
                // This temporary view never accesses the network or executes page code.
                return WebResourceResponse("text/plain", "utf-8", java.io.ByteArrayInputStream(byteArrayOf()))
              }
              override fun shouldOverrideUrlLoading(child: WebView, request: WebResourceRequest): Boolean {
                if (request.url.toString() != "about:blank") finishPopup(request.url.toString())
                return true
              }
              override fun onPageStarted(child: WebView, url: String, favicon: android.graphics.Bitmap?) {
                if (url != "about:blank") { child.stopLoading(); finishPopup(url) }
              }
            }
            val transport = resultMsg.obj as? WebView.WebViewTransport ?: run { finishPopup(null); return false }
            transport.webView = popup
            resultMsg.sendToTarget()
            ui.postDelayed({ finishPopup(null) }, 5000)
            return true
          }
        }
        webView.webViewClient = object : WebViewClient() {
          override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = !isAllowedServiceUrl(request.url.toString())
          override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
            servicePermissions.cancel()
            // Chromium can deliver an HTTP error before onPageStarted for the
            // same document. Retain that error until a retry or a new URL.
            if (serviceWebView === view && failedDocumentUrl != url) clearLoadError()
            if (BuildConfig.DEBUG) android.util.Log.i("NEU_BROWSER_RECOVERY", "page started; errorVisible=" + (errorMessage.visibility == android.view.View.VISIBLE))
          }
          override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) showLoadError("网页加载失败", request.url.toString())
          }
          override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (BuildConfig.DEBUG) android.util.Log.i("NEU_BROWSER_RECOVERY", "HTTP " + response.statusCode + "; main=" + request.isForMainFrame)
            if (request.isForMainFrame) showLoadError("网页返回 HTTP ${response.statusCode}", request.url.toString())
          }
          override fun onPageFinished(view: WebView, url: String) {
            back.isEnabled = view.canGoBack()
            forward.isEnabled = view.canGoForward()
          }
        }
        serviceWebView = webView; serviceDialog = dialog
        dialog.show(); dialog.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          dialog.onBackInvokedDispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
            servicePermissions.cancel()
            if (webView.canGoBack()) webView.goBack() else dialog.hide()
          }
        }
        webView.loadUrl(url); invoke.resolve()
      } catch (_: Exception) { invoke.reject("无法打开校园服务页面") }
    }
  }

  @Command
  fun serviceInfo(invoke: Invoke) {
    ui.post {
      val url = serviceWebView?.url
      if (url == null || !isAllowedServiceUrl(url)) invoke.reject("业务窗口已关闭或地址不受信任")
      else invoke.resolveObject(mapOf("url" to url))
    }
  }

  @Command
  fun evaluateService(invoke: Invoke) {
    val script = invoke.getArgs().optString("script")
    if (script.isEmpty() || script.length > 17 * 1024 * 1024) {
      invoke.reject("固定采集脚本尺寸异常"); return
    }
    ui.post {
      val view = serviceWebView
      if (view == null || !isAllowedServiceUrl(view.url ?: "")) {
        invoke.reject("业务窗口已关闭或地址不受信任"); return@post
      }
      try {
        view.evaluateJavascript(script) { raw ->
          if (serviceWebView !== view) invoke.reject("业务窗口已替换")
          else if (raw.length > 8 * 1024 * 1024 + 4096) invoke.reject("网页返回数据超过同步上限")
          else invoke.resolveObject(mapOf("value" to raw))
        }
      } catch (_: Exception) { invoke.reject("无法执行固定采集脚本") }
    }
  }

  @Command
  fun closeService(invoke: Invoke) {
    ui.post { serviceDialog?.dismiss(); serviceDialog = null; serviceWebView = null; invoke.resolve() }
  }

  @Command
  fun readCookies(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(ReadCookiesArgs::class.java)
      val urls = args.urls.filter(::isTrustedUrl).distinct()
      val manager = CookieManager.getInstance()
      val records = LinkedHashMap<String, Map<String, Any?>>()
      for (url in urls) {
        val uri = URI(url)
        val host = uri.host?.lowercase() ?: continue
        val path = uri.rawPath?.takeIf { it.startsWith('/') } ?: "/"
        // CookieManager exposes name/value pairs, not origin/path/expiry metadata.
        // Keep the record host-only and request-path scoped (never widen its scope).
        val raw = manager.getCookie(url) ?: continue
        for (pair in raw.split(';')) {
          val split = pair.trim().indexOf('=')
          if (split <= 0) continue
          val name = pair.trim().substring(0, split)
          val value = pair.trim().substring(split + 1)
          if (name.isBlank() || value.isBlank() || value.length > 16_384) continue
          val record =
            mapOf<String, Any?>(
              "name" to name,
              "value" to value,
              "domain" to host,
              "path" to path,
              "secure" to true,
              "http_only" to true,
              "host_scope" to host,
              "host_only" to true,
              "expires" to null,
              "same_site" to null,
            )
          records["$host|$path|$name|$value"] = record
        }
      }
      invoke.resolveObject(mapOf("cookies" to records.values.toList()))
    } catch (_: Exception) {
      invoke.reject("无法安全读取校园 Cookie")
    }
  }

  @Command
  fun restoreCookies(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(CookieListArgs::class.java)
      applyCookies(args.cookies) { success ->
        if (success) invoke.resolve() else invoke.reject("无法恢复校园 Cookie")
      }
    } catch (_: Exception) {
      invoke.reject("无法恢复校园 Cookie")
    }
  }

  @Command
  fun clearCookies(invoke: Invoke) {
    ui.post {
      try {
        val manager = CookieManager.getInstance()
        // Webpage sessions may not have been captured into StoredState yet.
        manager.removeAllCookies {
          manager.flush()
          invoke.resolve()
        }
      } catch (_: Exception) {
        invoke.reject("无法清除校园 Cookie")
      }
    }
  }

  @Command
  fun writeSession(invoke: Invoke) {
    try {
      val session = invoke.parseArgs(SessionArgs::class.java).session
      require(session.isNotBlank() && session.toByteArray(Charsets.UTF_8).size <= MAX_SESSION_BYTES)
      val plain = session.toByteArray(Charsets.UTF_8)
      try {
        val encrypted = encrypt(plain)
        val encoded = Base64.encodeToString(encrypted, Base64.NO_WRAP)
        encrypted.fill(0)
        val saved =
          activity
            .getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .edit()
            .putString(SESSION_KEY, encoded)
            .commit()
        require(saved)
      } finally {
        plain.fill(0)
      }
      invoke.resolve()
    } catch (_: Exception) {
      invoke.reject("设备 Keystore 加密保存失败")
    }
  }

  @Command
  fun readSession(invoke: Invoke) {
    try {
      val encoded = activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE).getString(SESSION_KEY, null)
      val session =
        encoded?.let {
          val plain = decrypt(Base64.decode(it, Base64.DEFAULT))
          try {
            String(plain, Charsets.UTF_8)
          } finally {
            plain.fill(0)
          }
        }
      invoke.resolveObject(mapOf("session" to session))
    } catch (_: Exception) {
      invoke.reject("无法解密设备会话；请重新登录")
    }
  }

  @Command
  fun clearSession(invoke: Invoke) {
    try {
      val cleared =
        activity
          .getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
          .edit()
          .remove(SESSION_KEY)
          .commit()
      require(cleared)
      invoke.resolve()
    } catch (_: Exception) {
      invoke.reject("无法清除设备加密会话")
    }
  }

  @Command
  fun closeLogin(invoke: Invoke) {
    ui.post {
      loginDialog?.dismiss()
      loginDialog = null
      loginWebView = null
      invoke.resolve()
    }
  }

  private fun applyCookies(
    cookies: List<Map<String, Any?>>,
    done: (Boolean) -> Unit,
  ) {
    val manager = CookieManager.getInstance()
    val entries =
      cookies.mapNotNull { cookie ->
        val name = cookie["name"] as? String ?: return@mapNotNull null
        val value = cookie["value"] as? String ?: return@mapNotNull null
        val host =
          (cookie["host_scope"] as? String ?: cookie["domain"] as? String)
            ?.trimStart('.')
            ?.lowercase() ?: return@mapNotNull null
        val path = cookie["path"] as? String ?: "/"
        if (!allowedHost(host) || !validName(name) || !validValue(value) || !path.startsWith('/')) return@mapNotNull null
        val domain = cookie["domain"] as? String
        val hostOnly = cookie["host_only"] as? Boolean ?: false
        val url = "https://$host$path"
        val attrs =
          buildString {
            append(name).append('=').append(value)
            if (!hostOnly && domain != null) append("; Domain=").append(domain)
            append("; Path=").append(path)
            if (cookie["secure"] as? Boolean != false) append("; Secure")
            if (cookie["http_only"] as? Boolean != false) append("; HttpOnly")
            (cookie["expires"] as? Number)?.toLong()?.let {
              append("; Expires=").append(
                java.text
                  .SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss 'GMT'", java.util.Locale.US)
                  .apply { timeZone = java.util.TimeZone.getTimeZone("GMT") }
                  .format(java.util.Date(it * 1000)),
              )
            }
            (cookie["same_site"] as? String)?.let { append("; SameSite=").append(it) }
          }
        url to attrs
      }
    if (entries.isEmpty()) {
      done(true)
      return
    }
    var remaining = entries.size
    var success = true
    for ((url, value) in entries) {
      manager.setCookie(url, value) { accepted ->
        success = success && accepted
        remaining--
        if (remaining == 0) {
          manager.flush()
          done(success)
        }
      }
    }
  }

  private fun restorePersistedCookies() {
    try {
      val encoded = activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE).getString(SESSION_KEY, null) ?: return
      val session =
        JSONObject(
          decrypt(Base64.decode(encoded, Base64.DEFAULT)).let { plain ->
            try {
              String(plain, Charsets.UTF_8)
            } finally {
              plain.fill(0)
            }
          },
        )
      val cookies = session.optJSONArray("cookies") ?: return
      val records = mutableListOf<Map<String, Any?>>()
      for (i in 0 until cookies.length()) {
        val item = cookies.optJSONObject(i) ?: continue
        val map = item.keys().asSequence().associateWith { key -> item.opt(key) }
        records += map
      }
      applyCookies(records) { }
    } catch (_: Exception) {
      // A stale/unreadable encrypted snapshot is never replaced with plaintext.
    }
  }

  private fun encrypt(plain: ByteArray): ByteArray {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val encrypted = cipher.doFinal(plain)
    return ByteBuffer
      .allocate(4 + cipher.iv.size + encrypted.size)
      .putInt(cipher.iv.size)
      .put(cipher.iv)
      .put(encrypted)
      .array()
  }

  private fun decrypt(blob: ByteArray): ByteArray {
    require(blob.size > 4)
    val input = ByteBuffer.wrap(blob)
    val nonceSize = input.int
    require(nonceSize in 12..16 && input.remaining() > nonceSize)
    val nonce = ByteArray(nonceSize).also(input::get)
    val encrypted = ByteArray(input.remaining()).also(input::get)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, nonce))
    return cipher.doFinal(encrypted)
  }

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(
      KeyGenParameterSpec
        .Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setRandomizedEncryptionRequired(true)
        .build(),
    )
    return generator.generateKey()
  }

  private fun isAllowedServiceUrl(raw: String): Boolean =
    try {
      val uri = URI(raw)
      val host = uri.host?.trimEnd('.')?.lowercase() ?: return false
      val identityProtocol = host !in setOf("pass.neu.edu.cn", "personal.neu.edu.cn", "webvpn.neu.edu.cn") || uri.scheme == "https"
      val standardPort = if (uri.scheme == "https") uri.port == -1 || uri.port == 443 else uri.scheme == "http" && (uri.port == -1 || uri.port == 80)
      val neu = host == "neu.edu.cn" || host.endsWith(".neu.edu.cn")
      val approved = listOf("icourse163.org", "chaoxing.com", "moe.gov.cn", "most.gov.cn", "nsfc.gov.cn", "scholar.edu.cn").any { host == it || host.endsWith(".$it") }
      val legacy = uri.scheme == "http" && when (host to uri.port) {
        "210.30.206.130" to -1, "219.216.96.91" to -1, "210.30.202.96" to 8080, "219.216.96.64" to -1,
        "210.30.202.99" to -1, "210.30.206.223" to 8088, "219.216.96.4" to -1, "210.30.200.57" to -1 -> true
        else -> false
      }
      val gateway = host == "ipgw.neu.edu.cn" && uri.scheme == "http" && uri.port == 8800
      uri.userInfo == null && identityProtocol && (standardPort && (neu || approved) || gateway || legacy)
    } catch (_: Exception) { false }

  private fun isTrustedUrl(raw: String): Boolean =
    try {
      val uri = URI(raw)
      uri.scheme == "https" && (uri.port == -1 || uri.port == 443) &&
        uri.userInfo == null && uri.host != null && allowedHost(uri.host.lowercase())
    } catch (_: Exception) {
      false
    }

  // Cookie reads include learning platforms; the authentication window stays on campus origins.
  private fun isTrustedPortalUrl(raw: String): Boolean =
    isTrustedUrl(raw) && URI(raw).host.lowercase().let { it == "neu.edu.cn" || it.endsWith(".neu.edu.cn") }

  private fun isTrustedLoginUrl(raw: String): Boolean =
    try {
      val uri = URI(raw)
      uri.scheme == "https" && (uri.port == -1 || uri.port == 443) &&
        uri.host?.lowercase() == "pass.neu.edu.cn" && uri.path == "/tpass/login" && uri.userInfo == null
    } catch (_: Exception) {
      false
    }

  private fun allowedHost(host: String): Boolean =
    host == "neu.edu.cn" || host.endsWith(".neu.edu.cn") ||
      host == "icourse163.org" || host.endsWith(".icourse163.org") ||
      host == "chaoxing.com" || host.endsWith(".chaoxing.com")

  private fun validName(value: String): Boolean =
    value.isNotEmpty() &&
      value.all {
        it.code < 128 && (it.isLetterOrDigit() || "!#$%&'*+-.^_`|~".contains(it))
      }

  private fun validValue(value: String): Boolean =
    value.length <= 16_384 &&
      value.none {
        it == ';' || it == '\r' || it == '\n' || it.code < 0x20
      }

  companion object {
    private const val PREFS = "neu_portal_encrypted_session"
    private const val SESSION_KEY = "ciphertext_v1"
    private const val KEY_ALIAS = "cn.neu.portal.session.v1"
    private const val MAX_SESSION_BYTES = 1_048_576
  }
}