package cn.neu.portal.desktop

import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts

class MainActivity : TauriActivity() {
  private var browserPermissionResult: (() -> Unit)? = null
  private val browserPermissionLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
    val completion = browserPermissionResult
    browserPermissionResult = null
    completion?.invoke()
  }

  // Keep a dedicated launcher so a canceled page cannot consume another request's result.
  internal fun requestBrowserPermissions(permissions: Array<String>, completion: () -> Unit) {
    if (browserPermissionResult != null) { completion(); return }
    browserPermissionResult = completion
    try { browserPermissionLauncher.launch(permissions) }
    catch (_: Exception) { browserPermissionResult = null; completion() }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }
}
