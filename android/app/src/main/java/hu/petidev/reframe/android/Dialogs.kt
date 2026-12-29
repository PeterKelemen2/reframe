package hu.petidev.reframe.android

import android.app.AlertDialog

/** The dialog can come up over a page, under a finger that is about to tap there. Call it after `show`. */
fun AlertDialog.holdYes(millis: Long) {
    val yes = getButton(AlertDialog.BUTTON_POSITIVE)
    yes.isEnabled = false
    yes.postDelayed({ yes.isEnabled = true }, millis)
}
