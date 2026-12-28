package hu.petidev.reframe.android.servers

import hu.petidev.reframe.android.certs.Acceptance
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

private val SHA256 = Regex("[0-9a-f]{64}")

/** [certificate]: the SHA-256 of the certificate that the user accepted for [origin]. */
data class Server(val id: String, val name: String, val origin: Origin, val certificate: String? = null) {
    val acceptance: Acceptance? get() = certificate?.let { Acceptance(origin, it) }
}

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
    fun add(name: String, origin: Origin, certificate: String?): Server {
        val server = Server(UUID.randomUUID().toString(), name, origin, certificate)
        change { json ->
            val entry = JSONObject().put("id", server.id).put("name", name).put("origin", origin.toString())
            entry.setCertificate(certificate)
            json.getJSONArray("servers").put(entry)
        }
        return server
    }

    @Synchronized
    fun rename(id: String, name: String) {
        change { json -> entry(json, id)?.put("name", name) }
    }

    /** Another origin drops the push entry: it belongs to the old one. */
    @Synchronized
    fun update(id: String, name: String, origin: Origin, certificate: String?) {
        change { json ->
            val entry = entry(json, id) ?: return@change
            if (server(entry)?.origin != origin) entry.remove("push")
            entry.put("name", name).put("origin", origin.toString())
            entry.setCertificate(certificate)
        }
    }

    /** Changes nothing and returns false unless the server is still at [origin] with the certificate [old]. */
    @Synchronized
    fun replaceCertificate(id: String, origin: Origin, old: String?, new: String?): Boolean {
        val server = find(id)
        if (server?.origin != origin || server.certificate != old) return false
        if (old != new) change { json -> entry(json, id)?.setCertificate(new) }
        return true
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

    private fun entry(json: JSONObject, id: String): JSONObject? = entries(json).find { it.opt("id") == id }

    private fun JSONObject.setCertificate(sha256: String?) {
        if (sha256 == null) remove("certificate") else put("certificate", sha256)
    }

    private fun entries(json: JSONObject): List<JSONObject> {
        val all = json.getJSONArray("servers")
        return (0 until all.length()).mapNotNull(all::optJSONObject)
    }

    private fun server(entry: JSONObject): Server? {
        val id = (entry.opt("id") as? String)?.takeIf { it.isNotEmpty() } ?: return null
        val origin = (entry.opt("origin") as? String)?.let(Origin::parse) ?: return null
        val name = (entry.opt("name") as? String)?.takeIf { it.isNotEmpty() } ?: origin.authority
        val certificate = (entry.opt("certificate") as? String)?.takeIf(SHA256::matches)
        return Server(id, name, origin, certificate)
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
