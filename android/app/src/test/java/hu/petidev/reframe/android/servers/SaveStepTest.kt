package hu.petidev.reframe.android.servers

import hu.petidev.reframe.android.certs.Question
import hu.petidev.reframe.android.certs.TestCertificate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SaveStepTest {
    private val nas = Server("one", "NAS", Origin.parse("http://nas:8765")!!)
    private val pc = Server("two", "PC", Origin.parse("https://pc")!!)
    private val saved = listOf(nas, pc)

    private fun typed(text: String): Address = (parseAddress(text) as Parsed.Ok).address

    private fun found(origin: Origin) = CheckResult.Found(origin)

    @Test
    fun aWrongAddressIsNeverChecked() {
        assertEquals(SaveStep.Invalid(AddressProblem.USER), beforeCheck("http://a:b@nas", null, saved))
    }

    @Test
    fun anOriginThatIsSavedAlreadyIsSaidSo() {
        assertEquals(SaveStep.Taken(nas), beforeCheck("HTTP://NAS:8765/", null, saved))
        assertEquals(SaveStep.Taken(pc), beforeCheck("https://pc:443", nas, saved))
        // Without a scheme, only the check knows the origin.
        val address = typed("nas:8765")
        assertEquals(SaveStep.Check(address), beforeCheck("nas:8765", null, saved))
        assertEquals(SaveStep.Taken(nas), afterCheck(address, found(nas.origin), null, saved))
    }

    @Test
    fun aNewNameAloneNeedsNoCheck() {
        assertEquals(SaveStep.Rename, beforeCheck("http://nas:8765", nas, saved))
        assertEquals(
            SaveStep.Check(typed("http://nas:9000")),
            beforeCheck("http://nas:9000", nas, saved),
        )
        assertEquals(SaveStep.Check(typed("nas:8765")), beforeCheck("nas:8765", nas, saved))
    }

    @Test
    fun httpThatWasNotAskedForNeedsASecondSave() {
        val plain = Origin.parse("http://new:8765")!!
        assertEquals(SaveStep.Confirm(plain), afterCheck(typed("new:8765"), found(plain), null, saved))
        assertEquals(SaveStep.Save(plain), afterCheck(typed("http://new:8765"), found(plain), null, saved))
        val secure = Origin.parse("https://new:8765")!!
        assertEquals(SaveStep.Save(secure), afterCheck(typed("new:8765"), found(secure), null, saved))
        // The same server under its own entry.
        assertEquals(SaveStep.Confirm(nas.origin), afterCheck(typed("nas:8765"), found(nas.origin), nas, saved))
    }

    @Test
    fun anAcceptedCertificateIsSavedWithItsServer() {
        val origin = Origin.parse("https://new")!!
        val step = afterCheck(typed("new"), CheckResult.Found(origin, "ab"), null, saved)
        assertEquals(SaveStep.Save(origin, "ab"), step)
    }

    @Test
    fun anUnknownCertificateIsAskedAboutUnlessTheServerIsSavedAlready() {
        val leaf = TestCertificate().leaf
        fun failed(origin: Origin) = CheckResult.Failed(origin, Failure.Untrusted(Question(origin, leaf, null)))
        val new = failed(Origin.parse("https://new")!!)
        assertEquals(new, (afterCheck(typed("new"), new, null, saved) as SaveStep.Ask).failed)
        assertEquals(SaveStep.Taken(pc), afterCheck(typed("pc"), failed(pc.origin), null, saved))
        assertTrue(afterCheck(typed("pc"), failed(pc.origin), pc, saved) is SaveStep.Ask)
        val silent = CheckResult.Failed(pc.origin, Failure.NoAnswer)
        assertEquals(SaveStep.Failed(silent), afterCheck(typed("pc"), silent, null, saved))
    }
}
