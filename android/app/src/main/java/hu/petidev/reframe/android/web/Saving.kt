package hu.petidev.reframe.android.web

import java.io.IOException
import java.io.OutputStream
import java.util.Base64
import java.util.concurrent.Executor

/** Where the user put a file. Not for the main thread. */
interface Place {
    fun open(): OutputStream

    /** Whether nothing is in the file. False when nobody knows. Never throws. */
    fun isEmpty(): Boolean

    /** Never throws. */
    fun remove()
}

/**
 * Takes one file at a time from the page, in chunks, to where the user chose. A file that failed or
 * was left is removed, but never one of the user's that was not yet written over. Holds one chunk, never the file. [work] runs one task at a time and in order;
 * everything else is on the main thread, where [main] brings the results back.
 */
class Saving(
    /** Shows Android's *Save* screen for a name and a type, or returns false. [chosen] has the result. */
    private val choose: (String, String) -> Boolean,
    private val work: Executor,
    private val main: Executor,
    private val later: (Long, () -> Unit) -> Unit,
) {
    private class Choice(val size: Long, val answer: Answer) {
        var left = false
    }

    private class Open(val number: Int, val size: Long, val place: Place) {
        var stream: OutputStream? = null
        var received = 0L
        var busy = false

        /** Rises with each message about the file. */
        var step = 0
    }

    private var choice: Choice? = null
    private var file: Open? = null
    private var last = 0

    fun start(name: Any?, mime: Any?, size: Any?, answer: Answer) {
        val bytes = (size as? Number)?.takeIf { it is Int || it is Long }?.toLong()
        if (choice != null || file != null) return answer.failed(BUSY)
        if (name !is String || bytes == null || bytes < 0) return answer.failed(FAILED)
        choice = Choice(bytes, answer)
        if (!choose(fileName(name), mimeType(mime))) {
            choice = null
            answer.failed(FAILED)
        }
    }

    /** What the *Save* screen gave: null when it was cancelled. */
    fun chosen(place: Place?) {
        val choice = this.choice
        this.choice = null
        if (choice == null || choice.left) {
            if (place != null) work.execute { removeEmpty(place) }
            return
        }
        if (place == null) return choice.answer.failed(CANCELLED)
        val open = Open(++last, choice.size, place)
        file = open
        run(open, choice.answer, { open.stream = place.open() }) { choice.answer.ok("file" to open.number) }
    }

    fun chunk(number: Any?, data: Any?, answer: Answer) {
        val open = find(number) ?: return answer.failed(FAILED)
        val bytes = (data as? String)?.takeIf { it.length <= MAX_CHUNK }?.let(::decode)
        // A page that does not wait for the answer would fill the memory.
        if (bytes == null || open.busy || open.received + bytes.size > open.size) {
            drop()
            return answer.failed(FAILED)
        }
        open.received += bytes.size
        run(open, answer, { open.stream!!.write(bytes) }) { answer.ok() }
    }

    fun end(number: Any?, answer: Answer) {
        val open = find(number) ?: return answer.failed(FAILED)
        if (open.busy || open.received != open.size) {
            drop()
            return answer.failed(FAILED)
        }
        run(open, answer, { open.stream!!.close() }) {
            file = null
            answer.ok()
        }
    }

    /** The page or the screen is gone. */
    fun drop() {
        choice?.left = true
        val open = file ?: return
        file = null
        work.execute {
            val stream = open.stream
            if (stream == null) {
                removeEmpty(open.place)
            } else {
                try {
                    stream.close()
                } catch (_: IOException) {
                    // It is removed next.
                }
                open.place.remove()
            }
        }
    }

    /** The *Save* screen has made an empty file, or the user chose one with something in it. */
    private fun removeEmpty(place: Place) {
        if (place.isEmpty()) place.remove()
    }

    private fun find(number: Any?): Open? = file?.takeIf { (number as? Number)?.toInt() == it.number }

    private fun run(open: Open, answer: Answer, task: () -> Unit, done: () -> Unit) {
        open.busy = true
        work.execute {
            val worked = try {
                task()
                true
            } catch (_: IOException) {
                false
            } catch (_: RuntimeException) {
                // The place belongs to another app, whose errors come as they are.
                false
            }
            main.execute {
                if (file !== open) {
                    answer.failed(FAILED)
                } else if (worked) {
                    open.busy = false
                    watch(open)
                    done()
                } else {
                    drop()
                    answer.failed(FAILED)
                }
            }
        }
    }

    /** The page has no message that gives a file up. */
    private fun watch(open: Open) {
        val step = ++open.step
        later(LEFT_MILLIS) { if (file === open && open.step == step && !open.busy) drop() }
    }

    private fun decode(text: String): ByteArray? =
        try {
            Base64.getDecoder().decode(text)
        } catch (_: IllegalArgumentException) {
            null
        }

    companion object {
        /** Characters of base64. */
        const val MAX_CHUNK = 256 * 1024
        const val LEFT_MILLIS = 3 * 60_000L
        private const val BUSY = "busy"
        private const val CANCELLED = "cancelled"
        private const val FAILED = "failed"
    }
}

private const val MAX_NAME = 120
private val MIME = Regex("[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+-]*")

/** The last part of [text] without what no file name or only a misleading one has. */
fun fileName(text: String): String {
    val name = text.substringAfterLast('/').substringAfterLast('\\')
        .filterNot { it.isISOControl() || it.category == CharCategory.FORMAT || it in ":*?\"<>|" }
        .trim(' ', '.')
    if (name.isEmpty()) return "reframe"
    if (name.length <= MAX_NAME) return name
    val ending = name.substringAfterLast('.', "").takeIf { it.length in 1..10 }?.let { ".$it" }.orEmpty()
    return name.take(MAX_NAME - ending.length).trimEnd { it.isHighSurrogate() } + ending
}

fun mimeType(value: Any?): String =
    (value as? String)?.lowercase()?.takeIf(MIME::matches) ?: "application/octet-stream"
