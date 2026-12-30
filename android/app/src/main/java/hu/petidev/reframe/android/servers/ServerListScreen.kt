package hu.petidev.reframe.android.servers

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.PopupMenu
import android.widget.TextView
import hu.petidev.reframe.android.BuildConfig
import hu.petidev.reframe.android.NoticesActivity
import hu.petidev.reframe.android.R

class ServerListScreen(
    private val activity: Activity,
    servers: List<Server>,
    open: (Server) -> Unit,
    add: () -> Unit,
    edit: (Server) -> Unit,
    remove: (Server) -> Unit,
) {
    val view: View =
        activity.layoutInflater.inflate(R.layout.screen_list, activity.findViewById(android.R.id.content), false)

    init {
        val rows = view.findViewById<ViewGroup>(R.id.servers)
        for (server in servers) {
            val row = activity.layoutInflater.inflate(R.layout.row_server, rows, false)
            row.findViewById<TextView>(R.id.server_name).text = server.name
            row.findViewById<TextView>(R.id.server_address).text = server.origin.toString()
            if (server.origin.scheme == Scheme.HTTP) {
                row.findViewById<View>(R.id.server_unencrypted).visibility = View.VISIBLE
            }
            row.findViewById<View>(R.id.server_open).setOnClickListener { open(server) }
            val more = row.findViewById<View>(R.id.server_more)
            more.contentDescription = activity.getString(R.string.server_options, server.name)
            more.setOnClickListener {
                PopupMenu(activity, more, Gravity.END).apply {
                    menu.add(R.string.edit).setOnMenuItemClickListener {
                        edit(server)
                        true
                    }
                    menu.add(R.string.remove).setOnMenuItemClickListener {
                        confirm(server, remove)
                        true
                    }
                    show()
                }
            }
            rows.addView(row)
        }
        view.findViewById<View>(R.id.add).setOnClickListener { add() }
        view.findViewById<TextView>(R.id.version).text =
            activity.getString(R.string.version, BuildConfig.VERSION_NAME)
        view.findViewById<View>(R.id.licences).setOnClickListener {
            activity.startActivity(Intent(activity, NoticesActivity::class.java))
        }
    }

    private fun confirm(server: Server, remove: (Server) -> Unit) {
        AlertDialog.Builder(activity)
            .setTitle(activity.getString(R.string.remove_title, server.name))
            .setMessage(R.string.remove_message)
            .setPositiveButton(R.string.remove) { _, _ -> remove(server) }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }
}
