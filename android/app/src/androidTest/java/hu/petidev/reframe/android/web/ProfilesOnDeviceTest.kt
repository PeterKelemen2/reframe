package hu.petidev.reframe.android.web

import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewFeature
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ProfilesOnDeviceTest {
    private fun <T> onMain(block: () -> T): T {
        var result: Result<T>? = null
        InstrumentationRegistry.getInstrumentation().runOnMainSync { result = runCatching(block) }
        return result!!.getOrThrow()
    }

    @Test
    fun aClearedProfileHasNoCookieAndTheOtherKeepsIts() {
        val supported = onMain { Profiles.supported(ApplicationProvider.getApplicationContext()) }
        assumeTrue("this WebView has no profiles", supported)
        val url = "http://nas.example.home:8765"
        val cookies = onMain {
            listOf("test-a", "test-b").map {
                ProfileStore.getInstance().getOrCreateProfile(Profiles.name(it)).cookieManager
            }
        }
        val set = CountDownLatch(2)
        onMain { cookies.forEach { it.setCookie(url, "session=x; Max-Age=60") { set.countDown() } } }
        assertTrue(set.await(10, TimeUnit.SECONDS))
        assertEquals("session=x", onMain { cookies[0].getCookie(url) })

        onMain { Profiles.clear("test-a") }
        val end = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
        while (onMain { cookies[0].getCookie(url) } != null && System.nanoTime() < end) Thread.sleep(50)
        assertNull(onMain { cookies[0].getCookie(url) })
        assertEquals("session=x", onMain { cookies[1].getCookie(url) })
        assertTrue(onMain { WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) })
    }
}
