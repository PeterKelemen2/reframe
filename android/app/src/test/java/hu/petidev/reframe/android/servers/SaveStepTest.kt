package hu.petidev.reframe.android.servers

import org.junit.Assert.assertEquals
import org.junit.Test

class SaveStepTest {
    private val nas = Server("one", "NAS", Origin.parse("http://nas:8765")!!)
    private val pc = Server("two", "PC", Origin.parse("https://pc")!!)
    private val saved = listOf(nas, pc)

    private fun typed(text: String): Address = (parseAddress(text) as Parsed.Ok).address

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
        assertEquals(SaveStep.Taken(nas), afterCheck(address, nas.origin, null, saved))
    }

    @Test
    fun aNewNameAloneNeedsNoCheck() {
        assertEquals(SaveStep.Save(nas.origin), beforeCheck("http://nas:8765", nas, saved))
        assertEquals(
            SaveStep.Check(typed("http://nas:9000")),
            beforeCheck("http://nas:9000", nas, saved),
        )
        assertEquals(SaveStep.Check(typed("nas:8765")), beforeCheck("nas:8765", nas, saved))
    }

    @Test
    fun httpThatWasNotAskedForNeedsASecondSave() {
        val found = Origin.parse("http://new:8765")!!
        assertEquals(SaveStep.Confirm(found), afterCheck(typed("new:8765"), found, null, saved))
        assertEquals(SaveStep.Save(found), afterCheck(typed("http://new:8765"), found, null, saved))
        val secure = Origin.parse("https://new:8765")!!
        assertEquals(SaveStep.Save(secure), afterCheck(typed("new:8765"), secure, null, saved))
        // The same server under its own entry.
        assertEquals(SaveStep.Confirm(nas.origin), afterCheck(typed("nas:8765"), nas.origin, nas, saved))
    }
}
