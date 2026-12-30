package hu.petidev.reframe.android.servers

import java.net.IDN

enum class Scheme(val defaultPort: Int) {
    HTTPS(443),
    HTTP(80),
}

/** Scheme, host and port of a server. [host] is spelled as WebView spells it, IPv6 in brackets. */
data class Origin(val scheme: Scheme, val host: String, val port: Int) {
    /** The host, and the port when it is not the scheme's own. */
    val authority: String get() = if (port == scheme.defaultPort) host else "$host:$port"

    override fun toString(): String = "${scheme.name.lowercase()}://$authority"

    companion object {
        /** A saved value: null without a scheme. */
        fun parse(text: String): Origin? {
            val address = (parseAddress(text) as? Parsed.Ok)?.address ?: return null
            return address.scheme?.let(address::origin)
        }
    }
}

/** What the user typed. */
data class Address(val scheme: Scheme?, val host: String, val port: Int?) {
    fun origin(scheme: Scheme): Origin = Origin(scheme, host, port ?: scheme.defaultPort)
}

enum class AddressProblem { EMPTY, SCHEME, USER, PATH, QUERY, PORT, BRACKETS, HOST }

sealed interface Parsed {
    data class Ok(val address: Address) : Parsed

    data class Bad(val problem: AddressProblem) : Parsed
}

fun parseAddress(text: String): Parsed {
    var rest = text.trim()
    if (rest.isEmpty()) return Parsed.Bad(AddressProblem.EMPTY)

    var scheme: Scheme? = null
    val separator = rest.indexOf("://")
    if (separator >= 0) {
        val name = rest.substring(0, separator)
        scheme = Scheme.entries.find { it.name.equals(name, ignoreCase = true) }
            ?: return Parsed.Bad(AddressProblem.SCHEME)
        rest = rest.substring(separator + 3)
    } else if (rest.startsWith("http:/", ignoreCase = true) || rest.startsWith("https:/", ignoreCase = true)) {
        return Parsed.Bad(AddressProblem.SCHEME)
    }

    // Before the path: a password may hold a slash.
    if ('@' in rest) return Parsed.Bad(AddressProblem.USER)
    val end = rest.indexOfAny(charArrayOf('/', '\\', '?', '#'))
    if (end >= 0) {
        val tail = rest.substring(end)
        if (tail != "/") {
            val secret = '?' in tail || '#' in tail
            return Parsed.Bad(if (secret) AddressProblem.QUERY else AddressProblem.PATH)
        }
        rest = rest.substring(0, end)
    }

    val host: String
    val port: String?
    if (rest.startsWith("[")) {
        val close = rest.indexOf(']')
        if (close < 0) return Parsed.Bad(AddressProblem.HOST)
        host = ipv6(rest.substring(1, close))?.let { "[$it]" } ?: return Parsed.Bad(AddressProblem.HOST)
        val after = rest.substring(close + 1)
        if (after.isNotEmpty() && !after.startsWith(":")) return Parsed.Bad(AddressProblem.HOST)
        port = if (after.isEmpty()) null else after.substring(1)
    } else {
        // Without brackets, the last group of an IPv6 address cannot be told from a port.
        if (rest.count { it == ':' } > 1) return Parsed.Bad(AddressProblem.BRACKETS)
        host = hostName(rest.substringBefore(':')) ?: return Parsed.Bad(AddressProblem.HOST)
        port = if (':' in rest) rest.substringAfter(':') else null
    }

    var number: Int? = null
    if (port != null) {
        number = port.takeIf { it.all(Char::isAsciiDigit) }?.toIntOrNull()
        if (number == null || number !in 1..65535) return Parsed.Bad(AddressProblem.PORT)
    }
    return Parsed.Ok(Address(scheme, host, number))
}

private fun Char.isAsciiDigit() = this in '0'..'9'

/** The name as it goes into a URL, or null when it is none. */
private fun hostName(text: String): String? {
    val ascii = try {
        IDN.toASCII(text).lowercase()
    } catch (_: IllegalArgumentException) {
        return null
    }
    val name = ascii.removeSuffix(".")
    if (name.length > 253) return null
    if (!name.all { it in 'a'..'z' || it.isAsciiDigit() || it == '-' || it == '_' || it == '.' }) return null
    val labels = name.split('.')
    if (labels.any { it.isEmpty() || it.length > 63 }) return null
    // WebView reads a name that ends in a number as an IPv4 address and rewrites it.
    val last = labels.last()
    if ((last.all(Char::isAsciiDigit) || last.startsWith("0x")) && ipv4(name) == null) return null
    return name
}

private fun ipv4(text: String): List<Int>? {
    val parts = text.split('.')
    if (parts.size != 4) return null
    return parts.map { part ->
        val number = part.toIntOrNull()
        if (number == null || number !in 0..255 || number.toString() != part) return null
        number
    }
}

/** The one spelling of an IPv6 address that WebView uses (RFC 5952), or null. */
private fun ipv6(text: String): String? {
    var hex = text
    if ('.' in hex) {
        val (a, b, c, d) = ipv4(hex.substringAfterLast(':')) ?: return null
        val head = hex.substringBeforeLast(':', "")
        hex = "$head:${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}"
    }
    val halves = hex.split("::")
    if (halves.size > 2) return null

    fun groups(part: String): List<Int>? =
        if (part.isEmpty()) {
            emptyList()
        } else {
            part.split(':').map { group ->
                if (group.length !in 1..4 || !group.all { it.isAsciiDigit() || it.lowercaseChar() in 'a'..'f' }) {
                    return null
                }
                group.toInt(16)
            }
        }

    val head = groups(halves[0]) ?: return null
    val all = if (halves.size == 2) {
        val tail = groups(halves[1]) ?: return null
        if (head.size + tail.size > 7) return null
        head + List(8 - head.size - tail.size) { 0 } + tail
    } else {
        head.takeIf { it.size == 8 } ?: return null
    }

    var start = -1
    var length = 1
    var i = 0
    while (i < 8) {
        var j = i
        while (j < 8 && all[j] == 0) j++
        if (j - i > length) {
            start = i
            length = j - i
        }
        i = if (j > i) j else i + 1
    }
    fun join(part: List<Int>) = part.joinToString(":") { it.toString(16) }
    return if (start < 0) join(all) else "${join(all.take(start))}::${join(all.drop(start + length))}"
}
