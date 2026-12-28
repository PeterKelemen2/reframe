package hu.petidev.reframe.android.servers

import hu.petidev.reframe.android.R
import hu.petidev.reframe.android.servers.TestServer.Companion.HEALTH
import hu.petidev.reframe.android.servers.TestServer.Companion.answering
import hu.petidev.reframe.android.servers.TestServer.Companion.refuseTls
import hu.petidev.reframe.android.servers.TestServer.Companion.respond
import hu.petidev.reframe.android.servers.TestServer.Companion.send
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.KeyStore
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.BeforeClass
import org.junit.ClassRule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.w3c.dom.Element

class ServerCheckTest {
    private fun typed(text: String): Address = (parseAddress(text) as Parsed.Ok).address

    private fun check(text: String, limit: Long = 5_000): CheckResult = ServerCheck(limit).check(typed(text))

    private fun TestServer.check(prefix: String = "http://"): CheckResult = check("${prefix}127.0.0.1:$port", 5_000)

    private fun failure(result: CheckResult): Failure = (result as CheckResult.Failed).failure

    /** The text the form shows, with the English of `strings.xml`. */
    private fun text(result: CheckResult): String {
        val message = (result as CheckResult.Failed).message()
        val name = R.string::class.java.fields.first { it.getInt(null) == message.id }.name
        return strings.getValue(name).format(*message.args.toTypedArray())
    }

    @Test
    fun aReframeServerIsFound() {
        answering(200, HEALTH).use { server ->
            val result = server.check() as CheckResult.Found
            assertEquals("http://127.0.0.1:${server.port}", result.origin.toString())
            assertEquals(listOf("GET /api/health HTTP/1.1"), server.seen)
        }
    }

    @Test
    fun withoutASchemeHttpsIsTriedAndThenHttp() {
        answering(200, HEALTH).use { server ->
            val result = server.check(prefix = "") as CheckResult.Found
            assertEquals(Scheme.HTTP, result.origin.scheme)
            assertEquals(listOf("TLS", "GET /api/health HTTP/1.1"), server.seen)
        }
    }

    @Test
    fun aServerThatDropsOrIgnoresATlsHandshakeIsTriedWithHttp() {
        val drops: TestServer.(Socket) -> Unit = {}
        val ignores: TestServer.(Socket) -> Unit = { silence(it) }
        for (onTls in listOf(drops, ignores)) {
            TestServer(onTls = onTls) { it.respond(200, HEALTH) }.use { server ->
                val result = ServerCheck(1_000).check(typed("127.0.0.1:${server.port}"))
                assertEquals(Scheme.HTTP, (result as CheckResult.Found).origin.scheme)
                assertEquals(listOf("TLS", "GET /api/health HTTP/1.1"), server.seen)
            }
        }
    }

    @Test
    fun aTypedSchemeIsTheOnlyOneTried() {
        answering(200, HEALTH).use { server ->
            val result = server.check(prefix = "https://")
            assertEquals(Failure.NotHttps, failure(result))
            assertEquals(listOf("TLS"), server.seen)
            assertTrue(text(result).contains("does not answer with HTTPS"))
            assertTrue(text(result).contains("http://"))
        }
    }

    @Test
    fun aTlsServerIsFoundWhenItsCertificateIsTrusted() {
        tlsServer(good).use { server ->
            val secured = ServerCheck(5_000) { it.sslSocketFactory = trusting(good).socketFactory }
            val result = secured.check(typed("127.0.0.1:${server.port}")) as CheckResult.Found
            assertEquals(Scheme.HTTPS, result.origin.scheme)
        }
    }

    @Test
    fun anUntrustedCertificateNeverLeadsToHttp() {
        tlsServer(good).use { server ->
            val result = server.check(prefix = "")
            assertEquals(Failure.Untrusted, failure(result))
            assertEquals(Scheme.HTTPS, (result as CheckResult.Failed).origin.scheme)
            assertEquals(emptyList<String>(), server.seen)
            assertTrue(text(result).contains("does not trust the certificate"))
        }
    }

    @Test
    fun aTrustedCertificateForAnotherNameIsUntrusted() {
        tlsServer(other).use { server ->
            val secured = ServerCheck(5_000) { it.sslSocketFactory = trusting(other).socketFactory }
            assertEquals(Failure.Untrusted, failure(secured.check(typed("127.0.0.1:${server.port}"))))
        }
    }

    @Test
    fun aTlsErrorOfATlsServerNeverLeadsToHttp() {
        TestServer(onTls = { it.refuseTls() }) { it.respond(200, HEALTH) }.use { server ->
            val result = server.check(prefix = "")
            assertEquals(Failure.TlsFailed, failure(result))
            assertEquals(listOf("TLS"), server.seen)
            assertTrue(text(result).contains("secure connection"))
        }
    }

    @Test
    fun noAnswerNamesTheWifiTheVpnAndPrivateDns() {
        val closed = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
        for (address in listOf("127.0.0.1:$closed", "http://127.0.0.1:$closed", "reframe.invalid")) {
            val result = check(address)
            assertEquals(address, Failure.NoAnswer, failure(result))
            val shown = text(result)
            for (hint in listOf("Wi-Fi", "VPN", "Private DNS")) assertTrue(shown, shown.contains(hint))
        }
    }

    @Test
    fun theTimeLimitIsForTheWholeRequest() {
        // A byte now and then keeps every single read in time.
        TestServer {
            it.send("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n")
            silence(it, send = " ".toByteArray())
        }.use { server ->
            val start = System.nanoTime()
            val result = ServerCheck(1_000).check(typed("http://127.0.0.1:${server.port}"))
            assertEquals(Failure.NoAnswer, failure(result))
            assertTrue((System.nanoTime() - start) / 1_000_000 < 3_000)
            waitFor { server.dropped == 1 }
        }
    }

    @Test
    fun anInterruptedCheckEndsItsRequest() {
        TestServer { silence(it) }.use { server ->
            var thrown: Throwable? = null
            val running = thread {
                try {
                    ServerCheck(30_000).check(typed("http://127.0.0.1:${server.port}"))
                } catch (error: InterruptedException) {
                    thrown = error
                }
            }
            waitFor { server.seen.size == 1 }
            running.interrupt()
            running.join(3_000)
            assertTrue(thrown is InterruptedException)
            waitFor { server.dropped == 1 }
        }
    }

    @Test
    fun onlyALimitedAnswerIsRead() {
        answering(200, HEALTH + " ".repeat(200_000)).use { server ->
            assertEquals(Failure.NotReframe(200), failure(server.check()))
        }
    }

    @Test
    fun anotherServerIsNotReframe() {
        for (body in listOf("<html>A router</html>", "{}", """{"status":"ok","api_version":2}""", "[1]")) {
            answering(200, body).use { server ->
                val result = server.check()
                assertEquals(body, Failure.NotReframe(200), failure(result))
                assertTrue(text(result).contains("not as a Reframe server does"))
            }
        }
    }

    @Test
    fun anErrorAnswerNamesItsStatus() {
        answering(502, "Bad Gateway").use { server ->
            val result = server.check()
            assertEquals(Failure.NotReframe(502), failure(result))
            assertTrue(text(result).contains("error 502"))
        }
    }

    @Test
    fun whatIsNotHttpIsNotReframe() {
        TestServer { it.send("SSH-2.0-OpenSSH\r\n") }.use { server ->
            val result = server.check()
            assertEquals(Failure.NotReframe(-1), failure(result))
            assertTrue(text(result).contains("not as a Reframe server does"))
        }
    }

    @Test
    fun aRefusedHostNameShowsTheSettingToMake() {
        val problem = """{"type":"about:blank","title":"x","status":400,"code":"request.host"}"""
        answering(400, problem, "Content-Type: application/problem+json").use { server ->
            val result = server.check()
            assertEquals(Failure.HostRefused, failure(result))
            assertTrue(text(result), text(result).contains("""REFRAME_ALLOWED_HOSTS='["127.0.0.1"]'"""))
        }
    }

    @Test
    fun theHostToAllowHasNoBrackets() {
        val failed = CheckResult.Failed(Origin(Scheme.HTTP, "[fd00::2]", 8765), Failure.HostRefused)
        assertTrue(text(failed).contains("""'["fd00::2"]'"""))
    }

    @Test
    fun anApiVersionFromOneOnIsAccepted() {
        for (version in listOf("1", "2", "3", "1000")) {
            answering(200, HEALTH.replace("\"api_version\":2", "\"api_version\":$version")).use { server ->
                assertTrue(version, server.check() is CheckResult.Found)
            }
        }
    }

    @Test
    fun aMissingOrSmallerApiVersionHasItsOwnText() {
        val missing = HEALTH.replace("\"api_version\":2,", "")
        val others = listOf("0", "-1", "1.5", "\"2\"", "null").map {
            HEALTH.replace("\"api_version\":2", "\"api_version\":$it")
        }
        for (body in others + missing) {
            answering(200, body).use { server ->
                val result = server.check()
                assertEquals(body, Failure.ApiVersion, failure(result))
                assertTrue(text(result).contains("Update Reframe on the server"))
            }
        }
    }

    @Test
    fun aRedirectToAnotherOriginIsNamedAndNotFollowed() {
        answering(200, HEALTH).use { target ->
            val location = "Location: http://127.0.0.1:${target.port}/api/health?key=secret"
            answering(301, "", location).use { server ->
                val result = server.check()
                val origin = Origin(Scheme.HTTP, "127.0.0.1", target.port)
                assertEquals(Failure.Redirect(origin), failure(result))
                assertEquals(emptyList<String>(), target.seen)
                assertTrue(text(result).contains("$origin."))
                assertTrue(!text(result).contains("secret"))
            }
        }
    }

    @Test
    fun aRedirectWithinTheOriginIsNotReframe() {
        answering(302, "", "Location: /login").use { server ->
            assertEquals(Failure.NotReframe(302), failure(server.check()))
            assertEquals(1, server.seen.size)
        }
    }

    @Test
    fun everyFailureHasItsOwnText() {
        val origin = Origin(Scheme.HTTPS, "nas", 443)
        val failures = listOf(
            Failure.NoAnswer,
            Failure.NotHttps,
            Failure.TlsFailed,
            Failure.Untrusted,
            Failure.NotReframe(200),
            Failure.NotReframe(404),
            Failure.HostRefused,
            Failure.ApiVersion,
            Failure.Redirect(origin),
        )
        assertEquals(failures.size, failures.map { CheckResult.Failed(origin, it).message().id }.toSet().size)
    }

    private fun waitFor(condition: () -> Boolean) {
        val end = System.nanoTime() + 5_000_000_000
        while (!condition()) {
            assertTrue("never happened", System.nanoTime() < end)
            Thread.sleep(20)
        }
    }

    companion object {
        @ClassRule
        @JvmField
        val folder = TemporaryFolder()

        private lateinit var good: KeyStore
        private lateinit var other: KeyStore
        private lateinit var strings: Map<String, String>
        private val password = "throwaway".toCharArray()

        @BeforeClass
        @JvmStatic
        fun prepare() {
            good = selfSigned("good", "ip:127.0.0.1")
            other = selfSigned("other", "dns:other.example")
            val document = DocumentBuilderFactory.newInstance().newDocumentBuilder()
                .parse(File("src/main/res/values/strings.xml"))
            val elements = document.getElementsByTagName("string")
            strings = (0 until elements.length).map { elements.item(it) as Element }.associate {
                it.getAttribute("name") to it.textContent.replace(Regex("""\\(.)"""), "$1")
            }
        }

        private fun selfSigned(name: String, san: String): KeyStore {
            val file = File(folder.root, "$name.p12")
            val keytool = File(System.getProperty("java.home"), "bin/keytool").path
            val command = listOf(
                keytool, "-genkeypair", "-keyalg", "EC", "-alias", name, "-dname", "CN=$name",
                "-ext", "SAN=$san", "-validity", "2", "-storetype", "PKCS12",
                "-keystore", file.path, "-storepass", "throwaway",
            )
            val process = ProcessBuilder(command).inheritIO().start()
            check(process.waitFor() == 0) { "keytool failed" }
            return KeyStore.getInstance("PKCS12").apply { file.inputStream().use { load(it, password) } }
        }

        private fun tlsServer(keys: KeyStore): TestServer {
            val factory = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
            factory.init(keys, password)
            val context = SSLContext.getInstance("TLS").apply { init(factory.keyManagers, null, null) }
            return TestServer(context) { it.respond(200, HEALTH) }
        }

        private fun trusting(keys: KeyStore): SSLContext {
            val alias = keys.aliases().nextElement()
            val trusted = KeyStore.getInstance(KeyStore.getDefaultType()).apply {
                load(null)
                setCertificateEntry(alias, keys.getCertificate(alias))
            }
            val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
            factory.init(trusted)
            return SSLContext.getInstance("TLS").apply { init(null, factory.trustManagers, null) }
        }
    }
}
