package hu.petidev.reframe.android.certs

import hu.petidev.reframe.android.servers.Origin
import hu.petidev.reframe.android.servers.Scheme
import hu.petidev.reframe.android.servers.TestServer
import hu.petidev.reframe.android.servers.TestServer.Companion.respond
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class RequestTrustTest {
    private val certificate = TestCertificate()

    private fun connect(port: Int) = URL("https://127.0.0.1:$port/").openConnection() as HttpsURLConnection

    private fun trust(port: Int): RequestTrust {
        val origin = Origin(Scheme.HTTPS, "127.0.0.1", port)
        return RequestTrust(origin, Acceptance(origin, certificate.sha256))
    }

    @Test
    fun aRedirectDoesNotTakeTheAcceptanceToAnotherServer() {
        TestServer(certificate.context) { it.respond(200, "") }.use { target ->
            val location = "Location: https://127.0.0.1:${target.port}/"
            TestServer(certificate.context) { it.respond(302, "", location) }.use { server ->
                val connection = connect(server.port)
                trust(server.port).secure(connection)
                assertEquals(302, connection.responseCode)
                assertEquals(0, target.received.get())
            }
        }
    }

    @Test
    fun aConnectionToAnotherServerIsAMistakeInTheApp() {
        assertThrows(IllegalArgumentException::class.java) { trust(8443).secure(connect(8444)) }
    }
}
