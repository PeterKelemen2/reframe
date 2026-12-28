package hu.petidev.reframe.android.servers

import android.content.Context
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import hu.petidev.reframe.android.MainActivity
import hu.petidev.reframe.android.R

/** The servers in the menu of a long press on the icon, beside the manifest's *Manage servers*. */
fun publishShortcuts(context: Context, servers: List<Server>) {
    val manager = context.getSystemService(ShortcutManager::class.java)
    val all = servers.mapIndexed { rank, server ->
        ShortcutInfo.Builder(context, server.id)
            .setShortLabel(server.name)
            .setLongLabel(server.name)
            .setIcon(Icon.createWithResource(context, R.drawable.ic_shortcut_server))
            .setIntent(MainActivity.openIntent(context, server.id))
            .setRank(rank)
            .build()
    }
    val room = manager.maxShortcutCountPerActivity - manager.manifestShortcuts.size
    manager.dynamicShortcuts = all.take(room)
    // Renames also reach a pinned shortcut that is not in the menu.
    manager.updateShortcuts(all)
    val gone = manager.pinnedShortcuts
        .filter { pinned -> !pinned.isDeclaredInManifest && servers.none { it.id == pinned.id } }
        .map { it.id }
    if (gone.isNotEmpty()) manager.disableShortcuts(gone, context.getString(R.string.shortcut_removed))
}
