package hu.petidev.reframe.android

import android.widget.TextView
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MainActivityTest {
    @Test
    fun theFirstScreenShowsTheVersion() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            assertEquals(Lifecycle.State.RESUMED, scenario.state)
            scenario.onActivity { activity ->
                val shown = activity.findViewById<TextView>(R.id.version)
                assertEquals("Version ${BuildConfig.VERSION_NAME}", shown.text.toString())
            }
        }
    }
}
