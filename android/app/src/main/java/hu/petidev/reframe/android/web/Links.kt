package hu.petidev.reframe.android.web

import hu.petidev.reframe.android.certs.originOf
import hu.petidev.reframe.android.servers.Origin

/** What becomes of an address that the page wants to go to. */
enum class Way {
    PAGE,

    /** Another app of the phone, such as the browser. */
    OUTSIDE,

    /** The server sends the phone to another one, without a tap of the user. */
    REDIRECTED,
    NOWHERE,
}

/** Never `intent:` or `file:`: they reach into the phone. */
private val OUTSIDE = setOf("http", "https", "mailto", "tel")

fun mayOpenOutside(url: String): Boolean = url.substringBefore(':', "").lowercase() in OUTSIDE

/** The page's window stays on [server]. */
fun wayOf(url: String, server: Origin, tapped: Boolean, redirect: Boolean): Way =
    when {
        originOf(url) == server && !url.startsWith("wss:") -> Way.PAGE
        !mayOpenOutside(url) -> Way.NOWHERE
        tapped -> Way.OUTSIDE
        redirect -> Way.REDIRECTED
        else -> Way.NOWHERE
    }
