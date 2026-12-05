package cn.neu.portal.desktop

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.pm.PackageManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import java.net.URI

/** One visible, same-origin request at a time; approvals never survive a document change. */
internal class BrowserPermissions(
  private val activity: Activity,
  private val allowedUrl: (String) -> Boolean,
) {
  private var pending: Any? = null
  private var prompt: AlertDialog? = null
  private var reject: (() -> Unit)? = null
  private val lifecycle = (activity as? LifecycleOwner)?.lifecycle
  private val observer = LifecycleEventObserver { _, event ->
    // A Dialog remains isShowing when its Activity leaves the foreground.
    // onPause alone is insufficient: Android's own permission prompt pauses us.
    if (event == Lifecycle.Event.ON_STOP || event == Lifecycle.Event.ON_DESTROY) cancel()
  }

  init { lifecycle?.addObserver(observer) }

  fun dispose() {
    cancel()
    lifecycle?.removeObserver(observer)
  }

  fun cancel(request: Any? = null) {
    if (request != null && pending !== request) return
    val denied = reject
    pending = null
    reject = null
    prompt?.dismiss()
    prompt = null
    denied?.invoke()
  }

  fun cancelLocation() {
    if (pending is GeolocationPermissions.Callback) cancel()
  }

  fun media(view: WebView, request: PermissionRequest, visible: () -> Boolean) {
    val resources = request.resources.distinct()
    val permissions = resources.mapNotNull {
      when (it) {
        PermissionRequest.RESOURCE_VIDEO_CAPTURE -> Manifest.permission.CAMERA
        PermissionRequest.RESOURCE_AUDIO_CAPTURE -> Manifest.permission.RECORD_AUDIO
        else -> null
      }
    }
    if (resources.isEmpty() || permissions.size != resources.size) { request.deny(); return }
    val names = resources.map { if (it == PermissionRequest.RESOURCE_VIDEO_CAPTURE) "摄像头" else "麦克风" }
    ask(view, request.origin.toString(), request, names.joinToString("、"), permissions,
      visible, { request.deny() }) {
      val granted = resources.filterIndexed { index, _ -> granted(permissions[index]) }.toTypedArray()
      if (granted.isEmpty()) request.deny() else request.grant(granted)
    }
  }

  fun location(view: WebView, origin: String, callback: GeolocationPermissions.Callback, visible: () -> Boolean) {
    val permissions = if (granted(Manifest.permission.ACCESS_COARSE_LOCATION) || granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
      listOf(if (granted(Manifest.permission.ACCESS_COARSE_LOCATION)) Manifest.permission.ACCESS_COARSE_LOCATION else Manifest.permission.ACCESS_FINE_LOCATION)
    } else listOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION)
    ask(view, origin, callback, "位置", permissions,
      visible, { callback.invoke(origin, false, false) }) {
      // Approximate location is a valid user choice on Android 12+.
      callback.invoke(origin, granted(Manifest.permission.ACCESS_COARSE_LOCATION) || granted(Manifest.permission.ACCESS_FINE_LOCATION), false)
    }
  }

  private fun granted(permission: String) = activity.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

  private fun secureOrigin(raw: String): String? = try {
    val uri = URI(raw)
    if (uri.scheme != "https" || uri.userInfo != null || uri.host == null ||
      uri.port !in listOf(-1, 443) || !allowedUrl(raw)) null
    else "https://${uri.host.lowercase()}"
  } catch (_: Exception) { null }

  private fun ask(view: WebView, origin: String, token: Any, capability: String, permissions: List<String>,
                  visible: () -> Boolean, denied: () -> Unit, approved: () -> Unit) {
    val site = secureOrigin(origin)
    fun current() = visible() && site != null && secureOrigin(view.url ?: "") == site &&
      !activity.isFinishing && !activity.isDestroyed &&
      (lifecycle?.currentState?.isAtLeast(Lifecycle.State.STARTED) != false)
    if (pending != null || !current()) { denied(); return }
    pending = token
    reject = denied
    fun finish() {
      if (pending !== token) return
      val valid = current()
      pending = null
      reject = null
      prompt = null
      if (valid) approved() else denied()
    }
    prompt = AlertDialog.Builder(activity)
      .setTitle("允许网页使用$capability？")
      .setMessage("$site 请求使用$capability。本次授权仅用于当前页面。")
      .setNegativeButton("不允许") { _, _ -> cancel(token) }
      .setOnCancelListener { cancel(token) }
      .setPositiveButton("允许") { _, _ ->
        prompt = null
        if (!current()) { cancel(token); return@setPositiveButton }
        val missing = permissions.filterNot(::granted).toTypedArray()
        if (missing.isEmpty()) finish()
        else {
          val host = activity as? MainActivity
          if (host == null) cancel(token)
          else host.requestBrowserPermissions(missing) { finish() }
        }
      }.create()
    prompt?.show()
  }
}
