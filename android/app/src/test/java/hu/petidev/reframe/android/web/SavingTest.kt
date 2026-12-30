package hu.petidev.reframe.android.web

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import java.util.Base64
import java.util.concurrent.Executor
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SavingTest {
    private class Target(private val failAt: String? = null, private val empty: Boolean = true) : Place {
        val bytes = ByteArrayOutputStream()
        var closed = false
        var removed = false

        private fun step(name: String) {
            if (failAt == name) throw IOException(name)
        }

        override fun open(): OutputStream {
            if (failAt == "provider") throw SecurityException("not yours")
            step("open")
            return object : OutputStream() {
                override fun write(byte: Int) = error("one by one")

                override fun write(data: ByteArray, from: Int, count: Int) {
                    step("write")
                    bytes.write(data, from, count)
                }

                override fun close() {
                    closed = true
                    step("close")
                }
            }
        }

        override fun isEmpty() = empty

        override fun remove() {
            removed = true
        }
    }

    /** Runs what it was given when told to. */
    private class Later : Executor {
        val tasks = ArrayDeque<Runnable>()
        var atOnce = true

        override fun execute(task: Runnable) {
            tasks.add(task)
            if (atOnce) run()
        }

        fun run() {
            while (tasks.isNotEmpty()) tasks.removeFirst().run()
        }
    }

    private val asked = mutableListOf<Pair<String, String>>()
    private var shows = true
    private val work = Later()
    private val timers = mutableListOf<() -> Unit>()
    private val answers = mutableMapOf<Int, JSONObject>()
    private var id = 0
    private val saving = Saving(
        choose = { name, mime ->
            asked.add(name to mime)
            shows
        },
        work = work,
        main = { it.run() },
        later = { _, task -> timers.add(task) },
    )

    /** Sends one request and gives its number: [answers] has the answer, if there is one. */
    private fun send(request: (Answer) -> Unit): Int {
        val number = ++id
        request(Answer(number) { text -> check(answers.put(number, JSONObject(text)) == null) { "two answers" } })
        return number
    }

    private fun start(size: Any? = 5, name: Any? = "a.json", mime: Any? = "application/json") =
        send { saving.start(name, mime, size, it) }

    private fun chunk(file: Any?, data: Any?) = send { saving.chunk(file, data, it) }

    private fun chunk(file: Any?, bytes: ByteArray) = chunk(file, Base64.getEncoder().encodeToString(bytes))

    private fun end(file: Any?) = send { saving.end(file, it) }

    private fun assertOk(request: Int) = assertTrue("${answers[request]}", answers[request]!!.getBoolean("ok"))

    private fun assertError(code: String, request: Int) {
        assertFalse(answers[request]!!.getBoolean("ok"))
        assertEquals(code, answers[request]!!.getString("error"))
    }

    /** The number of an open file of [size] bytes in [target]. */
    private fun open(target: Place, size: Any = 5): Int {
        val request = start(size)
        saving.chosen(target)
        assertOk(request)
        return answers[request]!!.getInt("file")
    }

    @Test
    fun theChunksArriveInOrderAndTheFileIsClosedBeforeTheAnswer() {
        val target = Target()
        val bytes = ByteArray(500_000) { (it * 31).toByte() }
        val file = open(target, bytes.size)
        assertEquals(listOf("a.json" to "application/json"), asked)
        for (at in bytes.indices step 192_000) {
            assertOk(chunk(file, bytes.copyOfRange(at, minOf(at + 192_000, bytes.size))))
        }
        work.atOnce = false
        val end = end(file)
        assertFalse(end in answers)
        work.run()
        assertOk(end)
        assertTrue(target.closed)
        assertFalse(target.removed)
        assertArrayEquals(bytes, target.bytes.toByteArray())
        // What comes after is about no file.
        saving.drop()
        timers.forEach { it() }
        assertError("failed", chunk(file, "AAAA"))
        assertFalse(target.removed)
    }

    @Test
    fun anEmptyFileIsAFile() {
        val target = Target()
        assertOk(end(open(target, 0)))
        assertTrue(target.closed)
        assertFalse(target.removed)
    }

    @Test
    fun oneFileAtATime() {
        val first = start()
        assertError("busy", start())
        saving.chosen(Target())
        assertOk(first)
        assertError("busy", start())
        assertEquals(1, asked.size)
        saving.drop()
        open(Target())
    }

    @Test
    fun aCancelledSaveScreenLeavesRoomForTheNextFile() {
        val request = start()
        saving.chosen(null)
        assertError("cancelled", request)
        open(Target())
    }

    @Test
    fun aPhoneWithoutASaveScreenFails() {
        shows = false
        assertError("failed", start())
        shows = true
        open(Target())
    }

    @Test
    fun aRequestWithoutANameOrASizeFails() {
        for (size in listOf(null, -1, "5", 1.5, JSONObject.NULL)) assertError("failed", start(size))
        assertError("failed", start(name = null))
        assertEquals(0, asked.size)
    }

    @Test
    fun whatIsNoRightChunkEndsAndRemovesTheFile() {
        val bad = listOf(
            null,
            7,
            "not base64!",
            "AAA=\n",
            // Six bytes for a file of five.
            "AAAAAAAA",
        )
        for (data in bad) {
            val target = Target()
            val file = open(target)
            assertError("failed", chunk(file, data))
            assertTrue("$data".take(20), target.closed && target.removed)
            assertError("failed", end(file))
        }
    }

    @Test
    fun aChunkHasAnUpperLimit() {
        val target = Target()
        val file = open(target, 1_000_000)
        assertOk(chunk(file, "A".repeat(Saving.MAX_CHUNK)))
        assertError("failed", chunk(file, "A".repeat(Saving.MAX_CHUNK + 4)))
        assertTrue(target.removed)
    }

    @Test
    fun aChunkForAnotherFileLeavesThisOne() {
        val target = Target()
        val file = open(target)
        assertError("failed", chunk(file + 1, ByteArray(5)))
        assertError("failed", chunk(null, ByteArray(5)))
        assertOk(chunk(file, ByteArray(5)))
        assertOk(end(file))
        assertFalse(target.removed)
    }

    @Test
    fun aFileThatIsTooShortIsRemoved() {
        val target = Target()
        val file = open(target)
        assertOk(chunk(file, ByteArray(4)))
        assertError("failed", end(file))
        assertTrue(target.removed)
    }

    @Test
    fun aPlaceThatFailsEndsTheFile() {
        for (step in listOf("open", "provider")) {
            val target = Target(step)
            val request = start()
            saving.chosen(target)
            assertError("failed", request)
            assertTrue(step, target.removed)
        }
        val full = Target("write")
        assertError("failed", chunk(open(full), ByteArray(5)))
        assertTrue(full.removed)
        val gone = Target("close")
        val file = open(gone)
        assertOk(chunk(file, ByteArray(5)))
        assertError("failed", end(file))
        assertTrue(gone.removed)
        open(Target())
    }

    @Test
    fun aPageThatDoesNotWaitForTheAnswerLosesTheFile() {
        val target = Target()
        val file = open(target)
        work.atOnce = false
        val first = chunk(file, ByteArray(2))
        assertError("failed", chunk(file, ByteArray(3)))
        assertFalse(target.removed)
        work.run()
        assertError("failed", first)
        assertTrue(target.closed && target.removed)
    }

    @Test
    fun aFileThatIsLeftIsRemoved() {
        val target = Target()
        val file = open(target)
        val early = timers.toList()
        assertOk(chunk(file, ByteArray(2)))
        early.forEach { it() }
        assertFalse("a chunk came since", target.removed)
        timers.last()()
        assertTrue(target.closed && target.removed)
        assertError("failed", chunk(file, ByteArray(2)))
    }

    @Test
    fun aFileOfTheUserStaysUntilItIsWrittenOver() {
        // The page went away under the Save screen.
        val late = Target(empty = false)
        start()
        saving.drop()
        saving.chosen(late)
        assertFalse(late.removed)

        val closed = Target("open", empty = false)
        start()
        saving.chosen(closed)
        assertFalse(closed.removed)

        val half = Target(empty = false)
        open(half)
        saving.drop()
        assertTrue(half.removed)
    }

    @Test
    fun aPageThatIsGoneLeavesNoFile() {
        val open = Target()
        open(open)
        saving.drop()
        assertTrue(open.closed && open.removed)

        // The Save screen was still open.
        val late = Target()
        start()
        saving.drop()
        assertError("busy", start())
        saving.chosen(late)
        assertTrue(late.removed)

        // Android ended the app under the Save screen.
        val lost = Target()
        saving.chosen(lost)
        assertTrue(lost.removed)
        open(Target())
    }

    @Test
    fun aNameIsCutToAFileName() {
        val names = mapOf(
            "My preset.json" to "My preset.json",
            "../../etc/passwd" to "passwd",
            "C:\\temp\\a.json" to "a.json",
            "a/b\\c.srt" to "c.srt",
            "\u202Enosj.exe" to "nosj.exe",
            "a\u0000\nb?.json" to "ab.json",
            "..." to "reframe",
            "dir/" to "reframe",
            "" to "reframe",
            "Árvíztűrő 日本.json" to "Árvíztűrő 日本.json",
            "x".repeat(300) + ".json" to "x".repeat(115) + ".json",
        )
        for ((name, wanted) in names) assertEquals(wanted, fileName(name))
    }

    @Test
    fun onlyATypeGoesToTheSaveScreen() {
        assertEquals("text/x-ssa", mimeType("Text/X-SSA"))
        for (value in listOf(null, "", "json", "*/*", "text/plain; charset=utf-8", 7)) {
            assertEquals("application/octet-stream", mimeType(value))
        }
    }
}
