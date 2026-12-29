package hu.petidev.reframe.android

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Opens the list of servers for the shortcut on the icon. Android clears the task that a manifest
 * shortcut starts, so this has one of its own: the page in the app's task keeps its edits.
 */
class ManageActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        startActivity(
            MainActivity.listIntent(this).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        )
        finish()
    }
}
