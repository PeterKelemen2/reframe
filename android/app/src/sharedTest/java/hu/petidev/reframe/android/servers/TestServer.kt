package hu.petidev.reframe.android.servers

import java.io.Closeable
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import kotlin.concurrent.thread

private const val TLS_HELLO = 0x16

/**
 * Ends the connection of a plain socket that another thread serves, with TLS over it or not. That
 * thread closes it: Android 10 crashes when a TLS socket is closed at the end of its handshake, and
 * a closed socket's descriptor can belong to a new one while TLS still uses it.
 */
fun Socket.end() {
    try {
        shutdownInput()
        shutdownOutput()
    } catch (_: IOException) {
        // It has ended already.
    }
}

/**
 * A server on the loopback address for one test, as much of HTTP as the check needs.
 * [seen] lists what came in, in order: `TLS` for a TLS handshake at a plain server, else the
 * request line.
 */
class TestServer(
    private val tls: SSLContext? = null,
    private val onTls: TestServer.(Socket) -> Unit = { it.respond(400, "") },
    private val answer: TestServer.(Socket) -> Unit,
) : Closeable {
    val seen = CopyOnWriteArrayList<String>()

    /** How many bytes came in, at a TLS server those inside the encryption. */
    val received = AtomicInteger()

    /** How many connections the client has ended while the server still sent or waited. */
    @Volatile
    var dropped = 0

    @Volatile
    private var closed = false

    private val sockets = CopyOnWriteArrayList<Socket>()
    private val listener = ServerSocket(0, 50, loopback)

    val port: Int get() = listener.localPort

    init {
        thread(isDaemon = true) {
            while (!closed) {
                val socket = try {
                    listener.accept()
                } catch (_: IOException) {
                    break
                }
                sockets.add(socket)
                thread(isDaemon = true) {
                    try {
                        serve(tls?.over(socket) ?: socket)
                    } catch (_: IOException) {
                        // The client gave up: some tests want that.
                    }
                }
            }
        }
    }

    private fun serve(socket: Socket) {
        socket.use {
            val input = socket.getInputStream()
            val first = input.read()
            if (first < 0) return
            received.incrementAndGet()
            if (tls == null && first == TLS_HELLO) {
                seen.add("TLS")
                // Read what came: closing with it unread resets the connection.
                while (input.available() > 0) input.read()
                onTls(socket)
                return
            }
            val head = StringBuilder().append(first.toChar())
            while (!head.endsWith("\r\n\r\n")) {
                val next = input.read()
                if (next < 0) return
                received.incrementAndGet()
                head.append(next.toChar())
            }
            seen.add(head.lineSequence().first())
            answer(socket)
        }
    }

    private fun SSLContext.over(plain: Socket): Socket {
        val socket = socketFactory.createSocket(plain, null, plain.port, true) as SSLSocket
        socket.useClientMode = false
        return socket
    }

    /** Says nothing, or [send] now and then, until the client drops the connection. */
    fun silence(socket: Socket, send: ByteArray? = null) {
        try {
            socket.soTimeout = 100
            while (!closed) {
                if (send != null) socket.getOutputStream().write(send)
                try {
                    if (socket.getInputStream().read() < 0) break
                } catch (_: SocketTimeoutException) {
                    // Still there.
                }
            }
        } catch (_: IOException) {
            // The same as an end of the stream.
        }
        if (!closed) dropped++
    }

    override fun close() {
        closed = true
        listener.close()
        sockets.forEach(Socket::end)
    }

    companion object {
        private val loopback: InetAddress = InetAddress.getByName("127.0.0.1")

        const val HEALTH = """{"version":"0.14.0","api_version":2,"instance":"abc","uptime":1.5}"""

        fun Socket.respond(status: Int, body: String, vararg headers: String) {
            val bytes = body.toByteArray()
            val head = buildString {
                append("HTTP/1.1 $status Status\r\n")
                headers.forEach { append("$it\r\n") }
                append("Content-Length: ${bytes.size}\r\nConnection: close\r\n\r\n")
            }
            getOutputStream().write(head.toByteArray() + bytes)
            getOutputStream().flush()
        }

        fun Socket.send(text: String) {
            getOutputStream().write(text.toByteArray())
            getOutputStream().flush()
        }

        /** Refuses a handshake as a TLS server does: a fatal `internal_error` alert. */
        fun Socket.refuseTls() {
            getOutputStream().write(byteArrayOf(0x15, 0x03, 0x03, 0x00, 0x02, 0x02, 0x50))
            getOutputStream().flush()
        }

        /** A plain HTTP server that answers every request with the same. */
        fun answering(status: Int, body: String, vararg headers: String) =
            TestServer { it.respond(status, body, *headers) }
    }
}
