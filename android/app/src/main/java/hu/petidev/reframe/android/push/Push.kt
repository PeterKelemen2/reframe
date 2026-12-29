package hu.petidev.reframe.android.push

import hu.petidev.reframe.android.servers.PushAddress
import hu.petidev.reframe.android.servers.PushEntry
import hu.petidev.reframe.android.servers.Server
import hu.petidev.reframe.android.servers.ServerStore
import hu.petidev.reframe.android.web.Answer
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject

/** What [Push] needs of the phone. */
interface PushPhone {
    val name: String

    fun later(millis: Long, task: () -> Unit)

    /** The open page of server [id] has to ask for the state again. */
    fun changed(id: String)

    /** Whether the user looks at the page of server [id], which shows its messages itself. */
    fun isShowing(id: String): Boolean

    /** [named]: with the server's name. */
    fun notify(server: Server, message: PushMessage, named: Boolean)
}

/** A screen that shows the page of a server. */
interface PushScreen {
    /** The state of server [id] is another one than the page knows. */
    fun pushChanged(id: String)

    fun isShowing(id: String): Boolean
}

/**
 * The registrations of all servers, one way for all of them. What the page is told is what the store
 * says, so a switch is on only while the phone has an address that the server knows or is about to
 * get. Main thread.
 */
class Push(private val store: ServerStore, private val ways: Ways, private val phone: PushPhone) {
    /** The page's `pushOn`. [answer]: null once the page is gone. */
    private class Asked(val id: String, val publicKey: String, val way: String, var answer: Answer?) {
        var isRegistering = false

        /** Whether [way] took the place of [before]. */
        var isOther = false
        var before: String? = null
    }

    private var asked: Asked? = null

    /** The servers for which the app waits for an address that no page asked for. */
    private val waiting = mutableMapOf<String, Any>()

    /** The address that each page was given: only this one can be what its server has. */
    private val given = mutableMapOf<String, PushAddress>()
    private val refreshed = mutableSetOf<String>()

    fun state(id: String, answer: Answer) {
        val entry = store.push(id)
        val all = ways.all()
        val address = entry?.address?.takeIf { all.has(store.way()) }
        val unsent = address?.takeIf { !entry.sent }
        if (unsent != null) given[id] = unsent
        answer.ok(
            "on" to (entry?.device != null && (address != null || id in waiting)),
            "device" to (entry?.device ?: JSONObject.NULL),
            "publicKey" to (entry?.publicKey ?: JSONObject.NULL),
            "way" to (store.way() ?: JSONObject.NULL),
            "ways" to JSONArray(all.map { JSONObject().put("id", it.id).put("name", it.name) }),
            "registration" to (unsent?.let(::registration) ?: JSONObject.NULL),
        )
    }

    /**
     * [confirm] asks the user whether every server may change to a way: a page can leave its own warning
     * out. [ask] asks for Android's permission. Both give null, or the error for the page.
     */
    fun turnOn(
        id: String,
        publicKey: Any?,
        way: Any?,
        answer: Answer,
        confirm: (Way, (String?) -> Unit) -> Unit,
        ask: ((String?) -> Unit) -> Unit,
    ) {
        if (asked != null) return answer.failed("busy")
        if (publicKey !is String || !KEY.matches(publicKey) || way !is String) return answer.failed(FAILED)
        val chosen = ways.all().find { it.id == way } ?: return answer.failed("no_service")
        val mine = Asked(id, publicKey, way, answer)
        asked = mine
        fun after(error: String?, next: () -> Unit) {
            if (asked !== mine) return
            if (error == null) next() else end(mine, error)
        }
        fun permit() = ask { after(it) { register(mine) } }
        if (movesOthers(id, way)) confirm(chosen) { after(it, ::permit) } else permit()
    }

    /** Whether another server loses its address when [id] changes to [way]. */
    private fun movesOthers(id: String, way: String): Boolean =
        store.way() != way && store.servers().any { it.id != id && store.push(it.id) != null }

    /**
     * The error for the page while Android shows no notifications of the app. [wasRefused] is Android's
     * `shouldShowRequestPermissionRationale`: true after a refusal, but false both when Android asks no
     * more and when nobody has answered yet. A refusal comes before the first of the two, so it is kept.
     */
    fun noteRefusal(wasRefused: Boolean): String {
        if (wasRefused) saveRefused(true)
        return if (!wasRefused && store.refused()) "permission_blocked" else "permission_denied"
    }

    private fun saveRefused(refused: Boolean) {
        try {
            store.setRefused(refused)
        } catch (_: IOException) {
            // The page then offers the question once more.
        }
    }

    private fun register(mine: Asked) {
        saveRefused(false)
        val entry = store.push(mine.id)
        try {
            if (store.way() != mine.way) {
                val before = store.way()
                store.changeWay(mine.way)
                mine.isOther = true
                mine.before = before
                waiting.clear()
            } else if (entry != null && entry.publicKey != mine.publicKey) {
                // An address counts only for the key that it was made with.
                store.setPush(mine.id, PushEntry(entry.device, mine.publicKey, false, null))
                ways.unregister(mine.id)
            }
        } catch (_: IOException) {
            return end(mine, FAILED)
        }
        mine.isRegistering = true
        ways.register(mine.way, mine.id, mine.publicKey)
        val isGoogle = mine.way == Way.GOOGLE
        phone.later(if (isGoogle) GOOGLE_MILLIS else APP_MILLIS) {
            if (asked === mine) end(mine, if (isGoogle) FAILED else "no_answer")
        }
    }

    /** The page's request came to nothing: what was there before counts again. */
    private fun end(mine: Asked, error: String) {
        asked = null
        // Else a late answer would leave an address that nobody asked for any more.
        if (mine.isRegistering && store.push(mine.id) == null) ways.unregister(mine.id)
        if (mine.isOther) {
            try {
                if (mine.before == null || ways.all().has(mine.before)) store.changeWay(mine.before)
            } catch (_: IOException) {
                // The new way stays, for every server.
            }
            registerMissing(store.servers().map { it.id })
        }
        mine.answer?.failed(error) ?: phone.changed(mine.id)
    }

    /** The server has the registration that its page was given. */
    fun registered(id: String, device: Any?, answer: Answer) {
        val entry = store.push(id)
        val address = entry?.address
        if (address == null || device !is String || !DEVICE.matches(device)) return answer.failed(FAILED)
        try {
            // The address can have changed while the page was sending the one before.
            store.setPush(id, entry.copy(device = device, sent = given[id] == address))
        } catch (_: IOException) {
            return answer.failed(FAILED)
        }
        answer.ok()
    }

    fun turnOff(id: String, answer: Answer) = if (forget(id)) answer.ok() else answer.failed(FAILED)

    /** Ends the registration of server [id]. False when that could not be saved. */
    fun forget(id: String): Boolean {
        asked?.takeIf { it.id == id }?.let { end(it, FAILED) }
        waiting.remove(id)
        given.remove(id)
        ways.unregister(id)
        return try {
            store.setPush(id, null)
            true
        } catch (_: IOException) {
            false
        }
    }

    /** A page of server [id] starts: gets it an address when it has lost its own. */
    fun opened(id: String) {
        val entry = store.push(id) ?: return
        val way = store.way() ?: return
        if (entry.address == null) {
            registerMissing(listOf(id))
        } else if (asked == null && ways.all().has(way) && refreshed.add(id)) {
            // A way can lose a registration without a word, as when the data of its app is deleted.
            ways.register(way, id, entry.publicKey)
        }
    }

    /** The page of server [id] is gone. An address that is on its way is kept for the next one. */
    fun closed(id: String) {
        val mine = asked?.takeIf { it.id == id } ?: return
        if (mine.isRegistering) mine.answer = null else asked = null
    }

    private fun registerMissing(ids: List<String>) {
        val way = store.way() ?: return
        if (!ways.all().has(way)) return
        for (id in ids) {
            val entry = store.push(id)
            if (entry == null || entry.address != null || id in waiting || asked?.id == id) continue
            val mark = Any()
            waiting[id] = mark
            ways.register(way, id, entry.publicKey)
            phone.later(GOOGLE_MILLIS) { if (waiting[id] === mark) stopWaiting(id) }
        }
    }

    private fun stopWaiting(id: String) {
        if (waiting.remove(id) != null) phone.changed(id)
    }

    /** [isTemporary]: of a way that stands in for the chosen one. */
    fun onAddress(id: String, address: PushAddress, isTemporary: Boolean) {
        val mine = asked?.takeIf { it.id == id && it.isRegistering }
        val entry = store.push(id)
        if (store.find(id) == null || (mine == null && entry == null)) return ways.unregister(id)
        waiting.remove(id)
        val key = mine?.publicKey ?: entry!!.publicKey
        val isNew = mine != null || entry?.address != address
        try {
            if (isNew) store.setPush(id, PushEntry(entry?.device, key, false, address))
            // A UnifiedPush app can hand its registrations over to another one.
            if (mine == null && !isTemporary) ways.used()?.let(store::setWay)
        } catch (_: IOException) {
            if (mine != null) end(mine, FAILED)
            return
        }
        if (mine == null) {
            if (isNew) phone.changed(id)
            return
        }
        asked = null
        val answer = mine.answer
        if (answer == null) {
            phone.changed(id)
        } else {
            given[id] = address
            answer.ok("registration" to registration(address), "device" to (entry?.device ?: JSONObject.NULL))
        }
        if (mine.isOther) registerMissing(store.servers().map { it.id })
    }

    fun onFailed(id: String) {
        val mine = asked?.takeIf { it.id == id && it.isRegistering }
        if (mine != null) end(mine, FAILED) else stopWaiting(id)
    }

    /** The way ended the registration by itself. */
    fun onUnregistered(id: String) {
        val mine = asked?.takeIf { it.id == id && it.isRegistering }
        if (mine != null) return end(mine, FAILED)
        waiting.remove(id)
        val entry = store.push(id) ?: return
        try {
            store.setPush(id, entry.copy(sent = false, address = null))
        } catch (_: IOException) {
            return
        }
        phone.changed(id)
    }

    fun onMessage(id: String, content: ByteArray, isDecrypted: Boolean) {
        val server = store.find(id)
        if (server == null || store.push(id) == null) {
            // The next message to that address is refused, and its server forgets the phone.
            if (asked?.id != id) ways.unregister(id)
            return
        }
        if (!isDecrypted) return
        val message = PushMessage.parse(content) ?: return
        if (message.isTest || !phone.isShowing(id)) phone.notify(server, message, store.servers().size > 1)
    }

    private fun registration(address: PushAddress) =
        JSONObject()
            .put("name", phone.name)
            .put("endpoint", address.endpoint)
            .put("p256dh", address.p256dh)
            .put("auth", address.auth)

    private fun List<Way>.has(id: String?) = any { it.id == id }

    private companion object {
        const val FAILED = "failed"
        const val GOOGLE_MILLIS = 60_000L

        /** An app that Android starts answers sooner. One that the phone does not start never answers. */
        const val APP_MILLIS = 15_000L

        /** The library throws at any other key. */
        val KEY = Regex("[A-Za-z0-9_-]{87}=?")

        /** The server's id of a phone. */
        val DEVICE = Regex("[0-9a-f]{16}")
    }
}
