package hu.petidev.reframe.android.push

import android.content.Context
import android.content.pm.PackageManager
import org.unifiedpush.android.connector.UnifiedPush

/** What can bring messages to the phone: Google Play services, or a UnifiedPush app by its package. */
data class Way(val id: String, val name: String?) {
    companion object {
        const val GOOGLE = "google"
    }
}

/** The answers of a way come to [Push], some time later or never. */
interface Ways {
    fun all(): List<Way>

    /** The one that the last registration went to, null when there is none. */
    fun used(): String?

    /** Another [way] than before ends the addresses of the one before. */
    fun register(way: String, id: String, publicKey: String)

    /** An answer that still comes for [id] is dropped from here on. */
    fun unregister(id: String)
}

/**
 * The library's side. It gives each registration a random token, which only the app and the chosen
 * way know, and drops every broadcast without one: so another app cannot send a message.
 */
class UnifiedPushWays(private val context: Context) : Ways {
    override fun all(): List<Way> =
        UnifiedPush.getDistributors(context).mapNotNull { name ->
            if (name != context.packageName) {
                Way(name, labelOf(name))
            } else if (isGoogleOn()) {
                Way(Way.GOOGLE, null)
            } else {
                null
            }
        }.sortedBy { it.id != Way.GOOGLE }

    override fun used(): String? =
        UnifiedPush.getSavedDistributor(context)?.let { if (it == context.packageName) Way.GOOGLE else it }

    override fun register(way: String, id: String, publicKey: String) {
        UnifiedPush.saveDistributor(context, if (way == Way.GOOGLE) context.packageName else way)
        // No name of the server for the UnifiedPush app: it can show what it gets.
        UnifiedPush.register(context, id, null, publicKey)
    }

    override fun unregister(id: String) = UnifiedPush.unregister(context, id)

    private fun labelOf(name: String): String =
        try {
            context.packageManager.run { getApplicationLabel(getApplicationInfo(name, 0)).toString() }
        } catch (_: PackageManager.NameNotFoundException) {
            name
        }

    /** The library offers Google also when the user has turned its services off. */
    private fun isGoogleOn(): Boolean =
        try {
            context.packageManager.getApplicationInfo("com.google.android.gms", 0).enabled
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }
}
