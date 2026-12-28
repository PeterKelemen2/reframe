package hu.petidev.reframe.android.web

import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import hu.petidev.reframe.android.ReframeApp
import hu.petidev.reframe.android.Shown
import hu.petidev.reframe.android.certs.TestCertificate
import hu.petidev.reframe.android.certs.TlsSite
import hu.petidev.reframe.android.certs.fingerprintSpoken
import hu.petidev.reframe.android.certs.fingerprintText
import hu.petidev.reframe.android.servers.Origin
import hu.petidev.reframe.android.servers.Server
import java.util.Base64
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** The web screen with a real WebView, and servers that write down what reaches them. */
@RunWith(AndroidJUnit4::class)
class WebCertificatesTest {
    private val context = ApplicationProvider.getApplicationContext<ReframeApp>()
    private val book = context.book
    private val first = TestCertificate("first")
    private val second = TestCertificate("second")
    private val sites = mutableListOf<TlsSite>()
    private lateinit var scenario: ActivityScenario<WebActivity>

    @Before
    fun needsProfiles() {
        assumeTrue("this WebView is too old for the app", onMain { Profiles.supported(context) })
    }

    @After
    fun clean() {
        sites.forEach(TlsSite::close)
        onMain { book.store.servers().forEach { book.remove(it.id) } }
    }

    private fun <T> onMain(block: () -> T): T {
        var result: Result<T>? = null
        InstrumentationRegistry.getInstrumentation().runOnMainSync { result = runCatching(block) }
        return result!!.getOrThrow()
    }

    private fun site(certificate: TestCertificate) = TlsSite(certificate, ::page).also(sites::add)

    private fun page(path: String) =
        if (path.startsWith("/i.png")) {
            TlsSite.Reply("image/png", Base64.getDecoder().decode(PIXEL))
        } else {
            TlsSite.Reply("text/html", "<title>page of $path</title>".toByteArray())
        }

    private fun save(site: TlsSite, accepted: TestCertificate?): Server =
        onMain { book.add("NAS", Origin.parse(site.origin)!!, accepted?.sha256) }

    private fun stored(server: Server) = book.store.find(server.id)!!.certificate

    private fun open(server: Server) {
        scenario = ActivityScenario.launch(WebActivity.intent(context, server.id))
    }

    private fun webView(view: View): WebView? =
        view as? WebView ?: (view as? ViewGroup)?.let { group ->
            (0 until group.childCount).firstNotNullOfOrNull { webView(group.getChildAt(it)) }
        }

    private fun run(code: String): String? {
        var value: String? = null
        scenario.onActivity { activity ->
            webView(activity.window.decorView)!!.evaluateJavascript(code) { value = it }
        }
        return Shown.await("no answer of the page") { value }
    }

    private fun awaitPage(path: String = "/") {
        Shown.await("the page did not come") { if (run("document.title") == "\"page of $path\"") true else null }
    }

    /** What the page gets from [origin]: an image, a `fetch`, a WebSocket and a frame. */
    private fun tries(origin: String): Map<String, String> {
        run(
            """
            window.got = {};
            const image = new Image();
            image.onload = () => got.image = 'ok';
            image.onerror = () => got.image = 'refused';
            image.src = '$origin/i.png?' + Math.random();
            fetch('$origin/data').then(() => got.fetch = 'ok', () => got.fetch = 'refused');
            const live = new WebSocket('$origin'.replace('https', 'wss') + '/live');
            live.onmessage = () => got.live = 'ok';
            live.onerror = () => got.live = 'refused';
            const frame = document.createElement('iframe');
            frame.onload = () => got.frame = 'ok';
            frame.src = '$origin/frame';
            document.documentElement.append(frame);
            """.trimIndent().replace("const ", "var "),
        )
        fun got(name: String) = run("got.$name || ''")!!.trim('"')
        val three = listOf("image", "fetch", "live").associateWith { name ->
            Shown.await("no result for $name") { got(name).ifEmpty { null } }
        }
        // WebView says nothing about a refused frame.
        Thread.sleep(500)
        return three + ("frame" to got("frame").ifEmpty { "refused" })
    }

    private fun all(result: String) = listOf("image", "fetch", "live", "frame").associateWith { result }

    private fun noQuestion() {
        Thread.sleep(500)
        assertNull(Shown.find(Shown.YES))
    }

    private fun assertQuestion(now: TestCertificate, before: TestCertificate?) {
        val shown = Shown.await(Shown.app("fingerprint"))
        assertEquals(fingerprintText(now.sha256), shown.text.toString())
        assertEquals(fingerprintSpoken(now.sha256), shown.contentDescription.toString())
        val old = Shown.find(Shown.app("fingerprint_old"))
        assertEquals(before?.let { fingerprintText(it.sha256) }, old?.text?.toString())
    }

    @Test
    fun theQuestionComesOnceAndTheSecondStartIsSilent() {
        val site = site(first)
        val server = save(site, null)
        open(server)
        assertQuestion(first, before = null)
        assertEquals("first", Shown.await(Shown.app("certificate_name")).text.toString())
        assertEquals(emptyList<String>(), site.requests)
        assertNull(stored(server))

        Shown.click(Shown.YES)
        awaitPage()
        assertEquals(first.sha256, stored(server))
        assertEquals(all("ok"), tries(site.origin))
        noQuestion()
        scenario.close()

        site.dropConnections()
        open(server)
        awaitPage()
        assertEquals(all("ok"), tries(site.origin))
        noQuestion()
        // A loaded page is no sign that Android trusts the certificate.
        assertEquals(first.sha256, stored(server))
    }

    @Test
    fun anotherCertificateUnderAnOpenPageWarnsAndGetsNothing() {
        val site = site(first)
        val server = save(site, first)
        open(server)
        awaitPage()

        site.certificate = second
        site.dropConnections()
        val before = site.requests.size
        assertEquals(all("refused"), tries(site.origin))
        assertQuestion(second, before = first)
        Shown.back()
        Shown.awaitGone(Shown.YES)

        // The page goes on trying, and the user has said no.
        assertEquals(all("refused"), tries(site.origin))
        noQuestion()
        assertEquals(before, site.requests.size)
        assertEquals(first.sha256, stored(server))

        site.certificate = first
        assertEquals(all("ok"), tries(site.origin))
    }

    @Test
    fun anotherCertificateAtTheStartWarnsAndTheAcceptedOneIsOver() {
        val site = site(second)
        val server = save(site, first)
        open(server)
        assertQuestion(second, before = first)
        assertEquals(emptyList<String>(), site.requests)
        Shown.click(Shown.YES)
        awaitPage()
        assertEquals(second.sha256, stored(server))

        // WebView must not remember what is no longer accepted.
        site.certificate = first
        site.dropConnections()
        val before = site.requests.size
        assertEquals(all("refused"), tries(site.origin))
        assertQuestion(first, before = second)
        assertEquals(before, site.requests.size)
    }

    @Test
    fun otherHostsAndPortsGetNothingAlsoWithTheAcceptedCertificate() {
        val site = site(first)
        val samePhoneOtherPort = site(first)
        val other = site(second)
        open(save(site, first))
        awaitPage()
        assertEquals(all("ok"), tries(site.origin))

        val targets = listOf(samePhoneOtherPort.origin, other.origin, "https://localhost:${site.port}")
        val before = site.requests.size
        for (target in targets) assertEquals(target, all("refused"), tries(target))
        assertEquals(emptyList<String>(), samePhoneOtherPort.requests + other.requests)
        assertEquals(before, site.requests.size)
        noQuestion()
    }

    @Test
    fun aRedirectToAnotherServerGetsNothing() {
        for (certificate in listOf(first, second)) {
            val target = site(certificate)
            val site = site(first)
            site.answer = { path ->
                if (path == "/") TlsSite.Reply("text/plain", ByteArray(0), 302, "${target.origin}/") else page(path)
            }
            open(save(site, first))
            Shown.await("the redirect was not sent") { if ("/" in site.requests) true else null }
            Shown.await("the target was not tried") { if (target.connections.get() > 0) true else null }
            noQuestion()
            assertEquals(emptyList<String>(), target.requests)
            scenario.close()
        }
    }

    @Test
    fun whatIsAcceptedForOneServerIsAskedAboutAtAnotherAndANoLeavesTheScreen() {
        val site = site(first)
        val other = site(first)
        open(save(site, first))
        awaitPage()
        scenario.close()

        val server = save(other, null)
        open(server)
        assertQuestion(first, before = null)
        Shown.click(Shown.NO)
        Shown.await(Shown.app("add"))
        assertNull(stored(server))
        assertEquals(emptyList<String>(), other.requests)
    }

    @Test
    fun aTapOutsideIsANo() {
        val site = site(first)
        val server = save(site, null)
        open(server)
        assertQuestion(first, before = null)
        Shown.tapOutside(Shown.YES)
        Shown.await(Shown.app("add"))
        assertNull(stored(server))
        assertEquals(emptyList<String>(), site.requests)
    }

    @Test
    fun aYesToACertificateThatChangedAgainAcceptsNothing() {
        val site = site(first)
        val server = save(site, first)
        open(server)
        awaitPage()
        site.certificate = second
        site.dropConnections()
        assertEquals(all("refused"), tries(site.origin))
        assertQuestion(second, before = first)

        val third = TestCertificate("third")
        site.certificate = third
        val before = site.requests.size
        assertEquals(all("refused"), tries(site.origin))
        assertQuestion(second, before = first)
        Shown.click(Shown.YES)

        Shown.await("no question about the third") {
            Shown.find(Shown.app("fingerprint"))?.takeIf { it.text.toString() == fingerprintText(third.sha256) }
        }
        assertEquals(first.sha256, stored(server))
        assertEquals(before, site.requests.size)
        // The screen is made again, as after a change to dark: the question belongs to the old one.
        scenario.recreate()
        assertQuestion(third, before = first)
        Shown.click(Shown.NO)
        assertTrue(site.requests.size == before)
    }

    private companion object {
        const val PIXEL =
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    }
}
