package hu.petidev.reframe.android

import android.accessibilityservice.AccessibilityService
import android.graphics.Rect
import android.os.ParcelFileDescriptor.AutoCloseInputStream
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

    /** The window in front. The first question can come before Android has told of any: then nothing would be "not there". */
    private fun window(): AccessibilityNodeInfo = await("no window in front") { automation.rootInActiveWindow }

    fun find(id: String): AccessibilityNodeInfo? =
        window().findAccessibilityNodeInfosByViewId(id).firstOrNull { it.isVisibleToUser }

    fun count(id: String): Int = window().findAccessibilityNodeInfosByViewId(id).count { it.isVisibleToUser }

    fun withText(text: String): AccessibilityNodeInfo? =
        window().findAccessibilityNodeInfosByText(text)
            .firstOrNull { it.isVisibleToUser && it.text?.toString() == text }

    /** The field of another app's screen that a text goes into. */
    fun editable(): AccessibilityNodeInfo? {
        fun inside(node: AccessibilityNodeInfo): AccessibilityNodeInfo? =
            if (node.isEditable) node else (0 until node.childCount).firstNotNullOfOrNull { node.getChild(it)?.let(::inside) }
        return automation.rootInActiveWindow?.takeIf { it.packageName != "hu.petidev.reframe.android" }?.let(::inside)
    }

    fun packageOnTop(): String? = automation.rootInActiveWindow?.packageName?.toString()

    fun focused(): AccessibilityNodeInfo? =
        automation.rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)

    fun await(id: String): AccessibilityNodeInfo = await("no $id on the screen") { find(id) }

    fun awaitGone(id: String) {
        await("$id is still on the screen") { if (find(id) == null) true else null }
    }

    /** Waits for a button that is not enabled yet. */
    fun click(id: String) {
        val button = await("no $id to click") { find(id)?.takeIf { it.isEnabled } }
        check(button.performAction(AccessibilityNodeInfo.ACTION_CLICK)) { "no click on $id" }
    }

    fun back() = check(automation.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK))

    /** Taps the screen just above the dialog that has [id]. */
    fun tapOutside(id: String) {
        val window = Rect()
        await(id)
        automation.rootInActiveWindow.getBoundsInScreen(window)
        tap(window.exactCenterX(), window.top - 100f)
    }

    /** A finger on what has [id], also when it is not enabled. */
    fun tap(id: String) = tap(await(id))

    fun tap(node: AccessibilityNodeInfo) {
        val place = Rect().also(node::getBoundsInScreen)
        tap(place.exactCenterX(), place.exactCenterY())
    }

    fun tap(x: Float, y: Float) {
        val down = SystemClock.uptimeMillis()
        for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
            // Android's file picker takes only what says that it is a finger.
            val finger = MotionEvent.PointerProperties().apply {
                id = 0
                toolType = MotionEvent.TOOL_TYPE_FINGER
            }
            val place = MotionEvent.PointerCoords().apply {
                this.x = x
                this.y = y
                pressure = 1f
                size = 1f
            }
            val event = MotionEvent.obtain(
                down, SystemClock.uptimeMillis(), action, 1, arrayOf(finger), arrayOf(place), 0, 0, 1f, 1f, 0, 0,
                InputDevice.SOURCE_TOUCHSCREEN, 0,
            )
            check(automation.injectInputEvent(event, true))
            // As long as a finger stays: a page can miss a shorter one.
            Thread.sleep(50)
        }
    }

    /** What a shell command prints: it may change the settings of the phone. */
    fun shell(command: String): String =
        AutoCloseInputStream(automation.executeShellCommand(command)).use { it.readBytes().toString(Charsets.UTF_8) }

    fun <T : Any> await(what: String, find: () -> T?): T = await({ what }, find)

    fun <T : Any> await(what: () -> String, find: () -> T?): T {
        val end = SystemClock.uptimeMillis() + 30_000
        while (true) {
            find()?.let { return it }
            check(SystemClock.uptimeMillis() < end, what)
            Thread.sleep(50)
        }
    }
}
