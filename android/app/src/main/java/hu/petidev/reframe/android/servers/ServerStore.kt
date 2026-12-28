package hu.petidev.reframe.android.servers

import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.UUID
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

data class Server(val id: String, val name: String, val origin: Origin)

/**
 * The saved servers, in one JSON file. Fields that this version does not know are written back
 * unchanged. A damaged file starts an empty list and is kept beside the new one. Changes throw
 * [IOException] and then leave the list as it was.
 */
class ServerStore(private val file: File) {
    private var root: JSONObject = load()

    @Synchronized
    fun servers(): List<Server> = entries(root).mapNotNull(::server).distinctBy { it.id }

    fun find(id: String?): Server? = servers().find { it.id == id }

    /** The server that was open last. */
    @Synchronized
    fun last(): Server? = find(root.optString("last"))

    /** Ids of removed servers whose data is still to be deleted. */
    @Synchronized
    fun vanished(): List<String> {
        val ids = root.optJSONArray("vanished") ?: return emptyList()
        return (0 until ids.length()).mapNotNull { ids.opt(it) as? String }
    }

    @Synchronized
    fun setLast(id: String) {
        if (root.opt("last") != id) change { it.put("last", id) }
    }

    @Synchronized
    fun add(name: String, origin: Origin): Server {
        val server = Server(UUID.randomUUID().toString(), name, origin)
        change { json ->
            json.getJSONArray("servers")
                .put(JSONObject().put("id", server.id).put("name", name).put("origin", origin.toString()))
        }
        return server
    }

    /** Another origin drops the certificate and the push entry: they belong to the old one. */
    @Synchronized
    fun update(id: String, name: String, origin: Origin) {
        change { json ->
            val entry = entries(json).find { it.opt("id") == id } ?: return@change
            if (server(entry)?.origin != origin) {
                entry.remove("certificate")
                entry.remove("push")
            }
            entry.put("name", name).put("origin", origin.toString())
        }
    }

    @Synchronized
    fun remove(id: String) {
        change { json ->
            val kept = JSONArray()
            val all = json.getJSONArray("servers")
            for (i in 0 until all.length()) {
                if (all.optJSONObject(i)?.opt("id") != id) kept.put(all.get(i))
            }
            json.put("servers", kept)
            if (json.opt("last") == id) json.remove("last")
            json.put("vanished", JSONArray(vanished() + id))
        }
    }

    @Synchronized
    fun forgetVanished(ids: Collection<String>) {
        if (ids.isNotEmpty()) change { it.put("vanished", JSONArray(vanished() - ids.toSet())) }
    }

    private fun entries(json: JSONObject): List<JSONObject> {
        val all = json.getJSONArray("servers")
        return (0 until all.length()).mapNotNull(all::optJSONObject)
    }

    private fun server(entry: JSONObject): Server? {
        val id = (entry.opt("id") as? String)?.takeIf { it.isNotEmpty() } ?: return null
        val origin = (entry.opt("origin") as? String)?.let(Origin::parse) ?: return null
        val name = (entry.opt("name") as? String)?.takeIf { it.isNotEmpty() } ?: origin.authority
        return Server(id, name, origin)
    }

    private fun load(): JSONObject {
        try {
            val json = JSONObject(file.readText())
            json.getJSONArray("servers")
            return json
        } catch (_: FileNotFoundException) {
            // The first start.
        } catch (_: JSONException) {
            keepAside()
        } catch (_: IOException) {
            keepAside()
        }
        return JSONObject().put("version", 1).put("servers", JSONArray())
    }

    private fun keepAside() {
        file.renameTo(File(file.path + ".damaged-" + System.currentTimeMillis()))
    }

    private fun change(edit: (JSONObject) -> Unit) {
        val next = JSONObject(root.toString())
        edit(next)
        val temporary = File(file.path + ".tmp")
        FileOutputStream(temporary).use { stream ->
            stream.write(next.toString().toByteArray())
            stream.fd.sync()
        }
        Files.move(temporary.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE)
        root = next
    }
}
