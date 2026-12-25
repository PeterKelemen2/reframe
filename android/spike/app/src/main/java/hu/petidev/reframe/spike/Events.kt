package hu.petidev.reframe.spike

import android.content.Context
import android.util.Log
import java.io.File
import java.time.Instant

/** What the spike saw, in a file that adb can read from a release build too. */
object Events {
    fun file(context: Context, name: String) = File(context.getExternalFilesDir(null), name)

    @Synchronized
    fun add(context: Context, what: String) {
        file(context, "events.log").appendText("${Instant.now()} $what\n")
        Log.i("Spike", what)
    }
}
