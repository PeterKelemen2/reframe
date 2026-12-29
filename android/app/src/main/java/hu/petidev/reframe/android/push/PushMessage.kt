package hu.petidev.reframe.android.push

import hu.petidev.reframe.android.parseObject

/**
 * One message of a server. [subject]: a later message with the same one replaces it. [at]: seconds.
 * [isTest]: the server's test, which its page does not hear of.
 */
data class PushMessage(val title: String, val text: String, val subject: String, val at: Long?, val isTest: Boolean = false) {
    companion object {
        /** A higher one says that this app would show something wrong. */
        private const val VERSION = 1

        fun parse(content: ByteArray): PushMessage? {
            val json = parseObject(content.toString(Charsets.UTF_8)) ?: return null
            if ((json.opt("v") as? Number)?.toInt() != VERSION) return null
            val title = (json.opt("title") as? String)?.takeIf { it.isNotBlank() } ?: return null
            val text = json.opt("message") as? String ?: return null
            val job = (json.opt("job_id") as? String)?.takeIf { it.isNotEmpty() }
            // What the queue sends always has a text.
            val isTest = job == null && text.isEmpty() && json.opt("level") == "info"
            return PushMessage(title, text, job ?: title, (json.opt("at") as? Number)?.toLong(), isTest)
        }
    }
}
