package hu.petidev.reframe.android.certs

import hu.petidev.reframe.android.servers.Origin
import java.security.cert.X509Certificate
import org.junit.Assert.assertEquals
import org.junit.Test

class DecisionTest {
    private val nas = Origin.parse("https://nas:8443")!!
    private val certificate = TestCertificate()
    private val one = certificate.leaf
    private val twin = TestCertificate().leaf
    private val renewed = TestCertificate(key = certificate.key).leaf

    private fun accepted(leaf: X509Certificate, origin: Origin = nas) = Acceptance(origin, leaf.sha256())

    @Test
    fun aTrustedCertificateNeedsNoQuestionWhateverIsStored() {
        for (stored in listOf(null, accepted(one), accepted(twin))) {
            assertEquals(Decision.Trusted, decide(stored, nas, one, trusted = true))
        }
    }

    @Test
    fun anUnknownCertificateAsksAndTheAcceptedOneDoesNot() {
        assertEquals(Decision.Ask, decide(null, nas, one, trusted = false))
        assertEquals(Decision.Accepted, decide(accepted(one), nas, one, trusted = false))
    }

    @Test
    fun onlyTheWholeCertificateCounts() {
        // The same name and issuer with another key, and the same key in another certificate.
        assertEquals(one.subjectX500Principal, twin.issuerX500Principal)
        assertEquals(one.publicKey, renewed.publicKey)
        for (another in listOf(twin, renewed)) {
            assertEquals(Decision.Changed(one.sha256()), decide(accepted(one), nas, another, trusted = false))
        }
    }

    @Test
    fun whatIsAcceptedForOneServerIsAskedAboutAtEveryOther() {
        for (other in listOf("https://nas", "https://nas:8444", "https://pc:8443", "http://nas:8443")) {
            assertEquals(other, Decision.Ask, decide(accepted(one), Origin.parse(other)!!, one, trusted = false))
        }
    }
}
