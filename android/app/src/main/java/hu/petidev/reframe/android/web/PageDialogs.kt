package hu.petidev.reframe.android.web

import android.app.Activity
import android.app.AlertDialog
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.widget.EditText
import android.widget.FrameLayout
import hu.petidev.reframe.android.R
import hu.petidev.reframe.android.app

/** The dialogs that a page opens with JavaScript, under the server's name. The page waits for them. */
class PageDialogs(private val activity: Activity, private val server: String) {
    private var open: AlertDialog? = null

    fun alert(message: String?, result: JsResult) = show(message, result, R.string.ok, null)

    fun confirm(message: String?, result: JsResult) = show(message, result, R.string.ok, R.string.cancel)

    fun leave(result: JsResult) =
        show(activity.getString(R.string.leave_page), result, R.string.leave, R.string.stay)

    fun prompt(message: String?, value: String?, result: JsPromptResult): Boolean {
        val field = EditText(activity).apply { setText(value) }
        return show(message, result, R.string.ok, R.string.cancel, field) { result.confirm(field.text.toString()) }
    }

    /** The screen ends. The page is destroyed with it, so nobody waits. */
    fun close() {
        open?.dismiss()
    }

    private fun show(
        message: String?,
        result: JsResult,
        yes: Int,
        no: Int?,
        field: EditText? = null,
        accept: () -> Unit = result::confirm,
    ): Boolean {
        if (activity.isFinishing || activity.isDestroyed) {
            result.cancel()
            return true
        }
        var answered = false
        open = AlertDialog.Builder(activity).apply {
            setTitle(activity.app.book.store.find(server)?.name)
            setMessage(message)
            setPositiveButton(yes) { _, _ ->
                answered = true
                accept()
            }
            if (no != null) setNegativeButton(no, null)
            if (field != null) {
                val side = (24 * activity.resources.displayMetrics.density).toInt()
                setView(FrameLayout(activity).apply { addView(field) }.apply { setPadding(side, 0, side, 0) })
            }
            setOnDismissListener {
                open = null
                if (!answered) result.cancel()
            }
        }.show()
        return true
    }
}
