package hu.petidev.reframe.android

import android.app.Application
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import hu.petidev.reframe.android.push.Notifications
import hu.petidev.reframe.android.push.Push
import hu.petidev.reframe.android.push.PushMessage
import hu.petidev.reframe.android.push.PushPhone
import hu.petidev.reframe.android.push.PushScreen
import hu.petidev.reframe.android.push.UnifiedPushWays
import hu.petidev.reframe.android.servers.Phone
import hu.petidev.reframe.android.servers.Server
import hu.petidev.reframe.android.servers.ServerBook
import hu.petidev.reframe.android.servers.ServerCheck
import hu.petidev.reframe.android.servers.ServerStore
import hu.petidev.reframe.android.servers.publishShortcuts
import hu.petidev.reframe.android.web.Profiles
import java.io.File
import java.io.IOException

class ReframeApp : Application() {
    val book: ServerBook by lazy {
        ServerBook(ServerStore(File(noBackupFilesDir, "servers.json")), object : Phone {
            override fun forget(server: Server) {
                Profiles.clear(server.id)
                push.forget(server.id)
                notifications.removeAll(server.id)
            }

            override fun listChanged(servers: List<Server>) = publishShortcuts(this@ReframeApp, servers)
        })
    }

    val notifications by lazy { Notifications(this) }

    /** The screens that show a server's page. Main thread. */
    val screens = mutableSetOf<PushScreen>()

    val push: Push by lazy {
        val main = Handler(Looper.getMainLooper())
        Push(book.store, UnifiedPushWays(this), object : PushPhone {
            /** The user's own name for the phone: a maker's model is often only a code. */
            override val name: String
                get() = Settings.Global.getString(contentResolver, Settings.Global.DEVICE_NAME)
                    ?.takeIf { it.isNotBlank() } ?: Build.MODEL

            override fun later(millis: Long, task: () -> Unit) {
                main.postDelayed(task, millis)
            }

            override fun changed(id: String) = screens.toList().forEach { it.pushChanged(id) }

            override fun isShowing(id: String): Boolean = screens.any { it.isShowing(id) }

            override fun notify(server: Server, message: PushMessage, named: Boolean) =
                notifications.show(server, message, named)
        })
    }

    fun serverCheck(): ServerCheck = ServerCheck()

    override fun onCreate() {
        super.onCreate()
        // Before any WebView exists: a profile that was loaded cannot be deleted.
        try {
            Profiles.deleteVanished(book.store)
        } catch (_: IOException) {
            // The next start tries again.
        }
        publishShortcuts(this, book.store.servers())
    }
}

val Context.app: ReframeApp get() = applicationContext as ReframeApp
