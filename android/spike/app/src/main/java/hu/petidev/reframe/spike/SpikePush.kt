package hu.petidev.reframe.spike

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import org.json.JSONObject
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

class SpikePush : PushService() {
    override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) {
        val keys = endpoint.pubKeySet
        val json = JSONObject()
            .put("endpoint", endpoint.url)
            .put("p256dh", keys?.pubKey)
            .put("auth", keys?.auth)
            .put("temporary", endpoint.temporary)
        Events.file(this, "push-$instance.json").writeText(json.toString())
        Events.add(this, "push endpoint for $instance: host ${android.net.Uri.parse(endpoint.url).host}, ${endpoint.url.length} chars, keys ${keys != null}")
    }

    override fun onMessage(message: PushMessage, instance: String) {
        val text = message.content.decodeToString()
        val short = if (text.length > 80) "${text.take(80)}… (${message.content.size} bytes)" else text
        Events.add(this, "push message for $instance, decrypted ${message.decrypted}: $short")
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("spike", "Spike", NotificationManager.IMPORTANCE_DEFAULT))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        manager.notify(
            (System.currentTimeMillis() % 1_000_000).toInt(),
            Notification.Builder(this, "spike")
                .setSmallIcon(R.drawable.icon)
                .setContentTitle("Reframe spike")
                .setContentText(short)
                .setContentIntent(open)
                .setAutoCancel(true)
                .build(),
        )
    }

    override fun onRegistrationFailed(reason: FailedReason, instance: String) =
        Events.add(this, "push registration failed for $instance: $reason")

    override fun onUnregistered(instance: String) = Events.add(this, "push unregistered: $instance")

    override fun onTempUnavailable(instance: String) = Events.add(this, "push temporarily unavailable: $instance")
}
