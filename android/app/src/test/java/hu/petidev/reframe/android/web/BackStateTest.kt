package hu.petidev.reframe.android.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BackStateTest {
    private val back = BackState()

    @Test
    fun withoutAnOverlayItGoesBackInThePageAndThenLeaves() {
        assertTrue(back.isWanted(history = true))
        assertEquals(BackStep.HISTORY, back.press(history = true))
        // Android's own animation needs the app to take no part.
        assertFalse(back.isWanted(history = false))
        assertEquals(BackStep.LEAVE, back.press(history = false))
    }

    @Test
    fun anOpenOverlayIsForThePageToClose() {
        back.overlay(true)
        assertTrue(back.isWanted(history = false))
        assertEquals(BackStep.ASK_PAGE, back.press(history = true))
        back.overlay(false)
        assertTrue("an answer is still to come", back.isWanted(history = false))
        assertNull(back.answered(handled = true, history = true))
        assertFalse(back.isWanted(history = false))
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
        assertEquals(BackStep.LEAVE, back.press(history = true))
        assertNull("too late", back.answered(handled = true, history = true))
        back.heard()
        assertEquals(BackStep.HISTORY, back.press(history = true))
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
        assertFalse(back.isWanted(history = false))
        assertNull(back.answered(handled = false, history = true))
        assertEquals(BackStep.LEAVE, back.press(history = false))
    }
}
