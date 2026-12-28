package hu.petidev.reframe.android

import android.app.Application
import android.content.Context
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
                // A push registration is to be ended here: the list still holds the server's entry.
            }

            override fun listChanged(servers: List<Server>) = publishShortcuts(this@ReframeApp, servers)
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
