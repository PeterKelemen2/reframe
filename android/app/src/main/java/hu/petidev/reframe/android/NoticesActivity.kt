package hu.petidev.reframe.android

import android.app.Activity
import android.os.Bundle
import android.view.View
import android.widget.TextView

/** The licences of the libraries in the app. */
class NoticesActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.screen_notices)
        findViewById<View>(R.id.screen).keepClearOfBars()
        findViewById<TextView>(R.id.notices).text =
            assets.open("THIRD_PARTY_NOTICES").use { it.readBytes().toString(Charsets.UTF_8) }
    }
}
