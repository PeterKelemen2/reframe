package hu.petidev.reframe.android

import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.TextView
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import hu.petidev.reframe.android.certs.TestCertificate
import hu.petidev.reframe.android.certs.TlsSite
import hu.petidev.reframe.android.certs.fingerprintText
import hu.petidev.reframe.android.servers.Origin
import hu.petidev.reframe.android.servers.TestServer
import hu.petidev.reframe.android.servers.TestServer.Companion.answering
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MainActivityTest {
    // Not the launcher's intent: the runner starts the activity on top of its own, which
    // MainActivity takes for a second icon tap.
    private fun list() = MainActivity.listIntent(app)

    private val app = ApplicationProvider.getApplicationContext<ReframeApp>()

    @After
    fun clean() {
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            app.book.store.servers().forEach { app.book.remove(it.id) }
        }
    }

    @Test
    fun theFirstStartShowsTheForm() {
        ActivityScenario.launch<MainActivity>(list()).use { scenario ->
            assertEquals(Lifecycle.State.RESUMED, scenario.state)
            scenario.onActivity { activity ->
                val shown = activity.findViewById<TextView>(R.id.version)
                assertEquals("Version ${BuildConfig.VERSION_NAME}", shown.text.toString())
                assertEquals(View.VISIBLE, activity.findViewById<EditText>(R.id.address).visibility)
                // There is no list to go back to yet.
                assertEquals(View.GONE, activity.findViewById<View>(R.id.cancel).visibility)
            }
        }
    }

    @Test
    fun aTypedHttpAddressIsShownAsNotEncrypted() {
        ActivityScenario.launch<MainActivity>(list()).use { scenario ->
            scenario.onActivity { activity ->
                val address = activity.findViewById<EditText>(R.id.address)
                val warning = activity.findViewById<View>(R.id.unencrypted)
                address.setText("192.168.1.10")
                assertEquals(View.GONE, warning.visibility)
                address.setText("http://192.168.1.10")
                assertEquals(View.VISIBLE, warning.visibility)
            }
        }
    }

    /** Opens the form for the only server, from its menu in the list. */
    private fun edit() {
        Shown.click(Shown.app("server_more"))
        val row = Shown.await("no menu") { Shown.withText("Edit") }
        Shown.tap(row)
        Shown.await(Shown.app("address"))
    }

    @Test
    fun aServerWithoutANameIsCalledByItsNewAddress() {
        answering(200, TestServer.HEALTH).use { site ->
            val server = onMain { app.book.add("192.168.1.10:8765", Origin.parse("http://192.168.1.10:8765")!!) }
            ActivityScenario.launch<MainActivity>(list()).use { scenario ->
                edit()
                scenario.onActivity {
                    assertEquals("", it.findViewById<EditText>(R.id.name).text.toString())
                    it.findViewById<EditText>(R.id.address).setText("http://127.0.0.1:${site.port}")
                }
                Shown.click(Shown.app("save"))
                val saved = Shown.await("the address was not saved") {
                    app.book.store.find(server.id)?.takeIf { it.origin.port == site.port }
                }
                assertEquals("127.0.0.1:${site.port}", saved.name)

                onMain { app.book.rename(server.id, "NAS") }
                scenario.recreate()
                edit()
                scenario.onActivity { assertEquals("NAS", it.findViewById<EditText>(R.id.name).text.toString()) }
            }
        }
    }

    private fun <T> onMain(block: () -> T): T {
        var result: Result<T>? = null
        InstrumentationRegistry.getInstrumentation().runOnMainSync { result = runCatching(block) }
        return result!!.getOrThrow()
    }

    @Test
    fun theKeyboardLeadsFromTheAddressToTheNameAndThenSaves() {
        ActivityScenario.launch<MainActivity>(list()).use { scenario ->
            scenario.onActivity { activity ->
                // The keyboard's own button for the field.
                fun EditText.press(): Int {
                    val info = EditorInfo()
                    val connection = onCreateInputConnection(info)!!
                    val action = info.imeOptions and EditorInfo.IME_MASK_ACTION
                    connection.performEditorAction(action)
                    return action
                }
                val address = activity.findViewById<EditText>(R.id.address)
                val name = activity.findViewById<EditText>(R.id.name)
                val error = activity.findViewById<View>(R.id.error)
                address.requestFocus()
                assertEquals(EditorInfo.IME_ACTION_NEXT, address.press())
                assertTrue("the name has no focus", name.isFocused)
                assertEquals("saved too early", View.GONE, error.visibility)
                assertEquals(EditorInfo.IME_ACTION_DONE, name.press())
                // There is no address yet.
                assertEquals(View.VISIBLE, error.visibility)
            }
        }
    }

    private fun shows(certificate: TestCertificate) {
        val text = fingerprintText(certificate.sha256)
        Shown.await("no question about it") { Shown.find(Shown.app("fingerprint"))?.takeIf { it.text.toString() == text } }
    }

    @Test
    fun aServerIsSavedWithTheCertificateThatTheUserAccepts() {
        val first = TestCertificate()
        val second = TestCertificate()
        val health = """{"version":"0.14.0","api_version":2,"instance":"abc","uptime":1.5}""".toByteArray()
        TlsSite(first) { TlsSite.Reply("application/json", health) }.use { site ->
            ActivityScenario.launch<MainActivity>(list()).use { scenario ->
                scenario.onActivity { it.findViewById<EditText>(R.id.address).setText("127.0.0.1:${site.port}") }
                Shown.click(Shown.app("save"))
                shows(first)
                Shown.back()
                Shown.awaitGone(Shown.YES)
                assertEquals(0, app.book.store.servers().size)
                scenario.onActivity {
                    assertEquals(View.VISIBLE, it.findViewById<View>(R.id.error).visibility)
                }

                // The certificate changes while the user reads: the yes was not for the second one.
                Shown.click(Shown.app("save"))
                shows(first)
                site.certificate = second
                Shown.click(Shown.YES)
                shows(second)
                assertEquals(fingerprintText(first.sha256), Shown.await(Shown.app("fingerprint_old")).text.toString())
                assertEquals(0, app.book.store.servers().size)
                assertEquals(emptyList<String>(), site.requests)

                Shown.click(Shown.YES)
                val saved = Shown.await("the server was not saved") { app.book.store.servers().firstOrNull() }
                assertEquals(second.sha256, saved.certificate)
                assertEquals(site.origin, saved.origin.toString())
                assertEquals("/api/health", site.requests.first())
            }
        }
    }
}
