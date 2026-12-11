package cn.neu.portal.desktop

import android.Manifest
import android.app.Dialog
import android.net.Uri
import android.view.ViewGroup
import android.view.inspector.WindowInspector
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.WebView
import android.widget.Button
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Runs the production broker and native site prompt in the disposable emulator. */
@RunWith(AndroidJUnit4::class)
class BrowserPermissionTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private companion object {
    var scenario: ActivityScenario<MainActivity>? = null
  }

  private fun <T> onMain(action: () -> T): T {
    val result = AtomicReference<T>()
    instrumentation.runOnMainSync { result.set(action()) }
    return result.get()
  }

  private fun awaitUi(description: String, predicate: () -> Boolean) {
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(15)
    while (System.nanoTime() < deadline) {
      if (onMain(predicate)) return
      Thread.sleep(50)
    }
    fail(description)
  }

  private fun descendants(view: android.view.View): List<android.view.View> = listOf(view) +
    if (view is ViewGroup) (0 until view.childCount).flatMap { descendants(view.getChildAt(it)) } else emptyList()

  private fun click(text: String) {
    onMain {
      WindowInspector.getGlobalWindowViews().flatMap(::descendants).filterIsInstance<Button>().single { it.text == text }.performClick()
    }
    // AlertDialog dispatches button listeners through its Handler after performClick.
    instrumentation.waitForIdleSync()
  }

  private class Capture(private val site: String, private vararg val capabilities: String) : PermissionRequest() {
    var outcome: String? = null
    var granted = emptyList<String>()
    override fun getOrigin(): Uri = Uri.parse(site)
    override fun getResources(): Array<String> = capabilities.map { it }.toTypedArray()
    override fun grant(resources: Array<String>) { check(outcome == null); outcome = "granted"; granted = resources.toList() }
    override fun deny() { check(outcome == null); outcome = "denied" }
  }

  private class Fixture(val view: WebView, val dialog: Dialog, val broker: BrowserPermissions)

  private fun fixture(): Fixture {
    lateinit var fixture: Fixture
    val active = scenario ?: ActivityScenario.launch(MainActivity::class.java).also { scenario = it }
    active.onActivity { activity ->
      val view = WebView(activity)
      val dialog = Dialog(activity).apply { setContentView(view); show() }
      val broker = BrowserPermissions(activity) { Uri.parse(it).host == "jwxt.neu.edu.cn" }
      fixture = Fixture(view, dialog, broker)
      view.webViewClient = object : android.webkit.WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: android.webkit.WebResourceRequest) =
          android.webkit.WebResourceResponse("text/html", "utf-8", java.io.ByteArrayInputStream("<title>Permission fixture</title>".toByteArray()))
      }
      view.loadUrl("https://jwxt.neu.edu.cn/fixture")
    }
    awaitUi("secure fixture committed without accessing the network") { fixture.view.url == "https://jwxt.neu.edu.cn/fixture" && fixture.view.progress == 100 }
    return fixture
  }

  private fun release(fixture: Fixture) = onMain {
    fixture.broker.dispose()
    (fixture.view.parent as? ViewGroup)?.removeView(fixture.view)
    fixture.dialog.dismiss()
    fixture.view.destroy()
  }

  @Test fun siteConsentCancellationAndSystemRefusal() {
    try {
      siteConsentIsRequiredEvenWhenSystemPermissionIsGrantedAndStaleRequestsAreDenied()
      android.util.Log.i("NEU_BROWSER_PERMISSION", "site confirmation, scope, cancellation and approximate location passed")
      systemRefusalReturnsToTheOriginalRequest()
      android.util.Log.i("NEU_BROWSER_PERMISSION", "actual Android microphone refusal passed")
    } finally {
      // Stop without destroying Tauri's last Activity; the runner owns process termination.
      scenario?.moveToState(androidx.lifecycle.Lifecycle.State.CREATED)
    }
  }

  private fun systemRefusalReturnsToTheOriginalRequest() {
    val automation = instrumentation.uiAutomation
    automation.serviceInfo = automation.serviceInfo.apply { flags = flags or android.accessibilityservice.AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS }
    assertNotEquals("fresh emulator must not pregrant microphone", android.content.pm.PackageManager.PERMISSION_GRANTED,
      instrumentation.targetContext.checkSelfPermission(Manifest.permission.RECORD_AUDIO))
    val fixture = fixture()
    val request = Capture("https://jwxt.neu.edu.cn/", PermissionRequest.RESOURCE_AUDIO_CAPTURE)
    try {
      onMain { fixture.broker.media(fixture.view, request) { fixture.dialog.isShowing }; assertNull(request.outcome) }
      click("允许")
      fun denyButton(node: android.view.accessibility.AccessibilityNodeInfo?): android.view.accessibility.AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.viewIdResourceName?.endsWith(":id/permission_deny_button") == true) return node
        for (index in 0 until node.childCount) { val found = denyButton(node.getChild(index)); if (found != null) return found }
        return null
      }
      var button: android.view.accessibility.AccessibilityNodeInfo? = null
      val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(15)
      while (button == null && System.nanoTime() < deadline) {
        button = denyButton(automation.rootInActiveWindow)
        if (button == null) Thread.sleep(50)
      }
      assertNotNull("actual Android microphone permission prompt appears", button)
      assertTrue(button!!.performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK))
      awaitUi("system refusal reaches the original page") { request.outcome == "denied" }
    } finally { release(fixture) }
  }

  private fun siteConsentIsRequiredEvenWhenSystemPermissionIsGrantedAndStaleRequestsAreDenied() {
    instrumentation.uiAutomation.grantRuntimePermission(instrumentation.targetContext.packageName, Manifest.permission.CAMERA)
    instrumentation.uiAutomation.grantRuntimePermission(instrumentation.targetContext.packageName, Manifest.permission.ACCESS_COARSE_LOCATION)
    val fixture = fixture()
    val broker = fixture.broker
    val camera = PermissionRequest.RESOURCE_VIDEO_CAPTURE
    fun request(origin: String = "https://jwxt.neu.edu.cn/", resource: String = camera, visible: () -> Boolean = { fixture.dialog.isShowing }): Capture {
      val capture = Capture(origin, resource)
      onMain { broker.media(fixture.view, capture, visible) }
      return capture
    }
    try {
      val accepted = request()
      assertNull("OS permission alone does not approve a site", onMain { accepted.outcome })
      click("允许")
      onMain { assertEquals("granted", accepted.outcome); assertEquals(listOf(camera), accepted.granted) }
      val refused = request()
      click("不允许")
      assertEquals("denied", onMain { refused.outcome })

      for (origin in listOf("http://jwxt.neu.edu.cn/", "https://other.neu.edu.cn/", "https://jwxt.neu.edu.cn.evil.example/", "https://jwxt.neu.edu.cn:444/")) {
        val blocked = request(origin)
        assertEquals("untrusted or cross-origin request: $origin", "denied", onMain { blocked.outcome })
      }
      val unknown = request(resource = "android.webkit.resource.PROTECTED_MEDIA_ID")
      assertEquals("unknown resources are never forwarded", "denied", onMain { unknown.outcome })
      val canceled = request()
      val overlapping = request()
      assertEquals("one prompt at a time", "denied", onMain { overlapping.outcome })
      onMain { broker.cancel(overlapping); assertNull("unrelated cancellation preserves the pending request", canceled.outcome); broker.cancel(canceled) }
      assertEquals("denied", onMain { canceled.outcome })

      var visible = true
      val hidden = request(visible = { visible })
      onMain { visible = false }
      click("允许")
      assertEquals("late approval cannot reach a hidden/replaced view", "denied", onMain { hidden.outcome })
      val invisible = request(visible = { false })
      assertEquals("hidden views cannot prompt", "denied", onMain { invisible.outcome })

      val backgrounded = request()
      assertNull(onMain { backgrounded.outcome })
      scenario!!.moveToState(androidx.lifecycle.Lifecycle.State.CREATED)
      awaitUi("stopping the host revokes a request even while its Dialog isShowing") { backgrounded.outcome == "denied" }
      val whileStopped = request()
      assertEquals("stopped hosts cannot prompt", "denied", onMain { whileStopped.outcome })
      scenario!!.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED)
      assertEquals("resuming does not revive the canceled request", "denied", onMain { backgrounded.outcome })
      val afterResume = request()
      click("允许")
      assertEquals("a new foreground request still works", "granted", onMain { afterResume.outcome })
      android.util.Log.i("NEU_BROWSER_PERMISSION", "host stop revokes pending permission; background rejected; fresh foreground request passed")

      var location: Boolean? = null
      var retained: Boolean? = null
      onMain {
        broker.location(fixture.view, "https://jwxt.neu.edu.cn/", GeolocationPermissions.Callback { _, allow, retain -> location = allow; retained = retain }) { true }
        assertNull(location)
      }
      click("允许")
      // Fine permission is intentionally absent: approximate consent is sufficient.
      onMain { assertEquals(true, location); assertEquals(false, retained) }
    } finally { release(fixture) }
  }
}
