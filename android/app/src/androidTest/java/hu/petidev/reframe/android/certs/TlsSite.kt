package hu.petidev.reframe.android.certs

import hu.petidev.reframe.android.servers.end
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLSocket
import kotlin.concurrent.thread

/**
 * A web server with TLS on the loopback address. The next connection gets the present [certificate].
 * [answer] has the body for a path, or null for a 404; `/live` is a WebSocket.
 */
class TlsSite(@Volatile var certificate: TestCertificate, var answer: (String) -> Reply?) : Closeable {
    class Reply(
        val type: String,
        val body: ByteArray,
        val status: Int = 200,
        val location: String? = null,
        val headers: List<String> = listOf("Cache-Control: no-store"),
    )

    /** The paths of the requests, in order: what arrived inside a TLS connection. */
    val requests = CopyOnWriteArrayList<String>()

    /** How many connections came, also those that ended in the handshake. */
    val connections = AtomicInteger()

    private val open = CopyOnWriteArrayList<Socket>()
    private val listener = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val port: Int get() = listener.localPort
    val origin: String get() = "https://127.0.0.1:$port"

    init {
        thread(isDaemon = true) {
            while (true) {
                val socket = try {
                    listener.accept()
                } catch (_: IOException) {
                    break
                }
                connections.incrementAndGet()
                open.add(socket)
                thread(isDaemon = true) {
                    try {
                        serve(socket)
                    } catch (_: IOException) {
                        // Refused in the handshake, or gone.
                    }
                }
            }
        }
    }

    private fun serve(plain: Socket) {
        val socket = certificate.context.socketFactory.createSocket(plain, null, plain.port, true) as SSLSocket
        socket.useClientMode = false
        socket.use {
            val input = socket.inputStream.buffered()
            while (true) {
                val head = generateSequence { readLine(input) }.takeWhile { it.isNotEmpty() }.toList()
                if (head.isEmpty()) return
                val path = head.first().split(' ')[1]
                val length = head.find { it.startsWith("Content-Length:", ignoreCase = true) }?.substringAfter(':')?.trim()?.toInt() ?: 0
                for (i in 1..length) if (input.read() < 0) return
                requests.add(path)
                if (path == "/live") return stayLive(socket, head)
                val reply = answer(path) ?: Reply("text/plain", "none".toByteArray(), 404)
                val location = reply.location?.let { "Location: $it\r\n" }.orEmpty()
                socket.outputStream.write(
                    ("HTTP/1.1 ${reply.status} Status\r\nContent-Type: ${reply.type}\r\n" +
                        reply.headers.joinToString("") { "$it\r\n" } +
                        "Access-Control-Allow-Origin: *\r\n$location" +
                        "Content-Length: ${reply.body.size}\r\n\r\n").toByteArray() + reply.body,
                )
                socket.outputStream.flush()
            }
        }
    }

    private fun readLine(input: InputStream): String? {
        val line = StringBuilder()
        while (true) {
            val next = input.read()
            if (next < 0) return null
            if (next == '\n'.code) return line.toString().trimEnd('\r')
            line.append(next.toChar())
        }
    }

    private fun stayLive(socket: Socket, head: List<String>) {
        val key = head.first { it.startsWith("Sec-WebSocket-Key:", ignoreCase = true) }.substringAfter(':').trim()
        val digest = MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray())
        socket.outputStream.write(
            ("HTTP/1.1 101 Switching\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
                "Sec-WebSocket-Accept: ${Base64.getEncoder().encodeToString(digest)}\r\n\r\n").toByteArray(),
        )
        socket.outputStream.write(byteArrayOf(0x81.toByte(), 2) + "hi".toByteArray())
        socket.outputStream.flush()
        while (socket.inputStream.read() >= 0) Unit
    }

    /** As a restart of the server does. */
    fun dropConnections() {
        open.forEach(Socket::end)
        open.clear()
    }

    override fun close() {
        listener.close()
        dropConnections()
    }
}
