package hu.petidev.reframe.android

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Test
import org.w3c.dom.Element

/** Nothing of the app goes into a cloud backup or to a new phone. */
class BackupRulesTest {
    // Every domain that the rules know: https://developer.android.com/identity/data/autobackup
    private val domains = setOf(
        "root",
        "file",
        "database",
        "sharedpref",
        "external",
        "device_root",
        "device_file",
        "device_database",
        "device_sharedpref",
    )

    private fun parse(file: File): Element =
        DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(file).documentElement

    private fun Element.children(): List<Element> =
        (0 until childNodes.length).mapNotNull { childNodes.item(it) as? Element }

    private val application: Element by lazy {
        parse(File(System.getProperty("reframe.manifest")!!)).children().single { it.tagName == "application" }
    }

    private fun rules(attribute: String): Element {
        val value = application.getAttribute("android:$attribute")
        assertEquals("@xml/", value.take(5))
        return parse(File("src/main/res/xml/${value.drop(5)}.xml"))
    }

    private fun assertExcludesEverything(section: Element) {
        val rules = section.children()
        assertEquals(section.tagName, emptyList<String>(), rules.filter { it.tagName != "exclude" }.map { it.tagName })
        val whole = rules.filter { it.getAttribute("path") == "." }.map { it.getAttribute("domain") }
        assertEquals(section.tagName, domains, whole.toSet())
    }

    @Test
    fun backupIsOff() {
        assertEquals("false", application.getAttribute("android:allowBackup"))
    }

    @Test
    fun theRulesUpToAndroid11ExcludeEveryDomain() {
        assertExcludesEverything(rules("fullBackupContent"))
    }

    @Test
    fun theRulesFromAndroid12ExcludeEveryDomainFromBackupAndTransfer() {
        val sections = rules("dataExtractionRules").children()
        assertEquals(listOf("cloud-backup", "device-transfer"), sections.map { it.tagName })
        sections.forEach(::assertExcludesEverything)
    }
}
