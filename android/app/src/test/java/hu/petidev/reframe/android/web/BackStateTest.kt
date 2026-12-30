package hu.petidev.reframe.android.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BackStateTest {
    private val back = BackState()

    @Test
    fun withoutAnOverlayItGoesBackInThePageAndThenLeaves() {
        assertEquals(BackStep.HISTORY, back.press(history = true))
        assertEquals(BackStep.LEAVE, back.press(history = false))
    }

    @Test
    fun anOpenOverlayIsForThePageToClose() {
        back.overlay(true)
        assertEquals(BackStep.ASK_PAGE, back.press(history = true))
        back.overlay(false)
        assertNull(back.answered(handled = true, history = true))
        assertEquals(BackStep.LEAVE, back.press(history = false))
    }

    @Test
    fun whatThePageDoesNotHandleGoesOn() {
        back.overlay(true)
        back.press(history = true)
        assertEquals(BackStep.HISTORY, back.answered(handled = false, history = true))
        back.press(history = false)
        assertEquals(BackStep.LEAVE, back.answered(handled = false, history = false))
    }

    @Test
    fun twoQuickPressesAreTwoAnswers() {
        back.overlay(true)
        assertEquals(BackStep.ASK_PAGE, back.press(history = true))
        assertEquals(BackStep.ASK_PAGE, back.press(history = true))
        assertNull(back.answered(handled = true, history = true))
        assertEquals(BackStep.HISTORY, back.answered(handled = false, history = true))
        assertNull("no press is left", back.answered(handled = false, history = true))
    }

    @Test
    fun aSilentPageTrapsNobody() {
        back.overlay(true)
        back.press(history = true)
        assertEquals(BackStep.HISTORY, back.expired(history = true))
        // Its history can hang with it.
        assertEquals(BackStep.END, back.press(history = true))
        assertNull("too late", back.answered(handled = true, history = true))
        back.heard()
        assertEquals(BackStep.HISTORY, back.press(history = true))

        back.overlay(true)
        back.press(history = false)
        assertEquals("a page that hangs is not kept", BackStep.END, back.expired(history = false))
    }

    @Test
    fun anAnswerInTimeEndsTheWait() {
        back.overlay(true)
        back.press(history = true)
        back.answered(handled = true, history = true)
        assertNull(back.expired(history = true))
        assertEquals(BackStep.ASK_PAGE, back.press(history = true))
    }

    @Test
    fun anotherPageHasNothingOpen() {
        back.overlay(true)
        back.press(history = true)
        back.newPage()
        assertNull(back.answered(handled = false, history = true))
        assertEquals(BackStep.LEAVE, back.press(history = false))
    }
}
