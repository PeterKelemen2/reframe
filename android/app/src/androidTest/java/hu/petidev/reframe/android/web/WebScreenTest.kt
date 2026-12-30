package hu.petidev.reframe.android.web

import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import hu.petidev.reframe.android.ReframeApp
import hu.petidev.reframe.android.Shown
import hu.petidev.reframe.android.certs.TestCertificate
import hu.petidev.reframe.android.certs.TlsSite
import hu.petidev.reframe.android.servers.Origin
import hu.petidev.reframe.android.servers.Server
import hu.petidev.reframe.android.servers.TestServer
import org.json.JSONObject
import org.junit.After
import org.junit.Assume.assumeTrue
import org.junit.Before

/** For the tests of the web screen with a real WebView and servers of the test. */
abstract class WebScreenTest {
    protected val context: ReframeApp = ApplicationProvider.getApplicationContext()
    protected val book = context.book
    protected val instrumentation = InstrumentationRegistry.getInstrumentation()!!
    protected lateinit var scenario: ActivityScenario<WebActivity>
    private val sites = mutableListOf<TlsSite>()
    protected val certificate = TestCertificate("nas")

    @Before
    fun needsProfiles() {
        assumeTrue("this WebView is too old for the app", onMain { Profiles.supported(context) })
    }

    @After
    fun clean() {
        if (::scenario.isInitialized) scenario.close()
        sites.forEach(TlsSite::close)
        onMain { book.store.servers().forEach { book.remove(it.id) } }
    }

    protected fun <T> onMain(block: () -> T): T {
        var result: Result<T>? = null
        instrumentation.runOnMainSync { result = runCatching(block) }
        return result!!.getOrThrow()
    }

    protected fun site(certificate: TestCertificate, answer: (String) -> TlsSite.Reply?) =
        TlsSite(certificate, answer).also(sites::add)

    protected fun save(site: TlsSite, accepted: TestCertificate?): Server =
        onMain { book.add("NAS", Origin.parse(site.origin)!!, accepted?.sha256) }

    protected fun open(server: Server) {
        scenario = ActivityScenario.launch(WebActivity.intent(context, server.id))
    }

    protected fun webView(view: View): WebView? =
        view as? WebView ?: (view as? ViewGroup)?.let { group ->
            (0 until group.childCount).firstNotNullOfOrNull { webView(group.getChildAt(it)) }
        }

    /**
     * `ActivityScenario.onActivity` waits until the main thread rests, and it never does while the page
     * moves something.
     */
    protected fun <T : Any> onScreen(block: (WebActivity) -> T): T = Shown.await("the app's screen is gone") {
        onMain {
            val screens = ActivityLifecycleMonitorRegistry.getInstance()
            listOf(Stage.RESUMED, Stage.PAUSED, Stage.STOPPED)
                .firstNotNullOfOrNull { stage -> screens.getActivitiesInStage(stage).firstNotNullOfOrNull { it as? WebActivity } }
                ?.let(block)
        }
    }

    protected fun <T : Any> onWebView(block: (WebView) -> T): T = onScreen { block(webView(it.window.decorView)!!) }

    private fun send(code: String): () -> String? {
        var value: String? = null
        onScreen { screen -> webView(screen.window.decorView)?.evaluateJavascript(code) { value = it } ?: Unit }
        return { value }
    }

    protected fun run(code: String): String? = Shown.await("no answer of the page to: $code", send(code))

    /** Waits until the page's [code] gives [wanted], as JSON. */
    protected fun awaitRun(wanted: String, code: String) {
        var last: String? = null
        Shown.await({ "$code: $last, not $wanted" }) {
            // A page that goes away takes the question with it.
            val answer = send(code)
            for (i in 1..20) if (answer() == null) Thread.sleep(50)
            last = answer()
            if (last == wanted) true else null
        }
    }

    /** A finger on an element of the page. */
    protected fun tap(selector: String) {
        awaitDrawn()
        val middle = "(() => { const b = document.querySelector('$selector').getBoundingClientRect(); " +
            "return { x: b.x + b.width / 2, y: b.y + b.height / 2 } })()"
        tap(JSONObject(run(middle)!!))
    }

    /** A finger finds nothing in a page that is loaded and not yet drawn, or behind another window. */
    private fun awaitDrawn() {
        Shown.await("the page is not in front") { if (onWebView { it.hasWindowFocus() }) true else null }
        var drawn = false
        onWebView {
            it.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) {
                    drawn = true
                }
            })
        }
        Shown.await("the page is not drawn") { if (drawn) true else null }
    }

    /** A finger on the place [at], `x` and `y` as the page counts them. */
    protected fun tap(at: JSONObject) {
        val (left, top, scale) = onWebView { view ->
            val corner = IntArray(2).also(view::getLocationOnScreen)
            listOf(corner[0].toFloat(), corner[1].toFloat(), view.resources.displayMetrics.density)
        }
        Shown.tap(left + at.getDouble("x").toFloat() * scale, top + at.getDouble("y").toFloat() * scale)
    }

    protected fun html(body: String) = TlsSite.Reply("text/html", "<!doctype html>$VIEWPORT$body".toByteArray())

    protected fun bridged(body: String = "") = html("<script>$BRIDGE</script><title>bridged</title>$body")

    /** A server of [pages]; it answers the app's own check as Reframe does. */
    protected fun reframe(vararg pages: Pair<String, TlsSite.Reply>): TlsSite {
        val all = pages.toMap()
        return site(certificate) { path ->
            if (path == "/api/health") TlsSite.Reply("application/json", TestServer.HEALTH.toByteArray()) else all[path]
        }
    }

    protected fun show(site: TlsSite): Server = save(site, certificate).also(::open)

    /** The answer of the app to a request of the page. */
    protected fun ask(type: String, fields: String = "{}"): JSONObject {
        run("window.answer = null; ask('$type', $fields).then((a) => { window.answer = a }); 1")
        return JSONObject(Shown.await("no answer to $type") { run("window.answer")!!.takeIf { it != "null" } })
    }

    protected companion object {
        /** The body begins well below the status bar: a finger there never reaches the page. */
        const val VIEWPORT = "<meta name=viewport content='width=device-width, initial-scale=1, viewport-fit=cover'>" +
            "<style>body { margin: 100px 40px }</style>"

        /** The least of a page that knows the bridge. */
        const val BRIDGE = """
            window.heard = [];
            window.notices = [];
            const waiting = new Map();
            let last = 0;
            addEventListener('message', (e) => heard.push(e.data));
            reframeAndroid.onmessage = (event) => {
              const message = JSON.parse(event.data);
              if (message.id !== undefined) return waiting.get(message.id)(message);
              notices.push(message.type + (message.path ?? ''));
              if (message.type !== 'back') return;
              const handled = window.sheet === true;
              window.sheet = false;
              if (handled) tell('overlay', { open: false });
              tell('backDone', { handled });
            };
            function tell(type, fields) { reframeAndroid.postMessage(JSON.stringify({ type, ...fields })) }
            function ask(type, fields) {
              const id = ++last;
              reframeAndroid.postMessage(JSON.stringify({ id, type, ...fields }));
              return new Promise((resolve) => waiting.set(id, resolve));
            }
            ask('hello', { bridge: 1 });
        """
    }
}
