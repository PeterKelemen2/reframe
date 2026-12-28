package hu.petidev.reframe.android.servers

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

    @Test
    fun whatIsSavedComesBackAtTheNextStart() {
        val store = ServerStore(file)
        assertEquals(emptyList<Server>(), store.servers())
        val first = store.add("NAS", origin("https://nas.example.home"))
        val second = store.add("PC", origin("http://10.0.0.2:8765"))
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
        store.update("one", "Renamed", origin("http://nas"))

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
            store.add("NAS", origin("http://nas"))
            val kept = folder.root.listFiles()!!.filter { it.name.startsWith("servers.json.damaged-") }
            assertEquals(damaged, listOf(damaged), kept.map { it.readText() })
            assertEquals(1, ServerStore(file).servers().size)
        }
    }

    @Test
    fun aFailedWriteLeavesTheListAsItWas() {
        val store = ServerStore(file)
        val server = store.add("NAS", origin("http://nas"))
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
        val first = store.add("A", origin("http://a"))
        val second = store.add("B", origin("http://b"))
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
        store.update("one", "NAS", origin("https://nas:8443"))
        val entry = saved().getJSONArray("servers").getJSONObject(0)
        assertEquals("https://nas:8443", entry.getString("origin"))
        assertFalse(entry.has("certificate"))
        assertFalse(entry.has("push"))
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

        book.edit(server.id, "Attic", origin("http://nas:8765"))
        assertEquals(listOf("Attic"), phone.listed)
        assertEquals(emptyList<Server>(), phone.forgotten)

        // Another port: the cookie would go to it, as cookies know no ports.
        book.edit(server.id, "Attic", origin("http://nas:9000"))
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
}
