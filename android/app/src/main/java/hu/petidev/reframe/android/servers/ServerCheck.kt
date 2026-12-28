package hu.petidev.reframe.android.servers

import hu.petidev.reframe.android.certs.Acceptance
import hu.petidev.reframe.android.certs.Question
import hu.petidev.reframe.android.certs.RequestTrust
import hu.petidev.reframe.android.certs.platformTrust
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URISyntaxException
import java.net.URL
import java.net.UnknownHostException
import java.security.cert.CertPathValidatorException
import java.security.cert.CertificateException
import java.util.concurrent.ExecutionException
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLException
import javax.net.ssl.SSLPeerUnverifiedException
import javax.net.ssl.X509ExtendedTrustManager
import org.json.JSONException
import org.json.JSONObject

const val MIN_API_VERSION = 1L

private const val ANSWER_LIMIT = 64 * 1024
private const val CONNECT_MILLIS = 5_000

sealed interface Failure {
    data object NoAnswer : Failure

    data object NotHttps : Failure

    data object TlsFailed : Failure

    /** Only the user can say yes to this certificate. */
    data class Untrusted(val question: Question) : Failure

    /** [status] is -1 when the answer is not HTTP. */
    data class NotReframe(val status: Int) : Failure

    data object HostRefused : Failure

    data object ApiVersion : Failure

    data class Redirect(val target: Origin) : Failure
}

sealed interface CheckResult {
    /** [certificate]: the SHA-256 of the server's certificate when only the user's acceptance allows it. */
    data class Found(val origin: Origin, val certificate: String? = null) : CheckResult

    data class Failed(val origin: Origin, val failure: Failure) : CheckResult
}

/**
 * Asks `GET /api/health` whether an address is a Reframe server. An address without a scheme is
 * tried with HTTPS, then with HTTP when nothing speaks TLS there. A redirect is never followed.
 */
class ServerCheck(
    private val limitMillis: Long = 10_000,
    private val platform: X509ExtendedTrustManager = platformTrust(),
) {
    private class Attempt(val result: CheckResult, val tryHttp: Boolean = false)

    /** Blocks. Interrupting the thread ends the request and throws [InterruptedException]. */
    fun check(address: Address, accepted: Acceptance? = null): CheckResult {
        val scheme = address.scheme
        if (scheme != null) return attempt(address.origin(scheme), accepted).result
        val first = attempt(address.origin(Scheme.HTTPS), accepted)
        return if (first.tryHttp) attempt(address.origin(Scheme.HTTP), accepted).result else first.result
    }

    private fun attempt(origin: Origin, accepted: Acceptance?): Attempt {
        val connection = URL("$origin/api/health").openConnection() as HttpURLConnection
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = minOf(CONNECT_MILLIS.toLong(), limitMillis).toInt()
        connection.readTimeout = limitMillis.toInt()
        connection.setRequestProperty("Accept", "application/json")
        connection.setRequestProperty("Connection", "close")
        val trust = RequestTrust(origin, accepted, platform)
        if (connection is HttpsURLConnection) trust.secure(connection)

        // The timeouts above are for one read each, and none covers the DNS lookup.
        val task = FutureTask { ask(origin, connection, trust) }
        Thread(task, "server-check").apply { isDaemon = true }.start()
        return try {
            task.get(limitMillis, TimeUnit.MILLISECONDS)
        } catch (_: TimeoutException) {
            connection.disconnect()
            failed(origin, Failure.NoAnswer, tryHttp = true)
        } catch (error: InterruptedException) {
            connection.disconnect()
            throw error
        } catch (error: ExecutionException) {
            throw error.cause ?: error
        }
    }

    private fun ask(origin: Origin, connection: HttpURLConnection, trust: RequestTrust): Attempt =
        try {
            val status = connection.responseCode
            if (status < 0) {
                failed(origin, Failure.NotReframe(status))
            } else {
                val stream = if (status < 400) connection.inputStream else connection.errorStream
                val result = judge(origin, status, connection.getHeaderField("Location"), stream?.use(::read))
                Attempt(if (result is CheckResult.Found) result.copy(certificate = trust.acceptedSha256) else result)
            }
        } catch (error: IOException) {
            trust.question?.let { failed(origin, Failure.Untrusted(it)) } ?: failureOf(origin, error)
        } finally {
            connection.disconnect()
        }

    private fun failed(origin: Origin, failure: Failure, tryHttp: Boolean = false) =
        Attempt(CheckResult.Failed(origin, failure), tryHttp)

    private fun failureOf(origin: Origin, error: IOException): Attempt {
        val causes = generateSequence<Throwable>(error) { it.cause }.take(10).toList()
        val certificate = causes.any {
            it is CertificateException || it is CertPathValidatorException || it is SSLPeerUnverifiedException
        }
        return when {
            // A certificate that cannot be read. Never on to HTTP: that would drop the encryption
            // without a word.
            certificate -> failed(origin, Failure.TlsFailed)
            error is UnknownHostException -> failed(origin, Failure.NoAnswer)
            error is SSLException && speaksTls(causes) -> failed(origin, Failure.TlsFailed)
            error is SSLException -> failed(origin, Failure.NotHttps, tryHttp = true)
            else -> failed(origin, Failure.NoAnswer, tryHttp = origin.scheme == Scheme.HTTPS)
        }
    }

    // A TLS alert, in the words of the JDK and of Android, can only come from a TLS server.
    private fun speaksTls(causes: List<Throwable>): Boolean =
        causes.any { cause ->
            val message = cause.message.orEmpty()
            listOf("alert", "unsupported_protocol", "no_shared_cipher")
                .any { message.contains(it, ignoreCase = true) }
        }

    /** The answer's text, or null when it is longer than any health answer. */
    private fun read(stream: InputStream): String? {
        val buffer = ByteArray(ANSWER_LIMIT + 1)
        var length = 0
        while (length < buffer.size) {
            val count = stream.read(buffer, length, buffer.size - length)
            if (count < 0) return String(buffer, 0, length, Charsets.UTF_8)
            length += count
        }
        return null
    }

    private fun judge(origin: Origin, status: Int, location: String?, body: String?): CheckResult {
        fun no(failure: Failure) = CheckResult.Failed(origin, failure)
        if (status in 300..399) {
            val target = location?.let { redirectTarget(origin, it) }
            return no(
                if (target != null && target != origin) Failure.Redirect(target) else Failure.NotReframe(status),
            )
        }
        val json = try {
            body?.let(::JSONObject)
        } catch (_: JSONException) {
            null
        }
        if (status == 400 && json?.opt("code") == "request.host") return no(Failure.HostRefused)
        if (status != 200 || json?.opt("version") !is String || json.opt("instance") !is String) {
            return no(Failure.NotReframe(status))
        }
        val api = json.opt("api_version")
        val known = (api is Int || api is Long) && (api as Number).toLong() >= MIN_API_VERSION
        return if (known) CheckResult.Found(origin) else no(Failure.ApiVersion)
    }

    /** Only the origin: the rest of the address may hold a token. */
    private fun redirectTarget(from: Origin, location: String): Origin? {
        val target = try {
            URI("$from/api/health").resolve(URI(location))
        } catch (_: URISyntaxException) {
            return null
        } catch (_: IllegalArgumentException) {
            return null
        }
        val host = target.host ?: return null
        val port = if (target.port < 0) "" else ":${target.port}"
        return Origin.parse("${target.scheme}://$host$port")
    }
}
