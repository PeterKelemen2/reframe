package hu.petidev.reframe.android.certs

import hu.petidev.reframe.android.servers.Origin
import hu.petidev.reframe.android.servers.Phone
import hu.petidev.reframe.android.servers.Server
import hu.petidev.reframe.android.servers.ServerBook
import hu.petidev.reframe.android.servers.ServerStore
import java.io.File
import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class PageTrustTest {
    @get:Rule
    val folder = TemporaryFolder()

    private lateinit var file: File
    private lateinit var book: ServerBook
    private lateinit var nas: Server
    private lateinit var pc: Server

    // New ones for each test: what one test has seen counts for the whole process.
    private val first = TestCertificate().leaf
    private val second = TestCertificate().leaf
    private val asked = mutableListOf<Question>()

    @Before
    fun prepare() {
        file = File(folder.root, "servers.json")
        book = ServerBook(ServerStore(file), object : Phone {
            override fun forget(server: Server) = Unit

            override fun listChanged(servers: List<Server>) = Unit
        })
        nas = book.add("NAS", Origin.parse("https://nas:8443")!!)
        pc = book.add("PC", Origin.parse("https://nas:9000")!!)
    }

    private fun trust(server: Server) = PageTrust(book, server) { asked.add(it) }

    private fun stored(server: Server) = book.store.find(server.id)?.certificate

    @Test
    fun aCertificateIsRefusedUntilTheUserAcceptsItAndThenNeedsNoQuestion() {
        val trust = trust(nas)
        assertFalse(trust.allows("https://nas:8443/", first))
        assertEquals(listOf(first), asked.map { it.leaf })
        assertNull(asked[0].old)
        assertNull(stored(nas))

        assertTrue(trust.answer(true))
        assertEquals(first.sha256(), stored(nas))
        assertTrue(trust.allows("https://nas:8443/queue?a=b|c", first))
        assertTrue(trust.allows("wss://nas:8443/api/events", first))
        assertTrue(trust(nas).allows("https://nas:8443/", first))
        assertEquals(1, asked.size)
    }

    @Test
    fun anotherCertificateWarnsWithBothAndIsRefusedUntilThen() {
        val trust = trust(nas)
        trust.allows("https://nas:8443/", first)
        trust.answer(true)
        asked.clear()

        assertFalse(trust.allows("wss://nas:8443/api/events", second))
        assertEquals(first.sha256(), asked.single().old)
        assertEquals(second.sha256(), asked.single().sha256)
        assertFalse(trust.answer(false))
        assertEquals(first.sha256(), stored(nas))
        // The page that is still open tries again and again.
        assertFalse(trust.allows("wss://nas:8443/api/events", second))
        assertEquals(1, asked.size)
        assertTrue(trust.allows("wss://nas:8443/api/events", first))

        trust.forgetRefusals()
        assertFalse(trust.allows("https://nas:8443/", second))
        assertTrue(trust.answer(true))
        assertEquals(second.sha256(), stored(nas))
        assertFalse(trust.allows("https://nas:8443/", first))
    }

    @Test
    fun noOtherOriginGetsAnythingNotEvenAQuestion() {
        val trust = trust(nas)
        trust.allows("https://nas:8443/", first)
        trust.answer(true)
        asked.clear()
        val others = listOf(
            "https://nas/i.png", "https://nas:9000/i.png", "wss://nas:9000/live", "https://pc:8443/", "http://nas:8443/",
            "https://nas:8443@pc/", "https://nas:8443.pc/", "https://user@nas:8443/", "ftp://nas:8443/", "nas:8443", "",
        )
        for (url in others) {
            assertFalse(url, trust.allows(url, first))
            assertFalse(url, trust.allows(url, second))
        }
        assertFalse(trust.allows("https://nas:8443/", null))
        assertEquals(emptyList<Question>(), asked)
    }

    @Test
    fun aCertificateAcceptedForOneServerIsAskedAboutAtAnother() {
        val trust = trust(nas)
        trust.allows("https://nas:8443/", first)
        trust.answer(true)
        assertFalse(trust(pc).allows("https://nas:9000/", first))
        assertNull(asked.last().old)
        assertEquals(pc.origin, asked.last().origin)
        assertNull(stored(pc))
    }

    @Test
    fun oneQuestionAtATimeAndALateYesAcceptsNothing() {
        val trust = trust(nas)
        assertFalse(trust.allows("https://nas:8443/", first))
        assertFalse(trust.allows("https://nas:8443/i.png", first))
        assertFalse(trust.allows("https://nas:8443/", second))
        assertEquals(listOf(first), asked.map { it.leaf })

        // The question was about the first one, and the server shows the second one.
        assertTrue(trust.answer(true))
        assertNull(stored(nas))
        assertFalse(trust.allows("https://nas:8443/", second))
        assertEquals(listOf(first, second), asked.map { it.leaf })
    }

    @Test
    fun aYesAfterTheServerWasChangedOrRemovedAcceptsNothing() {
        val third = TestCertificate().sha256
        val changes = listOf(
            { book.edit(nas.id, "NAS", Origin.parse("https://nas:8444")!!, null) } to null,
            { book.edit(nas.id, "NAS", nas.origin, third) } to third,
            { book.remove(nas.id) } to null,
        )
        for ((change, left) in changes) {
            val trust = trust(nas)
            trust.allows("https://nas:8443/", first)
            change()
            trust.answer(true)
            assertEquals(left, stored(nas))
            asked.clear()
            assertFalse(trust.allows("https://nas:8443/", first))
            // The screen of an address that is no longer saved asks nothing either.
            val saved = book.store.find(nas.id)?.origin == nas.origin
            assertEquals(if (saved) listOf(third) else emptyList(), asked.map { it.old })
            // Back to the start for the next one.
            if (book.store.find(nas.id) != null) book.edit(nas.id, "NAS", nas.origin, null)
        }
    }

    @Test
    fun aScreenThatIsGoneAcceptsAndAsksNothing() {
        val trust = trust(nas)
        trust.allows("https://nas:8443/", first)
        trust.close()
        assertFalse(trust.answer(true))
        assertNull(stored(nas))
        assertFalse(trust.allows("https://nas:8443/", second))
        assertEquals(1, asked.size)
    }

    @Test
    fun aYesThatCannotBeSavedAcceptsNothing() {
        val trust = trust(nas)
        trust.allows("https://nas:8443/", first)
        assertTrue(File(file.path + ".tmp").mkdir())
        assertThrows(IOException::class.java) { trust.answer(true) }
        assertFalse(trust.allows("https://nas:8443/", first))
    }

    @Test
    fun aServerWhoseCertificateIsTrustedAgainLosesTheAcceptedOne() {
        val trust = trust(nas)
        trust.allows("https://nas:8443/", first)
        trust.answer(true)

        // The accepted one, a refused one, and a page of another server.
        trust.shown("https://nas:8443/", first)
        trust.allows("https://nas:8443/", second)
        trust.shown("https://nas:8443/", second)
        val fromCa = TestCertificate().leaf
        trust.shown("https://nas:9000/", fromCa)
        trust.shown("https://nas:8443/", null)
        assertEquals(first.sha256(), stored(nas))

        trust.shown("https://nas:8443/", fromCa)
        assertNull(stored(nas))
        asked.clear()
        assertFalse(trust(nas).allows("https://nas:8443/", second))
        assertNull(asked.single().old)
    }

    @Test
    fun theOriginOfAUrlIsReadAsWebViewSpellsIt() {
        assertEquals(nas.origin, originOf("wss://nas:8443/live"))
        assertEquals(Origin.parse("https://nas"), originOf("https://nas?q=https://pc/"))
        assertEquals(Origin.parse("https://nas"), originOf("wss://nas#a"))
        assertEquals(Origin.parse("https://[fd00::2]:8443"), originOf("https://[fd00::2]:8443/a"))
        assertNull(originOf("data:text/html,a://nas"))
    }
}
