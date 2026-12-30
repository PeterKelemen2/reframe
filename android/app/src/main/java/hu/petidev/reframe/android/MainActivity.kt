package hu.petidev.reframe.android

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.Toast
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import hu.petidev.reframe.android.servers.Server
import hu.petidev.reframe.android.servers.ServerFormScreen
import hu.petidev.reframe.android.servers.ServerListScreen
import hu.petidev.reframe.android.web.WebActivity
import java.io.IOException

/**
 * The list of servers and the form. A start from the icon goes on to the last server, so this
 * stays only when there is none, or when the list was asked for.
 */
class MainActivity : Activity() {
    private var form: ServerFormScreen? = null
    private var back: OnBackInvokedCallback? = null

    /** What *Back* does. Null: Android ends this screen. */
    private var onBack: (() -> Unit)? = null
    private val book get() = app.book

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // The icon can put this on top of the task's web screen.
        if (intent.action == Intent.ACTION_MAIN && !isTaskRoot) {
            finish()
            return
        }
        if (savedInstanceState == null) {
            val server = when (intent.action) {
                ACTION_LIST -> null
                ACTION_OPEN -> book.store.find(intent.getStringExtra(EXTRA_SERVER))
                else -> book.store.last()
            }
            if (server != null) {
                open(server, toQueue = intent.getBooleanExtra(EXTRA_QUEUE, false))
                return
            }
        }
        val servers = book.store.servers()
        if (servers.isEmpty() || savedInstanceState?.getBoolean(STATE_FORM) == true) {
            showForm(book.store.find(savedInstanceState?.getString(STATE_EDITING)))
        } else {
            showList()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(STATE_FORM, form != null)
        outState.putString(STATE_EDITING, form?.editing?.id)
    }

    override fun onDestroy() {
        form?.close()
        super.onDestroy()
    }

    @Deprecated("Android 12 and older")
    @SuppressLint("GestureBackNavigation")
    override fun onBackPressed() {
        val action = onBack
        if (action != null) {
            action()
        } else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    private fun showList() {
        form?.close()
        form = null
        val servers = book.store.servers()
        // No page to go back to: the server that was open last is removed.
        catchBack(if (book.store.last() == null) ({ openRemaining(servers) }) else null)
        val screen = ServerListScreen(
            this,
            servers,
            open = { open(it) },
            add = { showForm(null) },
            edit = ::showForm,
            remove = ::remove,
        )
        show(screen.view)
    }

    private fun showForm(editing: Server?) {
        form?.close()
        val first = book.store.servers().isEmpty()
        val screen = ServerFormScreen(
            this,
            editing,
            saved = { server -> if (first) open(server) else showList() },
            cancel = if (first) null else ::showList,
        )
        form = screen
        catchBack(if (first) null else ::showList)
        show(screen.view)
    }

    /** The only server, or a word that one has to be chosen. After that *Back* leaves the app. */
    private fun openRemaining(servers: List<Server>) {
        val only = servers.singleOrNull()
        if (only != null) return open(only)
        catchBack(null)
        Toast.makeText(this, R.string.choose_server, Toast.LENGTH_LONG).show()
    }

    private fun show(view: View) {
        setContentView(view)
        view.keepClearOfBars()
        view.requestApplyInsets()
    }

    private fun remove(server: Server) {
        try {
            book.remove(server.id)
        } catch (_: IOException) {
            Toast.makeText(this, R.string.save_failed, Toast.LENGTH_LONG).show()
        }
        if (book.store.servers().isEmpty()) showForm(null) else showList()
    }

    /**
     * Opens the server as the only screen: *Back* leaves the app from there. When its page is open
     * under this one, the page is kept as it is.
     */
    private fun open(server: Server, toQueue: Boolean = false) {
        startActivity(
            WebActivity.intent(this, server.id, toQueue)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        )
        finish()
    }

    /** From Android 13 on, *Back* comes through a callback, registered only while it has a use. */
    private fun catchBack(action: (() -> Unit)?) {
        onBack = action
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val current = back
        if (action != null && current == null) {
            val callback = OnBackInvokedCallback { onBack?.invoke() }
            back = callback
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
        } else if (action == null && current != null) {
            onBackInvokedDispatcher.unregisterOnBackInvokedCallback(current)
            back = null
        }
    }

    companion object {
        /** Shows the list and opens no server by itself. */
        const val ACTION_LIST = "hu.petidev.reframe.android.LIST"

        /** Opens the server named by [EXTRA_SERVER]. */
        const val ACTION_OPEN = "hu.petidev.reframe.android.OPEN"
        const val EXTRA_SERVER = "server"
        private const val EXTRA_QUEUE = "queue"
        private const val STATE_FORM = "form"
        private const val STATE_EDITING = "editing"

        fun listIntent(context: Context): Intent =
            Intent(context, MainActivity::class.java).setAction(ACTION_LIST)

        fun openIntent(context: Context, id: String): Intent =
            Intent(context, MainActivity::class.java).setAction(ACTION_OPEN).putExtra(EXTRA_SERVER, id)

        /** Opens the server at its queue. */
        fun queueIntent(context: Context, id: String): Intent = openIntent(context, id).putExtra(EXTRA_QUEUE, true)
    }
}
