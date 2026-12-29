package hu.petidev.reframe.android.push

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PushMessageTest {
    private fun parse(text: String) = PushMessage.parse(text.toByteArray())

    @Test
    fun theMessagesOfTheServer() {
        assertEquals(
            PushMessage("Job done", "<b>é😀.mkv</b>", "j1", 1800000000),
            parse("""{"v":1,"title":"Job done","message":"<b>é😀.mkv</b>","level":"success","job_id":"j1","at":1800000000,"later":[1]}"""),
        )
        assertEquals(
            PushMessage("Test from Reframe", "", "Test from Reframe", 1800000000, isTest = true),
            parse("""{"v":1,"title":"Test from Reframe","message":"","level":"info","job_id":null,"at":1800000000}"""),
        )
        assertEquals(
            PushMessage("Queue finished", "2 done.", "Queue finished", null),
            parse("""{"v":1,"title":"Queue finished","message":"2 done.","level":"info","job_id":null}"""),
        )
    }

    @Test
    fun whatIsNoMessageIsDropped() {
        val junk = listOf(
            "", "{", "null", "7", "[1]", "{}",
            """{"title":"a","message":""}""",
            """{"v":"1","title":"a","message":""}""",
            """{"v":2,"title":"a","message":""}""",
            """{"v":1,"message":"a"}""",
            """{"v":1,"title":" ","message":"a"}""",
            """{"v":1,"title":{},"message":"a"}""",
            """{"v":1,"title":"a","message":null}""",
        )
        for (text in junk) assertNull(text, parse(text))
        assertNull(PushMessage.parse(byteArrayOf(-1, 0, 7, -128)))
    }
}
