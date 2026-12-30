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
        val (groups, messages) = manager.activeNotifications.filter { it.tag != null }
            .partition { it.notification.flags and Notification.FLAG_GROUP_SUMMARY != 0 }
        val surplus = surplus(messages.map { it.tag to it.postTime }, tag)
        surplus.forEach { manager.cancel(it, ID) }
        // Android 10 leaves a group that has lost its last message, as an empty notification.
        val left = messages.map { it.tag } - surplus.toSet() + tag
        groups.filter { group -> left.none { it.startsWith(group.tag) } }.forEach { manager.cancel(it.tag, ID) }
        val notification = builder(server, named)
            .setContentTitle(message.title)
            .setShowWhen(true)
        if (message.text.isNotEmpty()) {
            notification.setContentText(message.text)
            notification.style = Notification.BigTextStyle().bigText(message.text)
        }
        message.at?.let { notification.setWhen(it * 1000) }
        manager.notify(tag, ID, notification.build())
        // Android puts several together by itself too, but a tap there opens the app anywhere.
        val group = tagOf(server.id, "")
        val summary = builder(server, named).setGroupSummary(true).build()
        fun nameIn(shown: Notification) = shown.extras.getString(Notification.EXTRA_SUB_TEXT)
        // Not with each message: Android counts these too.
        if (groups.none { it.tag == group && nameIn(it.notification) == nameIn(summary) }) manager.notify(group, ID, summary)
    }

    private fun builder(server: Server, named: Boolean): Notification.Builder =
        Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentIntent(open(server))
            .setAutoCancel(true)
            .setGroup(server.id)
            .setGroupAlertBehavior(Notification.GROUP_ALERT_CHILDREN)
            .setSubText(if (named) server.name else null)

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

        /**
         * Android 10 drops each further one of an app at 25, the groups and those that it has not shown yet
         * among them. The last one says that the queue is finished.
         */
        const val MOST = 10

        /** With an empty [subject]: of the whole group of the server. */
        fun tagOf(serverId: String, subject: String) = "$serverId/$subject"

        /** The oldest of [shown] (tag and time) that go before [tag] is shown. */
        fun surplus(shown: List<Pair<String, Long>>, tag: String): List<String> {
            val others = shown.filter { it.first != tag }
            return others.sortedBy { it.second }.take((others.size - (MOST - 1)).coerceAtLeast(0)).map { it.first }
        }

        fun settingsIntent(context: Context): Intent =
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
    }
}
