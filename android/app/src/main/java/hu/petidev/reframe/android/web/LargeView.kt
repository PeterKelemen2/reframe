package hu.petidev.reframe.android.web

import android.app.Activity
import android.content.pm.ActivityInfo
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.WebChromeClient

/** The page's full screen: over everything in [frame], without the bars, and on its side. */
class LargeView(private val activity: Activity, private val frame: ViewGroup) {
    private var view: View? = null
    private var left: WebChromeClient.CustomViewCallback? = null
    val isOpen: Boolean get() = view != null

    fun enter(view: View, left: WebChromeClient.CustomViewCallback) {
        remove()
        this.view = view
        this.left = left
        frame.addView(view, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        showBars(false)
        // A page in a WebView cannot turn the screen. Also when the user has locked the rotation.
        activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    }

    /** Ends the full screen from the app's side: the page hears of it. */
    fun leave() {
        val callback = left
        remove()
        callback?.onCustomViewHidden()
    }

    /** The page has ended it. */
    fun remove() {
        frame.removeView(view ?: return)
        view = null
        left = null
        activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        showBars(true)
    }

    private fun showBars(shown: Boolean) {
        val window = activity.window
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val controller = window.insetsController ?: return
            controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            val bars = WindowInsets.Type.systemBars()
            if (shown) controller.show(bars) else controller.hide(bars)
        } else {
            @Suppress("DEPRECATION")
            window.decorView.apply {
                systemUiVisibility = if (shown) systemUiVisibility and HIDDEN.inv() else systemUiVisibility or HIDDEN
            }
        }
    }

    private companion object {
        @Suppress("DEPRECATION")
        const val HIDDEN = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
    }
}
