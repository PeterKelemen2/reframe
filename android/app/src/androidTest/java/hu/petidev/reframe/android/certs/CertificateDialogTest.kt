package hu.petidev.reframe.android.certs

import android.view.KeyEvent
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import hu.petidev.reframe.android.MainActivity
import hu.petidev.reframe.android.Shown
import hu.petidev.reframe.android.servers.Origin
import java.util.concurrent.CopyOnWriteArrayList
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class CertificateDialogTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private lateinit var scenario: ActivityScenario<MainActivity>
    private val answers = CopyOnWriteArrayList<Boolean>()

    @Before
    fun start() {
        scenario = ActivityScenario.launch(MainActivity.listIntent(ApplicationProvider.getApplicationContext()))
    }

    @After
    fun end() {
        instrumentation.setInTouchMode(true)
        scenario.close()
    }

    private fun ask(certificate: TestCertificate = TestCertificate(), after: Long = 1_000): CertificateDialog {
        var dialog: CertificateDialog? = null
        scenario.onActivity {
            val question = Question(Origin.parse("https://nas")!!, certificate.leaf, null)
            dialog = CertificateDialog(it, question, after) { yes -> answers.add(yes) }
        }
        Shown.await(Shown.YES)
        return dialog!!
    }

    @Test
    fun enterOnAKeyboardAcceptsNothingAndTabGoesToTheNoFirst() {
        instrumentation.setInTouchMode(false)
        ask()
        Shown.await("nothing in the dialog has the focus") { Shown.focused() }
        instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_ENTER)
        Thread.sleep(500)
        assertEquals(emptyList<Boolean>(), answers)
        instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_TAB)
        instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_ENTER)
        Shown.await({ "the answers are $answers" }) { if (answers == listOf(false)) true else null }
    }

    @Test
    fun aTapThatWasMeantForThePageAcceptsNothing() {
        ask(after = 6_000)
        assertEquals(false, Shown.await(Shown.YES).isEnabled)
        Shown.tap(Shown.YES)
        assertEquals(emptyList<Boolean>(), answers)
        Shown.click(Shown.YES)
        Shown.await({ "the answers are $answers" }) { if (answers == listOf(true)) true else null }
    }

    @Test
    fun aQuestionThatIsTakenBackHasNoAnswer() {
        val dialog = ask()
        scenario.onActivity { dialog.close() }
        Shown.awaitGone(Shown.YES)
        assertEquals(emptyList<Boolean>(), answers)
    }

    @Test
    fun noNameInACertificateHidesOrBreaksTheQuestion() {
        val names = mapOf(
            "\u202Emoc.knab\n\nVerified" to "moc.knab Verified",
            null to "nas.example",
            "" to "nas.example",
            "שרת" to "שרת",
            "a, CN=b + O=\"c\" \\" to "a, CN=b + O=\"c\" \\",
            "=;<>" to "=;<>",
            "x".repeat(20_000) to "x".repeat(64) + "…",
        )
        for ((name, shown) in names) {
            val dialog = ask(TestCertificate(name, listOf("nas.example")))
            assertEquals(shown, Shown.await(Shown.app("certificate_name")).text.toString())
            scenario.onActivity { dialog.close() }
            Shown.awaitGone(Shown.YES)
        }
    }
}
