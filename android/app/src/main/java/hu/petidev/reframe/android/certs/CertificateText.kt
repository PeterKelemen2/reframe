package hu.petidev.reframe.android.certs

import java.security.cert.CertificateParsingException
import java.security.cert.X509Certificate

private const val MAX_NAME = 64

private const val SAN_DNS = 2
private const val SAN_IP = 7

/** In the spelling of `openssl x509 -fingerprint`, in four lines of two groups: a narrow line breaks between them. */
fun fingerprintText(sha256: String): String =
    sha256.uppercase().chunked(8).map { it.chunked(2).joinToString(":") }
        .chunked(2).joinToString("\n") { it.joinToString(" ") }

/** For a screen reader, which would read pairs such as `AD` or `1E` as words and numbers. */
fun fingerprintSpoken(sha256: String): String =
    sha256.uppercase().chunked(2).joinToString(", ") { it.toList().joinToString(" ") }

/**
 * A text that a stranger wrote, as one short line that cannot hide or turn what stands around it.
 * Null when nothing of it can be seen.
 */
fun harmless(text: String?): String? {
    val shown = StringBuilder()
    text.orEmpty().codePoints().forEach { code ->
        when (Character.getType(code).toByte()) {
            Character.CONTROL, Character.FORMAT, Character.SURROGATE, Character.PRIVATE_USE, Character.UNASSIGNED,
            Character.LINE_SEPARATOR, Character.PARAGRAPH_SEPARATOR, Character.SPACE_SEPARATOR,
            -> shown.append(' ')
            else -> shown.appendCodePoint(code)
        }
    }
    val line = shown.trim().replace(Regex(" +"), " ")
    if (line.codePointCount(0, line.length) <= MAX_NAME) return line.ifEmpty { null }
    return line.substring(0, line.offsetByCodePoints(0, MAX_NAME)) + "…"
}

/** [commonName], else the first host name or address that the certificate is for. */
fun certificateName(commonName: String?, certificate: X509Certificate): String? {
    harmless(commonName)?.let { return it }
    val names = try {
        certificate.subjectAlternativeNames.orEmpty()
    } catch (_: CertificateParsingException) {
        emptyList()
    }
    return names.filter { it[0] == SAN_DNS || it[0] == SAN_IP }.firstNotNullOfOrNull { harmless(it[1] as? String) }
}
