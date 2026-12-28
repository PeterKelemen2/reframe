package hu.petidev.reframe.android.web

import hu.petidev.reframe.android.servers.Origin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LinksTest {
    private val server = Origin.parse("https://nas.example.home:8443")!!

    private fun way(url: String, tapped: Boolean = true, redirect: Boolean = false) =
        wayOf(url, server, tapped, redirect)

    @Test
    fun onlyTheServersOriginStaysInTheWindow() {
        for (url in listOf("https://nas.example.home:8443", "https://nas.example.home:8443/queue?a=b#c")) {
            assertEquals(url, Way.PAGE, way(url))
            assertEquals(url, Way.PAGE, way(url, tapped = false, redirect = true))
        }
        val others = listOf(
            "http://nas.example.home:8443/",
            "https://nas.example.home/",
            "https://nas.example.home:8444/",
            "https://nas.example.home.evil.example:8443/",
            "https://nas.example.home:8443@evil.example/",
            "https://evil.example/https://nas.example.home:8443/",
            "https://evil.example?https://nas.example.home:8443",
        )
        for (url in others) assertEquals(url, Way.OUTSIDE, way(url))
    }

    @Test
    fun anAddressOfAnotherKindOpensNothing() {
        val dangerous = listOf(
            "intent://scan/#Intent;scheme=zxing;end",
            "INTENT:#Intent;component=a/.B;end",
            "file:///data/data/hu.petidev.reframe.android/files",
            "content://com.android.contacts/contacts",
            "javascript:alert(1)",
            "data:text/html,x",
            "blob:https://nas.example.home:8443/1",
            "about:blank",
            "market://details?id=x",
            "wss://nas.example.home:8443/",
            "",
        )
        for (url in dangerous) {
            assertEquals(url, Way.NOWHERE, way(url))
            assertFalse(url, mayOpenOutside(url))
        }
    }

    @Test
    fun webAndMailAddressesOpenInAnotherApp() {
        for (url in listOf("https://a.example/", "HTTP://a.example/", "mailto:a@b.example", "tel:112")) {
            assertTrue(url, mayOpenOutside(url))
            assertEquals(url, Way.OUTSIDE, way(url))
        }
    }

    @Test
    fun withoutATapNothingOpensByItself() {
        assertEquals(Way.REDIRECTED, way("https://login.example/", tapped = false, redirect = true))
        assertEquals(Way.NOWHERE, way("https://ads.example/", tapped = false))
    }
}
