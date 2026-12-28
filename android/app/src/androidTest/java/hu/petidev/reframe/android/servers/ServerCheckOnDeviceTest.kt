package hu.petidev.reframe.android.servers

import androidx.test.ext.junit.runners.AndroidJUnit4
import hu.petidev.reframe.android.certs.Acceptance
import hu.petidev.reframe.android.certs.Question
import hu.petidev.reframe.android.certs.TestCertificate
import hu.petidev.reframe.android.certs.platformTrust
import hu.petidev.reframe.android.servers.TestServer.Companion.HEALTH
import hu.petidev.reframe.android.servers.TestServer.Companion.answering
import hu.petidev.reframe.android.servers.TestServer.Companion.refuseTls
import hu.petidev.reframe.android.servers.TestServer.Companion.respond
import javax.net.ssl.X509ExtendedTrustManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ServerCheckOnDeviceTest {
    private val first = TestCertificate()
    private val second = TestCertificate()

    private fun check(text: String, accepted: Acceptance? = null, platform: X509ExtendedTrustManager = platformTrust()) =
        ServerCheck(10_000, platform).check((parseAddress(text) as Parsed.Ok).address, accepted)

    private fun failure(result: CheckResult): Failure? = (result as? CheckResult.Failed)?.failure

    private fun question(result: CheckResult): Question = (failure(result) as Failure.Untrusted).question

    private fun tlsServer(shown: TestCertificate) = TestServer(shown.context) { it.respond(200, HEALTH) }

    private val TestServer.origin get() = Origin(Scheme.HTTPS, "127.0.0.1", port)

    private fun TestServer.gotNothing() {
        assertEquals(0, received.get())
        assertEquals(emptyList<String>(), seen)
    }

    @Test
    fun aPlainServerIsFoundWithoutAScheme() {
        answering(200, HEALTH).use { server ->
            val result = check("127.0.0.1:${server.port}")
            assertEquals(CheckResult.Found(Origin(Scheme.HTTP, "127.0.0.1", server.port)), result)
            assertEquals(listOf("TLS", "GET /api/health HTTP/1.1"), server.seen.distinct())
        }
    }

    @Test
    fun aPlainServerDoesNotAnswerWithHttps() {
        answering(200, HEALTH).use { server ->
            assertEquals(Failure.NotHttps, failure(check("https://127.0.0.1:${server.port}")))
        }
    }

    @Test
    fun aSelfSignedCertificateIsAskedAboutBeforeAnythingIsSentAndNeverLeadsToHttp() {
        tlsServer(first).use { server ->
            val question = question(check("127.0.0.1:${server.port}"))
            assertEquals(server.origin, question.origin)
            assertEquals(first.leaf, question.leaf)
            assertNull(question.old)
            server.gotNothing()
        }
    }

    @Test
    fun anAcceptedCertificateNeedsNoSecondQuestion() {
        // Also an expired one, and one for another name.
        val others = listOf(TestCertificate(from = -10, to = -8), TestCertificate(dns = listOf("pc"), ip = null))
        for (shown in others + first) {
            tlsServer(shown).use { server ->
                val result = check("127.0.0.1:${server.port}", Acceptance(server.origin, shown.sha256))
                assertEquals(CheckResult.Found(server.origin, shown.sha256), result)
                assertEquals(listOf("GET /api/health HTTP/1.1"), server.seen)
            }
        }
    }

    @Test
    fun anotherCertificateInPlaceOfTheAcceptedOneGetsNothing() {
        for (shown in listOf(second, TestCertificate(key = first.key))) {
            tlsServer(shown).use { server ->
                val question = question(check("127.0.0.1:${server.port}", Acceptance(server.origin, first.sha256)))
                assertEquals(first.sha256, question.old)
                assertEquals(shown.leaf, question.leaf)
                server.gotNothing()
            }
        }
    }

    @Test
    fun aCertificateAcceptedForOneServerIsAskedAboutAtAnother() {
        tlsServer(first).use { one ->
            tlsServer(first).use { other ->
                assertNull(question(check("127.0.0.1:${other.port}", Acceptance(one.origin, first.sha256))).old)
                other.gotNothing()
            }
        }
    }

    @Test
    fun aCertificateThatAndroidTrustsNeedsNoQuestionOnlyForItsOwnHost() {
        tlsServer(first).use { server ->
            val stored = Acceptance(server.origin, second.sha256)
            val result = check("127.0.0.1:${server.port}", stored, first.trusted())
            assertEquals(CheckResult.Found(server.origin), result)
        }
        val elsewhere = TestCertificate(dns = listOf("pc.example"), ip = null)
        tlsServer(elsewhere).use { server ->
            assertEquals(elsewhere.leaf, question(check("127.0.0.1:${server.port}", null, elsewhere.trusted())).leaf)
            server.gotNothing()
        }
    }

    @Test
    fun aTlsAlertNeverLeadsToHttp() {
        TestServer(onTls = { it.refuseTls() }) { it.respond(200, HEALTH) }.use { server ->
            assertEquals(Failure.TlsFailed, failure(check("127.0.0.1:${server.port}")))
            assertEquals(listOf("TLS"), server.seen.distinct())
        }
    }
}
