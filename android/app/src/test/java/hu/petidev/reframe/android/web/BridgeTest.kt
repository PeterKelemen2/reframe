package hu.petidev.reframe.android.web

import java.io.ByteArrayOutputStream
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BridgeTest {
    private val seen = mutableListOf<String>()
    private var inFront = true
    private val host = object : PageHost {
        override fun newPage() {
            seen.add("newPage")
        }

        override fun heard() = Unit

        override fun switchServer(): Boolean {
            seen.add("switchServer")
            return inFront
        }

        override fun theme(dark: Boolean) {
            seen.add("theme $dark")
        }

        override fun overlay(open: Boolean) {
            seen.add("overlay $open")
        }

        override fun backDone(handled: Boolean) {
            seen.add("backDone $handled")
        }
    }
    private val chosen = mutableListOf<String>()
    private val saving = Saving({ name, _ -> chosen.add(name) }, { it.run() }, { it.run() }, { _, _ -> })
    private val push = object : PagePush {
        override fun state(answer: Answer) = answer.ok("on" to false)

        override fun turnOn(publicKey: Any?, way: Any?, answer: Answer) {
            seen.add("turnOn $publicKey $way")
            answer.failed("busy")
        }

        override fun registered(device: Any?, answer: Answer) {
            seen.add("registered $device")
            answer.ok()
        }

        override fun turnOff(answer: Answer) {
            seen.add("turnOff")
            answer.ok()
        }

        override fun openSettings(answer: Answer) {
            seen.add("openSettings")
            answer.ok()
        }
    }
    private val bridge = Bridge(host, saving, push, "0.14.0")
    private val sent = mutableListOf<String>()

    private fun receive(text: String) = bridge.receive(text) { sent.add(it) }

    private fun answer(text: String): JSONObject {
        sent.clear()
        receive(text)
        return JSONObject(sent.single())
    }

    @Test
    fun helloGetsTheVersionAndTheFeatures() {
        val answer = answer("""{"id":1,"type":"hello","bridge":1}""")
        assertEquals(1, answer.get("id"))
        assertEquals(true, answer.get("ok"))
        assertEquals(1, answer.get("bridge"))
        assertEquals("0.14.0", answer.get("app"))
        assertEquals("""["back","push","save","servers","theme"]""", answer.getJSONArray("features").toString())
        assertEquals(listOf("newPage"), seen)
        assertEquals(1, answer("""{"id":1,"type":"hello","bridge":2}""").get("bridge"))
    }

    @Test
    fun aRequestThatIsNotKnownGetsAnAnswerAndANoticeNone() {
        for (type in listOf("\"reboot\"", "\"theme\"", "\"\"", "7", "null")) {
            val answer = answer("""{"id":9007199254740991,"type":$type}""")
            assertEquals(9007199254740991, answer.get("id"))
            assertEquals(false, answer.get("ok"))
            assertEquals("unknown_type", answer.get("error"))
        }
        sent.clear()
        receive("""{"type":"later"}""")
        receive("""{"type":"switchServer"}""")
        receive("""{"type":"saveStart","name":"a","mime":"a/b","size":1}""")
        assertEquals(emptyList<String>(), sent + seen + chosen)
    }

    @Test
    fun whatIsNoMessageIsIgnored() {
        val junk = listOf("", "{", "null", "7", "[1]", "\"x\"", "{}", """{"id":null,"type":"hello"}""", """{"id":"1","type":"hello"}""")
        junk.forEach(::receive)
        for (type in listOf("theme", "overlay", "backDone")) {
            receive("""{"type":"$type"}""")
            receive("""{"type":"$type","dark":1,"open":"true","handled":null}""")
        }
        assertEquals(emptyList<String>(), sent + seen)
    }

    @Test
    fun theNoticesReachTheScreen() {
        receive("""{"type":"theme","dark":true,"later":1}""")
        receive("""{"type":"overlay","open":true}""")
        receive("""{"type":"overlay","open":false}""")
        receive("""{"type":"backDone","handled":false}""")
        assertEquals(listOf("theme true", "overlay true", "overlay false", "backDone false"), seen)
        assertEquals(emptyList<String>(), sent)
        assertTrue(answer("""{"id":2,"type":"switchServer"}""").getBoolean("ok"))
        assertEquals("switchServer", seen.last())
        inFront = false
        assertEquals("failed", answer("""{"id":3,"type":"switchServer"}""").get("error"))
    }

    @Test
    fun aNoticeOfTheAppGoesToThePageThatSaidHello() {
        bridge.notify("back")
        assertFalse(bridge.greeted)
        assertEquals(emptyList<String>(), sent)
        val old = mutableListOf<String>()
        bridge.receive("""{"id":1,"type":"hello","bridge":1}""") { old.add(it) }
        old.clear()
        receive("""{"id":1,"type":"hello","bridge":1}""")
        sent.clear()
        bridge.notify("back")
        assertEquals(listOf("""{"type":"back"}"""), sent)
        assertEquals(emptyList<String>(), old)
        bridge.newPage()
        bridge.notify("back")
        assertEquals(1, sent.size)
    }

    @Test
    fun thePushRequestsReachTheirPlace() {
        assertFalse(answer("""{"id":1,"type":"pushState"}""").getBoolean("on"))
        assertEquals("busy", answer("""{"id":2,"type":"pushOn","publicKey":"k=","way":"google"}""").get("error"))
        for (type in listOf("pushRegistered", "pushOff", "pushSettings")) {
            assertTrue(answer("""{"id":3,"type":"$type","device":7}""").getBoolean("ok"))
        }
        assertEquals(listOf("turnOn k= google", "registered 7", "turnOff", "openSettings"), seen)
    }

    @Test
    fun aNoticeCanHaveFields() {
        receive("""{"id":1,"type":"hello"}""")
        sent.clear()
        bridge.notify("open", "path" to "/queue")
        val notice = JSONObject(sent.single())
        assertEquals("open", notice.get("type"))
        assertEquals("/queue", notice.get("path"))
        assertFalse(notice.has("id"))
    }

    @Test
    fun theThreeStepsOfAFile() {
        receive("""{"id":3,"type":"saveStart","name":"a.json","mime":"application/json","size":3}""")
        assertEquals(listOf("a.json"), chosen)
        val written = ByteArrayOutputStream()
        saving.chosen(object : Place {
            override fun open() = written

            override fun isEmpty() = true

            override fun remove() = error("removed")
        })
        val file = JSONObject(sent.single()).getInt("file")
        assertTrue(answer("""{"id":4,"type":"saveChunk","file":$file,"data":"YWJj"}""").getBoolean("ok"))
        assertTrue(answer("""{"id":5,"type":"saveEnd","file":$file}""").getBoolean("ok"))
        assertEquals("abc", written.toString("UTF-8"))
    }
}
