package hu.petidev.reframe.android.servers

import hu.petidev.reframe.android.certs.Acceptance
import java.io.File
import java.io.IOException
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ServerStoreTest {
    @get:Rule
    val folder = TemporaryFolder()

    private lateinit var file: File

    @Before
    fun setFile() {
        file = File(folder.root, "servers.json")
    }

    private fun origin(text: String) = Origin.parse(text)!!

    private fun saved() = JSONObject(file.readText())

    private val one = "1".repeat(64)
    private val two = "2".repeat(64)

    @Test
    fun whatIsSavedComesBackAtTheNextStart() {
        val store = ServerStore(file)
        assertEquals(emptyList<Server>(), store.servers())
        val first = store.add("NAS", origin("https://nas.example.home"), one)
        val second = store.add("PC", origin("http://10.0.0.2:8765"), null)
        store.setLast(second.id)

        val next = ServerStore(file)
        assertEquals(listOf(first, second), next.servers())
        assertEquals(second, next.last())
        assertFalse(File(file.path + ".tmp").exists())
    }

    @Test
    fun unknownFieldsAreWrittenBack() {
        file.writeText(
            """{"version": 1, "way": "google", "later": {"a": 1}, "last": "one", "servers": [
                {"id": "one", "name": "NAS", "origin": "http://nas", "certificate": "ab", "extra": [2]},
                {"id": "two", "origin": "gopher://nas"}, 7]}""",
        )
        val store = ServerStore(file)
        assertEquals(listOf("one"), store.servers().map { it.id })
        store.rename("one", "Renamed")

        val json = saved()
        assertEquals("google", json.getString("way"))
        assertEquals(1, json.getJSONObject("later").getInt("a"))
        val entry = json.getJSONArray("servers").getJSONObject(0)
        assertEquals("Renamed", entry.getString("name"))
        assertEquals("ab", entry.getString("certificate"))
        assertEquals(2, entry.getJSONArray("extra").getInt(0))
        // An entry this version cannot read stays.
        assertEquals("gopher://nas", json.getJSONArray("servers").getJSONObject(1).getString("origin"))
        assertEquals(7, json.getJSONArray("servers").getInt(2))
    }

    @Test
    fun aDamagedFileIsKeptBesideAnEmptyList() {
        for (damaged in listOf("{\"servers\": [", "[1]", "{}", "")) {
            folder.root.listFiles()!!.forEach { it.delete() }
            file.writeText(damaged)
            val store = ServerStore(file)
            assertEquals(damaged, emptyList<Server>(), store.servers())
            store.add("NAS", origin("http://nas"), null)
            val kept = folder.root.listFiles()!!.filter { it.name.startsWith("servers.json.damaged-") }
            assertEquals(damaged, listOf(damaged), kept.map { it.readText() })
            assertEquals(1, ServerStore(file).servers().size)
        }
    }

    @Test
    fun aFailedWriteLeavesTheListAsItWas() {
        val store = ServerStore(file)
        val server = store.add("NAS", origin("http://nas"), null)
        val before = file.readText()
        // A folder in the place of the temporary file: the write cannot open it.
        assertTrue(File(file.path + ".tmp").mkdir())
        assertThrows(IOException::class.java) { store.remove(server.id) }
        assertEquals(listOf(server), store.servers())
        assertEquals(before, file.readText())
    }

    @Test
    fun aRemovedServerWaitsForTheNextStartToLoseItsData() {
        val store = ServerStore(file)
        val first = store.add("A", origin("http://a"), null)
        val second = store.add("B", origin("http://b"), null)
        store.setLast(first.id)
        store.remove(first.id)

        val next = ServerStore(file)
        assertEquals(listOf(second), next.servers())
        assertNull(next.last())
        assertEquals(listOf(first.id), next.vanished())
        next.forgetVanished(listOf(first.id))
        assertEquals(emptyList<String>(), ServerStore(file).vanished())
    }

    @Test
    fun anotherOriginDropsTheCertificateAndThePushEntry() {
        file.writeText(
            """{"version": 1, "servers": [{"id": "one", "name": "NAS", "origin": "https://nas",
                "certificate": "ab", "push": {"device": "x"}}]}""",
        )
        val store = ServerStore(file)
        store.update("one", "NAS", origin("https://nas"), null)
        assertTrue(saved().getJSONArray("servers").getJSONObject(0).has("push"))
        store.update("one", "NAS", origin("https://nas:8443"), null)
        val entry = saved().getJSONArray("servers").getJSONObject(0)
        assertEquals("https://nas:8443", entry.getString("origin"))
        assertFalse(entry.has("certificate"))
        assertFalse(entry.has("push"))
    }

    @Test
    fun aCertificateIsReplacedOnlyWhereItWasSeen() {
        val store = ServerStore(file)
        val nas = store.add("NAS", origin("https://nas"), one)
        val pc = store.add("PC", origin("https://pc"), one)
        assertEquals(Acceptance(nas.origin, one), store.find(nas.id)!!.acceptance)

        // The server moved, its certificate changed meanwhile, or it was removed.
        assertFalse(store.replaceCertificate(nas.id, origin("https://nas:8443"), one, two))
        assertFalse(store.replaceCertificate(nas.id, nas.origin, two, two))
        assertFalse(store.replaceCertificate(nas.id, nas.origin, null, two))
        assertFalse(store.replaceCertificate("gone", nas.origin, one, two))
        assertEquals(listOf(one, one), ServerStore(file).servers().map { it.certificate })

        assertTrue(store.replaceCertificate(nas.id, nas.origin, one, two))
        assertEquals(listOf(two, one), ServerStore(file).servers().map { it.certificate })
        assertTrue(store.replaceCertificate(pc.id, pc.origin, one, null))
        assertEquals(listOf(two, null), ServerStore(file).servers().map { it.certificate })
    }

    @Test
    fun whatIsNoFingerprintIsNoAcceptedCertificate() {
        for (value in listOf("\"ab\"", "\"${"A".repeat(64)}\"", "7", "null")) {
            file.writeText(
                """{"servers": [{"id": "one", "origin": "https://nas", "certificate": $value}]}""",
            )
            assertNull(value, ServerStore(file).find("one")!!.certificate)
        }
    }

    private class FakePhone : Phone {
        val forgotten = mutableListOf<Server>()
        var listed = emptyList<String>()

        override fun forget(server: Server) {
            forgotten.add(server)
        }

        override fun listChanged(servers: List<Server>) {
            listed = servers.map { it.name }
        }
    }

    @Test
    fun aNewNameForgetsNothingAndAnotherAddressDoes() {
        val phone = FakePhone()
        val book = ServerBook(ServerStore(file), phone)
        val server = book.add("NAS", origin("http://nas:8765"))
        assertEquals(listOf("NAS"), phone.listed)

        book.rename(server.id, "Attic")
        assertEquals(listOf("Attic"), phone.listed)
        assertEquals(emptyList<Server>(), phone.forgotten)

        // Another port: the cookie would go to it, as cookies know no ports.
        book.edit(server.id, "Attic", origin("http://nas:9000"), null)
        assertEquals(listOf("http://nas:8765"), phone.forgotten.map { it.origin.toString() })
    }

    @Test
    fun aRemovedServerIsForgottenAndLeavesTheList() {
        val phone = FakePhone()
        val book = ServerBook(ServerStore(file), phone)
        val server = book.add("NAS", origin("http://nas"))
        book.remove(server.id)
        assertEquals(listOf(server), phone.forgotten)
        assertEquals(emptyList<String>(), phone.listed)
        assertEquals(emptyList<Server>(), book.store.servers())
    }

    private val address = PushAddress("https://push/one", "point", "secret")
    private val push = PushEntry("d1", "key", true, address)

    @Test
    fun theNotificationsOfAServerComeBackAtTheNextStart() {
        val store = ServerStore(file)
        val first = store.add("NAS", origin("https://nas"), null)
        val second = store.add("PC", origin("https://pc"), null)
        assertNull(store.push(first.id))
        assertNull(store.way())
        store.changeWay("google")
        store.setPush(first.id, push)
        store.setPush(second.id, push.copy(device = null, sent = false))
        store.setPush("gone", push)

        val next = ServerStore(file)
        assertEquals("google", next.way())
        assertEquals(push, next.push(first.id))
        assertEquals(push.copy(device = null, sent = false), next.push(second.id))

        // Another way: no address counts any more, and each server still knows the phone.
        next.changeWay("ntfy")
        assertEquals(PushEntry("d1", "key", false, null), next.push(first.id))
        assertEquals(PushEntry(null, "key", false, null), next.push(second.id))
        next.setWay("sunup")
        next.setPush(first.id, null)
        next.changeWay(null)
        val last = ServerStore(file)
        assertNull(last.way())
        assertNull(last.push(first.id))
        assertFalse("secret" in file.readText())
    }

    @Test
    fun aDamagedEntryIsOffAndUnknownFieldsStay() {
        file.writeText(
            """{"version": 1, "way": 7, "servers": [
                {"id": "a", "origin": "http://a", "push": {"device": "d", "sent": true}},
                {"id": "b", "origin": "http://b", "push": {"publicKey": "k", "endpoint": "e", "auth": "x", "sent": true}},
                {"id": "c", "origin": "http://c", "push": {"publicKey": "k", "later": 1}},
                {"id": "d", "origin": "http://d", "push": "yes"}]}""",
        )
        val store = ServerStore(file)
        assertNull(store.way())
        assertNull(store.push("a"))
        assertEquals(PushEntry(null, "k", false, null), store.push("b"))
        assertNull(store.push("d"))
        store.setPush("c", push)
        assertEquals(1, saved().getJSONArray("servers").getJSONObject(2).getJSONObject("push").get("later"))
        assertEquals(push, store.push("c"))
    }

    @Test
    fun anAddressIsInNoText() {
        assertFalse(Regex("secret|push/one|point").containsMatchIn("$address $push"))
    }
}
