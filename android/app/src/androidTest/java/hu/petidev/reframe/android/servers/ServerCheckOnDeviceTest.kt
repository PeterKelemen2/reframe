package hu.petidev.reframe.android.servers

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import androidx.test.ext.junit.runners.AndroidJUnit4
import hu.petidev.reframe.android.servers.TestServer.Companion.HEALTH
import hu.petidev.reframe.android.servers.TestServer.Companion.answering
import hu.petidev.reframe.android.servers.TestServer.Companion.refuseTls
import hu.petidev.reframe.android.servers.TestServer.Companion.respond
import java.security.KeyPairGenerator
import java.security.KeyStore
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import org.junit.AfterClass
import org.junit.Assert.assertEquals
import org.junit.BeforeClass
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ServerCheckOnDeviceTest {
    private fun check(text: String) = ServerCheck(10_000).check((parseAddress(text) as Parsed.Ok).address)

    private fun failure(result: CheckResult): Failure? = (result as? CheckResult.Failed)?.failure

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
    fun aSelfSignedCertificateNeverLeadsToHttp() {
        val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val factory = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
        factory.init(keys, null)
        val context = SSLContext.getInstance("TLS").apply { init(factory.keyManagers, null, null) }
        TestServer(context) { it.respond(200, HEALTH) }.use { server ->
            assertEquals(Failure.Untrusted, failure(check("127.0.0.1:${server.port}")))
            assertEquals(emptyList<String>(), server.seen)
        }
    }

    @Test
    fun aTlsAlertNeverLeadsToHttp() {
        TestServer(onTls = { it.refuseTls() }) { it.respond(200, HEALTH) }.use { server ->
            assertEquals(Failure.TlsFailed, failure(check("127.0.0.1:${server.port}")))
            assertEquals(listOf("TLS"), server.seen.distinct())
        }
    }

    companion object {
        private const val ALIAS = "test-server"

        @BeforeClass
        @JvmStatic
        fun makeKey() {
            val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
            generator.initialize(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
                    .setDigests(KeyProperties.DIGEST_NONE, KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA384)
                    .build(),
            )
            generator.generateKeyPair()
        }

        @AfterClass
        @JvmStatic
        fun deleteKey() {
            KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(ALIAS)
        }
    }
}
