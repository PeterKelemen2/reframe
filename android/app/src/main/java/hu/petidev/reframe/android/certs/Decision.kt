package hu.petidev.reframe.android.certs

import hu.petidev.reframe.android.servers.Origin
import java.security.MessageDigest
import java.security.cert.X509Certificate

/** A certificate that the user accepted. It counts for this origin only. */
data class Acceptance(val origin: Origin, val sha256: String)

sealed interface Decision {
    /** Android trusts it. A stored acceptance is over: a later self-signed certificate asks. */
    data object Trusted : Decision

    data object Accepted : Decision

    data object Ask : Decision

    /** The user accepted another certificate for this server: the one with the SHA-256 [old]. */
    data class Changed(val old: String) : Decision
}

/**
 * Whether [origin] may get a request over a connection with this [leaf] certificate: only after
 * [Decision.Trusted] and [Decision.Accepted]. [trusted]: Android trusts the certificate, and it is
 * right for the host.
 */
fun decide(accepted: Acceptance?, origin: Origin, leaf: X509Certificate, trusted: Boolean): Decision {
    val old = accepted?.takeIf { it.origin == origin }?.sha256
    return when {
        trusted -> Decision.Trusted
        old == null -> Decision.Ask
        // The whole certificate: another one can have the same name, issuer or key.
        old == leaf.sha256() -> Decision.Accepted
        else -> Decision.Changed(old)
    }
}

/** What the user is asked: whether [leaf] is the certificate of [origin], in place of [old] if any. */
class Question(val origin: Origin, val leaf: X509Certificate, val old: String?) {
    val sha256: String = leaf.sha256()
}

/** Null when the request may leave without a question. */
fun Decision.question(origin: Origin, leaf: X509Certificate): Question? =
    when (this) {
        Decision.Trusted, Decision.Accepted -> null
        Decision.Ask -> Question(origin, leaf, null)
        is Decision.Changed -> Question(origin, leaf, old)
    }

/** The fingerprint of the whole certificate, as `servers.json` has it: 64 small hex digits. */
fun X509Certificate.sha256(): String =
    MessageDigest.getInstance("SHA-256").digest(encoded).joinToString("") { "%02x".format(it) }
