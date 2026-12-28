package hu.petidev.reframe.android.certs

import java.io.ByteArrayInputStream
import java.net.InetAddress
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.ECGenParameterSpec
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509ExtendedTrustManager

/**
 * A self-signed certificate with a key that lives as long as the test. Android and the JDK can read
 * certificates but not make them, so this writes the DER itself.
 */
class TestCertificate(
    /** Null: the certificate has no name at all. */
    name: String? = "nas",
    dns: List<String> = emptyList(),
    ip: String? = "127.0.0.1",
    /** In days from now. */
    from: Long = -1,
    to: Long = 30,
    val key: KeyPair = newKey(),
) {
    val leaf: X509Certificate = CertificateFactory.getInstance("X.509")
        .generateCertificate(ByteArrayInputStream(encode(name, dns, ip, from, to))) as X509Certificate

    val sha256: String get() = leaf.sha256()

    /** For a server that shows this certificate. */
    val context: SSLContext by lazy {
        val store = KeyStore.getInstance("PKCS12").apply {
            load(null)
            setKeyEntry("key", key.private, CharArray(0), arrayOf(leaf))
        }
        val factory = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
        factory.init(store, CharArray(0))
        SSLContext.getInstance("TLS").apply { init(factory.keyManagers, null, null) }
    }

    /** The check of a phone that trusts this certificate by itself. */
    fun trusted(): X509ExtendedTrustManager {
        val store = KeyStore.getInstance(KeyStore.getDefaultType()).apply {
            load(null)
            setCertificateEntry("ca", leaf)
        }
        val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        factory.init(store)
        return factory.trustManagers.filterIsInstance<X509ExtendedTrustManager>().single()
    }

    private fun encode(name: String?, dns: List<String>, ip: String?, from: Long, to: Long): ByteArray {
        val algorithm = der(SEQUENCE, oid(0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x04, 0x03, 0x02))
        fun named(name: String) =
            der(SEQUENCE, der(SET, der(SEQUENCE, oid(0x55, 0x04, 0x03), der(UTF8_STRING, name.toByteArray()))))
        val subject = if (name == null) der(SEQUENCE) else named(name)
        // The JDK reads no certificate with an empty issuer.
        val issuer = if (name == null) named("nobody") else subject
        val hosts = dns.map { der(0x82, it.toByteArray()) } +
            listOfNotNull(ip?.let { der(0x87, InetAddress.getByName(it).address) })
        val extensions = if (hosts.isEmpty()) {
            ByteArray(0)
        } else {
            val alternative = der(SEQUENCE, *hosts.toTypedArray())
            // Critical: the JDK wants that when the subject is empty.
            val critical = der(BOOLEAN, byteArrayOf(-1))
            der(0xA3, der(SEQUENCE, der(SEQUENCE, oid(0x55, 0x1D, 0x11), critical, der(OCTET_STRING, alternative))))
        }
        val content = der(
            SEQUENCE,
            der(0xA0, der(INTEGER, byteArrayOf(2))),
            der(INTEGER, byteArrayOf(serial.incrementAndGet().toByte())),
            algorithm,
            issuer,
            der(SEQUENCE, time(from), time(to)),
            subject,
            key.public.encoded,
            extensions,
        )
        val signature = Signature.getInstance("SHA256withECDSA").run {
            initSign(key.private)
            update(content)
            sign()
        }
        return der(SEQUENCE, content, algorithm, der(BIT_STRING, byteArrayOf(0), signature))
    }

    private fun time(days: Long): ByteArray {
        val at = LocalDateTime.now(ZoneOffset.UTC).plusDays(days)
        return der(UTC_TIME, DateTimeFormatter.ofPattern("yyMMddHHmmss'Z'").format(at).toByteArray())
    }

    private fun oid(vararg bytes: Int) = der(0x06, ByteArray(bytes.size) { bytes[it].toByte() })

    private fun der(tag: Int, vararg parts: ByteArray): ByteArray {
        val body = parts.fold(ByteArray(0)) { all, part -> all + part }
        val size = body.size
        val length = when {
            size < 0x80 -> byteArrayOf(size.toByte())
            size < 0x100 -> byteArrayOf(0x81.toByte(), size.toByte())
            else -> byteArrayOf(0x82.toByte(), (size shr 8).toByte(), size.toByte())
        }
        return byteArrayOf(tag.toByte()) + length + body
    }

    companion object {
        private const val BOOLEAN = 0x01
        private const val INTEGER = 0x02
        private const val BIT_STRING = 0x03
        private const val OCTET_STRING = 0x04
        private const val UTF8_STRING = 0x0C
        private const val UTC_TIME = 0x17
        private const val SEQUENCE = 0x30
        private const val SET = 0x31
        private val serial = AtomicInteger()

        fun newKey(): KeyPair =
            KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    }
}
