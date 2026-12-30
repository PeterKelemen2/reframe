package hu.petidev.reframe.android.web

import android.graphics.Insets
import android.os.Build
import android.view.View
import android.view.WindowInsets

/** The sides that this view keeps free itself, so that the page in it need not know of them. */
private fun roomFor(insets: WindowInsets, pageKnowsAll: Boolean): Insets {
    val cutout = insets.displayCutout?.let {
        Insets.of(it.safeInsetLeft, it.safeInsetTop, it.safeInsetRight, it.safeInsetBottom)
    } ?: Insets.NONE
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val keyboard = insets.getInsets(WindowInsets.Type.ime())
        if (pageKnowsAll) return Insets.of(0, 0, 0, keyboard.bottom)
        return Insets.max(Insets.max(insets.getInsets(WindowInsets.Type.systemBars()), cutout), keyboard)
    }
    // With the keyboard in it. A page hears only of the top here, also from a new WebView.
    @Suppress("DEPRECATION")
    val all = Insets.max(insets.systemWindowInsets, cutout)
    return if (pageKnowsAll) Insets.of(all.left, 0, all.right, all.bottom) else all
}

/**
 * Lets a page draw behind the bars and gives it the safe areas, or keeps the sides free that WebView
 * does not tell the page of. The keyboard makes the page smaller. [pageKnowsAll]: whether WebView
 * gives a page every safe area.
 */
fun View.makeRoomForPage(pageKnowsAll: Boolean) {
    setOnApplyWindowInsetsListener { view, insets ->
        val room = roomFor(insets, pageKnowsAll)
        view.setPadding(room.left, room.top, room.right, room.bottom)
        // Of the bars and the cutout, only what the padding does not cover is left for the page.
        insets.inset(room.left, room.top, room.right, room.bottom)
    }
}
