package hu.petidev.reframe.android.servers

import android.app.Activity
import android.graphics.Rect
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import hu.petidev.reframe.android.BuildConfig
import hu.petidev.reframe.android.R
import hu.petidev.reframe.android.app
import java.io.IOException

/** Adds a server, or changes [editing]. The address is checked before it is saved. */
class ServerFormScreen(
    private val activity: Activity,
    val editing: Server?,
    private val saved: (Server) -> Unit,
    cancel: (() -> Unit)?,
) {
    val view: View =
        activity.layoutInflater.inflate(R.layout.screen_form, activity.findViewById(android.R.id.content), false)
    private val book = activity.app.book
    private val name: EditText = view.findViewById(R.id.name)
    private val address: EditText = view.findViewById(R.id.address)
    private val unencrypted: TextView = view.findViewById(R.id.unencrypted)
    private val error: TextView = view.findViewById(R.id.error)
    private val checking: View = view.findViewById(R.id.checking)
    private val save: Button = view.findViewById(R.id.save)

    private var running: Thread? = null

    /** The HTTP origin that waits for the second *Save*. */
    private var unconfirmed: Origin? = null

    init {
        view.findViewById<TextView>(R.id.title).setText(if (editing == null) R.string.add_server else R.string.edit_server)
        view.findViewById<TextView>(R.id.version).text =
            activity.getString(R.string.version, BuildConfig.VERSION_NAME)
        if (editing != null) {
            name.setText(editing.name)
            address.setText(editing.origin.toString())
        }
        address.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(text: CharSequence, start: Int, count: Int, after: Int) = Unit

            override fun onTextChanged(text: CharSequence, start: Int, before: Int, count: Int) = Unit

            override fun afterTextChanged(text: Editable) = reset()
        })
        address.setOnEditorActionListener { _, action, _ ->
            (action == EditorInfo.IME_ACTION_DONE).also { if (it) submit() }
        }
        save.setOnClickListener { submit() }
        view.findViewById<View>(R.id.cancel).apply {
            visibility = if (cancel == null) View.GONE else View.VISIBLE
            setOnClickListener { cancel?.invoke() }
        }
        reset()
    }

    /** Ends a running check. */
    fun close() {
        running?.interrupt()
        running = null
    }

    private fun reset() {
        close()
        unconfirmed = null
        error.visibility = View.GONE
        checking.visibility = View.GONE
        save.isEnabled = true
        save.setText(R.string.save)
        val typed = address.text.trim().startsWith("http://", ignoreCase = true)
        unencrypted.setText(R.string.unencrypted_warning)
        unencrypted.visibility = if (typed) View.VISIBLE else View.GONE
    }

    private fun submit() {
        if (running != null) return
        unconfirmed?.let { return store(it) }
        hideKeyboard()
        follow(beforeCheck(address.text.toString(), editing, book.store.servers()))
    }

    private fun follow(step: SaveStep) {
        when (step) {
            is SaveStep.Invalid -> show(step.problem.message())
            is SaveStep.Taken -> show(Message(R.string.server_taken, listOf(step.by.name)))
            is SaveStep.Check -> check(step.address)
            is SaveStep.Save -> store(step.origin)
            is SaveStep.Confirm -> {
                unconfirmed = step.origin
                unencrypted.text = activity.getString(R.string.unencrypted_found, step.origin.toString())
                unencrypted.visibility = View.VISIBLE
                save.setText(R.string.save_unencrypted)
            }
        }
    }

    private fun check(target: Address) {
        error.visibility = View.GONE
        checking.visibility = View.VISIBLE
        save.isEnabled = false
        val check = activity.app.serverCheck()
        val thread = Thread {
            val result = try {
                check.check(target)
            } catch (_: InterruptedException) {
                return@Thread
            }
            val done = Thread.currentThread()
            activity.runOnUiThread {
                if (running !== done) return@runOnUiThread
                running = null
                checking.visibility = View.GONE
                save.isEnabled = true
                when (result) {
                    is CheckResult.Failed -> show(result.message())
                    is CheckResult.Found -> follow(afterCheck(target, result.origin, editing, book.store.servers()))
                }
            }
        }
        running = thread
        thread.start()
    }

    private fun show(message: Message) {
        error.text = message.text(activity)
        error.visibility = View.VISIBLE
        // On a low screen the text is below what is in sight.
        error.post { error.requestRectangleOnScreen(Rect(0, 0, error.width, error.height)) }
    }

    private fun store(origin: Origin) {
        val title = name.text.toString().trim().ifEmpty { origin.authority }
        val server = try {
            if (editing == null) {
                book.add(title, origin)
            } else {
                book.edit(editing.id, title, origin)
                Server(editing.id, title, origin)
            }
        } catch (_: IOException) {
            return show(Message(R.string.save_failed))
        }
        hideKeyboard()
        saved(server)
    }

    private fun hideKeyboard() {
        activity.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(view.windowToken, 0)
    }
}
