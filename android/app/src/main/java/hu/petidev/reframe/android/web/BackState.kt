package hu.petidev.reframe.android.web

/** What one press of *Back* does. */
enum class BackStep { ASK_PAGE, HISTORY, LEAVE }

/**
 * The way of *Back* through a page: an open overlay, the page's history, out of the app. Only the
 * page can close an overlay, and it says whether it did.
 */
class BackState {
    private var overlay = false

    /** Presses that the page has not answered. */
    private var asked = 0
    private var silent = false

    /** Whether a press does something else than leave the app. */
    fun isWanted(history: Boolean): Boolean = overlay || asked > 0 || history

    fun press(history: Boolean): BackStep =
        when {
            // It did not answer the last press: its history can be stuck, too.
            silent -> BackStep.LEAVE
            overlay -> {
                asked++
                BackStep.ASK_PAGE
            }
            else -> next(history)
        }

    /** The page's answer to [BackStep.ASK_PAGE]. Null when nothing is left to do. */
    fun answered(handled: Boolean, history: Boolean): BackStep? {
        if (asked == 0) return null
        asked--
        return if (handled) null else next(history)
    }

    /** The page has had enough time to answer. */
    fun expired(history: Boolean): BackStep? {
        if (asked == 0) return null
        newPage()
        silent = true
        return next(history)
    }

    fun overlay(open: Boolean) {
        overlay = open
    }

    fun heard() {
        silent = false
    }

    fun newPage() {
        overlay = false
        asked = 0
        silent = false
    }

    private fun next(history: Boolean) = if (history) BackStep.HISTORY else BackStep.LEAVE
}
