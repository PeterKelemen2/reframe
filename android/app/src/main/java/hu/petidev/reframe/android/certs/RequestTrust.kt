package hu.petidev.reframe.android.certs

import android.annotation.SuppressLint
import hu.petidev.reframe.android.servers.Origin
import java.net.Socket
import java.security.KeyStore
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLEngine
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509ExtendedTrustManager

/** Android's own check, with the CAs that the user installed (`network_security_config`). */
fun platformTrust(): X509ExtendedTrustManager =
    TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        .apply { init(null as KeyStore?) }
        .trustManagers.filterIsInstance<X509ExtendedTrustManager>().single()

/**
 * The certificate decision for one HTTPS request of the app to [origin]. The TLS handshake asks for
 * it, so without a yes neither the request line nor a header leaves. For one connection only.
 */
class RequestTrust(
    private val origin: Origin,
    private val accepted: Acceptance?,
    private val platform: X509ExtendedTrustManager = platformTrust(),
) {
    /** Set when the certificate ended the request: only the user can say yes to it. */
    @Volatile
    var question: Question? = null
        private set

    /** The SHA-256 of the server's certificate when the user's acceptance let the request go. */
    @Volatile
    var acceptedSha256: String? = null
        private set

    /** The certificate that Android trusts, its name not looked at yet. */
    @Volatile
    private var chainTrusted: X509Certificate? = null

    /** Call before [connection] connects. It follows no redirect: another origin needs its own decision. */
    fun secure(connection: HttpsURLConnection) {
        require(originOf(connection.url.toString()) == origin) { "a connection to another origin" }
        connection.instanceFollowRedirects = false
        // A context of its own has no TLS session to resume: a resumed one shows no certificate.
        val context = SSLContext.getInstance("TLS")
        context.init(null, arrayOf(HandshakeCheck()), null)
        connection.sslSocketFactory = context.socketFactory
        val names = HttpsURLConnection.getDefaultHostnameVerifier()
        // Runs after the handshake and before the request. A name is right only on a trusted chain.
        connection.hostnameVerifier = HostnameVerifier { host, session ->
            val leaf = session.peerCertificates.first() as X509Certificate
            allows(leaf, trusted = leaf == chainTrusted && names.verify(host, session))
        }
    }

    private fun allows(leaf: X509Certificate, trusted: Boolean): Boolean {
        val decision = decide(accepted, origin, leaf, trusted)
        question = decision.question(origin, leaf)
        acceptedSha256 = if (decision == Decision.Accepted) leaf.sha256() else null
        return question == null
    }

    @SuppressLint("CustomX509TrustManager")
    private inner class HandshakeCheck : X509ExtendedTrustManager() {
        // Android's check needs the socket or the engine: the host name of its handshake picks the rules.
        override fun checkServerTrusted(chain: Array<X509Certificate>, type: String, socket: Socket) =
            check(chain) { platform.checkServerTrusted(chain, type, socket) }

        override fun checkServerTrusted(chain: Array<X509Certificate>, type: String, engine: SSLEngine) =
            check(chain) { platform.checkServerTrusted(chain, type, engine) }

        override fun checkServerTrusted(chain: Array<X509Certificate>, type: String) =
            check(chain) { platform.checkServerTrusted(chain, type) }

        private fun check(chain: Array<X509Certificate>, byPlatform: () -> Unit) {
            val leaf = chain.firstOrNull() ?: throw CertificateException("no certificate")
            val trusted = try {
                byPlatform()
                true
            } catch (_: CertificateException) {
                false
            }
            chainTrusted = leaf.takeIf { trusted }
            if (!allows(leaf, trusted)) throw CertificateException("neither trusted nor accepted")
        }

        override fun checkClientTrusted(chain: Array<X509Certificate>, type: String, socket: Socket) = refuse()

        override fun checkClientTrusted(chain: Array<X509Certificate>, type: String, engine: SSLEngine) = refuse()

        override fun checkClientTrusted(chain: Array<X509Certificate>, type: String) = refuse()

        private fun refuse(): Nothing = throw CertificateException("the app is no server")

        override fun getAcceptedIssuers(): Array<X509Certificate> = platform.acceptedIssuers
    }
}
