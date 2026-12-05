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
import java.util.concurrent.atomic.AtomicReference
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Runs the production broker and native site prompt in the disposable emulator. */
@RunWith(AndroidJUnit4::class)
class BrowserPermissionTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()

  private fun <T> onMain(action: () -> T): T {
    val result = AtomicReference<T>()
    instrumentation.runOnMainSync { result.set(action()) }
    return result.get()
  }

  private fun descendants(view: android.view.View): List<android.view.View> = listOf(view) +
    if (view is ViewGroup) (0 until view.childCount).flatMap { descendants(view.getChildAt(it)) } else emptyList()

  private fun click(text: String) {
    WindowInspector.getGlobalWindowViews().flatMap(::descendants).filterIsInstance<Button>().single { it.text == text }.performClick()
  }

  private class Capture(private val site: String, private vararg val capabilities: String) : PermissionRequest() {
    var outcome: String? = null
    var granted = emptyList<String>()
    override fun getOrigin(): Uri = Uri.parse(site)
    override fun getResources(): Array<String> = capabilities.map { it }.toTypedArray()
    override fun grant(resources: Array<String>) { check(outcome == null); outcome = "granted"; granted = resources.toList() }
    override fun deny() { check(outcome == null); outcome = "denied" }
  }

  @Test fun systemRefusalReturnsToTheOriginalRequest() {
    val automation = instrumentation.uiAutomation
    automation.serviceInfo = automation.serviceInfo.apply { flags = flags or android.accessibilityservice.AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS }
    assertNotEquals("fresh emulator must not pregrant microphone", android.content.pm.PackageManager.PERMISSION_GRANTED,
      instrumentation.targetContext.checkSelfPermission(Manifest.permission.RECORD_AUDIO))
    lateinit var view: WebView
    lateinit var dialog: Dialog
    lateinit var broker: BrowserPermissions
    val request = Capture("https://jwxt.neu.edu.cn/", PermissionRequest.RESOURCE_AUDIO_CAPTURE)
    ActivityScenario.launch(MainActivity::class.java).onActivity { activity ->
      view = WebView(activity)
      dialog = Dialog(activity).apply { setContentView(view); show() }
      broker = BrowserPermissions(activity) { Uri.parse(it).host == "jwxt.neu.edu.cn" }
      view.loadDataWithBaseURL("https://jwxt.neu.edu.cn/runtime", "<title>System permission fixture</title>", "text/html", "utf-8", null)
    }
    try {
      val deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(15)
      while (!onMain { view.url == "https://jwxt.neu.edu.cn/runtime" && view.progress == 100 } && System.nanoTime() < deadline) Thread.sleep(50)
      onMain {
        broker.media(view, request) { dialog.isShowing }
        assertNull(request.outcome)
        click("允许")
      }
      fun denyButton(node: android.view.accessibility.AccessibilityNodeInfo?): android.view.accessibility.AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.viewIdResourceName?.endsWith(":id/permission_deny_button") == true) return node
        for (index in 0 until node.childCount) { val found = denyButton(node.getChild(index)); if (found != null) return found }
        return null
      }
      var button: android.view.accessibility.AccessibilityNodeInfo? = null
      val systemDeadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(15)
      while (button == null && System.nanoTime() < systemDeadline) {
        button = denyButton(instrumentation.uiAutomation.rootInActiveWindow)
        if (button == null) Thread.sleep(50)
      }
      assertNotNull("actual Android microphone permission prompt appears", button)
      assertTrue(button!!.performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK))
      val resultDeadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(15)
      while (onMain { request.outcome == null } && System.nanoTime() < resultDeadline) Thread.sleep(50)
      assertEquals("system refusal reaches the original page", "denied", onMain { request.outcome })
    } finally {
      onMain { broker.cancel(); dialog.dismiss(); view.destroy() }
    }
  }

  @Test fun siteConsentIsRequiredEvenWhenSystemPermissionIsGrantedAndStaleRequestsAreDenied() {
    instrumentation.uiAutomation.grantRuntimePermission(instrumentation.targetContext.packageName, Manifest.permission.CAMERA)
    instrumentation.uiAutomation.grantRuntimePermission(instrumentation.targetContext.packageName, Manifest.permission.ACCESS_COARSE_LOCATION)
    lateinit var view: WebView
    lateinit var dialog: Dialog
    lateinit var broker: BrowserPermissions
    ActivityScenario.launch(MainActivity::class.java).onActivity { activity ->
      view = WebView(activity)
      dialog = Dialog(activity).apply { setContentView(view); show() }
      broker = BrowserPermissions(activity) { raw -> Uri.parse(raw).host == "jwxt.neu.edu.cn" }
      view.loadDataWithBaseURL("https://jwxt.neu.edu.cn/fixture", "<title>Permission fixture</title>", "text/html", "utf-8", null)
    }
    val deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(15)
    while (!onMain { view.url == "https://jwxt.neu.edu.cn/fixture" && view.progress == 100 } && System.nanoTime() < deadline) Thread.sleep(50)
    onMain {
      assertEquals("secure fixture committed", "https://jwxt.neu.edu.cn/fixture", view.url)
      // loadDataWithBaseURL exposes a real secure origin without contacting a server.
      val camera = PermissionRequest.RESOURCE_VIDEO_CAPTURE
      try {
        val accepted = Capture("https://jwxt.neu.edu.cn/", camera)
        broker.media(view, accepted) { dialog.isShowing }
        assertNull("OS permission alone does not approve a site", accepted.outcome)
        click("允许")
        assertEquals("granted", accepted.outcome)
        assertEquals(listOf(camera), accepted.granted)

        val refused = Capture("https://jwxt.neu.edu.cn/", camera)
        broker.media(view, refused) { dialog.isShowing }
        click("不允许")
        assertEquals("denied", refused.outcome)

        for (origin in listOf("http://jwxt.neu.edu.cn/", "https://other.neu.edu.cn/", "https://jwxt.neu.edu.cn.evil.example/", "https://jwxt.neu.edu.cn:444/")) {
          val blocked = Capture(origin, camera)
          broker.media(view, blocked) { true }
          assertEquals("untrusted or cross-origin request: $origin", "denied", blocked.outcome)
        }
        val unknown = Capture("https://jwxt.neu.edu.cn/", "android.webkit.resource.PROTECTED_MEDIA_ID")
        broker.media(view, unknown) { true }
        assertEquals("unknown resources are never forwarded", "denied", unknown.outcome)

        val canceled = Capture("https://jwxt.neu.edu.cn/", camera)
        broker.media(view, canceled) { true }
        val overlapping = Capture("https://jwxt.neu.edu.cn/", camera)
        broker.media(view, overlapping) { true }
        assertEquals("one prompt at a time", "denied", overlapping.outcome)
        broker.cancel(overlapping)
        assertNull("unrelated cancellation cannot affect the pending request", canceled.outcome)
        broker.cancel(canceled)
        assertEquals("denied", canceled.outcome)

        val hidden = Capture("https://jwxt.neu.edu.cn/", camera)
        var visible = true
        broker.media(view, hidden) { visible }
        visible = false
        click("允许")
        assertEquals("late approval cannot reach a hidden/replaced view", "denied", hidden.outcome)
        val invisible = Capture("https://jwxt.neu.edu.cn/", camera)
        broker.media(view, invisible) { false }
        assertEquals("hidden views cannot prompt", "denied", invisible.outcome)

        var location: Boolean? = null
        var retained: Boolean? = null
        broker.location(view, "https://jwxt.neu.edu.cn/", GeolocationPermissions.Callback { _, allow, retain -> location = allow; retained = retain }) { true }
        assertNull(location)
        click("允许")
        // Fine permission is intentionally absent: Android approximate consent is sufficient.
        assertEquals(true, location)
        assertEquals(false, retained)
      } finally {
        broker.cancel()
        dialog.dismiss()
        view.destroy()
      }
    }
  }
}
