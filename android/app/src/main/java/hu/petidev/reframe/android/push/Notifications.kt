package hu.petidev.reframe.android.push

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import hu.petidev.reframe.android.MainActivity
import hu.petidev.reframe.android.R
import hu.petidev.reframe.android.servers.Server

/** The messages as Android's notifications: one for each job, so that none hides another's result. */
class Notifications(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)

    /** Whether Android shows them: neither the app's switch nor the channel's is off. */
    fun areOn(): Boolean =
        manager.areNotificationsEnabled() &&
            manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE

    /** [named]: with the server's name. */
    fun show(server: Server, message: PushMessage, named: Boolean) {
        val name = context.getString(R.string.channel_jobs)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, name, NotificationManager.IMPORTANCE_DEFAULT))
        val tag = tagOf(server.id, message.subject)
        val shown = manager.activeNotifications.mapNotNull { active -> active.tag?.let { it to active.postTime } }
        surplus(shown.filter { PREFIX in it.first }, tag).forEach { manager.cancel(it, ID) }
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(message.title)
            .setContentIntent(open(server))
            .setAutoCancel(true)
            .setShowWhen(true)
        if (message.text.isNotEmpty()) {
            notification.setContentText(message.text)
            notification.style = Notification.BigTextStyle().bigText(message.text)
        }
        if (named) notification.setSubText(server.name)
        message.at?.let { notification.setWhen(it * 1000) }
        manager.notify(tag, ID, notification.build())
    }

    /** A tap on one of a removed server would open nothing. */
    fun removeAll(serverId: String) {
        manager.activeNotifications.mapNotNull { it.tag }
            .filter { it.startsWith(tagOf(serverId, "")) }
            .forEach { manager.cancel(it, ID) }
    }

    private fun open(server: Server): PendingIntent {
        // Android takes two intents that differ only in their extras for one.
        val intent = MainActivity.queueIntent(context, server.id).setIdentifier(server.id)
        return PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }

    companion object {
        private const val CHANNEL = "jobs"
        private const val ID = 1
        private const val PREFIX = "server/"

        /** Android drops each further one of an app that shows 50, and the last tells that the queue is done. */
        const val MOST = 20

        fun tagOf(serverId: String, subject: String) = "$PREFIX$serverId/$subject"

        /** The oldest of [shown] (tag and time) that go before [tag] is shown. */
        fun surplus(shown: List<Pair<String, Long>>, tag: String): List<String> {
            val others = shown.filter { it.first != tag }
            return others.sortedBy { it.second }.take((others.size - (MOST - 1)).coerceAtLeast(0)).map { it.first }
        }

        fun settingsIntent(context: Context): Intent =
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
    }
}
