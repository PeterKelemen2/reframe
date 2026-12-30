package hu.petidev.reframe.android.web

import android.app.Activity
import android.net.http.SslError
import android.webkit.SslErrorHandler
import android.webkit.WebView
import android.widget.Toast
import hu.petidev.reframe.android.R
import hu.petidev.reframe.android.app
import hu.petidev.reframe.android.certs.CertificateDialog
import hu.petidev.reframe.android.certs.PageTrust
import hu.petidev.reframe.android.certs.Question
import hu.petidev.reframe.android.servers.Server
import java.io.IOException

/**
 * [PageTrust] for the WebView of a screen: its certificate errors, its memory and the question.
 * [accepted]: load the page again. [refused]: the user said no. Main thread.
 */
class WebCertificates(
    private val activity: Activity,
    private val web: WebView,
    server: Server,
    private val accepted: () -> Unit,
    private val refused: () -> Unit,
) {
    private val trust = PageTrust(activity.app.book, server, ::ask)
    private var dialog: CertificateDialog? = null

    /** Whether the user is reading a question. */
    val isAsking: Boolean get() = dialog != null

    /** For `WebViewClient.onReceivedSslError`. */
    fun onSslError(handler: SslErrorHandler, error: SslError) {
        if (trust.allows(error.url, error.certificate.x509Certificate)) {
            handler.proceed()
            // WebView would go on to take this certificate for the host, on any port and without a word.
            web.clearSslPreferences()
        } else {
            handler.cancel()
        }
    }

    /** For `WebViewClient.onPageFinished`. */
    fun onPageFinished() {
        // Not the WebView's URL: that can be of a load under way, beside the certificate of the page before.
        val url = web.copyBackForwardList().currentItem?.url
        try {
            trust.shown(url, web.certificate?.x509Certificate)
        } catch (_: IOException) {
            // The next page tries again.
        }
    }

    val hasRefused: Boolean get() = trust.hasRefused

    /** Before the app tries again: a certificate that was refused is asked about again. */
    fun forgetRefusals() = trust.forgetRefusals()

    /** Before the screen ends. WebView can still report an error after that. */
    fun close() {
        trust.close()
        dialog?.close()
        dialog = null
    }

    private fun ask(question: Question) {
        dialog = CertificateDialog(activity, question) { yes ->
            dialog = null
            val again = try {
                trust.answer(yes)
            } catch (_: IOException) {
                Toast.makeText(activity, R.string.save_failed, Toast.LENGTH_LONG).show()
                false
            }
            if (again) accepted() else refused()
        }
    }
}
