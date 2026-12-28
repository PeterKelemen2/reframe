package hu.petidev.reframe.android

import android.view.View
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
import org.junit.After
import org.junit.Assert.assertEquals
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
