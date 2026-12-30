package hu.petidev.reframe.android.push

import android.os.Handler
import android.os.Looper
import hu.petidev.reframe.android.app
import hu.petidev.reframe.android.servers.PushAddress
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage as Received

/** What the library received for one server; its `instance` is the server's id. */
class PushEvents : PushService() {
    // The library calls from more than one thread.
    private val main = Handler(Looper.getMainLooper())

    override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) {
        val keys = endpoint.pubKeySet ?: return onRegistrationFailed(FailedReason.INTERNAL_ERROR, instance)
        val address = PushAddress(endpoint.url, keys.pubKey, keys.auth)
        main.post { app.push.onAddress(instance, address, endpoint.temporary) }
    }

    override fun onMessage(message: Received, instance: String) {
        main.post { app.push.onMessage(instance, message.content, message.decrypted) }
    }

    override fun onRegistrationFailed(reason: FailedReason, instance: String) {
        main.post { app.push.onFailed(instance) }
    }

    override fun onUnregistered(instance: String) {
        main.post { app.push.onUnregistered(instance) }
    }
}
