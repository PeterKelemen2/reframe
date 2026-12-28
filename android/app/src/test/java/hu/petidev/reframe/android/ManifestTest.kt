package hu.petidev.reframe.android

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Test
import org.w3c.dom.Element

class ManifestTest {
    private val manifest: Element =
        DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File(System.getProperty("reframe.manifest")!!))
            .documentElement

    private fun all(tag: String): List<Element> {
        val nodes = manifest.getElementsByTagName(tag)
        return (0 until nodes.length).map { nodes.item(it) as Element }
    }

    private fun Element.android(name: String) = getAttribute("android:$name")

    @Test
    fun webViewSendsNothingToGoogle() {
        val values = all("meta-data").associate { it.android("name") to it.android("value") }
        assertEquals("false", values["android.webkit.WebView.EnableSafeBrowsing"])
        assertEquals("true", values["android.webkit.WebView.MetricsOptOut"])
    }

    @Test
    fun noPermissionIsUnknown() {
        val permissions = setOf(
            "android.permission.INTERNET",
            "android.permission.POST_NOTIFICATIONS",
            // The library keeps the phone awake while it decrypts a message, and fails without it.
            "android.permission.WAKE_LOCK",
        )
        assertEquals(permissions, all("uses-permission").map { it.android("name") }.toSet())
        assertEquals(emptyList<Element>(), all("permission") + all("uses-permission-sdk-23"))
    }

    /** What other apps can reach, with the permission that they need for it. */
    @Test
    fun onlyTheFirstScreenAndTheWaysOfUnifiedPushAreOpen() {
        val parts = listOf("activity", "activity-alias", "service", "receiver", "provider").flatMap(::all)
        val open = parts.filter { it.android("exported") != "false" }
        val library = "org.unifiedpush.android"
        assertEquals(
            mapOf(
                "hu.petidev.reframe.android.MainActivity" to "",
                "$library.connector.internal.MessagingReceiverImpl" to "",
                "$library.connector.internal.RaiseToForegroundService" to "",
                "$library.embedded_fcm_distributor.impl.FirebaseReceiver" to "com.google.android.c2dm.permission.SEND",
            ),
            open.associate { it.android("name") to it.android("permission") },
        )
        assertEquals("false", parts.single { it.android("name").endsWith(".PushEvents") }.android("exported"))
    }
}
