package hu.petidev.reframe.android.push

import org.junit.Assert.assertEquals
import org.junit.Test

class NotificationsTest {
    private fun shown(count: Int) = (count downTo 1).map { "job $it" to it.toLong() }

    @Test
    fun theOldestMakeRoomForTheNewest() {
        assertEquals(emptyList<String>(), Notifications.surplus(emptyList(), "new"))
        assertEquals(emptyList<String>(), Notifications.surplus(shown(Notifications.MOST - 1), "new"))
        assertEquals(listOf("job 1"), Notifications.surplus(shown(Notifications.MOST), "new"))
        assertEquals(listOf("job 1", "job 2", "job 3"), Notifications.surplus(shown(Notifications.MOST + 2), "new"))
        // It takes its own place.
        assertEquals(emptyList<String>(), Notifications.surplus(shown(Notifications.MOST), "job 1"))
    }
}
