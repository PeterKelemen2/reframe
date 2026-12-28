package hu.petidev.reframe.android.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PickTypesTest {
    private fun types(vararg accept: String) = pickTypes(accept.toList()) { mapOf("json" to "application/json")[it] }

    @Test
    fun theTypesOfTheFieldAreAskedFor() {
        assertEquals(listOf("application/json"), types(".JSON", "application/json"))
        assertEquals(listOf("application/json", "image/*"), types(".json, image/*"))
    }

    @Test
    fun anEndingThatAndroidDoesNotKnowShowsEveryFile() {
        assertNull(types(".json", ".ass"))
        assertNull(types())
        assertNull(types(""))
    }
}
