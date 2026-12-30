package hu.petidev.reframe.android

import android.os.Build
import android.view.View
import android.view.WindowInsets

/** Keeps a screen clear of the system bars, the cutout and the keyboard. */
fun View.keepClearOfBars() {
    setOnApplyWindowInsetsListener { view, insets ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val space = insets.getInsets(
                WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime(),
            )
            view.setPadding(space.left, space.top, space.right, space.bottom)
            WindowInsets.CONSUMED
        } else {
            @Suppress("DEPRECATION")
            view.setPadding(
                insets.systemWindowInsetLeft,
                insets.systemWindowInsetTop,
                insets.systemWindowInsetRight,
                insets.systemWindowInsetBottom,
            )
            @Suppress("DEPRECATION")
            insets.consumeSystemWindowInsets()
        }
    }
}
