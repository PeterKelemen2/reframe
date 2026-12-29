package hu.petidev.reframe.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class JsonTest {
    @Test
    fun anObjectIsReadAndAnythingElseIsNull() {
        assertEquals(1, parseObject("""{"a":1}""")!!.get("a"))
        for (text in listOf("", "{", "null", "7", "[1]", "\"x\"")) assertNull(text, parseObject(text))
    }

    @Test
    fun manyBracketsAreRefusedWhereverTheyAre() {
        fun flat(count: Int) = """{"a":[${List(count) { "{}" }.joinToString()}]}"""
        assertNotNull(parseObject(flat(400)))
        assertNull(parseObject(flat(500)))
        assertNotNull(parseObject("""{"title":"${"[".repeat(255)}"}"""))
    }
}
