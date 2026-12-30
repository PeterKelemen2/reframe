package hu.petidev.reframe.android.certs

import hu.petidev.reframe.android.servers.Origin
import hu.petidev.reframe.android.servers.Server
import hu.petidev.reframe.android.servers.ServerBook
import java.security.cert.X509Certificate

/** The origin of a URL as WebView spells it, `wss` as `https`. Null for any other scheme. */
fun originOf(url: String): Origin? {
    val start = url.indexOf("://")
    if (start < 0) return null
    val end = url.indexOfAny(charArrayOf('/', '?', '#'), start + 3).let { if (it < 0) url.length else it }
    val scheme = if (url.startsWith("wss://")) "https" else url.substring(0, start)
    return Origin.parse(scheme + url.substring(start, end))
}

/**
 * The certificates that the web screen of [server] meets and Android does not trust. Only the
 * accepted one passes, every other is refused at once: an answer of the user changes what is
 * stored, never a request that waits. One question at a time goes to [ask]. Main thread.
 */
class PageTrust(
    private val book: ServerBook,
    private val server: Server,
    private val ask: (Question) -> Unit,
) {
    private var open: Question? = null
    private var closed = false

    /** The certificate that the server showed last. */
    private var latest: String? = null

    /** An open page tries its live connection again and again: a no counts for all of them. */
    private val refused = mutableSetOf<String>()

    /** Whether the request to [url] may go on, although Android does not trust [leaf]. */
    fun allows(url: String, leaf: X509Certificate?): Boolean {
        val now = book.store.find(server.id)
        if (closed || leaf == null || now?.origin != server.origin || originOf(url) != server.origin) return false
        val sha256 = leaf.sha256()
        reported.add(sha256)
        latest = sha256
        val question = decide(now.acceptance, server.origin, leaf, trusted = false)
            .question(server.origin, leaf) ?: return true
        if (open == null && sha256 !in refused) {
            open = question
            ask(question)
        }
        return false
    }

    /**
     * The answer to the open question: true when the page is to be loaded again. That is also so
     * after a yes to a certificate that the server no longer shows: it stores nothing, and the next
     * request asks about the present one. Throws an `IOException` when the yes could not be saved.
     */
    fun answer(yes: Boolean): Boolean {
        val question = open ?: return false
        open = null
        if (!yes) {
            refused.add(question.sha256)
        } else if (latest == question.sha256) {
            book.store.replaceCertificate(server.id, server.origin, question.old, question.sha256)
        }
        return yes
    }

    val hasRefused: Boolean get() = refused.isNotEmpty()

    /** Asks again about refused certificates: the user wants another try. */
    fun forgetRefusals() = refused.clear()

    /** The screen is gone: refuses everything, and an answer accepts nothing. */
    fun close() {
        closed = true
        open = null
    }

    /** The page [url] is shown and has the certificate [leaf]. */
    fun shown(url: String?, leaf: X509Certificate?) {
        if (url == null || leaf == null || originOf(url) != server.origin) return
        // WebView names each certificate that Android does not trust before it is used. It names none
        // for a connection that is still open, so this looks at the whole life of the process.
        val trusted = leaf.sha256() !in reported
        val now = book.store.find(server.id) ?: return
        if (decide(now.acceptance, server.origin, leaf, trusted) == Decision.Trusted) {
            book.store.replaceCertificate(server.id, server.origin, now.certificate, null)
        }
    }

    private companion object {
        val reported = mutableSetOf<String>()
    }
}
