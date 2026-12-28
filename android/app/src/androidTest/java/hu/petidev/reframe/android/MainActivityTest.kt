package hu.petidev.reframe.android

import android.view.View
import android.widget.EditText
import android.widget.TextView
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MainActivityTest {
    // Not the launcher's intent: the runner starts the activity on top of its own, which
    // MainActivity takes for a second icon tap.
    private fun list() = MainActivity.listIntent(ApplicationProvider.getApplicationContext())

    @Test
    fun theFirstStartShowsTheForm() {
        ActivityScenario.launch<MainActivity>(list()).use { scenario ->
            assertEquals(Lifecycle.State.RESUMED, scenario.state)
            scenario.onActivity { activity ->
                val shown = activity.findViewById<TextView>(R.id.version)
                assertEquals("Version ${BuildConfig.VERSION_NAME}", shown.text.toString())
                assertEquals(View.VISIBLE, activity.findViewById<EditText>(R.id.address).visibility)
                // There is no list to go back to yet.
                assertEquals(View.GONE, activity.findViewById<View>(R.id.cancel).visibility)
            }
        }
    }

    @Test
    fun aTypedHttpAddressIsShownAsNotEncrypted() {
        ActivityScenario.launch<MainActivity>(list()).use { scenario ->
            scenario.onActivity { activity ->
                val address = activity.findViewById<EditText>(R.id.address)
                val warning = activity.findViewById<View>(R.id.unencrypted)
                address.setText("192.168.1.10")
                assertEquals(View.GONE, warning.visibility)
                address.setText("http://192.168.1.10")
                assertEquals(View.VISIBLE, warning.visibility)
            }
        }
    }
}
