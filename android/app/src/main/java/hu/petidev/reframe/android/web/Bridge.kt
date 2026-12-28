package hu.petidev.reframe.android.web

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** The answer to one request of the page: only the first one is sent. */
class Answer(private val id: Number, private val send: (String) -> Unit) {
    private var given = false

    fun ok(vararg fields: Pair<String, Any>) = give(true, fields)

    /** [error]: a code that the page has a text for. */
    fun failed(error: String) = give(false, arrayOf("error" to error))

    private fun give(ok: Boolean, fields: Array<out Pair<String, Any>>) {
        if (given) return
        given = true
        val message = JSONObject().put("id", id).put("ok", ok)
        for ((name, value) in fields) message.put(name, value)
        send(message.toString())
    }
}

/** What the page asks of the screen that shows it. */
interface PageHost {
    /** A page said hello: what the one before had open is gone. */
    fun newPage()

    /** Any message came: the page is alive. */
    fun heard()

    fun switchServer()

    fun theme(dark: Boolean)

    fun overlay(open: Boolean)

    fun backDone(handled: Boolean)
}

/** The notifications of the page's server. The page's values are as they came. */
interface PagePush {
    fun state(answer: Answer)

    fun turnOn(publicKey: Any?, way: Any?, answer: Answer)

    fun registered(device: Any?, answer: Answer)

    fun turnOff(answer: Answer)

    fun openSettings(answer: Answer)
}

/**
 * The app's side of `window.reframeAndroid`: one JSON object in each message, with an `id` when the
 * page wants an answer. What it does not understand it ignores, and it logs nothing: a message can
 * hold a secret. Main thread.
 */
class Bridge(
    private val host: PageHost,
    private val saving: Saving,
    private val push: PagePush,
    private val app: String,
) {
    private var page: ((String) -> Unit)? = null

    /** [reply] sends to the page that the message came from. */
    fun receive(text: String, reply: (String) -> Unit) {
        val message = try {
            JSONObject(text)
        } catch (_: JSONException) {
            return
        }
        host.heard()
        val type = message.opt("type") as? String
        when (val id = message.opt("id")) {
            null -> notice(type, message)
            is Number -> request(type, message, Answer(id, reply), reply)
        }
    }

    /** Forgets the page: another one is loaded, which may not know the bridge. */
    fun newPage() {
        page = null
    }

    /** Whether the page that is shown knows the bridge. */
    val greeted: Boolean get() = page != null

    fun notify(type: String, vararg fields: Pair<String, Any>) {
        val message = JSONObject().put("type", type)
        for ((name, value) in fields) message.put(name, value)
        page?.invoke(message.toString())
    }

    private fun notice(type: String?, message: JSONObject) {
        when (type) {
            "theme" -> (message.opt("dark") as? Boolean)?.let(host::theme)
            "overlay" -> (message.opt("open") as? Boolean)?.let(host::overlay)
            "backDone" -> (message.opt("handled") as? Boolean)?.let(host::backDone)
        }
    }

    private fun request(type: String?, message: JSONObject, answer: Answer, reply: (String) -> Unit) {
        when (type) {
            "hello" -> {
                page = reply
                host.newPage()
                val theirs = (message.opt("bridge") as? Number)?.toInt() ?: VERSION
                answer.ok(
                    "bridge" to theirs.coerceIn(1, VERSION),
                    "app" to app,
                    "features" to JSONArray(FEATURES),
                )
            }
            "switchServer" -> {
                host.switchServer()
                answer.ok()
            }
            "saveStart" -> saving.start(message.opt("name"), message.opt("mime"), message.opt("size"), answer)
            "saveChunk" -> saving.chunk(message.opt("file"), message.opt("data"), answer)
            "saveEnd" -> saving.end(message.opt("file"), answer)
            "pushState" -> push.state(answer)
            "pushOn" -> push.turnOn(message.opt("publicKey"), message.opt("way"), answer)
            "pushRegistered" -> push.registered(message.opt("device"), answer)
            "pushOff" -> push.turnOff(answer)
            "pushSettings" -> push.openSettings(answer)
            else -> answer.failed("unknown_type")
        }
    }

    private companion object {
        const val VERSION = 1
        val FEATURES = listOf("back", "push", "save", "servers", "theme")
    }
}
