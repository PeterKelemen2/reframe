package hu.petidev.reframe.android.push

import android.app.Activity
import android.app.AlertDialog
import hu.petidev.reframe.android.R
import hu.petidev.reframe.android.holdYes

/**
 * Asks whether the notifications of every server may come through [way]. [answer] comes once, no from
 * everything but the button that says yes, and not at all after [close]. Main thread.
 */
class WayDialog(activity: Activity, way: Way, yesAfterMillis: Long = 1_000, private val answer: (Boolean) -> Unit) {
    private var answered = false
    private val dialog: AlertDialog = AlertDialog.Builder(activity)
        .setTitle(activity.getString(R.string.way_title, way.name ?: activity.getString(R.string.way_google)))
        .setMessage(R.string.way_message)
        .setPositiveButton(R.string.way_change) { _, _ -> finish(true) }
        .setNegativeButton(R.string.cancel, null)
        .setOnDismissListener { finish(false) }
        .create()

    init {
        // A tap that was meant for the page is no answer.
        dialog.setCanceledOnTouchOutside(false)
        dialog.show()
        dialog.holdYes(yesAfterMillis)
    }

    fun close() {
        answered = true
        dialog.dismiss()
    }

    private fun finish(yes: Boolean) {
        if (answered) return
        answered = true
        answer(yes)
    }
}
