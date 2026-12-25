package hu.petidev.reframe.spike

import android.annotation.SuppressLint
import android.content.Context
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSession
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager
import kotlin.concurrent.thread

/** The app's own requests, which must take the same certificate as the WebView does. */
object Requests {
    private class Pinned(private val print: String?) : X509TrustManager {
        private val system = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
            .apply { init(null as KeyStore?) }
            .trustManagers.filterIsInstance<X509TrustManager>().first()
        var seen: String? = null
        var pinned = false

        override fun checkServerTrusted(chain: Array<X509Certificate>, type: String) {
            seen = MainActivity.sha(chain[0].encoded)
            pinned = print != null && seen == print
            if (pinned) return
            if (print != null) throw CertificateException("another certificate: $seen")
            system.checkServerTrusted(chain, type)
        }

        @SuppressLint("TrustAllX509TrustManager")
        override fun checkClientTrusted(chain: Array<X509Certificate>, type: String) = throw CertificateException()

        override fun getAcceptedIssuers(): Array<X509Certificate> = system.acceptedIssuers
    }

    fun start(context: Context, url: String, print: String?) {
        thread {
            val trust = Pinned(print)
            val result = runCatching {
                val connection = URL(url).openConnection() as HttpURLConnection
                connection.connectTimeout = 5000
                connection.readTimeout = 5000
                connection.instanceFollowRedirects = false
                if (connection is HttpsURLConnection) {
                    connection.sslSocketFactory = SSLContext.getInstance("TLS")
                        .apply { init(null, arrayOf(trust), null) }.socketFactory
                    val normal = HttpsURLConnection.getDefaultHostnameVerifier()
                    connection.setHostnameVerifier { host: String, session: SSLSession -> trust.pinned || normal.verify(host, session) }
                }
                val code = connection.responseCode
                val stream = if (code < 400) connection.inputStream else connection.errorStream
                "$code ${stream?.use { it.readBytes().decodeToString().take(120) }}"
            }
            Events.add(context, "request $url pin=${print?.take(12)} seen=${trust.seen?.take(12)}: ${result.fold({ it }, { "${it.javaClass.simpleName}: ${it.message} / cause ${it.cause?.message}" })}")
        }
    }
}
