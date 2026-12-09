package cn.neu.portal.desktop

import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.inspector.WindowInspector
import android.webkit.WebView
import android.widget.Button
import android.widget.TextView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import java.io.BufferedReader
import java.io.IOException
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.URI
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Actual HTTP responses through a loopback-only proxy in the disposable emulator.
 * CDP fulfill(503) does not reliably trigger Android's onReceivedHttpError.
 * No campus endpoint is contacted and no production test hook is installed.
 */
@RunWith(AndroidJUnit4::class)
class BrowserRecoveryTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()

    private fun <T> onMain(action: () -> T): T {
        val result = AtomicReference<T>()
        instrumentation.runOnMainSync { result.set(action()) }
        return result.get()
    }

    private fun descendants(view: View): List<View> = listOf(view) +
        if (view is ViewGroup) (0 until view.childCount).flatMap { descendants(view.getChildAt(it)) } else emptyList()

    private fun views(): List<View> = WindowInspector.getGlobalWindowViews().flatMap { descendants(it) }

    private fun mainView(): WebView? = views().filterIsInstance<WebView>().firstOrNull {
        val host = try { URI(it.url ?: "").host } catch (_: Exception) { null }
        host == "tauri.localhost" || host == "localhost"
    }

    private fun awaitUi(description: String, predicate: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
        while (System.nanoTime() < deadline) {
            if (onMain(predicate)) return
            Thread.sleep(50)
        }
        fail(description)
    }

    @Test fun mainDocumentErrorAndRetryDoNotTreatSubresourceErrorsAsPageFailure() {
        assertTrue("test WebView supports an isolated proxy", WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE))
        val mainRequests = AtomicInteger()
        val childRequests = AtomicInteger()
        val serverFailure = AtomicReference<Throwable>()
        val server = ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"))
        val worker = thread(isDaemon = true, name = "browser-http-fixture") {
            while (!server.isClosed) {
                var phase = "accepting a connection"
                try {
                    server.accept().use { socket ->
                        socket.soTimeout = 5000
                        phase = "reading the request"
                        val request = readFixtureRequest(socket.getInputStream().bufferedReader()) ?: return@use
                        val path = URI(request.split(' ')[1]).path
                        val status: Int
                        val body: String
                        when (path) {
                            "/native-http-error" -> {
                                status = if (mainRequests.incrementAndGet() == 1) 503 else 200
                                body = if (status == 503) "<title>Unavailable fixture</title>Unavailable" else
                                    "<title>Recovered fixture</title>Recovered<iframe src='/child-error'></iframe>"
                            }
                            "/child-error" -> { childRequests.incrementAndGet(); status = 503; body = "Subframe unavailable" }
                            else -> { status = 200; body = "" }
                        }
                        phase = "writing HTTP $status for $path"
                        writeFixtureResponse(socket.getOutputStream(), status, body)
                    }
                } catch (error: Exception) {
                    if (!server.isClosed) serverFailure.compareAndSet(null, IOException("Loopback fixture failed while $phase", error))
                }
            }
        }
        val scenario = ActivityScenario.launch(MainActivity::class.java)
        Log.i("NEU_BROWSER_RECOVERY", "activity started")
        try {
            awaitUi("main application renders before invoking its real service command") { mainView()?.progress == 100 }
            Log.i("NEU_BROWSER_RECOVERY", "main ready")
            val configured = CountDownLatch(1)
            onMain {
                ProxyController.getInstance().setProxyOverride(
                    ProxyConfig.Builder().addProxyRule("127.0.0.1:${server.localPort}").build(),
                    { it.run() }, { configured.countDown() })
            }
            assertTrue("proxy installed", configured.await(10, TimeUnit.SECONDS))
            Log.i("NEU_BROWSER_RECOVERY", "proxy ready")
            onMain {
                mainView()!!.evaluateJavascript("window.__TAURI_INTERNALS__.invoke('open_service', {name:'HTTP recovery fixture',url:'http://jwxt.neu.edu.cn/native-http-error'})", null)
            }
            awaitUi("real HTTP 503 is visible in the production native error label") {
                views().filterIsInstance<TextView>().any { it.visibility == View.VISIBLE && it.text.startsWith("网页返回 HTTP 503") }
            }
            Log.i("NEU_BROWSER_RECOVERY", "HTTP 503 visible")
            assertEquals("first document really reached the local proxy", 1, mainRequests.get())
            onMain { views().filterIsInstance<Button>().single { it.contentDescription == "重新加载" }.performClick() }
            awaitUi("native reload requests a fresh document and completes its failing subframe") {
                mainRequests.get() == 2 && childRequests.get() == 1 && views().filterIsInstance<WebView>().any {
                    it.url == "http://jwxt.neu.edu.cn/native-http-error" && it.title == "Recovered fixture" && it.progress == 100
                }
            }
            onMain {
                assertFalse("subframe 503 must not report the recovered main page as failed", views().filterIsInstance<TextView>().any {
                    it.visibility == View.VISIBLE && it.text.startsWith("网页返回 HTTP")
                })
            }
            serverFailure.get()?.let { throw AssertionError("loopback fixture has a transport error", it) }
            Log.i("NEU_BROWSER_RECOVERY", "recovered; subframe isolated")
        } catch (error: Throwable) {
            Log.e("NEU_BROWSER_RECOVERY", "failed; main=${mainRequests.get()} child=${childRequests.get()} server=${serverFailure.get()}", error)
            throw error
        } finally {
            try {
                onMain { mainView()?.evaluateJavascript("window.__TAURI_INTERNALS__.invoke('close_service_window', {label:'service-native'})", null) }
                awaitUi("service window is released before clearing the proxy") { views().filterIsInstance<Button>().none { it.contentDescription == "重新加载" } }
                val cleared = CountDownLatch(1)
                onMain { ProxyController.getInstance().clearProxyOverride({ it.run() }, { cleared.countDown() }) }
                assertTrue("proxy removed", cleared.await(10, TimeUnit.SECONDS))
            } finally {
                // Closing Tauri's last Activity can terminate the whole process,
                // including the instrumentation runner before it reports results.
                // Instrumentation owns the Activity lifetime; release only our fixtures.
                server.close()
                worker.join(1000)
                // Satisfy Android's stopped-before-process-kill contract without
                // destroying the last Tauri Activity ahead of runner reporting.
                scenario.moveToState(androidx.lifecycle.Lifecycle.State.CREATED)
                Log.i("NEU_BROWSER_RECOVERY", "fixture cleanup complete; host stopped")
            }
        }
    }
}

// A speculative/cancelled connection may close before submitting a complete HTTP request.
// It has not requested a response; never advance a route counter or write to it.
private fun readFixtureRequest(reader: BufferedReader): String? {
    val request = reader.readLine() ?: return null
    repeat(100) {
        val header = reader.readLine() ?: return null
        if (header.isEmpty()) return request
    }
    throw IOException("Fixture request headers exceed the limit")
}

// SocketOutputStream is unbuffered. Do not expose the status line before submitting the
// tiny body: WebView can act on an HTTP error and abandon the response between two writes.
private fun writeFixtureResponse(out: OutputStream, status: Int, body: String) {
    val bytes = "<!doctype html>$body".toByteArray(Charsets.UTF_8)
    val reason = if (status == 503) "Service Unavailable" else "OK"
    val headers = "HTTP/1.1 $status $reason\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${bytes.size}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
    out.write(headers.toByteArray(Charsets.US_ASCII) + bytes)
}
