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
    fun theOnlyPermissionIsTheNetworkAndTheOnlyOpenScreenTheFirst() {
        assertEquals(listOf("android.permission.INTERNET"), all("uses-permission").map { it.android("name") })
        val open = all("activity").filter { it.android("exported") == "true" }.map { it.android("name") }
        assertEquals(listOf("hu.petidev.reframe.android.MainActivity"), open)
    }
}
