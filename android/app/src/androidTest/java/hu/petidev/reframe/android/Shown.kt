package hu.petidev.reframe.android

import android.accessibilityservice.AccessibilityService
import android.graphics.Rect
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.platform.app.InstrumentationRegistry

/** What is on the screen, as a screen reader finds it, dialogs too. [id] such as `android:id/button1`. */
object Shown {
    const val YES = "android:id/button1"
    const val NO = "android:id/button2"

    private val automation get() = InstrumentationRegistry.getInstrumentation().uiAutomation

    fun app(id: String) = "hu.petidev.reframe.android:id/$id"

    fun find(id: String): AccessibilityNodeInfo? =
        automation.rootInActiveWindow?.findAccessibilityNodeInfosByViewId(id)?.firstOrNull { it.isVisibleToUser }

    fun focused(): AccessibilityNodeInfo? =
        automation.rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)

    fun await(id: String): AccessibilityNodeInfo = await("no $id on the screen") { find(id) }

    fun awaitGone(id: String) {
        await("$id is still on the screen") { if (find(id) == null) true else null }
    }

    fun click(id: String) = check(await(id).performAction(AccessibilityNodeInfo.ACTION_CLICK)) { "no click on $id" }

    fun back() = check(automation.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK))

    /** Taps the screen just above the dialog that has [id]. */
    fun tapOutside(id: String) {
        val window = Rect()
        await(id)
        automation.rootInActiveWindow.getBoundsInScreen(window)
        val now = SystemClock.uptimeMillis()
        for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
            val event = MotionEvent.obtain(now, now, action, window.exactCenterX(), window.top - 100f, 0)
            event.source = InputDevice.SOURCE_TOUCHSCREEN
            check(automation.injectInputEvent(event, true))
        }
    }

    fun <T : Any> await(what: String, find: () -> T?): T {
        val end = SystemClock.uptimeMillis() + 15_000
        while (true) {
            find()?.let { return it }
            check(SystemClock.uptimeMillis() < end) { what }
            Thread.sleep(50)
        }
    }
}
