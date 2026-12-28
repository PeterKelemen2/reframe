package hu.petidev.reframe.android

import hu.petidev.reframe.android.web.Profiles
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ProfilesTest {
    @Test
    fun aWebViewBelow119IsTooOld() {
        assertTrue(Profiles.isNewEnough("119.0.6045.66"))
        assertTrue(Profiles.isNewEnough("149.0.7827.5"))
        assertFalse(Profiles.isNewEnough("118.0.5993.80"))
        assertFalse(Profiles.isNewEnough("74.0.3729.185"))
        assertFalse(Profiles.isNewEnough(null))
        assertFalse(Profiles.isNewEnough("dev"))
    }
}
