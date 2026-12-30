package hu.petidev.reframe.android

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import hu.petidev.reframe.android.push.PushMessage
import hu.petidev.reframe.android.servers.CheckResult
import hu.petidev.reframe.android.servers.Failure
import hu.petidev.reframe.android.servers.Origin
import hu.petidev.reframe.android.servers.Parsed
import hu.petidev.reframe.android.servers.Scheme
import hu.petidev.reframe.android.servers.ServerCheck
import hu.petidev.reframe.android.servers.TestServer.Companion.answering
import hu.petidev.reframe.android.servers.parseAddress
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

/** Android's own JSON parser has no limit for the depth, unlike the one of the unit tests. */
@RunWith(AndroidJUnit4::class)
class JsonOnDeviceTest {
    private fun deep(length: Int) = """{"v":1,"title":"a","message":"b","x":""" + "[".repeat(length)

    @Test
    fun aDeepAnswerToTheCheckIsNoReframe() {
        // As long as the app reads.
        answering(200, deep(60_000)).use { server ->
            val address = (parseAddress("http://127.0.0.1:${server.port}") as Parsed.Ok).address
            val origin = Origin(Scheme.HTTP, "127.0.0.1", server.port)
            assertEquals(CheckResult.Failed(origin, Failure.NotReframe(200)), ServerCheck().check(address))
        }
    }

    @Test
    fun aDeepPushMessageIsDropped() {
        // The library gives messages to the main thread, whose stack is larger.
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            assertNull(PushMessage.parse(deep(500_000).toByteArray()))
        }
    }
}
